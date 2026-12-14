// Module local (mission « liens vidéo ») : l'image du lecteur officiel TikTok
// ou Instagram, prise sur le téléphone, sans rien télécharger (règle Apple
// 5.2.3). DEUX fonctions :
//
// `snapshot(viewTag)` (inchangée depuis le build 1, repli du build 6) :
//   1. met en pause les médias de la vue web du lecteur
//      (WKWebView.pauseAllMediaPlayback, iOS 15+) ;
//   2. prend l'instantané de ce que la vue montre
//      (WKWebView.takeSnapshot(with:completionHandler:)) ;
//   3. l'écrit en JPEG (1 600 px au plus, qualité 0,8) dans le sous-dossier
//      « lecteur-instantane/ » du cache de l'app, et rend l'adresse du
//      fichier. Le JS l'efface dès que la recherche est partie ou que le
//      parcours est abandonné (src/lib/video-context.ts), et vide ce dossier
//      à chaque lancement de l'app (src/lib/player-snapshot-files.ts) : un
//      instantané laissé par une app fermée en plein parcours ne reste pas.
//
// `capture(viewTag, rect, method, replaces)` (build 9, lot 2, « l'image
// cherchée ») : la même chose, sur une zone de la vue (`rect`, en points ;
// largeur ou hauteur nulle = toute la vue), par l'une de deux méthodes :
//   - "redraw" : la vue web redessine elle-même la zone
//     (WKWebView.createPDF(configuration:completionHandler:), iOS 14+) ;
//     WebKit y repeint la vidéo avec l'image qu'elle affiche déjà. La page
//     du PDF est rendue en image à l'échelle de l'écran (PDFKit), 1 600 px au
//     plus ;
//   - "snapshot" : l'instantané de la zone (takeSnapshot, comme `snapshot`) ;
//     il sert aux photos, de témoin, et au « canevas » du JS (un script de
//     l'app pose l'image arrêtée sur la vidéo le temps de l'instantané :
//     src/lib/player-canvas.ts ; rien de ce script n'est ici).
// Build 10 (décision du fondateur du 10 décembre 2026 : à la pause d'une vidéo
// TikTok, l'image du moment est posée par-dessus le lecteur, « mieux encore
// que ça ne se voit pas du tout ») : les deux mêmes méthodes existent SANS
// mise en pause préalable, "redraw-live" et "snapshot-live". La vidéo joue
// encore quand l'image est prise ; c'est le JS qui envoie ensuite « pause »
// au lecteur. Raison : TikTok dessine ses vidéos suggérées dès que sa vidéo
// est à l'arrêt, donc une image prise APRÈS la pause contient cet écran.
// Mêmes API d'Apple, même zone, même fichier : seul l'ordre change.
// CONSTAT DU 11 DÉCEMBRE 2026 (captures d'écran du fondateur) : prises pendant la
// lecture, ces deux images ne contiennent PAS la vidéo, seulement le fond flou
// que TikTok dessine derrière elle. L'iPhone ne peint l'image d'une vidéo qu'à
// l'arrêt. D'où "redraw-now" et "snapshot-now" : la mise en pause est demandée
// et l'image prise aussitôt, SANS attendre la fin de la mise en pause (la vidéo
// est arrêtée quand WebKit peint, et TikTok n'a pas encore dessiné ses vidéos
// suggérées). Un nombre après "now" retarde la prise d'autant de millisecondes
// (réglage d'essai) ; "full" garde tous les pixels de l'écran (image posée sur
// le lecteur : 4 096 px au plus, qualité 0,95) au lieu de 1 600 px.
//
// `freeze(viewTag, rect, full, replaces)` (build 10) : LA PAUSE d'une vidéo
// TikTok, d'un seul geste. Mesures du 12 décembre 2026 sur iPhone : TikTok
// dessine ses vidéos suggérées moins de 4 ms après l'arrêt ; seule une image
// demandée au même instant que l'arrêt en est exempte. Dans l'ordre, sans rien
// attendre : la mise en pause est demandée, le redessin est demandé, puis la
// vue figée est posée (voir `hold`). Rend l'adresse de l'image et si la vue
// figée a pu être posée.
//
// `hold(viewTag)` et `release(viewTag, fadeMs)` (build 10) : « la vue figée ».
// Une copie de ce que la vue web MONTRE à cet instant (UIView.snapshotView :
// une vue d'iOS, aucun pixel lu, aucun fichier, rien ne sort de l'écran) est
// posée par-dessus la vue web le temps de la pause, puis retirée. Elle cache
// les vidéos suggérées de TikTok sans toucher à sa page.
// Une seule image posée à la fois : `replaces` (adresse de l'image posée
// précédente, rendue par cette fonction) est effacée dès que la nouvelle est
// écrite, et seulement si c'est bien une image de ce module dans
// « lecteur-instantane/ ». Aucune prise si l'app n'est pas au premier plan
// (UIApplication.State.active), ni si le lecteur n'est pas à l'écran.
// Les contrôles « image noire » et « fond flou » sont faits en JS, sur une
// copie de 96 px de l'image écrite (src/lib/player-snapshot.ts) : aucune
// lecture de pixels ici.
//
// Rien d'autre : pas d'enregistrement de l'écran (ReplayKit), aucun script
// lancé dans la page, aucun appel réseau, aucun fichier de la plateforme lu
// ou téléchargé.
//
// DÉCISION DU FONDATEUR DU 8 DÉCEMBRE 2026 : « REDESSIN PUIS SCRIPT ». L'image
// cherchée vient d'abord du redessin de la vue web par l'iPhone ; à défaut,
// du script de l'app qui copie l'image de la vidéo dans un canevas (puis
// l'instantané) ; en dernier, de la capture d'écran faite par la personne
// (écran « Spottez cette vidéo »). Aucune autre méthode de capture ne peut
// être ajoutée sans une nouvelle décision du fondateur.
//
// Relié à l'app seulement si au moins un lecteur est dans le build
// (plugins/lecteur-integre.js). Le chemin du redessin reprend celui du module
// retiré au commit 93ba4d1 (captureAsPDF). NON COMPILÉ ICI (pas de Swift dans
// le bac à sable) : à compiler sur le Mac ou sur EAS. API Apple utilisées :
// voir le rapport du lot 2 (liens vers developer.apple.com).

