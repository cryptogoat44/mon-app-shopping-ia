import ExpoModulesCore
import UIKit

/// Un voile de flou qui couvre toute sa place. Il laisse passer les touchers.
final class ScreenBlurView: ExpoView {
  var shown = false
  var dark = false
  var tint: UIColor? {
    didSet { wash.backgroundColor = tint }
  }
  var openMs = 0.0
  var closeMs = 0.0

  private let veil = UIVisualEffectView(effect: nil)
  /// La teinte posée sur le flou. Une vue à part, dont seule l'opacité bouge : la couleur du voile lui-même passait d'un coup, en
  /// une image, parce qu'au départ il n'en avait aucune (essai dans le simulateur, 1er janvier 2027).
  private let wash = UIView()
  /// Ce que le voile montre déjà.
  private var showing = false

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isUserInteractionEnabled = false
    veil.isUserInteractionEnabled = false
    wash.alpha = 0
    wash.isUserInteractionEnabled = false
    veil.contentView.addSubview(wash)
    addSubview(veil)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    veil.frame = bounds
    wash.frame = bounds
  }

  /// Toutes les valeurs sont arrivées : le flou vient ou s'en va, depuis là où il en est.
  func settle() {
    guard shown != showing else { return }
    showing = shown
    let effect = shown ? UIBlurEffect(style: dark ? .systemUltraThinMaterialDark : .systemUltraThinMaterialLight) : nil
    let strength: CGFloat = shown ? 1 : 0
    let seconds = (shown ? openMs : closeMs) / 1000
    UIView.animate(withDuration: seconds, delay: 0, options: [.curveEaseOut, .beginFromCurrentState, .allowUserInteraction]) {
      self.veil.effect = effect
      self.wash.alpha = strength
    }
  }
}
