// La lumière posée sur le contour réel de la pièce entourée : d'un masque (PieceFinder.swift) à quatre images
// transparentes que l'écran superpose à la photo et fond par leur seule opacité.
// JUMEAU de src/lib/piece-light-layers.ts : le même calcul, dans le même ordre, avec les mêmes noms. Le site se sert du
// fichier TypeScript, l'iPhone de celui-ci. LES DEUX CHANGENT ENSEMBLE, et `peak` avec LIGHT_PEAK de
// src/lib/trace-light.ts.
//
// Propre au Swift : l'entrée est vérifiée une fois, et aucune conversion ne peut arrêter l'app (whole, byte).
import Foundation

/// Une image RGBA (non prémultipliée).
struct PieceLayer {
  let width: Int
  let height: Int
  let rgba: [UInt8]
}

enum PieceLayers {
  /// `wide` : une grande clarté autour de la pièce. `near` : le halo de bronze, plus serré. `edge` : le fil ivoire sur le
  /// contour ; nil : contour douteux, aucun bord n'est affirmé. `flash` : la pièce qui s'éclaire un instant.
  typealias Images = (wide: PieceLayer, near: PieceLayer, edge: PieceLayer?, flash: PieceLayer)

  private struct Tint {
    let r: Double
    let g: Double
    let b: Double
  }

  /// Réglages du croquis validé. Distances en points de l'écran ; couleurs posées sur une photo, les mêmes de jour et
  /// de nuit : ivoire, champagne, bronze, cuivre.
  private enum Light {
    static let ivory = Tint(r: 255, g: 252, b: 244)
    static let champagne = Tint(r: 244, g: 224, b: 195)
    static let bronze = Tint(r: 220, g: 165, b: 118)
    /// Près d'une image claire, le bronze se fonce : lui seul y porte la lumière.
    static let bronzeDay = Tint(r: 176, g: 125, b: 88)
    static let bronzeDayHigh = Tint(r: 208, g: 160, b: 122)
    /// Flou du masque : la grande clarté, le halo, la lueur du bord, le fil.
    static let wide = 36.0
    static let near = 15.0
    static let rim = 5.0
    static let thread = 2.0
    /// Contour douteux : le halo diffus autour de l'endroit entouré. Sa largeur, en part de la taille du tracé (jamais
    /// plus de `softMost` points), et son éclat.
    static let soft = 0.25
    static let softMost = 26.0
    static let softPeak = 0.5
    /// La lumière tourne autour de la pièce : plus claire en haut à gauche.
    static let turn = 4.363
    /// Le plus fort de la lumière (LIGHT_PEAK).
    static let peak = 1.28
  }

  private static func clamp01(_ v: Double) -> Double {
    return v < 0 ? 0 : v > 1 ? 1 : v
  }

  private static func mix(_ a: Double, _ b: Double, _ t: Double) -> Double {
    return a + (b - a) * t
  }

  private static func mix(_ a: Tint, _ b: Tint, _ t: Double) -> Tint {
    return Tint(r: mix(a.r, b.r, t), g: mix(a.g, b.g, t), b: mix(a.b, b.b, t))
  }

  /// Vers un entier, sans jamais arrêter l'app : partie décimale coupée, hors bornes ramené au bord, « pas un
  /// nombre » = 0.
  private static func whole(_ v: Double) -> Int {
    if v > -1e9 && v < 1e9 { return Int(v) }
    return v >= 1e9 ? 1_000_000_000 : v <= -1e9 ? -1_000_000_000 : 0
  }

  /// Vers un octet, comme un Uint8ClampedArray.
  private static func byte(_ v: Double) -> UInt8 {
    if v >= 255 { return 255 }
    return v > 0 ? UInt8(v.rounded(.toNearestOrEven)) : 0
  }

  /// Math.round : la moitié monte toujours.
  private static func round(_ v: Double) -> Double {
    let up = v.rounded(.up)
    return up - 0.5 > v ? up - 1 : up
  }

  /// Nombre de points de l'image, ou nil si les tailles n'ont pas de sens.
  private static func size(_ width: Int, _ height: Int, _ mask: [UInt8], _ pointsWide: Double) -> Int? {
    guard width > 0, height > 0, pointsWide > 0, pointsWide.isFinite else { return nil }
    let (area, tooBig) = width.multipliedReportingOverflow(by: height)
    return !tooBig && area <= mask.count ? area : nil
  }