import ExpoModulesCore
import PDFKit
import UIKit
import WebKit

public final class SpottoPlayerSnapshotModule: Module {
  /// Plus grand côté de l'image écrite, en pixels.
  static let maxSide: CGFloat = 1600
  /// Qualité du JPEG écrit.
  static let quality: CGFloat = 0.8
  /// Image posée sur le lecteur ("full") : tous les pixels de l'écran, à peine compressés.
  static let fullSide: CGFloat = 4096
  static let fullQuality: CGFloat = 0.95
  /// Marque de la vue figée posée par `hold` (pour la retrouver et la retirer).
  static let holdTag = 0x5350_4F54
  /// Sous-dossier du cache, vidé par l'app à chaque lancement (même nom que
  /// PLAYER_SNAPSHOT_FOLDER, src/lib/player-snapshot-files.ts).
  static let folder = "lecteur-instantane"
  /// Début du nom de chaque image écrite : le seul qu'`replaces` peut effacer.
  static let filePrefix = "lecteur-instantane-"

  public func definition() -> ModuleDefinition {
    Name("SpottoPlayerSnapshot")

    // viewTag : numéro du conteneur natif (View collapsable={false}) qui entoure la vue web.
    AsyncFunction("snapshot") { (viewTag: Int, promise: Promise) in
      MainActor.assumeIsolated {
        guard let webView = self.findWebView(viewTag: viewTag) else {
          promise.reject(WebViewNotFoundException())
          return
        }
        guard let cache = self.appContext?.config.cacheDirectory else {
          promise.reject(Exceptions.AppContextLost())
          return
        }
        let directory = cache.appendingPathComponent(Self.folder, isDirectory: true)
        let area = webView.bounds
        guard area.width >= 1, area.height >= 1 else {
          promise.reject(EmptyAreaException())
          return
        }
        webView.pauseAllMediaPlayback {
          let configuration = WKSnapshotConfiguration()
          configuration.rect = area
          configuration.afterScreenUpdates = true
          // Largeur en points ; l'image est rendue à l'échelle de l'écran, puis ramenée à 1 600 px au plus.
          configuration.snapshotWidth = NSNumber(value: Double(area.width))
          webView.takeSnapshot(with: configuration) { image, error in
            guard let image else {
              promise.reject(SnapshotFailedException(error?.localizedDescription ?? "no image"))
              return
            }
            writeJPEG(image, maxSide: Self.maxSide, quality: Self.quality, into: directory, replacing: nil, promise: promise)
          }
        }
      }
    }
    .runOnQueue(.main)

    // Build 9, lot 2. rect : zone de la vue web, en points (largeur ou hauteur nulle : toute la vue) ;
    // method : "redraw" ou "snapshot" (vidéo mise en pause avant), "redraw-live" ou "snapshot-live" (sans pause
    // avant, build 10) ; replaces : adresse de l'image posée précédente (ou null).
    AsyncFunction("capture") { (viewTag: Int, rect: CaptureRect, method: String, replaces: String?, promise: Promise) in
      MainActor.assumeIsolated {
        guard UIApplication.shared.applicationState == .active else {
          promise.reject(AppNotActiveException())
          return
        }
        guard let webView = self.findWebView(viewTag: viewTag) else {
          promise.reject(WebViewNotFoundException())
          return
        }
        guard webView.window != nil else {
          promise.reject(PlayerNotVisibleException())
          return
        }
        guard let cache = self.appContext?.config.cacheDirectory else {
          promise.reject(Exceptions.AppContextLost())
          return
        }
        let directory = cache.appendingPathComponent(Self.folder, isDirectory: true)
        let area = captureArea(rect, in: webView.bounds)
        guard area.width >= 1, area.height >= 1 else {
          promise.reject(EmptyAreaException())
          return
        }
        let previous = ownedImage(replaces, in: directory)
        let scale = max(webView.traitCollection.displayScale, 1)
        // "redraw" ou "snapshot", puis au plus : "live" (aucune pause), "now" (pause demandée, image prise aussitôt),
        // un nombre de millisecondes après "now", "full" (tous les pixels de l'écran).
        let words = method.split(separator: "-").map(String.init)
        let base = words.first ?? ""
        var live = false
        var now = false
        var full = false
        var delay = 0
        var known = base == "redraw" || base == "snapshot"
        for word in words.dropFirst() {
          if word == "live" {
            live = true
          } else if word == "now" {
            now = true
          } else if word == "full" {
            full = true
          } else if now, let value = Int(word), value >= 0, value <= 500 {
            delay = value
          } else {
            known = false
          }
        }
        guard known, !(live && now) else {
          promise.reject(UnknownMethodException(method))
          return
        }
        let maxSide = full ? Self.fullSide : Self.maxSide
        let quality = full ? Self.fullQuality : Self.quality
        if live {
          // Build 10, 10 décembre : sans arrêter la vidéo (ne contient pas la vidéo : voir l'en-tête).
          takeImage(base, webView, area: area, scale: scale, maxSide: maxSide, quality: quality, into: directory, replacing: previous, promise: promise)
        } else if now {
          // Build 10, 11 décembre : la pause est demandée, l'image prise sans en attendre la fin.
          webView.pauseAllMediaPlayback(completionHandler: nil)
          if delay > 0 {
            DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(delay)) {
              MainActor.assumeIsolated {
                takeImage(base, webView, area: area, scale: scale, maxSide: maxSide, quality: quality, into: directory, replacing: previous, promise: promise)
              }
            }
          } else {
            takeImage(base, webView, area: area, scale: scale, maxSide: maxSide, quality: quality, into: directory, replacing: previous, promise: promise)
          }
        } else {
          webView.pauseAllMediaPlayback {
            takeImage(base, webView, area: area, scale: scale, maxSide: maxSide, quality: quality, into: directory, replacing: previous, promise: promise)
          }
        }
      }
    }
    .runOnQueue(.main)

