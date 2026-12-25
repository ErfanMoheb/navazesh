// The big models of the studio kit. Navazesh does not hand them on: it fetches the checkpoints from the people who made them and lays the
// numbers out the way ONNX Runtime and Core ML want them. A recipe (models/recipes.py) says where every number comes from. Only the parts of
// a checkpoint that are needed are fetched, a fetch that was cut off goes on where it stopped, and every finished file is checked by its SHA-256.
import CryptoKit
import Foundation

final class Recipes {
  struct Source: Decodable {
    let url: String
    let size: Int
    let ranges: [[Int]]
  }
  struct Part: Decodable {
    let at, size: Int
    let kind: String
    let from: [Double]
    init(from decoder: Decoder) throws {
      var list = try decoder.unkeyedContainer()
      at = try list.decode(Int.self)
      size = try list.decode(Int.self)
      kind = try list.decode(String.self)
      var numbers: [Double] = []
      while !list.isAtEnd { numbers.append(try list.decode(Double.self)) }
      from = numbers
    }
  }
  struct Recipe: Decodable {
    let file, source, sha256: String
    let size: Int
    let parts: [Part]
  }
  private struct Book: Decodable {
    let sources: [String: Source]
    let files: [Recipe]
  }
  private struct Stopped: Error {}

  let folder: URL  // where the finished files go: <data>/extra
  private let pages = Bundle.main.resourceURL!.appendingPathComponent("recipes")
  private lazy var book: Book? = (try? Data(contentsOf: pages.appendingPathComponent("recipes.json"))).flatMap {
    try? JSONDecoder().decode(Book.self, from: $0)
  }
  private static let names = ["piano": "the grand piano", "rubato": "the score model", "mvsep": "the instrument model"]
  private static let chunk = 8 << 20
  private var stopped = false
  private let turn = NSLock()  // one fetch at a time
  private(set) var busy = false
  private let net: URLSession = {
    let c = URLSessionConfiguration.ephemeral
    c.timeoutIntervalForRequest = 60
    c.httpMaximumConnectionsPerHost = 6
    return URLSession(configuration: c)
  }()

  init(_ folder: URL) { self.folder = folder }
  func url(_ file: String) -> URL { folder.appendingPathComponent(file) }
  func has(_ file: String) -> Bool { disk.fileExists(atPath: url(file).path) }
  func stop() { stopped = true }

  /// fetches and lays out what is missing. say: how far it is, 0 to 1, and with what
  func get(_ files: [String], say: @escaping (Double, String) -> Void) throws {
    guard let book else { throw Trouble("This build has no recipes for the studio kit. See models/README.md.") }
    guard turn.try() else { throw Trouble("The studio kit is already on its way.") }
    busy = true
    defer {
      busy = false
      turn.unlock()
    }
    stopped = false
    let missing = book.files.filter { files.contains($0.file) && !has($0.file) }
    let order = ["piano", "rubato", "mvsep"].filter { name in missing.contains { $0.source == name } }
    let bytes = order.map { name in book.sources[name]!.ranges.reduce(0) { $0 + $1[1] - $1[0] } }
    let all = Double(bytes.reduce(0, +))
    var before = 0.0
    do {
      for (name, size) in zip(order, bytes) {
        let what = Recipes.names[name] ?? name
        let checkpoint = folder.appendingPathComponent(".fetching-\(name)")
        try fetch(book.sources[name]!, to: checkpoint) { say((before + 0.97 * $0 * Double(size)) / all, what) }
        for recipe in missing where recipe.source == name {
          if stopped { throw Stopped() }
          try make(recipe, checkpoint)
        }
        for ext in ["", ".done"] { try? disk.removeItem(atPath: checkpoint.path + ext) }
        before += Double(size)
        say(before / all, what)
      }
    } catch is Stopped {
      throw Trouble("Paused. It goes on from here the next time.")
    }
  }

  // MARK: fetching