  /// Une ligne moyennée sur 2r+1 points, les bords prolongés.
  private static func blurLine(_ src: [Float], _ dst: inout [Float], _ start: Int, _ step: Int, _ n: Int, _ r: Int) {
    let last = start + (n - 1) * step
    let before = Double(src[start])
    let after = Double(src[last])
    var sum = before * Double(r + 1)
    let known = min(r, n - 1)
    for i in stride(from: 1, through: known, by: 1) { sum += Double(src[start + i * step]) }
    // Au-delà du bout de la ligne : le dernier point, répété
    if r > known { sum += after * Double(r - known) }
    let share = 1 / Double(2 * r + 1)
    var at = start
    for i in 0..<n {
      dst[at] = Float(sum * share)
      sum += (i + r + 1 < n ? Double(src[at + (r + 1) * step]) : after) - (i - r > 0 ? Double(src[at - r * step]) : before)
      at += step
    }
  }

  /// Flou doux (trois moyennes glissantes, la courbe de Gauss au centième près) ; `sigma` en pixels.
  static func softBlur(_ src: [Float], _ w: Int, _ h: Int, _ sigma: Double) -> [Float] {
    var from = src
    var to = [Float](repeating: 0, count: src.count)
    // Un million de pixels : tout est déjà uni, et les entiers restent petits
    let s = sigma > 0 ? min(sigma, 1e6) : 0
    let size = ((12 * s * s) / 3 + 1).squareRoot()
    var low = whole(size.rounded(.down))
    if low % 2 == 0 { low -= 1 }
    let L = Double(low)
    let small = whole(round((12 * s * s - 3 * L * L - 12 * L - 9) / (-4 * L - 4)))
    for pass in 0..<3 {
      let r = ((pass < small ? low : low + 2) - 1) / 2
      if r < 1 { continue }
      for y in 0..<h { blurLine(from, &to, y * w, 1, w, r) }
      for x in 0..<w { blurLine(to, &from, x, w, h, r) }
    }
    return from
  }

  /// Image réduite `k` fois (moyenne des carrés k × k).
  private static func reduce(_ src: [Float], _ w: Int, _ h: Int, _ k: Int) -> (level: [Float], w: Int, h: Int) {
    if k <= 1 { return (src, w, h) }
    // Un carré plus grand que l'image la prend déjà toute
    let k = min(k, max(w, h))
    let W = (w + k - 1) / k
    let H = (h + k - 1) / k
    var level = [Float](repeating: 0, count: W * H)
    for y in 0..<H {
      for x in 0..<W {
        var sum = 0.0
        var n = 0
        for b in (y * k)..<min(h, y * k + k) {
          for a in (x * k)..<min(w, x * k + k) {
            sum += Double(src[b * w + a])
            n += 1
          }
        }
        level[y * W + x] = Float(sum / Double(n))
      }
    }
    return (level, W, H)
  }

  /// Un grain d'un demi-niveau, toujours le même : les dégradés très pâles ne font pas de marches.
  /// Les produits débordent exprès (Math.imul).
  private static func grain(_ x: Int, _ y: Int) -> Double {
    var n = UInt32(truncatingIfNeeded: x + 1) &* 374_761_393 &+ UInt32(truncatingIfNeeded: y + 1) &* 668_265_263
    n = (n ^ (n >> 13)) &* 1_274_126_177
    return Double((n ^ (n >> 16)) >> 24) / 256 - 0.5
  }

  /// `tint` n'est calculée que si le point se voit.
  @inline(__always)
  private static func put(_ data: inout [UInt8], _ i: Int, _ x: Int, _ y: Int, _ alpha: Double, _ tint: () -> Tint) {
    let a = clamp01(alpha) * 255
    if a <= 0.25 { return }
    let c = tint()
    data[i * 4] = byte(round(c.r))
    data[i * 4 + 1] = byte(round(c.g))
    data[i * 4 + 2] = byte(round(c.b))
    data[i * 4 + 3] = byte(round(a + grain(x, y)))
  }

  private static func blank(_ width: Int, _ height: Int) -> [UInt8] {
    return [UInt8](repeating: 0, count: width * height * 4)
  }

  /// 0 à 255 vers 0 à 1.
  private static func shares(_ mask: [UInt8], _ count: Int) -> [Float] {
    var level = [Float](repeating: 0, count: count)
    for i in 0..<count { level[i] = Float(Double(mask[i]) / 255) }
    return level
  }

