// The recordings: <data>/songs/<id>/song.<ext> is a copy of what was chosen, <data>/p/<id>/*.json is what was heard in it.
import AVFoundation

final class Songs {
  static let longest = 25.0 * 60
  let home: URL
  init(_ home: URL) { self.home = home }

  private func folder(_ id: String) throws -> URL {
    guard id.range(of: "^[\\w-]{1,40}$", options: .regularExpression) != nil else { throw Trouble("This song was not found.") }
    return home.appendingPathComponent("songs").appendingPathComponent(id)
  }
  /// the recording itself; the Chopin that comes with the app lies among its pages
  func recording(_ id: String) throws -> URL {
    if let own = Bundle.main.url(forResource: id, withExtension: "m4a", subdirectory: "www/data") { return own }
    let files = try? disk.contentsOfDirectory(at: folder(id), includingPropertiesForKeys: nil)
    guard let file = files?.first(where: { $0.lastPathComponent.hasPrefix("song.") }) else {
      throw Trouble("The recording is no longer in the library. Add it again.")
    }
    return file
  }
  func heard(_ id: String, _ what: String) throws -> URL {
    _ = try folder(id)
    return home.appendingPathComponent("p").appendingPathComponent(id).appendingPathComponent(what + ".json")
  }
  /// A song that was taken apart: "notes" is what the notes are written from (the piano, or all but singer and drums), "band" is the rest.
  func part(_ id: String, _ what: String) throws -> URL { try folder(id).appendingPathComponent(what + ".m4a") }
  func hasPart(_ id: String, _ what: String) -> URL? {
    guard let file = try? part(id, what), disk.fileExists(atPath: file.path) else { return nil }
    return file
  }
  func remove(_ id: String) throws {
    try? disk.removeItem(at: folder(id))
    try? disk.removeItem(at: heard(id, "ear").deletingLastPathComponent())
  }

  /// copies a recording into the library
  func take(_ file: URL) async throws -> [String: Any] {
    let id = "s" + String(Int(Date().timeIntervalSince1970 * 1000), radix: 36)
    let folder = try folder(id)
    let ext = file.pathExtension.lowercased()
    let copy = folder.appendingPathComponent("song").appendingPathExtension(ext.isEmpty ? "bin" : ext)
    try disk.createDirectory(at: folder, withIntermediateDirectories: true)
    do {
      do { try disk.copyItem(at: file, to: copy) } catch {
        throw Trouble("The file could not be copied. If it is in the cloud, let it download first.")
      }
      let asset = AVURLAsset(url: copy)
      guard let tracks = try? await asset.loadTracks(withMediaType: .audio), !tracks.isEmpty,
        let length = try? await asset.load(.duration).seconds
      else { throw Trouble("This kind of file cannot be opened. Try an MP3, M4A, WAV or FLAC.") }
      if length > Songs.longest { throw Trouble("This recording is too long. Up to 25 minutes can be written.") }
      let tags = (try? await asset.load(.commonMetadata)) ?? []
      func tag(_ key: AVMetadataIdentifier) async -> String {
        let item = AVMetadataItem.metadataItems(from: tags, filteredByIdentifier: key).first
        let text = try? await item?.load(.stringValue)
        return text?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
      }
      let title = await tag(.commonIdentifierTitle)
      let name = file.deletingPathExtension().lastPathComponent.replacingOccurrences(of: "_", with: " ")
      return [
        "id": id, "title": title.isEmpty ? name : title, "artist": await tag(.commonIdentifierArtist),
        "dur": length.isFinite ? length : 0,
      ]
    } catch {
      try? disk.removeItem(at: folder)
      throw error
    }
  }

  /// the recording as numbers: stereo, 16 bit, 44.1 kHz. false when it was stopped
  func decode(_ file: URL, to out: URL, _ stop: (Double) -> Bool) throws -> Bool {
    let bad = Trouble("This kind of file cannot be opened. Try an MP3, M4A, WAV or FLAC.")
    guard let input = try? AVAudioFile(forReading: file), input.length > 0,
      let format = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 44100, channels: 2, interleaved: true),
      let converter = AVAudioConverter(from: input.processingFormat, to: format),
      let source = AVAudioPCMBuffer(pcmFormat: input.processingFormat, frameCapacity: 1 << 16),
      let result = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 1 << 17)
    else { throw bad }
    converter.sampleRateConverterQuality = AVAudioQuality.max.rawValue
    guard disk.createFile(atPath: out.path, contents: nil), let handle = FileHandle(forWritingAtPath: out.path) else {
      throw Trouble("There is no room left on this Mac.")
    }
    defer { try? handle.close() }
    while true {
      var failure: NSError?
      let state = converter.convert(to: result, error: &failure) { _, status in
        guard input.framePosition < input.length, (try? input.read(into: source)) != nil, source.frameLength > 0 else {
          status.pointee = .endOfStream
          return nil
        }
        status.pointee = .haveData
        return source
      }
      if state == .error { throw bad }
      if result.frameLength > 0, let samples = result.int16ChannelData {
        try handle.write(contentsOf: Data(bytes: samples[0], count: Int(result.frameLength) * 4))
      }
      if stop(Double(input.framePosition) / Double(input.length)) { return false }
      if state == .endOfStream { return true }
    }
  }

  /// numbers -> a small sound file
  func pack(_ pcm: URL, to file: URL) throws {
    let data = try Data(contentsOf: pcm, options: .alwaysMapped)
    let format = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 44100, channels: 2, interleaved: false)!
    let part = file.deletingPathExtension().appendingPathExtension("part.m4a")
    let settings: [String: Any] = [
      AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 44100, AVNumberOfChannelsKey: 2, AVEncoderBitRateKey: 224_000,
    ]
    try? disk.removeItem(at: part)
    do {
      let out = try AVAudioFile(forWriting: part, settings: settings, commonFormat: .pcmFormatFloat32, interleaved: false)
      let size = 1 << 16
      let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(size))!
      try data.withUnsafeBytes { (raw: UnsafeRawBufferPointer) in
        let samples = raw.bindMemory(to: Int16.self)
        let frames = data.count / 4
        for start in stride(from: 0, to: frames, by: size) {
          let count = min(size, frames - start)
          for channel in 0..<2 {
            let to = buffer.floatChannelData![channel]
            for i in 0..<count { to[i] = Float(samples[2 * (start + i) + channel]) / 32768 }
          }
          buffer.frameLength = AVAudioFrameCount(count)
          try out.write(from: buffer)
        }
      }
    }
    try? disk.removeItem(at: file)
    try disk.moveItem(at: part, to: file)
  }
}
