// The window, and the bridge between the pages and the Mac. The pages ask with {id, op, …} (app/src/io/shell.js); every op is answered once.
import Cocoa
import UniformTypeIdentifiers
import WebKit

final class App: NSObject, NSApplicationDelegate, NSWindowDelegate, WKScriptMessageHandler, WKNavigationDelegate {
  private(set) var window: NSWindow!
  private(set) var view: DropView!
  private let work = DispatchQueue(label: "work", attributes: .concurrent)
  private let saving = DispatchQueue(label: "saving")
  /// everything that belongs to the user: ~/Library/Application Support/<bundle id>
  private lazy var data: URL = {
    if let test = environment["NAVAZESH_DATA"] { return URL(fileURLWithPath: test) }
    let folder = disk.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    return folder.appendingPathComponent(Bundle.main.bundleIdentifier ?? "Navazesh")
  }()
  private lazy var songs = Songs(data)
  private lazy var ear = Ear(songs)
  private lazy var kit = Recipes(data.appendingPathComponent("extra"))
  private lazy var player = Player()
  private lazy var update = Update()
  private var paper: Paper?
  private var awake: NSObjectProtocol?
  private var leaving = false
  private var ready = false
  private var early: [URL] = []  // files that were opened before the page was there

  // MARK: life of the app

