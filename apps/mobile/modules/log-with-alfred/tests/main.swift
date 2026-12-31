import Foundation

final class Keys: AlfredKeyStore, @unchecked Sendable {
  var key: AlfredKey?
  func read() throws -> AlfredKey? { key }
  func save(_ key: AlfredKey) throws { self.key = key }
  func clear() throws { key = nil }
}

final class Server: AlfredSending, @unchecked Sendable {
  var answers: [AlfredAnswer] = []
  var usual = AlfredAnswer.taken
  var during: (@Sendable () async -> Void)?
  // Texts with this word are ones only AI can read, so Alfred turns them back while the key says no.
  var onlyAI: String?
  private(set) var notes: [AlfredNote] = []

  var texts: [PaymentText] { notes.compactMap { if case .payment(let item) = $0 { item } else { nil } } }

  func send(_ note: AlfredNote, with key: AlfredKey, timeout: TimeInterval) async -> AlfredAnswer {
    notes.append(note)
    var answer = answers.isEmpty ? usual : answers.removeFirst()
    if case .payment(let item) = note, let onlyAI, item.text.contains(onlyAI), key.ai != true { answer = .needsAI }
    let during = self.during
    self.during = nil
    await during?()
    return answer
  }
}

struct Phone {
  let keys = Keys()
  let server = Server()
  let file = FileManager.default.temporaryDirectory.appendingPathComponent("log-with-alfred-\(UUID().uuidString)/box.json")
  let outbox: PaymentOutbox

  init(signedIn: Bool = true) {
    keys.key = signedIn ? Phone.key("a") : nil
    outbox = PaymentOutbox(file: file, keys: keys, server: server)
  }

  static func key(_ letter: Character, account: String = "0123456789abcdef") -> AlfredKey {
    AlfredKey(key: "alf_" + String(repeating: letter, count: 32), account: account, pass: nil, host: "https://alfred.example.test")!
  }

  func reopened() -> PaymentOutbox { PaymentOutbox(file: file, keys: keys, server: server) }
  var saved: String { (try? String(contentsOf: file, encoding: .utf8)) ?? "" }
}

let lunch = "Payment made for GHS 25.00 to CHOP BAR Current Balance: GHS 100.00. Reference: lunch. Transaction ID: 52100000001."
let rent = "Payment received for GHS 40.00 from AMA MENSAH Current Balance: GHS 140.00. Reference: rent. Transaction ID: 52100000002."
let code = "Payment received for GHS 5.00 pending. Your OTP is 0099."

func check(_ name: String, _ passed: Bool) { print("\(passed ? "ok" : "FAIL") \(name)") }

