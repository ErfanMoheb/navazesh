// Runs the real app silently and off screen, for tests and for the pictures in the README:
//   NAVAZESH_TEST=steps.js NAVAZESH_OUT=folder NAVAZESH_DATA=/tmp/x [NAVAZESH_SONG=file] [NAVAZESH_SIZE=1440x900] Navazesh.app/Contents/MacOS/Navazesh
// steps.js is the body of an async function that can use wait(ms), until(f) and shot(name). What it returns lands in result.txt.
import Cocoa
import WebKit

enum Test {
  static let on = environment["NAVAZESH_TEST"] != nil
  static var size: NSSize? {
    let n = environment["NAVAZESH_SIZE"]?.split(separator: "x").compactMap { Double($0) } ?? []
    return n.count == 2 ? NSSize(width: n[0], height: n[1]) : nil
  }
  private static let helpers = """
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (f, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = f(); if (v) return v; await wait(100); } return null; };
    const shot = (n) => new Promise((r) => { window.__shotDone = r; window.__shot = n; });

    """

  static func run(_ app: App) {
    let out = URL(fileURLWithPath: environment["NAVAZESH_OUT"] ?? "/tmp/navazesh-test")
    try? disk.createDirectory(at: out, withIntermediateDirectories: true)
    app.window.setFrameOrigin(NSPoint(x: -6000, y: -6000))
    app.window.orderBack(nil)
    let steps = (try? String(contentsOfFile: environment["NAVAZESH_TEST"] ?? "", encoding: .utf8)) ?? "return 'no steps'"
    func finish(_ text: String) {
      try? text.write(to: out.appendingPathComponent("result.txt"), atomically: true, encoding: .utf8)
      exit(0)
    }
    Timer.scheduledTimer(withTimeInterval: 0.2, repeats: true) { _ in
      app.view.evaluateJavaScript("(()=>{const n=window.__shot||'';window.__shot='';return n})()") { name, _ in
        guard let name = name as? String, !name.isEmpty else { return }
        app.view.takeSnapshot(with: nil) { image, _ in
          if let tiff = image?.tiffRepresentation, let bitmap = NSBitmapImageRep(data: tiff) {
            try? bitmap.representation(using: .png, properties: [:])?.write(to: out.appendingPathComponent(name + ".png"))
          }
          app.view.evaluateJavaScript("window.__shotDone()")
        }
      }
    }
    if let song = environment["NAVAZESH_SONG"] {
      DispatchQueue.main.asyncAfter(deadline: .now() + 2) { app.bring([URL(fileURLWithPath: song)]) }
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) {
      let run = """
        window.__test = (async () => {\(helpers + steps)
        })().then((v) => (window.__result = String(v)), (e) => (window.__result = 'ERROR ' + e)); 0
        """
      app.view.evaluateJavaScript(run) { _, error in if let error { finish("ERROR \(error)") } }
      Timer.scheduledTimer(withTimeInterval: 0.2, repeats: true) { _ in
        app.view.evaluateJavaScript("window.__result ?? ''") { result, _ in
          if let result = result as? String, !result.isEmpty { finish(result) }
        }
      }
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + (Double(environment["NAVAZESH_MAX"] ?? "") ?? 150)) { finish("TIMEOUT") }
  }
}
