// « Nous contacter » (30 décembre 2026, étape 0 du site d'administration) : ce
// que le membre vient de voir, pour comprendre son message sans lui poser dix
// questions. Les trois derniers écrans et la dernière phrase d'erreur, en
// mémoire seulement : rien n'est enregistré ni envoyé. Le membre les lit dans
// son e-mail, et peut les effacer avant de l'envoyer (contact-details.ts).

/** Une phrase d'erreur montrée à l'écran. `code` : la réponse du serveur (« 500 internal_error »), sinon null. */
export interface ShownError {
  text: string;
  code: string | null;
  at: number;
}

/** Une erreur plus vieille n'a sans doute rien à voir avec le message. */
export const ERROR_KEPT_MS = 60 * 60_000;
export const SCREENS_KEPT = 3;

/** Les écrans où se trouve « Nous contacter », et ceux de « Nous écrire » : ils n'apprennent rien. */
const CONTACT_SCREENS = new Set(["settings", "aide", "nous-ecrire", "nous-ecrire/nouveau", "nous-ecrire/…"]);
/** Un nom d'écran de l'app. Tout le reste (un numéro de pièce, une adresse tapée à la main) devient « … ». */
const SCREEN_WORD = /^[a-z]{1,24}(?:-[a-z]{1,24}){0,3}$/;

let screens: string[] = [];
let shown: ShownError | null = null;
/** Quand chaque erreur a été montrée la première fois. */
let firstShown = new WeakMap<object, number>();

/** « /vault-item/3f2… » → « vault-item/… » ; l'accueil (« / ») → « spotter ». */
export function screenName(pathname: string): string {
  const words = pathname.split(/[?#]/)[0]!.split("/").filter(Boolean);
  return words.length === 0 ? "spotter" : words.slice(0, 3).map((word) => (SCREEN_WORD.test(word) ? word : "…")).join("/");
}

/** Appelé à chaque changement d'écran (app/_layout.tsx). */
export function noteScreen(pathname: string): void {
  const name = screenName(pathname);
  if (CONTACT_SCREENS.has(name) || screens.at(-1) === name) return;
  screens = [...screens, name].slice(-SCREENS_KEPT);
}

/** Du plus ancien au plus récent. */
export function recentScreens(): readonly string[] {
  return screens;
}

/** Appelé quand une phrase d'erreur est choisie (load-error.ts). Une erreur redessinée garde sa première heure, et ne
 * passe pas devant une plus récente. */
export function noteShownError(error: unknown, text: string, code: string | null, now: number = Date.now()): void {
  const known = typeof error === "object" && error !== null ? error : null;
  const at = (known && firstShown.get(known)) ?? now;
  if (known) firstShown.set(known, at);
  if (shown && at < shown.at) return;
  shown = { text, code, at };
}

export function lastShownError(now: number = Date.now()): ShownError | null {
  return shown && now - shown.at <= ERROR_KEPT_MS ? shown : null;
}

/** Tests seulement. */
export function resetContactTrail(): void {
  screens = [];
  shown = null;
  firstShown = new WeakMap();
}
