import Foundation
internal import ExpoModulesCore

class LogWithAlfred: Module {
  public func definition() -> ModuleDefinition {
    OnCreate { Self.sendWaiting() }
    OnAppBecomesActive { Self.sendWaiting() }

    AsyncFunction("saveKey") { (key: String, account: String, pass: String?, host: String, ai: Bool) async throws in
      guard let saved = AlfredKey(key: key, account: account, pass: pass, host: host, ai: ai) else {
        throw Exception(name: "InvalidKey", description: "That isn't a key from Alfred.")
      }
      try await PaymentOutbox.shared.save(saved)
      Self.sendWaiting()
    }

    AsyncFunction("allowAi") { (allowed: Bool) async throws in
      if try await PaymentOutbox.shared.allowAI(allowed) { Self.sendWaiting() }
    }

    AsyncFunction("clearKey") { () async throws in
      try await PaymentOutbox.shared.clear()
    }

    AsyncFunction("status") { () async throws -> [String: Any] in
      let status = try await PaymentOutbox.shared.status()
      var reply: [String: Any] = ["hasKey": status.hasKey, "hasRun": status.hasRun, "pending": status.pending, "needsAi": status.needsAI]
      if let run = status.lastRun {
        reply["lastRun"] = ["at": run.at.timeIntervalSince1970 * 1000, "result": run.result.rawValue]
      }
      return reply
    }

    AsyncFunction("linkKey") { () async in
      try? await PaymentOutbox.shared.link()
    }

    AsyncFunction("sendWaiting") { () async throws in
      try await PaymentOutbox.shared.sendWaiting()
    }
  }

  private static func sendWaiting() {
    Task { try? await PaymentOutbox.shared.sendWaiting() }
  }
}
