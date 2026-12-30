import CoreGraphics
import CoreText
import Foundation
import ImageIO
import UniformTypeIdentifiers

/// Les pixels d'une image du direct, avec la mention gravée en bas, en JPEG. En mémoire seulement.
enum MirrorJPEG {
  private static let quality = 0.9

  /// Ce que disent aussi les données de l'image (norme IPTC, comme le serveur pour l'essai photo) : une vraie image, retouchée
  /// par une IA.
  private static let sourceType = """
    <?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/">\
    <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">\
    <rdf:Description rdf:about="" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/">\
    <Iptc4xmpExt:DigitalSourceType>http://cv.iptc.org/newscodes/digitalsourcetype/compositeWithTrainedAlgorithmicMedia</Iptc4xmpExt:DigitalSourceType>\
    </rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>
    """

  static func data(_ pixels: MirrorPixels, mention: String) -> Data? {
    guard let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
    var rgba = pixels.rgba
    let image = rgba.withUnsafeMutableBytes { bytes -> CGImage? in
      guard let context = CGContext(
        data: bytes.baseAddress, width: pixels.width, height: pixels.height, bitsPerComponent: 8, bytesPerRow: pixels.width * 4, space: space,
        bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue),
        write(mention, on: context, width: pixels.width, height: pixels.height)
      else { return nil }
      // Une copie : les pixels ne vivent que le temps de ce bloc.
      return context.makeImage()
    }
    guard let image else { return nil }
    let jpeg = NSMutableData()
    guard let destination = CGImageDestinationCreateWithData(jpeg as CFMutableData, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
    let options = [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary
    CGImageDestinationAddImageAndMetadata(destination, image, CGImageMetadataCreateFromXMPData(Data(sourceType.utf8) as CFData), options)
    return CGImageDestinationFinalize(destination) ? jpeg as Data : nil
  }

  /// La bande sombre et le texte blanc, centré, au bas d'une image de cette taille. Sans texte dessiné, il n'y a ni photo ni
  /// vidéo (VideoMention.swift) : la mention ne manque jamais.
  static func write(_ mention: String, on context: CGContext, width: Int, height: Int) -> Bool {
    let band = MirrorBand(width: width, height: height)
    guard !mention.isEmpty, let (line, box) = fitted(mention, in: band) else { return false }
    // L'origine d'un CGContext est en bas à gauche : la bande part de zéro.
    context.setFillColor(red: 17 / 255, green: 17 / 255, blue: 17 / 255, alpha: 0.78)
    context.fill(CGRect(x: 0, y: 0, width: Double(width), height: band.height))
    context.textMatrix = .identity
    context.textPosition = CGPoint(x: (Double(width) - box.width) / 2 - box.minX, y: (band.height - box.height) / 2 - box.minY)
    CTLineDraw(line, context)
    return true
  }

  private static func fitted(_ mention: String, in band: MirrorBand) -> (CTLine, CGRect)? {
    guard let first = line(mention, size: band.fontSize) else { return nil }
    let size = band.fittedFontSize(measured: CTLineGetBoundsWithOptions(first, []).width)
    guard let line = size == band.fontSize ? first : line(mention, size: size) else { return nil }
    let box = CTLineGetBoundsWithOptions(line, [])
    return box.width > 0 && box.height > 0 ? (line, box) : nil
  }

  private static func line(_ mention: String, size: Double) -> CTLine? {
    guard let font = CTFontCreateUIFontForLanguage(.system, size, nil) else { return nil }
    let white = CGColor(srgbRed: 1, green: 1, blue: 1, alpha: 1)
    let text = NSAttributedString(string: mention, attributes: [
      NSAttributedString.Key(kCTFontAttributeName as String): font,
      NSAttributedString.Key(kCTForegroundColorAttributeName as String): white,
    ])
    return CTLineCreateWithAttributedString(text as CFAttributedString)
  }
}
