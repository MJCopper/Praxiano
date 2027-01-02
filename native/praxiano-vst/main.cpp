#include "Output.h"
#include <juce_audio_processors/juce_audio_processors.h>
#include <iostream>
#include <thread>
#include <atomic>

using namespace juce;

using praxiano::Panel;

struct InstrumentPlayer final : AudioProcessorPlayer {
    std::atomic<bool> active { false };
    std::atomic<unsigned> framesRendered { 0 };

    void audioDeviceIOCallbackWithContext(const float* const* in, int inputs, float* const* out,
                                         int outputs, int frames, const AudioIODeviceCallbackContext& ctx) override {
        // ASIO supplies its own callback thread and floating-point environment.
        ScopedNoDenormals noDenormals;
        AudioProcessorPlayer::audioDeviceIOCallbackWithContext(in, inputs, out, outputs, frames, ctx);
        framesRendered.fetch_add((unsigned) frames, std::memory_order_relaxed);
        if (active.load(std::memory_order_relaxed)) return;
        for (int i = 0; i < outputs; ++i) {
            if (out[i] && FloatVectorOperations::findMinAndMax(out[i], frames).getLength() > 0.00001f) {
                active.store(true, std::memory_order_relaxed);
                break;
            }
        }
    }
};

struct Host final : private Timer {
    praxiano::Output output;
    AudioDeviceManager& devices = output.devices;
    InstrumentPlayer player;
    std::unique_ptr<AudioPluginInstance> plugin;
    std::unique_ptr<Panel> editor;
    File folder;
    MemoryBlock saved;

