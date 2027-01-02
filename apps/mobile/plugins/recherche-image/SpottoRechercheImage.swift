// Recherche d'image d'iOS (« Visual Intelligence », iOS 26 et suivants) —
// mission « liens vidéo », étape 7 ; build 9, lot 7a.
//
// Parcours : dans n'importe quelle app, la personne fait une capture d'écran,
// entoure la pièce du doigt, puis choisit l'app dans les résultats.
//   1. iOS appelle `values(for:)` ci-dessous avec l'image de la capture.
//   2. L'image est rangée, en JPEG de 1 600 px au plus (qualité 0,8), dans le
//      dossier du groupe d'apps, avec à côté un petit fichier `<id>.json` :
//      sa taille d'origine en pixels, le rang de cet appel d'iOS et le nombre
//      d'appels (pris dès l'arrivée de l'appel, sous verrou), le nombre
//      d'étiquettes reçues, au plus 5 de ces étiquettes (40 caractères
//      chacune, pour le diagnostic local de l'app : elles ne partent nulle
//      part) et l'heure — jamais l'image. AUCUN appel réseau ici : iOS attend
//      une réponse rapide.
//   3. Un seul résultat est rendu par appel : l'image reçue (celle que
//      l'app cherchera), dans un cadre aux couleurs de l'app, « Trouver cette
//      pièce avec <nom de l'app> » et « <nom de l'app> cherchera exactement
//      cette image ».
//   4. Quand la personne le touche, iOS lance `perform()` : la date de la
//      capture de CETTE ligne est remise à maintenant, son petit fichier note
//      le nombre d'appels d'iOS connus, l'app s'ouvre sur le lien
//      « <schéma>://recherche-image?fichier=<identifiant> », puis toutes les
//      autres captures sont effacées. L'app lit le fichier et son petit
//      fichier, lance sa recherche habituelle, puis les efface
//      (apps/mobile/src/lib/visual-search-intake.ts).
// iOS peut demander le résultat plusieurs fois (par exemple l'image entière,
// puis la zone entourée), avant que la personne choisisse l'app : la capture
// est donc écrite même si elle ne touche jamais « Trouver cette pièce ».
// Build 9 : chaque appel effaçait TOUT avant d'écrire, si bien que la vignette
// d'une ligne encore affichée (lue dans son fichier) et le fichier ouvert par
// le toucher pouvaient manquer. Revue de sécurité : chaque nouvel appel garde au
// plus les 3 captures les plus récentes de moins de 2 minutes (la nouvelle
// comprise) et efface toutes les autres ; le toucher efface toutes celles des
// autres lignes ; le dossier est exclu des sauvegardes iCloud et
// ordinateur, et l'app efface au lancement et à chaque retour au premier plan
// toute capture de plus de 10 minutes (sauf celle qu'elle ouvre). Rien n'est
// gardé ailleurs, rien n'est envoyé d'ici.
//
// Ce fichier est ajouté à la cible principale de l'app par le plugin
// apps/mobile/plugins/recherche-image.js (le dossier ios/ est généré à chaque
// compilation). Le groupe d'apps et le schéma des liens sont lus dans
// Info.plist (clés SpottoAppGroup et SpottoScheme, écrites par le plugin à
// partir du fichier unique de la marque) : rien n'est figé ici.
//
// Sans effet sur un iPhone d'avant iOS 26 (`@available`), ni si l'app est
// compilée avec un Xcode qui ne connaît pas VisualIntelligence (`canImport`).
// Les étiquettes (`labels`) fournies par iOS ne servent pas à la recherche :
// leur nombre et au plus 5 d'entre elles sont notés pour le diagnostic local
// (appui long sur « Votre pièce »), rien de plus.
//
// ⚠️ Écrit d'après la documentation d'Apple (« Integrating your app with
// visual intelligence », SemanticContentDescriptor, IntentValueQuery,
// OpenIntent, DisplayRepresentation, FileManager), sans avoir pu être compilé
// pour le build 9 : à compiler puis à essayer sur un iPhone compatible (voir
// docs/liens-video/tests-manuels.md).

