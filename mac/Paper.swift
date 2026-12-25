// The sheet on paper: a page of its own, out of sight, that goes to the print panel, where it can also be saved as a PDF.
import WebKit

final class Paper: NSObject, WKNavigationDelegate {
  private let view: WKWebView
  private let window: NSWindow
  private let name: String
  private let done: (Error?) -> Void

  init(_ html: String, named name: String, like parent: WKWebView, over window: NSWindow, _ done: @escaping (Error?) -> Void) {
    self.name = name
    self.window = window
    self.done = done
    view = WKWebView(frame: NSRect(x: 0, y: 0, width: 794, height: 1123), configuration: parent.configuration)
    super.init()
    view.navigationDelegate = self
    view.loadHTMLString(html, baseURL: Pages.home.deletingLastPathComponent())
  }
  func webView(_ view: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    done(Trouble("The page for the printer could not be made."))
  }
  func webView(_ view: WKWebView, didFinish navigation: WKNavigation!) {
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [self] in
      let a4 = NSPrintInfo(dictionary: [:])
      a4.paperSize = NSSize(width: 595.28, height: 841.89)
      (a4.topMargin, a4.bottomMargin, a4.leftMargin, a4.rightMargin) = (0, 0, 0, 0)
      a4.horizontalPagination = .fit
      a4.verticalPagination = .automatic
      if let file = environment["NAVAZESH_PDF"] {  // for the tests: a file in place of the panel
        a4.jobDisposition = .save
        a4.dictionary()[NSPrintInfo.AttributeKey.jobSavingURL] = URL(fileURLWithPath: file)
      }
      let print = view.printOperation(with: a4)
      print.view?.frame = view.bounds
      print.jobTitle = name
      print.showsPrintPanel = !Test.on
      print.showsProgressPanel = !Test.on
      done(nil)
      print.runModal(for: window, delegate: nil, didRun: nil, contextInfo: nil)
    }
  }
}
