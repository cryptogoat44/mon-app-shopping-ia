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
        switch method {
        case "redraw":
          webView.pauseAllMediaPlayback {
            redraw(webView, area: area, scale: scale, into: directory, replacing: previous, promise: promise)
          }
        case "snapshot":
          webView.pauseAllMediaPlayback {
            snapshotArea(webView, area: area, into: directory, replacing: previous, promise: promise)
          }
        // Build 10 : les mêmes prises, sans arrêter la vidéo avant (le JS envoie « pause » ensuite).
        case "redraw-live":
          redraw(webView, area: area, scale: scale, into: directory, replacing: previous, promise: promise)
        case "snapshot-live":
          snapshotArea(webView, area: area, into: directory, replacing: previous, promise: promise)
        default:
          promise.reject(UnknownMethodException(method))
        }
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

/// Redessin : WebKit repeint la zone dans un PDF (la vidéo y est peinte avec l'image qu'elle affiche), puis la
/// première page est rendue en image : autant de pixels que l'écran en montre pour cette zone (points × échelle
/// de l'écran), 1 600 px au plus sur le plus grand côté. Fond noir sous la page (une page vide sort noire : le JS
/// la refuse). Aucune lecture de pixels.
@MainActor
private func redraw(_ webView: WKWebView, area: CGRect, scale: CGFloat, into directory: URL, replacing previous: URL?, promise: Promise) {
  let configuration = WKPDFConfiguration()
  configuration.rect = area
  webView.createPDF(configuration: configuration) { result in
    guard UIApplication.shared.applicationState == .active else {
      promise.reject(AppNotActiveException())
      return
    }
    switch result {
    case .failure(let error):
      promise.reject(CaptureFailedException("redraw: \(error.localizedDescription)"))
    case .success(let data):
      let longSide = min(max(area.width, area.height) * scale, SpottoPlayerSnapshotModule.maxSide)
      DispatchQueue.global(qos: .userInitiated).async {
        guard let page = PDFDocument(data: data)?.page(at: 0) else {
          promise.reject(CaptureFailedException("redraw: no page"))
          return
        }
        let box = page.bounds(for: .mediaBox)
        guard box.width >= 1, box.height >= 1 else {
          promise.reject(EmptyAreaException())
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
        writeJPEG(image, maxSide: SpottoPlayerSnapshotModule.maxSide, quality: SpottoPlayerSnapshotModule.quality, into: directory, replacing: previous, promise: promise)
      }
    }
  }
}

/// Instantané de la zone (photos, témoin, canevas du JS) : largeur en points, image à l'échelle de l'écran,
/// après la mise à jour de l'écran.
@MainActor
private func snapshotArea(_ webView: WKWebView, area: CGRect, into directory: URL, replacing previous: URL?, promise: Promise) {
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
    writeJPEG(image, maxSide: SpottoPlayerSnapshotModule.maxSide, quality: SpottoPlayerSnapshotModule.quality, into: directory, replacing: previous, promise: promise)
  }
}

/// Réduit l'image (1 600 px au plus sur son plus grand côté), l'encode en JPEG
/// hors du fil principal, l'écrit dans le sous-dossier du cache (créé au
/// besoin), efface l'image posée précédente (`previous`, déjà vérifiée par
/// ownedImage) une fois la nouvelle écrite, puis rend l'adresse du fichier.
private func writeJPEG(_ image: UIImage, maxSide: CGFloat, quality: CGFloat, into directory: URL, replacing previous: URL?, promise: Promise) {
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
      promise.reject(ImageEncodingException())
      return
    }
    let file = directory.appendingPathComponent("\(SpottoPlayerSnapshotModule.filePrefix)\(UUID().uuidString).jpg")
    do {
      try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
      try data.write(to: file, options: .atomic)
    } catch {
      promise.reject(SnapshotFailedException("write: \(error.localizedDescription)"))
      return
    }
    if let previous, previous.standardizedFileURL.path != file.standardizedFileURL.path {
      // Déjà effacée (par le JS ou par le système) : rien à faire.
      try? FileManager.default.removeItem(at: previous)
    }
    promise.resolve(file.absoluteString)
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

/// ERR_UNKNOWN_METHOD : seulement "redraw", "snapshot", "redraw-live" et "snapshot-live".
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
