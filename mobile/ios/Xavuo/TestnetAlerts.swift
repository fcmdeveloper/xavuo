import UIKit
import BackgroundTasks
import UserNotifications

// This cache is independent of the profile. Never open a session or load any keys here.
private struct Watch: Codable, Equatable {
  let address: String
  let high: Int
  let unread: Int
  let sound: Bool
  let label: String
  var notified: Int = 0
}

private final class FixedNode: NSObject, URLSessionTaskDelegate {
  func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                  newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
    completionHandler(nil)
  }
}

final class TestnetAlerts: NSObject, UNUserNotificationCenterDelegate {
  static let shared = TestnetAlerts()
  private let name = "com.xavuo.testnet.refresh"
  private let center = UNUserNotificationCenter.current()
  private var registered = false
  private var location: URL {
    FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
      .appendingPathComponent("public-watch.json")
  }
  private func current() -> Watch? {
    guard let data = try? Data(contentsOf: location) else { return nil }
    return try? JSONDecoder().decode(Watch.self, from: data)
  }
  private func save(_ watch: Watch) throws {
    var url = location
    try JSONEncoder().encode(watch).write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    var attrs = URLResourceValues()
    attrs.isExcludedFromBackup = true
    try url.setResourceValues(attrs)
  }

  func register() {
    center.delegate = self
    registered = BGTaskScheduler.shared.register(forTaskWithIdentifier: name, using: .main) { task in
      guard let watch = self.current() else { task.setTaskCompleted(success: true); return }
      try? self.schedule()
      let work = Task { @MainActor in
        do {
          let result = try await self.check(watch)
          try Task.checkCancellation()
          guard self.current() == watch, UIApplication.shared.applicationState == .background else {
            task.setTaskCompleted(success: true)
            return
          }
          if result.high > watch.notified {
            try await self.notify(label: watch.label, count: watch.unread + result.count, sound: watch.sound)
            if self.current() == watch {
              var updated = watch
              updated.notified = result.high
              try self.save(updated)
            }
          }
          task.setTaskCompleted(success: true)
        } catch { task.setTaskCompleted(success: false) }
      }
      task.expirationHandler = { work.cancel() }
    }
  }
  private func schedule() throws {
    let request = BGAppRefreshTaskRequest(identifier: name)
    request.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)
    try BGTaskScheduler.shared.submit(request)
  }
  func configure(_ address: String, high: Int, unread: Int, sound: Bool, label: String) throws {
    if address.isEmpty {
      if FileManager.default.fileExists(atPath: location.path) { try FileManager.default.removeItem(at: location) }
      BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: name)
      return
    }
    guard registered, UIApplication.shared.backgroundRefreshStatus == .available, high > 0 else {
      throw Failure.unavailable
    }
    var watch = Watch(address: address, high: high, unread: unread, sound: sound, label: label)
    let old = current()
    if old?.address == address { watch.notified = old?.notified ?? 0 }
    try schedule()
    if watch != old { try save(watch) }
  }

  func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                              withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
    completionHandler([.banner, .list, .badge])
  }

  func notify(label: String, count: Int, sound: Bool, demo: Bool = false) async throws {
    let content = UNMutableNotificationContent()
    content.title = "XAVUO Testnet"
    content.body = label
    content.badge = NSNumber(value: count)
    if sound { content.sound = .default }
    let trigger = demo ? UNTimeIntervalNotificationTrigger(timeInterval: 7, repeats: false) : nil
    try await center.add(UNNotificationRequest(identifier: demo ? "demo" : "messages", content: content, trigger: trigger))
  }

  func update(count: Int, label: String, announce: Bool) {
    center.removePendingNotificationRequests(withIdentifiers: ["demo"])
    center.removeDeliveredNotifications(withIdentifiers: ["demo","messages"])
    if #available(iOS 16.0, *) {
      center.setBadgeCount(count, withCompletionHandler: { _ in })
    } else { UIApplication.shared.applicationIconBadgeNumber = count }
    if announce && count > 0 {
      Task { try? await self.notify(label: label, count: count, sound: false) }
    }
  }

  private enum Failure: Error { case unavailable }
  private typealias Object = [String: Any]
  private func check(_ watch: Watch) async throws -> (high: Int, count: Int) {
    let config = URLSessionConfiguration.ephemeral
    config.timeoutIntervalForRequest = 10
    let session = URLSession(configuration: config, delegate: FixedNode(), delegateQueue: nil)
    let socket = session.webSocketTask(with: URL(string: "wss://s.altnet.rippletest.net:51233")!)
    socket.maximumMessageSize = 1_000_000
    socket.resume()
    defer { socket.cancel(with: .normalClosure, reason: nil); session.invalidateAndCancel() }
    let timeout = Task {
      try await Task.sleep(nanoseconds: 16_000_000_000)
      socket.cancel()
    }
    defer { timeout.cancel() }
    func call(_ id: Int, _ args: Object) async throws -> Object {
      try Task.checkCancellation()
      var request = args
      request["id"] = id
      request["api_version"] = 2
      let data = try JSONSerialization.data(withJSONObject: request)
      try await socket.send(.string(String(decoding: data, as: UTF8.self)))
      guard case let .string(text) = try await socket.receive(),
            let response = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? Object,
            response["id"] as? Int == id, response["status"] as? String == "success",
            let result = response["result"] as? Object else { throw Failure.unavailable }
      return result
    }
    let status = try await call(1, ["command": "server_info"])
    guard let info = status["info"] as? Object, info["network_id"] as? Int == 1,
          let ledger = info["validated_ledger"] as? Object, let upper = ledger["seq"] as? Int,
          let age = ledger["age"] as? Int, (0...45).contains(age) else { throw Failure.unavailable }
    if upper <= watch.high { return (0, 0) }
    let result = try await call(2, ["command": "account_tx", "account": watch.address,
      "ledger_index_min": watch.high + 1, "ledger_index_max": upper, "binary": false, "forward": false, "limit": 50])
    guard result["account"] as? String == watch.address, result["validated"] as? Bool == true,
          let rows = result["transactions"] as? [Object] else { throw Failure.unavailable }
    var newest = 0
    var seen = Set<String>()
    for row in rows.prefix(50) {
      guard let index = row["ledger_index"] as? Int, index > watch.high, index <= upper,
            row["validated"] as? Bool == true, let hash = row["hash"] as? String, hash.count == 64,
            let meta = row["meta"] as? Object, meta["TransactionResult"] as? String == "tesSUCCESS",
            meta["delivered_amount"] as? String == "1", let tx = row["tx_json"] as? Object,
            tx["TransactionType"] as? String == "Payment", tx["Destination"] as? String == watch.address,
            let from = tx["Account"] as? String, from != watch.address,
            let memos = tx["Memos"] as? [Object], memos.count == 1, let memo = memos[0]["Memo"] as? Object,
            let hex = memo["MemoData"] as? String, (616...2038).contains(hex.utf8.count),
            hex.hasPrefix("01"), hex.dropFirst(34).hasPrefix("0001"), hex.dropFirst(102).hasPrefix("58563033")
            else { continue }
      seen.insert(hash)
      newest = max(newest, index)
    }
    return (newest, seen.count)
  }
}
