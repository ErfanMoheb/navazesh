// A song -> its instruments. BS-RoFormer (MVSep Mega, 53 stems) run by Core ML on the graphics chip, ten seconds at a time.
// In and out: stereo 16 bit at 44.1 kHz, as Songs.decode writes it. Every window has an autoreleasepool of its own, so that a long
// song needs no more memory than a short one.
import Accelerate
import CoreML
import Foundation

final class Stems {
  static let names = ["piano", "digital-piano", "keys", "vocal", "strings", "guitar", "bass", "drums"]
  static let bands =
    [Int](repeating: 2, count: 24) + [Int](repeating: 4, count: 12) + [Int](repeating: 12, count: 8)
    + [Int](repeating: 24, count: 8) + [Int](repeating: 48, count: 8) + [128, 129]
  let frames = 862, bins = 1025, size = 2048, hop = 512, net: MLModel, fft: vDSP.DiscreteFourierTransform<Float>,
    back: vDSP.DiscreteFourierTransform<Float>, window: [Float]
  var span: Int { (frames - 1) * hop }  // samples of a window
  /// the model lies in the data folder as three files; Core ML wants it as a package, and compiled for this Mac once
  static func ready(_ dir: URL) throws -> URL {
    let f = FileManager.default
    let out = dir.deletingLastPathComponent().appendingPathComponent(dir.lastPathComponent + ".mlmodelc")
    if f.fileExists(atPath: out.path) { return out }
    let p = f.temporaryDirectory.appendingPathComponent("stems-\(getpid()).mlpackage")
    let d = p.appendingPathComponent("Data/com.apple.CoreML")
    try? f.removeItem(at: p)
    defer { try? f.removeItem(at: p) }
    try f.createDirectory(at: d.appendingPathComponent("weights"), withIntermediateDirectories: true)
    for (a, b) in [
      ("Manifest.json", p.appendingPathComponent("Manifest.json")), ("model.mlmodel", d.appendingPathComponent("model.mlmodel")),
      ("weight.bin", d.appendingPathComponent("weights/weight.bin")),
    ] { try f.copyItem(at: dir.appendingPathComponent(a), to: b) }
    let c = try MLModel.compileModel(at: p)
    try? f.removeItem(at: out)
    try f.moveItem(at: c, to: out)
    return out
  }
  init(_ compiled: URL, _ units: MLComputeUnits = .cpuAndGPU) throws {
    let c = MLModelConfiguration()
    c.computeUnits = units
    net = try MLModel(contentsOf: compiled, configuration: c)
    fft = try vDSP.DiscreteFourierTransform(count: 2048, direction: .forward, transformType: .complexComplex, ofType: Float.self)
    back = try vDSP.DiscreteFourierTransform(count: 2048, direction: .inverse, transformType: .complexComplex, ofType: Float.self)
    window = (0..<2048).map { 0.5 - 0.5 * cos(2 * .pi * Float($0) / 2048) }
  }
  /// x: left and right of one window -> for every stem left and right
  func split(_ x: [[Float]], _ want: [Int]) throws -> [[[Float]]] {
    let input = try MLMultiArray(shape: [NSNumber(value: frames), NSNumber(value: 4 * bins)], dataType: .float32)
    let p = input.dataPointer.bindMemory(to: Float.self, capacity: frames * 4 * bins)
    let pad = size / 2
    let n = span
    var spec = [Float](repeating: 0, count: frames * 4 * bins)
    var a = [Float](repeating: 0, count: size)
    var z = a
    var re = a
    var im = a  // left as the real part, right as the imaginary part: one transform for both
    for t in 0..<frames {
      for i in 0..<size {
        var k = t * hop + i - pad
        if k < 0 { k = -k }
        if k >= n { k = 2 * (n - 1) - k }
        a[i] = x[0][k] * window[i]
        z[i] = x[1][k] * window[i]
      }
      fft.transform(inputReal: a, inputImaginary: z, outputReal: &re, outputImaginary: &im)
      for k in 0..<bins {
        let m = (size - k) % size
        let o = (t * bins + k) * 4
        spec[o] = (re[k] + re[m]) / 2
        spec[o + 1] = (im[k] - im[m]) / 2
        spec[o + 2] = (im[k] + im[m]) / 2
        spec[o + 3] = (re[m] - re[k]) / 2
      }
    }
    // every band of every moment gets length one: the net expects it so, and small numbers of 16 bit are enough inside
    for t in 0..<frames {
      var o = t * bins * 4
      for b in Stems.bands {
        let n = vDSP_Length(4 * b)
        var e: Float = 0
        spec.withUnsafeBufferPointer { vDSP_svesq($0.baseAddress! + o, 1, &e, n) }
        var g = 1 / max(e.squareRoot(), 1e-12)
        spec.withUnsafeBufferPointer { vDSP_vsmul($0.baseAddress! + o, 1, &g, p + o, 1, n) }
        o += 4 * b
      }
    }
    let out = try net.prediction(from: MLDictionaryFeatureProvider(dictionary: ["x": MLFeatureValue(multiArray: input)]))
      .featureValue(for: "m")!.multiArrayValue!
    let S = out.strides.map(\.intValue)
    let step = S[1]
    let stem = S[0]
    return out.withUnsafeBufferPointer(ofType: Float.self) { m in
      var r = [[[Float]]](repeating: [], count: want.count)
      DispatchQueue.concurrentPerform(iterations: want.count) { w in
        var y = [[Float](repeating: 0, count: n + size), [Float](repeating: 0, count: n + size)]
        var norm = [Float](repeating: 0, count: n + size)
        var fr = [Float](repeating: 0, count: size)
        var fi = fr
        var or = fr
        var oi = fr
        let base = want[w] * stem
        for t in 0..<frames {
          for k in 1..<bins {  // the lowest value is left out, as in the original
            let i = (t * bins + k) * 4
            let j = base + t * step + 4 * k
            let lr = spec[i] * m[j] - spec[i + 1] * m[j + 1]
            let li = spec[i] * m[j + 1] + spec[i + 1] * m[j]
            let rr = spec[i + 2] * m[j + 2] - spec[i + 3] * m[j + 3]
            let ri = spec[i + 2] * m[j + 3] + spec[i + 3] * m[j + 2]
            if k == bins - 1 {
              fr[k] = lr
              fi[k] = rr
            } else {
              fr[k] = lr - ri
              fi[k] = li + rr
              fr[size - k] = lr + ri
              fi[size - k] = rr - li
            }
          }
          fr[0] = 0
          fi[0] = 0
          back.transform(inputReal: fr, inputImaginary: fi, outputReal: &or, outputImaginary: &oi)
          for i in 0..<size {
            let v = window[i] / Float(size)
            let q = t * hop + i
            y[0][q] += or[i] * v
            y[1][q] += oi[i] * v
            norm[q] += window[i] * window[i]
          }
        }
        let cut = y.map { c in (0..<n).map { c[$0 + pad] / max(norm[$0 + pad], 1e-8) } }
        objc_sync_enter(self)
        r[w] = cut
        objc_sync_exit(self)
      }
      return r
    }
  }
  /// where one window begins, as numbers
  private func take(_ d: Data, _ at: Int) -> [[Float]] {
    let n = span
    let len = d.count / 4
    var x = [[Float](repeating: 0, count: n), [Float](repeating: 0, count: n)]
    d.withUnsafeBytes { (b: UnsafeRawBufferPointer) in
      let s = b.bindMemory(to: Int16.self)
      for i in 0..<max(0, min(n, len - at)) {
        x[0][i] = Float(s[2 * (at + i)]) / 32768
        x[1][i] = Float(s[2 * (at + i) + 1]) / 32768
      }
    }
    return x
  }
  private func loud(_ x: [[Float]]) -> Double { x.reduce(0) { $0 + Double(vDSP.sumOfSquares($1)) } }
  /// what the song is made of, from four places in it: the share of every instrument, and "rest"; nil = stopped
  func taste(_ pcm: URL, _ part: (Double) -> Bool) throws -> [String: Double]? {
    let d = try Data(contentsOf: pcm, options: .alwaysMapped)
    let len = d.count / 4
    var sum = [Double](repeating: 0, count: Stems.names.count + 1)
    for (k, f) in [0.12, 0.37, 0.62, 0.87].enumerated() {
      if part(Double(k) / 4) { return nil }
      let x = take(d, max(0, min(len - span, Int(Double(len) * f) - span / 2)))
      let y = try autoreleasepool { try split(x, Array(Stems.names.indices)) }
      for i in y.indices { sum[i] += loud(y[i]) }
      var r = x
      for n in ["keys", "vocal", "strings", "guitar", "bass", "drums"] {
        let i = Stems.names.firstIndex(of: n)!
        for c in 0..<2 { r[c] = vDSP.subtract(r[c], y[i][c]) }
      }
      sum[y.count] += loud(r)
      if len < span { break }
    }
    var o = [String: Double]()
    var all = 1e-9
    for (i, n) in Stems.names.enumerated() where n != "piano" && n != "digital-piano" {
      o[n] = sum[i]
      all += sum[i]
    }
    o["rest"] = sum[Stems.names.count]
    all += sum[Stems.names.count]
    o["piano"] = sum[0]
    return o.mapValues { $0 / all }
  }
  /// one file that comes out: these instruments, or everything but them
  struct Output { let to: URL, stems: [String], inverted: Bool }
  /// the whole recording, ten seconds at a time; two windows share two seconds, in which one fades into the next. false = stopped
  func run(_ pcm: URL, _ out: [Output], _ part: (Double) -> Bool) throws -> Bool {
    let d = try Data(contentsOf: pcm, options: .alwaysMapped)
    let len = d.count / 4
    let n = span
    let fade = 88200
    let step = n - fade
    let need = Array(Set(out.flatMap(\.stems))).sorted()
    let ix = need.map { Stems.names.firstIndex(of: $0)! }
    let files = try out.map { o -> FileHandle in
      FileManager.default.createFile(atPath: o.to.path, contents: nil)
      return try FileHandle(forWritingTo: o.to)
    }
    defer { for f in files { try? f.close() } }
    let rise = (0..<fade).map { 0.5 - 0.5 * cos(.pi * (Float($0) + 0.5) / Float(fade)) }
    var tail = [[[Float]]](repeating: [[], []], count: out.count)
    var at = 0
    while at < len {
      if part(Double(at) / Double(len)) { return false }
      let x = take(d, at)
      let y = try autoreleasepool { try split(x, ix) }
      let last = at + n >= len
      for (k, o) in out.enumerated() {
        var z = o.inverted ? x : [[Float](repeating: 0, count: n), [Float](repeating: 0, count: n)]
        for s in o.stems {
          let i = need.firstIndex(of: s)!
          for c in 0..<2 { z[c] = o.inverted ? vDSP.subtract(z[c], y[i][c]) : vDSP.add(z[c], y[i][c]) }
        }
        if at > 0 { for c in 0..<2 { for i in 0..<fade { z[c][i] = z[c][i] * rise[i] + tail[k][c][i] } } }
        let count = last ? len - at : step
        var b = [Int16](repeating: 0, count: 2 * count)
        for i in 0..<count { for c in 0..<2 { b[2 * i + c] = Int16(max(-32768, min(32767, (z[c][i] * 32768).rounded()))) } }
        try files[k].write(contentsOf: b.withUnsafeBytes { Data($0) })
        if !last { for c in 0..<2 { tail[k][c] = (0..<fade).map { z[c][step + $0] * (1 - rise[$0]) } } }
      }
      if last { break }
      at += step
    }
    return !part(1)
  }
}
