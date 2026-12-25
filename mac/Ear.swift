// Hears a song: samples, then (with the studio kit) the instruments apart, then the engine in engine/. One song at a time, on a thread of its own.
import Foundation

final class Ear {
  /// what the pages are told: 1 opening, 5 instruments apart, 2 notes, 3 beats, 6 singer, 4 full score
  enum Step: Int { case none, open, notes, beats, score, apart, singer }
  typealias Done = (Error?, Bool) -> Void

  let songs: Songs
  private let queue = DispatchQueue(label: "ear", qos: .userInitiated)
  private(set) var song: String?
  private var stopped = false
  private var step = Step.none
  private var part = 0.0
  private var told = 0.0
  private var waiting: [Done] = []
  var say: ([String: Any]) -> Void = { _ in }
  /// the model that takes the instruments apart, once it is there
  var stemsModel: () -> URL? = { nil }

  init(_ songs: Songs) { self.songs = songs }
  var state: [String: Any]? { song.map { ["id": $0, "step": step.rawValue, "part": part] } }
  func stop() { stopped = true }

  private struct Apart {
    let info: [String: Any]
    let notes, band, voice: URL?
  }
  private func temporary(_ name: String) -> URL {
    disk.temporaryDirectory.appendingPathComponent("navazesh-\(getpid())\(name).pcm")
  }

  /// A song with more than a piano: the piano and the singer each for themselves. nil = stopped
  private func takeApart(_ pcm: URL, _ model: URL, _ like: String) throws -> Apart? {
    let net = try Stems(Stems.ready(model))
    guard let taste = try net.taste(pcm, { self.at(.apart, 0.08 * $0) }) else { return nil }
    let keys = taste["keys"] ?? 0
    let voice = taste["vocal"] ?? 0
    let solo = like == "all" || (like != "piano" && keys > 0.93 && voice < 0.02)
    let piano = like == "piano" || (like != "band" && keys > 0.1)
    let sings = !solo && voice > 0.05
    let info: [String: Any] = [
      "v": 1, "kind": solo ? "solo" : piano ? "piano" : "band", "voice": sings,
      "share": taste.mapValues { ($0 * 1000).rounded() / 1000 },
    ]
    if solo { return Apart(info: info, notes: nil, band: nil, voice: nil) }

    let notesFile = temporary("-notes")
    let bandFile = temporary("-band")
    let voiceFile = temporary("-voice")
    let chosen = piano ? ["keys"] : ["vocal", "drums"]
    var outputs = [
      Stems.Output(to: notesFile, stems: chosen, inverted: !piano), Stems.Output(to: bandFile, stems: chosen, inverted: piano),
    ]
    if sings { outputs.append(Stems.Output(to: voiceFile, stems: ["vocal"], inverted: false)) }
    guard try net.run(pcm, outputs, { self.at(.apart, 0.08 + 0.92 * $0) }) else { return nil }
    return Apart(info: info, notes: notesFile, band: bandFile, voice: sings ? voiceFile : nil)
  }

  /// score: the files of the score model; then the full score is written, not the notes.
  /// like: "piano" = only the piano counts, "band" = all but singer and drums, "all" = the recording as it is, "" = the app decides.
  /// Nothing in the library is touched before all of it is done.
  func hear(_ id: String, score: [URL]? = nil, like: String = "", _ done: @escaping Done) {
    if song == id {
      waiting.append(done)
      return
    }
    guard song == nil else {
      done(Trouble("Another song is at work."), false)
      return
    }
    song = id
    stopped = false
    waiting = [done]
    step = .none
    part = 0
    let awake = ProcessInfo.processInfo.beginActivity(
      options: [.userInitiated, .idleSystemSleepDisabled], reason: "hearing a song")
    queue.async {
      var failure: Error?
      var finished = false
      do { finished = try score.map { try self.writeScore(id, $0) } ?? self.writeNotes(id, like) } catch { failure = error }
      for name in ["", "-notes", "-band", "-voice"] { try? disk.removeItem(at: self.temporary(name)) }
      DispatchQueue.main.async {
        ProcessInfo.processInfo.endActivity(awake)
        self.song = nil
        let all = self.waiting
        self.waiting = []
        for tell in all { tell(failure, finished) }
      }
    }
  }

