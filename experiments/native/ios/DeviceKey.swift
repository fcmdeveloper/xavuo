import CryptoKit
import Foundation
import Security

// A local wrapping key only. Never store the recovery words or financial signer here.
struct DeviceKey {
    enum Failure: Error { case keychain(OSStatus), invalid }
    private let query: [String: Any]

    init(profile: UUID) {
        query = [kSecClass as String: kSecClassGenericPassword,
                 kSecAttrService as String: "com.xavuo.testnet.cache.v3",
                 kSecAttrAccount as String: profile.uuidString,
                 kSecAttrSynchronizable as String: false]
    }

    func create() throws {
        var item = query
        item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        item[kSecValueData as String] = SymmetricKey(size: .bits256).withUnsafeBytes { Data($0) }
        let status = SecItemAdd(item as CFDictionary, nil)
        guard status == errSecSuccess else { throw Failure.keychain(status) }
    }

    private func load() throws -> SymmetricKey {
        var request = query
        request[kSecReturnData as String] = true
        var result: CFTypeRef?
        let status = SecItemCopyMatching(request as CFDictionary, &result)
        guard status == errSecSuccess else { throw Failure.keychain(status) }
        guard let data = result as? Data, data.count == 32 else { throw Failure.invalid }
        return SymmetricKey(data: data)
    }

    func wrap(_ key: Data, context: Data) throws -> Data {
        guard key.count == 32, !context.isEmpty,
              let box = try AES.GCM.seal(key, using: load(), authenticating: context).combined
        else { throw Failure.invalid }
        return box
    }

    func unwrap(_ box: Data, context: Data) throws -> Data {
        guard box.count == 60, !context.isEmpty else { throw Failure.invalid }
        return try AES.GCM.open(AES.GCM.SealedBox(combined: box), using: load(), authenticating: context)
    }

    func delete() throws {
        let status = SecItemDelete(query as CFDictionary)
        guard status == errSecSuccess else { throw Failure.keychain(status) }
    }
}
