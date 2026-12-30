import Security
import Capacitor
import Foundation
import SQLite3

@objc(PraxianoPracticeDb)
public class PraxianoPracticeDb: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PraxianoPracticeDb"
    public let jsName = "PraxianoPracticeDb"
    public let pluginMethods = [
        CAPPluginMethod(name: "credential", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "batch", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "query", returnType: CAPPluginReturnPromise)
    ]
    @objc func credential(_ call: CAPPluginCall) {
        let item: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "praxiano.sync", kSecAttrAccount as String: "personal"]
        if call.getBool("clear") == true {
            let status = SecItemDelete(item as CFDictionary)
            if status == errSecSuccess || status == errSecItemNotFound { call.resolve() }
            else { call.reject("Could not clear credential") }
        } else if let value = call.getString("value") {
            let attrs: [String: Any] = [kSecValueData as String: Data(value.utf8),
                kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly]
            var status = SecItemUpdate(item as CFDictionary, attrs as CFDictionary)
            if status == errSecItemNotFound {
                status = SecItemAdd(item.merging(attrs) { _, new in new } as CFDictionary, nil)
            }
            if status == errSecSuccess { call.resolve() } else { call.reject("Secure storage unavailable") }
        } else {
            var query = item
            query[kSecReturnData as String] = true
            var result: CFTypeRef?
            let status = SecItemCopyMatching(query as CFDictionary, &result)
            if status == errSecItemNotFound { call.resolve([:]) }
            else if status == errSecSuccess, let bytes = result as? Data { call.resolve(["value": String(decoding: bytes, as: UTF8.self)]) }
            else { call.reject("Secure storage unavailable") }
        }
    }
    private let queue = DispatchQueue(label: "com.squarebow.praxiano.database")
    private var database: OpaquePointer?
    deinit { sqlite3_close(database) }

    private func error(_ db: OpaquePointer?) -> NSError {
        NSError(domain: "Praxiano.SQLite", code: Int(sqlite3_errcode(db)),
                userInfo: [NSLocalizedDescriptionKey: String(cString: sqlite3_errmsg(db))])
    }

    private func connection() throws -> OpaquePointer {
        if let database = database { return database }
        let directory = try FileManager.default.url(for: .applicationSupportDirectory,
            in: .userDomainMask, appropriateFor: nil, create: true)
        var handle: OpaquePointer?
        guard sqlite3_open(directory.appendingPathComponent("practice.sqlite").path, &handle) == SQLITE_OK,
              let db = handle, sqlite3_exec(db, "PRAGMA foreign_keys=ON", nil, nil, nil) == SQLITE_OK else {
            let failure = error(handle)
            sqlite3_close(handle)
            throw failure
        }
        database = db
        return db
    }

    private func execute(_ db: OpaquePointer, _ command: [String: Any], reading: Bool) throws -> [[String: Any]] {
        let prefixes = reading ? ["SELECT "] : ["CREATE TABLE IF NOT EXISTS ", "CREATE INDEX IF NOT EXISTS ", "INSERT ", "UPDATE ", "DELETE "]
        guard let sql = command["sql"] as? String, let args = command["args"] as? [Any],
              prefixes.contains(where: { sql.trimmingCharacters(in: .whitespacesAndNewlines).hasPrefix($0) })
        else { throw CocoaError(.coderInvalidValue) }
        var handle: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &handle, nil) == SQLITE_OK, let stmt = handle else { throw error(db) }
        defer { sqlite3_finalize(stmt) }
        guard Int(sqlite3_bind_parameter_count(stmt)) == args.count else { throw CocoaError(.coderInvalidValue) }
        for (i, value) in args.enumerated() {
            let index = Int32(i+1)
            let result: Int32
            if let blob = command["blobIndex"] as? Int, blob == i {
                guard let text = value as? String, let data = Data(base64Encoded: text) else { throw CocoaError(.coderInvalidValue) }
                result = data.withUnsafeBytes { bytes in
                    sqlite3_bind_blob(stmt, index, bytes.baseAddress, Int32(bytes.count), unsafeBitCast(-1, to: sqlite3_destructor_type.self))
                }
            } else if value is NSNull {
                result = sqlite3_bind_null(stmt, index)
            } else if let text = value as? String {
                result = sqlite3_bind_text(stmt, index, text, Int32(text.utf8.count), unsafeBitCast(-1, to: sqlite3_destructor_type.self))
            } else if let number = value as? NSNumber {
                result = sqlite3_bind_double(stmt, index, number.doubleValue)
            } else { throw CocoaError(.coderInvalidValue) }
            guard result == SQLITE_OK else { throw error(db) }
        }
        var rows = [[String: Any]]()
        while true {
            let status = sqlite3_step(stmt)
            if status == SQLITE_DONE { return rows }
            guard reading && status == SQLITE_ROW else { throw error(db) }
            var row = [String: Any]()
            for i in 0..<sqlite3_column_count(stmt) {
                let name = String(cString: sqlite3_column_name(stmt, i))
                switch sqlite3_column_type(stmt, i) {
                case SQLITE_BLOB:
                    let count = Int(sqlite3_column_bytes(stmt, i))
                    guard let bytes = sqlite3_column_blob(stmt, i) else { throw CocoaError(.coderInvalidValue) }
                    row[name] = Data(bytes: bytes, count: count).base64EncodedString()
                case SQLITE_NULL: row[name] = NSNull()
                case SQLITE_INTEGER: row[name] = sqlite3_column_int64(stmt, i)
                case SQLITE_FLOAT: row[name] = sqlite3_column_double(stmt, i)
                default: row[name] = String(cString: sqlite3_column_text(stmt, i))
                }
            }
            rows.append(row)
        }
    }

    @objc func batch(_ call: CAPPluginCall) {
        guard let commands = call.getArray("statements") as? [[String: Any]] else { call.reject("Missing statements"); return }
        queue.async {
            do {
                let db = try self.connection()
                guard sqlite3_exec(db, "BEGIN IMMEDIATE", nil, nil, nil) == SQLITE_OK else { throw self.error(db) }
                do {
                    for item in commands { _ = try self.execute(db, item, reading: false) }
                    guard sqlite3_exec(db, "COMMIT", nil, nil, nil) == SQLITE_OK else { throw self.error(db) }
                    call.resolve()
                } catch {
                    sqlite3_exec(db, "ROLLBACK", nil, nil, nil)
                    throw error
                }
            } catch { call.reject(error.localizedDescription) }
        }
    }

    @objc func query(_ call: CAPPluginCall) {
        let command: [String: Any] = ["sql": call.getString("sql") ?? "", "args": call.getArray("args") ?? []]
        queue.async {
            do {
                let rows = try self.execute(self.connection(), command, reading: true)
                call.resolve(["rows": rows])
            } catch { call.reject(error.localizedDescription) }
        }
    }
}
