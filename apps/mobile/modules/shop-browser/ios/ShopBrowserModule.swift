// Module local : la page d'une boutique dans l'écran Safari d'iOS, et l'adresse où la boutique a renvoyé.
//
// Le défaut (30 décembre 2026) : une annonce gardée, retirée depuis par la boutique, ouvre une page de liste. L'app ne le
// savait pas : expo-web-browser ne dit que « fermé ».
//
// `open(url)` :
//   1. présente SFSafariViewController EXACTEMENT comme expo-web-browser (57) avec ses réglages par défaut : plein écran
//      par-dessus l'app, « OK », barre qui ne se replie pas, jamais le mode Lecteur, couleurs d'iOS ;
//   2. retient la dernière adresse donnée par `safariViewController(_:initialLoadDidRedirectTo:)`, l'API d'Apple prévue
//      pour cela : la redirection du PREMIER chargement seulement ; et si ce chargement a fini
//      (`safariViewController(_:didCompleteInitialLoad:)`) ;
//   3. à la fermeture, rend `{ type, loaded, redirectedTo }`.
//
// Rien d'autre n'est lu : ni la page, ni la suite de la visite (Apple ne la donne pas). Aucun réseau à lui, aucun fichier,
// rien de gardé. L'app compare cette adresse au lien demandé (src/lib/shop-arrival.ts) et l'oublie.
//
// NON COMPILÉ ICI (pas de Xcode dans le bac à sable) : à compiler sur le Mac avant le build. Module absent (ancien build,
// Expo Go) : l'app ouvre la boutique par expo-web-browser, comme avant (src/lib/shop-browser.ts).
import ExpoModulesCore
import SafariServices
import UIKit

public final class ShopBrowserModule: Module {
  private var session: ShopBrowserSession?
  private var presented = false

  public func definition() -> ModuleDefinition {
    Name("ShopBrowser")

    AsyncFunction("open") { (url: URL, promise: Promise) in
      // Comme expo-web-browser : un écran déjà présenté puis perdu ne bloque pas le suivant ; deux appuis, un seul écran.
      if self.presented {
        self.session = nil
        self.presented = false
      }
      guard self.session == nil else {
        promise.resolve(["type": "locked"])
        return
      }
      guard url.scheme == "http" || url.scheme == "https" else {
        throw ShopAddressException()
      }

      let session = ShopBrowserSession(url: url) { [weak self] loaded, redirectedTo in
        var outcome: [String: Any] = ["type": "cancel", "loaded": loaded]
        if let redirectedTo {
          outcome["redirectedTo"] = redirectedTo.absoluteString
        }
        promise.resolve(outcome)
        self?.session = nil
      } didPresent: { [weak self] in
        self?.presented = true
      }
      self.session = session
      session.open()
    }
    .runOnQueue(.main)
  }
}

final class ShopAddressException: Exception {
  override var reason: String {
    "Only http and https addresses can be opened."
  }
}

final class ShopBrowserSession: NSObject, SFSafariViewControllerDelegate, UIAdaptivePresentationControllerDelegate {
  private let viewController: SFSafariViewController
  private let onDismiss: (Bool, URL?) -> Void
  private let didPresent: () -> Void
  /// La dernière adresse où la boutique a renvoyé le premier chargement ; `nil` : aucune redirection signalée.
  private var redirectedTo: URL?
  /// Le premier chargement a fini.
  private var loaded = false

  init(url: URL, onDismiss: @escaping (Bool, URL?) -> Void, didPresent: @escaping () -> Void) {
    self.onDismiss = onDismiss
    self.didPresent = didPresent

    let configuration = SFSafariViewController.Configuration()
    configuration.barCollapsingEnabled = false
    configuration.entersReaderIfAvailable = false

    viewController = SFSafariViewController(url: url, configuration: configuration)
    viewController.modalPresentationStyle = .overFullScreen
    viewController.dismissButtonStyle = .done

    super.init()
    viewController.delegate = self
    viewController.presentationController?.delegate = self
  }

  func open() {
    var top = UIApplication.shared.keyWindow?.rootViewController
    while let next = top?.presentedViewController {
      top = next
    }
    if UIDevice.current.userInterfaceIdiom == .pad {
      let frame = top?.view.frame
      viewController.popoverPresentationController?.sourceRect = CGRect(x: frame?.midX ?? 0, y: frame?.maxY ?? 0, width: 0, height: 0)
      viewController.popoverPresentationController?.sourceView = top?.view
    }
    top?.present(viewController, animated: true) {
      self.didPresent()
    }
  }

  func safariViewController(_ controller: SFSafariViewController, initialLoadDidRedirectTo URL: URL) {
    redirectedTo = URL
  }

  func safariViewController(_ controller: SFSafariViewController, didCompleteInitialLoad didLoadSuccessfully: Bool) {
    loaded = didLoadSuccessfully
  }

  func safariViewControllerDidFinish(_ controller: SFSafariViewController) {
    onDismiss(loaded, redirectedTo)
  }

  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
    onDismiss(loaded, redirectedTo)
  }
}
