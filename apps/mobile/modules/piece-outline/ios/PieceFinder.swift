// « Entourez la pièce » : du tracé du doigt au contour réel de la pièce. Calcul pur, aucune bibliothèque, tout se passe
// sur l'appareil.
// JUMEAU de src/lib/find-piece.ts : le même calcul, ligne pour ligne, dans le même ordre, avec les mêmes noms. Le site
// se sert du fichier TypeScript, l'iPhone de celui-ci. LES DEUX CHANGENT ENSEMBLE : un réglage changé ici seulement
// donnerait deux contours différents. Les raisons de chaque réglage sont dans le fichier TypeScript.
//
// Principe (GrabCut allégé) :
//   1. on découpe autour du tracé et on réduit (Tune.work px de grand côté) ;
//   2. loin dehors = fond certain ; dedans = pièce probable ;
//   3. deux palettes (mélanges gaussiens) apprises sur les couleurs groupées ;
//   4. coupe minimale (Boykov-Kolmogorov) sur une grille à 8 voisins, quelques passes ; deux ou trois
//      lectures de l'image, et une de plus si le trait passe sur la pièce : la mieux notée gagne ;
//   5. ménage (morceaux, trous), même coupe à une taille plus fine dans une bande autour du bord,
//      masque à la taille reçue ;
//   6. contrôle (taille, étendue, netteté du contour) : si c'est douteux, une forme douce qui suit le tracé.
//
// Entrée conseillée : la photo telle qu'affichée, environ 360 px de large (au-delà, plus lent sans gain).
//
// Propre au Swift : un calcul entier qui déborde, une conversion ou un indice hors bornes ARRÊTENT l'app, là où le
// JavaScript continue. L'entrée est donc vérifiée une fois (find), les conversions passent par `whole`, et les tableaux
// gardent leur contrôle d'indice. Comme en JavaScript, on range en 32 bits (Float) et on calcule en 64 (Double).
import Foundation

struct PiecePoint {
  var x: Double
  var y: Double
}

struct FoundPiece {
  /// 0 à 255, même taille que l'image reçue.
  let mask: [UInt8]
  /// Faux : forme douce suivant le tracé (règle de secours).
  let confident: Bool
  /// Où poser la pastille : toujours DANS la pièce, en proportions.
  let center: PiecePoint
}

enum PieceFinder {
  private struct Input {
    /// Pixels RGBA, ligne par ligne.
    let data: [UInt8]
    let width: Int
    let height: Int
    /// Le tracé, en proportions de l'image (0 à 1).
    let loop: [PiecePoint]
    /// Le sujet de la photo (la personne, l'objet), s'il est connu : 0 à 255, même taille que l'image. La pièce y est
    /// cherchée, jamais dehors.
    let subject: [UInt8]?
  }

  /// Une façon de lire l'image. Aucune ne gagne partout : on en essaie deux ou trois et on garde celle dont le
  /// contour tombe le mieux sur de vraies arêtes.
  private struct Reading {
    /// Poids du chemin le plus lisse depuis le dehors (voir heights).
    let path: Double
    /// La palette du dehors certain est gardée à toutes les passes, une couleur rare y pesant presque
    /// autant qu'une couleur fréquente. 1 : part normale ; sans valeur : pas de mémoire.
    var outShare: Double?
    /// Pareil pour la palette du fond, à chaque passe.
    var bgShare: Double?
  }

  /// Réglages. Distances en part du « rayon » du tracé (racine de surface / pi).
  private enum Tune {
    /// Grand côté de la petite image où l'on cherche la pièce…
    static let work = 128.0
    /// … puis de celle où l'on pose le bord, dans une bande étroite (en petits pixels) autour de lui.
    static let fine = 176.0
    static let band = 2.0
    /// Tracé normal : fond regardé autour, et de combien la pièce peut dépasser.
    static let usual = (margin: 0.45, spill: 0.22)
    /// Tracé trop serré (il passe SUR la pièce) : on regarde plus loin, la pièce peut dépasser davantage.
    static let tight = (margin: 0.95, spill: 0.6)
    /// Part du tracé posée sur la pièce à partir de laquelle on essaie aussi « serré ».
    static let tightShare = 0.2
    static let readings = [Reading(path: 0), Reading(path: 3, outShare: 0.3), Reading(path: 3)]
    /// Accord entre deux lectures : au-delà, la forme est sûre ; et ce qu'un accord ajoute à la note.
    static let sameShape = 0.95
    static let agreeGain = 0.1
    static let passes = 2
    static let fgComps = 5
    static let bgComps = 6
    /// Force du lissage du bord, et ce qu'il en reste sur une arête franche.
    static let smooth = 14.0
    static let floor = 0.02
    /// Variance ajoutée aux palettes (unités Lab au carré).
    static let reg = 10.0
    /// Au-delà, un pixel ne peut pas « crier » plus fort.
    static let maxVote = 7.0
    /// Chemin : écart de couleur sous lequel une marche ne coûte rien, et coût d'un pas.
    static let wayNoise = 1.5
    static let wayBase = 0.25
    /// Part du cœur qui sert de hauteur de référence ; hauteur où le vote change de camp, et sa douceur.
    static let wayTop = 0.6
    static let wayMid = 0.4
    static let waySoft = 0.35
    /// Un dehors à motifs monte tout seul : sa hauteur ne prouve plus rien.
    static let wayDoubt = 0.6
    /// Ce que coûte, à la note, une pièce restée loin d'une partie du tracé.
    static let farCost = 0.05
    /// Netteté du contour (0 à 1) sous laquelle la forme n'est pas crue : secours.
    static let clearRim = 0.87
    /// Plus le contour est tortueux (longueur / racine de l'aire au-delà de `rimLong`), plus il doit être net.
    static let rimLong = 6.0
    static let rimTwist = 0.045
    static let farFrom = 0.2
    /// Et la part de la forme qu'on rejoint du dehors sans franchir d'arête (une épaule, un cou).
    static let leakCost = 0.5
    /// Avantage du milieu du tracé, et retenue près du trait.
    static let placeIn = 0.8
    static let placeEdge = 1.2
  }