  func applicationDidFinishLaunching(_ note: Notification) {
    try? disk.createDirectory(at: data, withIntermediateDirectories: true)
    sweep()
    let configuration = WKWebViewConfiguration()
    configuration.setURLSchemeHandler(Pages(extra: kit.folder), forURLScheme: "app")
    configuration.userContentController.add(self, name: "shell")
    configuration.mediaTypesRequiringUserActionForPlayback = []
    view = DropView(
      frame: NSRect(origin: .zero, size: Test.size ?? NSSize(width: 1360, height: 880)), configuration: configuration)
    view.navigationDelegate = self
    view.setValue(false, forKey: "drawsBackground")
    view.onDrop = { [weak self] in self?.bring($0) }

    window = NSWindow(
      contentRect: view.frame, styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
      backing: .buffered, defer: false)
    window.titlebarAppearsTransparent = true
    window.titleVisibility = .hidden
    window.title = "Navazesh"
    window.appearance = NSAppearance(named: .darkAqua)
    window.minSize = NSSize(width: 640, height: 560)
    window.contentView = view
    window.delegate = self
    window.isReleasedWhenClosed = false

    ear.stemsModel = { [kit] in
      let files = ["Manifest.json", "model.mlmodel", "weight.bin"].map { "stems-1/" + $0 }
      return files.allSatisfy(kit.has) ? kit.url("stems-1") : nil
    }
    ear.say = { [weak self] in self?.tell("__ear", $0) }
    player.say = { [weak self] in self?.tell("__player", $0) }
    update.say = { [weak self] in self?.tell("__upd", $0) }
    view.load(URLRequest(url: Pages.home))

    if Test.on {
      Test.run(self)
      return
    }
    window.center()
    window.setFrameAutosaveName("main")
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
  }
  /// removes big working files of a run that ended badly
  private func sweep() {
    let files = (try? disk.contentsOfDirectory(at: disk.temporaryDirectory, includingPropertiesForKeys: nil)) ?? []
    for file in files where file.lastPathComponent.hasPrefix("navazesh-") {
      let owner = Int32(file.lastPathComponent.dropFirst(9).prefix { $0.isNumber }) ?? 0
      if owner > 0 && kill(owner, 0) != 0 { try? disk.removeItem(at: file) }
    }
  }
  func applicationShouldHandleReopen(_ app: NSApplication, hasVisibleWindows: Bool) -> Bool {
    window.makeKeyAndOrderFront(nil)
    return true
  }
  /// a song that is being written goes on when the window is closed
  func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { ear.song == nil }
  func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool { true }
  func application(_ app: NSApplication, open urls: [URL]) { bring(urls) }
  func applicationShouldTerminate(_ app: NSApplication) -> NSApplication.TerminateReply {
    if leaving { return .terminateNow }
    leaving = true
    player.pause()
    script("window.dispatchEvent(new Event('pagehide'))")  // the page saves what it has
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
      self.saving.async { DispatchQueue.main.async { NSApp.reply(toApplicationShouldTerminate: true) } }
    }
    return .terminateLater
  }
  @objc func lookForUpdate() {
    window.makeKeyAndOrderFront(nil)
    script("window.__look&&window.__look()")
  }
  @objc func openRecording() { choose { if let file = $0 { self.bring([file]) } } }

  // MARK: talking with the pages

  private func script(_ s: String) {
    DispatchQueue.main.async { self.view.evaluateJavaScript(s, completionHandler: nil) }
  }
  private func json(_ value: Any) -> String {
    let data = try? JSONSerialization.data(withJSONObject: value, options: .fragmentsAllowed)
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? "null"
  }
  private func tell(_ name: String, _ value: Any) { script("window.\(name)&&window.\(name)(\(json(value)))") }
  private func answer(_ id: Int, _ value: Any? = nil) {
    script("window.__nativeResolve(\(id),true,\(value.map(json) ?? "null"))")
  }
  private func refuse(_ id: Int, _ error: Error) {
    script("window.__nativeResolve(\(id),false,\(json(error.localizedDescription)))")
  }
  private func own(_ name: String) throws -> URL {
    let file = data.appendingPathComponent(name).standardizedFileURL
    guard file.path.hasPrefix(data.standardizedFileURL.path + "/") else { throw Trouble("bad name") }
    return file
  }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    guard let text = message.body as? String,
      let o = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any],
      let id = o["id"] as? Int, let op = o["op"] as? String
    else { return }
    let string = { (key: String) in o[key] as? String ?? "" }
    let number = { (key: String) in (o[key] as? NSNumber)?.doubleValue }
    let files = (o["files"] as? [String] ?? []).filter {
      $0.range(of: "^[\\w.-]+/[\\w.-]+$", options: .regularExpression) != nil && !$0.contains("..")
    }
    func away(_ queue: DispatchQueue, _ act: @escaping () throws -> Any?) {
      queue.async { do { self.answer(id, try act()) } catch { self.refuse(id, error) } }
    }
    let heard: Ear.Done = { error, ok in error.map { self.refuse(id, $0) } ?? self.answer(id, ok) }

    switch op {
    case "load": away(saving) { try? String(contentsOf: self.own(string("name")), encoding: .utf8) }
    case "save":
      away(saving) {
        try Data(string("text").utf8).write(to: self.own(string("name")), options: .atomic)
        return true
      }

    case "songPick":
      choose { file in
        guard let file else { return self.answer(id) }
        self.script("window.__coming&&window.__coming()")
        Task { do { self.answer(id, try await self.songs.take(file)) } catch { self.refuse(id, error) } }
      }
    case "songHear": ear.hear(string("song"), like: string("like"), heard)
    case "songFull": ear.hear(string("song"), score: files.map(kit.url), heard)
    case "songStop":
      ear.stop()
      answer(id, true)
    case "songState": answer(id, ear.state)
    case "songDrop":
      away(work) {
        try self.songs.remove(string("song"))
        return true
      }

    case "fullState": answer(id, ["have": files.allSatisfy(kit.has), "busy": kit.busy])
    case "fullGet":
      away(work) {
        try self.kit.get(files) { part, what in self.tell("__get", ["p": part, "what": what]) }
        return true
      }
    case "fullStop":
      kit.stop()
      answer(id, true)

    case "saveAs":
      save(id, string("name"), (o["b64"] as? String).flatMap { Data(base64Encoded: $0) } ?? Data(string("text").utf8))
    case "print":
      paper = Paper(string("html"), named: string("name"), like: view, over: window) { error in
        error.map { self.refuse(id, $0) } ?? self.answer(id, true)
      }

    case "qSet":
      guard let item = o["item"] as? [String: Any], let song = item["id"] as? String, !song.isEmpty else {
        player.close()
        return answer(id, true)
      }
      do {
        let file = try songs.hasPart(song, string("part")) ?? songs.recording(song)
        player.open(
          file, id: song, title: item["title"] as? String ?? "", artist: item["artist"] as? String ?? "",
          at: number("pos") ?? 0, play: o["play"] as? Bool ?? true)
        answer(id, true)
      } catch { refuse(id, error) }
    case "qPlay":
      player.play()
      answer(id, true)
    case "qPause":
      player.pause()
      answer(id, true)
    case "qSeek":
      player.seek(number("pos") ?? 0)
      answer(id, true)
    case "qRate":
      player.speed(Float(number("rate") ?? 1))
      answer(id, true)

    case "awake":  // the display stays on while someone plays along
      if o["on"] as? Bool == true {
        awake =
          awake
          ?? ProcessInfo.processInfo.beginActivity(options: [.userInitiated, .idleDisplaySleepDisabled], reason: "playing along")
      } else if let now = awake {
        ProcessInfo.processInfo.endActivity(now)
        awake = nil
      }
      answer(id, true)
    case "theme":
      let dark = o["dark"] as? Bool == true
      window.backgroundColor =
        dark
        ? NSColor(srgbRed: 0.169, green: 0.039, blue: 0.071, alpha: 1)
        : NSColor(srgbRed: 0.357, green: 0.082, blue: 0.141, alpha: 1)
      answer(id, true)
    case "visit":
      if let url = URL(string: string("url")), url.scheme == "https", !Test.on { NSWorkspace.shared.open(url) }
      answer(id, true)
    case "updCheck":
      update.check()
      answer(id, true)
    case "updInstall":
      update.install()
      answer(id, true)
    case "ready":
      answer(id, true)
      ready = true
      let files = early
      early = []
      bring(files)
    default: answer(id)
    }
  }

  // MARK: files

  /// recordings that were dropped on the window, or opened with the app
  func bring(_ files: [URL]) {
    guard ready else {
      early += files
      return
    }
    guard !files.isEmpty else { return }
    if !Test.on { window.makeKeyAndOrderFront(nil) }
    script("window.__coming&&window.__coming()")
    Task {
      for file in files.prefix(20) {
        do { tell("__drop", try await songs.take(file)) } catch { tell("__drop", ["err": error.localizedDescription]) }
      }
    }
  }
  private func choose(_ done: @escaping (URL?) -> Void) {
    let panel = NSOpenPanel()
    panel.message = "Choose a recording"
    panel.prompt = "Listen"
    panel.allowedContentTypes = [.audio, .mpeg4Movie, .quickTimeMovie]
    panel.beginSheetModal(for: window) { done($0 == .OK ? panel.url : nil) }
  }
  /// a file for another program, for example MuseScore
  private func save(_ id: Int, _ name: String, _ content: Data) {
    let safe = name.replacingOccurrences(of: "/", with: " ").replacingOccurrences(of: ":", with: " ")
    if let folder = environment["NAVAZESH_SAVE"] {
      try? content.write(to: URL(fileURLWithPath: folder).appendingPathComponent(safe))
      return answer(id, true)
    }
    let panel = NSSavePanel()
    panel.nameFieldStringValue = safe
    panel.canCreateDirectories = true
    panel.beginSheetModal(for: window) { result in
      guard result == .OK, let file = panel.url else { return self.answer(id, false) }
      do {
        try content.write(to: file, options: .atomic)
        NSWorkspace.shared.activateFileViewerSelecting([file])
        self.answer(id, true)
      } catch { self.refuse(id, Trouble("It could not be saved here. Choose another folder.")) }
    }
  }

  // MARK: the pages stay in their own world

  func webView(
    _ view: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    decisionHandler(action.request.url?.scheme == "app" ? .allow : .cancel)
  }
  func webViewWebContentProcessDidTerminate(_ view: WKWebView) { view.reload() }
}
