// « Entourez la pièce » : quelle lumière peut-on poser sans se tromper ?
// JUMEAU de src/lib/piece-contour.ts : les mêmes règles, dans le même ordre, avec les mêmes noms. Le site se sert du
// fichier TypeScript, l'iPhone de celui-ci. LES DEUX CHANGENT ENSEMBLE.
// Trois réponses, de la plus précise à la plus prudente :
// 1. « piece » : l'objet entier que le tracé entoure (un sac posé, un manteau sur son cintre), si le téléphone le connaît
//    (iOS 17 : `subject`) ; sinon le contour trouvé par PieceFinder.swift, cherché trois fois avec le tracé à peine déplacé ;
//    s'il ne change pas, il est juste. S'il change, l'image est ambiguë (vêtement porté, matières proches) : il n'est pas
//    montré ;
// 2. « subject » : le bord de la personne ou de l'objet, là où le tracé l'entoure (`subject` encore) ;
// 3. « soft » : un halo diffus autour de l'endroit entouré, sans bord.
// Jamais un contour faux affirmé. Dessin seulement : la zone cherchée reste le rectangle autour du tracé.
import Foundation

enum PieceContour {
  struct Result {
    /// "piece", "subject" ou "soft".
    let level: String
    /// 0 à 255, à la taille de l'image : la pièce, le sujet, ou l'intérieur du tracé.
    let mask: [UInt8]
    /// Où la lumière se montre (0 à 255) ; nil : partout.
    let window: [UInt8]?
    /// Où poser la pastille, en proportions.
    let center: PiecePoint
  }

  private struct Nudge {
    let sx: Double
    let sy: Double
    let dx: Double
    let dy: Double
  }

  private enum Tune {
    /// Les trois tracés : largeur, hauteur, décalage (en proportions de l'image).
    static let nudges = [
      Nudge(sx: 1, sy: 1, dx: 0, dy: 0),
      Nudge(sx: 0.96, sy: 0.97, dx: 0.004, dy: -0.004),
      Nudge(sx: 1.05, sy: 1.04, dx: -0.004, dy: 0.005),
    ]
    /// Part commune des trois formes à partir de laquelle le contour est montré (mesures : fichier TypeScript).
    static let agree = 0.94
    /// Sujet : part du tracé qu'il doit remplir ; longueur de vrai bord, rapportée à la taille du tracé.
    static let subjectShare = 0.12
    static let subjectEdge = 2.0
    /// Objet entier : part de lui-même que le tracé doit tenir ; part du tracé qu'il doit remplir ; part de ce que le tracé
    /// tient qu'il doit représenter.
    static let wholeInside = 0.9
    static let wholeShare = 0.2
    static let wholeMain = 0.7
    /// Un morceau de sujet bien plus petit que le principal (la main d'un passant) n'est pas éclairé.
    static let subjectPiece = 0.15
  }

  private static func overlap(_ a: [UInt8], _ b: [UInt8]) -> Double {
    var both = 0
    var either = 0
    for i in 0..<min(a.count, b.count) {
      let p = a[i] > 127
      let q = b[i] > 127
      if p && q { both += 1 }
      if p || q { either += 1 }
    }
    return either > 0 ? Double(both) / Double(either) : 0
  }

  /// Le tracé autour de son milieu, à peine plus petit ou plus grand, à peine déplacé.
  private static func nudged(_ loop: [PiecePoint], _ by: Nudge) -> [PiecePoint] {
    var x0 = Double.infinity
    var x1 = -Double.infinity
    var y0 = Double.infinity
    var y1 = -Double.infinity
    for p in loop {
      x0 = min(x0, p.x)
      x1 = max(x1, p.x)
      y0 = min(y0, p.y)
      y1 = max(y1, p.y)
    }
    let mx = (x0 + x1) / 2
    let my = (y0 + y1) / 2
    func inside(_ v: Double) -> Double { return min(1, max(0, v)) }
    return loop.map { p in
      PiecePoint(x: inside(mx + (p.x - mx) * by.sx + by.dx), y: inside(my + (p.y - my) * by.sy + by.dy))
    }
  }

  /// nil : un tracé qui n'entoure rien, ou une entrée incohérente.
  /// `pixels` : RGBA ; `loop` : en proportions de l'image ; `subject` : 0 à 255, même taille que l'image, ou nil.
  static func find(pixels: [UInt8], width w: Int, height h: Int, loop: [PiecePoint], subject: [UInt8]?) -> Result? {
    guard PieceFinder.isSound(pixels, w, h, loop) else { return nil }
    let inside = PieceFinder.fillPolygon(loop.map { PiecePoint(x: $0.x * Double(w), y: $0.y * Double(h)) }, w, h)
    var count = 0
    for i in 0..<inside.count { count += Int(inside[i]) }
    if count < 4 { return nil }
    let area = Double(count)
    let around = aroundSubject(subject, inside, area, w, h)
    if let around = around, around.level == "piece" { return around }

    var shapes: [[UInt8]] = []
    var center: PiecePoint?
    for nudge in Tune.nudges {
      let trace = shapes.isEmpty ? loop : nudged(loop, nudge)
      guard let found = PieceFinder.find(pixels: pixels, width: w, height: h, loop: trace, subject: subject) else { return nil }
      if !found.confident || shapes.contains(where: { overlap($0, found.mask) < Tune.agree }) { break }
      if center == nil { center = found.center }
      shapes.append(found.mask)
    }
    if let center = center, shapes.count == Tune.nudges.count {
      return Result(level: "piece", mask: shapes[0], window: nil, center: center)
    }
    return around ?? softly(inside, area, w, h)
  }

