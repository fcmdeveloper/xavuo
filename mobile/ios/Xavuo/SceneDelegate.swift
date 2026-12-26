import React
import React_RCTAppDelegate
import ReactAppDependencyProvider
import UIKit

class SceneDelegate: RCTDefaultReactNativeFactoryDelegate, UIWindowSceneDelegate {
  private let shield = UIView()
  private let cover = UIView()
  private let explanation = UILabel()
  private let resume = UIButton(type: .system)
  private var recordingNotice = ""
  private var screenshotNotice = ""
  private var needsAcknowledgement = false

  func protectWords(_ notice: String, _ warning: String, _ button: String) {
    recordingNotice = notice
    screenshotNotice = warning
    if notice.isEmpty { needsAcknowledgement = false }
    resume.setTitle(button, for: .normal)
    updateCover()
  }

  private func observeCapture(_ window: UIWindow) {
    cover.backgroundColor = UIColor(red: 16/255, green: 24/255, blue: 32/255, alpha: 1)
    cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    cover.accessibilityViewIsModal = true
    explanation.textColor = .white
    explanation.numberOfLines = 0
    explanation.font = .preferredFont(forTextStyle: .headline)
    explanation.textAlignment = .center
    resume.tintColor = UIColor(red: 163/255, green: 244/255, blue: 206/255, alpha: 1)
    resume.addTarget(self, action: #selector(acknowledge), for: .touchUpInside)
    let stack = UIStackView(arrangedSubviews: [explanation, resume])
    stack.axis = .vertical
    stack.spacing = 24
    stack.translatesAutoresizingMaskIntoConstraints = false
    cover.addSubview(stack)
    NSLayoutConstraint.activate([
      stack.leadingAnchor.constraint(equalTo: cover.leadingAnchor, constant: 32),
      stack.trailingAnchor.constraint(equalTo: cover.trailingAnchor, constant: -32),
      stack.centerYAnchor.constraint(equalTo: cover.centerYAnchor)
    ])
    NotificationCenter.default.addObserver(self, selector: #selector(screenshotTaken),
      name: UIApplication.userDidTakeScreenshotNotification, object: nil)
    if #available(iOS 17.0, *) {
      window.registerForTraitChanges([UITraitSceneCaptureState.self]) { [weak self] (_: UIWindow, _: UITraitCollection) in
        self?.updateCover()
      }
    } else {
      NotificationCenter.default.addObserver(self, selector: #selector(updateCover),
        name: UIScreen.capturedDidChangeNotification, object: nil)
    }
  }

  @objc private func acknowledge() {
    needsAcknowledgement = false
    updateCover()
  }

  // iOS reports a still screenshot only after it has already been taken.
  @objc private func screenshotTaken() {
    guard !recordingNotice.isEmpty else { return }
    needsAcknowledgement = true
    updateCover()
  }

  @objc private func updateCover() {
    guard let window else { return }
    let captured: Bool
    if #available(iOS 17.0, *) {
      captured = window.traitCollection.sceneCaptureState == .active
    } else {
      captured = window.screen.isCaptured
    }
    guard !recordingNotice.isEmpty && (captured || needsAcknowledgement) else {
      cover.removeFromSuperview()
      return
    }
    explanation.text = captured ? recordingNotice : screenshotNotice
    resume.isHidden = captured
    cover.frame = window.bounds
    window.addSubview(cover)
    if shield.superview != nil { window.bringSubviewToFront(shield) }
  }

  func sceneWillResignActive(_ scene: UIScene) {
    guard let window else { return }
    shield.frame = window.bounds
    shield.backgroundColor = UIColor(red: 16/255, green: 24/255, blue: 32/255, alpha: 1)
    shield.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    window.addSubview(shield)
  }

  func sceneDidEnterBackground(_ scene: UIScene) {
    TestnetAlerts.shared.finishSync()
  }
  func sceneDidBecomeActive(_ scene: UIScene) {
    TestnetAlerts.shared.stopSync()
    updateCover()
    shield.removeFromSuperview()
  }

  var window: UIWindow?
  var reactNativeFactory: RCTReactNativeFactory?

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene else {
      return
    }

    dependencyProvider = RCTAppDependencyProvider()
    reactNativeFactory = RCTReactNativeFactory(delegate: self)
    window = UIWindow(windowScene: windowScene)
    if let window { observeCapture(window) }

    #if DEBUG
    let devMenuConfiguration = RCTDevMenuConfiguration(
      devMenuEnabled: true,
      shakeGestureEnabled: true,
      keyboardShortcutsEnabled: true
    )
    reactNativeFactory?.devMenuConfiguration = devMenuConfiguration
    #endif

    reactNativeFactory?.startReactNative(
      withModuleName: "Xavuo",
      in: window,
      connectionOptions: connectionOptions
    )


  }

  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    RCTLinkingManager.scene(scene, openURLContexts: URLContexts)
  }

  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    RCTLinkingManager.scene(scene, continue: userActivity)
  }

  override func bundleURL() -> URL? {
    #if DEBUG
    RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: "index")
    #else
    Bundle.main.url(forResource: "main", withExtension: "jsbundle")
    #endif
  }
}
