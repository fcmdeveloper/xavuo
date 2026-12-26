import Foundation
import UniformTypeIdentifiers
import Darwin
import ImageIO
import CommonCrypto
import Security
import React
import UIKit
import WebKit
import AVFoundation
import LocalAuthentication
import UserNotifications

@objc(XavuoDevice)
final class XavuoDevice: NSObject {
  @objc static func requiresMainQueueSetup() -> Bool { false }
  @objc func protectWords(_ notice: String, warning: String, button: String,
      resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    DispatchQueue.main.async {
      guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0.delegate as? SceneDelegate }).first
        else { reject("SCREEN", "Scene unavailable", nil); return }
      scene.protectWords(notice, warning, button)
      resolve(true)
    }
  }

  @objc func nftMedia(_ gateway: NSNumber, path: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    let hosts = ["ipfs.filebase.io", "ipfs.aleph.cloud", "gateway.pinata.cloud"]
    guard hosts.indices.contains(gateway.intValue), path.count <= 512,
          path.range(of: #"^(Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{50,110})(/[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,127})*\z"#, options: .regularExpression) != nil,
          let url = URL(string: "https://" + hosts[gateway.intValue] + "/ipfs/" + path) else { resolve(nil); return }
    let config = URLSessionConfiguration.ephemeral
    config.httpShouldSetCookies = false
    config.urlCredentialStorage = nil
    config.urlCache = nil
    config.timeoutIntervalForResource = 15
    let session = URLSession(configuration: config, delegate: NFTMedia(resolve), delegateQueue: nil)
    session.dataTask(with: url).resume()
    session.finishTasksAndInvalidate()
  }
  private let move = LocalMove()
  @objc func stopMove() { move.stop() }
  @objc func listenMove(_ resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    do { resolve(try move.listen()) } catch { reject("WIFI","Wi-Fi unavailable",nil) }
  }
  @objc func readMove(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    DispatchQueue.global().async {
      do { resolve(try self.move.read()) } catch { reject("WIFI","Transfer unavailable",nil) }
    }
  }
  @objc func sendMove(_ host: String, port: NSNumber, packet: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    DispatchQueue.global().async {
      do { try self.move.send(host,port.intValue,packet); resolve(true) } catch { reject("WIFI","Transfer unavailable",nil) }
    }
  }
  private var document: BackupPicker?
  @objc func backupDocument(_ payload:String, resolver resolve:@escaping RCTPromiseResolveBlock, rejecter reject:@escaping RCTPromiseRejectBlock) {
    DispatchQueue.main.async {
      guard self.document == nil, let host = RCTPresentedViewController() else {reject("FILE","Unavailable",nil);return}
      let delegate = BackupPicker()
      self.document = delegate
      delegate.finish = { [weak self] result in
        self?.document = nil
        if let result = result, result.isEmpty { reject("FILE","Unavailable",nil) } else { resolve(result) }
      }
      do {
        let picker: UIDocumentPickerViewController
        if payload.isEmpty {
          picker = UIDocumentPickerViewController(forOpeningContentTypes:[.data],asCopy:false)
        } else {
          guard payload.hasPrefix("XAVUO-BACKUP-1."), payload.utf8.count<=1600000 else { throw LocalMove.Failure.invalid }
          let url = FileManager.default.temporaryDirectory.appendingPathComponent("XAVUO-"+UUID().uuidString+".xavuo")
          delegate.file = url
          try Data(payload.utf8).write(to:url,options:[.atomic,.completeFileProtection])
          picker = UIDocumentPickerViewController(forExporting:[url],asCopy:true)
        }
        picker.delegate = delegate
        picker.modalPresentationStyle = .fullScreen
        host.present(picker,animated:true)
      } catch { delegate.complete("") }
    }
  }
  private var lab: WKWebView?
  @objc func mls(_ input: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    guard !input.isEmpty, input.utf8.count <= 180000, Data(base64Encoded: input)?.base64EncodedString() == input else { resolve(false); return }
    startMLS(input, resolve)
  }
  @objc func mlsCheck(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    startMLS(nil, resolve)
  }
  private func startMLS(_ input: String?, _ resolve: @escaping RCTPromiseResolveBlock) {
    DispatchQueue.main.async {
      guard self.lab == nil, let url = Bundle.main.url(forResource: "MLSCheck", withExtension: "html"),
            UIApplication.shared.applicationState == .active else { resolve(false); return }
      let configuration = WKWebViewConfiguration()
      configuration.websiteDataStore = .nonPersistent()
      if let input = input {
        let script = WKUserScript(source: "globalThis.xavuoInput='\(input)'", injectionTime: .atDocumentStart, forMainFrameOnly: true)
        configuration.userContentController.addUserScript(script)
      }
      let view = WKWebView(frame: .zero, configuration: configuration)
      self.lab = view
      let deadline = ProcessInfo.processInfo.systemUptime + 20
      func poll() {
        let status = view.title ?? ""
        if status == "mls-ok" || status == "mls-failed" || status == "mls-unavailable" ||
           ProcessInfo.processInfo.systemUptime > deadline || UIApplication.shared.applicationState != .active {
          view.stopLoading()
          self.lab = nil
          resolve(status == "mls-ok")
          return
        }
        if status == "mls-done", input != nil {
          view.evaluateJavaScript("globalThis.xavuoResult") { result, _ in
            view.stopLoading()
            self.lab = nil
            guard let value = result as? String, UIApplication.shared.applicationState == .active else { resolve(false); return }
            resolve(value)
          }
          return
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { poll() }
      }
      view.loadFileURL(url, allowingReadAccessTo: url)
      poll()
    }
  }
  @objc func scan(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    startScanner(false, resolve, reject)
  }
  @objc func scanMLS(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    startScanner(true, resolve, reject)
  }
  private func startScanner(_ group: Bool, _ resolve: @escaping RCTPromiseResolveBlock, _ reject: @escaping RCTPromiseRejectBlock) {
    AVCaptureDevice.requestAccess(for: .video) { granted in
      DispatchQueue.main.async {
        guard granted, UIApplication.shared.applicationState == .active,
              let host = RCTPresentedViewController() else {
          reject("SCAN", "Camera unavailable", nil)
          return
        }
        let vc = ContactScanner()
        vc.group = group
        vc.modalPresentationStyle = .fullScreen
        vc.result = { value in resolve(value) }
        host.present(vc, animated: true)
      }
    }
  }
  private let context = Data("XAVUO/testnet/mobile/v1".utf8)

  @objc func preferences(_ value: String, resolver resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    let store = UserDefaults.standard
    if value.count == 4 { store.set(value, forKey: "preferences") }
    resolve(store.string(forKey: "preferences") ?? "0001")
  }

  private func file() throws -> URL {
    let folder = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask,
      appropriateFor: nil, create: true).appendingPathComponent("Xavuo", isDirectory: true)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    var target = folder
    var attributes = URLResourceValues()
    attributes.isExcludedFromBackup = true
    try target.setResourceValues(attributes)
    return folder.appendingPathComponent("profile")
  }

  private func bytes(_ size: Int) throws -> Data {
    var out = [UInt8](repeating: 0, count: size)
    guard SecRandomCopyBytes(kSecRandomDefault, size, &out) == errSecSuccess else { throw DeviceKey.Failure.invalid }
    return Data(out)
  }

  @objc func copyMessage(_ text: String, resolver resolve: @escaping RCTPromiseResolveBlock,
                         rejecter reject: @escaping RCTPromiseRejectBlock) {
    guard !text.isEmpty, text.utf16.count <= 4096 else { reject("COPY", "Invalid text", nil); return }
    DispatchQueue.main.async {
      UIPasteboard.general.setItems([["public.utf8-plain-text": text]],
                                    options: [.localOnly: true, .expirationDate: Date().addingTimeInterval(120)])
      resolve(true)
    }
  }

  @objc func copyAddress(_ address: String, resolver resolve: @escaping RCTPromiseResolveBlock,
                         rejecter reject: @escaping RCTPromiseRejectBlock) {
    guard address.range(of: "^r[1-9A-HJ-NP-Za-km-z]{24,34}$", options: .regularExpression) != nil
    else { reject("COPY", "Invalid address", nil); return }
    DispatchQueue.main.async {
      UIPasteboard.general.setItems([["public.utf8-plain-text": address]], options: [.localOnly: true])
      resolve(true)
    }
  }

  @objc func random(_ resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    do { resolve(try bytes(48).base64EncodedString()) }
    catch { reject("RANDOM", "Randomness unavailable", nil) }
  }

  @objc func resetLocal(_ reason: String, resolver resolve: @escaping RCTPromiseResolveBlock,
                        rejecter reject: @escaping RCTPromiseRejectBlock) {
    DispatchQueue.main.async {
      let auth = LAContext()
      guard let expected = try? self.savedProof(),
            auth.canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) else {
        reject("RESET", "Device lock unavailable", nil); return
      }
      auth.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { ok, _ in
        DispatchQueue.main.async {
          guard ok else { resolve(false); return }
          do {
            guard try self.savedProof() == expected else { throw DeviceKey.Failure.invalid }
            let path = try self.file()
            TestnetAlerts.shared.stopSync()
            try TestnetAlerts.shared.configure("", high: 0, unread: 0, sound: false, label: "")
            let center = UNUserNotificationCenter.current()
            center.removeAllPendingNotificationRequests()
            center.removeAllDeliveredNotifications()
            UIApplication.shared.applicationIconBadgeNumber = 0
            let defaults = UserDefaults.standard
            for key in defaults.dictionaryRepresentation().keys where key.hasPrefix(self.service) || key == "preferences" {
              defaults.removeObject(forKey: key)
            }
            // Include retired PIN slots. Never issue an unscoped Keychain delete.
            for name in [self.service, "com.xavuo.testnet.device-access", "com.xavuo.testnet.cache.v3"] {
              let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                kSecAttrService as String: name, kSecAttrSynchronizable as String: false]
              let status = SecItemDelete(query as CFDictionary)
              guard status == errSecSuccess || status == errSecItemNotFound else { throw DeviceKey.Failure.invalid }
            }
            if let cache = try? self.avatarFolder() { try? FileManager.default.removeItem(at: cache) }
            try FileManager.default.removeItem(at: path)
            resolve(true)
          } catch { reject("RESET", "Local reset incomplete", nil) }
        }
      }
    }
  }

  private func avatarFolder() throws -> URL {
    try FileManager.default.url(for: .cachesDirectory, in: .userDomainMask,
      appropriateFor: nil, create: true).appendingPathComponent("xavuo-avatar-v1", isDirectory: true)
  }

  @objc func avatarCache(_ slot: String, operation: String, blob: String,
                         resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let folder = try avatarFolder()
      let fm = FileManager.default
      if operation == "clear" {
        if fm.fileExists(atPath: folder.path) { try fm.removeItem(at: folder) }
        resolve(NSNull()); return
      }
      guard slot.utf8.count == 64, slot.allSatisfy({ $0.isHexDigit }) else { throw DeviceKey.Failure.invalid }
      let url = folder.appendingPathComponent(slot)
      switch operation {
      case "read":
        guard fm.fileExists(atPath: url.path) else { resolve(NSNull()); return }
        let info = try url.resourceValues(forKeys: [.contentModificationDateKey, .fileSizeKey])
        guard let size = info.fileSize, (1...600000).contains(size),
              let date = info.contentModificationDate, (-86400.0...0.0).contains(date.timeIntervalSinceNow) else {
          try? fm.removeItem(at: url)
          resolve(NSNull()); return
        }
        resolve(try String(contentsOf: url, encoding: .ascii))
      case "write":
        guard blob.utf8.count <= 600000 else { throw DeviceKey.Failure.invalid }
        if blob.isEmpty {
          if fm.fileExists(atPath: url.path) { try fm.removeItem(at: url) }
        } else {
          try fm.createDirectory(at: folder, withIntermediateDirectories: true)
          try Data(blob.utf8).write(to: url, options: [.atomic, .completeFileProtection])
        }
        resolve(NSNull())
      default: throw DeviceKey.Failure.invalid
      }
    } catch { reject("AVATAR", "Avatar cache unavailable", nil) }
  }

  @objc func load(_ resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    do {
      let path = try file()
      guard FileManager.default.fileExists(atPath: path.path) else { resolve(NSNull()); return }
      resolve(try String(contentsOf: path, encoding: .utf8))
    } catch { reject("READ", "Local storage unavailable", nil) }
  }

  @objc func save(_ blob: String, resolver resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    do {
      guard blob.utf8.count <= 1048576 else { throw DeviceKey.Failure.invalid }
      try Data(blob.utf8).write(to: file(), options: [.atomic, .completeFileProtection])
      resolve(true)
    } catch { reject("WRITE", "Local storage unavailable", nil) }
  }

  @objc func vaultKey(_ value: String, context: String, resolver resolve: @escaping RCTPromiseResolveBlock,
                      rejecter reject: @escaping RCTPromiseRejectBlock) {
    DispatchQueue.global(qos: .userInitiated).async {
      guard (1...128).contains(value.utf16.count), var salt = Data(base64Encoded: context),
            (1...512).contains(salt.count) else {
        reject("VAULT", "Invalid key parameters", nil)
        return
      }
      var key = [UInt8](repeating: 0, count: 32)
      defer {
        salt.resetBytes(in: 0..<salt.count)
        key.withUnsafeMutableBytes { _ = $0.initializeMemory(as: UInt8.self, repeating: 0) }
      }
      let status = salt.withUnsafeBytes { buffer in
        CCKeyDerivationPBKDF(CCPBKDFAlgorithm(kCCPBKDF2), value, value.utf8.count,
          buffer.bindMemory(to: UInt8.self).baseAddress, buffer.count,
          CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256), 600000, &key, 32)
      }
      guard status == kCCSuccess else {
        reject("VAULT", "Key unavailable", nil)
        return
      }
      resolve(Data(key).base64EncodedString())
    }
  }

  private func makeProof() throws -> String {
    let id = UUID()
    let key = DeviceKey(profile: id)
    var salt = try bytes(32)
    defer { salt.resetBytes(in: 0..<salt.count) }
    try key.create()
    do { return id.uuidString + "." + (try key.wrap(salt, context: context)).base64EncodedString() }
    catch { try? key.delete(); throw error }
  }

  private func savedProof() throws -> String {
    guard let fields = try JSONSerialization.jsonObject(with: Data(contentsOf: file())) as? [Any],
          fields.count == 4, let proof = fields[1] as? String else { throw DeviceKey.Failure.invalid }
    return proof
  }

  @objc func preparePin(_ expected: String, resolver resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    do {
      guard try savedProof() == expected else { throw DeviceKey.Failure.invalid }
      resolve(try makeProof())
    } catch { reject("KEY", "Cannot prepare local key", nil) }
  }

  @objc func retirePin(_ id: String, resolver resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    do {
      guard let obsolete = UUID(uuidString: id),
            let current = UUID(uuidString: try savedProof().components(separatedBy: ".")[0]),
            current != obsolete else { throw DeviceKey.Failure.invalid }
      try DeviceKey(profile: obsolete).delete()
      resolve(true)
    } catch { reject("KEY", "Cannot retire local key", nil) }
  }

  @objc func derive(_ pin: String, proof: String, resolver resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    do {
      guard pin.utf8.count == 6 else { throw DeviceKey.Failure.invalid }
      if proof.isEmpty, FileManager.default.fileExists(atPath: try file().path) { throw DeviceKey.Failure.invalid }
      let challenge = proof.isEmpty ? try makeProof() : proof
      let parts = challenge.components(separatedBy: ".")
      guard parts.count == 2, let id = UUID(uuidString: parts[0]), let box = Data(base64Encoded: parts[1])
      else { throw DeviceKey.Failure.invalid }
      var salt = try DeviceKey(profile: id).unwrap(box, context: context)
      var key = [UInt8](repeating: 0, count: 32)
      defer { salt.resetBytes(in: 0..<salt.count); _ = key.withUnsafeMutableBytes { $0.initializeMemory(as: UInt8.self, repeating: 0) } }
      let status = salt.withUnsafeBytes {
        CCKeyDerivationPBKDF(CCPBKDFAlgorithm(kCCPBKDF2), pin, pin.utf8.count,
          $0.bindMemory(to: UInt8.self).baseAddress, 32, CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256), 600000, &key, 32)
      }
      guard status == kCCSuccess else { throw DeviceKey.Failure.invalid }
      resolve(["proof": challenge, "key": Data(key).base64EncodedString()])
    } catch { reject("KEY", "Device key unavailable", nil) }
  }

  // Explicit opt-in only. Separate from the PIN derivation and biometry slots.
  @objc func deviceAccess(_ id: String, action: String, value: String,
      resolver resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    guard let uuid = UUID(uuidString: id) else { reject("ACCESS", "Invalid profile", nil); return }
    var query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: "com.xavuo.testnet.device-access",
      kSecAttrAccount as String: uuid.uuidString,
      kSecAttrSynchronizable as String: false
    ]
    switch action {
    case "clear":
      let status = SecItemDelete(query as CFDictionary)
      if status == errSecSuccess || status == errSecItemNotFound { resolve(""); return }
    case "store":
      guard var data = Data(base64Encoded: value), data.count == 32 else { break }
      defer { data.resetBytes(in: 0..<data.count) }
      query[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
      query[kSecValueData as String] = data
      if SecItemAdd(query as CFDictionary, nil) == errSecSuccess { resolve(""); return }
    case "read":
      query[kSecReturnData as String] = true
      query[kSecUseAuthenticationUI as String] = kSecUseAuthenticationUIFail
      var result: CFTypeRef?
      let status = SecItemCopyMatching(query as CFDictionary, &result)
      if status == errSecItemNotFound { resolve(""); return }
      if status == errSecSuccess, var data = result as? Data, data.count == 32 {
        defer { data.resetBytes(in: 0..<data.count) }
        resolve(data.base64EncodedString())
        return
      }
    default: break
    }
    reject("ACCESS", "Device storage unavailable", nil)
  }

  private let service = "com.xavuo.testnet.biometry"
  private func bioQuery(_ id: String) -> [String: Any] {
    [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
     kSecAttrAccount as String: id]
  }

  @objc func hasBio(_ id: String, resolver resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    resolve(UserDefaults.standard.bool(forKey: service + id))
  }

  @objc func clearBio(_ id: String, resolver resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    let status = SecItemDelete(bioQuery(id) as CFDictionary)
    guard status == errSecSuccess || status == errSecItemNotFound else {
      reject("BIOMETRY", "Cannot remove credential", nil)
      return
    }
    UserDefaults.standard.removeObject(forKey: service + id)
    resolve(true)
  }

  @objc func biometric(_ id: String, value: String, title: String, cancel: String,
                       resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    let auth = LAContext()
    auth.localizedCancelTitle = cancel
    auth.localizedFallbackTitle = ""
    guard UUID(uuidString: id) != nil, auth.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil) else {
      reject("BIOMETRY", "Biometry unavailable", nil)
      return
    }
    let prompt = UUID()
    DispatchQueue.main.async {
      let scene = UIApplication.shared.connectedScenes.compactMap { $0.delegate as? SceneDelegate }.first
      scene?.showPrompt(prompt, reason: title)
    }
    auth.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: title) { success, _ in
      defer {
        auth.invalidate()
        DispatchQueue.main.async {
          // Keep the label in place until the inactive scene returns.
          for case let scene as UIWindowScene in UIApplication.shared.connectedScenes
            where scene.activationState == .foregroundActive {
            (scene.delegate as? SceneDelegate)?.clearPrompt(prompt)
          }
        }
      }
      guard success else { reject("BIOMETRY", "Authentication cancelled", nil); return }
      var query = self.bioQuery(id)
      query[kSecUseAuthenticationContext as String] = auth
      if value.isEmpty {
        query[kSecReturnData as String] = true
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
              var key = result as? Data, key.count == 32 else {
          reject("BIOMETRY", "Credential unavailable", nil); return
        }
        defer { key.resetBytes(in: 0..<key.count) }
        resolve(key.base64EncodedString())
      } else {
        guard let policy = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly,
                .biometryCurrentSet, nil), var key = Data(base64Encoded: value), key.count == 32 else {
          reject("BIOMETRY", "Credential unavailable", nil); return
        }
        defer { key.resetBytes(in: 0..<key.count) }
        query[kSecAttrAccessControl as String] = policy
        query[kSecValueData as String] = key
        guard SecItemAdd(query as CFDictionary, nil) == errSecSuccess else {
          reject("BIOMETRY", "Cannot store credential", nil); return
        }
        UserDefaults.standard.set(true, forKey: self.service + id)
        resolve("")
      }
    }
  }

  @objc func requestBadge(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    let center = UNUserNotificationCenter.current()
    center.requestAuthorization(options: [.badge, .alert, .sound]) { _, _ in
      center.getNotificationSettings { settings in resolve(settings.badgeSetting == .enabled && settings.alertSetting == .enabled) }
    }
  }
  @objc func badge(_ count: NSNumber, label: String, announce: Bool) {
    DispatchQueue.main.async {
      TestnetAlerts.shared.update(count: count.intValue, label: label, announce: announce)
    }
  }
  @objc func watchActivity(_ address: String, high: NSNumber, count: NSNumber, sound: Bool, label: String,
                           resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    DispatchQueue.main.async {
      do {
        try TestnetAlerts.shared.configure(address, high: high.intValue, unread: count.intValue, sound: sound, label: label)
        resolve(true)
      } catch { reject("ALERTS", "Refresh unavailable", nil) }
    }
  }
  @objc func demoAlert(_ label: String, count: NSNumber, sound: Bool,
                       resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    Task {
      do {
        try await TestnetAlerts.shared.notify(label: label, count: count.intValue + 1, sound: sound, demo: true)
        resolve(true)
      } catch { reject("ALERTS", "Notifications unavailable", nil) }
    }
  }

  private let tones = ["a-message", "message", "chat-message"]
  @objc func hasTones(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    resolve(tones.allSatisfy { Bundle.main.url(forResource: $0, withExtension: "wav") != nil })
  }
  private var chime: AVAudioPlayer?
  @objc func alertTone(_ choice: NSNumber) {
    DispatchQueue.main.async {
      self.chime?.stop()
      let tones = self.tones
      let index = choice.intValue - 1
      guard UIApplication.shared.applicationState == .active, tones.indices.contains(index),
            let url = Bundle.main.url(forResource: tones[index], withExtension: "wav") else { return }
      do {
        try AVAudioSession.sharedInstance().setCategory(.ambient)
        self.chime = try AVAudioPlayer(contentsOf: url)
        self.chime?.volume = 0.45
        self.chime?.play()
      } catch { self.chime = nil }
    }
  }

  @objc func tap(_ success: Bool) {
    DispatchQueue.main.async {
      if success { UINotificationFeedbackGenerator().notificationOccurred(.success) }
      else { UIImpactFeedbackGenerator(style: .light).impactOccurred() }
    }
  }
}