    // Build 10 : LA PAUSE d'une vidéo TikTok, d'un seul geste, dans cet ordre et sans rien attendre :
    //   1. la mise en pause des médias est demandée ;
    //   2. le redessin de la zone est demandé (il arrive juste derrière la pause : la vidéo est arrêtée quand WebKit
    //      la peint, et TikTok n'a encore rien dessiné) ;
    //   3. la vue figée est posée : elle cache les vidéos suggérées que TikTok dessine ensuite.
    // `full` : image de tous les pixels de l'écran (posée sur le lecteur) au lieu de 1 600 px.
    // Rend { uri, held } : l'adresse de l'image, et si la vue figée a pu être posée.
    AsyncFunction("freeze") { (viewTag: Int, rect: CaptureRect, full: Bool, replaces: String?, promise: Promise) in
      MainActor.assumeIsolated {
        guard UIApplication.shared.applicationState == .active else {
          promise.reject(AppNotActiveException())
          return
        }
        guard let webView = self.findWebView(viewTag: viewTag) else {
          promise.reject(WebViewNotFoundException())
          return
        }
        guard webView.window != nil else {
          promise.reject(PlayerNotVisibleException())
          return
        }
        guard let cache = self.appContext?.config.cacheDirectory else {
          promise.reject(Exceptions.AppContextLost())
          return
        }
        let directory = cache.appendingPathComponent(Self.folder, isDirectory: true)
        let area = captureArea(rect, in: webView.bounds)
        guard area.width >= 1, area.height >= 1 else {
          promise.reject(EmptyAreaException())
          return
        }
        let previous = ownedImage(replaces, in: directory)
        let scale = max(webView.traitCollection.displayScale, 1)
        let maxSide = full ? Self.fullSide : Self.maxSide
        let quality = full ? Self.fullQuality : Self.quality
        webView.pauseAllMediaPlayback(completionHandler: nil)
        // Le redessin est demandé AVANT de poser la vue figée (qui prend quelques millisecondes) : passé 4 ms,
        // l'image contiendrait les vidéos suggérées. `held` est connu quand l'image revient.
        let outcome = HoldOutcome()
        redraw(webView, area: area, scale: scale, maxSide: maxSide, quality: quality, into: directory, replacing: previous, promise: promise, outcome: outcome)
        outcome.held = placeHold(over: webView)
      }
    }
    .runOnQueue(.main)

