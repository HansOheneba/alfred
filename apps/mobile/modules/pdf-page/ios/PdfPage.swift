import PDFKit
internal import ExpoModulesCore

/// Draws a PDF's first page as a picture, since Alfred reads pictures.
class PdfPage: Module {
  private static let longestSide: CGFloat = 1800

  public func definition() -> ModuleDefinition {
    AsyncFunction("firstPage") { (url: URL) throws -> [String: Any] in
      guard let document = PDFDocument(url: url) else {
        throw Exception(name: "InvalidPdf", description: "That PDF didn't open.")
      }
      if document.isLocked { return ["locked": true] }
      guard let page = document.page(at: 0) else {
        throw Exception(name: "InvalidPdf", description: "That PDF has no pages.")
      }
      let picture = page.thumbnail(of: CGSize(width: Self.longestSide, height: Self.longestSide), for: .cropBox)
      let format = UIGraphicsImageRendererFormat()
      format.scale = 1
      format.opaque = true
      let bounds = CGRect(origin: .zero, size: picture.size)
      let drawn = UIGraphicsImageRenderer(size: picture.size, format: format).jpegData(withCompressionQuality: 0.9) { context in
        UIColor.white.setFill()
        context.fill(bounds)
        picture.draw(in: bounds)
      }
      let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).jpg")
      try drawn.write(to: file, options: .completeFileProtection)
      return ["locked": false, "uri": file.absoluteString, "pages": document.pageCount]
    }
  }
}
