//! The same JUCE device manager as the Windows VST3 companion drives the
//! existing FluidSynth renderer. No audio crosses Electron's IPC boundary.
use crate::engine::{Command, LiveMsg, Stats};
use crate::renderer::Renderer;
use std::ffi::{c_char, CStr, CString};
use std::path::PathBuf;
use std::sync::{
    atomic::{AtomicBool, Ordering::Relaxed},
    mpsc::{Receiver, Sender},
    Arc,
};
use std::time::Instant;

struct Stream {
    renderer: Option<Renderer>,
    fluid: PathBuf,
    banks: Vec<PathBuf>,
    commands: rtrb::Consumer<Command>,
    live: Receiver<LiveMsg>,
    ready: Option<Sender<Result<(), String>>>,
    stats: Arc<Stats>,
    latency: f64,
    rate: u32,
}

struct Control {
    stop: Arc<AtomicBool>,
    show: Arc<AtomicBool>,
    stats: Arc<Stats>,
}

type Prepare =
    unsafe extern "C" fn(*mut Stream, i32, i32, i32, *const c_char, *const c_char) -> i32;
type Render = unsafe extern "C" fn(*mut Stream, *mut f32, *mut f32, i32);
type Poll = unsafe extern "C" fn(*const Control, i32) -> i32;
type Run =
    unsafe extern "C" fn(*const c_char, *mut Stream, *const Control, Prepare, Render, Poll) -> i32;

unsafe extern "C" fn poll(ptr: *const Control, online: i32) -> i32 {
    let c = &*ptr;
    if c.stop.load(Relaxed) {
        return -1;
    }
    if online == 0 {
        c.stats.mode.store(255, Relaxed);
    }
    c.show.swap(false, Relaxed) as i32
}

// JUCE stops the stream before changing its format. Rebuild the synth only
// for a sample-rate change, retaining song, transport and mixer state.
unsafe extern "C" fn prepare(
    ptr: *mut Stream,
    rate: i32,
    size: i32,
    latency: i32,
    name: *const c_char,
    driver: *const c_char,
) -> i32 {
    let s = &mut *ptr;
    let result = s.configure(
        rate,
        size,
        latency,
        CStr::from_ptr(name).to_string_lossy().into_owned(),
        CStr::from_ptr(driver).to_string_lossy().into_owned(),
    );
    let ok = result.is_ok();
    *s.stats.error.lock().unwrap() = result.as_ref().err().cloned();
    if let Some(sender) = s.ready.take() {
        let _ = sender.send(result);
    }
    ok as i32
}

impl Stream {
    fn configure(
        &mut self,
        rate: i32,
        size: i32,
        latency: i32,
        name: String,
        driver: String,
    ) -> Result<(), String> {
        if rate <= 0 || size <= 0 {
            return Err("Invalid audio device format".into());
        }
        let rate = rate as u32;
        if let Some(r) = &mut self.renderer {
            r.all_sounds_off();
            if self.rate != rate {
                r.rebuild_for_rate(rate)?;
            }
            self.stats.reopens.fetch_add(1, Relaxed);
        } else {
            self.renderer = Some(Renderer::new(
                self.fluid.clone(),
                self.banks.clone(),
                rate,
                self.stats.clone(),
            )?);
        }
        let r = self.renderer.as_mut().unwrap();
        r.begin_device(rate, 4096, 1.0);
        if self.rate != 0 {
            r.replay();
        }
        self.rate = rate;
        self.latency = latency as f64;
        let st = &self.stats;
        st.rate.store(rate, Relaxed);
        st.period_frames.store(size as u32, Relaxed);
        st.buffer_frames.store(size as u32, Relaxed);
        st.reported_latency_bits
            .store((self.latency * 1000.0 / rate as f64).to_bits(), Relaxed);
        st.windows_gain.store(u32::MAX, Relaxed);
        *st.device_name.lock().unwrap() = name;
        st.mode.store(
            if driver == "ASIO" {
                2
            } else if driver.to_lowercase().contains("exclusive") {
                0
            } else {
                1
            },
            Relaxed,
        );
        *st.format.lock().unwrap() = driver;
        Ok(())
    }
}

// Only JUCE's active audio callback owns Stream here. Outputs point to
// distinct writable channels, valid for the duration of this call.
unsafe extern "C" fn render(ptr: *mut Stream, left: *mut f32, right: *mut f32, frames: i32) {
    let s = &mut *ptr;
    let r = s.renderer.as_mut().unwrap();
    let now = Instant::now();
    while let Ok(cmd) = s.commands.pop() {
        match cmd {
            Command::SetOutputMode(_) | Command::Shutdown => (),
            cmd => r.command(cmd, now, s.latency),
        }
    }
    while let Ok(k) = s.live.try_recv() {
        r.live_key(k.status, k.d1, k.d2, k.at, now, s.latency);
    }
    let mut done = 0;
    while done < frames as usize {
        let n = (frames as usize - done).min(4096);
        r.render(n, 1.0);
        let (l, rr) = r.output(n);
        std::ptr::copy_nonoverlapping(l.as_ptr(), left.add(done), n);
        std::ptr::copy_nonoverlapping(rr.as_ptr(), right.add(done), n);
        done += n;
    }
    let st = &s.stats;
    st.blocks.fetch_add(1, Relaxed);
    st.block_frames.fetch_add(frames as u64, Relaxed);
    st.worst_render_us
        .fetch_max(now.elapsed().as_micros() as u32, Relaxed);
    st.position_bits.store(r.position().to_bits(), Relaxed);
    st.playing.store(r.playing(), Relaxed);
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn run(
    config: String,
    fluid: PathBuf,
    banks: Vec<PathBuf>,
    commands: rtrb::Consumer<Command>,
    live: Receiver<LiveMsg>,
    stats: Arc<Stats>,
    ready: Sender<Result<(), String>>,
    show: Arc<AtomicBool>,
    stop: Arc<AtomicBool>,
) {
    let controls = Control {
        stop,
        show,
        stats: stats.clone(),
    };
    let dll = fluid.with_file_name("praxiano-output.dll");
    let mut stream = Stream {
        renderer: None,
        fluid,
        banks,
        commands,
        live,
        ready: Some(ready),
        stats,
        latency: 0.,
        rate: 0,
    };
    // The DLL stops all callbacks before returning. Keep both contexts and
    // the library alive until then, including while the control panel is open.
    let result = (|| -> Result<(), String> {
        let path = CString::new(config).map_err(|e| e.to_string())?;
        unsafe {
            let lib = libloading::Library::new(dll).map_err(|e| e.to_string())?;
            let run = lib
                .get::<Run>(b"praxiano_output\0")
                .map_err(|e| e.to_string())?;
            run(path.as_ptr(), &mut stream, &controls, prepare, render, poll);
        }
        Err("Could not open the Windows audio device".into())
    })();
    if let Some(sender) = stream.ready {
        let _ = sender.send(result);
    }
}
