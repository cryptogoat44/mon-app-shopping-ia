// Alertes prix et stock (lot 2, migration 0036 ; nouvelle version, 0041) : la
// logique sans écran, testée à part (tests/alertes-prix.test.ts). Imports
// relatifs : fichier testé par vitest.
//
// Règles :
// - tout est caché (cloche, interrupteur des Réglages, « Plus disponible »)
//   tant que le serveur ne dit pas exactement `available: true` (migration
//   0036 absente, ancien serveur, réponse illisible) ;
// - la cloche d'une envie n'apparaît que si le serveur la dit suivable
//   (`trackable` : même boutique, même produit reconnus) et pas déjà achetée
//   (`bought` : dans votre Vault, aucune alerte ne partirait) ;
// - « Plus disponible ? » sur une carte de résultat seulement si le serveur
//   dit que la pièce a une clé (`alertTrackable`) : jamais sur une place de
//   marché, une page de liste ou de Google sans identifiant produit ;
// - « Épuisé » est construit côté serveur mais caché ici
//   (SOLD_OUT_ALERTS_VISIBLE, décision du fondateur) ;
// - la première cloche allume aussi l'interrupteur général, après la feuille
//   d'explication des notifications (composants wish-alert-sheet.tsx) ;
// - baisse de prix : « Prévenez-moi si le prix passe sous… », pré-rempli avec
//   le dernier prix vu (le serveur le dit) ; la personne peut le baisser ;
// - « Aider les autres membres » (allumé par défaut) est un réglage à part de
//   « Alertes prix et stock » (coupé par défaut) ;
// - sur le site : les cloches se règlent, aucune notification n'y arrive.
import {
  alertCurrency,
  MAX_TARGET_PRICE,
  SOLD_OUT_ALERTS_VISIBLE,
  STOCK_STATES,
  WISH_ALERT_ERRORS,
  type KeptMatchAlert,
  type StockReportRequest,
  type StockState,
  type UpdateWishAlertRequest,
  type WishAlertKind,
  type WishAlertState,
  type WishAlertsStatus,
} from "@monapp/shared-types";
import { t } from "../i18n";
import { isAnalyticsActive, track } from "./analytics";
import { ApiError } from "./api-error";
import { formatPrice } from "./format";
import type { Locale } from "./preferences";

/** Alertes indisponibles : tout est caché. */
export const ALERTS_UNAVAILABLE: WishAlertsStatus = { available: false, enabled: false, helpOthers: true, push: false };

/** Réponse de GET /api/alerts/status (ou du `status` d'une cloche
 * enregistrée). Seul `available: true` montre les alertes ; sans elles,
 * l'interrupteur et les notifications valent « non ». « Aider les autres
 * membres » vaut « oui » sauf si le serveur dit exactement non (son défaut). */