import AppIntents
import CoreImage
import Foundation
import UIKit

#if canImport(VisualIntelligence)
import VisualIntelligence

/// Le petit fichier écrit à côté de chaque capture (`<id>.json`) : des nombres,
/// et au plus 5 étiquettes d'iOS coupées à 40 caractères (diagnostic local
/// seulement) ; jamais l'image. Lu par l'app
/// (apps/mobile/src/lib/visual-search-link.ts, parseVisualCaptureInfo).
struct SpottoCaptureInfo: Codable {
  /// Largeur de l'image reçue d'iOS, en pixels, AVANT la réduction à 1 600 px.
  let width: Int
  /// Hauteur de l'image reçue d'iOS, en pixels, AVANT la réduction à 1 600 px.
  let height: Int
  /// Rang de cet appel d'iOS parmi ceux des 2 dernières minutes (chacun à moins de 2 minutes du précédent ; 1 au
  /// premier), pris dès l'arrivée de l'appel.
  let call: Int
  /// Nombre d'appels d'iOS connus : le rang de cet appel quand il est écrit, puis, au toucher de la ligne, le rang du
  /// dernier appel.
  let calls: Int
  /// Nombre d'étiquettes reçues d'iOS.
  let labelsCount: Int
  /// Au plus 5 étiquettes d'iOS, coupées à 40 caractères (absent dans un petit fichier plus ancien).
  let labels: [String]?
  /// Heure de l'arrivée de l'appel d'iOS, en millisecondes depuis le 1er janvier 1970.
  let at: Int64
}

/// Rangement des captures reçues, dans le dossier du groupe d'apps.
@available(iOS 26.0, *)
enum SpottoCaptures {
  /// Dossier des captures, dans le conteneur du groupe d'apps.
  static let folder = "recherche-image"
  /// Lien d'ouverture en attente, relu par l'app si iOS ne l'a pas transmis.
  static let pendingFile = "recherche-image-en-attente.txt"
  /// Plus grand côté de l'image rangée, en pixels.
  static let maxSide: CGFloat = 1600
  /// Qualité du JPEG rangé.
  static let quality: CGFloat = 0.8
  /// Captures gardées au plus à chaque appel d'iOS, la nouvelle comprise.
  static let keptCaptures = 3
  /// Au-delà (en secondes), une capture est effacée au prochain appel d'iOS.
  static let keptSeconds: TimeInterval = 120
  /// Un appel d'iOS à la fois pour prendre son rang et son heure : deux appels presque simultanés ne notent jamais le
  /// même rang.
  static let callLock = NSLock()
  /// Le dernier appel d'iOS vu par ce processus (rang, heure), lu et écrit seulement sous `callLock`.
  nonisolated(unsafe) static var lastSeenCall: (call: Int, at: Date)? = nil
  /// Étiquettes d'iOS gardées au plus dans le petit fichier, et leur longueur maximale (diagnostic local).
  static let keptLabels = 5
  static let labelMaxLength = 40

  /// Les étiquettes gardées pour le diagnostic : les 5 premières, coupées à 40 caractères.
  static func diagnosticLabels(_ labels: [String]) -> [String] {
    labels.prefix(keptLabels).map { String($0.prefix(labelMaxLength)) }
  }

  static var appGroup: String? { Bundle.main.object(forInfoDictionaryKey: "SpottoAppGroup") as? String }
  static var scheme: String? { Bundle.main.object(forInfoDictionaryKey: "SpottoScheme") as? String }
  static var appName: String {
    (Bundle.main.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String)
      ?? (Bundle.main.object(forInfoDictionaryKey: "CFBundleName") as? String)
      ?? ""
  }
  static var french: Bool { (Locale.preferredLanguages.first ?? "").hasPrefix("fr") }

  /// Titre du résultat montré par iOS.
  static var title: LocalizedStringResource {
    let text = french ? "Trouver cette pièce avec \(appName)" : "Find this piece with \(appName)"
    return LocalizedStringResource(String.LocalizationValue(text))
  }