func outboxChecks() async throws {
  do {
    let phone = Phone()
    let result = try await phone.outbox.run(lunch)
    let status = try await phone.outbox.status()
    check("a payment is sent once and not kept", result == .sent && phone.server.texts.count == 1 && status.pending == 0 && !phone.saved.contains("CHOP"))
    check("the last run says when and how, never the text", status.lastRun?.result == .sent && status.hasRun)
  }
  do {
    let phone = Phone()
    let coded = try await phone.outbox.run(code)
    let chat = try await phone.outbox.run("I still owe you the GHS 50 balance")
    check("a code or a private message sends only the reason", coded == .skipped && chat == .skipped && phone.server.notes == [.skipped(.credential), .skipped(.notPayment)])
    check("a code never touches the phone's storage", !phone.saved.contains("0099"))
  }
  do {
    let phone = Phone()
    phone.server.usual = .later
    let at = Date(timeIntervalSinceNow: -3600)
    let first = try await phone.outbox.run(lunch, now: at)
    let kept = try await phone.reopened().status()
    check("with no network the text waits, even if the app is closed", first == .waiting && kept.pending == 1 && kept.lastRun?.result == .waiting)
    check("a waiting text is stored with its long numbers cut", phone.saved.contains("CHOP BAR"))
    phone.server.usual = .taken
    let second = try await phone.reopened().run(rent)
    let after = try await phone.outbox.status()
    let lunches = phone.server.texts.filter { $0.text.contains("CHOP") }
    check("the next run sends it too", second == .sent && after.pending == 0 && lunches.count == 2)
    check("a retry carries the first time, so Alfred sees a repeat", Set(lunches.map(\.receivedAt)) == [at])
  }
  do {
    let phone = Phone()
    phone.server.usual = .later
    _ = try await phone.outbox.run(lunch)
    phone.server.usual = .taken
    try await phone.outbox.sendWaiting()
    try await phone.outbox.sendWaiting()
    let status = try await phone.outbox.status()
    check("opening the app sends it, once", phone.server.texts.count == 2 && status.pending == 0 && status.lastRun?.result == .sent)
  }
  do {
    let phone = Phone()
    let outbox = phone.outbox
    phone.server.during = { try? await outbox.sendWaiting() }
    _ = try await outbox.run(lunch)
    check("opening the app mid-send does not send it twice", phone.server.texts.count == 1)
  }
  do {
    let phone = Phone()
    phone.server.answers = [.failed]
    _ = try await phone.outbox.run(lunch)
    phone.server.answers = [.taken, .failed]
    _ = try await phone.outbox.run(rent)
    phone.server.answers = [.taken, .failed, .taken]
    _ = try await phone.outbox.run(rent)
    let status = try await phone.outbox.status()
    check("a text Alfred cannot read does not hold up the rest", status.pending == 1 && status.lastRun?.result == .sent)
  }
  do {
    let phone = Phone()
    phone.server.usual = .later
    _ = try await phone.outbox.run(lunch)
    _ = try await phone.outbox.run(rent)
    phone.server.usual = .taken
    phone.server.onlyAI = "CHOP"
    try await phone.outbox.sendWaiting()
    let held = try await phone.reopened().status()
    check("a text only AI can read waits, and the one behind it still goes", held.pending == 1 && held.needsAI == 1 && phone.server.texts.last?.text.contains("AMA") == true)
    let before = phone.server.texts.count
    try await phone.outbox.sendWaiting()
    let next = try await phone.outbox.run(rent)
    check("it isn't sent again while the answer is no", next == .sent && phone.server.texts.count == before + 1)
    let yes = try await phone.outbox.allowAI(true)
    let again = try await phone.outbox.allowAI(true)
    try await phone.outbox.sendWaiting()
    let sent = try await phone.outbox.status()
    check("a yes sends it, once", yes && !again && phone.server.texts.count == before + 2 && phone.server.texts.last?.text.contains("CHOP") == true && sent.pending == 0 && sent.needsAI == 0)
    let no = try await phone.outbox.allowAI(false)
    let result = try await phone.outbox.run(lunch)
    let stopped = try await phone.outbox.status()
    check("after a stop, texts only AI can read wait again and the rest go on", !no && result == .needsAI && stopped.hasKey && stopped.needsAI == 1 && stopped.lastRun?.result == .needsAI)
  }
  do {
    let phone = Phone()
    let outbox = phone.outbox
    phone.server.onlyAI = "CHOP"
    phone.server.during = { _ = try? await outbox.allowAI(true); try? await outbox.sendWaiting() }
    _ = try await outbox.run(lunch)
    let first = try await outbox.status()
    _ = try await outbox.allowAI(false)
    phone.server.answers = [.later]
    phone.server.onlyAI = nil
    _ = try await outbox.run(lunch)
    phone.server.onlyAI = "CHOP"
    phone.server.during = { _ = try? await outbox.allowAI(true); try? await outbox.sendWaiting() }
    try await outbox.sendWaiting()
    let second = try await outbox.status()
    check("a yes while a text is on its way still sends it", first.pending == 0 && first.lastRun?.result == .sent && second.pending == 0 && phone.server.texts.count == 5)
  }
  do {
    let phone = Phone(signedIn: false)
    let allowed = try await phone.outbox.allowAI(true)
    check("a yes with no key changes nothing", !allowed && phone.keys.key == nil)
  }
  do {
    let phone = Phone()
    let at = Date(timeIntervalSinceNow: -3600).timeIntervalSinceReferenceDate
    let old = #"{"texts":[{"id":"\#(UUID().uuidString)","text":"\#(lunch)","receivedAt":\#(at)}],"lastRun":{"at":\#(at),"result":"waiting"},"hasRun":true,"linked":true}"#
    try FileManager.default.createDirectory(at: phone.file.deletingLastPathComponent(), withIntermediateDirectories: true)
    try Data(old.utf8).write(to: phone.file)
    let status = try await phone.outbox.status()
    try await phone.outbox.sendWaiting()
    let after = try await phone.outbox.status()
    check("texts kept by an older app survive the update and are sent", status.pending == 1 && status.needsAI == 0 && status.hasRun && after.pending == 0 && phone.server.texts.map(\.text) == [lunch])
  }
  do {
    let phone = Phone()
    phone.server.usual = .keyRejected
    let result = try await phone.outbox.run(lunch)
    let broken = try await phone.outbox.status()
    phone.server.usual = .taken
    try await phone.outbox.save(Phone.key("b"))
    try await phone.outbox.sendWaiting()
    let fixed = try await phone.outbox.status()
    check("an old key is a problem, and a new key sends what waited", result == .keyRejected && broken.lastRun?.result == .keyRejected && broken.pending == 1 && fixed.pending == 0 && fixed.lastRun?.result == .sent)
  }
  do {
    let phone = Phone()
    phone.server.usual = .later
    _ = try await phone.outbox.run(lunch)
    try await phone.outbox.clear()
    let out = try await phone.outbox.status()
    let ran = try await phone.outbox.run(rent)
    check("signing out forgets the key and every waiting text", !out.hasKey && out.pending == 0 && out.lastRun == nil && !phone.saved.contains("CHOP"))
    check("signed out, nothing is sent or kept", ran == .signedOut && phone.server.texts.count == 1 && !phone.saved.contains("AMA"))
  }
  do {
    let phone = Phone()
    let outbox = phone.outbox
    phone.server.usual = .later
    phone.server.during = { try? await outbox.clear() }
    _ = try await outbox.run(lunch)
    let status = try await outbox.status()
    check("signing out mid-send leaves nothing behind", status.pending == 0 && status.lastRun == nil)
  }
  do {
    let phone = Phone()
    phone.server.usual = .later
    _ = try await phone.outbox.run(lunch)
    try await phone.outbox.save(Phone.key("c", account: "fedcba9876543210"))
    let status = try await phone.outbox.status()
    check("another account never gets the first one's texts", status.pending == 0)
  }
  do {
    let phone = Phone()
    phone.server.answers = [.later, .taken]
    for _ in 1...3 { try await phone.outbox.link() }
    let linked = try await phone.outbox.status()
    try await phone.outbox.save(Phone.key("b"))
    try await phone.outbox.link()
    check("linking tells Alfred once per key and is not a run", phone.server.notes == [.link, .link, .link] && !linked.hasRun && linked.lastRun == nil)
  }
  do {
    let phone = Phone()
    let result = try await phone.outbox.run(nil)
    check("a run with no message is told apart", result == .empty && phone.server.notes == [.empty])
  }
  do {
    let phone = Phone()
    phone.server.usual = .later
    _ = try await phone.outbox.run(lunch, now: Date(timeIntervalSinceNow: -45 * 86_400))
    let status = try await phone.outbox.status()
    check("a text too old to date is let go", status.pending == 0)
  }
  do {
    let phone = Phone()
    phone.server.usual = .later
    _ = try await phone.outbox.run(lunch)
    try FileManager.default.setAttributes([.posixPermissions: 0], ofItemAtPath: phone.file.path)
    let blocked = try? await phone.outbox.run(rent)
    try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: phone.file.path)
    let status = try await phone.outbox.status()
    check("a locked file is never overwritten", blocked == nil && status.pending == 1)
  }
}