export function readWishAlertsStatus(body: unknown): WishAlertsStatus {
  if (typeof body !== "object" || body === null) return ALERTS_UNAVAILABLE;
  const { available, enabled, helpOthers, push } = body as Record<string, unknown>;
  if (available !== true) return ALERTS_UNAVAILABLE;
  return { available: true, enabled: enabled === true, helpOthers: helpOthers !== false, push: push === true };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isStockState(value: unknown): value is StockState {
  return typeof value === "string" && (STOCK_STATES as readonly string[]).includes(value);
}

function priceOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

function currencyOrNull(value: unknown): string | null {
  return typeof value === "string" && /^[A-Z]{3}$/.test(value) ? value : null;
}

/** La cloche d'une envie telle que le serveur la renvoie, ou null si elle est
 * illisible (aucune cloche n'est alors montrée). */
export function readWishAlertState(body: unknown): WishAlertState | null {
  if (typeof body !== "object" || body === null) return null;
  const fields = body as Record<string, unknown>;
  if (typeof fields.wishlistItemId !== "string" || !UUID.test(fields.wishlistItemId)) return null;
  return {
    wishlistItemId: fields.wishlistItemId,
    trackable: fields.trackable === true,
    bought: fields.bought === true,
    priceDrop: fields.priceDrop === true,
    restock: fields.restock === true,
    soldOut: fields.soldOut === true,
    stock: isStockState(fields.stock) ? fields.stock : "unknown",
    targetPrice: priceOrNull(fields.targetPrice),
    targetCurrency: currencyOrNull(fields.targetCurrency),
    lastPrice: priceOrNull(fields.lastPrice),
    lastCurrency: currencyOrNull(fields.lastCurrency),
  };
}

/** GET /api/alerts/wishes : les cloches par envie. Une envie absente n'a
 * pas encore d'état (sa fiche le crée) : pas de cloche dans la liste. */
export function readWishAlertStates(body: unknown): Map<string, WishAlertState> {
  const states = new Map<string, WishAlertState>();
  const items = typeof body === "object" && body !== null ? (body as Record<string, unknown>).items : null;
  if (!Array.isArray(items)) return states;
  for (const item of items) {
    const state = readWishAlertState(item);
    if (state) states.set(state.wishlistItemId, state);
  }
  return states;
}

/** GET /api/searches/:id (`wishlistAlerts`) : la cloche de chaque proposition gardée d'un résultat rouvert. Un ancien
 * serveur n'en envoie pas : aucune, la ligne de l'alerte se propose comme avant. */
export function readKeptMatchAlerts(items: unknown): KeptMatchAlert[] {
  if (!Array.isArray(items)) return [];
  return items.flatMap((item: unknown) => {
    const state = readWishAlertState(item);
    const productMatchId = (item as { productMatchId?: unknown } | null)?.productMatchId;
    return state && typeof productMatchId === "string" ? [{ ...state, productMatchId }] : [];
  });
}

/** Le serveur dit les alertes indisponibles (404 « alerts_unavailable ») :
 * l'app cache tout, comme sans 0036. */
export function isAlertsUnavailable(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404 && error.body.error === WISH_ALERT_ERRORS.unavailable;
}

/** La cloche de l'envie `wishId` après une relecture ratée : celle qu'on connaît reste (jamais celle d'une autre envie) ;
 * le serveur qui dit les alertes indisponibles l'efface. */
export function alertAfterFailure(error: unknown, current: WishAlertState | null, wishId: string): WishAlertState | null {
  return current?.wishlistItemId === wishId && !isAlertsUnavailable(error) ? current : null;
}

// ---- La cloche ----

/** Les choix montrés dans la feuille de la cloche, dans l'ordre. « Épuisé »
 * seulement si la constante du fondateur le permet (faux aujourd'hui). */
export function visibleAlertKinds(soldOutVisible: boolean = SOLD_OUT_ALERTS_VISIBLE): WishAlertKind[] {
  return soldOutVisible ? ["price_drop", "restock", "sold_out"] : ["price_drop", "restock"];
}

/** Ce que la personne a coché, sorte par sorte. */
export type AlertChoice = Record<WishAlertKind, boolean>;

export function choiceOf(state: Pick<WishAlertState, "priceDrop" | "restock" | "soldOut"> | null): AlertChoice {
  return { price_drop: state?.priceDrop === true, restock: state?.restock === true, sold_out: state?.soldOut === true };
}

/** Les sortes cochées parmi celles montrées. */
export function activeKinds(choice: AlertChoice, soldOutVisible: boolean = SOLD_OUT_ALERTS_VISIBLE): WishAlertKind[] {
  return visibleAlertKinds(soldOutVisible).filter((kind) => choice[kind]);
}

/** La cloche est « allumée » : au moins une sorte montrée est cochée. */
export function bellOn(state: Pick<WishAlertState, "priceDrop" | "restock" | "soldOut"> | null, soldOutVisible: boolean = SOLD_OUT_ALERTS_VISIBLE): boolean {
  return activeKinds(choiceOf(state), soldOutVisible).length > 0;
}

/** La cloche s'affiche : alertes disponibles, pièce suivable, pas déjà
 * achetée (le serveur le dit par `bought` ; la fiche le sait aussi par
 * `inVault`, juste après « Je l'ai achetée »). */
export function bellVisible(
  status: Pick<WishAlertsStatus, "available">,
  state: Pick<WishAlertState, "trackable"> & Partial<Pick<WishAlertState, "bought">> | null | undefined,
  inVault = false
): boolean {
  return status.available && state?.trackable === true && state.bought !== true && !inVault;
}

/** Le corps de PUT /api/wishlist/:id/alerts. « Épuisé », caché, n'est jamais
 * envoyé (absent : non). `enableAlerts` : la cloche allume aussi
 * l'interrupteur général (seulement s'il est coupé et qu'une sorte est cochée).
 * `targetPrice` : le seuil de la baisse de prix, seulement s'il est coché et
 * que la personne l'a changé (absent : le serveur garde le seuil ou le
 * pré-remplit ; null : champ vidé, le dernier prix vu ou le premier qui sera vu). */
export function watchRequest(
  choice: AlertChoice,
  status: Pick<WishAlertsStatus, "enabled">,
  soldOutVisible: boolean = SOLD_OUT_ALERTS_VISIBLE,
  targetPrice?: number | null
): UpdateWishAlertRequest {
  const request: UpdateWishAlertRequest = { priceDrop: choice.price_drop, restock: choice.restock };
  if (soldOutVisible) request.soldOut = choice.sold_out;
  if (switchTurnsOn(choice, status, soldOutVisible)) request.enableAlerts = true;
  if (choice.price_drop && targetPrice !== undefined) request.targetPrice = targetPrice;
  return request;
}

// ---- Le seuil de la baisse de prix ----

/** Le seuil à montrer à l'ouverture de la feuille : celui enregistré, sinon
 * le dernier prix vu (pays et devise de la personne), sinon rien. */
export function initialTarget(state: Pick<WishAlertState, "targetPrice" | "lastPrice"> | null): number | null {
  return state?.targetPrice ?? state?.lastPrice ?? null;
}

/** Un prix saisi (« 89,90 », « 89.9 », « 120 ») en nombre, arrondi au
 * centime ; null : vide ; « invalide » : pas un prix possible. */
export function parseTargetPrice(text: string): number | null | "invalid" {
  const clean = text.replace(/[\s\u00a0\u202f]/g, "").replace(",", ".");
  if (clean === "") return null;
  if (!/^\d{1,8}(\.\d{0,2})?$/.test(clean)) return "invalid";
  const value = Math.round(Number(clean) * 100) / 100;
  return value > 0 && value <= MAX_TARGET_PRICE ? value : "invalid";
}

/** À partir de ce prix, un seuil proposé est un montant rond. */
const ROUND_TARGET_FROM = 20;

/** Un seuil proposé, depuis le dernier prix vu (la réglette, lib/price-ruler.ts) : ce prix lui-même (0 %), sinon un montant rond (au centime
 * pour un petit prix), toujours sous le prix de la boutique. */
export function discountedTarget(lastPrice: number, percent: number): number {
  if (percent === 0) return lastPrice;
  const cut = lastPrice * (1 - percent / 100);
  return lastPrice >= ROUND_TARGET_FROM ? Math.floor(cut) : Math.max(0.01, Math.floor(cut * 100) / 100);
}

/** Un seuil écrit pour le champ de saisie (« 89,9 » en français, « 89.9 » en anglais). */
export function targetPriceText(value: number | null, locale: string): string {
  if (value === null) return "";
  const text = String(Math.round(value * 100) / 100);
  return locale.startsWith("fr") ? text.replace(".", ",") : text;
}

/** Le dernier prix vu, écrit dans la langue de l'app (« 89 € »), ou null. */
function lastSeenText(state: Pick<WishAlertState, "lastPrice" | "lastCurrency"> | null, locale: Locale): string | null {
  return state && state.lastPrice !== null && state.lastCurrency ? formatPrice(state.lastPrice, state.lastCurrency, locale) : null;
}

/** L'indication sous le seuil, selon d'où vient le prix du champ : le seuil
 * enregistré (inchangé), le prix de la boutique (l'alerte part dès qu'il baisse),
 * un prix tapé par la personne, ou un champ vide (le
 * dernier prix vu servira de seuil, ou le premier prix vu s'il n'y en a pas). */
export function targetHint(
  state: Pick<WishAlertState, "targetPrice" | "lastPrice" | "lastCurrency"> | null,
  text: string,
  initialText: string,
  locale: Locale
): string | null {
  const last = lastSeenText(state, locale);
  if (text.trim() === "") return last ? t.wishAlerts.targetHintEmptyLast(last) : t.wishAlerts.targetHintNone;
  // Le prix de la boutique, enregistré ou proposé : l'alerte part dès qu'il baisse (retour du fondateur sur le build 13).
  if (state?.lastPrice != null && parseTargetPrice(text) === state.lastPrice) return t.wishAlerts.targetHintLast;
  if (text === initialText && state?.targetPrice != null) return last ? t.wishAlerts.targetHintSavedWithLast(last) : t.wishAlerts.targetHintSaved;
  return last ? `${t.wishAlerts.lastSeenPrice(last)}.` : null;
}

/** Le prix choisi par la personne (« 80 € »), quand il est sous le prix de la boutique ; null sinon : l'alerte part dès que le
 * prix baisse (components/kept-notice.tsx). */
export function ownTargetText(state: Pick<WishAlertState, "priceDrop" | "targetPrice" | "targetCurrency" | "lastPrice"> | null | undefined, locale: Locale): string | null {
  if (!state?.priceDrop || state.targetPrice === null || !state.targetCurrency || state.lastPrice === null || state.targetPrice >= state.lastPrice) return null;
  return formatPrice(state.targetPrice, state.targetCurrency, locale);
}

/** Ce que la fiche d'une envie montre de son suivi, chargé depuis le serveur
 * (la notification d'une alerte reste générique) : le dernier prix vu (pays
 * et devise de la personne) et l'état du stock, quand ils sont connus. */
export function alertDetails(state: Pick<WishAlertState, "lastPrice" | "lastCurrency" | "stock"> | null, locale: Locale): { lastPrice: string | null; stock: string | null } {
  const last = lastSeenText(state, locale);
  const stock = state?.stock === "in_stock" ? t.wishAlerts.stockAvailable : state?.stock === "sold_out" ? t.wishAlerts.stockSoldOut : null;
  return { lastPrice: last ? t.wishAlerts.lastSeenPrice(last) : null, stock };
}

/** Le symbole de la devise du seuil (« € », « £ », « $ », sinon le code). */
export function currencySymbol(currency: string | null): string {
  if (currency === "EUR") return "€";
  if (currency === "GBP") return "£";
  if (currency === "USD") return "$";
  return currency ?? "";
}

/** Enregistrer ce choix allume l'interrupteur général : une sorte cochée,
 * interrupteur coupé (première cloche, ou interrupteur coupé depuis). */
export function switchTurnsOn(choice: AlertChoice, status: Pick<WishAlertsStatus, "enabled">, soldOutVisible: boolean = SOLD_OUT_ALERTS_VISIBLE): boolean {
  return !status.enabled && activeKinds(choice, soldOutVisible).length > 0;
}

/** Le choix a changé depuis l'ouverture de la feuille. */
export function choiceChanged(before: AlertChoice, after: AlertChoice, soldOutVisible: boolean = SOLD_OUT_ALERTS_VISIBLE): boolean {
  return visibleAlertKinds(soldOutVisible).some((kind) => before[kind] !== after[kind]);
}

/** Nom d'une sorte, dans la langue de l'app. */
export function alertKindLabel(kind: WishAlertKind): string {
  return t.wishAlerts.kinds[kind];
}

/** « baisse de prix et retour en stock » : les sortes cochées, en minuscules. */
export function alertKindsText(kinds: readonly WishAlertKind[]): string {
  const names = kinds.map((kind) => t.wishAlerts.kindsInline[kind]);
  if (names.length <= 1) return names[0] ?? "";
  return t.wishAlerts.lastJoin(names.slice(0, -1).join(", "), names[names.length - 1]!);
}

/** Libellé de la cloche, lu par VoiceOver (liste et fiche). */
export function bellLabel(title: string, state: Pick<WishAlertState, "priceDrop" | "restock" | "soldOut"> | null): string {
  const kinds = activeKinds(choiceOf(state));
  return kinds.length > 0 ? t.wishAlerts.bellOnLabel(title, alertKindsText(kinds)) : t.wishAlerts.bellOffLabel(title);
}

/** Texte du bouton de la cloche sur la fiche d'une envie. */
export function bellButtonText(state: Pick<WishAlertState, "priceDrop" | "restock" | "soldOut"> | null): string {
  const kinds = activeKinds(choiceOf(state));
  return kinds.length > 0 ? t.wishAlerts.bellOn(alertKindsText(kinds)) : t.wishAlerts.bellOff;
}

/** La phrase sur les notifications, sous les choix de la cloche et sous
 * l'interrupteur des Réglages : sur le site, elles n'arrivent que sur l'app
 * iPhone. null : rien à dire. Recette dans le simulateur (retours du fondateur
 * sur le build 11, point 38, 17 décembre 2026) : plus jamais « les
 * notifications seront bientôt disponibles » quand le serveur ne les envoie pas
 * encore (Apple refuse les fonctions annoncées) ; rien n'est dit, et les lignes
 * des notifications ne paraissent que lorsqu'elles marchent vraiment
 * (alertsPushPossible ; components/message-push-setting.tsx et
 * activity-push-setting.tsx sont cachés tant que le serveur ne les propose pas). */
export function pushNote(status: Pick<WishAlertsStatus, "available" | "push">, platform: string): "iphone_only" | null {
  if (!status.available || !status.push) return null;
  return platform === "ios" ? null : "iphone_only";
}

export function pushNoteText(note: "iphone_only" | null): string | null {
  return note === "iphone_only" ? t.wishAlerts.iphoneOnly : null;
}

/** Message d'une cloche non enregistrée. */
export function watchErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.body.error === WISH_ALERT_ERRORS.notTrackable) return t.wishAlerts.notTrackable;
  if (error instanceof ApiError && error.body.error === WISH_ALERT_ERRORS.bought) return t.wishAlerts.bought;
  if (error instanceof ApiError && error.status === 429) return t.wishAlerts.tooManyChanges;
  return t.wishAlerts.saveError;
}