    // Build 10, DÉCISION DU FONDATEUR DU 13 DÉCEMBRE 2026 (« on peut faire le A […] mais je veux que ça respecte les
    // conditions d'Apple ») : LA PAUSE avec l'IMAGE DE L'ÉCRAN. Le redessin de la page (`freeze`) rend la page de
    // TikTok EN PAUSE : dès que la vidéo a joué quelques secondes, ses vidéos suggérées y sont déjà. Ici l'image est
    // celle que le lecteur MONTRE au moment de la pause, prise avant l'arrêt par la fonction publique d'UIKit
    // UIView.drawHierarchy(in:afterScreenUpdates:) : la même image que la vue figée, sans rien de la page en pause.
    // Tout reste sur le téléphone ; aucun fichier de la plateforme n'est demandé. Dans l'ordre, d'un seul geste :
    //   1. l'image de l'écran (en mémoire) ; 2. l'arrêt ; 3. le redessin, gardé en SECOURS (si l'écran ne donne pas
    //   l'image de la vidéo, le JS le voit et prend le redessin, comme avant) ; 4. la vue figée ; 5. l'image de
    //   l'écran est écrite. Rend { uri (le redessin), held, screen (l'image de l'écran, si elle a pu être prise) }.
    AsyncFunction("freezeScreen") { (viewTag: Int, rect: CaptureRect, replaces: String?, promise: Promise) in
      MainActor.assumeIsolated {
        guard UIApplication.shared.applicationState == .active else {
          promise.reject(AppNotActiveException())
          return
        }
        guard let webView = self.findWebView(viewTag: viewTag) else {
          promise.reject(WebViewNotFoundException())
          return
        }
        guard webView.window != nil else {
          promise.reject(PlayerNotVisibleException())
          return
        }
        guard let cache = self.appContext?.config.cacheDirectory else {
          promise.reject(Exceptions.AppContextLost())
          return
        }
        let directory = cache.appendingPathComponent(Self.folder, isDirectory: true)
        let area = captureArea(rect, in: webView.bounds)
        guard area.width >= 1, area.height >= 1 else {
          promise.reject(EmptyAreaException())
          return
        }
        let previous = ownedImage(replaces, in: directory)
        let scale = max(webView.traitCollection.displayScale, 1)
        let screen = screenImage(of: webView, area: area, scale: scale)
        webView.pauseAllMediaPlayback(completionHandler: nil)
        let outcome = HoldOutcome()
        redraw(webView, area: area, scale: scale, maxSide: Self.fullSide, quality: Self.fullQuality, into: directory, replacing: previous, promise: promise, outcome: outcome)
        outcome.held = placeHold(over: webView)
        // La vue figée est posée : l'écriture de l'image (quelques dizaines de millisecondes) ne se voit pas. Elle
        // finit avant que le redessin revienne (sa réponse arrive sur ce même fil, plus tard).
        if let screen {
          outcome.screen = saveJPEG(screen, quality: Self.fullQuality, into: directory)
        }
      }
    }
    .runOnQueue(.main)