  /// Tailles incohérentes : des images vides (0 × 0).
  private static let nothing = PieceLayer(width: 0, height: 0, rgba: [])

  /// À quel point ce qui entoure la pièce est clair (0 : sombre, 1 : très clair). `pixels` : RGBA, à la taille du
  /// masque. Tailles incohérentes : 0.
  static func aroundLight(pixels: [UInt8], mask: [UInt8], width w: Int, height h: Int, pointsWide: Double) -> Double {
    guard let count = size(w, h, mask, pointsWide), count <= pixels.count / 4 else { return 0 }
    let level = shares(mask, count)
    let near = softBlur(level, w, h, (Light.near * Double(w)) / pointsWide)
    var sum = 0.0
    var n = 0
    for i in 0..<count {
      if Double(near[i]) <= 0.08 || Double(level[i]) >= 0.2 { continue }
      let p = i * 4
      sum += (0.299 * Double(pixels[p]) + 0.587 * Double(pixels[p + 1]) + 0.114 * Double(pixels[p + 2])) / 255
      n += 1
    }
    return n > 0 ? clamp01((sum / Double(n) - 0.42) / 0.3) : 0
  }

  /// La part claire de la lumière au point (x, y) d'une image W × H (0 à 1) : elle tourne autour du centre.
  private static func turnAt(_ x: Int, _ y: Int, _ W: Int, _ H: Int, _ w: Int, _ h: Int, _ center: PiecePoint) -> Double {
    let down = ((Double(y) + 0.5) / Double(H) - center.y) * Double(h)
    let right = ((Double(x) + 0.5) / Double(W) - center.x) * Double(w)
    let a = atan2(down, right)
    return 0.5 + 0.375 * sin(a + Light.turn * 0.9) + 0.125 * sin(2 * a - Light.turn * 0.6)
  }

  /// Les quatre images. `center` : le centre de la pièce, en proportions ; `pointsWide` : largeur affichée, en points ;
  /// `day` : aroundLight ; `window` (0 à 255, comme le masque) : la lumière ne se montre que là ; nil : partout.
  static func make(mask: [UInt8], width w: Int, height h: Int, center: PiecePoint, pointsWide: Double, day: Double, window: [UInt8]? = nil) -> Images {
    guard let count = size(w, h, mask, pointsWide), count <= window?.count ?? count else { return (nothing, nothing, nil, nothing) }
    let perPoint = Double(w) / pointsWide
    let level = shares(mask, count)
    let view = window.map { shares($0, count) }
    let I = Light.ivory
    let C = Light.champagne
    let B = Light.bronze
    let D = Light.bronzeDay
    let E = Light.bronzeDayHigh
    func turnOf(_ x: Int, _ y: Int, _ W: Int, _ H: Int) -> Double { return turnAt(x, y, W, H, w, h, center) }

    // La grande clarté : très floue, donc petite.
    let kWide = max(1, whole((Light.wide * perPoint) / 6))
    let s = reduce(level, w, h, kWide)
    let far = softBlur(s.level, s.w, s.h, (Light.wide * perPoint) / Double(kWide))
    let seenFar = view.map { reduce($0, w, h, kWide).level }
    var wide = blank(s.w, s.h)
    for y in 0..<s.h {
      for x in 0..<s.w {
        let i = y * s.w + x
        let seen = seenFar.map { Double($0[i]) } ?? 1
        let a = pow(clamp01(Double(far[i]) * 1.7), 1.25) * (1 - Double(s.level[i])) * seen
        put(&wide, i, x, y, a) { mix(B, C, turnOf(x, y, s.w, s.h) * 0.55) }
      }
    }

    // Le halo : deux fois plus petit que l'image, sinon sa limite intérieure mordrait sur la pièce.
    let kNear = max(1, whole((Light.near * perPoint) / 8))
    let q = reduce(level, w, h, kNear)
    let mid = softBlur(q.level, q.w, q.h, (Light.near * perPoint) / Double(kNear))
    let seenNear = view.map { reduce($0, w, h, kNear).level }
    var near = blank(q.w, q.h)
    for y in 0..<q.h {
      for x in 0..<q.w {
        let i = y * q.w + x
        let seen = seenNear.map { Double($0[i]) } ?? 1
        let a = pow(clamp01(Double(mid[i]) * 1.75), 1.1) * (1 - Double(q.level[i])) * seen
        put(&near, i, x, y, a) {
          let t = turnOf(x, y, q.w, q.h)
          return mix(mix(B, C, 0.35 + 0.5 * t), mix(D, E, t), day)
        }
      }
    }

    // Le fil : une lueur, une ligne d'ivoire, et le bord de la pièce qui prend la lumière.
    let rim = softBlur(level, w, h, Light.rim * perPoint)
    let thread = softBlur(level, w, h, Light.thread * perPoint)
    var edge = blank(w, h)
    var flash = blank(w, h)
    for y in 0..<h {
      for x in 0..<w {
        let i = y * w + x
        let m = Double(level[i])
        let out = 1 - m
        let halo = Double(rim[i])
        let glow = clamp01(pow(clamp01(halo * 1.9), 1.05) * (0.92 - 0.24 * day) * Light.peak * out)
        let line = clamp01(clamp01(Double(thread[i]) * 2) * 0.85 * Light.peak * out * out)
        let lit = clamp01((1 - halo) * 1.5) * m * 0.34 * Light.peak
        let over = 1 - (1 - line) * (1 - clamp01(lit))
        let a = 1 - (1 - glow) * (1 - over)
        let seen = view.map { Double($0[i]) } ?? 1
        if a > 0.001 {
          put(&edge, i, x, y, a * seen) {
            let t = 0.45 + 0.55 * turnOf(x, y, w, h)
            return mix(mix(C, I, t), I, over / a)
          }
        }
        if m > 0.002 { put(&flash, i, x, y, m * seen) { I } }
      }
    }
    return (
      PieceLayer(width: s.w, height: s.h, rgba: wide),
      PieceLayer(width: q.w, height: q.h, rgba: near),
      PieceLayer(width: w, height: h, rgba: edge),
      PieceLayer(width: w, height: h, rgba: flash)
    )
  }