// ---- « Plus disponible » ----

/** Ce que « Plus disponible » signale : une proposition d'une de vos
 * recherches, ou une de vos envies. */
export type StockReportTarget = { kind: "match"; id: string; title: string } | { kind: "wish"; id: string; title: string };

/** Le corps de POST /api/alerts/stock-reports (exactement un des deux identifiants). */
export function stockReportRequest(target: StockReportTarget): StockReportRequest {
  return target.kind === "match" ? { productMatchId: target.id } : { wishlistItemId: target.id };
}

/** « Plus disponible ? » sur une proposition : alertes disponibles, vraie
 * proposition d'une recherche (jamais une pièce de démonstration), avec un
 * lien de boutique, et une pièce qui a une clé selon le serveur
 * (`alertTrackable`, décision 8 du fondateur) : jamais un lien qui ne mène à
 * rien (et qui userait la part du jour pour rien). */
export function canReportResult(status: Pick<WishAlertsStatus, "available">, piece: { real?: boolean; merchantUrl: string | null; alertTrackable?: boolean }): boolean {
  return status.available && piece.real === true && piece.alertTrackable === true && typeof piece.merchantUrl === "string" && piece.merchantUrl.length > 0;
}

/** « Plus disponible ? » sur une envie : seulement si le serveur la dit
 * suivable (même déjà achetée : la pièce peut avoir disparu depuis). */