  /// Sous-titre du résultat montré par iOS : la vignette est exactement l'image que l'app cherchera.
  static var subtitle: LocalizedStringResource {
    let text = french ? "\(appName) cherchera exactement cette image" : "\(appName) will search exactly this image"
    return LocalizedStringResource(String.LocalizationValue(text))
  }

  static var container: URL? {
    guard let appGroup else { return nil }
    return FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup)
  }

  static var directory: URL? {
    guard let container else { return nil }
    var url = container.appendingPathComponent(folder, isDirectory: true)
    try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
    // Jamais dans les sauvegardes iCloud ou ordinateur (le conteneur du groupe
    // d'apps, lui, y entre par défaut).
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    try? url.setResourceValues(values)
    return url
  }

  /// Fichier d'une capture ; l'identifiant est toujours un UUID (jamais un chemin).
  static func fileURL(_ id: String) -> URL? {
    guard UUID(uuidString: id) != nil, let directory else { return nil }
    return directory.appendingPathComponent("\(id.lowercased()).jpg")
  }

  /// Petit fichier d'une capture (taille d'origine, appels, nombre d'étiquettes et au plus 5 d'entre elles, heure).
  static func infoURL(_ id: String) -> URL? {
    guard UUID(uuidString: id) != nil, let directory else { return nil }
    return directory.appendingPathComponent("\(id.lowercased()).json")
  }

  static func exists(_ id: String) -> Bool {
    guard let url = fileURL(id) else { return false }
    return FileManager.default.fileExists(atPath: url.path)
  }

  /// Captures rangées, de la plus récente à la plus ancienne : leur identifiant
  /// (un UUID en minuscules) et la date de leur fichier le plus récent. Tout
  /// autre nom est laissé ici (l'app l'efface au bout de 10 minutes).
  static func storedCaptures() -> [(id: String, date: Date)] {
    guard let directory,
          let files = try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: [.contentModificationDateKey])
    else { return [] }
    var dates: [String: Date] = [:]
    for file in files where file.pathExtension == "jpg" || file.pathExtension == "json" {
      let id = file.deletingPathExtension().lastPathComponent
      guard UUID(uuidString: id) != nil, id == id.lowercased() else { continue }
      let date = (try? file.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate ?? Date.distantPast
      dates[id] = max(dates[id] ?? Date.distantPast, date)
    }
    return dates.map { (id: $0.key, date: $0.value) }.sorted { $0.date > $1.date }
  }

  /// Moins de 2 minutes d'écart avec maintenant (dans un sens ou dans l'autre :
  /// une horloge déplacée ne garde rien plus longtemps).
  static func isRecent(_ date: Date, now: Date) -> Bool {
    abs(now.timeIntervalSince(date)) < keptSeconds
  }

  /// Efface une capture : son image et son petit fichier.
  static func remove(_ id: String) {
    for url in [fileURL(id), infoURL(id)].compactMap({ $0 }) {
      try? FileManager.default.removeItem(at: url)
    }
  }

  /// Après l'écriture de `newest` : garde les captures précédentes les plus
  /// récentes de moins de 2 minutes (3 captures au plus, la nouvelle comprise)
  /// et efface toutes les autres.
  static func keepRecent(after newest: String) {
    let now = Date()
    var kept = 1
    for capture in storedCaptures() where capture.id != newest {
      if kept < keptCaptures, isRecent(capture.date, now: now) {
        kept += 1
      } else {
        remove(capture.id)
      }
    }
  }

  /// Le petit fichier d'une capture, s'il existe et se lit.
  static func readInfo(_ id: String) -> SpottoCaptureInfo? {
    guard let url = infoURL(id), let data = try? Data(contentsOf: url) else { return nil }
    return try? JSONDecoder().decode(SpottoCaptureInfo.self, from: data)
  }

  /// Rang du dernier appel d'iOS : celui noté par la capture la plus récente,
  /// si elle a moins de 2 minutes ; sinon 0 (un nouveau parcours commence).
  static func lastCall(now: Date) -> Int {
    guard let latest = storedCaptures().first, isRecent(latest.date, now: now),
          let previous = readInfo(latest.id)
    else { return 0 }
    return max(0, min(previous.call, 999))
  }

  /// Rang et heure d'un nouvel appel d'iOS, pris dès son arrivée (avant
  /// l'encodage de l'image), sous verrou : le rang suit le dernier appel de
  /// moins de 2 minutes (vu par ce processus, ou noté dans le dossier).
  static func beginCall() -> (call: Int, at: Date) {
    callLock.lock()
    defer { callLock.unlock() }
    let now = Date()
    var previous = lastCall(now: now)
    if let seen = lastSeenCall, isRecent(seen.at, now: now) {
      previous = max(previous, seen.call)
    }
    let call = min(previous, 999) + 1
    lastSeenCall = (call: call, at: now)
    return (call: call, at: now)
  }

  /// Range l'image de la capture (JPEG, 1 600 px au plus) et son petit
  /// fichier ; rend son identifiant. `labelsCount` : le nombre d'étiquettes
  /// reçues d'iOS ; `labels` : celles gardées pour le diagnostic local
  /// (diagnosticLabels) ; `call` et `at` : le rang et l'heure de l'appel, pris
  /// à son arrivée (beginCall).
  static func save(_ pixelBuffer: CVReadOnlyPixelBuffer, labelsCount: Int, labels: [String], call: Int, at: Date) -> String? {
    // CVReadOnlyPixelBuffer (iOS 26) ne prête son contenu qu'à l'intérieur de
    // withUnsafeBuffer : l'image est donc lue ET encodée en JPEG dans ce bloc,
    // et rien qui pointe vers le tampon n'en sort (seulement les octets du JPEG
    // et deux nombres : la taille d'origine).
    // Vérifié par la compilation pour iPhone du 13 novembre 2026 : passer
    // directement CVReadOnlyPixelBuffer à CIImage(cvPixelBuffer:) ne compile pas.
    let encoded: (data: Data, width: Int, height: Int)? = pixelBuffer.withUnsafeBuffer { buffer -> (data: Data, width: Int, height: Int)? in
      let image = CIImage(cvPixelBuffer: buffer)
      let extent = image.extent
      guard extent.width.isFinite, extent.height.isFinite, extent.width > 0, extent.height > 0 else { return nil }
      let scale = min(1, maxSide / max(extent.width, extent.height))
      let scaled = scale < 1 ? image.transformed(by: CGAffineTransform(scaleX: scale, y: scale)) : image
      let options = [CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String): quality]
      guard let colorSpace = CGColorSpace(name: CGColorSpace.sRGB),
            let data = CIContext().jpegRepresentation(of: scaled, colorSpace: colorSpace, options: options)
      else { return nil }
      return (data: data, width: Int(extent.width.rounded()), height: Int(extent.height.rounded()))
    }
    guard let encoded else { return nil }
    let id = UUID().uuidString.lowercased()
    guard let url = fileURL(id) else { return nil }
    do {
      try encoded.data.write(to: url, options: .atomic)
    } catch {
      return nil
    }
    // Le petit fichier ne sert qu'au diagnostic : s'il ne s'écrit pas, la capture reste utilisable.
    let info = SpottoCaptureInfo(
      width: encoded.width,
      height: encoded.height,
      call: call,
      calls: call,
      labelsCount: max(0, labelsCount),
      labels: diagnosticLabels(labels),
      at: Int64((at.timeIntervalSince1970 * 1000).rounded())
    )
    if let infoFile = infoURL(id), let infoData = try? JSONEncoder().encode(info) {
      try? infoData.write(to: infoFile, options: .atomic)
    }
    keepRecent(after: id)
    return id
  }

  /// La personne a touché la ligne de cette capture : son petit fichier note
  /// le nombre d'appels d'iOS connus (le rang du dernier), et la date de ses
  /// fichiers est remise à maintenant (le ménage de 10 minutes de l'app ne
  /// l'efface pas avant qu'elle la lise).
  static func prepareOpening(_ id: String) {
    var known = storedCaptures().compactMap { readInfo($0.id)?.call }
    if let seen = lastSeenRecentCall() {
      known.append(seen)
    }
    let total = known.max()
    if let file = infoURL(id), let current = readInfo(id), let total, total > current.calls {
      let updated = SpottoCaptureInfo(
        width: current.width,
        height: current.height,
        call: current.call,
        calls: total,
        labelsCount: current.labelsCount,
        labels: current.labels,
        at: current.at
      )
      if let data = try? JSONEncoder().encode(updated) {
        try? data.write(to: file, options: .atomic)
      }
    }
    let now = Date()
    for url in [fileURL(id), infoURL(id)].compactMap({ $0 }) where FileManager.default.fileExists(atPath: url.path) {
      try? FileManager.default.setAttributes([.modificationDate: now], ofItemAtPath: url.path)
    }
  }

  /// Rang du dernier appel d'iOS vu par ce processus, s'il a moins de 2 minutes.
  static func lastSeenRecentCall() -> Int? {
    callLock.lock()
    defer { callLock.unlock() }
    guard let seen = lastSeenCall, isRecent(seen.at, now: Date()) else { return nil }
    return seen.call
  }

  /// Efface toutes les captures, sauf celle de la ligne touchée (que l'app va lire puis effacer).
  static func removeOthers(keeping id: String) {
    let kept = id.lowercased()
    for capture in storedCaptures() where capture.id != kept {
      remove(capture.id)
    }
  }

  /// Ce que iOS montre sous le nom de l'app : la capture rangée, dans un cadre aux couleurs de l'app (croquis « B »
  /// choisi par le fondateur le 1er janvier 2027) ; à défaut, la capture telle quelle.
  /// Retour du même jour (« l'image n'est pas nette ») : la vignette de 320 px d'avant, agrandie par iOS sur toute la
  /// largeur de sa feuille, était floue. iOS garde la main sur la mise en page : seule l'image est à nous.
  static func thumbnail(_ id: String) -> Data? {
    guard let url = fileURL(id) else { return nil }
    return framed(url) ?? (try? Data(contentsOf: url))
  }

  /// La capture encadrée : fond noir, plis de soie à droite, la capture entière (jamais rognée, agrandie trois fois au
  /// plus) et la lettre du logo. Les mesures sont celles du croquis (363 × 399 points), à l'échelle de la feuille d'iOS.
  /// Dessinée sur place, sans aucun appel réseau, et jamais écrite sur le disque.
  static func framed(_ url: URL) -> Data? {
    guard let piece = UIImage(contentsOfFile: url.path), piece.size.width > 0, piece.size.height > 0 else { return nil }
    let unit: CGFloat = 1164 / 363
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = true
    format.preferredRange = .standard
    let renderer = UIGraphicsImageRenderer(size: CGSize(width: 1164, height: 1280), format: format)
    return renderer.jpegData(withCompressionQuality: 0.9) { context in
      let canvas = context.cgContext
      canvas.interpolationQuality = .high
      let night = UIColor(red: 15 / 255, green: 15 / 255, blue: 14 / 255, alpha: 1)
      let glow = UIColor(red: 31 / 255, green: 29 / 255, blue: 25 / 255, alpha: 1)
      let ivory = UIColor(red: 239 / 255, green: 226 / 255, blue: 198 / 255, alpha: 1)
      night.setFill()
      canvas.fill(CGRect(x: 0, y: 0, width: 1164, height: 1280))
      if let gradient = CGGradient(
        colorsSpace: CGColorSpaceCreateDeviceRGB(),
        colors: [glow.cgColor, night.cgColor] as CFArray,
        locations: [0, 1]
      ) {
        let center = CGPoint(x: 181.5 * unit, y: 160 * unit)
        canvas.drawRadialGradient(gradient, startCenter: center, startRadius: 0, endCenter: center, endRadius: 240 * unit, options: [])
      }
      if let data = Data(base64Encoded: SpottoCaptures.silk), let folds = UIImage(data: data) {
        let band = CGRect(x: 229 * unit, y: -14 * unit, width: 150 * unit, height: 430 * unit)
        folds.draw(in: band, blendMode: .screen, alpha: 0.9)
      }
      // La capture garde ses proportions dans une place de 239 × 263 points.
      let fit = min(239 * unit / piece.size.width, 263 * unit / piece.size.height, 3)
      let size = CGSize(width: piece.size.width * fit, height: piece.size.height * fit)
      let place = CGRect(
        x: 181.5 * unit - size.width / 2,
        y: 163.5 * unit - size.height / 2,
        width: size.width,
        height: size.height
      )
      let corner = min(26 * unit, size.width / 2, size.height / 2)
      let frame = UIBezierPath(roundedRect: place, cornerRadius: corner)
      canvas.saveGState()
      canvas.setShadow(offset: CGSize(width: 0, height: 22 * unit), blur: 44 * unit, color: UIColor.black.cgColor)
      night.setFill()
      frame.fill()
      canvas.restoreGState()
      canvas.saveGState()
      frame.addClip()
      piece.draw(in: place)
      canvas.restoreGState()
      ivory.withAlphaComponent(0.35).setStroke()
      frame.lineWidth = 1.5 * unit
      frame.stroke()
      // La lettre du logo, haute de 42 points, centrée sous la capture.
      let ratio = 42 * unit / 1549
      let origin = CGPoint(x: 181.5 * unit - 986 * ratio / 2, y: 327 * unit)
      let mark = UIBezierPath()
      for (index, step) in SpottoCaptures.letter.enumerated() {
        let end = CGPoint(x: origin.x + step[step.count - 2] * ratio, y: origin.y + step[step.count - 1] * ratio)
        if index == 0 {
          mark.move(to: end)
        } else if step.count == 2 {
          mark.addLine(to: end)
        } else {
          mark.addQuadCurve(to: end, controlPoint: CGPoint(x: origin.x + step[0] * ratio, y: origin.y + step[1] * ratio))
        }
      }
      mark.close()
      ivory.setFill()
      mark.fill()
    }
  }

  /// La lettre du logo (repère 986 × 1549) : le premier point, puis des droites (2 nombres) et des courbes (4 nombres :
  /// le point de contrôle, puis l'arrivée).
  static let letter: [[CGFloat]] = [
    [516, 1549], [392, 1549, 301, 1510.5], [210, 1472, 147, 1404], [35, 1540], [0, 1540], [0, 1112], [40, 1112],
    [59, 1194, 95.5, 1266], [132, 1338, 188.5, 1392], [245, 1446, 321.5, 1477], [398, 1508, 499, 1508],
    [602, 1508, 677, 1472.5], [752, 1437, 793, 1370.5], [834, 1304, 834, 1210], [834, 1124, 791, 1065],
    [748, 1006, 676, 963], [604, 920, 519, 883], [434, 846, 349, 805], [264, 764, 192, 708.5], [120, 653, 77, 573],
    [34, 493, 34, 378], [34, 263, 91.5, 178.5], [149, 94, 245.5, 47], [342, 0, 457, 0], [554, 0, 635, 30.5],
    [716, 61, 777, 123], [888, 0], [921, 0], [921, 422], [883, 422], [857, 297, 800.5, 212.5], [744, 128, 661, 86],
    [578, 44, 475, 44], [339, 44, 268, 109], [197, 174, 197, 282], [197, 359, 240, 412.5], [283, 466, 353, 507],
    [423, 548, 507.5, 585], [592, 622, 676, 664.5], [760, 707, 830.5, 766], [901, 825, 943.5, 908.5],
    [986, 992, 986, 1112], [986, 1244, 927.5, 1342.5], [869, 1441, 763, 1495], [657, 1549, 516, 1549],
  ]

  /// Les plis de soie (image JPEG de 150 × 215 px, sur fond noir), les mêmes que ceux des boutons de l'app.
  static let silk = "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"

  /// Lien qui ouvre l'app sur cette capture.
  static func openURL(_ id: String) -> URL? {
    guard let scheme, UUID(uuidString: id) != nil else { return nil }
    return URL(string: "\(scheme)://recherche-image?fichier=\(id.lowercased())")
  }

  /// Note le lien d'ouverture : l'app le relit à son réveil si iOS ne le lui a pas transmis.
  static func notePending(_ url: URL) {
    guard let container else { return }
    try? url.absoluteString.write(to: container.appendingPathComponent(pendingFile), atomically: true, encoding: .utf8)
  }
}