  private static func toShare(_ p: PiecePoint, _ w: Int, _ h: Int) -> PiecePoint {
    return PiecePoint(x: (p.x + 0.5) / Double(w), y: (p.y + 0.5) / Double(h))
  }

  /// L'intérieur du tracé, entier.
  private static func softly(_ inside: [UInt8], _ area: Double, _ w: Int, _ h: Int) -> Result {
    let mask: [UInt8] = inside.map { $0 != 0 ? 255 : 0 }
    let center = PieceFinder.heart(inside, w, h, (area / Double.pi).squareRoot() * 0.45)
    return Result(level: "soft", mask: mask, window: nil, center: toShare(center, w, h))
  }

  /// L'objet entier que le tracé entoure, ou le bord du sujet dans le tracé ; nil : sujet inconnu, trop peu présent, ou
  /// sans bord à cet endroit (des lunettes sur un visage).
  private static func aroundSubject(_ subject: [UInt8]?, _ inside: [UInt8], _ area: Double, _ w: Int, _ h: Int) -> Result? {
    let N = w * h
    guard let subject = subject, subject.count >= N else { return nil }
    let radius = (area / Double.pi).squareRoot()
    var grid = [UInt8](repeating: 0, count: N)
    for i in 0..<N { grid[i] = subject[i] > 127 ? 1 : 0 }

    // Les morceaux du sujet que le tracé entoure vraiment
    let (label, sizes) = PieceFinder.components(grid, 1, w, h)
    var held = [Double](repeating: 0, count: sizes.count)
    for i in 0..<N where inside[i] != 0 && grid[i] != 0 { held[label[i]] += 1 }
    let most = held.max() ?? 0
    if most < area * Tune.subjectShare { return nil }

    // Un objet que le tracé tient tout entier : son contour est connu, rien à deviner.
    var whole = 0.0
    var all = 0.0
    var isWhole = [Bool](repeating: false, count: held.count)
    for id in 1..<max(1, held.count) {
      all += held[id]
      if held[id] >= most * Tune.subjectPiece && held[id] >= Double(sizes[id]) * Tune.wholeInside {
        isWhole[id] = true
        whole += held[id]
      }
    }
    if whole >= area * Tune.wholeShare && whole >= all * Tune.wholeMain {
      var mask = [UInt8](repeating: 0, count: N)
      var shape = [UInt8](repeating: 0, count: N)
      for i in 0..<N where grid[i] != 0 && isWhole[label[i]] {
        mask[i] = subject[i]
        shape[i] = 1
      }
      let center = PieceFinder.heart(shape, w, h, radius * 0.45)
      return Result(level: "piece", mask: mask, window: nil, center: toShare(center, w, h))
    }

    // La lumière s'éteint en douceur au bord du tracé
    let out = PieceFinder.distanceTo(inside, 1, w, h)
    var near = [Float](repeating: 0, count: N)
    for i in 0..<N { near[i] = Double(out[i]) <= radius * 0.06 ? 1 : 0 }
    let soft = PieceLayers.softBlur(near, w, h, max(1, radius * 0.08))

    var mask = [UInt8](repeating: 0, count: N)
    var window = [UInt8](repeating: 0, count: N)
    var core = [UInt8](repeating: 0, count: N)
    var edge = 0
    for y in 0..<h {
      for x in 0..<w {
        let i = y * w + x
        // Entre 0 et 255 : la conversion ne peut pas échouer
        window[i] = UInt8((255 * min(1, max(0, Double(soft[i]))) + 0.5).rounded(.down))
        if grid[i] == 0 || held[label[i]] < most * Tune.subjectPiece { continue }
        mask[i] = subject[i]
        if inside[i] == 0 { continue }
        core[i] = 1
        let left = x > 0 && grid[i - 1] == 0
        let right = x < w - 1 && grid[i + 1] == 0
        let above = y > 0 && grid[i - w] == 0
        let under = y < h - 1 && grid[i + w] == 0
        if left || right || above || under { edge += 1 }
      }
    }
    if Double(edge) < radius * Tune.subjectEdge { return nil }
    let center = PieceFinder.heart(core, w, h, radius * 0.45)
    return Result(level: "subject", mask: mask, window: window, center: toShare(center, w, h))
  }
}
