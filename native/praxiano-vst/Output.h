#pragma once
#include <juce_audio_utils/juce_audio_utils.h>

#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#undef MessageBox
#undef DrawText

namespace praxiano {
using namespace juce;

// The device UI lives in a separate process. Use a real owner instead of
// making the dialog globally topmost over unrelated applications.
inline HWND audioOwner() {
    const auto id = SystemStats::getEnvironmentVariable("PRAXIANO_OWNER_HWND", {}).getLargeIntValue();
    auto owner = reinterpret_cast<HWND>(static_cast<uintptr_t>(id));
    DWORD pid = 0;
    if (!owner || !GetWindowThreadProcessId(owner, &pid)) return nullptr;
    return pid == SystemStats::getEnvironmentVariable("PRAXIANO_OWNER_PID", {}).getLargeIntValue()
        ? owner : nullptr;
}

struct AudioStyle final : LookAndFeel_V4 {
    struct Close final : Button {
        Close() : Button("Close") {}
        void paintButton(Graphics& g, bool hover, bool down) override {
            if (hover || down) {
                g.setColour(Colour(0xff302e50));
                g.fillRoundedRectangle(getLocalBounds().toFloat().reduced(2), 5);
            }
            g.setColour(Colour(hover ? 0xffb39aff : 0xffacbaca));
            const float x = getWidth() * 0.5f, y = getHeight() * 0.5f;
            g.drawLine(x - 5, y - 5, x + 5, y + 5, 1.6f);
            g.drawLine(x + 5, y - 5, x - 5, y + 5, 1.6f);
        }
    };
    Button* createDocumentWindowButton(int type) override {
        if (type == DocumentWindow::closeButton) return new Close();
        return LookAndFeel_V4::createDocumentWindowButton(type);
    }
    void positionDocumentWindowButtons(DocumentWindow&, int x, int y, int w, int h,
                                       Button*, Button*, Button* close, bool) override {
        if (close) close->setBounds(x + w - h - 3, y, h, h);
    }
    void drawDocumentWindowTitleBar(DocumentWindow& window, Graphics& g, int w, int h,
                                    int, int, const Image*, bool) override {
        g.fillAll(Colour(0xff0c1016));
        g.setColour(Colour(0xffdce3ed));
        g.setFont(Font(15.0f, Font::bold));
        g.drawText(window.getName(), 14, 0, w - h - 24, h, Justification::centredLeft);
        g.setColour(Colour(0xff394759));
        g.fillRect(0, h - 1, w, 1);
    }
    void drawResizableWindowBorder(Graphics& g, int w, int h, const BorderSize<int>&, ResizableWindow&) override {
        g.setColour(Colour(0xff394759));
        g.drawRect(0, 0, w, h);
    }
    void drawComboBox(Graphics& g, int w, int h, bool down, int, int, int, int, ComboBox& box) override {
        const auto bounds = box.getLocalBounds().toFloat().reduced(0.5f);
        g.setColour(box.findColour(ComboBox::backgroundColourId));
        g.fillRoundedRectangle(bounds, 7);
        g.setColour(box.findColour(down || box.hasKeyboardFocus(true) ? ComboBox::arrowColourId : ComboBox::outlineColourId));
        g.drawRoundedRectangle(bounds, 7, 1);
        g.setColour(box.findColour(ComboBox::arrowColourId));
        const float y = h * 0.5f;
        g.drawLine(w - 20.0f, y - 2, w - 15.0f, y + 3, 1.6f);
        g.drawLine(w - 15.0f, y + 3, w - 10.0f, y - 2, 1.6f);
    }
    void drawButtonBackground(Graphics& g, Button& button, const Colour& colour, bool hover, bool down) override {
        const auto bounds = button.getLocalBounds().toFloat().reduced(0.5f);
        g.setColour(hover || down ? colour : Colour(0xff0c1016));
        g.fillRoundedRectangle(bounds, 7);
        g.setColour(Colour(hover || down ? 0xff876ae7 : 0xff394759));
        g.drawRoundedRectangle(bounds, 7, 1);
    }
    AudioStyle() {
        const Colour base(0xff0c1016), card(0xff161e29), border(0xff394759);
        const Colour text(0xffdce3ed), accent(0xffb39aff), selected(0xff302e50);
        setColour(ResizableWindow::backgroundColourId, base);
        setColour(DocumentWindow::textColourId, text);
        setColour(Label::textColourId, text);
        setColour(ComboBox::backgroundColourId, base);
        setColour(ComboBox::outlineColourId, border);
        setColour(ComboBox::arrowColourId, accent);
        setColour(ComboBox::textColourId, text);
        setColour(ListBox::backgroundColourId, base);
        setColour(ListBox::outlineColourId, border);
        setColour(ListBox::textColourId, text);
        setColour(TextButton::buttonColourId, selected);
        setColour(TextButton::textColourOffId, accent);
        setColour(ToggleButton::tickColourId, accent);
        setColour(PopupMenu::backgroundColourId, card);
        setColour(PopupMenu::textColourId, text);
        setColour(PopupMenu::highlightedBackgroundColourId, selected);
        setColour(PopupMenu::highlightedTextColourId, accent);
    }
};

struct DeviceView final : Component {
    AudioDeviceSelectorComponent chooser;
    explicit DeviceView(AudioDeviceManager& devices)
        : chooser(devices, 0, 0, 2, 2, false, false, true, false) {
        addAndMakeVisible(chooser);
        chooser.setTopLeftPosition(8, 0);
        chooser.setItemHeight(32);
        chooser.setSize(552, 400);
        fitControls();
    }
    // JUCE adjusts the selector height when a device exposes more channels.
    void fitControls() { setSize(568, chooser.getHeight()); }
    void childBoundsChanged(Component* child) override {
        if (child == &chooser) fitControls();
    }
    void paint(Graphics& g) override { g.fillAll(Colour(0xff161e29)); }
};

class Panel final : public DocumentWindow {
    AudioStyle style;
public:
    explicit Panel(const String& title) : DocumentWindow(title, Colour(0xff0c1016), closeButton) {
        setDropShadowEnabled(false);
        setLookAndFeel(&style);
        setTitleBarHeight(30);
        setTitleBarTextCentred(false);
    }
    BorderSize<int> getBorderThickness() override { return BorderSize<int>(1); }
    ~Panel() override {
        clearContentComponent();
        setLookAndFeel(nullptr);
    }
    void closeButtonPressed() override { setVisible(false); }
    void present() {
        auto hwnd = static_cast<HWND>(getWindowHandle());
        // The SoundFont window belongs to a DLL and the VST window to a
        // helper executable. Neither inherits the Electron window icon.
        if (hwnd) {
            auto module = static_cast<HINSTANCE>(Process::getCurrentModuleInstanceHandle());
            const auto setIcon = [hwnd, module](WPARAM kind, int width, int height) {
                if (auto icon = LoadImageW(module, MAKEINTRESOURCEW(102), IMAGE_ICON,
                                           GetSystemMetrics(width), GetSystemMetrics(height), LR_SHARED))
                    SendMessageW(hwnd, WM_SETICON, kind, reinterpret_cast<LPARAM>(icon));
            };
            setIcon(ICON_BIG, SM_CXICON, SM_CYICON);
            setIcon(ICON_SMALL, SM_CXSMICON, SM_CYSMICON);
        }
        if (auto owner = audioOwner(); hwnd && owner) {
            SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, reinterpret_cast<LONG_PTR>(owner));
            RECT parent{}, child{};
            if (!isVisible() && GetWindowRect(owner, &parent) && GetWindowRect(hwnd, &child)) {
                const LONG width = child.right - child.left, height = child.bottom - child.top;
                LONG x = parent.left + (parent.right - parent.left - width) / 2;
                LONG y = parent.top + (parent.bottom - parent.top - height) / 2;
                // Keep the title bar reachable even for large, fixed-size instrument editors.
                MONITORINFO monitor { sizeof(MONITORINFO) };
                if (GetMonitorInfoW(MonitorFromWindow(owner, MONITOR_DEFAULTTONEAREST), &monitor)) {
                    const auto& area = monitor.rcWork;
                    x = jmax(area.left, jmin(x, area.right - width));
                    y = jmax(area.top, jmin(y, area.bottom - height));
                }
                SetWindowPos(hwnd, HWND_TOP, x, y, 0, 0, SWP_NOSIZE | SWP_NOACTIVATE);
            }
        }
        setVisible(true);
        toFront(true);
    }
    void show(Component* view) {
        if (view == nullptr) return;
        setContentOwned(view, true);
        centreWithSize(getWidth(), getHeight());
        present();
    }
};