export function canReportWish(status: Pick<WishAlertsStatus, "available">, state: Pick<WishAlertState, "trackable"> | null | undefined): boolean {
  return status.available && state?.trackable === true;
}

/** Message d'un signalement refusé. */
export function stockReportErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 429) return t.wishAlerts.reportLimit;
  if (error instanceof ApiError && error.body.error === WISH_ALERT_ERRORS.notTrackable) return t.wishAlerts.reportNotTrackable;
  if (error instanceof ApiError && error.status === 404 && !isAlertsUnavailable(error)) return t.wishAlerts.reportNotFound;
  return t.wishAlerts.reportError;
}

// ---- Disponibilité, partagée entre les écrans ----

let current: WishAlertsStatus = ALERTS_UNAVAILABLE;
const listeners = new Set<(status: WishAlertsStatus) => void>();

export function wishAlertsStatus(): WishAlertsStatus {
  return current;
}

/** Nouvel état lu sur le serveur : les écrans abonnés sont prévenus s'il change. */
export function setWishAlertsStatus(next: WishAlertsStatus): void {
  if (next.available === current.available && next.enabled === current.enabled && next.helpOthers === current.helpOthers && next.push === current.push) return;
  current = next;
  for (const listener of listeners) listener(current);
}

export function onWishAlertsStatus(listener: (status: WishAlertsStatus) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Les alertes gardent cet appareil sur le serveur : disponibles et
 * interrupteur allumé (le choix de l'appareil est vu dans push-state.ts). */
export function alertsKeepDevice(status: WishAlertsStatus): boolean {
  return status.available && status.enabled;
}

// ---- « Baisse de prix » dans l'app (Parcours 3) ----
// Décision A1 du fondateur : tant que les notifications ne partent pas, la
// baisse se voit dans l'app (grille des Envies, fiche d'une Envie), même
// interrupteur « Alertes prix et stock » coupé (il ne commande que l'envoi
// des alertes). Aucune requête de plus : la cloche est déjà lue
// (GET /api/alerts/wishes, GET /api/wishlist/:id/alerts).

/** En centimes : des prix comparés sans erreur d'arrondi. */
function cents(value: number): number {
  return Math.round(value * 100);
}

/** « Baisse de prix » : alertes disponibles ; cloche « Baisse de prix »
 * allumée ; pièce ni achetée (`bought`, ou `inVault` sur la fiche) ni
 * épuisée ; dernier prix vu et seuil connus, dans la même devise ; dernier
 * prix sous le seuil ; et, si le prix au moment de garder (`priceMin` de
 * l'Envie) est connu dans cette devise, sous ce prix aussi : un seuil remonté
 * au-dessus du prix ne montre pas de fausse baisse. La devise de l'Envie se
 * lit avec alertCurrency : un symbole (« € »), ou « EUR » mis d'office par le
 * serveur. `country` : pays de la recherche (un « $ » seul n'est le dollar
 * américain que pour les États-Unis). */
export function priceDropNow(
  status: Pick<WishAlertsStatus, "available">,
  state: Pick<WishAlertState, "priceDrop" | "bought" | "stock" | "targetPrice" | "targetCurrency" | "lastPrice" | "lastCurrency"> | null | undefined,
  wish: { priceFrom: number | null; currency: string | null },
  options: { country: string; inVault?: boolean }
): boolean {
  if (!status.available || !state || state.priceDrop !== true || state.bought || options.inVault === true || state.stock === "sold_out") return false;
  const { lastPrice, lastCurrency, targetPrice, targetCurrency } = state;
  if (lastPrice === null || targetPrice === null || !lastCurrency || lastCurrency !== targetCurrency) return false;
  if (cents(lastPrice) >= cents(targetPrice)) return false;
  const keptCurrency = alertCurrency(wish.currency, options.country);
  return wish.priceFrom === null || keptCurrency !== lastCurrency || cents(lastPrice) < cents(wish.priceFrom);
}

/** Les Envies de la liste qui montrent « Baisse de prix », avec le dernier
 * prix vu écrit dans la langue de l'app (« 89 € »). */
export function priceDropPrices(
  items: readonly { id: string; priceFrom: number | null; currency: string | null }[],
  states: ReadonlyMap<string, WishAlertState>,
  status: Pick<WishAlertsStatus, "available">,
  country: string,
  locale: Locale
): Map<string, string> {
  const drops = new Map<string, string>();
  for (const item of items) {
    const state = states.get(item.id);
    if (!state || state.lastPrice === null || !state.lastCurrency || !priceDropNow(status, state, item, { country })) continue;
    drops.set(item.id, formatPrice(state.lastPrice, state.lastCurrency, locale));
  }
  return drops;
}

let priceDropsTracked = false;
/** Le nombre de « Baisse de prix » vu pendant que la collecte était coupée
 * (accord pas encore lu), à envoyer quand elle s'active ; 0 : rien. */
let priceDropsPending = 0;

/** « price_drop_shown » : la grille des Envies montre au moins une « Baisse
 * de prix ». Une fois au plus tant que l'app reste ouverte et que le même
 * compte est connecté (mémoire de l'app, rien sur l'appareil) ; `count` :
 * combien. Compté comme envoyé seulement si la collecte est active (accord
 * lu) : sans accord, rien ne part et le nombre est gardé en mémoire
 * (sendPendingPriceDrops l'envoie dès que la collecte s'active). */
export function trackPriceDropsShown(count: number): void {
  if (count > 0 && !priceDropsTracked && !isAnalyticsActive()) priceDropsPending = count;
  if (count <= 0 || priceDropsTracked || !isAnalyticsActive()) return;
  priceDropsTracked = true;
  priceDropsPending = 0;
  track("price_drop_shown", { count });
}

/** Accord lu (components/analytics-session.tsx, juste après avoir allumé la
 * collecte) : la grille montrait déjà des « Baisse de prix » avant, et ne
 * rappellera pas trackPriceDropsShown tant que leur nombre ne change pas.
 * Rien sans collecte active, rien si l'événement est déjà parti. */
export function sendPendingPriceDrops(): void {
  if (priceDropsPending > 0) trackPriceDropsShown(priceDropsPending);
}

/** Déconnexion ou autre compte (components/analytics-session.tsx) : le
 * compte suivant peut envoyer le sien, et le nombre en attente du compte
 * précédent n'est jamais envoyé sous un autre compte. */
export function forgetPriceDropsShown(): void {
  priceDropsTracked = false;
  priceDropsPending = 0;
}

/** Tests seulement : comme une app rouverte. */
export function resetPriceDropsShownForTests(): void {
  forgetPriceDropsShown();
}
