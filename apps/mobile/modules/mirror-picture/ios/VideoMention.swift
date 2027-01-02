import AVFoundation
import CoreGraphics
import CoreImage
import Foundation

/// La vidéo produite par l'essayage, avec la mention gravée en bas sur toute sa durée : la même bande que sous une photo du
/// miroir (MirrorJPEG.swift). Faite quand le membre l'enregistre ou la partage, jamais avant. Le film est un fichier de l'app,
/// rangé dans son cache ; la copie marquée est écrite à côté, là où l'app le dit, et nulle part ailleurs.
///
/// Sans mention dessinée, pas de copie : une vidéo ne sort jamais de l'app sans dire qu'elle est générée par une IA.
enum VideoMention {
  /// `done` : appelé une fois, sur n'importe quel fil ; vrai si `target` est prêt.
  static func engrave(_ mention: String, on source: URL, to target: URL, done: @escaping (Bool) -> Void) {
    guard source.isFileURL, target.isFileURL else { return done(false) }
    let asset = AVURLAsset(url: source)
    guard let track = asset.tracks(withMediaType: .video).first else { return done(false) }
    // Tournée comme à l'écran : la largeur et la hauteur que voit le membre.
    let shown = CGRect(origin: .zero, size: track.naturalSize).applying(track.preferredTransform)
    let (width, height) = (Int(shown.width.rounded()), Int(shown.height.rounded()))
    guard let band = band(mention, width: width, height: height),
      let export = AVAssetExportSession(asset: asset, presetName: AVAssetExportPresetHighestQuality)
    else { return done(false) }
    export.videoComposition = AVVideoComposition(
      asset: asset,
      applyingCIFiltersWithHandler: { request in
        let image = request.sourceImage
        let placed = band.transformed(by: CGAffineTransform(translationX: image.extent.minX, y: image.extent.minY))
        request.finish(with: placed.composited(over: image).cropped(to: image.extent), context: nil)
      })
    // Le même mot dans les données du fichier, à la suite de celles que le prestataire y a mises : sans elles dans cette liste,
    // la copie les perdrait. Ses marques visibles sont dans l'image, donc dans la copie.
    let note = AVMutableMetadataItem()
    note.identifier = .commonIdentifierDescription
    note.value = mention as NSString
    export.metadata = asset.metadata + [note]
    export.outputURL = target
    export.outputFileType = .mp4
    export.exportAsynchronously { done(export.status == .completed) }
  }

  /// La bande seule, transparente au-dessus. L'origine d'une image CoreImage est en bas à gauche, comme celle d'un CGContext.
  private static func band(_ mention: String, width: Int, height: Int) -> CIImage? {
    guard width > 0, height > 0, let space = CGColorSpace(name: CGColorSpace.sRGB),
      let context = CGContext(
        data: nil, width: width, height: Int(MirrorBand(width: width, height: height).height.rounded(.up)), bitsPerComponent: 8, bytesPerRow: 0, space: space,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue),
      MirrorJPEG.write(mention, on: context, width: width, height: height), let image = context.makeImage()
    else { return nil }
    return CIImage(cgImage: image)
  }
}