// Both hosts use the same stereo device selector. Only the instrument state
// belongs in a plugin's directory. Keep a missing driver's settings for retry.
struct Output : private ChangeListener {
    struct Manager final : AudioDeviceManager {
        String driver;
        void createAudioDeviceTypes(OwnedArray<AudioIODeviceType>& types) override {
            if (driver == "asio") {
                if (auto* asio = AudioIODeviceType::createAudioIODeviceType_ASIO()) types.add(asio);
            } else {
                const auto mode = driver == "exclusive" ? WASAPIDeviceMode::exclusive : WASAPIDeviceMode::shared;
                if (auto* wasapi = AudioIODeviceType::createAudioIODeviceType_WASAPI(mode)) types.add(wasapi);
            }
        }
    } devices;
    std::unique_ptr<Panel> panel;
    File file;
    bool fallback = false;

    String open(const File& config) {
        file = config;
        devices.driver = file.getFileNameWithoutExtension();
        const auto& types = devices.getAvailableDeviceTypes();
        if (types.isEmpty() || types[0]->getDeviceNames(false).isEmpty())
            return "No output available for " + devices.driver;
        auto xml = file.existsAsFile() ? XmlDocument::parse(file) : nullptr;
        auto error = devices.initialise(0, 2, xml.get(), false);
        if (error.isNotEmpty() && xml) {
            fallback = true;
            error = devices.initialiseWithDefaultDevices(0, 2);
        }
        // A disconnected ASIO interface may still be first in the registry.
        // Try other endpoints of the requested type, never another driver type.
        if (error.isNotEmpty() && devices.driver == "asio") {
            for (const auto& name : types[0]->getDeviceNames(false)) {
                AudioDeviceManager::AudioDeviceSetup setup;
                setup.outputDeviceName = name;
                error = devices.initialise(0, 2, nullptr, false, {}, &setup);
                if (error.isEmpty()) break;
            }
        }
        devices.addChangeListener(this);
        return error;
    }
    void show() {
        if (!panel) {
            panel = std::make_unique<Panel>("Praxiano audio output");
            panel->show(new DeviceView(devices));
        } else {
            panel->present();
        }
        if (fallback) panel->setName("Praxiano · Saved output unavailable, choose a device");
    }
    void save() {
        if (devices.driver == "standard" || fallback || !devices.getCurrentAudioDevice()) return;
        if (auto xml = devices.createStateXml()) {
            file.getParentDirectory().createDirectory();
            xml->writeTo(file);
        }
    }
    void changeListenerCallback(ChangeBroadcaster*) override {
        if (panel && panel->isVisible() && devices.getCurrentAudioDevice()) {
            fallback = false;
            panel->setName("Praxiano audio output");
            save();
        }
    }
    ~Output() {
        devices.removeChangeListener(this);
        panel.reset();
        save();
        devices.closeAudioDevice();
    }
};
}