    void save() {
        if (!plugin) return;
        MemoryBlock state;
        plugin->getStateInformation(state);
        if (state.getSize() && state != saved && folder.getChildFile("instrument.bin").replaceWithData(state.getData(), state.getSize()))
            saved = state;
        output.save();
    }
    String lastDevice;
    int lastLatency = -2, elapsed = 0, unavailable = 0;
    int previousXRuns = -1, warningTicks = 0, quietTicks = 0;
    double lastPoll = 0;
    void timerCallback() override {
        const double now = Time::getMillisecondCounterHiRes();
        const double interval = now - lastPoll;
        lastPoll = now;
        const auto rendered = player.framesRendered.exchange(0, std::memory_order_relaxed);
        quietTicks = player.active.exchange(false, std::memory_order_relaxed) ? 0 : jmin(6, quietTicks + 1);
        auto* device = devices.getCurrentAudioDevice();
        const bool online = device && device->isPlaying() && device->getCurrentSampleRate() > 0;
        const int instrumentFrames = online ? plugin->getLatencySamples() : 0;
        const int latency = online ? roundToInt(1000000.0 * (device->getOutputLatencyInSamples()
            + instrumentFrames) / device->getCurrentSampleRate()) : -1;
        if (latency != lastLatency) {
            std::cout << "PRAXIANO_LATENCY " << latency << std::endl;
            lastLatency = latency;
        }
        if (online) {
            // Some ASIO drivers never signal overload. Detect sustained slow
            // callbacks too, allowing for one whole block at the poll boundary.
            const auto xruns = devices.getXRunCount();
            const bool slow = interval >= 400 && interval <= 1500
                && rendered + device->getCurrentBufferSizeSamples() < interval * device->getCurrentSampleRate() * 0.0008;
            if (previousXRuns >= 0 && (xruns > previousXRuns || slow)) warningTicks = 20;
            else if (warningTicks > 0) --warningTicks;
            previousXRuns = xruns;
            // Keep the free-form name last so it can contain spaces and separators.
            const auto mode = output.devices.driver == "standard" ? String("shared") : output.devices.driver;
            const auto summary = String(warningTicks ? "overload " : "") + mode + " " + String(roundToInt(device->getCurrentSampleRate()))
                + " " + String(device->getCurrentBufferSizeSamples()) + " " + String(instrumentFrames)
                + " " + device->getName().replaceCharacters("\r\n", "  ");
            if (summary != lastDevice) {
                std::cout << "PRAXIANO_DEVICE " << summary.toStdString() << std::endl;
                lastDevice = summary;
            }
            unavailable = 0;
            if (elapsed < 30) ++elapsed;
            // Plugin state snapshots can lock the processor. Wait for 3 s of silence.
            if (elapsed >= 30 && quietTicks >= 6) { save(); elapsed = 0; }
        } else if (++unavailable == 4) {
            previousXRuns = -1;
            warningTicks = 0;
            devices.closeAudioDevice();
            devices.restartLastAudioDevice();
        }
    }
    String load(AudioPluginFormatManager& formats, const PluginDescription& desc, const File& dir, const String& driver) {
        folder = dir;
        if (folder.createDirectory().failed()) return "Cannot create plugin state directory";
        auto error = output.open(folder.getParentDirectory().getChildFile(driver + ".xml"));
        if (error.isNotEmpty()) return error;
        auto* device = devices.getCurrentAudioDevice();
        if (!device) return "No stereo audio output";
        plugin = formats.createPluginInstance(desc, device->getCurrentSampleRate(), device->getCurrentBufferSizeSamples(), error);
        if (!plugin) return error.isEmpty() ? String("Could not load instrument") : error;
        if (folder.getChildFile("instrument.bin").loadFileAsData(saved) && saved.getSize())
            plugin->setStateInformation(saved.getData(), static_cast<int>(saved.getSize()));
        player.getMidiMessageCollector().ensureStorageAllocated(16384);
        player.setProcessor(plugin.get());
        devices.addAudioCallback(&player);
        startTimer(500);
        return {};
    }
    void command(const String& command) {
        if (command == "editor") {
            if (!editor) {
                editor = std::make_unique<Panel>(plugin->getName());
                auto* view = plugin->createEditorIfNeeded();
                if (view == nullptr) view = new GenericAudioProcessorEditor(*plugin);
                editor->show(view);
            } else editor->present();
        } else if (command == "device") {
            output.show();
        } else if (command == "save") save();
        else if (command == "quit") {
            MessageManager::getInstance()->stopDispatchLoop();
        }
    }
    void read() {
        std::string line;
        while (std::getline(std::cin, line)) {
            if (line.empty()) continue;
            if (line[0] == 'm') {
                unsigned int s, a, b;
                if (std::sscanf(line.c_str(), "m %u %u %u", &s, &a, &b) == 3 && s >= 128 && s < 240 && a < 128 && b < 128) {
                    player.active.store(true, std::memory_order_relaxed);
                    const uint8 bytes[] = { (uint8)s, (uint8)a, (uint8)b };
                    player.getMidiMessageCollector().addMessageToQueue(MidiMessage(bytes,
                        MidiMessage::getMessageLengthFromFirstByte(bytes[0]), Time::getMillisecondCounterHiRes() / 1000.0));
                }
            } else {
                MessageManager::callAsync([this, msg = String(line.c_str())] { command(msg); });
                if (line == "quit") return;
            }
        }
        MessageManager::callAsync([this] { command("quit"); });
    }
    ~Host() override {
        stopTimer();
        editor.reset();
        output.panel.reset();
        devices.removeAudioCallback(&player);
        player.setProcessor(nullptr);
        save();
    }
};

int wmain(int argc, wchar_t** argv) {
    std::cin.tie(nullptr);
    ScopedJuceInitialiser_GUI init;
    StringArray args;
    for (int i = 1; i < argc; ++i) args.add(String(argv[i]));
    if (args.size() < 2) return 1;
    AudioPluginFormatManager formats;
    auto* vst = new VST3PluginFormat();
    formats.addFormat(vst);
    OwnedArray<PluginDescription> descriptions;
    vst->findAllTypesForFile(descriptions, args[1]);
    for (auto* desc : descriptions) {
        if (!desc->isInstrument) continue;
        if (args[0] == "probe") {
            std::cout << "PRAXIANO_NAME " << desc->name.replaceCharacters("\r\n", "  ").toStdString() << std::endl;
            return 0;
        }
        if (args[0] != "host" || args.size() != 4) return 1;
        if (args[3] != "standard" && args[3] != "shared" && args[3] != "exclusive" && args[3] != "asio") return 1;
        Host host;
        const auto error = host.load(formats, *desc, File(args[2]), args[3]);
        if (error.isNotEmpty()) {
            std::cerr << error.toStdString() << std::endl;
            return 2;
        }
        std::thread input([&host] { host.read(); });
        std::cout << "PRAXIANO_READY" << std::endl;
        MessageManager::getInstance()->runDispatchLoop();
        input.join();
        return 0;
    }
    return 3;
}
