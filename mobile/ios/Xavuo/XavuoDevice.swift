import Foundation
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
    auth.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: title) { success, _ in
      defer { auth.invalidate() }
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
