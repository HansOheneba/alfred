import Foundation

struct PaymentText: Codable, Equatable, Sendable {
  let id: UUID
  let text: String
  let receivedAt: Date
  // Optional, like anything added here: one text that can't be decoded empties the whole outbox.
  var needsAI: Bool?
}

enum AlfredNote: Equatable, Sendable {
  case payment(PaymentText)
  case skipped(SkipReason)
  case empty
  case link
}

enum AlfredAnswer: Equatable, Sendable {
  case taken
  case refused
  case keyRejected
  case failed
  case needsAI
  case later
}

protocol AlfredSending: Sendable {
  func send(_ note: AlfredNote, with key: AlfredKey, timeout: TimeInterval) async -> AlfredAnswer
}

final class AlfredServer: NSObject, AlfredSending, URLSessionTaskDelegate {
  func send(_ note: AlfredNote, with key: AlfredKey, timeout: TimeInterval) async -> AlfredAnswer {
    guard let request = try? Self.request(note, with: key, timeout: timeout) else { return .failed }
    let configuration = URLSessionConfiguration.ephemeral
    configuration.timeoutIntervalForResource = timeout
    let session = URLSession(configuration: configuration)
    defer { session.finishTasksAndInvalidate() }
    guard let (data, response) = try? await session.data(for: request, delegate: self), let http = response as? HTTPURLResponse else { return .later }
    return Self.answer(status: http.statusCode, body: data)
  }

  // Following a redirect would hand the text and the key to another address.
  func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest) async -> URLRequest? {
    nil
  }

  static func request(_ note: AlfredNote, with key: AlfredKey, timeout: TimeInterval) throws -> URLRequest {
    var request = URLRequest(url: key.host.appendingPathComponent("api/ingest/sms"), cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
    request.httpMethod = "POST"
    request.setValue("Bearer \(key.key)", forHTTPHeaderField: "Authorization")
    request.setValue(key.account, forHTTPHeaderField: "x-alfred-account")
    if let pass = key.pass { request.setValue(pass, forHTTPHeaderField: "x-vercel-protection-bypass") }
    switch note {
    case .payment(let item):
      let time = ISO8601DateFormatter()
      time.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
      if key.ai != true { request.setValue("no", forHTTPHeaderField: "x-alfred-ai") }
      request.httpBody = try JSONEncoder().encode(["text": item.text, "receivedAt": time.string(from: item.receivedAt)])
    case .skipped(let reason):
      request.setValue(reason.rawValue, forHTTPHeaderField: "x-alfred-skipped")
    case .link:
      request.setValue("1", forHTTPHeaderField: "x-alfred-link")
    case .empty:
      break
    }
    return request
  }

  static func answer(status: Int, body: Data) -> AlfredAnswer {
    struct Reply: Decodable {
      let ok: Bool
      let error: String?
    }
    // A Wi-Fi sign-in page also answers 200, so only Alfred's own reply counts.
    guard let reply = try? JSONDecoder().decode(Reply.self, from: body) else { return .later }
    if reply.ok && (200..<300).contains(status) { return .taken }
    switch reply.error {
    case "invalid_key", "missing_key": return .keyRejected
    case "dropped", "empty", "bad_request", "too_large": return .refused
    case "failed": return .failed
    case "needs_ai": return .needsAI
    default: return .later
    }
  }
}