private final class ContactScanner: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
  var result: ((String?) -> Void)?
  var group = false
  private var transfer: String?
  private var frames: [Int: String] = [:]
  private let progress = UILabel()
  private let camera = AVCaptureSession()
  private let queue = DispatchQueue(label: "com.xavuo.testnet.scan")
  private lazy var preview = AVCaptureVideoPreviewLayer(session: camera)
  private let closeButton = UIButton(type: .close)

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .black
    preview.videoGravity = .resizeAspectFill
    view.layer.addSublayer(preview)
    closeButton.addTarget(self, action: #selector(cancel), for: .touchUpInside)
    view.addSubview(closeButton)
    if group {
      progress.text = "XAVUO  ·  MLS"
      progress.backgroundColor = UIColor.black.withAlphaComponent(0.8)
      progress.textColor = .white
      progress.font = .monospacedDigitSystemFont(ofSize: 17, weight: .semibold)
      progress.textAlignment = .center
      progress.layer.cornerRadius = 20
      progress.clipsToBounds = true
      view.addSubview(progress)
    }
    NotificationCenter.default.addObserver(self, selector: #selector(cancel),
      name: UIApplication.didEnterBackgroundNotification, object: nil)
  }
  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    progress.frame = CGRect(x: view.bounds.midX - 90, y: view.bounds.height - view.safeAreaInsets.bottom - 80, width: 180, height: 44)
    preview.frame = view.bounds
    closeButton.frame = CGRect(x: 18, y: view.safeAreaInsets.top + 10, width: 44, height: 44)
  }
  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    let output = AVCaptureMetadataOutput()
    guard let device = AVCaptureDevice.default(for: .video),
          let input = try? AVCaptureDeviceInput(device: device), camera.canAddInput(input),
          camera.canAddOutput(output) else { cancel(); return }
    camera.addInput(input)
    camera.addOutput(output)
    output.setMetadataObjectsDelegate(self, queue: .main)
    guard output.availableMetadataObjectTypes.contains(.qr) else { cancel(); return }
    output.metadataObjectTypes = [.qr]
    queue.async { [camera] in camera.startRunning() }
  }
  @objc private func cancel() { finish(nil) }
  private func finish(_ value: String?) {
    guard let done = result else { return }
    result = nil
    queue.async { [camera] in camera.stopRunning() }
    dismiss(animated: true) { done(value) }
  }
  func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput objects: [AVMetadataObject],
                      from connection: AVCaptureConnection) {
    if let value = (objects.first as? AVMetadataMachineReadableCodeObject)?.stringValue {
      guard group else { finish(String(value.prefix(151))); return }
      guard result != nil, value.utf8.count <= 430 else { return }
      let parts = value.split(separator: ":", omittingEmptySubsequences: false)
      guard parts.count == 5, parts[0] == "XVM1", parts[1].count == 24,
            let count = Int(parts[2]), (1...96).contains(count),
            let index = Int(parts[3]), (0..<count).contains(index), (1...384).contains(parts[4].utf8.count) else { return }
      let identifier = String(parts[1]) + ":" + String(count)
      guard transfer == nil || transfer == identifier, frames[index] == nil else { return }
      transfer = identifier
      frames[index] = value
      progress.text = "MLS  ·  \(frames.count) / \(count)"
      if frames.count == count {
        finish((0..<count).compactMap { frames[$0] }.joined(separator: "\n"))
      }
    }
  }
}

