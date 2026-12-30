// Une annonce gardée puis retirée : la boutique renvoie vers une page de liste, un rayon ou son accueil. L'iPhone donne
// l'adresse d'arrivée (lib/shop-browser.ts) ; ici, la seule question : est-ce encore la page de la pièce ?
//
// Les règles du serveur d'abord (redirectedToOtherPage, apps/backend/src/lib/shopPage.ts : mêmes cas dans les tests), puis
// quatre prudences de plus, parce qu'ici une phrase s'écrit devant le membre. Dans le doute, rien n'est dit :
// - une étape du chemin (connexion, contrôle anti-robot, choix du pays) n'est pas une arrivée ;
// - un autre pays ou une autre langue : la boutique a choisi le pays, elle n'a rien dit de la pièce ;
// - le même numéro d'annonce : le titre a changé, pas la pièce ;
// - une fiche renommée (« /products/robe-lin » → « /products/robe-lin-ecru ») : la pièce y est toujours.
// Fonctions pures, sans rien lire d'une page.

/** L'hôte sans « www. ». */
function siteOf(host: string): string {
  return host.toLowerCase().replace(/^www\./, "");
}

function trimmedPath(pathname: string): string {
  return (pathname.replace(/\/+$/, "") || "/").toLowerCase();
}

const steps = (path: string): string[] => path.split("/").filter(Boolean);
const lastStep = (path: string): string => steps(path).at(-1) ?? "";

/** La même page : même chemin, ou l'un finit par l'autre (« /fr/products/veste », deux étapes au moins). */
function samePath(a: string, b: string): boolean {
  if (a === b) return a !== "/";
  const [shorter, longer] = a.length < b.length ? [a, b] : [b, a];
  return steps(shorter).length >= 2 && longer.endsWith(shorter);
}

/** Une étape du chemin : on n'est pas encore arrivé. */
const STOP_STEP = /^(?:account|age|anmelden|auth|blocked|captcha|challenge|check|checkpoint|compte|connect|connexion|consent|cookies?|country|gdpr|geo|human|inscription|login|logon|oauth2?|pays|privacy|region|register|robots?|session|signin|signup|sso|unblock|verification|verify|waiting|welcome)$/;

function isStop(asked: URL, arrived: URL): boolean {
  if (steps(trimmedPath(arrived.pathname)).some((step) => step.split(/[-_.]/).some((word) => STOP_STEP.test(word)) || step === "sign-in" || step === "log-in" || step === "sign-up")) return true;
  // La page demandée est gardée dans l'adresse : on y reviendra (« ?returnUrl=/items/… »).
  const path = trimmedPath(asked.pathname);
  return path.length > 1 && [...arrived.searchParams.values()].some((value) => value.toLowerCase().includes(path));
}

/** Les dossiers où une boutique range une seule pièce. */
const PIECE_STEPS = new Set(["product", "products", "produit", "produits", "p", "item", "items", "listing", "listings"]);
const inPieceFolder = (path: string): boolean => steps(path).slice(0, -1).some((step) => PIECE_STEPS.has(step));

/** « fr », « fr-fr », « en_US »… : une langue ou un pays. */
const PLACE = /^[a-z]{2}(?:[-_][a-z]{2,4})?$/;
const placeOf = (path: string): string | null => (PLACE.test(steps(path)[0] ?? "") ? steps(path)[0]! : null);

/** La boutique a changé de pays ou de langue : l'accueil de ce pays, ou une page qui peut être la pièce dans l'autre langue
 * (« /fr/produits/robe-lin » → « /en/products/linen-dress »). Un rayon de l'autre pays, lui, n'est pas la pièce. */
function isOtherPlace(asked: string, arrived: string): boolean {
  if (placeOf(asked) === placeOf(arrived)) return false;
  const there = steps(arrived);
  if (there.length > 0 && there.length <= 2 && there.every((step) => PLACE.test(step))) return true;
  return inPieceFolder(arrived) || there.length >= steps(asked).length;
}

/** Le numéro de l'annonce : le dernier du chemin, cinq chiffres au moins. */
function numberOf(path: string): string | null {
  return path.match(/\d{5,}/g)?.at(-1) ?? null;
}

function sameNumber(asked: string, arrived: string): boolean {
  const number = numberOf(asked);
  const there: string[] = arrived.match(/\d+/g) ?? [];
  return number !== null && there.includes(number);
}

const wordsOf = (step: string): string[] => step.replace(/\.[a-z]+$/, "").split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= 3);

/** La fiche d'une pièce qui porte presque le même nom : renommée, pas retirée. */
function isRenamed(asked: string, arrived: string): boolean {
  if (!inPieceFolder(arrived)) return false;
  const words = wordsOf(lastStep(asked));
  const there = new Set(wordsOf(lastStep(arrived)));
  return words.length > 0 && words.filter((word) => there.has(word)).length * 2 > words.length;
}

/** Où la boutique a mené : la page de la pièce, ailleurs, ou on ne sait pas (rien n'est dit, rien ne change). */
export type ShopArrival = "piece" | "elsewhere" | "unknown";

/** `asked` : le lien de la pièce ; `arrived` : l'adresse d'arrivée donnée par l'iPhone. Un autre site (service de
 * redirection, site d'un autre pays) ne dit rien. */
export function shopArrival(asked: string, arrived: string): ShopArrival {
  let from: URL;
  let to: URL;
  try {
    from = new URL(asked);
    to = new URL(arrived);
  } catch {
    return "unknown";
  }
  if (siteOf(from.hostname) !== siteOf(to.hostname)) return "unknown";
  const a = trimmedPath(from.pathname);
  const b = trimmedPath(to.pathname);
  // Un lien qui n'est que l'accueil ne désignait aucune pièce.
  if (a === "/") return "unknown";
  if (samePath(a, b) || (lastStep(a).length >= 6 && lastStep(a) === lastStep(b))) return "piece";
  if (isStop(from, to)) return "unknown";
  if (sameNumber(a, b) || isRenamed(a, b)) return "piece";
  return isOtherPlace(a, b) ? "unknown" : "elsewhere";
}