  /// The needed ranges of a checkpoint, each at its own place in a file with holes. <file>.done remembers the pieces that are there.
  private func fetch(_ source: Source, to file: URL, _ say: @escaping (Double) -> Void) throws {
    try disk.createDirectory(at: folder, withIntermediateDirectories: true)
    let pieces = source.ranges.flatMap { r in
      stride(from: r[0], to: r[1], by: Recipes.chunk).map { $0..<min($0 + Recipes.chunk, r[1]) }
    }
    let list = URL(fileURLWithPath: file.path + ".done")
    var done = Set((try? String(contentsOf: list, encoding: .utf8))?.split(separator: "\n").compactMap { Int($0) } ?? [])
    if !disk.fileExists(atPath: file.path) {
      done = []
      guard disk.createFile(atPath: file.path, contents: nil) else { throw Trouble("There is no room left on this Mac.") }
    }
    let free = try? file.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey])
      .volumeAvailableCapacityForImportantUsage
    let all = pieces.reduce(0) { $0 + $1.count }
    if let free, free < Int64(all) * 2 { throw Trouble("The studio kit needs about 2 GB of free space while it is being made.") }

    let handle = try FileHandle(forWritingTo: file)
    defer { try? handle.close() }
    let lock = NSLock()
    var failure: Error?
    var have = pieces.filter { done.contains($0.lowerBound) }.reduce(0) { $0 + $1.count }
    let lanes = DispatchSemaphore(value: 4)
    let group = DispatchGroup()
    for piece in pieces where !done.contains(piece.lowerBound) {
      lanes.wait()
      lock.lock()
      let halt = stopped || failure != nil
      lock.unlock()
      if halt {
        lanes.signal()
        break
      }
      group.enter()
      load(source.url, piece) { result in
        lock.lock()
        do {
          let data = try result.get()
          try handle.seek(toOffset: UInt64(piece.lowerBound))
          try handle.write(contentsOf: data)
          done.insert(piece.lowerBound)
          try done.map(String.init).joined(separator: "\n").write(to: list, atomically: true, encoding: .utf8)
          have += piece.count
          say(Double(have) / Double(all))
        } catch { failure = failure ?? error }
        lock.unlock()
        lanes.signal()
        group.leave()
      }
    }
    group.wait()
    if let failure { throw failure }
    if stopped { throw Stopped() }
  }

  private func load(_ address: String, _ range: Range<Int>, _ tries: Int = 4, _ done: @escaping (Result<Data, Error>) -> Void) {
    var request = URLRequest(url: URL(string: address)!)
    request.setValue("bytes=\(range.lowerBound)-\(range.upperBound - 1)", forHTTPHeaderField: "Range")
    net.dataTask(with: request) { data, answer, error in
      if let data, (answer as? HTTPURLResponse)?.statusCode == 206, data.count == range.count {
        done(.success(data))
      } else if tries > 1 {
        DispatchQueue.global().asyncAfter(deadline: .now() + 2) { self.load(address, range, tries - 1, done) }
      } else {
        NSLog("fetch: %@", "\(error.map { "\($0)" } ?? "status \((answer as? HTTPURLResponse)?.statusCode ?? 0)")")
        done(.failure(Trouble("The connection was lost. Press the button again, it goes on from here.")))
      }
    }.resume()
  }

  // MARK: laying out

  private func make(_ recipe: Recipe, _ checkpoint: URL) throws {
    let input = try Data(contentsOf: checkpoint, options: .alwaysMapped)
    let restName = recipe.file.replacingOccurrences(of: "/", with: "-") + ".rest"
    let rest = (try? Data(contentsOf: pages.appendingPathComponent(restName))) ?? Data()
    let out = NSMutableData(length: recipe.size)!
    let to = out.mutableBytes
    input.withUnsafeBytes { from in
      rest.withUnsafeBytes { rest in
        var at = 0
        var used = 0
        func fill(upTo end: Int) {
          if end > at, let r = rest.baseAddress { memcpy(to + at, r + used, end - at) }
          used += end - at
        }
        for part in recipe.parts {
          fill(upTo: part.at)
          Recipes.lay(part, from.baseAddress!, to + part.at)
          at = part.at + part.size
        }
        fill(upTo: recipe.size)
      }
    }
    let sum = SHA256.hash(data: out as Data).map { String(format: "%02x", $0) }.joined()
    guard sum == recipe.sha256 else {
      for ext in ["", ".done"] { try? disk.removeItem(atPath: checkpoint.path + ext) }
      throw Trouble("A file arrived damaged. Press the button again to fetch it once more.")
    }
    let file = url(recipe.file)
    try disk.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
    try (out as Data).write(to: file, options: .atomic)
  }

  /// One tensor from the checkpoint to its place in the finished file. The numbers come out exactly as models/export_*.py write them.
  private static func lay(_ part: Part, _ base: UnsafeRawPointer, _ to: UnsafeMutableRawPointer) {
    let n = part.from
    func floats(_ i: Int) -> UnsafePointer<Float> { (base + Int(n[i])).assumingMemoryBound(to: Float.self) }
    switch part.kind {
    case "copy":
      memcpy(to, base + Int(n[0]), part.size)
    case "half":
      let a = floats(0)
      let o = to.assumingMemoryBound(to: Float16.self)
      for i in 0..<part.size / 2 { o[i] = Float16(a[i]) }
    case "turn":
      let a = floats(0)
      let o = to.assumingMemoryBound(to: Float16.self)
      let rows = Int(n[1])
      let columns = Int(n[2])
      for r in 0..<rows { for c in 0..<columns { o[c * rows + r] = Float16(a[r * columns + c]) } }
    case "scale":
      let a = (base + Int(n[0])).assumingMemoryBound(to: Float16.self)
      let o = to.assumingMemoryBound(to: Float16.self)
      let factor = Float(n[1])
      for i in 0..<part.size / 2 { o[i] = Float16(Float(a[i]) * factor) }
    case "norm", "bias":  // the batch normalisation behind a convolution, folded into the convolution
      let (weight, bias, gamma, beta, mean, variance) = (floats(0), floats(1), floats(2), floats(3), floats(4), floats(5))
      let o = to.assumingMemoryBound(to: Float16.self)
      let channels = Int(n[6])
      let width = Int(n[7])
      for c in 0..<channels {
        let fold = gamma[c] / (variance[c] + Float(1e-5)).squareRoot()
        if part.kind == "bias" {
          o[c] = Float16(beta[c] + (bias[c] - mean[c]) * fold)
        } else {
          for k in 0..<width { o[c * width + k] = Float16(weight[c * width + k] * fold) }
        }
      }
    case "tiny", "size":  // every row of a table as 8 bit, and how large its numbers were
      let a = floats(0)
      let rows = Int(n[1])
      let columns = Int(n[2])
      for r in 0..<rows {
        let row = a + r * columns
        var top: Float = 0
        for c in 0..<columns { top = max(top, abs(row[c])) }
        let size = top / 127
        if part.kind == "size" {
          to.assumingMemoryBound(to: Float16.self)[r] = Float16(size)
        } else {
          let o = to.assumingMemoryBound(to: Int8.self) + r * columns
          for c in 0..<columns { o[c] = Int8((row[c] / size).rounded(.toNearestOrEven)) }
        }
      }
    default:
      break  // the checksum tells
    }
  }
}
