// Ce qui est au premier plan de l'image (personne, objet), demandé à iOS : VNGenerateForegroundInstanceMaskRequest, iOS 17
// et plus. Vision sépare les formes du fond ; il n'identifie ni ne reconnaît personne. Avant iOS 17, dans le simulateur, ou
// si rien n'est trouvé : nil, et le contour se cherche sans (PieceContour.swift).
import CoreGraphics
import CoreVideo
import Foundation
import Vision

enum SubjectMask {
  /// Un sujet bien moins présent dans le tracé que le principal (un passant) est laissé de côté.
  private static let share = 0.25

  /// 0 à 255, à la taille de l'image.
  static func find(in picture: Picture, loop: [PiecePoint]) -> [UInt8]? {
    guard #available(iOS 17.0, *) else { return nil }
    let request = VNGenerateForegroundInstanceMaskRequest()
    let handler = VNImageRequestHandler(cgImage: picture.image, options: [:])
    guard (try? handler.perform([request])) != nil, let found = request.results?.first else { return nil }
    let circled = instances(of: found, inside: loop)
    guard !circled.isEmpty, let buffer = try? found.generateScaledMaskForImage(forInstances: circled, from: handler) else { return nil }
    return bytes(of: buffer, width: picture.width, height: picture.height)
  }

  /// Les sujets que le tracé entoure vraiment.
  @available(iOS 17.0, *)
  private static func instances(of found: VNInstanceMaskObservation, inside loop: [PiecePoint]) -> IndexSet {
    let labels = found.instanceMask
    guard CVPixelBufferGetPixelFormatType(labels) == kCVPixelFormatType_OneComponent8 else { return found.allInstances }
    CVPixelBufferLockBaseAddress(labels, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(labels, .readOnly) }
    let (width, height, stride) = (CVPixelBufferGetWidth(labels), CVPixelBufferGetHeight(labels), CVPixelBufferGetBytesPerRow(labels))
    guard width > 0, height > 0, stride >= width, let base = CVPixelBufferGetBaseAddress(labels) else { return found.allInstances }
    let cells = UnsafeRawBufferPointer(start: base, count: stride * height)
    let inside = PieceFinder.fillPolygon(loop.map { PiecePoint(x: $0.x * Double(width), y: $0.y * Double(height)) }, width, height)
    var counts = [Int](repeating: 0, count: 256)
    for y in 0..<height {
      for x in 0..<width where inside[y * width + x] != 0 { counts[Int(cells[y * stride + x])] += 1 }
    }
    counts[0] = 0
    let least = Double(counts.max() ?? 0) * share
    return IndexSet(found.allInstances.filter { $0 < counts.count && counts[$0] > 0 && Double(counts[$0]) >= least })
  }

  /// Le masque de Vision (nombres à virgule, 0 à 1), en octets, à la taille de l'image étudiée.
  private static func bytes(of buffer: CVPixelBuffer, width: Int, height: Int) -> [UInt8]? {
    guard CVPixelBufferGetPixelFormatType(buffer) == kCVPixelFormatType_OneComponent32Float else { return nil }
    CVPixelBufferLockBaseAddress(buffer, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
    let (w, h, stride) = (CVPixelBufferGetWidth(buffer), CVPixelBufferGetHeight(buffer), CVPixelBufferGetBytesPerRow(buffer))
    guard w > 0, h > 0, stride >= w * 4, let base = CVPixelBufferGetBaseAddress(buffer) else { return nil }
    let cells = UnsafeRawBufferPointer(start: base, count: stride * h)
    var out = [UInt8](repeating: 0, count: width * height)
    for y in 0..<height {
      let row = min(h - 1, y * h / height) * stride
      for x in 0..<width {
        let value = cells.loadUnaligned(fromByteOffset: row + min(w - 1, x * w / width) * 4, as: Float32.self)
        out[y * width + x] = value >= 1 ? 255 : value > 0 ? UInt8(value * 255) : 0
      }
    }
    return out
  }
}
