import ExpoModulesCore
import UIKit

// Le menu d'un message (retour du fondateur du 1er janvier 2027, Instagram filmé image par image) : tout l'écran derrière lui se
// floute peu à peu, puis redevient net. React Native ne sait pas le faire : c'est l'iPhone qui dessine ce flou.
// Rien n'est lu, retenu ni envoyé.
public final class ScreenBlurModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ScreenBlur")

    View(ScreenBlurView.self) {
      // Flouté, ou net. Le passage de l'un à l'autre dure `openMs` ou `closeMs`.
      Prop("shown", false) { (view: ScreenBlurView, shown: Bool) in
        view.shown = shown
      }

      // Le thème choisi dans l'app, pas celui du téléphone.
      Prop("dark", false) { (view: ScreenBlurView, dark: Bool) in
        view.dark = dark
      }

      // La couleur posée sur le flou (celle du fond de l'app, à moitié transparente).
      Prop("tint") { (view: ScreenBlurView, tint: UIColor?) in
        view.tint = tint
      }

      Prop("openMs", 0.0) { (view: ScreenBlurView, openMs: Double) in
        view.openMs = openMs
      }

      Prop("closeMs", 0.0) { (view: ScreenBlurView, closeMs: Double) in
        view.closeMs = closeMs
      }

      OnViewDidUpdateProps { (view: ScreenBlurView) in
        view.settle()
      }
    }
  }
}