    // Build 10 : la vue figée seule. Rend true si elle est posée. Une nouvelle vue figée remplace la précédente
    // (la nouvelle est posée AVANT que l'ancienne soit retirée : aucun trou). Elle ne reçoit aucun geste.
    // Permise aussi quand l'app est « en retrait » mais encore à l'écran (capture d'écran d'iOS, Centre de
    // contrôle, appel) : aucune image n'est prise alors, la vue figée cache seulement les vidéos suggérées.
    AsyncFunction("hold") { (viewTag: Int, promise: Promise) in
      MainActor.assumeIsolated {
        guard UIApplication.shared.applicationState != .background,
              let webView = self.findWebView(viewTag: viewTag),
              webView.window != nil else {
          promise.resolve(false)
          return
        }
        promise.resolve(placeHold(over: webView))
      }
    }
    .runOnQueue(.main)

    // Retire la vue figée, en fondu de `fadeMs` millisecondes (0 : d'un coup). Rend true s'il y en avait une.
    AsyncFunction("release") { (viewTag: Int, fadeMs: Double, promise: Promise) in
      MainActor.assumeIsolated {
        guard let webView = self.findWebView(viewTag: viewTag), let host = webView.superview else {
          promise.resolve(false)
          return
        }
        let held = host.subviews.filter { $0.tag == Self.holdTag }
        guard !held.isEmpty else {
          promise.resolve(false)
          return
        }
        let duration = min(max(fadeMs, 0), 400) / 1000
        if duration > 0 {
          UIView.animate(
            withDuration: duration,
            delay: 0,
            options: [.curveEaseOut, .allowUserInteraction],
            animations: { held.forEach { $0.alpha = 0 } },
            completion: { _ in held.forEach { $0.removeFromSuperview() } }
          )
        } else {
          held.forEach { $0.removeFromSuperview() }
        }
        promise.resolve(true)
      }
    }
    .runOnQueue(.main)
  }

  /// La vue du conteneur, trouvée par son numéro, puis sa WKWebView (react-native-webview : RNCWKWebView).
  @MainActor
  private func findWebView(viewTag: Int) -> WKWebView? {
    guard let container = appContext?.findView(withTag: viewTag, ofType: UIView.self) else {
      return nil
    }
    return firstWebView(in: container)
  }
}

/// Zone demandée par le JS, en points, dans le repère de la vue web.
struct CaptureRect: Record {
  @Field var x: Double = 0
  @Field var y: Double = 0
  @Field var width: Double = 0
  @Field var height: Double = 0
}

/// La zone à prendre : celle demandée, gardée dans la vue ; largeur ou hauteur nulle (ou négative) : toute la vue.
private func captureArea(_ rect: CaptureRect, in bounds: CGRect) -> CGRect {
  guard rect.width > 0, rect.height > 0 else {
    return bounds
  }
  let asked = CGRect(x: rect.x, y: rect.y, width: rect.width, height: rect.height)
  let area = asked.intersection(bounds)
  return area.isNull ? .zero : area
}

