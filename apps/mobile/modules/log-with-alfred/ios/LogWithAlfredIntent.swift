import AppIntents

struct LogWithAlfredIntent: AppIntent {
  static let title: LocalizedStringResource = "Log with Alfred"
  static let description = IntentDescription("Sends a payment text to Alfred. Codes and private messages are left out.")
  static let openAppWhenRun = false
  static let authenticationPolicy: IntentAuthenticationPolicy = .alwaysAllowed

  @available(iOS 26.0, macOS 26.0, *)
  static var supportedModes: IntentModes { .background }

  // Optional, because Shortcuts stops to ask for a missing required value, and nobody is there to answer.
  @Parameter(title: "Message", inputConnectionBehavior: .connectToPreviousIntentResult)
  var message: String?

  static var parameterSummary: some ParameterSummary {
    Summary("Log \(\.$message) with Alfred")
  }

  func perform() async throws -> some IntentResult & ReturnsValue<String> {
    .result(value: try await PaymentOutbox.shared.run(message).words)
  }
}

extension RunResult {
  var words: String {
    switch self {
    case .sent: "Sent to Alfred"
    case .skipped: "Not a payment"
    case .waiting: "Saved. Alfred will send it later"
    case .empty: "No message to read"
    case .needsAI: "Saved. Open Alfred to let AI read it"
    case .keyRejected: "Saved. Open Alfred to reconnect"
    case .signedOut: "Open Alfred and sign in"
    }
  }
}
