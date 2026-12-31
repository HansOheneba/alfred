import Foundation

enum RunResult: String, Codable, Sendable {
  case sent
  case skipped
  case waiting
  case empty
  case needsAI = "needs_ai"
  case keyRejected = "key_rejected"
  case signedOut = "signed_out"
}

struct LastRun: Codable, Equatable, Sendable {
  var at: Date
  var result: RunResult
}

struct OutboxStatus: Equatable, Sendable {
  let hasKey: Bool
  let hasRun: Bool
  let lastRun: LastRun?
  let pending: Int
  let needsAI: Int
}

actor PaymentOutbox {
  static let shared = PaymentOutbox(
    file: URL.applicationSupportDirectory.appendingPathComponent("log-with-alfred.json"),
    keys: AlfredKeychain(),
    server: AlfredServer()
  )

  // Alfred ignores the time on a text older than 45 days, and would log it as today's.
  static let longestWait: TimeInterval = 44 * 86_400
  static let mostTexts = 200

  private struct Box: Codable {
    var texts: [PaymentText] = []
    var lastRun: LastRun?
    var hasRun = false
    var linked = false

    mutating func note(_ result: RunResult, at time: Date) {
      hasRun = true
      if let lastRun, lastRun.at > time { return }
      lastRun = LastRun(at: time, result: result)
    }
  }

  private let file: URL
  private let keys: any AlfredKeyStore
  private let server: any AlfredSending
  private var sending: Set<UUID> = []

  init(file: URL, keys: any AlfredKeyStore, server: any AlfredSending) {
    self.file = file
    self.keys = keys
    self.server = server
  }

  func run(_ message: String?, now: Date = Date()) async throws -> RunResult {
    guard let key = try keys.read() else {
      try change { $0.hasRun = true }
      return .signedOut
    }
    let deadline = Date().addingTimeInterval(25)
    let result: RunResult
    switch PaymentTextFilter.screen(message ?? "") {
    case .empty:
      result = await tell(.empty, key, otherwise: .empty)
    case .skipped(let reason):
      result = await tell(.skipped(reason), key, otherwise: .skipped)
    case .payment(let text):
      let item = PaymentText(id: UUID(), text: text, receivedAt: now)
      try change { box in
        box.texts = Array((box.texts + [item]).suffix(Self.mostTexts))
        box.note(.waiting, at: now)
      }
      sending.insert(item.id)
      result = try settle(item, await server.send(.payment(item), with: key, timeout: 18))
    }
    guard try holds(key) else { return result }
    try change { $0.note(result, at: now) }
    if result == .sent || result == .skipped || result == .needsAI { try? await sendWaiting(until: deadline) }
    return result
  }

  func sendWaiting(until deadline: Date = Date().addingTimeInterval(60)) async throws {
    var tried: Set<UUID> = []
    while let key = try keys.read() {
      let timeout = min(deadline.timeIntervalSinceNow, 18)
      let waiting = try load().texts.filter { !tried.contains($0.id) && !sending.contains($0.id) }
      guard timeout > 1, let item = waiting.first(where: { key.ai == true || $0.needsAI != true }) else { return }
      tried.insert(item.id)
      sending.insert(item.id)
      let answer = await server.send(.payment(item), with: key, timeout: timeout)
      let result = try settle(item, answer)
      guard try holds(key) else { continue }
      // They said yes while this one was on its way, so it goes again.
      if answer == .needsAI, key.ai != true { tried.remove(item.id) }
      if result != .waiting {
        try change { box in
          let old = box.lastRun?.result
          if old == .waiting || old == .keyRejected || (old == .needsAI && key.ai == true) { box.lastRun?.result = result }
        }
      }
      if answer == .keyRejected || answer == .later { return }
    }
  }

  func save(_ key: AlfredKey) throws {
    let before = try keys.read()
    if before?.account != key.account { try forget() }
    try keys.save(key)
    try change { box in
      box.linked = false
      if box.lastRun?.result == .keyRejected { box.lastRun?.result = .waiting }
    }
  }

  // True when texts that waited for a yes can go.
  func allowAI(_ allowed: Bool) throws -> Bool {
    guard var key = try keys.read(), (key.ai == true) != allowed else { return false }
    key.ai = allowed
    try keys.save(key)
    return allowed
  }

  // Alfred also turns on its chat mentions when it hears this, so a second one would undo someone turning them off.
  func link() async throws {
    guard let key = try keys.read(), try !load().linked else { return }
    let answer = await server.send(.link, with: key, timeout: 10)
    if answer == .taken, try holds(key) { try change { $0.linked = true } }
  }

  func clear() throws {
    try keys.clear()
    try forget()
  }

  func status() throws -> OutboxStatus {
    let box = try load()
    let key = try keys.read()
    let needsAI = key?.ai == true ? 0 : box.texts.filter { $0.needsAI == true }.count
    return OutboxStatus(hasKey: key != nil, hasRun: box.hasRun, lastRun: box.lastRun, pending: box.texts.count, needsAI: needsAI)
  }

  // Whether AI is allowed can change while a text is on its way. That isn't a sign-out.
  private func holds(_ key: AlfredKey) throws -> Bool { try keys.read()?.key == key.key }

  private func tell(_ note: AlfredNote, _ key: AlfredKey, otherwise result: RunResult) async -> RunResult {
    await server.send(note, with: key, timeout: 10) == .keyRejected ? .keyRejected : result
  }

  private func settle(_ item: PaymentText, _ answer: AlfredAnswer) throws -> RunResult {
    sending.remove(item.id)
    if answer == .taken || answer == .refused { try change { $0.texts.removeAll { $0.id == item.id } } }
    if answer == .needsAI {
      try change { box in
        if let index = box.texts.firstIndex(where: { $0.id == item.id }) { box.texts[index].needsAI = true }
      }
    }
    switch answer {
    case .taken: return .sent
    case .refused: return .skipped
    case .keyRejected: return .keyRejected
    case .needsAI: return .needsAI
    case .failed, .later: return .waiting
    }
  }

  private func forget() throws {
    try change { box in
      box.texts = []
      box.lastRun = nil
    }
  }

  private func load() throws -> Box {
    guard FileManager.default.fileExists(atPath: file.path) else { return Box() }
    let saved = try Data(contentsOf: file)
    var box = (try? JSONDecoder().decode(Box.self, from: saved)) ?? Box()
    box.texts.removeAll { $0.receivedAt.timeIntervalSinceNow < -Self.longestWait }
    return box
  }

  private func change(_ edit: (inout Box) -> Void) throws {
    var box = try load()
    edit(&box)
    try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
    var options: Data.WritingOptions = [.atomic]
    #if os(iOS)
    options.insert(.completeFileProtectionUntilFirstUserAuthentication)
    #endif
    try JSONEncoder().encode(box).write(to: file, options: options)
    var kept = file
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    try? kept.setResourceValues(values)
  }
}