  /// Contour douteux : un halo diffus autour de l'endroit entouré, dont le milieu reste net ; ni fil, ni bord : il ne
  /// prétend pas suivre la pièce. `zone` : l'intérieur du tracé (0 à 255) ; le reste comme make.
  static func soft(zone: [UInt8], width w: Int, height h: Int, center: PiecePoint, pointsWide: Double, day: Double) -> Images {
    guard let count = size(w, h, zone, pointsWide) else { return (nothing, nothing, nil, nothing) }
    let level = shares(zone, count)
    var area = 0.0
    for i in 0..<count { area += Double(level[i]) }
    let I = Light.ivory
    let C = Light.champagne
    let B = Light.bronze
    let D = Light.bronzeDay
    let E = Light.bronzeDayHigh
    let radius = (area / Double.pi).squareRoot()
    let base = max(1.5, min(radius * Light.soft, (Light.softMost * Double(w)) / pointsWide))
    // La zone floutée : 1 au milieu, 0 dehors, 0,5 sur le tracé.
    func blurred(_ sigma: Double) -> (level: [Float], w: Int, h: Int) {
      let k = max(1, whole(sigma / 5))
      let r = reduce(level, w, h, k)
      return (softBlur(r.level, r.w, r.h, sigma / Double(k)), r.w, r.h)
    }
    func halo(_ sigma: Double, _ power: Double, _ most: Double) -> PieceLayer {
      let s = blurred(sigma)
      var out = blank(s.w, s.h)
      for y in 0..<s.h {
        for x in 0..<s.w {
          let i = y * s.w + x
          let v = clamp01(Double(s.level[i]))
          put(&out, i, x, y, pow(4 * v * (1 - v), power) * most) {
            let t = turnAt(x, y, s.w, s.h, w, h, center)
            return mix(mix(B, C, 0.35 + 0.5 * t), mix(D, E, t), day)
          }
        }
      }
      return PieceLayer(width: s.w, height: s.h, rgba: out)
    }
    let inside = blurred(base * 1.8)
    var flash = blank(inside.w, inside.h)
    for i in 0..<inside.level.count { put(&flash, i, i % inside.w, i / inside.w, Double(inside.level[i])) { I } }
    let wide = halo(base * 2, 1, Light.softPeak * 0.7)
    let near = halo(base, 1.2, Light.softPeak)
    return (wide, near, nil, PieceLayer(width: inside.w, height: inside.h, rgba: flash))
  }
}