func serverChecks() throws {
  let item = PaymentText(id: UUID(), text: "Payment made", receivedAt: Date(timeIntervalSince1970: 1_798_000_000.25))
  let key = AlfredKey(key: "alf_" + String(repeating: "a", count: 32), account: "0123456789abcdef", pass: "staging-pass", host: "https://alfred.example.test")!
  let sent = try AlfredServer.request(.payment(item), with: key, timeout: 5)
  let body = try JSONSerialization.jsonObject(with: sent.httpBody!) as! [String: String]
  check("the request is the one Alfred reads", sent.url?.absoluteString == "https://alfred.example.test/api/ingest/sms" && sent.httpMethod == "POST"
    && sent.value(forHTTPHeaderField: "Authorization") == "Bearer \(key.key)" && sent.value(forHTTPHeaderField: "x-alfred-account") == key.account
    && sent.value(forHTTPHeaderField: "x-vercel-protection-bypass") == "staging-pass" && body == ["text": "Payment made", "receivedAt": "2026-12-23T04:26:40.250Z"])
  let agreed = AlfredKey(key: key.key, account: key.account, pass: nil, host: "https://alfred.example.test", ai: true)!
  let withAI = try AlfredServer.request(.payment(item), with: agreed, timeout: 5)
  check("a text says no to AI until the key says yes", sent.value(forHTTPHeaderField: "x-alfred-ai") == "no" && withAI.value(forHTTPHeaderField: "x-alfred-ai") == nil)
  let older = try JSONDecoder().decode(AlfredKey.self, from: Data(#"{"key":"\#(key.key)","account":"0123456789abcdef","host":"https://alfred.example.test"}"#.utf8))
  let fromOlder = try AlfredServer.request(.payment(item), with: older, timeout: 5)
  check("a key saved by an older app still works, and means no", older.key == key.key && fromOlder.value(forHTTPHeaderField: "x-alfred-ai") == "no")
  let skipped = try AlfredServer.request(.skipped(.credential), with: key, timeout: 5)
  check("a skipped text sends no body", skipped.httpBody == nil && skipped.value(forHTTPHeaderField: "x-alfred-skipped") == "credential")
  let link = try AlfredServer.request(.link, with: key, timeout: 5)
  check("linking sends no body", link.httpBody == nil && link.value(forHTTPHeaderField: "x-alfred-link") == "1")
  let answer = { (status: Int, body: String) in AlfredServer.answer(status: status, body: Data(body.utf8)) }
  check("answers", answer(200, #"{"ok":true,"outcome":"logged"}"#) == .taken && answer(422, #"{"ok":false,"error":"dropped"}"#) == .refused
    && answer(401, #"{"ok":false,"error":"invalid_key"}"#) == .keyRejected && answer(500, #"{"ok":false,"error":"failed"}"#) == .failed
    && answer(422, #"{"ok":false,"error":"needs_ai"}"#) == .needsAI
    && answer(429, #"{"ok":false,"error":"rate_limited"}"#) == .later && answer(410, #"{"ok":false,"text":"off"}"#) == .later)
  check("a Wi-Fi sign-in page is not Alfred", answer(200, "<html>Sign in</html>") == .later && answer(401, "<html></html>") == .later)
  check("a key only goes to a safe address", AlfredKey(key: key.key, account: key.account, pass: nil, host: "http://alfred.example.test") == nil && AlfredKey(key: "nope", account: key.account, pass: nil, host: "https://alfred.example.test") == nil)
}

if CommandLine.arguments.dropFirst().first == "screen" {
  let texts = try JSONDecoder().decode([String].self, from: FileHandle.standardInput.readDataToEndOfFile())
  let screened: [[String: String]] = texts.map {
    switch PaymentTextFilter.screen($0) {
    case .empty: ["kind": "empty"]
    case .skipped(let reason): ["kind": "skipped", "reason": reason.rawValue]
    case .payment(let text): ["kind": "payment", "text": text]
    }
  }
  FileHandle.standardOutput.write(try JSONEncoder().encode(screened))
} else {
  try serverChecks()
  try await outboxChecks()
}