/// Le résultat montré par iOS : la capture, à chercher dans l'app.
@available(iOS 26.0, *)
struct SpottoCaptureEntity: AppEntity {
  // Lu par l'outil d'Apple qui extrait les App Intents à la compilation : il
  // exige un appel direct à l'initialiseur avec un texte fixe (refus constaté
  // le 13 novembre 2026, Xcode 26.5 : « must be initialized with a call to its
  // initializer »). Le texte montré à la personne est le titre de
  // displayRepresentation, plus bas, en français ou en anglais.
  static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Piece")

  static let defaultQuery = SpottoCaptureEntityQuery()

  /// Identifiant du fichier de la capture (un UUID).
  var id: String

  /// La vignette de l'image reçue (celle que l'app cherchera, lue dans le fichier de CETTE capture, gardé tant que la
  /// ligne peut être touchée), le titre et le sous-titre.
  var displayRepresentation: DisplayRepresentation {
    let image = SpottoCaptures.thumbnail(id).map { DisplayRepresentation.Image(data: $0) }
    return DisplayRepresentation(title: SpottoCaptures.title, subtitle: SpottoCaptures.subtitle, image: image)
  }
}

/// Retrouve une capture par son identifiant (demandé par iOS au moment d'ouvrir).
@available(iOS 26.0, *)
struct SpottoCaptureEntityQuery: EntityQuery {
  func entities(for identifiers: [String]) async throws -> [SpottoCaptureEntity] {
    identifiers.filter { SpottoCaptures.exists($0) }.map { SpottoCaptureEntity(id: $0) }
  }

