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
//   3. Un seul résultat est rendu par appel : la vignette de l'image reçue
//      (celle que l'app cherchera), « Trouver cette pièce avec <nom de
//      l'app> » et « <nom de l'app> cherchera exactement cette image ».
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

  /// Vignette de la capture, pour le résultat montré par iOS.
  static func thumbnail(_ id: String) -> Data? {
    guard let url = fileURL(id), let image = UIImage(contentsOfFile: url.path) else { return nil }
    let side: CGFloat = 320
    let ratio = min(1, side / max(image.size.width, image.size.height))
    let size = CGSize(width: image.size.width * ratio, height: image.size.height * ratio)
    return (image.preparingThumbnail(of: size) ?? image).jpegData(compressionQuality: 0.7)
  }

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
