// New versions come from the releases on GitHub. The archive is signed with a key that only the maintainer has; the app knows the other half.
import AppKit
import CryptoKit

final class Update {
  static let releases = "https://api.github.com/repos/ErfanMoheb/navazesh/releases/latest"
  static let signer =
    "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEiGGBgdTX/RC0b4c6L5hnW9Lw4ovj8/Xcja9aA22rENrlg2VKk85wymrKuxp7h/p13mMDt6xp8G/e9SLXvqLtrQ=="
  private struct Release: Decodable {
    struct Asset: Decodable {
      let name: String
      let browser_download_url: URL
      let size: Int
    }
    let tag_name: String
    let body: String?
    let assets: [Asset]
  }

  /// what the pages are told: {s: same | new | get | restart | fail, …}, see app/src/ui/Update.jsx
  var say: ([String: Any]) -> Void = { _ in }
  private let queue = DispatchQueue(label: "update")
  private var found: Release?
  private var busy = false
  private var watch: NSKeyValueObservation?
  private let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0"

  func check() {
    var request = URLRequest(url: URL(string: environment["NAVAZESH_RELEASES"] ?? Update.releases)!)
    request.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
    URLSession.shared.dataTask(with: request) { data, _, _ in
      guard let data, let release = try? JSONDecoder().decode(Release.self, from: data) else {
        self.say(["s": "fail", "msg": "No answer from GitHub. Is this Mac online?"])
        return
      }
      // versions are called v1.2.3; other releases hold models
      let number = String(release.tag_name.dropFirst())
      guard release.tag_name.hasPrefix("v"), number.compare(self.version, options: .numeric) == .orderedDescending else {
        self.say(["s": "same"])
        return
      }
      self.queue.async { self.found = release }
      let first = release.body?.split(separator: "\n").first { !$0.hasPrefix("#") && !$0.isEmpty }
      self.say(["s": "new", "version": number, "notes": String(first ?? "")])
    }.resume()
  }

  func install() {
    queue.async {
      guard !self.busy, let release = self.found else { return }
      self.busy = true
      do { try self.replace(release) } catch {
        self.say(["s": "fail", "msg": error.localizedDescription])
        self.busy = false
      }
    }
  }

  private func replace(_ release: Release) throws {
    let me = Bundle.main.bundleURL
    let folder = me.deletingLastPathComponent()
    guard !me.path.contains("/AppTranslocation/"), disk.isWritableFile(atPath: folder.path) else {
      throw Trouble("Move Navazesh to the Applications folder first, then try again.")
    }
    guard let zip = release.assets.first(where: { $0.name == "Navazesh.zip" }),
      let seal = release.assets.first(where: { $0.name == "Navazesh.zip.sig" })
    else { throw Trouble("This release has no archive for the Mac.") }

    let work = disk.temporaryDirectory.appendingPathComponent("navazesh-update-" + UUID().uuidString)
    try disk.createDirectory(at: work, withIntermediateDirectories: true)
    defer { try? disk.removeItem(at: work) }
    let archive = work.appendingPathComponent("Navazesh.zip")
    try fetch(zip.browser_download_url, to: archive) { self.say(["s": "get", "p": $0]) }
    let seals = work.appendingPathComponent("seal")
    try fetch(seal.browser_download_url, to: seals) { _ in }

    // only what the maintainer signed is ever opened
    let digest = SHA256.hash(data: try Data(contentsOf: archive, options: .alwaysMapped))
    guard let key = Data(base64Encoded: Update.signer), let signer = try? P256.Signing.PublicKey(derRepresentation: key),
      let signature = try? P256.Signing.ECDSASignature(derRepresentation: Data(contentsOf: seals)),
      signer.isValidSignature(signature, for: digest)
    else { throw Trouble("The signature of the new version is not right. Nothing was changed.") }

    let opened = work.appendingPathComponent("opened")
    try run("/usr/bin/ditto", "-x", "-k", archive.path, opened.path)
    let new = opened.appendingPathComponent("Navazesh.app")
    guard Bundle(url: new)?.bundleIdentifier == Bundle.main.bundleIdentifier else {
      throw Trouble("The archive holds another app.")
    }
    let next = folder.appendingPathComponent(".navazesh-" + UUID().uuidString + ".app")
    do {
      try disk.copyItem(at: new, to: next)
      try disk.trashItem(at: me, resultingItemURL: nil)
      try disk.moveItem(at: next, to: me)
    } catch {
      try? disk.removeItem(at: next)
      throw Trouble("The app could not be replaced: " + error.localizedDescription)
    }
    say(["s": "restart"])
    let shell = Process()
    shell.executableURL = URL(fileURLWithPath: "/bin/sh")
    shell.arguments = ["-c", "while /bin/kill -0 \(getpid()) 2>/dev/null; do sleep 0.2; done; /usr/bin/open \"$0\"", me.path]
    if !Test.on { try shell.run() }
    // through the run loop, not from inside a block of the main queue: the app saves first and needs that queue for it
    DispatchQueue.main.asyncAfter(deadline: .now() + 1) { RunLoop.main.perform(inModes: [.common]) { NSApp.terminate(nil) } }
    DispatchQueue.global().asyncAfter(deadline: .now() + 9) { exit(0) }
  }

  private func fetch(_ from: URL, to file: URL, _ say: @escaping (Double) -> Void) throws {
    let done = DispatchSemaphore(value: 0)
    var failure: Error?
    let task = URLSession.shared.downloadTask(with: from) { place, answer, error in
      if let place, (answer as? HTTPURLResponse).map({ $0.statusCode == 200 }) ?? true {
        do { try disk.moveItem(at: place, to: file) } catch { failure = error }
      } else {
        failure = Trouble("The new version could not be fetched. Try once more.")
      }
      done.signal()
    }
    watch = task.progress.observe(\.fractionCompleted) { p, _ in say(p.fractionCompleted) }
    task.resume()
    done.wait()
    watch = nil
    if let failure { throw failure }
  }
  private func run(_ command: String, _ arguments: String...) throws {
    let p = Process()
    p.executableURL = URL(fileURLWithPath: command)
    p.arguments = arguments
    try p.run()
    p.waitUntilExit()
    guard p.terminationStatus == 0 else { throw Trouble("The archive could not be opened.") }
  }
}
