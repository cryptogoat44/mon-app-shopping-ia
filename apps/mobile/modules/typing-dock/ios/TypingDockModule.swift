import ExpoModulesCore
import UIKit

// Retour du fondateur du 1er janvier 2027 (trois enregistrements, Spotto à côté d'Instagram) : en ouvrant et en fermant le
// clavier, la zone d'écriture descendait à vitesse constante, seule, pendant que la conversation sautait d'un coup à sa
// nouvelle taille. Cause : React Native ne connaît pas la courbe du clavier de l'iPhone (il la remplace par une ligne droite) et
// n'anime pas la hauteur d'une liste.
// Ici, l'iPhone lui-même déplace les deux, sur la durée et la courbe de son clavier : la zone d'écriture monte avec lui, et la
// conversation du même nombre de points, d'un seul bloc. Rien n'est lu, retenu ni envoyé.
public final class TypingDockModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TypingDock")

    OnCreate {
      TypingWatch.start()
    }

    View(TypingDockView.self) {
      // « bar » : la zone d'écriture ; « thread » : la conversation (sa liste est à l'intérieur).
      Prop("part", DockPart.bar) { (view: TypingDockView, part: DockPart) in
        view.part = part
      }

      // Ce que la zone d'écriture garde de moins sous elle quand le clavier est ouvert (la barre d'accueil de l'iPhone).
      Prop("gap", 0.0) { (view: TypingDockView, gap: Double) in
        view.gap = CGFloat(gap)
      }

      // Là où l'app a posé la zone d'écriture, une fois le clavier arrivé (points au-dessus du bas de l'écran).
      Prop("settled", 0.0) { (view: TypingDockView, settled: Double) in
        view.settled = CGFloat(settled)
      }

      OnViewDidUpdateProps { (view: TypingDockView) in
        view.settle()
      }
    }
  }
}

enum DockPart: String, Enumerable {
  case bar
  case thread
}