/// L'image posée précédente, seulement si c'est une image de ce module : adresse file:// d'un fichier
/// « lecteur-instantane-….jpg » rangé directement dans « lecteur-instantane/ ». Tout le reste : rien n'est effacé.
private func ownedImage(_ replaces: String?, in directory: URL) -> URL? {
  guard let replaces, let url = URL(string: replaces), url.isFileURL else {
    return nil
  }
  let file = url.standardizedFileURL
  guard file.deletingLastPathComponent().standardizedFileURL.path == directory.standardizedFileURL.path else {
    return nil
  }
  guard file.lastPathComponent.hasPrefix(SpottoPlayerSnapshotModule.filePrefix), file.pathExtension == "jpg" else {
    return nil
  }
  return file
}

/// Ce que `freeze` rend avec l'image : la vue figée a-t-elle pu être posée ? Écrit sur le fil principal juste
/// après la demande de redessin, lu bien plus tard, quand l'image est écrite.
final class HoldOutcome: @unchecked Sendable {
  var held = false
  /// `freezeScreen` : l'adresse de l'image de l'écran, si elle a pu être prise et écrite.
  var screen: String?
}

/// L'image de ce que la vue web MONTRE à cet instant, vidéo comprise, pour la zone demandée : UIKit redessine la vue
/// telle qu'elle est à l'écran (fonction publique UIView.drawHierarchy), à l'échelle de l'écran. nil : rien n'a pu
/// être dessiné.
@MainActor
private func screenImage(of webView: WKWebView, area: CGRect, scale: CGFloat) -> UIImage? {
  let format = UIGraphicsImageRendererFormat()
  format.scale = scale
  format.opaque = true
  var drawn = false
  let whole = CGRect(x: -area.minX, y: -area.minY, width: webView.bounds.width, height: webView.bounds.height)
  let image = UIGraphicsImageRenderer(size: area.size, format: format).image { context in
    UIColor.black.setFill()
    context.fill(CGRect(origin: .zero, size: area.size))
    // La vue entière, décalée : seule la zone demandée reste dans l'image.
    drawn = webView.drawHierarchy(in: whole, afterScreenUpdates: false)
  }
  return drawn ? image : nil
}

/// Écrit l'image en JPEG dans le sous-dossier du cache (créé au besoin) et rend son adresse ; nil si l'écriture échoue.
private func saveJPEG(_ image: UIImage, quality: CGFloat, into directory: URL) -> String? {
  guard let data = image.jpegData(compressionQuality: quality) else {
    return nil
  }
  let file = directory.appendingPathComponent("\(SpottoPlayerSnapshotModule.filePrefix)\(UUID().uuidString).jpg")
  do {
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    try data.write(to: file, options: .atomic)
  } catch {
    return nil
  }
  return file.absoluteString
}

/// Pose la vue figée par-dessus la vue web : une copie de ce qu'elle MONTRE (UIView.snapshotView : une vue d'iOS,
/// aucun pixel lu, aucun fichier). La précédente est retirée après (aucun trou). Elle ne reçoit aucun geste.
@MainActor
private func placeHold(over webView: WKWebView) -> Bool {
  guard let host = webView.superview, let replica = webView.snapshotView(afterScreenUpdates: false) else {
    return false
  }
  let previous = host.subviews.filter { $0.tag == SpottoPlayerSnapshotModule.holdTag }
  replica.tag = SpottoPlayerSnapshotModule.holdTag
  replica.frame = webView.frame
  replica.autoresizingMask = [.flexibleWidth, .flexibleHeight]
  replica.isUserInteractionEnabled = false
  replica.isAccessibilityElement = false
  host.addSubview(replica)
  previous.forEach { $0.removeFromSuperview() }
  return true
}

/// La prise elle-même, par l'une des deux méthodes.
@MainActor
private func takeImage(_ base: String, _ webView: WKWebView, area: CGRect, scale: CGFloat, maxSide: CGFloat, quality: CGFloat, into directory: URL, replacing previous: URL?, promise: Promise) {
  if base == "redraw" {
    redraw(webView, area: area, scale: scale, maxSide: maxSide, quality: quality, into: directory, replacing: previous, promise: promise)
  } else {
    snapshotArea(webView, area: area, maxSide: maxSide, quality: quality, into: directory, replacing: previous, promise: promise)
  }
}

