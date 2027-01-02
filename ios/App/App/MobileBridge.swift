import Capacitor
import UIKit
import UniformTypeIdentifiers

class PraxianoBridge: CAPBridgeViewController {
    var landscape = false
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask {
        landscape ? .landscape : super.supportedInterfaceOrientations
    }
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(PraxianoPracticeDb())
        bridge?.registerPluginInstance(PraxianoFiles())
        bridge?.registerPluginInstance(PraxianoWindow())
        bridge?.registerPluginInstance(PraxianoMidiPlugin())
    }
}

@objc(PraxianoWindow)
public class PraxianoWindow: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PraxianoWindow"
    public let jsName = "PraxianoWindow"
    public let pluginMethods = [
        CAPPluginMethod(name: "setLandscape", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setKeepScreenOn", returnType: CAPPluginReturnPromise)
    ]
    @objc func setKeepScreenOn(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = call.getBool("enabled") ?? false
            call.resolve()
        }
    }
    @objc func setLandscape(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let vc = self.bridge?.viewController as? PraxianoBridge else { call.reject("Missing window"); return }
            vc.landscape = call.getBool("enabled") ?? false
            if #available(iOS 16.0, *) {
                vc.setNeedsUpdateOfSupportedInterfaceOrientations()
                if vc.landscape { vc.view.window?.windowScene?.requestGeometryUpdate(.iOS(interfaceOrientations: .landscape)) }
            } else { UIViewController.attemptRotationToDeviceOrientation() }
            call.resolve()
        }
    }
}

