// Plays the recording itself, or a part of it, and keeps the media keys and the Now Playing display in step.
import AVFoundation
import MediaPlayer

final class Player: NSObject {
  private let player = AVPlayer()
  private var id = "", title = "", artist = ""
  private var playing = false, loading = false
  private var rate: Float = 1
  private var error = ""
  private var turn = 0  // counts the recordings, so that a late answer about the one before is not mistaken for this one
  private var startAt = 0.0
  private var watch: NSKeyValueObservation?
  var say: ([String: Any]) -> Void = { _ in }

  override init() {
    super.init()
    player.automaticallyWaitsToMinimizeStalling = false
    if Test.on { player.volume = 0 }
    player.addPeriodicTimeObserver(forInterval: CMTime(value: 1, timescale: 5), queue: .main) { [weak self] _ in self?.tell() }
    NotificationCenter.default.addObserver(forName: AVPlayerItem.didPlayToEndTimeNotification, object: nil, queue: .main) {
      [weak self] note in
      guard let self, note.object as? AVPlayerItem === self.player.currentItem else { return }
      self.playing = false
      self.tell()
      self.show()
    }
    let keys = MPRemoteCommandCenter.shared()
    func on(_ command: MPRemoteCommand, _ act: @escaping (Player) -> Void) {
      command.addTarget { [weak self] _ in
        guard let self, !self.id.isEmpty else { return .noActionableNowPlayingItem }
        act(self)
        return .success
      }
    }
    on(keys.playCommand) { $0.play() }
    on(keys.pauseCommand) { $0.pause() }
    on(keys.togglePlayPauseCommand) { $0.playing ? $0.pause() : $0.play() }
    keys.skipBackwardCommand.preferredIntervals = [10]
    keys.skipForwardCommand.preferredIntervals = [10]
    on(keys.skipBackwardCommand) { $0.seek($0.position - 10) }
    on(keys.skipForwardCommand) { $0.seek($0.position + 10) }
    keys.changePlaybackPositionCommand.addTarget { [weak self] event in
      guard let self, let event = event as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
      self.seek(event.positionTime)
      return .success
    }
  }

  private var position: Double {
    let t = player.currentTime().seconds
    return loading || !t.isFinite ? startAt : t
  }
  private var length: Double {
    let d = player.currentItem?.duration.seconds ?? .nan
    return d.isFinite && d > 0 && !loading ? d : 0
  }
  private func tell() {
    guard !id.isEmpty else { return }
    say(["id": id, "pos": position, "dur": length, "play": playing, "load": loading, "rate": rate, "err": error])
  }

  func open(_ file: URL, id: String, title: String, artist: String, at start: Double, play: Bool) {
    (self.id, self.title, self.artist) = (id, title, artist)
    playing = play
    loading = true
    error = ""
    startAt = start
    turn += 1
    let mine = turn
    let item = AVPlayerItem(asset: AVURLAsset(url: file, options: [AVURLAssetPreferPreciseDurationAndTimingKey: true]))
    item.audioTimePitchAlgorithm = .spectral
    player.pause()
    tell()
    watch = item.observe(\.status, options: [.initial, .new]) { [weak self] item, _ in
      DispatchQueue.main.async {
        guard let self, mine == self.turn, self.loading else { return }
        if item.status == .failed {
          self.error = "This file cannot be played."
          self.loading = false
          self.playing = false
          self.tell()
        } else if item.status == .readyToPlay {
          self.jump(self.startAt) { if mine == self.turn { self.ready() } }
        }
      }
    }
    player.replaceCurrentItem(with: item)
  }
  private func ready() {
    loading = false
    if playing { player.playImmediately(atRate: rate) }
    tell()
    show()
  }
  private func jump(_ t: Double, _ then: @escaping () -> Void) {
    player.seek(to: CMTime(seconds: t, preferredTimescale: 1000), toleranceBefore: .zero, toleranceAfter: .zero) { _ in
      DispatchQueue.main.async(execute: then)
    }
  }
  func close() {
    turn += 1
    id = ""
    playing = false
    loading = false
    player.pause()
    player.replaceCurrentItem(with: nil)
    MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
  }
  func play() {
    guard !id.isEmpty else { return }
    playing = true
    if !loading {
      if length - position < 0.3 { seek(0) }
      player.playImmediately(atRate: rate)
    }
    tell()
    show()
  }
  func pause() {
    playing = false
    player.pause()
    tell()
    show()
  }
  func seek(_ t: Double) {
    if loading {
      startAt = t
      tell()
      return
    }
    jump(max(0, min(t, length - 0.2))) { [weak self] in
      self?.tell()
      self?.show()
    }
  }
  func speed(_ r: Float) {
    rate = r
    if playing && !loading { player.rate = r }
    tell()
    show()
  }
  private func show() {
    guard !id.isEmpty, !Test.on else { return }
    let center = MPNowPlayingInfoCenter.default()
    center.nowPlayingInfo = [
      MPMediaItemPropertyTitle: title, MPMediaItemPropertyArtist: artist, MPMediaItemPropertyPlaybackDuration: length,
      MPNowPlayingInfoPropertyElapsedPlaybackTime: position, MPNowPlayingInfoPropertyPlaybackRate: playing && !loading ? rate : 0,
    ]
    center.playbackState = playing ? .playing : .paused
  }
}
