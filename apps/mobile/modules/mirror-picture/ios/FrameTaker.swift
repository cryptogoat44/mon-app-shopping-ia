import Foundation
import livekit_react_native_webrtc

/// Prend UNE image de la vidéo reçue, puis s'en va. Branché sur la piste à côté de la vue qui la montre : il ne change rien à
/// ce qu'elle affiche. Sans image au bout de `patience`, il rend `nil`.
///
/// `renderFrame` est appelé par WebRTC sur son propre fil, qu'il ne faut ni retenir ni rappeler : l'image est seulement
/// retenue là, convertie ailleurs, et la piste est quittée depuis la file du module du direct.
final class FrameTaker: NSObject, RTCVideoRenderer {
  private static let patience: DispatchTimeInterval = .milliseconds(600)

  /// La file du module du direct (WebRTCModule.workerQueue) : la seule d'où l'on touche à la piste.
  private let worker: DispatchQueue
  private let lock = NSLock()
  private var reply: ((RTCVideoFrame?) -> Void)?
  private var track: RTCVideoTrack?

  /// `reply` : appelé une fois, sur n'importe quel fil.
  init(worker: DispatchQueue, reply: @escaping (RTCVideoFrame?) -> Void) {
    self.worker = worker
    self.reply = reply
    super.init()
  }

  /// À appeler sur `worker`.
  func start(on track: RTCVideoTrack) {
    self.track = track
    track.add(self)
    worker.asyncAfter(deadline: .now() + Self.patience) { self.finish(nil) }
  }

  func setSize(_ size: CGSize) {}

  func renderFrame(_ frame: RTCVideoFrame?) {
    if let frame { finish(frame) }
  }

  func finish(_ frame: RTCVideoFrame?) {
    lock.lock()
    let answer = reply
    reply = nil
    lock.unlock()
    guard let answer else { return }
    answer(frame)
    worker.async {
      self.track?.remove(self)
      self.track = nil
    }
  }
}
