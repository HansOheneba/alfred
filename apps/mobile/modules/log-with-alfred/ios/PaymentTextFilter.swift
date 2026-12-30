import Foundation

enum ScreenedText: Equatable, Sendable {
  case empty
  case skipped(SkipReason)
  case payment(String)
}

enum SkipReason: String, Equatable, Sendable {
  case credential
  case notPayment = "not_payment"
}

enum PaymentTextFilter {
  static let longestText = 4000

  static func screen(_ message: String) -> ScreenedText {
    let text = message.trimmingCharacters(in: .whitespacesAndNewlines)
    // Typing the faded word in Shortcuts, instead of picking the message, sends the word itself.
    if text.isEmpty || text.lowercased() == "message" { return .empty }
    guard
      let credential = regex(PaymentFilterPatterns.credential),
      let payment = regex(PaymentFilterPatterns.payment),
      let mask = regex(PaymentFilterPatterns.maskPattern)
    else { return .skipped(.notPayment) }

    let plain = asciiWords(text)
    if matches(credential, text) || matches(credential, plain) { return .skipped(.credential) }
    if text.utf16.count > longestText || !matches(payment, plain) { return .skipped(.notPayment) }
    let masked = NSMutableString(string: text)
    for match in mask.matches(in: plain, range: whole(plain)).reversed() {
      masked.replaceCharacters(in: match.range, with: mask.replacementString(for: match, in: plain, offset: 0, template: PaymentFilterPatterns.maskReplacement))
    }
    return .payment(masked as String)
  }

  // On iPhone \b, \w, \d and \s cover more characters than in JavaScript, where the patterns come from, so a code glued to one ("OTPé") would slip past.
  // Swaps those characters for ones both read alike, and keeps every position the same.
  private static func asciiWords(_ text: String) -> String {
    var plain = String.UnicodeScalarView()
    for scalar in text.unicodeScalars {
      if scalar == "\u{FEFF}" {
        plain.append("\u{A0}")
      } else if scalar.isASCII || scalar == "₵" || scalar == "¢" || (scalar.properties.isWhitespace && scalar != "\u{85}") {
        plain.append(scalar)
      } else {
        plain.append(contentsOf: repeatElement("·", count: UTF16.width(scalar)))
      }
    }
    return String(plain)
  }

  private static func regex(_ pattern: String) -> NSRegularExpression? {
    try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive])
  }

  private static func matches(_ regex: NSRegularExpression, _ text: String) -> Bool {
    regex.firstMatch(in: text, range: whole(text)) != nil
  }

  private static func whole(_ text: String) -> NSRange {
    NSRange(location: 0, length: text.utf16.count)
  }
}