/// Redessin : WebKit repeint la zone dans un PDF (la vidéo y est peinte avec l'image qu'elle affiche), puis la
/// première page est rendue en image : autant de pixels que l'écran en montre pour cette zone (points × échelle
/// de l'écran), 1 600 px au plus sur le plus grand côté. Fond noir sous la page (une page vide sort noire : le JS
/// la refuse). Aucune lecture de pixels.
@MainActor
private func redraw(_ webView: WKWebView, area: CGRect, scale: CGFloat, maxSide: CGFloat, quality: CGFloat, into directory: URL, replacing previous: URL?, promise: Promise, outcome: HoldOutcome? = nil) {
  let configuration = WKPDFConfiguration()
  configuration.rect = area
  webView.createPDF(configuration: configuration) { result in
    guard UIApplication.shared.applicationState == .active else {
      failCapture(AppNotActiveException(), promise: promise, outcome: outcome)
      return
    }
    switch result {
    case .failure(let error):
      failCapture(CaptureFailedException("redraw: \(error.localizedDescription)"), promise: promise, outcome: outcome)
    case .success(let data):
      let longSide = min(max(area.width, area.height) * scale, maxSide)
      DispatchQueue.global(qos: .userInitiated).async {
        guard let page = PDFDocument(data: data)?.page(at: 0) else {
          failCapture(CaptureFailedException("redraw: no page"), promise: promise, outcome: outcome)
          return
        }
        let box = page.bounds(for: .mediaBox)
        guard box.width >= 1, box.height >= 1 else {
          failCapture(EmptyAreaException(), promise: promise, outcome: outcome)
          return
        }
        let format = UIGraphicsImageRendererFormat()
        format.scale = longSide / max(box.width, box.height)
        format.opaque = true
        let image = UIGraphicsImageRenderer(size: box.size, format: format).image { context in
          UIColor.black.setFill()
          context.fill(CGRect(origin: .zero, size: box.size))
          // Repère du PDF (origine en bas à gauche de la boîte) → repère de l'image (en haut à gauche).
          context.cgContext.translateBy(x: -box.minX, y: box.maxY)
          context.cgContext.scaleBy(x: 1, y: -1)
          page.draw(with: .mediaBox, to: context.cgContext)
        }
        writeJPEG(image, maxSide: maxSide, quality: quality, into: directory, replacing: previous, promise: promise, outcome: outcome)
      }
    }
  }
}

/// Instantané de la zone (photos, témoin, canevas du JS) : largeur en points, image à l'échelle de l'écran,
/// après la mise à jour de l'écran.
@MainActor
private func snapshotArea(_ webView: WKWebView, area: CGRect, maxSide: CGFloat, quality: CGFloat, into directory: URL, replacing previous: URL?, promise: Promise) {
  let configuration = WKSnapshotConfiguration()
  configuration.rect = area
  configuration.afterScreenUpdates = true
  configuration.snapshotWidth = NSNumber(value: Double(area.width))
  webView.takeSnapshot(with: configuration) { image, error in
    guard UIApplication.shared.applicationState == .active else {
      promise.reject(AppNotActiveException())
      return
    }
    guard let image else {
      promise.reject(SnapshotFailedException(error?.localizedDescription ?? "no image"))
      return
    }
    writeJPEG(image, maxSide: maxSide, quality: quality, into: directory, replacing: previous, promise: promise)
  }
}

/// Le redessin (ou son écriture) a échoué. Une prise ordinaire est rejetée. `freeze` / `freezeScreen` (relecture du
/// build 10) : la vue figée est peut-être déjà posée et l'image de l'écran déjà écrite ; la réponse part donc quand
/// même, sans `uri`. Le JS (freezePlayer) prend l'image de l'écran si elle est bonne, sinon il lève FreezeError avec le
/// bon `held` : il ne pose pas une seconde vue figée par-dessus la première (elle copierait la page de TikTok en pause).
private func failCapture(_ error: Exception, promise: Promise, outcome: HoldOutcome?) {
  guard let outcome else {
    promise.reject(error)
    return
  }
  var answer: [String: Any] = ["held": outcome.held]
  if let screen = outcome.screen {
    answer["screen"] = screen
  }
  promise.resolve(answer)
}

