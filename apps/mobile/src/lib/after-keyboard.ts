// Ouvrir une fenêtre (Modal) seulement une fois le clavier fermé. Sur iPhone,
// le clavier reste au-dessus d'une fenêtre transparente qui monte du bas : il
// en cache les boutons, et seul le voile reste à toucher.
// Build 11 (point 10b, relu après la revue ; décision du fondateur du 14
// décembre 2026) : la feuille des notifications n'est plus proposée qu'après
// votre premier message envoyé, donc clavier ouvert. Le clavier cachait
// « Activer » et « Plus tard », et toucher le voile valait « Plus tard » pour
// de bon. On ferme donc le clavier, puis on attend qu'il ait fini de
// descendre (keyboardDidHide) ; aucun clavier ouvert : un court délai de
// secours. Sans écran ni module natif : testé à part (tests/push.test.ts).

/** Aucun clavier ouvert (ou il finissait de descendre) : la suite part après ce délai. */
export const NO_KEYBOARD_DELAY_MS = 250;

/** Ce qu'il faut du clavier de React Native (`Keyboard`), passé par l'appelant. */
export interface KeyboardControl {
  isVisible(): boolean;
  dismiss(): void;
  addListener(event: "keyboardDidHide", listener: () => void): { remove(): void };
}

/** Ferme le clavier, puis lance `run` une seule fois, quand il a fini de se
 * fermer. Rend de quoi tout annuler (écran quitté) : rien ne part plus. Un
 * clavier ouvert qui ne dit jamais qu'il s'est fermé : rien ne part (rien
 * n'est enregistré non plus). */
export function afterKeyboardHidden(keyboard: KeyboardControl, run: () => void, delayMs: number = NO_KEYBOARD_DELAY_MS): () => void {
  const open = keyboard.isVisible();
  let done = false;
  const subscription = keyboard.addListener("keyboardDidHide", finish);
  const timer = open ? null : setTimeout(finish, delayMs);

  function cancel() {
    done = true;
    subscription.remove();
    if (timer !== null) clearTimeout(timer);
  }

  function finish() {
    if (done) return;
    cancel();
    run();
  }

  keyboard.dismiss();
  return cancel;
}
