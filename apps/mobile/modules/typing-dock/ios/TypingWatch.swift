import UIKit

/// Un mouvement du clavier, tel que l'iPhone l'annonce.
struct TypingMove {
  /// Le haut du clavier, dans l'écran ; nil : il s'en va.
  let top: CGFloat?
  let duration: TimeInterval
  let curve: Int
}

/// Où est le clavier, depuis l'ouverture de l'app : une conversation ouverte alors qu'il est déjà là se pose au bon endroit.
@MainActor
final class TypingWatch: NSObject {
  static let shared = TypingWatch()

  /// Le dernier haut connu du clavier ; nil : pas de clavier.
  private(set) var top: CGFloat?
  private var started = false
  private let views = NSHashTable<TypingDockView>.weakObjects()

  /// À la création du module, sur n'importe quel fil ; tout se passe ensuite sur celui de l'affichage.
  nonisolated static func start() {
    Task { @MainActor in
      shared.listen()
    }
  }

  private func listen() {
    guard !started else { return }
    started = true
    let center = NotificationCenter.default
    center.addObserver(self, selector: #selector(willMove(_:)), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
    center.addObserver(self, selector: #selector(willHide(_:)), name: UIResponder.keyboardWillHideNotification, object: nil)
  }

  func add(_ view: TypingDockView) {
    listen()
    views.add(view)
  }

  @objc private func willMove(_ note: Notification) {
    let end = (note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue)?.cgRectValue ?? .zero
    // « Préférer les fondus » (Réglages › Accessibilité) : l'iPhone annonce parfois un clavier vide quand il s'en va.
    tell(note, top: end.height > 0 ? end.minY : nil)
  }

  @objc private func willHide(_ note: Notification) {
    tell(note, top: nil)
  }

  private func tell(_ note: Notification, top: CGFloat?) {
    self.top = top
    let move = TypingMove(
      top: top,
      duration: (note.userInfo?[UIResponder.keyboardAnimationDurationUserInfoKey] as? NSNumber)?.doubleValue ?? 0,
      curve: (note.userInfo?[UIResponder.keyboardAnimationCurveUserInfoKey] as? NSNumber)?.intValue ?? UIView.AnimationCurve.easeOut.rawValue
    )
    for view in views.allObjects {
      view.follow(move)
    }
  }
}
