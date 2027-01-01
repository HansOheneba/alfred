import Foundation
import Security

struct AlfredKey: Codable, Equatable, Sendable {
  let key: String
  let account: String
  let pass: String?
  let host: URL
  // Whether AI may read this person's texts. Keys saved before anyone was asked don't have it, which means no.
  var ai: Bool?

  init?(key: String, account: String, pass: String?, host: String, ai: Bool = false) {
    guard
      key.range(of: "^alf_[A-Za-z0-9_-]{20,64}$", options: .regularExpression) != nil,
      account.range(of: "^[0-9a-f]{16}$", options: .regularExpression) != nil,
      let url = URL(string: host), let name = url.host,
      url.scheme == "https" || (url.scheme == "http" && ["localhost", "127.0.0.1"].contains(name))
    else { return nil }
    self.key = key
    self.account = account
    self.pass = pass
    self.host = url
    self.ai = ai
  }
}

protocol AlfredKeyStore: Sendable {
  func read() throws -> AlfredKey?
  func save(_ key: AlfredKey) throws
  func clear() throws
}

struct AlfredKeychain: AlfredKeyStore {
  struct Failure: LocalizedError {
    let status: OSStatus
    var errorDescription: String? {
      status == errSecInteractionNotAllowed ? "Unlock your iPhone once, then Alfred can log payments." : "Alfred couldn't read its key (\(status))."
    }
  }

  private var item: [String: Any] {
    [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "alfred.log-with-alfred", kSecAttrAccount as String: "key"]
  }

  func read() throws -> AlfredKey? {
    var found: CFTypeRef?
    let query = item.merging([kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]) { $1 }
    let status = SecItemCopyMatching(query as CFDictionary, &found)
    if status == errSecItemNotFound { return nil }
    guard status == errSecSuccess, let data = found as? Data else { throw Failure(status: status) }
    return try? JSONDecoder().decode(AlfredKey.self, from: data)
  }

  func save(_ key: AlfredKey) throws {
    let values: [String: Any] = [
      kSecValueData as String: try JSONEncoder().encode(key),
      kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
    ]
    var status = SecItemUpdate(item as CFDictionary, values as CFDictionary)
    if status == errSecItemNotFound { status = SecItemAdd(item.merging(values) { $1 } as CFDictionary, nil) }
    guard status == errSecSuccess else { throw Failure(status: status) }
  }

  func clear() throws {
    let status = SecItemDelete(item as CFDictionary)
    guard status == errSecSuccess || status == errSecItemNotFound else { throw Failure(status: status) }
  }
}
