#include <juce_audio_utils/juce_audio_utils.h>
#include <juce_audio_processors/juce_audio_processors.h>
#include <iostream>
#include <thread>

using namespace juce;

class Panel final : public DocumentWindow {
public:
    explicit Panel(const String& title) : DocumentWindow(title, Colours::black, closeButton) {
        setUsingNativeTitleBar(true);
    }
    void closeButtonPressed() override { setVisible(false); }
    void show(Component* view) {
        if (view == nullptr) return;
        setContentOwned(view, true);
        centreWithSize(getWidth(), getHeight());
        setVisible(true);
        toFront(true);
    }
};

struct Host final : private Timer {
    AudioDeviceManager devices;
    AudioProcessorPlayer player;
    std::unique_ptr<AudioPluginInstance> plugin;
    std::unique_ptr<Panel> editor, settings;
    File folder;
    MemoryBlock saved;

    void save() {
        if (!plugin) return;
        MemoryBlock state;
        plugin->getStateInformation(state);
        if (state.getSize() && state != saved && folder.getChildFile("instrument.bin").replaceWithData(state.getData(), state.getSize()))
            saved = state;
        if (auto xml = devices.createStateXml())
            xml->writeTo(folder.getChildFile("device.xml"));
    }
    int lastLatency = -2, elapsed = 0, unavailable = 0;
    void timerCallback() override {
        auto* device = devices.getCurrentAudioDevice();
        const bool online = device && device->isPlaying() && device->getCurrentSampleRate() > 0;
        const int latency = online ? roundToInt(1000000.0 * (device->getOutputLatencyInSamples()
            + plugin->getLatencySamples()) / device->getCurrentSampleRate()) : -1;
        if (latency != lastLatency) {
            std::cout << "PRAXIANO_LATENCY " << latency << std::endl;
            lastLatency = latency;
        }
        if (online) {
            unavailable = 0;
            if (++elapsed >= 30) { save(); elapsed = 0; }
        } else if (++unavailable == 4) {
            devices.closeAudioDevice();
            devices.restartLastAudioDevice();
        }
    }
    String load(AudioPluginFormatManager& formats, const PluginDescription& desc, const File& dir) {
        folder = dir;
        if (folder.createDirectory().failed()) return "Cannot create plugin state directory";
        auto xml = XmlDocument::parse(folder.getChildFile("device.xml"));
        auto error = devices.initialise(0, 2, xml.get(), true);
        if (error.isNotEmpty()) return error;
        auto* device = devices.getCurrentAudioDevice();
        if (!device) return "No stereo audio output";
        plugin = formats.createPluginInstance(desc, device->getCurrentSampleRate(), device->getCurrentBufferSizeSamples(), error);
        if (!plugin) return error.isEmpty() ? String("Could not load instrument") : error;
        if (folder.getChildFile("instrument.bin").loadFileAsData(saved) && saved.getSize())
            plugin->setStateInformation(saved.getData(), static_cast<int>(saved.getSize()));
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
            } else { editor->setVisible(true); editor->toFront(true); }
        } else if (command == "device") {
            if (!settings) {
                settings = std::make_unique<Panel>("Praxiano audio output");
                auto* chooser = new AudioDeviceSelectorComponent(devices, 0, 0, 2, 2, false, false, true, false);
                chooser->setSize(540, 440);
                settings->show(chooser);
            } else { settings->setVisible(true); settings->toFront(true); }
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
        settings.reset();
        devices.removeAudioCallback(&player);
        player.setProcessor(nullptr);
        save();
        devices.closeAudioDevice();
    }
};

int wmain(int argc, wchar_t** argv) {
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
        if (args[0] != "host" || args.size() != 3) return 1;
        Host host;
        const auto error = host.load(formats, *desc, File(args[2]));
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