@objc(PraxianoFiles)
public class PraxianoFiles: CAPPlugin, CAPBridgedPlugin, UIDocumentPickerDelegate {
    public let identifier = "PraxianoFiles"
    public let jsName = "PraxianoFiles"
    public let pluginMethods = ["importFiles","importFolder","takePending","printPages"].map {
        CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise)
    }
    static weak var active: PraxianoFiles?
    static var pending = [String]()
    static let worker = DispatchQueue(label: "com.squarebow.praxiano.import")
    private var pickerCall: CAPPluginCall?
    override public func load() { Self.active = self }

    static func open(_ url: URL) {
        guard url.isFileURL else { return }
        worker.async {
            guard let path = try? copySong(url) else { return }
            DispatchQueue.main.async {
                pending.append(path)
                active?.notifyListeners("fileOpened", data: [:])
            }
        }
    }
    @objc func takePending(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve(["paths": Self.pending])
            Self.pending.removeAll()
        }
    }
    @objc func importFolder(_ call: CAPPluginCall) { pick(call, folder: true) }
    @objc func importFiles(_ call: CAPPluginCall) { pick(call, folder: false) }
    private func pick(_ call: CAPPluginCall, folder: Bool) {
        DispatchQueue.main.async {
            guard let vc = self.bridge?.viewController, self.pickerCall == nil else { call.reject("Picker unavailable"); return }
            let picker = UIDocumentPickerViewController(forOpeningContentTypes: folder ? [.folder] : [.data])
            picker.allowsMultipleSelection = !folder && (call.getBool("multiple") ?? false)
            picker.delegate = self
            self.pickerCall = call
            vc.present(picker, animated: true)
        }
    }
    public func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        documentPicker(controller, didPickDocumentsAt: [])
    }
    public func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        guard let call = pickerCall else { return }
        pickerCall = nil
        Self.worker.async {
            var paths = [String](), failed = 0, skipped = 0
            var sidecars = [String: String](), metadataBytes = 0
            var manifest: String?
            func add(_ file: URL, folder: URL? = nil) {
                do {
                    guard let path = try Self.copySong(file, folder: folder) else { skipped += 1; return }
                    paths.append(path)
                    guard folder != nil, file.deletingPathExtension().lastPathComponent.lowercased() == "file" else { return }
                    let meta = file.deletingLastPathComponent().appendingPathComponent("file.json")
                    if let size = try? meta.resourceValues(forKeys: [.fileSizeKey]).fileSize,
                       size <= 65536, metadataBytes + size <= 4194304,
                       let text = try? String(contentsOf: meta, encoding: .utf8) {
                        sidecars[path] = text
                        metadataBytes += size
                    }
                } catch { failed += 1 }
            }
            for url in urls {
                if !url.hasDirectoryPath { add(url); continue }
                let granted = url.startAccessingSecurityScopedResource()
                defer { if granted { url.stopAccessingSecurityScopedResource() } }
                guard let items = FileManager.default.enumerator(at: url, includingPropertiesForKeys: [.isRegularFileKey],
                    options: [.skipsHiddenFiles, .skipsPackageDescendants]) else { failed += 1; continue }
                let catalogue = url.appendingPathComponent("Lessons.json")
                if FileManager.default.fileExists(atPath: catalogue.path) {
                    guard let size = try? catalogue.resourceValues(forKeys: [.fileSizeKey]).fileSize,
                          size <= 4194304, let text = try? String(contentsOf: catalogue, encoding: .utf8) else {
                        call.reject("Cannot read Lessons.json")
                        return
                    }
                    manifest = text
                }
                for case let item as URL in items where !item.hasDirectoryPath {
                    if item.standardizedFileURL != catalogue.standardizedFileURL { add(item, folder: url) }
                }
            }
            call.resolve(["paths": paths, "manifest": manifest ?? "", "sidecars": sidecars, "imported": paths.count, "existing": 0, "failed": failed, "skipped": skipped])
        }
    }
    private static func copySong(_ url: URL, folder: URL? = nil) throws -> String? {
        let ext = url.pathExtension.lowercased()
        guard ["mid","midi","kar","pdf","musicxml","xml","mxl","gp","gp3","gp4","gp5","gpx","cap","capx"].contains(ext) else { return nil }
        let granted = url.startAccessingSecurityScopedResource()
        defer { if granted { url.stopAccessingSecurityScopedResource() } }
        let fm = FileManager.default
        var dir = try fm.url(for: .documentDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
            .appendingPathComponent(ext == "pdf" ? "Library" : "MidiInbox", isDirectory: true)
        var prefix = "/Library/"
        if let root = folder {
            let components = url.standardizedFileURL.pathComponents
            let base = root.standardizedFileURL.pathComponents
            guard components.starts(with: base), components.count > base.count else { return nil }
            for part in components.dropFirst(base.count - 1).dropLast() {
                guard part != ".", part != "..", !part.contains("/"), !part.contains("\\") else { return nil }
                dir.appendPathComponent(part, isDirectory: true)
                prefix += part + "/"
            }
        }
        try fm.createDirectory(at: dir, withIntermediateDirectories: true)
        guard try url.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile == true else { return nil }
        var dest = dir.appendingPathComponent(url.lastPathComponent)
        if dest.standardizedFileURL == url.standardizedFileURL { return nil }
        var n = 2
        while fm.fileExists(atPath: dest.path) {
            dest = dir.appendingPathComponent("\(url.deletingPathExtension().lastPathComponent) (\(n)).\(ext)")
            n += 1
        }
        try fm.copyItem(at: url, to: dest)
        return ext == "pdf" ? nil : prefix + dest.lastPathComponent
    }
    @objc func printPages(_ call: CAPPluginCall) {
        guard let id = call.getString("id"), UUID(uuidString: id) != nil,
              let count = call.getInt("count"), count > 0,
              let cache = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else {
            call.reject("Invalid print job"); return
        }
        let folder = cache.appendingPathComponent("print-" + id)
        DispatchQueue.main.async {
            let printer = UIPrintInteractionController.shared
            printer.printingItems = (0..<count).map { folder.appendingPathComponent("\($0).jpg") }
            printer.present(animated: true) { _, _, error in
                try? FileManager.default.removeItem(at: folder)
                if let error = error { call.reject(error.localizedDescription) } else { call.resolve() }
            }
        }
    }
}
