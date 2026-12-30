import { Platform } from "react-native";
import * as WebBrowser from "expo-web-browser";
import type { MerchantLinkContext, OfferMark } from "@monapp/shared-types";
import { trackProductMatchClick } from "./api";
import { track } from "./analytics";
import type { ClickPlacement } from "./price-first";
import { isWebUrl } from "./web-url";
import { afterForeignScreen } from "./foreign-screen";
import { goneListings } from "./gone-listings-store";
import { shopArrival } from "./shop-arrival";
import { shopBrowser } from "./shop-browser";
import { askBeforeShop, rewardQuestion } from "./rewards";

const DEBOUNCE_MS = 2000;

const lastOpenedAt = new Map<string, number>();

function isDebounced(key: string): boolean {
  const last = lastOpenedAt.get(key);
  return last !== undefined && Date.now() - last < DEBOUNCE_MS;
}

// Suivi du clic envoyé en arrière-plan, jamais attendu avant d'ouvrir le
// lien marchand : un souci de suivi (réseau, pas de session, timeout...) ne
// doit jamais retarder ni bloquer l'accès au marchand.
function trackClickInBackground(matchId: string, context: MerchantLinkContext): void {
  trackProductMatchClick(matchId, context).catch(() => {});
}

export interface OpenMerchantLinkOptions {
  /** L'id du `product_match` réel, pour enregistrer le clic en arrière-plan
   * — absent pour une pièce de démonstration, auquel cas
   * aucun suivi n'est tenté. */
  matchId?: string | null;
  /** Le lien à ouvrir : l'URL affiliée si elle est connue (déjà renvoyée
   * avec les résultats de recherche), sinon l'URL marchande brute. Toujours
   * résolue à l'avance — plus aucun aller-retour serveur n'est attendu au
   * moment du clic. */
  url: string;
  /** Depuis quel écran le lien est ouvert. */
  context: MerchantLinkContext;
  /** Quand `url` est affiliée : le lien de la pièce chez la boutique. L'adresse d'arrivée lui est comparée (l'annonce
   * est-elle encore en ligne ?), et c'est sous ce lien que la réponse est gardée : un lien affilié change chaque mois.
   * Il n'est jamais ouvert à la place de `url`. */
  pieceUrl?: string | null;
  /** Écran Résultat seulement (prix d'abord) : rang d'origine et place
   * affichée de la proposition, ajoutés aux statistiques d'usage du clic. Le
   * clic enregistré par le serveur, lui, reste celui de la proposition
   * (matchId), donc de son rang d'origine. */
  placement?: ClickPlacement;
  /** Écran Résultat seulement (mesure du parcours) : la mention de l'offre
   * (« Boutique officielle de la marque »…, « none » sans mention), ajoutée
   * aux statistiques d'usage du clic ; absente ailleurs (aucune offre). */
  mark?: OfferMark | "none";
}

/** `blocked` est vrai si le navigateur a malgré tout bloqué l'ouverture (web
 * uniquement — ne peut jamais arriver sur mobile natif). L'appelant doit alors
 * proposer un lien cliquable de secours vers `url` : toujours un lien déjà
 * vérifié ici (isWebUrl), jamais un autre.
 * `openedAt` : absent quand la boutique s'ouvre au toucher. Après la question des récompenses, l'instant où elle s'est ouverte ; null :
 * elle ne s'est pas ouverte (l'écran a été quitté). Le temps passé dans la boutique se compte de là (lib/purchase-question.ts).
 * `partner` : les récompenses viennent d'être activées, et la boutique s'est ouverte par son lien affilié. */
export type OpenMerchantLinkResult = { blocked: false; openedAt?: number | null; partner?: true } | { blocked: true; url: string };

const NOT_BLOCKED: OpenMerchantLinkResult = { blocked: false };

/**
 * Logique web : ouvre le lien marchand immédiatement et de façon
 * synchrone — dans le même tick que le clic, sans aucun `await` avant
 * `window.open`, pour rester dans le geste utilisateur et ne jamais être
 * traité comme un pop-up indésirable par le navigateur.
 *
 * Volontairement SANS le mot-clé "noopener" dans les fonctionnalités de
 * `window.open` : les navigateurs (Chrome, Firefox) renvoient `null` dès
 * que "noopener" est utilisé, que l'ouverture soit bloquée ou non — il
 * devient alors impossible de distinguer un vrai blocage d'une ouverture
 * réussie. C'est ce qui cassait la version précédente de ce correctif
 * (l'onglet ouvert restait bloqué sur about:blank, impossible à piloter).
 * À la place : on récupère la vraie référence, puis on neutralise nous-
 * mêmes `win.opener` (protection anti-tabnabbing équivalente à "noopener",
 * pratique standard bien antérieure à ce mot-clé) — la valeur de retour
 * redevient alors un signal fiable de blocage.
 * Exportée séparément (plutôt que de lire `Platform.OS` ici) pour pouvoir
 * être testée sans dépendre de `react-native` — d'où la même vérification
 * du lien qu'à l'entrée d'openMerchantLink.
 */
