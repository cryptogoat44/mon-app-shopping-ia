// Une image du direct, de la forme où WebRTC la donne (I420 : la lumière en entier, la couleur au quart) à des pixels RGBA
// droits. Calcul pur, sans rien d'iOS : compilé et vérifié avec Swift pour Linux.
//
// - Les couleurs : BT.601, plage réduite, comme la vue du direct (RTCMTLVideoView) les montre.
// - L'orientation : `rotation` est ce qu'il faut tourner, dans le sens des aiguilles d'une montre, pour que l'image soit
//   droite. Elle est appliquée ici : le JPEG n'a plus d'orientation à porter.
// - Jamais retournée : l'écran montre l'image comme un miroir, la photo est à l'endroit et une inscription s'y lit.

/// Les trois plans d'une image I420. Les pointeurs ne valent que le temps de l'appel.
struct MirrorPlanes {
  let width: Int
  let height: Int
  let y: UnsafePointer<UInt8>
  let u: UnsafePointer<UInt8>
  let v: UnsafePointer<UInt8>
  let strideY: Int
  let strideU: Int
  let strideV: Int
}

struct MirrorPixels {
  let width: Int
  let height: Int
  /// RGBA, ligne par ligne, la première en haut.
  let rgba: [UInt8]

  /// `nil` : une image vide ou un tour inconnu.
  init?(_ planes: MirrorPlanes, rotation: Int) {
    let (width, height) = (planes.width, planes.height)
    guard width >= 2, height >= 2, width <= 8192, height <= 8192 else { return nil }
    guard planes.strideY >= width, planes.strideU >= (width + 1) / 2, planes.strideV >= (width + 1) / 2 else { return nil }
    // Où va le pixel (colonne, ligne) : `start` + colonne × `right` + ligne × `down`, compté en pixels.
    let start: Int
    let right: Int
    let down: Int
    switch rotation {
    case 0: (start, right, down) = (0, 1, width)
    case 90: (start, right, down) = (height - 1, height, -1)
    case 180: (start, right, down) = (width * height - 1, -1, -width)
    case 270: (start, right, down) = ((width - 1) * height, -height, 1)
    default: return nil
    }
    let turned = rotation == 90 || rotation == 270
    self.width = turned ? height : width
    self.height = turned ? width : height
    rgba = [UInt8](unsafeUninitializedCapacity: width * height * 4) { out, count in
      for row in 0..<height {
        let light = planes.y + row * planes.strideY
        let blue = planes.u + (row / 2) * planes.strideU
        let red = planes.v + (row / 2) * planes.strideV
        var at = (start + row * down) * 4
        for column in 0..<width {
          let c = 298 * (Int32(light[column]) - 16) + 128
          let d = Int32(blue[column / 2]) - 128
          let e = Int32(red[column / 2]) - 128
          out[at] = Self.byte((c + 409 * e) >> 8)
          out[at + 1] = Self.byte((c - 100 * d - 208 * e) >> 8)
          out[at + 2] = Self.byte((c + 516 * d) >> 8)
          out[at + 3] = 255
          at += right * 4
        }
      }
      count = width * height * 4
    }
  }

  @inline(__always)
  private static func byte(_ value: Int32) -> UInt8 {
    UInt8(truncatingIfNeeded: min(255, max(0, value)))
  }
}

/// La bande de la mention, en bas de l'image : les mêmes mesures que celle du serveur (apps/backend/src/lib/tryon/band.ts).
struct MirrorBand {
  /// 5,5 % de la hauteur, entre 28 et 120 pixels.
  let height: Double
  let fontSize: Double
  /// La place du texte, une marge de chaque côté.
  let textWidth: Double

  init(width: Int, height: Int) {
    let band = min(Double(height), max(28, min(120, (Double(height) * 0.055).rounded())))
    self.height = band
    fontSize = (band * 0.42).rounded()
    textWidth = max(1, Double(width) - 2 * max(4, (band * 0.25).rounded()))
  }

  /// La taille du texte, réduite quand il ne tient pas (`measured` : sa largeur à `fontSize`).
  func fittedFontSize(measured: Double) -> Double {
    measured > textWidth ? fontSize * textWidth / measured : fontSize
  }
}