private final class NFTMedia: NSObject, URLSessionDataDelegate, @unchecked Sendable {
  private var data = Data()
  private let limit = 8 * 1024 * 1024
  private let resolve: RCTPromiseResolveBlock
  init(_ resolve: @escaping RCTPromiseResolveBlock) { self.resolve = resolve }
  func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
    completionHandler(nil)
  }
  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive chunk: Data) {
    guard data.count + chunk.count <= limit else { dataTask.cancel(); return }
    data.append(chunk)
  }
  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    guard error == nil, (task.response as? HTTPURLResponse)?.statusCode == 200 else { resolve(nil); return }
    if data.count <= 65536, let text = String(data:data, encoding:.utf8), text.trimmingCharacters(in:.whitespacesAndNewlines).first == "{" {
      resolve(text); return
    }
    guard data.starts(with:[137,80,78,71,13,10,26,10]) || data.starts(with:[255,216,255]),
          let source = CGImageSourceCreateWithData(data as CFData,nil),
          let props = CGImageSourceCopyPropertiesAtIndex(source,0,nil) as? [CFString:Any],
          let w = props[kCGImagePropertyPixelWidth] as? Int, let h = props[kCGImagePropertyPixelHeight] as? Int,
          (1...4096).contains(w), (1...4096).contains(h),
          let preview = CGImageSourceCreateThumbnailAtIndex(source,0,[kCGImageSourceCreateThumbnailFromImageAlways:true,kCGImageSourceThumbnailMaxPixelSize:224,kCGImageSourceCreateThumbnailWithTransform:true] as CFDictionary),
          let jpeg = UIImage(cgImage:preview).jpegData(compressionQuality:0.89) else { resolve(nil); return }
    resolve("data:image/jpeg;base64," + jpeg.base64EncodedString())
  }
}

