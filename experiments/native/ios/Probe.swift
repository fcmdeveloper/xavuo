import CryptoKit
import SwiftUI

@main
struct Probe: App {
    var body: some Scene { WindowGroup { Text("XAVUO Testnet") } }

    init() {
        let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        let result = dir.appendingPathComponent("result")
        do {
            let phase = try Self.check(dir)
            try Data(phase.utf8).write(to: result, options: .atomic)
        } catch {
            try? Data("failed".utf8).write(to: result, options: .atomic)
        }
    }

    static func check(_ dir: URL) throws -> String {
        let file = dir.appendingPathComponent("sample")
        let aad = Data("XAVUO/testnet/v3/cache".utf8)
        if !FileManager.default.fileExists(atPath: file.path) {
            let id = UUID()
            let device = DeviceKey(profile: id)
            try device.create()
            let key = SymmetricKey(size: .bits256).withUnsafeBytes { Data($0) }
            let box = try device.wrap(key, context: aad)
            let sample = Data(id.uuidString.utf8) + Data(SHA256.hash(data: key)) + box
            try sample.write(to: file, options: .atomic)
            return "wrapped"
        }
        let sample = try Data(contentsOf: file)
        guard sample.count == 128, let id = UUID(uuidString: String(decoding: sample.prefix(36), as: UTF8.self))
        else { throw DeviceKey.Failure.invalid }
        let device = DeviceKey(profile: id)
        let box = Data(sample.suffix(60))
        let key = try device.unwrap(box, context: aad)
        var modified = box
        modified[0] ^= 1
        guard Data(SHA256.hash(data: key)) == sample[36..<68],
              (try? device.unwrap(modified, context: aad)) == nil,
              (try? device.unwrap(box, context: Data([0]))) == nil
        else { throw DeviceKey.Failure.invalid }
        try device.delete()
        guard (try? device.unwrap(box, context: aad)) == nil else { throw DeviceKey.Failure.invalid }
        try FileManager.default.removeItem(at: file)
        return "verified"
    }
}
