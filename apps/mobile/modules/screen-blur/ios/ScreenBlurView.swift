import ExpoModulesCore
import UIKit

/// Un voile de flou qui couvre toute sa place. Il laisse passer les touchers.
final class ScreenBlurView: ExpoView {
  var shown = false
  var dark = false
  var tint: UIColor?
  var openMs = 0.0
  var closeMs = 0.0

  private let veil = UIVisualEffectView(effect: nil)
  /// Ce que le voile montre déjà.
  private var showing = false

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isUserInteractionEnabled = false
    veil.isUserInteractionEnabled = false
    addSubview(veil)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    veil.frame = bounds
  }

  /// Toutes les valeurs sont arrivées : le flou vient ou s'en va, depuis là où il en est.
  func settle() {
    guard shown != showing else { return }
    showing = shown
    let effect = shown ? UIBlurEffect(style: dark ? .systemUltraThinMaterialDark : .systemUltraThinMaterialLight) : nil
    let wash = shown ? tint : UIColor.clear
    let seconds = (shown ? openMs : closeMs) / 1000
    UIView.animate(withDuration: seconds, delay: 0, options: [.curveEaseOut, .beginFromCurrentState, .allowUserInteraction]) {
      self.veil.effect = effect
      self.veil.contentView.backgroundColor = wash
    }
  }
}