  func suggestedEntities() async throws -> [SpottoCaptureEntity] {
    []
  }
}

/// Appelée par iOS avec l'image de la capture : un seul résultat, sans aucun appel réseau.
@available(iOS 26.0, *)
struct SpottoVisualSearchQuery: IntentValueQuery {
  func values(for input: SemanticContentDescriptor) async throws -> [SpottoCaptureEntity] {
    // Rang et heure pris dès l'arrivée de l'appel, avant l'encodage de l'image (sous verrou).
    let started = SpottoCaptures.beginCall()
    // Des étiquettes d'iOS, leur nombre et au plus 5 d'entre elles (coupées à 40 caractères) sont notés pour le
    // diagnostic local de l'app ; elles ne partent nulle part.
    guard let pixelBuffer = input.pixelBuffer,
          let id = SpottoCaptures.save(
            pixelBuffer,
            labelsCount: input.labels.count,
            labels: input.labels,
            call: started.call,
            at: started.at
          )
    else {
      return []
    }
    return [SpottoCaptureEntity(id: id)]
  }
}

/// Ouvre l'app sur la capture choisie : elle lance sa recherche habituelle.
@available(iOS 26.0, *)
struct OpenSpottoCaptureIntent: OpenIntent {
  static let title: LocalizedStringResource = "Find this piece"

  @Parameter(title: "Image")
  var target: SpottoCaptureEntity

  @MainActor
  func perform() async throws -> some IntentResult {
    // Build 9 : l'app s'ouvre sur EXACTEMENT la capture de la ligne touchée
    // (protégée d'abord : date remise à maintenant, nombre d'appels noté),
    // puis les captures des autres lignes sont effacées.
    let id = target.id
    SpottoCaptures.prepareOpening(id)
    if let url = SpottoCaptures.openURL(id) {
      SpottoCaptures.notePending(url)
      _ = await UIApplication.shared.open(url)
    }
    SpottoCaptures.removeOthers(keeping: id)
    return .result()
  }
}
#endif