export function openMerchantLinkWeb({ matchId, url, context }: OpenMerchantLinkOptions): OpenMerchantLinkResult {
  if (typeof window === "undefined" || !isWebUrl(url)) return NOT_BLOCKED;

  const win = window.open(url, "_blank");
  if (matchId) trackClickInBackground(matchId, context);

  if (!win) return { blocked: true, url };

  try {
    win.opener = null;
  } catch {
    // Best-effort : certains navigateurs interdisent l'écriture directe,
    // sans que ça remette en cause l'ouverture elle-même.
  }

  return NOT_BLOCKED;
}

/** iPhone : l'écran Safari d'iOS, par notre module (modules/shop-browser), le même que celui d'expo-web-browser ; sans lui
 * (build d'avant, Expo Go), par expo-web-browser, comme avant. */
async function openMerchantLinkNative({ matchId, url, context, pieceUrl }: OpenMerchantLinkOptions): Promise<void> {
  if (matchId) trackClickInBackground(matchId, context);
  if (!shopBrowser) {
    await afterForeignScreen(WebBrowser.openBrowserAsync(url));
    return;
  }
  const visit = await afterForeignScreen(shopBrowser.open(url));
  // Une envie à soi : ce qu'on vient d'apprendre reste sur ce téléphone (lib/gone-listings.ts).
  const own = context === "wishlist" || context === "price_alert";
  // Chargée sans être renvoyée : l'annonce est là. Fermée avant d'avoir chargé, ou arrivée douteuse : rien n'est appris.
  const arrival = visit.redirectedTo ? shopArrival(pieceUrl ?? url, visit.redirectedTo) : visit.loaded ? "piece" : "unknown";
  if (arrival !== "unknown") goneListings.note(pieceUrl ?? url, arrival === "elsewhere", own);
}

/** La boutique s'ouvre. Site : `window.open` part avant tout `await`, dans le geste de l'appelant. */
async function openShop(options: OpenMerchantLinkOptions): Promise<OpenMerchantLinkResult> {
  if (Platform.OS === "web") return openMerchantLinkWeb(options);

  await openMerchantLinkNative(options);
  return NOT_BLOCKED;
}

/**
 * Point de passage unique pour ouvrir un lien marchand, où qu'il soit
 * affiché dans l'app (résultat de recherche, pièces similaires, Vault,
 * Envies, publication, alerte de prix...) — aucune ouverture de lien
 * marchand ne doit contourner cette fonction.
 *
 * Avant tout le reste, sur le web comme sur iPhone : un lien qui n'est pas
 * une adresse web ordinaire (isWebUrl : javascript:, data:…) n'ouvre rien,
 * n'enregistre aucun clic, ne compte dans aucune statistique et ne donne
 * aucun lien de secours. Aucun message : le bouton ne fait simplement rien.
 *
 * Devant une boutique partenaire, la question des récompenses peut passer
 * avant (lib/rewards.ts) : la boutique s'ouvre alors depuis la réponse,
 * quelle qu'elle soit, et le clic n'est compté qu'une fois.
 */
export async function openMerchantLink(options: OpenMerchantLinkOptions): Promise<OpenMerchantLinkResult> {
  if (!isWebUrl(options.url)) return NOT_BLOCKED;
  // La question est à l'écran (ou y arrive) : c'est elle qui ouvrira la boutique.
  if (rewardQuestion()) return NOT_BLOCKED;
  const debounceKey = options.matchId ?? options.url;
  if (isDebounced(debounceKey)) return NOT_BLOCKED;
  lastOpenedAt.set(debounceKey, Date.now());
  track("merchant_link_opened", { context: options.context, ...options.placement, ...(options.mark ? { mark: options.mark } : {}) });

  return new Promise((resolve) => {
    let asked = false;
    const open = (url: string) => {
      const openedAt = Date.now();
      lastOpenedAt.set(debounceKey, openedAt);
      // Après « Activer », `url` est le lien affilié : la pièce reste celle du lien touché.
      const shop = openShop({ ...options, url, pieceUrl: options.pieceUrl ?? options.url });
      resolve(asked ? shop.then((result) => (result.blocked ? result : { ...result, openedAt, ...(url !== options.url ? { partner: true as const } : {}) })) : shop);
    };
    asked = askBeforeShop({ url: options.url, matchId: options.matchId ?? null, open, cancel: () => resolve({ blocked: false, openedAt: null }) });
    if (!asked) open(options.url);
  });
}
