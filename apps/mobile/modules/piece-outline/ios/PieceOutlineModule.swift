// Module local : le contour de la pièce entourée du doigt, et la lumière posée dessus (croquis n° 3, validé par le
// fondateur le 29 décembre 2026). Le site fait la même chose dans src/lib/piece-outline.web.ts.
//
// `outline(uri, trace, pointsWide)` :
//   1. lit l'image DÉJÀ affichée sous le doigt (fichier de l'app ou « data: »), réduite à 480 px ;
//   2. demande à iOS (Vision, iOS 17 et plus) ce qui est au premier plan de cette image ; à défaut, s'en passe ;
//   3. cherche le contour (PieceContour.swift, PieceFinder.swift : calcul pur, le même que sur le site) ;
//   4. rend jusqu'à quatre petites images transparentes (PieceLayers.swift), en « data:image/png ».
//
// Tout se passe sur l'appareil, en dehors du fil de l'écran. Aucun réseau (une adresse web est refusée), aucun fichier
// écrit, rien de gardé, personne n'est reconnu : Vision sépare le premier plan du fond, sans rien identifier.
// Toute difficulté rend `null` : l'écran pose alors la pastille sans lumière, et la recherche n'en dépend pas.
//
// NON COMPILÉ ICI (pas de Xcode dans le bac à sable) : à compiler sur le Mac avant le build. Les trois fichiers de calcul,
// eux, sont compilés et comparés au site (Swift pour Linux).
import CoreGraphics
import ExpoModulesCore
import Foundation
import ImageIO
import UniformTypeIdentifiers

public final class PieceOutlineModule: Module {
  /// Plus grand côté de l'image étudiée, en pixels (le même que sur le site).
  static let longestSide = 480
  /// Une file à part : le calcul (quelques dixièmes de seconde) ne retarde aucun autre module.
  private let queue = DispatchQueue(label: "app.piece-outline", qos: .userInitiated)

  public func definition() -> ModuleDefinition {
    Name("PieceOutline")

    AsyncFunction("outline") { (uri: String, trace: [Double], pointsWide: Double) -> [String: Any]? in
      return autoreleasepool { Self.outline(uri: uri, trace: trace, pointsWide: pointsWide) }
    }
    .runOnQueue(queue)
  }

  private static func outline(uri: String, trace: [Double], pointsWide: Double) -> [String: Any]? {
    guard pointsWide.isFinite, pointsWide >= 1, trace.count >= 6, trace.allSatisfy({ $0.isFinite }) else { return nil }
    guard let image = readImage(uri), let picture = Picture(image) else { return nil }
    let loop = stride(from: 0, to: trace.count - 1, by: 2).map { PiecePoint(x: trace[$0], y: trace[$0 + 1]) }
    let (width, height) = (picture.width, picture.height)
    let subject = SubjectMask.find(in: picture, loop: loop)
    guard let contour = PieceContour.find(pixels: picture.pixels, width: width, height: height, loop: loop, subject: subject) else { return nil }
    let day = PieceLayers.aroundLight(pixels: picture.pixels, mask: contour.mask, width: width, height: height, pointsWide: pointsWide)
    let layers = contour.level == "soft"
      ? PieceLayers.soft(zone: contour.mask, width: width, height: height, center: contour.center, pointsWide: pointsWide, day: day)
      : PieceLayers.make(mask: contour.mask, width: width, height: height, center: contour.center, pointsWide: pointsWide, day: day, window: contour.window)
    guard let wide = dataURL(layers.wide), let near = dataURL(layers.near), let flash = dataURL(layers.flash) else { return nil }
    // Pas de fil quand le contour est douteux : la clé est présente et vide, `null` en JavaScript.
    let images: [String: Any] = ["wide": wide, "near": near, "edge": (dataURL(layers.edge) as Any?) ?? NSNull(), "flash": flash]
    let center: [String: Any] = ["x": contour.center.x, "y": contour.center.y]
    return ["level": contour.level, "center": center, "day": day, "layers": images]
  }

  /// L'image affichée, droite (orientation de l'appareil photo appliquée) et réduite. Jamais une adresse web.
  private static func readImage(_ uri: String) -> CGImage? {
    let opened: CGImageSource?
    if uri.hasPrefix("data:") {
      guard let comma = uri.firstIndex(of: ","), uri[..<comma].hasSuffix(";base64"),
        let data = Data(base64Encoded: String(uri[uri.index(after: comma)...]), options: .ignoreUnknownCharacters) else { return nil }
      opened = CGImageSourceCreateWithData(data as CFData, nil)
    } else if uri.hasPrefix("/") {
      opened = CGImageSourceCreateWithURL(URL(fileURLWithPath: uri) as CFURL, nil)
    } else if let url = URL(string: uri), url.isFileURL {
      opened = CGImageSourceCreateWithURL(url as CFURL, nil)
    } else {
      return nil
    }
    guard let source = opened else { return nil }
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceShouldCacheImmediately: true,
      kCGImageSourceThumbnailMaxPixelSize: longestSide,
    ]
    return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
  }

  /// Une couche en « data:image/png;base64,… ».
  private static func dataURL(_ layer: PieceLayer?) -> String? {
    guard let layer, layer.width > 0, layer.height > 0, layer.rgba.count == layer.width * layer.height * 4,
      let space = CGColorSpace(name: CGColorSpace.sRGB),
      let provider = CGDataProvider(data: Data(layer.rgba) as CFData),
      // Transparence non prémultipliée : les couleurs des couches sont écrites telles quelles.
      let image = CGImage(
        width: layer.width, height: layer.height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: layer.width * 4, space: space,
        bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.last.rawValue), provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent)
    else { return nil }
    let png = NSMutableData()
    guard let destination = CGImageDestinationCreateWithData(png as CFMutableData, UTType.png.identifier as CFString, 1, nil) else { return nil }
    CGImageDestinationAddImage(destination, image, nil)
    guard CGImageDestinationFinalize(destination) else { return nil }
    return "data:image/png;base64," + (png as Data).base64EncodedString()
  }
}

/// L'image étudiée et ses pixels RGBA, ligne par ligne, la première en haut.
struct Picture {
  let image: CGImage
  let width: Int
  let height: Int
  let pixels: [UInt8]

  init?(_ image: CGImage) {
    let (width, height) = (image.width, image.height)
    guard width >= 8, height >= 8, let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
    var pixels = [UInt8](repeating: 255, count: width * height * 4)
    let drawn = pixels.withUnsafeMutableBytes { bytes -> Bool in
      guard let context = CGContext(
        data: bytes.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4, space: space,
        bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue)
      else { return false }
      let whole = CGRect(x: 0, y: 0, width: width, height: height)
      context.setFillColor(red: 1, green: 1, blue: 1, alpha: 1)
      context.fill(whole)
      context.draw(image, in: whole)
      return true
    }
    guard drawn else { return nil }
    self.image = image
    self.width = width
    self.height = height
    self.pixels = pixels
  }
}
