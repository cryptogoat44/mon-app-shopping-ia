import ExpoModulesCore
import UIKit

/// Une vue posée au bas de l'écran (`bar`), ou la conversation au-dessus d'elle (`thread`), qui suit le clavier.
///
/// Pendant le mouvement, l'app ne recalcule rien : la zone d'écriture est décalée, la conversation défile d'autant. Une fois le
/// clavier arrivé, l'app pose la zone d'écriture à sa vraie place (`settled`) et le décalage disparaît dans le même affichage :
/// à l'œil rien ne bouge, et le doigt trouve chaque bouton là où il est.
final class TypingDockView: ExpoView {
  var part: DockPart = .bar
  var gap: CGFloat = 0
  var settled: CGFloat = 0

  /// De combien le clavier soulève le bas de l'écran, en ce moment.
  private var lift: CGFloat = 0
  private weak var list: UIScrollView?

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    TypingWatch.shared.add(self)
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    guard window != nil else { return }
    move(to: liftFor(top: TypingWatch.shared.top), duration: 0, curve: 0)
  }

  /// Le clavier bouge : on part avec lui, sur sa durée et sa courbe.
  func follow(_ move: TypingMove) {
    self.move(to: liftFor(top: move.top), duration: move.duration, curve: move.curve)
  }

  /// L'app vient de changer une valeur : la zone d'écriture reste où elle est à l'écran.
  func settle() {
    move(to: liftFor(top: TypingWatch.shared.top), duration: 0, curve: 0)
    guard part == .bar else { return }
    UIView.performWithoutAnimation { placeBar() }
  }

  private func liftFor(top: CGFloat?) -> CGFloat {
    guard let top else { return 0 }
    let screen = window?.screen ?? UIScreen.main
    // Le clavier est annoncé dans l'écran ; l'app de l'iPhone occupe tout l'écran.
    return max(0, screen.bounds.height - top - gap)
  }

  private func move(to target: CGFloat, duration: TimeInterval, curve: Int) {
    let change = target - lift
    guard change != 0 else { return }
    lift = target
    let place = { [self] in
      switch part {
      case .bar: placeBar()
      case .thread: placeThread(change)
      }
    }
    guard duration > 0, window != nil else {
      UIView.performWithoutAnimation(place)
      return
    }
    // La courbe du clavier n'a pas de nom public : ses huit bits se passent tels quels, comme l'iPhone les donne.
    // Sans « beginFromCurrentState » : les mouvements s'ajoutent, et le doigt qui fait défiler la conversation garde la main.
    let options: UIView.AnimationOptions = [UIView.AnimationOptions(rawValue: UInt(curve) << 16), .allowUserInteraction]
    UIView.animate(withDuration: duration, delay: 0, options: options, animations: place)
  }

  private func placeBar() {
    transform = CGAffineTransform(translationX: 0, y: settled - lift)
  }

  /// La conversation garde sa taille : elle peut seulement défiler plus loin, et défile du même nombre de points que la zone
  /// d'écriture. La ligne lue au-dessus d'elle y reste ; une conversation courte ne bouge que de ce qu'il faut.
  private func placeThread(_ change: CGFloat) {
    guard let scroll = list ?? findList(in: self) else { return }
    list = scroll
    let offset = scroll.contentOffset
    var inset = scroll.contentInset
    inset.bottom = lift
    let first = -inset.top
    let last = max(first, scroll.contentSize.height - scroll.bounds.height + lift)
    scroll.contentInset = inset
    scroll.contentOffset = CGPoint(x: offset.x, y: min(max(offset.y + change, first), last))
  }

  private func findList(in root: UIView) -> UIScrollView? {
    var waiting = root.subviews
    while !waiting.isEmpty {
      let view = waiting.removeFirst()
      if let found = view as? UIScrollView { return found }
      waiting.append(contentsOf: view.subviews)
    }
    return nil
  }
}