private final class BackupPicker:NSObject, UIDocumentPickerDelegate {
  var finish: ((String?) -> Void)?
  var file: URL?
  func complete(_ result:String?) {
    if let file = file { try? FileManager.default.removeItem(at:file) }
    finish?(result)
    finish=nil
  }
  func documentPickerWasCancelled(_ controller:UIDocumentPickerViewController) { complete(nil) }
  func documentPicker(_ controller:UIDocumentPickerViewController,didPickDocumentsAt urls:[URL]) {
    if file != nil { complete("saved");return }
    guard let url=urls.first else {complete(nil);return}
    DispatchQueue.global().async {
      let scoped=url.startAccessingSecurityScopedResource()
      defer { if scoped { url.stopAccessingSecurityScopedResource() } }
      var result=""
      if let input=try? FileHandle(forReadingFrom:url) {
        defer { try? input.close() }
        if let data=try? input.read(upToCount:1600001), data.count<=1600000,
           let str=String(data:data,encoding:.ascii),str.hasPrefix("XAVUO-BACKUP-1.") { result=str }
      }
      DispatchQueue.main.async { [result] in self.complete(result) }
    }
  }
}

// A single length-prefixed encrypted packet, on the current Wi-Fi subnet only.
private final class LocalMove {
  enum Failure:Error { case invalid }
  private let lock=NSLock()
  private var listener:Int32 = -1
  private var active:Int32 = -1
  private var observer:NSObjectProtocol?
  init(){
    observer=NotificationCenter.default.addObserver(forName:UIApplication.didEnterBackgroundNotification, object:nil,queue:nil){[weak self] _ in self?.stop()}
  }
  deinit { if let observer=observer { NotificationCenter.default.removeObserver(observer) }; stop() }
  func stop(){
    lock.lock(); defer{lock.unlock()}
    if listener>=0 { Darwin.close(listener);listener = -1 }
    if active>=0 { Darwin.shutdown(active, SHUT_RDWR);active = -1 }
  }
  private func wifi() throws -> (sockaddr_in, UInt32) {
    var head:UnsafeMutablePointer<ifaddrs>?
    guard getifaddrs(&head)==0 else {throw Failure.invalid}
    defer{freeifaddrs(head)}
    var node=head
    while let p=node {
      let a=p.pointee
      node=a.ifa_next
      if String(cString:a.ifa_name)=="en0",let ptr=a.ifa_addr,Int32(ptr.pointee.sa_family)==AF_INET,let net=a.ifa_netmask {
        var ip=ptr.withMemoryRebound(to:sockaddr_in.self,capacity:1){$0.pointee}
        let mask=net.withMemoryRebound(to:sockaddr_in.self,capacity:1){$0.pointee.sin_addr.s_addr}
        let n=ip.sin_addr.s_addr.bigEndian
        guard mask != 0, n>>24==10 || n>>20==0xac1 || n>>16==0xc0a8 else {throw Failure.invalid}
        ip.sin_port=0
        return (ip,mask)
      }
    }
    throw Failure.invalid
  }
  private func open() throws -> Int32 {
    let fd=socket(AF_INET,SOCK_STREAM,0)
    guard fd>=0 else {throw Failure.invalid}
    var timeout=timeval(tv_sec:15,tv_usec:0)
    var flag:Int32=1
    setsockopt(fd,SOL_SOCKET,SO_NOSIGPIPE,&flag,4)
    setsockopt(fd,SOL_SOCKET,SO_RCVTIMEO,&timeout,socklen_t(MemoryLayout<timeval>.size))
    setsockopt(fd,SOL_SOCKET,SO_SNDTIMEO,&timeout,socklen_t(MemoryLayout<timeval>.size))
    return fd
  }
  private let size=socklen_t(MemoryLayout<sockaddr_in>.size)
  private func bindLocal(_ fd:Int32,_ address:sockaddr_in)throws{
    var ip=address
    let r=withUnsafePointer(to:&ip){p in p.withMemoryRebound(to:sockaddr.self,capacity:1){Darwin.bind(fd,$0,size)}}
    guard r==0 else {throw Failure.invalid}
  }
  func listen() throws -> String {
    stop()
    var (address,_)=try wifi()
    let fd=try open()
    do {
      try bindLocal(fd,address)
      var len=size
      let r=withUnsafeMutablePointer(to:&address){p in p.withMemoryRebound(to:sockaddr.self,capacity:1){getsockname(fd,$0,&len)}}
      guard r==0,Darwin.listen(fd,1)==0 else {throw Failure.invalid}
      lock.lock();listener=fd;lock.unlock()
      let n=address.sin_addr.s_addr.bigEndian
      let host=[24,16,8,0].map{String((n >> $0) & 255)}.joined(separator:".")
      return host+"|"+String(address.sin_port.bigEndian)
    }catch{Darwin.close(fd);throw error}
  }
  private func finish(_ fd:Int32){
    lock.lock();if active==fd {active = -1};lock.unlock()
    Darwin.close(fd)
  }
  func read() throws -> String {
    lock.lock()
    let server=listener
    listener = -1
    active=server
    lock.unlock()
    guard server>=0 else {throw Failure.invalid}
    var poller=pollfd(fd:server,events:Int16(POLLIN),revents:0)
    let deadline = ProcessInfo.processInfo.systemUptime + 180
    while ProcessInfo.processInfo.systemUptime < deadline {
      lock.lock();let cancelled = active != server;lock.unlock()
      if cancelled || poll(&poller,1,200) != 0 { break }
    }
    guard poller.revents & Int16(POLLIN) != 0 else {finish(server);throw Failure.invalid}
    var remote=sockaddr_in(),len=size
    let fd=withUnsafeMutablePointer(to:&remote){p in p.withMemoryRebound(to:sockaddr.self,capacity:1){Darwin.accept(server,$0,&len)}}
    finish(server)
    guard fd>=0 else {throw Failure.invalid}
    lock.lock();active=fd;lock.unlock()
    defer {finish(fd)}
    var timeout=timeval(tv_sec:15,tv_usec:0)
    setsockopt(fd,SOL_SOCKET,SO_RCVTIMEO,&timeout,socklen_t(MemoryLayout<timeval>.size))
    let (local,mask)=try wifi()
    guard remote.sin_addr.s_addr != local.sin_addr.s_addr, (remote.sin_addr.s_addr & mask)==(local.sin_addr.s_addr & mask) else {throw Failure.invalid}
    func exact(_ n:Int)throws->[UInt8]{
      var data=[UInt8](repeating:0,count:n)
      try data.withUnsafeMutableBytes{buf in
        var pos=0
        while pos<n {
          let got=recv(fd,buf.baseAddress!.advanced(by:pos),n-pos,0)
          guard got>0 else {throw Failure.invalid}
          pos+=got
        }
      }
      return data
    }
    let count=try exact(4).reduce(0){$0*256+Int($1)}
    guard (100...1600000).contains(count),let packet=String(bytes:try exact(count),encoding:.ascii) else {throw Failure.invalid}
    return packet
  }
  func send(_ host:String,_ port:Int,_ packet:String)throws{
    guard (10240...65535).contains(port),(100...1600000).contains(packet.utf8.count) else {throw Failure.invalid}
    let (local,mask)=try wifi()
    var dest=local
    guard inet_pton(AF_INET,host,&dest.sin_addr)==1,dest.sin_addr.s_addr != local.sin_addr.s_addr,
          (dest.sin_addr.s_addr & mask)==(local.sin_addr.s_addr & mask) else {throw Failure.invalid}
    dest.sin_port=UInt16(port).bigEndian
    let fd=try open()
    lock.lock();active=fd;lock.unlock()
    defer{finish(fd)}
    try bindLocal(fd,local)
    let result=withUnsafePointer(to:&dest){p in p.withMemoryRebound(to:sockaddr.self,capacity:1){Darwin.connect(fd,$0,size)}}
    guard result==0 else {throw Failure.invalid}
    var count=UInt32(packet.utf8.count).bigEndian
    var data=Data(bytes:&count,count:4)
    data.append(contentsOf:packet.utf8)
    try data.withUnsafeBytes{buf in
      var pos=0
      while pos<buf.count {
        let sent=Darwin.send(fd,buf.baseAddress!.advanced(by:pos),buf.count-pos,0)
        guard sent>0 else {throw Failure.invalid}
        pos+=sent
      }
    }
  }
}