  private func writeNotes(_ id: String, _ like: String) throws -> Bool {
    let pcm = temporary("")
    let out = try songs.heard(id, "ear")
    try disk.createDirectory(at: out.deletingLastPathComponent(), withIntermediateDirectories: true)
    guard try songs.decode(songs.recording(id), to: pcm, { self.at(.open, $0) }) else { return false }

    var apart: Apart?
    if let model = stemsModel() {
      do {
        // the pool lets go of the model: two gigabytes that nobody needs while the notes are heard
        apart = try autoreleasepool { try takeApart(pcm, model, like) }
        if apart == nil { return false }
      } catch {
        NSLog("stems: %@", "\(error)")  // without them the song is heard as it is
      }
    }
    let models = Bundle.main.resourceURL!.appendingPathComponent("models")
    let fresh = out.appendingPathExtension("new")
    let sung = out.deletingLastPathComponent().appendingPathComponent("voice.new")
    defer {
      try? disk.removeItem(at: fresh)
      try? disk.removeItem(at: sung)
    }
    // the beats are always found in the whole recording, so the engine gets both
    let sound = apart?.notes.map { $0.path + "\n" + pcm.path } ?? pcm.path
    guard try engine(ear_run, models.path, sound, fresh.path) else { return false }
    if let voice = apart?.voice {
      guard try engine(voice_run, models.appendingPathComponent("voice.onnx").path, voice.path, sung.path) else { return false }
    }
    if let apart {
      for (what, file) in [("notes", apart.notes), ("band", apart.band)] {
        let to = try songs.part(id, what)
        if let file { try songs.pack(file, to: to) } else { try? disk.removeItem(at: to) }
      }
      try replace(songs.heard(id, "voice"), with: sung)
      try JSONSerialization.data(withJSONObject: apart.info).write(to: songs.heard(id, "song"), options: .atomic)
      try? disk.removeItem(at: songs.heard(id, "full"))  // the full score was of what was heard before
    }
    try replace(out, with: fresh)
    return true
  }

  private func writeScore(_ id: String, _ files: [URL]) throws -> Bool {
    let pcm = temporary("")
    let out = try songs.heard(id, "full")
    let fresh = out.appendingPathExtension("new")
    defer { try? disk.removeItem(at: fresh) }
    try disk.createDirectory(at: out.deletingLastPathComponent(), withIntermediateDirectories: true)
    let sound = try songs.hasPart(id, "notes") ?? songs.recording(id)
    guard try songs.decode(sound, to: pcm, { _ in self.at(.score, 0) }) else { return false }
    guard try engine(full_run, files.map(\.path).joined(separator: "\n"), pcm.path, fresh.path) else { return false }
    try replace(out, with: fresh)
    return true
  }

  private func replace(_ old: URL, with new: URL) throws {
    try? disk.removeItem(at: old)
    if disk.fileExists(atPath: new.path) { try disk.moveItem(at: new, to: old) }
  }

  /// runs one part of the C++ engine. true = done, false = stopped
  private func engine(_ run: ear_function, _ model: String, _ sound: String, _ out: String) throws -> Bool {
    var message = [CChar](repeating: 0, count: 300)
    let me = Unmanaged.passUnretained(self).toOpaque()
    let result = run(
      model, sound, 44100, 4, out,
      { me, step, part in
        Unmanaged<Ear>.fromOpaque(me!).takeUnretainedValue().at(Step(rawValue: Int(step)) ?? .none, Double(part)) ? 1 : 0
      }, me, &message, 300)
    guard result == 2 else { return result == 0 }
    let text = String(cString: message)
    NSLog("engine: %@", text)
    if text.contains("empty") { throw Trouble("This recording is too short.") }
    if text.contains("room") { throw Trouble("There is no room left on this Mac.") }
    throw Trouble("It could not be heard. Try once more.")
  }

  /// tells how far it is, five times a second; answers whether to stop
  private func at(_ step: Step, _ part: Double) -> Bool {
    self.step = step
    self.part = part
    let now = Date().timeIntervalSince1970
    if now - told > 0.2, let song {
      told = now
      say(["id": song, "step": step.rawValue, "part": part])
    }
    return stopped
  }
}
