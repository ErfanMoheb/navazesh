// Small things that every file here uses.
import Foundation
import WebKit

let disk = FileManager.default
let environment = ProcessInfo.processInfo.environment

/// Something that is told to the person in front of the Mac.
struct Trouble: LocalizedError {
  let text: String
  init(_ text: String) { self.text = text }
  var errorDescription: String? { text }
}

/// Serves the pages of the app as app://navazesh/…, and the big files of the studio kit below /extra/.
final class Pages: NSObject, WKURLSchemeHandler {
  static let home = URL(string: "app://navazesh/index.html")!
  let root = Bundle.main.resourceURL!.appendingPathComponent("www").standardizedFileURL
  let extra: URL
  private let types = [
    "html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8",
    "woff2": "font/woff2", "json": "application/json", "m4a": "audio/mp4",
  ]

  init(extra: URL) { self.extra = extra.standardizedFileURL }

  func webView(_ view: WKWebView, start task: WKURLSchemeTask) {
    let url = task.request.url!
    let path = url.path.count < 2 ? "/index.html" : url.path
    let kit = path.hasPrefix("/extra/")
    let folder = kit ? extra : root
    let file = folder.appendingPathComponent(kit ? String(path.dropFirst(7)) : path).standardizedFileURL
    guard file.path.hasPrefix(folder.path + "/"), let data = try? Data(contentsOf: file, options: .mappedIfSafe) else {
      task.didFailWithError(URLError(.fileDoesNotExist))
      return
    }
    let head = ["Content-Type": types[file.pathExtension] ?? "application/octet-stream", "Content-Length": "\(data.count)"]
    task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: head)!)
    task.didReceive(data)
    task.didFinish()
  }
  func webView(_ view: WKWebView, stop task: WKURLSchemeTask) {}
}

/// The window takes recordings that are dropped on it.
final class DropView: WKWebView {
  var onDrop: ([URL]) -> Void = { _ in }
  private func files(_ info: NSDraggingInfo) -> [URL] {
    let only: [NSPasteboard.ReadingOptionKey: Any] = [.urlReadingFileURLsOnly: true]
    return info.draggingPasteboard.readObjects(forClasses: [NSURL.self], options: only) as? [URL] ?? []
  }
  override func draggingEntered(_ info: NSDraggingInfo) -> NSDragOperation { files(info).isEmpty ? [] : .copy }
  override func draggingUpdated(_ info: NSDraggingInfo) -> NSDragOperation { files(info).isEmpty ? [] : .copy }
  override func prepareForDragOperation(_ info: NSDraggingInfo) -> Bool { !files(info).isEmpty }
  override func performDragOperation(_ info: NSDraggingInfo) -> Bool {
    let urls = files(info)
    if urls.isEmpty { return false }
    onDrop(urls)
    return true
  }
}