  private static let linear: [Float] = (0..<256).map { i in
    let v = Double(i) / 255
    return Float(v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4))
  }
  private static let labSteps = 2048
  private static let labF: [Float] = (0..<(labSteps + 2)).map { i in
    let v = Double(i) / Double(labSteps)
    return Float(v > 0.008856 ? cbrt(v) : 7.787 * v + 16.0 / 116)
  }

  // ---------------------------------------------------------------- nombres, comme en JavaScript

  /// Vers un entier, sans jamais arrêter l'app : partie décimale coupée, hors bornes ramené au bord, « pas un
  /// nombre » = 0.
  private static func whole(_ v: Double) -> Int {
    if v > -1e9 && v < 1e9 { return Int(v) }
    return v >= 1e9 ? 1_000_000_000 : v <= -1e9 ? -1_000_000_000 : 0
  }

  /// Math.round : la moitié monte toujours.
  private static func round(_ v: Double) -> Double {
    let up = v.rounded(.up)
    return up - 0.5 > v ? up - 1 : up
  }

  /// Math.hypot : la même suite d'opérations, pour que deux points à égalité soient départagés pareil.
  private static func hypot(_ x: Double, _ y: Double) -> Double {
    let a = abs(x)
    let b = abs(y)
    let top = max(a, b)
    if !(top > 0) { return 0 }
    return ((a / top) * (a / top) + (b / top) * (b / top)).squareRoot() * top
  }

  private static func clamp(_ v: Double, _ lo: Double, _ hi: Double) -> Double {
    return v < lo ? lo : v > hi ? hi : v
  }

  private static func smoothstep(_ a: Double, _ b: Double, _ v: Double) -> Double {
    let t = clamp((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)
  }

  private static func zeros(_ n: Int) -> [Float] {
    return [Float](repeating: 0, count: n)
  }

  // ---------------------------------------------------------------- palettes

  /// Un mélange gaussien : par composante, log(poids) - 0,5 log|S|, moyenne (3), inverse de S (6).
  private struct Palette {
    var count: Int
    var p: [Double]
  }
  private static let strideP = 10
  private static let logNorm = -0.5 * 3 * log(2 * Double.pi)
  /// Couleur jamais vue : densité plancher (une petite part uniforme sur tout l'espace).
  private static let floorP = 0.02 / 1.2e6

  /// Couleurs groupées : n groupes, moyenne Lab de chacun.
  private struct Bins {
    var n: Int
    var lab: [Float]
  }

  private static func fitPalette(_ bins: Bins, _ weight: [Float], _ wanted: Int, _ reg: Double, _ sharePower: Double = 1) -> Palette {
    let n = bins.n
    let lab = bins.lab
    let K = wanted
    var mean = [Double](repeating: 0, count: K * 3)
    var total = 0.0
    var m0 = 0.0
    var m1 = 0.0
    var m2 = 0.0
    for i in 0..<n {
      let w = Double(weight[i])
      total += w
      m0 += w * Double(lab[i * 3])
      m1 += w * Double(lab[i * 3 + 1])
      m2 += w * Double(lab[i * 3 + 2])
    }
    if !(total > 0) { return Palette(count: 0, p: []) }
    // Départ : du groupe le plus proche de la moyenne, puis à chaque fois le plus « mal servi ».
    var gap = [Double](repeating: .infinity, count: n)
    mean[0] = m0 / total
    mean[1] = m1 / total
    mean[2] = m2 / total
    var owner = [Int](repeating: 0, count: n)
    var count = 1
    for k in 0..<K {
      var best = -1
      var bestScore = 1e-9
      for i in 0..<n {
        let w = Double(weight[i])
        if w <= 0 { continue }
        let a = Double(lab[i * 3]) - mean[k * 3]
        let b = Double(lab[i * 3 + 1]) - mean[k * 3 + 1]
        let c = Double(lab[i * 3 + 2]) - mean[k * 3 + 2]
        let d = a * a + b * b + c * c
        if d < gap[i] {
          gap[i] = d
          owner[i] = k
        }
        let score = w * gap[i]
        if score > bestScore {
          bestScore = score
          best = i
        }
      }
      if k + 1 >= K || best < 0 { break }
      count = k + 2
      mean[(k + 1) * 3] = Double(lab[best * 3])
      mean[(k + 1) * 3 + 1] = Double(lab[best * 3 + 1])
      mean[(k + 1) * 3 + 2] = Double(lab[best * 3 + 2])
    }
    var acc = [Double](repeating: 0, count: count * 4)
    for _ in 0..<5 {
      for o in 0..<acc.count { acc[o] = 0 }
      for i in 0..<n {
        let w = Double(weight[i])
        if w <= 0 { continue }
        let x = Double(lab[i * 3])
        let y = Double(lab[i * 3 + 1])
        let z = Double(lab[i * 3 + 2])
        var best = 0
        var bestD = Double.infinity
        for k in 0..<count {
          let a = x - mean[k * 3]
          let b = y - mean[k * 3 + 1]
          let c = z - mean[k * 3 + 2]
          let d = a * a + b * b + c * c
          if d < bestD {
            bestD = d
            best = k
          }
        }
        owner[i] = best
        let o = best * 4
        acc[o] += w
        acc[o + 1] += w * x
        acc[o + 2] += w * y
        acc[o + 3] += w * z
      }
      for k in 0..<count {
        let w = acc[k * 4]
        if w <= 0 { continue }
        mean[k * 3] = acc[k * 4 + 1] / w
        mean[k * 3 + 1] = acc[k * 4 + 2] / w
        mean[k * 3 + 2] = acc[k * 4 + 3] / w
      }
    }
    var cov = [Double](repeating: 0, count: count * 6)
    for i in 0..<n {
      let w = Double(weight[i])
      if w <= 0 { continue }
      let k = owner[i]
      let a = Double(lab[i * 3]) - mean[k * 3]
      let b = Double(lab[i * 3 + 1]) - mean[k * 3 + 1]
      let c = Double(lab[i * 3 + 2]) - mean[k * 3 + 2]
      let o = k * 6
      cov[o] += w * a * a
      cov[o + 1] += w * a * b
      cov[o + 2] += w * a * c
      cov[o + 3] += w * b * b
      cov[o + 4] += w * b * c
      cov[o + 5] += w * c * c
    }
    var p = [Double](repeating: 0, count: count * strideP)
    var kept = 0
    for k in 0..<count {
      let w = acc[k * 4]
      if w <= total * 0.002 { continue }
      let o = k * 6
      let a = cov[o] / w + reg
      let b = cov[o + 1] / w
      let c = cov[o + 2] / w
      let d = cov[o + 3] / w + reg
      let e = cov[o + 4] / w
      let f = cov[o + 5] / w + reg
      let A = d * f - e * e
      let B = c * e - b * f
      let C = b * e - c * d
      let det = a * A + b * B + c * C
      if !(det > 0) { continue }
      let q = kept * strideP
      p[q] = sharePower * log(w / total) - 0.5 * log(det) + logNorm
      p[q + 1] = mean[k * 3]
      p[q + 2] = mean[k * 3 + 1]
      p[q + 3] = mean[k * 3 + 2]
      p[q + 4] = A / det
      p[q + 5] = B / det
      p[q + 6] = C / det
      p[q + 7] = (a * f - c * c) / det
      p[q + 8] = (b * c - a * e) / det
      p[q + 9] = (a * d - b * b) / det
      kept += 1
    }
    return Palette(count: kept, p: p)
  }

  /// log densité de chaque groupe de couleurs.
  private static func scorePalette(_ bins: Bins, _ palette: Palette, _ out: inout [Float]) {
    let lab = bins.lab
    let p = palette.p
    for i in 0..<bins.n {
      let x = Double(lab[i * 3])
      let y = Double(lab[i * 3 + 1])
      let z = Double(lab[i * 3 + 2])
      var sum = floorP
      for k in 0..<palette.count {
        let q = k * strideP
        let a = x - p[q + 1]
        let b = y - p[q + 2]
        let c = z - p[q + 3]
        let own = a * a * p[q + 4] + b * b * p[q + 7] + c * c * p[q + 9]
        let cross = a * b * p[q + 5] + a * c * p[q + 6] + b * c * p[q + 8]
        let m = own + 2 * cross
        let v = p[q] - 0.5 * m
        if v > -20 { sum += exp(v) }
      }
      out[i] = Float(log(sum))
    }
  }

  // ---------------------------------------------------------------- coupe minimale

  /// Les votes deviennent des entiers.
  private static let scale = 64.0
  private static let none: Int8 = -1
  private static let terminal: Int8 = 8
  private static let orphan: Int8 = 9
  private static let farAway: Int32 = 1 << 29

  /// Les 8 voisins : le sens contraire de d est d ^ 1.
  private static func neighbours(_ W: Int) -> [Int] {
    return [1, -1, W, -W, W + 1, -W - 1, W - 1, -W + 1]
  }

  /// Boykov-Kolmogorov sur une grille à 8 voisins, bordée d'un pixel mort.
  /// `tr` : capacité vers la source (> 0) ou le puits (< 0). `cap[i*8+d]` : arc i vers i+off[d].
  /// Rend 1 du côté de la source (la pièce). `tr` et `cap` sont modifiés.
  /// Les sommes tiennent très largement en 32 bits ; `&+` et `&-` : comme un Int32Array, sans arrêt possible.
  private static func minCut(_ N: Int, _ off: [Int], _ open: [UInt8], _ tr: inout [Int32], _ cap: inout [Int32]) -> [UInt8] {
    var parent = [Int8](repeating: none, count: N)
    var sink = [UInt8](repeating: 0, count: N)
    var stamp = [Int32](repeating: 0, count: N)
    var dist = [Int32](repeating: 0, count: N)
    var next = [Int](repeating: -1, count: N)
    var first = -1
    var last = -1
    var time: Int32 = 0
    var size = 1
    while size < N + 2 { size *= 2 }
    let wrap = size - 1
    var orphans = [Int](repeating: 0, count: size)
    var head = 0
    var tail = 0

    func wake(_ i: Int) {
      if next[i] >= 0 { return }
      if last >= 0 { next[last] = i } else { first = i }
      last = i
      next[i] = i
    }

    for i in 0..<N {
      if open[i] == 0 || tr[i] == 0 { continue }
      sink[i] = tr[i] < 0 ? 1 : 0
      parent[i] = terminal
      dist[i] = 1
      wake(i)
    }

    var current = -1
    while true {
      var i = current
      if i >= 0 {
        next[i] = -1
        if parent[i] == none { i = -1 }
      }
      if i < 0 {
        while true {
          i = first
          if i < 0 { break }
          if next[i] == i {
            first = -1
            last = -1
          } else {
            first = next[i]
          }
          next[i] = -1
          if parent[i] != none { break }
        }
        if i < 0 { break }
      }
      // Croissance
      var from = -1
      var way = 0
      let row = i * 8
      if sink[i] == 0 {
        for d in 0..<8 {
          if cap[row + d] <= 0 { continue }
          let j = i + off[d]
          if parent[j] == none {
            sink[j] = 0
            parent[j] = Int8(truncatingIfNeeded: d ^ 1)
            stamp[j] = stamp[i]
            dist[j] = dist[i] &+ 1
            wake(j)
          } else if sink[j] == 1 {
            from = i
            way = d
            break
          } else if stamp[j] <= stamp[i] && dist[j] > dist[i] {
            parent[j] = Int8(truncatingIfNeeded: d ^ 1)
            stamp[j] = stamp[i]
            dist[j] = dist[i] &+ 1
          }
        }
      } else {
        for d in 0..<8 {
          let j = i + off[d]
          if cap[j * 8 + (d ^ 1)] <= 0 { continue }
          if parent[j] == none {
            sink[j] = 1
            parent[j] = Int8(truncatingIfNeeded: d ^ 1)
            stamp[j] = stamp[i]
            dist[j] = dist[i] &+ 1
            wake(j)
          } else if sink[j] == 0 {
            from = j
            way = d ^ 1
            break
          } else if stamp[j] <= stamp[i] && dist[j] > dist[i] {
            parent[j] = Int8(truncatingIfNeeded: d ^ 1)
            stamp[j] = stamp[i]
            dist[j] = dist[i] &+ 1
          }
        }
      }
      time = time &+ 1
      if from < 0 {
        current = -1
        continue
      }
      next[i] = i
      current = i

      // Augmentation
      let to = from + off[way]
      var push = cap[from * 8 + way]
      var k = from
      while parent[k] != terminal {
        let d = Int(parent[k])
        let j = k + off[d]
        let c = cap[j * 8 + (d ^ 1)]
        if c < push { push = c }
        k = j
      }
      if tr[k] < push { push = tr[k] }
      k = to
      while parent[k] != terminal {
        let d = Int(parent[k])
        let c = cap[k * 8 + d]
        if c < push { push = c }
        k += off[d]
      }
      if 0 &- tr[k] < push { push = 0 &- tr[k] }
      cap[from * 8 + way] = cap[from * 8 + way] &- push
      cap[to * 8 + (way ^ 1)] = cap[to * 8 + (way ^ 1)] &+ push
      k = from
      while parent[k] != terminal {
        let d = Int(parent[k])
        let j = k + off[d]
        let ahead = k * 8 + d
        let back = j * 8 + (d ^ 1)
        cap[ahead] = cap[ahead] &+ push
        cap[back] = cap[back] &- push
        if cap[back] == 0 {
          parent[k] = orphan
          head = (head - 1) & wrap
          orphans[head] = k
        }
        k = j
      }
      tr[k] = tr[k] &- push
      if tr[k] == 0 {
        parent[k] = orphan
        head = (head - 1) & wrap
        orphans[head] = k
      }
      k = to
      while parent[k] != terminal {
        let d = Int(parent[k])
        let j = k + off[d]
        let ahead = k * 8 + d
        let back = j * 8 + (d ^ 1)
        cap[back] = cap[back] &+ push
        cap[ahead] = cap[ahead] &- push
        if cap[ahead] == 0 {
          parent[k] = orphan
          head = (head - 1) & wrap
          orphans[head] = k
        }
        k = j
      }
      tr[k] = tr[k] &+ push
      if tr[k] == 0 {
        parent[k] = orphan
        head = (head - 1) & wrap
        orphans[head] = k
      }

      // Adoption
      while head != tail {
        let o = orphans[head]
        head = (head + 1) & wrap
        let side = sink[o]
        var bestDir = none
        var bestDist = farAway
        for d in 0..<8 {
          let j0 = o + off[d]
          let c = side == 0 ? cap[j0 * 8 + (d ^ 1)] : cap[o * 8 + d]
          if c <= 0 || sink[j0] != side || parent[j0] == none { continue }
          var steps: Int32 = 0
          var j = j0
          while true {
            if stamp[j] == time {
              steps = steps &+ dist[j]
              break
            }
            let a = parent[j]
            steps = steps &+ 1
            if a == terminal {
              stamp[j] = time
              dist[j] = 1
              break
            }
            if a == orphan || a == none {
              steps = farAway
              break
            }
            j += off[Int(a)]
          }
          if steps >= farAway { continue }
          if steps < bestDist {
            bestDir = Int8(truncatingIfNeeded: d)
            bestDist = steps
          }
          j = j0
          while stamp[j] != time {
            stamp[j] = time
            dist[j] = steps
            steps = steps &- 1
            j += off[Int(parent[j])]
          }
        }
        parent[o] = bestDir
        if bestDir != none {
          stamp[o] = time
          dist[o] = bestDist &+ 1
          continue
        }
        for d in 0..<8 {
          let j = o + off[d]
          let a = parent[j]
          if a == none || sink[j] != side { continue }
          let c = side == 0 ? cap[j * 8 + (d ^ 1)] : cap[o * 8 + d]
          if c > 0 { wake(j) }
          if a != terminal && a != orphan && j + off[Int(a)] == o {
            parent[j] = orphan
            orphans[tail] = j
            tail = (tail + 1) & wrap
          }
        }
      }
    }
    var out = [UInt8](repeating: 0, count: N)
    for i in 0..<N where open[i] != 0 && parent[i] != none && sink[i] == 0 { out[i] = 1 }
    return out
  }

  // ---------------------------------------------------------------- formes

  private struct Hit {
    let x: Double
    let turn: Int
  }

  /// Remplit le polygone dans une grille ; points en pixels de la grille. Règle du nombre de tours : un
  /// tour et demi, ou une boucle qui se recroise, reste plein (jamais de trou).
  static func fillPolygon(_ points: [PiecePoint], _ w: Int, _ h: Int) -> [UInt8] {
    var out = [UInt8](repeating: 0, count: w * h)
    let n = points.count
    var hits: [Hit] = []
    for y in 0..<h {
      let cy = Double(y) + 0.5
      hits.removeAll(keepingCapacity: true)
      for i in 0..<n {
        let a = points[i]
        let b = points[(i + 1) % n]
        if (a.y <= cy) != (b.y <= cy) {
          hits.append(Hit(x: a.x + ((cy - a.y) / (b.y - a.y)) * (b.x - a.x), turn: b.y > a.y ? 1 : -1))
        }
      }
      if hits.count < 2 { continue }
      hits.sort { $0.x < $1.x }
      var turns = 0
      for k in 0..<(hits.count - 1) {
        turns += hits[k].turn
        if turns == 0 { continue }
        let from = (hits[k].x - 0.5).rounded(.up)
        let to = (hits[k + 1].x - 0.5).rounded(.down)
        // Rien à remplir dans la grille (ou un tracé absurde : « pas un nombre »)
        guard from <= to, from <= Double(w - 1), to >= 0 else { continue }
        for x in max(0, whole(from))...min(w - 1, whole(to)) { out[y * w + x] = 1 }
      }
    }
    return out
  }

  /// Distance (en pixels) au pixel le plus proche où `seed` vaut `value`. Le bord de l'image ne compte pas.
  static func distanceTo(_ seed: [UInt8], _ value: UInt8, _ w: Int, _ h: Int) -> [Float] {
    var D = zeros(w * h)
    let S = 2.0.squareRoot()
    for i in 0..<D.count { D[i] = seed[i] == value ? 0 : 1e6 }
    for y in 0..<h {
      for x in 0..<w {
        let i = y * w + x
        var v = Double(D[i])
        if v == 0 { continue }
        if x > 0 { v = min(v, Double(D[i - 1]) + 1) }
        if y > 0 {
          v = min(v, Double(D[i - w]) + 1)
          if x > 0 { v = min(v, Double(D[i - w - 1]) + S) }
          if x < w - 1 { v = min(v, Double(D[i - w + 1]) + S) }
        }
        D[i] = Float(v)
      }
    }
    for y in stride(from: h - 1, through: 0, by: -1) {
      for x in stride(from: w - 1, through: 0, by: -1) {
        let i = y * w + x
        var v = Double(D[i])
        if v == 0 { continue }
        if x < w - 1 { v = min(v, Double(D[i + 1]) + 1) }
        if y < h - 1 {
          v = min(v, Double(D[i + w]) + 1)
          if x < w - 1 { v = min(v, Double(D[i + w + 1]) + S) }
          if x > 0 { v = min(v, Double(D[i + w - 1]) + S) }
        }
        D[i] = Float(v)
      }
    }
    return D
  }

  /// Morceaux d'un seul tenant (4 voisins) où `grid` vaut `value`.
  static func components(_ grid: [UInt8], _ value: UInt8, _ w: Int, _ h: Int) -> (label: [Int], sizes: [Int]) {
    var label = [Int](repeating: 0, count: w * h)
    var sizes = [0]
    var stack = [Int](repeating: 0, count: w * h)
    for s in 0..<grid.count {
      if grid[s] != value || label[s] != 0 { continue }
      let id = sizes.count
      var top = 1
      var size = 0
      stack[0] = s
      label[s] = id
      while top > 0 {
        top -= 1
        let i = stack[top]
        size += 1
        let x = i % w
        if x > 0 && label[i - 1] == 0 && grid[i - 1] == value {
          label[i - 1] = id
          stack[top] = i - 1
          top += 1
        }
        if x < w - 1 && label[i + 1] == 0 && grid[i + 1] == value {
          label[i + 1] = id
          stack[top] = i + 1
          top += 1
        }
        if i >= w && label[i - w] == 0 && grid[i - w] == value {
          label[i - w] = id
          stack[top] = i - w
          top += 1
        }
        if i + w < grid.count && label[i + w] == 0 && grid[i + w] == value {
          label[i + w] = id
          stack[top] = i + w
          top += 1
        }
      }
      sizes.append(size)
    }
    return (label, sizes)
  }

  /// Moyenne glissante (carré de côté 2r+1), bords compris, en place via un tampon.
  private static func boxBlur(_ src: inout [Float], _ w: Int, _ h: Int, _ r: Int, _ tmp: inout [Float]) {
    for y in 0..<h {
      let row = y * w
      var sum = 0.0
      var n = 0
      for x in 0..<min(r, w) {
        sum += Double(src[row + x])
        n += 1
      }
      for x in 0..<w {
        if x + r < w {
          sum += Double(src[row + x + r])
          n += 1
        }
        if x - r - 1 >= 0 {
          sum -= Double(src[row + x - r - 1])
          n -= 1
        }
        tmp[row + x] = Float(sum / Double(n))
      }
    }
    for x in 0..<w {
      var sum = 0.0
      var n = 0
      for y in 0..<min(r, h) {
        sum += Double(tmp[y * w + x])
        n += 1
      }
      for y in 0..<h {
        if y + r < h {
          sum += Double(tmp[(y + r) * w + x])
          n += 1
        }
        if y - r - 1 >= 0 {
          sum -= Double(tmp[(y - r - 1) * w + x])
          n -= 1
        }
        src[y * w + x] = Float(sum / Double(n))
      }
    }
  }

  /// Lissage léger (1 2 1 dans les deux sens) : arrondit les marches sans effacer une anse.
  private static func softened(_ cut: [UInt8], _ w: Int, _ h: Int) -> [Float] {
    let N = w * h
    var tmp = zeros(N)
    var out = zeros(N)
    for y in 0..<h {
      for x in 0..<w {
        let i = y * w + x
        let sum = Int(cut[i]) * 2 + Int(cut[x > 0 ? i - 1 : i]) + Int(cut[x < w - 1 ? i + 1 : i])
        tmp[i] = Float(Double(sum) / 4)
      }
    }
    for y in 0..<h {
      for x in 0..<w {
        let i = y * w + x
        let sum = Double(tmp[i]) * 2 + Double(tmp[y > 0 ? i - w : i]) + Double(tmp[y < h - 1 ? i + w : i])
        out[i] = Float(sum / 4)
      }
    }
    return out
  }

  // ---------------------------------------------------------------- contour

  /// Une image de travail : la découpe réduite autour du tracé.
  private struct Frame {
    var w: Int
    var h: Int
    var sx: Double
    var sy: Double
    var cx0: Int
    var cy0: Int
    var cw: Int
    var ch: Int
  }
  private struct Sides {
    let near: [Float]
    let fg: [[Float]]
    let bg: [[Float]]
  }
  /// Tout ce qui ne dépend pas de la façon de lire.
  private struct Scene {
    let f: Frame
    let isTight: Bool
    let spill: Double
    let bins: Bins
    let binOf: [Int]
    let rgb: [UInt8]
    let lab: [Float]
    let inside: [UInt8]
    let inD: [Float]
    let depth: [Float]
    let radius: Double
    let loopArea: Double
    let loopW: Double
    let loopH: Double
    /// Pixel franc (1) ou mélange de deux matières (vers 0).
    let pure: [Float]
    let high: [Float]
    let open: [UInt8]
    let links8: [Int32]
    let toBg: [Int32]
    /// Part du tracé posée sur la pièce.
    let onPiece: Double
    /// Le sujet, à la taille de la petite image ; nil : inconnu.
    let subject: [UInt8]?
  }
  private struct Found {
    let scene: Scene
    let cut: [UInt8]
    let fg: Palette
    let bg: Palette
    let out: Palette?
    let lean: [Float]
    var sure: Bool
    let score: Double
  }

  /// Une entrée sur laquelle aucun calcul ne peut sortir des tableaux : tailles, pixels, tracé.
  static func isSound(_ pixels: [UInt8], _ width: Int, _ height: Int, _ loop: [PiecePoint]) -> Bool {
    guard width > 0, height > 0, loop.count >= 3 else { return false }
    let (area, tooBig) = width.multipliedReportingOverflow(by: height)
    guard !tooBig, area <= pixels.count / 4 else { return false }
    return loop.allSatisfy { $0.x.isFinite && $0.y.isFinite }
  }

  /// nil : un tracé qui n'entoure rien (l'app le refuse avant), ou une entrée incohérente.
  /// `pixels` : RGBA, 4 octets par point ; `loop` : en proportions de l'image ; `subject` : 0 à 255, même taille que
  /// l'image, ou nil (trop court : ignoré).
  static func find(pixels: [UInt8], width: Int, height: Int, loop: [PiecePoint], subject: [UInt8]? = nil) -> FoundPiece? {
    guard isSound(pixels, width, height, loop) else { return nil }
    let input = Input(data: pixels, width: width, height: height, loop: loop, subject: subject)

    let usual = prepare(input, false)
    var best = pick(usual)
    // Tracé (en partie) posé sur la pièce : un second essai regarde plus loin que le trait.
    if usual.onPiece > Tune.tightShare {
      let wider = pick(prepare(input, true))
      if wider.sure && (!best.sure || wider.score > best.score + 0.02) {
        best = wider
      } else if usual.onPiece > 0.55 && best.sure {
        best.sure = false
      }
    }
    if best.scene.loopArea < 4 { return nil }
    return finish(input, best)
  }

  /// Les lectures, et la meilleure : celle qui passe le contrôle, au contour net, proche du tracé, et
  /// d'accord avec les autres. Deux premières lectures d'accord : inutile d'en essayer d'autres.
  private static func pick(_ scene: Scene) -> Found {
    var found = [solve(scene, Tune.readings[0])]
    for reading in Tune.readings.dropFirst() {
      if found.count == 2 && (found[0].sure || found[1].sure) && overlap(found[0].cut, found[1].cut) > Tune.sameShape { break }
      found.append(solve(scene, reading))
    }
    var best = found[0]
    var bestScore = -Double.infinity
    for (k, one) in found.enumerated() {
      var common = 0.0
      for m in 0..<found.count where m != k { common += overlap(one.cut, found[m].cut) }
      let agree = found.count > 1 ? (Tune.agreeGain * common) / Double(found.count - 1) : 0
      let score = one.score + agree + (one.sure ? 10 : 0)
      if score > bestScore {
        bestScore = score
        best = one
      }
    }
    return best
  }

  /// Part commune de deux formes (1 : identiques).
  private static func overlap(_ a: [UInt8], _ b: [UInt8]) -> Double {
    var both = 0
    var any = 0
    for i in 0..<min(a.count, b.count) {
      both += Int(a[i] & b[i])
      any += Int(a[i] | b[i])
    }
    return any > 0 ? Double(both) / Double(any) : 1
  }

  /// Pixel pris entre deux matières : sa couleur est un mélange, elle ne prouve rien (0,15 à 1).
  private static func pureness(_ lab: [Float], _ w: Int, _ h: Int, _ band: [UInt8]? = nil) -> [Float] {
    var pure = [Float](repeating: 1, count: w * h)
    if w < 3 || h < 3 { return pure }
    for y in 1..<(h - 1) {
      for x in 1..<(w - 1) {
        let i = y * w + x
        if let band = band, band[i] == 0 { continue }
        var worst = 0.0
        for d in 0..<2 {
          let jump = d == 0 ? 1 : w
          let p = (i - jump) * 3
          let q = (i + jump) * 3
          let whole = square(lab, p, q)
          // Vraiment entre les deux : ni plus près de l'un que de l'autre
          if whole <= 300 || whole <= worst { continue }
          let o = i * 3
          let less = min(square(lab, p, o), square(lab, q, o))
          if less > whole * 0.04 { worst = whole }
        }
        if worst > 0 { pure[i] = Float(max(0.15, exp(-(worst - 300) / 900))) }
      }
    }
    return pure
  }

  @inline(__always)
  private static func square(_ lab: [Float], _ p: Int, _ q: Int) -> Double {
    let a = Double(lab[p]) - Double(lab[q])
    let b = Double(lab[p + 1]) - Double(lab[q + 1])
    let c = Double(lab[p + 2]) - Double(lab[q + 2])
    return a * a + b * b + c * c
  }

  private struct Shrunk {
    let rgb: [UInt8]
    let lab: [Float]
    let binOf: [Int]
    let bins: Bins
  }

  /// La découpe, réduite à la taille du cadre de travail.
  private static func shrink(_ input: Input, _ f: Frame) -> Shrunk {
    let data = input.data
    let width = input.width
    let w = f.w
    let h = f.h
    let linear = self.linear
    let labF = self.labF
    let steps = Double(labSteps)
    let N = w * h
    // Réduction par moyenne, puis Lab et groupes de couleurs (5 bits par canal)
    var rgb = [UInt8](repeating: 0, count: N * 3)
    var lab = zeros(N * 3)
    var binOf = [Int](repeating: 0, count: N)
    var slot = [Int](repeating: -1, count: 32768)
    var binLab: [Double] = []
    var binSize: [Int] = []
    for y in 0..<h {
      let ya = f.cy0 + whole(Double(y) * f.sy)
      let yb = max(ya + 1, f.cy0 + whole(Double(y + 1) * f.sy))
      for x in 0..<w {
        let xa = f.cx0 + whole(Double(x) * f.sx)
        let xb = max(xa + 1, f.cx0 + whole(Double(x + 1) * f.sx))
        var r = 0
        var g = 0
        var b = 0
        for v in ya..<yb {
          var o = (v * width + xa) * 4
          for _ in xa..<xb {
            r += Int(data[o])
            g += Int(data[o + 1])
            b += Int(data[o + 2])
            o += 4
          }
        }
        let n = (yb - ya) * (xb - xa)
        r /= n
        g /= n
        b /= n
        let lr = Double(linear[r])
        let lg = Double(linear[g])
        let lb = Double(linear[b])
        let fx = Double(labF[whole((0.4124 * lr + 0.3576 * lg + 0.1805 * lb) * (steps / 0.95047))])
        let fy = Double(labF[whole((0.2126 * lr + 0.7152 * lg + 0.0722 * lb) * steps)])
        let fz = Double(labF[whole((0.0193 * lr + 0.1192 * lg + 0.9505 * lb) * (steps / 1.08883))])
        let i = y * w + x
        let L = 116 * fy - 16
        let A = 500 * (fx - fy)
        let B = 200 * (fy - fz)
        rgb[i * 3] = UInt8(truncatingIfNeeded: r)
        rgb[i * 3 + 1] = UInt8(truncatingIfNeeded: g)
        rgb[i * 3 + 2] = UInt8(truncatingIfNeeded: b)
        lab[i * 3] = Float(L)
        lab[i * 3 + 1] = Float(A)
        lab[i * 3 + 2] = Float(B)
        let key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)
        var s = slot[key]
        if s < 0 {
          s = binSize.count
          slot[key] = s
          binSize.append(0)
          for _ in 0..<3 { binLab.append(0) }
        }
        binSize[s] += 1
        binLab[s * 3] += L
        binLab[s * 3 + 1] += A
        binLab[s * 3 + 2] += B
        binOf[i] = s
      }
    }
    let nb = binSize.count
    var bins = Bins(n: nb, lab: zeros(nb * 3))
    for s in 0..<nb {
      for c in 0..<3 { bins.lab[s * 3 + c] = Float(binLab[s * 3 + c] / Double(binSize[s])) }
    }
    return Shrunk(rgb: rgb, lab: lab, binOf: binOf, bins: bins)
  }

  /// Le sujet, à la taille du cadre de travail.
  private static func subjectAt(_ input: Input, _ f: Frame) -> [UInt8]? {
    let width = input.width
    let height = input.height
    guard let subject = input.subject, subject.count >= width * height else { return nil }
    var small = [UInt8](repeating: 0, count: f.w * f.h)
    for y in 0..<f.h {
      let row = min(height - 1, whole(Double(f.cy0) + (Double(y) + 0.5) * f.sy)) * width
      for x in 0..<f.w {
        let at = row + min(width - 1, whole(Double(f.cx0) + (Double(x) + 0.5) * f.sx))
        small[y * f.w + x] = subject[at] > 127 ? 1 : 0
      }
    }
    return small
  }

  /// Vrai aussi quand le sujet est inconnu.
  @inline(__always)
  private static func holds(_ subject: [UInt8]?, _ i: Int) -> Bool {
    guard let subject = subject else { return true }
    return subject[i] != 0
  }

  private static let stepX = [1, 0, 1, -1]
  private static let stepY = [0, 1, 1, 1]

  private static func prepare(_ input: Input, _ isTight: Bool) -> Scene {
    let width = Double(input.width)
    let height = Double(input.height)
    let (margin, spill) = isTight ? Tune.tight : Tune.usual

    // Cadre de travail
    var x0 = 1.0
    var y0 = 1.0
    var x1 = 0.0
    var y1 = 0.0
    for p in input.loop {
      x0 = min(x0, p.x)
      y0 = min(y0, p.y)
      x1 = max(x1, p.x)
      y1 = max(y1, p.y)
    }
    let loopW = max(1, (x1 - x0) * width)
    let loopH = max(1, (y1 - y0) * height)
    let pad = max(4, (margin * (loopW * loopH).squareRoot()) / 2 + 2)
    let cx0 = whole(clamp((x0 * width - pad).rounded(.down), 0, width - 1))
    let cy0 = whole(clamp((y0 * height - pad).rounded(.down), 0, height - 1))
    let cx1 = whole(clamp((x1 * width + pad).rounded(.up), Double(cx0 + 1), width))
    let cy1 = whole(clamp((y1 * height + pad).rounded(.up), Double(cy0 + 1), height))
    let cw = cx1 - cx0
    let ch = cy1 - cy0
    let scaling = min(1, Tune.work / Double(max(cw, ch)))
    let w = max(8, whole(round(Double(cw) * scaling)))
    let h = max(8, whole(round(Double(ch) * scaling)))
    let N = w * h
    let sx = Double(cw) / Double(w)
    let sy = Double(ch) / Double(h)
    let f = Frame(w: w, h: h, sx: sx, sy: sy, cx0: cx0, cy0: cy0, cw: cw, ch: ch)

    let small = shrink(input, f)
    let lab = small.lab
    let binOf = small.binOf
    let bins = small.bins
    let nb = bins.n

    // Le tracé dans la petite image, et la distance signée (> 0 dedans), en « rayons »
    let poly = input.loop.map { PiecePoint(x: ($0.x * width - Double(cx0)) / sx, y: ($0.y * height - Double(cy0)) / sy) }
    let inside = fillPolygon(poly, w, h)
    var loopArea = 0.0
    for i in 0..<N { loopArea += Double(inside[i]) }
    let radius = max(3, (loopArea / Double.pi).squareRoot())
    let inD = distanceTo(inside, 0, w, h)
    let outD = distanceTo(inside, 1, w, h)
    var depth = zeros(N)
    for i in 0..<N { depth[i] = Float((inside[i] != 0 ? min(Double(inD[i]), radius * 2) : -Double(outD[i])) / radius) }

    // Écarts de couleur entre voisins : à droite, en bas, et les deux diagonales du bas
    var gap: [[Float]] = []
    var sum = 0.0
    var links = 0
    for d in 0..<4 {
      var G = zeros(N)
      let jump = stepY[d] * w + stepX[d]
      let from = stepX[d] < 0 ? 1 : 0
      let to = stepX[d] > 0 ? w - 1 : w
      for y in 0..<(h - stepY[d]) {
        for x in from..<to {
          let i = y * w + x
          let e = square(lab, i * 3, (i + jump) * 3)
          G[i] = Float(e)
          if d < 2 {
            sum += e < 400 ? e : 400
            links += 1
          }
        }
      }
      gap.append(G)
    }
    let beta = 1 / (2 * max(3, sum / Double(links)))

    // Le tracé passe-t-il sur la pièce ? On compare le bord du tracé au cœur et au lointain.
    var onPiece = 0.0
    if !isTight {
      var core = zeros(nb)
      var far = zeros(nb)
      for i in 0..<N {
        let d = Double(depth[i])
        if d > 0.4 { core[binOf[i]] += 1 } else if d < -0.3 { far[binOf[i]] += 1 }
      }
      var inCore = zeros(nb)
      var inFar = zeros(nb)
      scorePalette(bins, fitPalette(bins, core, 4, Tune.reg), &inCore)
      scorePalette(bins, fitPalette(bins, far, 4, Tune.reg), &inFar)
      var ring = 0
      var on = 0
      for i in 0..<N {
        let d = Double(depth[i])
        if d < -0.16 || d > 0 { continue }
        ring += 1
        if Double(inCore[binOf[i]]) - Double(inFar[binOf[i]]) > 2 { on += 1 }
      }
      onPiece = ring > 0 ? Double(on) / Double(ring) : 0
    }

    let pure = pureness(lab, w, h)
    let high = heights(depth, spill, gap, w, h)

    // Arcs entre voisins : forts où l'image est lisse, faibles sur une vraie arête
    let W = w + 2
    let M = W * (h + 2)
    let off = neighbours(W)
    var open = [UInt8](repeating: 0, count: M)
    let subject = subjectAt(input, f)
    for y in 0..<h {
      for x in 0..<w {
        let i = y * w + x
        if Double(depth[i]) > -spill && holds(subject, i) { open[(y + 1) * W + x + 1] = 1 }
      }
    }
    var links8 = [Int32](repeating: 0, count: M * 8)
    var toBg = [Int32](repeating: 0, count: M)
    for d in 0..<4 {
      let G = gap[d]
      let force = scale * Tune.smooth * (d < 2 ? 1 : 0.7071)
      let from = stepX[d] < 0 ? 1 : 0
      let to = stepX[d] > 0 ? w - 1 : w
      for y in 0..<(h - stepY[d]) {
        for x in from..<to {
          let k = (y + 1) * W + x + 1
          let k2 = k + off[d * 2]
          if open[k] == 0 && open[k2] == 0 { continue }
          let v = Int32(truncatingIfNeeded: whole(round(force * (Tune.floor + exp(-beta * Double(G[y * w + x]))))))
          if open[k] != 0 && open[k2] != 0 {
            links8[k * 8 + d * 2] = v
            links8[k2 * 8 + d * 2 + 1] = v
          } else if open[k] != 0 {
            toBg[k] = toBg[k] &+ v
          } else {
            toBg[k2] = toBg[k2] &+ v
          }
        }
      }
    }

    return Scene(
      f: f,
      isTight: isTight,
      spill: spill,
      bins: bins,
      binOf: binOf,
      rgb: small.rgb,
      lab: lab,
      inside: inside,
      inD: inD,
      depth: depth,
      radius: radius,
      loopArea: loopArea,
      loopW: loopW / sx,
      loopH: loopH / sy,
      pure: pure,
      high: high,
      open: open,
      links8: links8,
      toBg: toBg,
      onPiece: onPiece,
      subject: subject
    )
  }

  /// Une lecture : palettes, coupes, ménage, contrôle.
  private static func solve(_ scene: Scene, _ reading: Reading) -> Found {
    let isTight = scene.isTight
    let spill = scene.spill
    let bins = scene.bins
    let binOf = scene.binOf
    let lab = scene.lab
    let inside = scene.inside
    let depth = scene.depth
    let radius = scene.radius
    let loopArea = scene.loopArea
    let pure = scene.pure
    let high = scene.high
    let open = scene.open
    let toBg = scene.toBg
    let subject = scene.subject
    let w = scene.f.w
    let h = scene.f.h
    let N = w * h
    let W = w + 2
    let M = W * (h + 2)
    let off = neighbours(W)
    let nb = bins.n

    // Palettes de départ : le dehors, et ce qui, dedans, ne lui ressemble pas
    var bgW = zeros(nb)
    var fgW = zeros(nb)
    var outW = zeros(nb)
    var logB = zeros(nb)
    var logF = zeros(nb)
    var logOut = zeros(nb)
    for i in 0..<N {
      let d = Double(depth[i])
      if d >= 0.12 { continue }
      let s = binOf[i]
      let own = Double(pure[i])
      if isTight {
        if d < -0.45 {
          bgW[s] = Float(Double(bgW[s]) + own)
        } else if d < -0.2 {
          bgW[s] = Float(Double(bgW[s]) + 0.15 * own)
        }
      } else if d < 0 {
        bgW[s] = Float(Double(bgW[s]) + (d < -spill * 0.5 ? 1 : 0.5) * own)
      } else {
        bgW[s] = Float(Double(bgW[s]) + 0.25 * own)
      }
      if d < (isTight ? -0.45 : 0) { outW[s] = Float(Double(outW[s]) + own) }
    }
    let bgShare = reading.bgShare ?? 1
    var out: Palette?
    if let outShare = reading.outShare {
      let palette = fitPalette(bins, outW, Tune.bgComps, Tune.reg, outShare)
      scorePalette(bins, palette, &logOut)
      out = palette
    }
    func readBg() -> Palette {
      let palette = fitPalette(bins, bgW, Tune.bgComps, Tune.reg, bgShare)
      scorePalette(bins, palette, &logB)
      if out != nil {
        for s in 0..<nb where logOut[s] > logB[s] { logB[s] = logOut[s] }
      }
      return palette
    }
    var bg = readBg()
    for i in 0..<N {
      let d = Double(depth[i])
      if d <= 0.06 || !holds(subject, i) { continue }
      let s = binOf[i]
      let strange = 1 / (1 + exp((Double(logB[s]) + 11.5) * 1.2))
      let climb = reading.path > 0 ? 0.05 + smoothstep(-1, 0.6, Double(high[i])) : 1
      fgW[s] = Float(Double(fgW[s]) + smoothstep(0.03, 0.45, d) * (0.04 + strange) * Double(pure[i]) * climb)
    }
    var fg = fitPalette(bins, fgW, Tune.fgComps, Tune.reg)
    scorePalette(bins, fg, &logF)

    // Passes
    var cut = [UInt8](repeating: 0, count: N)
    var votes = zeros(N)
    var lean = zeros(N)
    var tr = [Int32](repeating: 0, count: M)
    for pass in 0..<Tune.passes {
      for y in 0..<h {
        for x in 0..<w {
          let k = (y + 1) * W + x + 1
          if open[k] == 0 { continue }
          let i = y * w + x
          let s = binOf[i]
          let d = Double(depth[i])
          let own = Double(pure[i])
          let climb = reading.path * Double(high[i])
          let place: Double
          if isTight {
            place = d < 0 ? 0.4 + (d / spill) * 2.4 : 0.4 + 1.4 * smoothstep(0, 0.3, d)
          } else {
            place = d < 0 ? -Tune.placeEdge + (d / spill) * 4 : -Tune.placeEdge + (Tune.placeEdge + Tune.placeIn) * smoothstep(0, 0.5, d)
          }
          let color = clamp(Double(logF[s]) - Double(logB[s]), -Tune.maxVote, Tune.maxVote)
          let vote = (color + climb) * own + (place > 0 ? place * own : place)
          votes[i] = Float(vote)
          lean[i] = Float(place + climb)
          tr[k] = Int32(truncatingIfNeeded: whole(round(scale * vote))) &- toBg[k]
        }
      }
      var cap = scene.links8
      let side = minCut(M, off, open, &tr, &cap)
      var count = 0
      for y in 0..<h {
        for x in 0..<w {
          let v = side[(y + 1) * W + x + 1]
          cut[y * w + x] = v
          count += Int(v)
        }
      }
      if count < 20 || pass + 1 == Tune.passes { break }
      for s in 0..<nb {
        fgW[s] = 0
        bgW[s] = 0
      }
      for i in 0..<N {
        if cut[i] != 0 { fgW[binOf[i]] += pure[i] } else { bgW[binOf[i]] += pure[i] }
      }
      fg = fitPalette(bins, fgW, Tune.fgComps, Tune.reg)
      scorePalette(bins, fg, &logF)
      bg = readBg()
    }

    tidy(&cut, votes, w, h)

    // Contrôle : taille, étendue, et netteté du contour (écart de couleur de part et d'autre)
    var area = 0.0
    var kept = 0.0
    var leak = 0.0
    var bx0 = w
    var by0 = h
    var bx1 = -1
    var by1 = -1
    var rim = 0.0
    var sharp = 0.0
    var clear = 0.0
    var limit = 0.0
    for y in 0..<h {
      for x in 0..<w {
        let i = y * w + x
        if cut[i] == 0 { continue }
        area += 1
        if Double(high[i]) < -0.3 && depth[i] > 0 { leak += 1 }
        kept += Double(inside[i])
        if x < bx0 { bx0 = x }
        if x > bx1 { bx1 = x }
        if y < by0 { by0 = y }
        if y > by1 { by1 = y }
        if x < 2 || y < 2 || x >= w - 2 || y >= h - 2 { continue }
        for d in 0..<4 {
          let jump = d == 0 ? 1 : d == 1 ? -1 : d == 2 ? w : -w
          if cut[i + jump] != 0 { continue }
          let e = square(lab, (i - jump) * 3, (i + 2 * jump) * 3).squareRoot()
          rim += 1
          sharp += min(1, e / 20)
          if e > 9 { clear += 1 }
          if Double(depth[i]) < -spill + 2.5 / radius { limit += 1 }
        }
      }
    }
    let share = area / max(1, loopArea)
    let spanX = Double(bx1 - bx0 + 1) / scene.loopW
    let spanY = Double(by1 - by0 + 1) / scene.loopH
    // La pièce doit approcher le tracé de partout : on n'entoure pas du vide d'un seul côté.
    let toPiece = distanceTo(cut, 1, w, h)
    var gaps: [Double] = []
    for i in 0..<N where inside[i] != 0 && Double(depth[i]) * radius < 1.5 { gaps.append(min(9, Double(toPiece[i]) / radius)) }
    gaps.sort()
    let far = gaps.isEmpty ? 0 : gaps[whole(Double(gaps.count) * 0.9)]
    let near = gaps.isEmpty ? 0 : gaps[whole(Double(gaps.count) * 0.1)]
    let score = (rim > 0 ? sharp / rim : 0) - Tune.farCost * max(0, far - Tune.farFrom) - Tune.leakCost * (leak / max(1, area))
    let stuck = rim > 0 ? limit / rim : 0
    let cover = kept / max(1, loopArea)
    let span = min(spanX, spanY)
    let clean = Tune.clearRim + Tune.rimTwist * max(0, rim / area.squareRoot() - Tune.rimLong)
    // Ce qui rend le contour douteux, dans l'ordre : trop petit ou trop grand pour le tracé, il ne le remplit pas, son bord
    // ne suit aucune arête, il n'est que d'un côté, il déborde, ou un tracé serré est mal rempli.
    let sure =
      share >= 0.14
      && share <= (isTight ? 2.4 : 1.35)
      && span >= 0.4
      && (share >= 0.25 || span >= 0.6)
      && sharp / max(1, rim) >= clean
      && (far <= 0.6 || near >= 0.3)
      && stuck <= 0.12
      && (!isTight || cover >= 0.85)
    return Found(scene: scene, cut: cut, fg: fg, bg: bg, out: out, lean: lean, sure: sure, score: score)
  }

  /// Ménage : la grande pièce (et sa jumelle : boucles d'oreilles, chaussures) ; un trou n'est bouché
  /// que s'il est minuscule, ou petit et sans vraie couleur de fond.
  private static func tidy(_ cut: inout [UInt8], _ votes: [Float]?, _ w: Int, _ h: Int) {
    let N = w * h
    let (label, sizes) = components(cut, 1, w, h)
    let big = Double(sizes.max() ?? 0)
    for i in 0..<N where cut[i] != 0 && Double(sizes[label[i]]) < big * 0.2 { cut[i] = 0 }
    let holes = components(cut, 0, w, h)
    var edge = [UInt8](repeating: 0, count: holes.sizes.count)
    var mood = zeros(holes.sizes.count)
    for x in 0..<w {
      edge[holes.label[x]] = 1
      edge[holes.label[(h - 1) * w + x]] = 1
    }
    for y in 0..<h {
      edge[holes.label[y * w]] = 1
      edge[holes.label[y * w + w - 1]] = 1
    }
    if let votes = votes {
      for i in 0..<N where cut[i] == 0 { mood[holes.label[i]] += votes[i] }
    }
    for i in 0..<N {
      let id = holes.label[i]
      if cut[i] != 0 || edge[id] != 0 { continue }
      let size = Double(holes.sizes[id])
      if size < max(8, big * 0.004) || (votes != nil && size < big * 0.03 && Double(mood[id]) / size > -2) { cut[i] = 1 }
    }
  }

  /// Le bord, posé à une taille plus fine : même coupe, mais seulement dans une bande autour du
  /// premier contour ; le reste est acquis.
  private static func sharpen(_ input: Input, _ found: Found) -> (f: Frame, cut: [UInt8]) {
    let c = found.scene.f
    let lean = found.lean
    let scaling = min(1, Tune.fine / Double(max(c.cw, c.ch)))
    let w = max(8, whole(round(Double(c.cw) * scaling)))
    let h = max(8, whole(round(Double(c.ch) * scaling)))
    if w <= c.w || h <= c.h { return (c, found.cut) }
    var f = c
    f.w = w
    f.h = h
    f.sx = Double(c.cw) / Double(w)
    f.sy = Double(c.ch) / Double(h)
    let N = w * h
    let small = shrink(input, f)
    let lab = small.lab
    let binOf = small.binOf
    let bins = small.bins
    let toOut = distanceTo(found.cut, 0, c.w, c.h)
    let toIn = distanceTo(found.cut, 1, c.w, c.h)
    var cut = [UInt8](repeating: 0, count: N)
    var band = [UInt8](repeating: 0, count: N)
    var from = [Int](repeating: 0, count: N)
    let reach = Tune.band + 0.5
    let subject = subjectAt(input, f)
    for y in 0..<h {
      let row = min(c.h - 1, whole(((Double(y) + 0.5) * Double(c.h)) / Double(h))) * c.w
      for x in 0..<w {
        let i = y * w + x
        let k = row + min(c.w - 1, whole(((Double(x) + 0.5) * Double(c.w)) / Double(w)))
        from[i] = k
        if !holds(subject, i) { continue }
        if Double(toOut[k]) > reach {
          cut[i] = 1
        } else if Double(toIn[k]) <= reach {
          band[i] = 1
        }
      }
    }
    // Seules les couleurs de la bande sont notées
    let nb = bins.n
    var used = [UInt8](repeating: 0, count: nb)
    for i in 0..<N where band[i] != 0 { used[binOf[i]] = 1 }
    var slot = [Int](repeating: 0, count: nb)
    var few = Bins(n: 0, lab: [])
    for s in 0..<nb where used[s] != 0 {
      slot[s] = few.n
      few.n += 1
      for c in 0..<3 { few.lab.append(bins.lab[s * 3 + c]) }
    }
    var logF = zeros(few.n)
    var logB = zeros(few.n)
    scorePalette(few, found.fg, &logF)
    scorePalette(few, found.bg, &logB)
    if let out = found.out {
      var logOut = zeros(few.n)
      scorePalette(few, out, &logOut)
      for s in 0..<few.n where logOut[s] > logB[s] { logB[s] = logOut[s] }
    }
    let pure = pureness(lab, w, h, band)

    let W = w + 2
    let M = W * (h + 2)
    let off = neighbours(W)
    let aside = [1, -1, 0, 0, 1, -1, -1, 1]
    let below = [0, 0, 1, -1, 1, -1, 1, -1]
    var open = [UInt8](repeating: 0, count: M)
    var tr = [Int32](repeating: 0, count: M)
    var cap = [Int32](repeating: 0, count: M * 8)
    var sum = 0.0
    var links = 0
    for y in 0..<h {
      for x in 0..<w {
        let i = y * w + x
        if band[i] == 0 { continue }
        open[(y + 1) * W + x + 1] = 1
        if x < w - 1 {
          sum += min(400, square(lab, i * 3, i * 3 + 3))
          links += 1
        }
        if y < h - 1 {
          sum += min(400, square(lab, i * 3, (i + w) * 3))
          links += 1
        }
      }
    }
    let beta = 1 / (2 * max(3, sum / Double(max(1, links))))
    for y in 0..<h {
      for x in 0..<w {
        let i = y * w + x
        if band[i] == 0 { continue }
        let k = (y + 1) * W + x + 1
        let s = slot[binOf[i]]
        let bias = Double(lean[from[i]])
        let own = Double(pure[i])
        let color = clamp(Double(logF[s]) - Double(logB[s]), -Tune.maxVote, Tune.maxVote) * own
        var t = scale * (color + (bias > 0 ? bias * own : bias))
        for d in 0..<8 {
          let nx = x + aside[d]
          let ny = y + below[d]
          if nx < 0 || ny < 0 || nx >= w || ny >= h { continue }
          let j = ny * w + nx
          let both = band[j] == 1
          if both && (d & 1) == 1 { continue }
          let v = round(scale * Tune.smooth * (d < 4 ? 1 : 0.7071) * (Tune.floor + exp(-beta * square(lab, i * 3, j * 3))))
          if both {
            cap[k * 8 + d] = Int32(truncatingIfNeeded: whole(v))
            cap[(k + off[d]) * 8 + d + 1] = Int32(truncatingIfNeeded: whole(v))
          } else {
            t += cut[j] != 0 ? v : -v
          }
        }
        tr[k] = Int32(truncatingIfNeeded: whole(round(t)))
      }
    }
    let side = minCut(M, off, open, &tr, &cap)
    for y in 0..<h {
      for x in 0..<w where band[y * w + x] != 0 { cut[y * w + x] = side[(y + 1) * W + x + 1] }
    }
    tidy(&cut, nil, w, h)
    return (f, cut)
  }

  /// La « hauteur » de chaque point : ce qu'il faut franchir d'arêtes pour y venir du dehors, par le
  /// chemin le plus lisse. Un bras, un cou qui sortent du tracé se rejoignent sans rien franchir :
  /// hauteur presque nulle, même au milieu du tracé. 1 = la hauteur du cœur de la pièce.
  private static func heights(_ depth: [Float], _ spill: Double, _ gap: [[Float]], _ w: Int, _ h: Int) -> [Float] {
    let N = w * h
    var cost: [[Float]] = []
    for d in 0..<4 {
      let G = gap[d]
      var C = zeros(N)
      let base = Tune.wayBase * (d < 2 ? 1 : 1.414)
      for i in 0..<N { C[i] = Float(base + max(0, Double(G[i]).squareRoot() - Tune.wayNoise)) }
      cost.append(C)
    }
    var climb = zeros(N)
    for i in 0..<N { climb[i] = Double(depth[i]) < -spill * 0.5 ? 0 : 1e6 }
    spread(&climb, cost, w, h)
    var core: [Float] = []
    for i in 0..<N where Double(depth[i]) > 0.3 { core.append(climb[i]) }
    core.sort()
    let top = core.isEmpty ? 6 : max(6, Double(core[whole(Double(core.count) * Tune.wayTop)]))
    // Un fond à motifs fait monter le chemin à lui seul : ce qui est monté entre le dehors et le
    // tracé dit de combien il monterait encore jusqu'au cœur.
    var rim: [Float] = []
    for i in 0..<N where depth[i] <= 0 && Double(depth[i]) > -0.05 { rim.append(climb[i]) }
    rim.sort()
    let slope = rim.isEmpty ? 0 : Double(rim[rim.count / 2]) / (spill * 0.5)
    let trust = clamp(1.25 - (Tune.wayDoubt * slope) / top, 0, 1)
    for i in 0..<N {
      let v = clamp((Double(climb[i]) / top - Tune.wayMid) / Tune.waySoft, -1, 1)
      climb[i] = Float(v > 0 ? v * trust : v)
    }
    return climb
  }

  /// Distance le long de l'image, en deux allers-retours.
  private static func spread(_ D: inout [Float], _ cost: [[Float]], _ w: Int, _ h: Int) {
    let R = cost[0]
    let B = cost[1]
    let BR = cost[2]
    let BL = cost[3]
    for _ in 0..<2 {
      for y in 0..<h {
        for x in 0..<w {
          let i = y * w + x
          var v = Double(D[i])
          if v == 0 { continue }
          if x > 0 { v = min(v, Double(D[i - 1]) + Double(R[i - 1])) }
          if y > 0 {
            v = min(v, Double(D[i - w]) + Double(B[i - w]))
            if x > 0 { v = min(v, Double(D[i - w - 1]) + Double(BR[i - w - 1])) }
            if x < w - 1 { v = min(v, Double(D[i - w + 1]) + Double(BL[i - w + 1])) }
          }
          D[i] = Float(v)
        }
      }
      for y in stride(from: h - 1, through: 0, by: -1) {
        for x in stride(from: w - 1, through: 0, by: -1) {
          let i = y * w + x
          var v = Double(D[i])
          if v == 0 { continue }
          if x < w - 1 { v = min(v, Double(D[i + 1]) + Double(R[i])) }
          if y < h - 1 {
            v = min(v, Double(D[i + w]) + Double(B[i]))
            if x < w - 1 { v = min(v, Double(D[i + w + 1]) + Double(BR[i])) }
            if x > 0 { v = min(v, Double(D[i + w - 1]) + Double(BL[i])) }
          }
          D[i] = Float(v)
        }
      }
    }
  }

  /// Couleur moyenne de la pièce et du fond autour de chaque point (à diviser par near et 1 - near).
  private static func sideMeans(_ cut: [UInt8], _ rgb: [UInt8], _ w: Int, _ h: Int) -> Sides {
    let N = w * h
    var tmp = zeros(N)
    var near = cut.map { Float($0) }
    boxBlur(&near, w, h, 2, &tmp)
    var fg: [[Float]] = []
    var bg: [[Float]] = []
    for c in 0..<3 {
      var F = zeros(N)
      var B = zeros(N)
      for i in 0..<N {
        if cut[i] != 0 { F[i] = Float(rgb[i * 3 + c]) } else { B[i] = Float(rgb[i * 3 + c]) }
      }
      boxBlur(&F, w, h, 2, &tmp)
      boxBlur(&B, w, h, 2, &tmp)
      fg.append(F)
      bg.append(B)
    }
    return Sides(near: near, fg: fg, bg: bg)
  }

  // ---------------------------------------------------------------- mise en forme

  private static func finish(_ input: Input, _ best: Found) -> FoundPiece {
    let width = input.width
    let height = input.height
    let scene = best.scene
    let c = scene.f
    let w = c.w
    let h = c.h
    let confident = best.sure
    var mask = [UInt8](repeating: 0, count: width * height)
    var shape = best.cut
    if confident {
      let sharp = sharpen(input, best)
      let soft = softened(sharp.cut, sharp.f.w, sharp.f.h)
      refineEdge(&mask, soft, sharp.f, sideMeans(best.cut, scene.rgb, w, h), c, input.data, width)
    } else {
      let soft = softLoop(scene.inside, scene.inD, w, h, scene.radius)
      for i in 0..<shape.count { shape[i] = soft[i] > 0.5 ? 1 : 0 }
      for y in 0..<c.ch {
        let gy = (Double(y) + 0.5) / c.sy - 0.5
        for x in 0..<c.cw {
          let v = round(255 * sample(soft, w, h, (Double(x) + 0.5) / c.sx - 0.5, gy))
          mask[(c.cy0 + y) * width + c.cx0 + x] = UInt8(truncatingIfNeeded: whole(v))
        }
      }
    }

    let at = heart(shape, w, h, scene.radius * 0.45)
    let center = PiecePoint(
      x: (Double(c.cx0) + (at.x + 0.5) * c.sx) / Double(width),
      y: (Double(c.cy0) + (at.y + 0.5) * c.sy) / Double(height)
    )
    return FoundPiece(mask: mask, confident: confident, center: center)
  }

  /// Où poser la pastille : là où la forme est large (au plus `cap` pixels de bord), au plus près de son milieu.
  static func heart(_ shape: [UInt8], _ w: Int, _ h: Int, _ cap: Double) -> PiecePoint {
    var mx = 0.0
    var my = 0.0
    var mass = 0.0
    for y in 0..<h {
      for x in 0..<w where shape[y * w + x] != 0 {
        mx += Double(x)
        my += Double(y)
        mass += 1
      }
    }
    mx /= max(1, mass)
    my /= max(1, mass)
    let inner = distanceTo(shape, 0, w, h)
    var bestScore = -Double.infinity
    var best = PiecePoint(x: mx, y: my)
    for y in 0..<h {
      for x in 0..<w {
        let i = y * w + x
        if shape[i] == 0 { continue }
        let side = min(min(x + 1, y + 1), min(w - x, h - y))
        let room = min(min(Double(inner[i]), Double(side)), cap)
        let score = room - 0.35 * hypot(Double(x) - mx, Double(y) - my)
        if score > bestScore {
          bestScore = score
          best = PiecePoint(x: Double(x), y: Double(y))
        }
      }
    }
    return best
  }

  /// Lecture entre les pixels.
  @inline(__always)
  private static func sample(_ src: [Float], _ w: Int, _ h: Int, _ x: Double, _ y: Double) -> Double {
    let xa = clamp(x, 0, Double(w - 1))
    let ya = clamp(y, 0, Double(h - 1))
    let x0 = min(w - 2, whole(xa))
    let y0 = min(h - 2, whole(ya))
    let u = xa - Double(x0)
    let v = ya - Double(y0)
    let i = y0 * w + x0
    let above = Double(src[i]) * (1 - u) + Double(src[i + 1]) * u
    let under = Double(src[i + w]) * (1 - u) + Double(src[i + w + 1]) * u
    return above * (1 - v) + under * v
  }

  /// Règle de secours : le tracé, un peu resserré, arrondi, au bord doux.
  private static func softLoop(_ inside: [UInt8], _ inD: [Float], _ w: Int, _ h: Int, _ radius: Double) -> [Float] {
    var level = zeros(w * h)
    var tmp = zeros(w * h)
    for i in 0..<level.count { level[i] = inside[i] != 0 && Double(inD[i]) > radius * 0.05 ? 1 : 0 }
    let r = max(1, whole(round(radius * 0.09)))
    boxBlur(&level, w, h, r, &tmp)
    boxBlur(&level, w, h, r, &tmp)
    for i in 0..<level.count { level[i] = Float(smoothstep(0.1, 0.9, Double(level[i]))) }
    return level
  }

  /// Le masque à la taille reçue. Sur le bord, la couleur du pixel, comparée à la moyenne locale de
  /// la pièce et à celle du fond, dit de quel côté il est (et combien, sur un bord flou).
  private static func refineEdge(_ mask: inout [UInt8], _ soft: [Float], _ f: Frame, _ sides: Sides, _ c: Frame, _ data: [UInt8], _ width: Int) {
    let w = f.w
    let h = f.h
    for y in 0..<f.ch {
      let gy = (Double(y) + 0.5) / f.sy - 0.5
      let row = whole(clamp(round(gy), 0, Double(h - 1))) * w
      let small = min(c.h - 1, whole((Double(y) + 0.5) / c.sy)) * c.w
      for x in 0..<f.cw {
        let gx = (Double(x) + 0.5) / f.sx - 0.5
        let s = Double(soft[row + whole(clamp(round(gx), 0, Double(w - 1)))])
        if s <= 0.001 { continue }
        let o = (f.cy0 + y) * width + f.cx0 + x
        if s >= 0.999 {
          mask[o] = 255
          continue
        }
        var mix = sample(soft, w, h, gx, gy)
        let i = small + min(c.w - 1, whole((Double(x) + 0.5) / c.sx))
        let q = Double(sides.near[i])
        if q > 0.05 && q < 0.95 {
          var dot = 0.0
          var len = 0.0
          for k in 0..<3 {
            let F = Double(sides.fg[k][i]) / q
            let B = Double(sides.bg[k][i]) / (1 - q)
            dot += (Double(data[o * 4 + k]) - B) * (F - B)
            len += (F - B) * (F - B)
          }
          if len > 1 { mix += (len / (len + 2500)) * 0.5 * (clamp(dot / len, 0, 1) - mix) }
        }
        mask[o] = UInt8(truncatingIfNeeded: whole(round(255 * smoothstep(0.2, 0.8, mix))))
      }
    }
  }
}