/// Réduit l'image (1 600 px au plus sur son plus grand côté), l'encode en JPEG
/// hors du fil principal, l'écrit dans le sous-dossier du cache (créé au
/// besoin), efface l'image posée précédente (`previous`, déjà vérifiée par
/// ownedImage) une fois la nouvelle écrite, puis rend l'adresse du fichier.
private func writeJPEG(_ image: UIImage, maxSide: CGFloat, quality: CGFloat, into directory: URL, replacing previous: URL?, promise: Promise, outcome: HoldOutcome? = nil) {
  DispatchQueue.global(qos: .userInitiated).async {
    let pixels = CGSize(width: image.size.width * image.scale, height: image.size.height * image.scale)
    let factor = min(1, maxSide / max(pixels.width, pixels.height, 1))
    let target = CGSize(width: (pixels.width * factor).rounded(), height: (pixels.height * factor).rounded())
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = true
    let resized = UIGraphicsImageRenderer(size: target, format: format).image { _ in
      image.draw(in: CGRect(origin: .zero, size: target))
    }
    guard let data = resized.jpegData(compressionQuality: quality) else {
      failCapture(ImageEncodingException(), promise: promise, outcome: outcome)
      return
    }
    let file = directory.appendingPathComponent("\(SpottoPlayerSnapshotModule.filePrefix)\(UUID().uuidString).jpg")
    do {
      try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
      try data.write(to: file, options: .atomic)
    } catch {
      failCapture(SnapshotFailedException("write: \(error.localizedDescription)"), promise: promise, outcome: outcome)
      return
    }
    if let previous, previous.standardizedFileURL.path != file.standardizedFileURL.path {
      // Déjà effacée (par le JS ou par le système) : rien à faire.
      try? FileManager.default.removeItem(at: previous)
    }
    if let outcome {
      // `freeze` : l'adresse de l'image, et si la vue figée a été posée ; `freezeScreen` : aussi l'image de l'écran.
      var answer: [String: Any] = ["uri": file.absoluteString, "held": outcome.held]
      if let screen = outcome.screen {
        answer["screen"] = screen
      }
      promise.resolve(answer)
    } else {
      promise.resolve(file.absoluteString)
    }
  }
}

@MainActor
private func firstWebView(in view: UIView) -> WKWebView? {
  if let webView = view as? WKWebView {
    return webView
  }
  for child in view.subviews {
    if let found = firstWebView(in: child) {
      return found
    }
  }
  return nil
}

// MARK: - Erreurs (code JS : ERR_… tiré du nom de la classe)

final class WebViewNotFoundException: Exception, @unchecked Sendable {
  override var reason: String {
    "No web view was found for this view tag"
  }
}

final class EmptyAreaException: Exception, @unchecked Sendable {
  override var reason: String {
    "The player area is empty"
  }
}

final class ImageEncodingException: Exception, @unchecked Sendable {
  override var reason: String {
    "The snapshot could not be encoded"
  }
}

final class SnapshotFailedException: GenericException<String>, @unchecked Sendable {
  override var reason: String {
    "The snapshot failed (\(param))"
  }
}

/// ERR_APP_NOT_ACTIVE : l'app n'est pas au premier plan, rien n'est pris.
final class AppNotActiveException: Exception, @unchecked Sendable {
  override var reason: String {
    "The app is not in the foreground"
  }
}

/// ERR_PLAYER_NOT_VISIBLE : la vue web n'est dans aucune fenêtre, rien n'est pris.
final class PlayerNotVisibleException: Exception, @unchecked Sendable {
  override var reason: String {
    "The player is not on screen"
  }
}

/// ERR_UNKNOWN_METHOD : "redraw" ou "snapshot", suivis au plus de "live", ou de "now" (et d'un délai), et de "full".
final class UnknownMethodException: GenericException<String>, @unchecked Sendable {
  override var reason: String {
    "Unknown capture method (\(param))"
  }
}

/// ERR_CAPTURE_FAILED : le redessin n'a rien rendu.
final class CaptureFailedException: GenericException<String>, @unchecked Sendable {
  override var reason: String {
    "The capture failed (\(param))"
  }
}
