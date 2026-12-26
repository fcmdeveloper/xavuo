import Foundation
import CommonCrypto
import Security
import React
import UIKit
import AVFoundation

@objc(XavuoDevice)
final class XavuoDevice: NSObject {
  @objc static func requiresMainQueueSetup() -> Bool { false }
  @objc func scan(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    AVCaptureDevice.requestAccess(for: .video) { granted in
      DispatchQueue.main.async {
        guard granted, UIApplication.shared.applicationState == .active,
              let host = RCTPresentedViewController() else {
          reject("SCAN", "Camera unavailable", nil)
          return
        }
        let vc = ContactScanner()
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

  @objc func derive(_ pin: String, proof: String, resolver resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    do {
      guard pin.utf8.count == 6 else { throw DeviceKey.Failure.invalid }
      let challenge: String
      var salt: Data
      if proof.isEmpty {
        guard !FileManager.default.fileExists(atPath: try file().path) else { throw DeviceKey.Failure.invalid }
        let id = UUID()
        let key = DeviceKey(profile: id)
        try key.create()
        salt = try bytes(32)
        challenge = id.uuidString + "." + (try key.wrap(salt, context: context)).base64EncodedString()
      } else {
        let parts = proof.components(separatedBy: ".")
        guard parts.count == 2, let id = UUID(uuidString: parts[0]), let box = Data(base64Encoded: parts[1])
        else { throw DeviceKey.Failure.invalid }
        salt = try DeviceKey(profile: id).unwrap(box, context: context)
        challenge = proof
      }
      var key = [UInt8](repeating: 0, count: 32)
      defer { salt.resetBytes(in: 0..<salt.count); key.withUnsafeMutableBytes { $0.initializeMemory(as: UInt8.self, repeating: 0) } }
      let status = salt.withUnsafeBytes {
        CCKeyDerivationPBKDF(CCPBKDFAlgorithm(kCCPBKDF2), pin, pin.utf8.count,
          $0.bindMemory(to: UInt8.self).baseAddress, 32, CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256), 600000, &key, 32)
      }
      guard status == kCCSuccess else { throw DeviceKey.Failure.invalid }
      resolve(["proof": challenge, "key": Data(key).base64EncodedString()])
    } catch { reject("KEY", "Device key unavailable", nil) }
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
    NotificationCenter.default.addObserver(self, selector: #selector(cancel),
      name: UIApplication.didEnterBackgroundNotification, object: nil)
  }
  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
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
      finish(String(value.prefix(151)))
    }
  }
}
