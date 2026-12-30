// Module local : une photo du miroir de l'essayage (croquis « direct », validé par le fondateur le 30 décembre 2026 : le
// déclencheur blanc). La vue du direct est dessinée par la carte graphique : la photographier rendrait une image noire. On
// prend donc l'image à sa source, celle que WebRTC vient de décoder pour l'écran.
//
// `take(stream, mention)` :
//   1. demande la piste vidéo reçue au module du direct (@livekit/react-native-webrtc, WebRTCModule), déjà allumé ;
//   2. y prend la prochaine image (FrameTaker.swift), la met droite et en couleurs (MirrorPixels.swift, calcul pur) ;
//   3. grave la mention en bas et rend un JPEG en base64 (MirrorJPEG.swift).
//
// `prepare()` : la préparation de LiveKit (`LivekitReactNative.setup()`, encodeur vidéo en plusieurs tailles), que son mode
// d'emploi place au lancement de l'app. Appelée au premier miroir, avant que le module de LiveKit se crée
// (src/lib/tryon-live-engine.ts) : rien de lui ne tourne tant qu'aucun miroir ne s'ouvre. Relu dans ios/LivekitReactNative.m :
// elle ne fait que ranger deux objets, sans ouvrir ni caméra, ni micro, ni session audio.
//
// `label(source, target, mention)` : la vidéo produite (essayage en vidéo), copiée avec la même mention gravée en bas, quand le
// membre l'enregistre ou la partage (VideoMention.swift). Rend vrai si la copie est prête.
//
// Pour le miroir, tout se passe sur l'appareil et en mémoire, hors du fil de l'écran : aucun réseau, aucun fichier, aucun son, ni la caméra ni
// la session audio touchées. Toute difficulté rend `null` : le miroir continue, sans photo.
//
// NON COMPILÉ ICI (pas de Xcode dans le bac à sable) : à compiler sur le Mac avant le build. MirrorPixels.swift est compilé et
// vérifié avec Swift pour Linux ; le reste est relu contre les en-têtes de WebRTC, de LiveKit et d'Expo installés.
import ExpoModulesCore
import Foundation
import livekit_react_native
import livekit_react_native_webrtc

public final class MirrorPictureModule: Module {
  private let queue = DispatchQueue(label: "app.mirror-picture", qos: .userInitiated)

  public func definition() -> ModuleDefinition {
    Name("MirrorPicture")

    AsyncFunction("prepare") { () -> Void in
      LivekitReactNative.setup()
    }

    AsyncFunction("take") { (stream: String, mention: String, promise: Promise) in
      guard let live: WebRTCModule = self.appContext?.nativeModule(named: "WebRTCModule"), let worker = live.workerQueue else {
        return promise.resolve(nil)
      }
      let queue = self.queue
      let taker = FrameTaker(worker: worker) { frame in
        queue.async { promise.resolve(frame.flatMap { Self.picture($0, mention: mention) }) }
      }
      worker.async {
        guard let track = live.stream(forReactTag: stream)?.videoTracks.first else { return taker.finish(nil) }
        taker.start(on: track)
      }
    }
    .runOnQueue(queue)

    AsyncFunction("label") { (source: URL, target: URL, mention: String, promise: Promise) in
      VideoMention.engrave(mention, on: source, to: target) { promise.resolve($0) }
    }
    .runOnQueue(queue)
  }

  private static func picture(_ frame: RTCVideoFrame, mention: String) -> [String: Any]? {
    autoreleasepool {
      let image = frame.buffer.toI420()
      let planes = MirrorPlanes(
        width: Int(image.width), height: Int(image.height), y: image.dataY, u: image.dataU, v: image.dataV,
        strideY: Int(image.strideY), strideU: Int(image.strideU), strideV: Int(image.strideV))
      let upright = withExtendedLifetime(image) { MirrorPixels(planes, rotation: frame.rotation.rawValue) }
      guard let upright, let jpeg = MirrorJPEG.data(upright, mention: mention) else { return nil }
      return ["base64": jpeg.base64EncodedString(), "width": upright.width, "height": upright.height]
    }
  }
}
