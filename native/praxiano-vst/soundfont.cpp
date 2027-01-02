#include "Output.h"
using namespace juce;

namespace {
using Prepare = int (*)(void*, int, int, int, const char*, const char*);
using Render = void (*)(void*, float*, float*, int);
using Poll = int (*)(void*, int);

// JUCE owns the driver thread. The renderer is borrowed only while the
// stream is stopped for preparation, or by one audio callback at a time.
struct SoundFontOutput final : AudioIODeviceCallback, private Timer {
    praxiano::Output output;
    void* engine;
    void* controls;
    Prepare prepare;
    Render render;
    Poll poll;
    bool ready = false;
    int offline = 0;
    SoundFontOutput(void* e, void* c, Prepare p, Render r, Poll check)
        : engine(e), controls(c), prepare(p), render(r), poll(check) {}

    void audioDeviceAboutToStart(AudioIODevice* d) override {
        ready = prepare(engine, roundToInt(d->getCurrentSampleRate()), d->getCurrentBufferSizeSamples(),
                        jmax(0, d->getOutputLatencyInSamples()), d->getName().toRawUTF8(),
                        d->getTypeName().toRawUTF8()) != 0;
    }
    void audioDeviceStopped() override { ready = false; }
    void audioDeviceIOCallbackWithContext(const float* const*, int, float* const* out,
                                          int channels, int frames, const AudioIODeviceCallbackContext&) override {
        if (ready && channels == 2 && out[0] && out[1]) render(engine, out[0], out[1], frames);
        else for (int i = 0; i < channels; ++i) if (out[i]) FloatVectorOperations::clear(out[i], frames);
    }
    void timerCallback() override {
        auto* d = output.devices.getCurrentAudioDevice();
        const bool playing = d && d->isPlaying();
        const int action = poll(controls, playing ? 1 : 0);
        if (action < 0) { MessageManager::getInstance()->stopDispatchLoop(); return; }
        if (action > 0) output.show();
        if (playing) offline = 0;
        else if (++offline == 50) {
            output.devices.closeAudioDevice();
            output.devices.restartLastAudioDevice();
        }
    }
    int run(const char* file) {
        auto& devices = output.devices;
        if (output.open(File(String::fromUTF8(file))).isNotEmpty() || !devices.getCurrentAudioDevice()) return 1;
        devices.addAudioCallback(this);
        if (ready) {
            startTimer(40);
            MessageManager::getInstance()->runDispatchLoop();
            stopTimer();
        }
        devices.removeAudioCallback(this);
        return 0;
    }
};
}

extern "C" __declspec(dllexport) int praxiano_output(const char* file, void* engine, void* controls,
                                                    Prepare prepare, Render render, Poll poll) {
    ScopedJuceInitialiser_GUI init;
    SoundFontOutput host(engine, controls, prepare, render, poll);
    return host.run(file);
}
