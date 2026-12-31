import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { LEGAL_DOCUMENT_VERSIONS, MERCHANT_LINK_CONTEXTS, SOLD_OUT_ALERTS_VISIBLE, type WishAlertState } from "@monapp/shared-types";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { setActiveLocale } from "../src/i18n";
import { privacyPolicy } from "../src/legal/confidentialite";
import { privacyPolicyEn } from "../src/legal/confidentialite.en";
import { ApiError } from "../src/lib/api-error";
import {
  ALERTS_UNAVAILABLE,
  activeKinds,
  alertDetails,
  alertKindsText,
  alertsKeepDevice,
  bellButtonText,
  bellLabel,
  bellOn,
  bellVisible,
  canReportResult,
  canReportWish,
  choiceChanged,
  choiceOf,
  currencySymbol,
  discountedTarget,
  initialTarget,
  ownTargetText,
  isAlertsUnavailable,
  onWishAlertsStatus,
  parseTargetPrice,
  pushNote,
  pushNoteText,
  readWishAlertState,
  readWishAlertStates,
  readWishAlertsStatus,
  setWishAlertsStatus,
  stockReportErrorMessage,
  stockReportRequest,
  switchTurnsOn,
  targetHint,
  targetPriceText,
  visibleAlertKinds,
  watchErrorMessage,
  watchRequest,
  wishAlertsStatus,
} from "../src/lib/wish-alerts";
import {
  FROM_ALERT,
  alertsPushOn,
  alertsPushPossible,
  alertsPushStep,
  conversationHref,
  deviceRegistration,
  notificationHref,
  notificationTarget,
  pushDecisionKey,
  setOpenConversation,
  shouldShowBanner,
  type AlertsPushContext,
} from "../src/lib/push-state";
import { WISHLIST_SEGMENT } from "../src/lib/wishlist-link";

// Lot 2 — alertes prix et stock, côté app. La logique sans écran
// (lib/wish-alerts.ts, lib/push-state.ts), puis les écrans lus comme du texte
// (pas de rendu de composants ici, vitest.config.ts) : la cloche et sa
// feuille, la première cloche qui allume l'interrupteur après l'explication
// des notifications, « Épuisé » caché, « Plus disponible » avec
// confirmation, la notification touchée qui ouvre l'envie, l'appareil gardé
// tant que les messages OU les alertes sont allumés, tout caché sans les
// alertes sur le serveur, les textes FR/EN et la politique de confidentialité.

const ROOT = join(__dirname, "../src");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const body = (source: string, from: string, to: string) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}
const sources = files(ROOT).map((path) => ({ name: relative(ROOT, path), text: readFileSync(path, "utf8") }));
const using = (pattern: RegExp) => sources.filter((file) => pattern.test(file.text)).map((file) => file.name).sort();

const WISH = "a0000000-0000-4000-8000-000000000001";
const ON = { available: true, enabled: true, helpOthers: true, push: true };
const state = (overrides: Partial<WishAlertState> = {}): WishAlertState => ({
  wishlistItemId: WISH,
  trackable: true,
  bought: false,
  priceDrop: false,
  restock: false,
  soldOut: false,
  stock: "unknown",
  targetPrice: null,
  targetCurrency: null,
  lastPrice: null,
  lastCurrency: null,
  ...overrides,
});
const apiError = (status: number, error: string) => new ApiError(status, { error, message: "Message du serveur" });

const sheet = read("components/wish-alert-sheet.tsx");
const stockSheet = read("components/stock-report-sheet.tsx");
const setting = read("components/wish-alerts-setting.tsx");
const offer = read("components/push-offer-sheet.tsx");
const envie = read("app/(app)/envie.tsx");
const panel = read("components/wishlist-panel.tsx");
const result = read("app/(app)/spot/result.tsx");
const card = read("components/proposal-card.tsx");
const push = read("lib/push.ts");
const api = read("lib/api.ts");

afterEach(() => {
  setActiveLocale("fr");
  setWishAlertsStatus(ALERTS_UNAVAILABLE);
});

describe("tout est caché sans les alertes sur le serveur (migration 0036 absente)", () => {
  it("seul `available: true` montre les alertes ; sinon interrupteur et notifications valent « non »", () => {
    expect(readWishAlertsStatus({ available: true, enabled: true, helpOthers: true, push: true })).toEqual(ON);
    expect(readWishAlertsStatus({ available: true })).toEqual({ available: true, enabled: false, helpOthers: true, push: false });
    // « Aider les autres membres » : allumé sauf si le serveur dit exactement non.
    expect(readWishAlertsStatus({ available: true, helpOthers: false }).helpOthers).toBe(false);
    expect(readWishAlertsStatus({ available: true, helpOthers: "non" }).helpOthers).toBe(true);
    for (const body of [null, undefined, "oui", {}, { available: "true", enabled: true, push: true }, { available: false, enabled: true, push: true }]) {
      expect(readWishAlertsStatus(body)).toEqual(ALERTS_UNAVAILABLE);
    }
  });

  it("ni cloche ni « Plus disponible » sans les alertes, même pour une pièce reconnue", () => {
    const real = { real: true, merchantUrl: "https://boutique.example/veste", alertTrackable: true };
    expect(bellVisible(ALERTS_UNAVAILABLE, state())).toBe(false);
    expect(canReportWish(ALERTS_UNAVAILABLE, state())).toBe(false);
    expect(canReportResult(ALERTS_UNAVAILABLE, real)).toBe(false);
    expect(bellVisible(ON, state())).toBe(true);
    expect(canReportResult(ON, real)).toBe(true);
  });

  it("le serveur répond « alerts_unavailable » : l'état partagé passe à « indisponible »", () => {
    expect(isAlertsUnavailable(apiError(404, "alerts_unavailable"))).toBe(true);
    expect(isAlertsUnavailable(apiError(404, "wishlist_item_not_found"))).toBe(false);
    expect(isAlertsUnavailable(new TypeError("réseau"))).toBe(false);
    const forget = body(api, "function forgetAlertsOn(", "/** Les réglages des alertes");
    expect(forget).toContain("if (isAlertsUnavailable(e)) setWishAlertsStatus(ALERTS_UNAVAILABLE);");
    // Chaque route des alertes (sauf l'état, toujours 200) passe par là.
    expect(api.match(/return forgetAlertsOn\(e\);/g)?.length).toBe(4);
    expect(api).toContain("    forgetAlertsOn(e);\n");
  });

  it("l'état est partagé entre les écrans, qui ne sont prévenus que s'il change", () => {
    const seen: boolean[] = [];
    const stop = onWishAlertsStatus((status) => seen.push(status.enabled));
    setWishAlertsStatus(ON);
    setWishAlertsStatus({ ...ON });
    setWishAlertsStatus({ ...ON, enabled: false });
    stop();
    setWishAlertsStatus(ON);
    expect(seen).toEqual([true, false]);
    expect(wishAlertsStatus()).toEqual(ON);
  });

  it("les écrans ne montrent rien sans `available` (cloche, feuilles, interrupteur, « Plus disponible »)", () => {
    // Lot « fidélité aux maquettes » : la cloche dans sa moitié de rangée, toujours sous la même condition.
    // Charte d'homogénéité (R7, 16 décembre 2026) : une case de la rangée d'actions sous la pièce, même condition.
    expect(envie).toMatch(/\{bellVisible\(alerts, alertState, item\.inVault\) \? <WishAlertButton /);
    expect(envie).toContain("{canReportWish(alerts, alertState) ? (");
    expect(envie).toContain("{alerts.available ? (");
    // Fluidité (30 décembre 2026) : la même lecture, sortie du `try` de l'écran pour que le compilateur React sache le lire.
    expect(envie).toContain("return status.available ? await fetchWishAlert(id) : null;");
    expect(envie).toContain("setAlertState(await readAlert(id));");
    // Vitesse (31 décembre 2026) : la case est un composant à part (WishCell), qui reçoit `available` et sa cloche : même condition.
    expect(panel).toContain("alertsAvailable={alerts.available}");
    expect(panel).toContain("const bell = bellVisible({ available: alertsAvailable }, alertState);");
    expect(panel).toContain("{bell ? <WishAlertBell ");
    expect(panel).toContain("{alerts.available ? (\n        <WishAlertSheet");
    expect(panel).toContain("(status.available ? fetchWishAlertStates() : new Map<string, WishAlertState>())");
    expect(result).toMatch(/\{canReportResult\(alerts, piece\) \? \(\s*<View style=\{styles\.quietLinks\}>\s*<StockReportLink/);
    expect(result).toContain("if (!piece || !canReportResult(alerts, piece)) return;");
    expect(result).toContain("{alerts.available ? <StockReportSheet");
    expect(setting).toContain("if (!status.available) return null;");
  });
});

describe("la cloche et sa feuille", () => {
  it("une cloche seulement sur une envie que le serveur reconnaît ; liste : pas de cloche sans état", () => {
    expect(bellVisible(ON, state({ trackable: false }))).toBe(false);
    expect(bellVisible(ON, undefined)).toBe(false);
    expect(bellVisible(ON, null)).toBe(false);
    const states = readWishAlertStates({ items: [state({ priceDrop: true }), { wishlistItemId: "pas-un-id" }, null] });
    expect([...states.keys()]).toEqual([WISH]);
    expect(states.get(WISH)?.priceDrop).toBe(true);
    expect(readWishAlertStates({ items: "rien" }).size).toBe(0);
    expect(readWishAlertState({ wishlistItemId: WISH, trackable: "oui", stock: "vendu" })).toEqual(state({ trackable: false }));
  });

  it("l'état de stock en direct (décision du fondateur) : lu tel quel s'il est connu, « unknown » sinon ; rien d'autre n'est gardé", () => {
    expect(readWishAlertState({ ...state(), stock: "sold_out", lastPrice: 79, lastCurrency: "EUR" })).toEqual(state({ stock: "sold_out", lastPrice: 79, lastCurrency: "EUR" }));
    expect(readWishAlertState({ ...state(), stock: "in_stock" })?.stock).toBe("in_stock");
    expect(Object.keys(readWishAlertState({ ...state(), searcher: "x" })!).sort()).toEqual([
      "bought",
      "lastCurrency",
      "lastPrice",
      "priceDrop",
      "restock",
      "soldOut",
      "stock",
      "targetCurrency",
      "targetPrice",
      "trackable",
      "wishlistItemId",
    ]);
    // Un seuil ou un prix illisible : aucun.
    expect(readWishAlertState({ ...state(), targetPrice: "89", targetCurrency: "€", lastPrice: -1 })).toEqual(state());
  });

  it("pièce déjà achetée (dans votre Vault) : pas de cloche — aucune alerte ne partirait ; « Plus disponible ? » reste possible", () => {
    expect(bellVisible(ON, state({ bought: true }))).toBe(false);
    expect(bellVisible(ON, state(), true)).toBe(false);
    expect(bellVisible(ON, state(), false)).toBe(true);
    expect(canReportWish(ON, state({ bought: true }))).toBe(true);
    expect(readWishAlertState({ ...state(), bought: true })?.bought).toBe(true);
    expect(readWishAlertState({ ...state(), bought: "oui" })?.bought).toBe(false);
    // La fiche le sait tout de suite après « Je l'ai achetée » (inVault), la liste par le serveur (bought).
    expect(envie).toContain("bellVisible(alerts, alertState, item.inVault)");
    expect(panel).toContain("leftAlert={alertStates.get(left!.id) ?? null}");
    expect(panel).toContain("rightAlert={right ? (alertStates.get(right.id) ?? null) : null}");
    expect(panel).toContain("const bell = bellVisible({ available: alertsAvailable }, alertState);");
    expect(watchErrorMessage(apiError(422, "alert_wish_bought"))).toBe(fr.wishAlerts.bought);
  });

  it("« Baisse de prix » et « Retour en stock » ; « Épuisé » reste caché (décision du fondateur)", () => {
    expect(SOLD_OUT_ALERTS_VISIBLE).toBe(false);
    expect(visibleAlertKinds()).toEqual(["price_drop", "restock"]);
    expect(visibleAlertKinds(true)).toEqual(["price_drop", "restock", "sold_out"]);
    // Un « Épuisé » coché (impossible depuis l'app) n'allume pas la cloche, et n'est jamais envoyé.
    expect(bellOn(state({ soldOut: true }))).toBe(false);
    expect(bellOn(state({ soldOut: true }), true)).toBe(true);
    expect(watchRequest(choiceOf(state({ priceDrop: true, soldOut: true })), ON)).toEqual({ priceDrop: true, restock: false });
    expect(watchRequest(choiceOf(state({ priceDrop: true, soldOut: true })), ON, true)).toEqual({ priceDrop: true, restock: false, soldOut: true });
    expect(activeKinds(choiceOf(state({ restock: true, soldOut: true })))).toEqual(["restock"]);
    // La feuille ne montre que les sortes permises, jamais « Épuisé » en dur.
    expect(sheet).toContain("{visibleAlertKinds().map((kind) => (");
    expect(sheet).not.toMatch(/sold_out|soldOut|t\.wishAlerts\.kinds\.sold/);
  });

  it("chaque choix a son interrupteur nommé (VoiceOver), la cloche dit ce qu'elle suit", () => {
    expect(sheet).toContain("accessibilityLabel={alertKindLabel(kind)}");
    expect(sheet).toContain("accessibilityHint={t.wishAlerts.kindHints[kind]}");
    expect(sheet.match(/accessibilityLabel=\{bellLabel\(title, state\)\}/g)?.length).toBe(2);
    // Charte (croquis 27) : le titre de la feuille commune, un en-tête pour VoiceOver (components/sheet.tsx).
    expect(sheet).toContain("title={choosing ? t.wishAlerts.sheetTitle : undefined}");
    expect(read("components/sheet.tsx")).toContain('accessibilityRole="header"');
    expect(bellLabel("Veste en daim", null)).toBe("Créer une alerte pour Veste en daim");
    expect(bellLabel("Veste en daim", state({ priceDrop: true, restock: true }))).toBe(
      "Alerte activée pour Veste en daim : baisse de prix et retour en stock. Toucher pour la modifier"
    );
    expect(bellButtonText(state({ restock: true }))).toBe("Alerte\u00a0: retour en stock");
    expect(bellButtonText(null)).toBe("Créer une alerte");
  });

  it("une cloche sur la fiche et sur chaque envie des listes (Envies et vos collections), zone à part", () => {
    // Lot « fidélité aux maquettes » : posée à côté de « Je l'ai achetée », la moitié de la rangée.
    // Charte d'homogénéité (R7, croquis 10) : une case de la rangée d'actions sous la pièce.
    expect(envie).toContain("<WishAlertButton title={item.title} state={alertState} covered={alertSheet || purchase.question !== null} onPress={() => setAlertSheet(true)} />");
    expect(envie).toContain("<WishAlertSheet wish={{ id: item.id, title: item.title }} state={alertState} visible={alertSheet}");
    // Liste : la même grille sert à « Toutes » et aux collections (getCollectionWishlist).
    expect(panel).toContain("selectedKey ? getCollectionWishlist(selectedKey, cursor) : getWishlist(cursor)");
    // Vitesse (31 décembre 2026) : la case est le composant mémorisé WishCell ; son geste ouvre la même feuille.
    const cardJsx = panel.slice(panel.indexOf("const WishCell = memo("), panel.indexOf("<MerchantLinkButton", panel.indexOf("const WishCell = memo(")));
    expect(cardJsx.indexOf("</Pressable>")).toBeGreaterThan(-1);
    expect(cardJsx.indexOf("<WishAlertBell")).toBeGreaterThan(cardJsx.indexOf("</Pressable>"));
    // Nouveau look (version 8) : un rond de 32 au coin de la photo, 44 points sous le doigt, qui ouvre la feuille de l'alerte.
    expect(cardJsx).toContain("onPress={() => gestures.alert(item)} />");
    expect(panel).toContain("alert: (item) => setAlertTarget(item),");
    expect(sheet).toContain('bellZone: { position: "absolute", top: 2, right: 2, width: size.touchTarget, height: size.touchTarget,');
    // Le rond lui-même, partagé avec les cases de « Récemment spottées » (29 décembre 2026).
    expect(sheet).toContain("<BellMark on={on} />");
    expect(readFileSync(join(__dirname, "../src/components/bell-mark.tsx"), "utf8")).toContain("bell: { width: 32, height: 32,");
    expect(panel).toContain("onSaved={(saved) => setAlertStates((current) => new Map(current).set(saved.wishlistItemId, saved))}");
  });

  it("« Enregistrer » seulement si le choix change (ou si l'enregistrer allume l'interrupteur)", () => {
    const off = choiceOf(null);
    expect(choiceChanged(off, { ...off, price_drop: true })).toBe(true);
    expect(choiceChanged(off, { ...off, sold_out: true })).toBe(false);
    expect(sheet).toContain("const canSave = !saving && !targetInvalid && (choiceChanged(initial.current, choice) || turnsOn || targetChanged);");
  });

  it("erreurs : pièce non reconnue, trop de changements, ou réseau", () => {
    expect(watchErrorMessage(apiError(422, "alert_not_trackable"))).toBe(fr.wishAlerts.notTrackable);
    expect(watchErrorMessage(apiError(429, "wish_alert_write_limit"))).toBe(fr.wishAlerts.tooManyChanges);
    expect(watchErrorMessage(new TypeError("réseau"))).toBe(fr.wishAlerts.saveError);
  });
});

describe("la première cloche allume l'interrupteur, après l'explication des notifications", () => {
  const context = (overrides: Partial<AlertsPushContext> = {}): AlertsPushContext => ({ platform: "ios", status: ON, supported: true, ...overrides });

  it("une sorte cochée, interrupteur coupé : la cloche allume aussi l'interrupteur (enableAlerts)", () => {
    const priceDrop = { ...choiceOf(null), price_drop: true };
    expect(switchTurnsOn(priceDrop, { enabled: false })).toBe(true);
    expect(watchRequest(priceDrop, { enabled: false })).toEqual({ priceDrop: true, restock: false, enableAlerts: true });
    // Interrupteur déjà allumé, ou cloche retirée : l'interrupteur ne bouge pas.
    expect(watchRequest(priceDrop, { enabled: true })).toEqual({ priceDrop: true, restock: false });
    expect(watchRequest(choiceOf(null), { enabled: false })).toEqual({ priceDrop: false, restock: false });
    expect(switchTurnsOn({ ...choiceOf(null), sold_out: true }, { enabled: false })).toBe(false);
  });

  it("sur l'iPhone : l'explication si la personne n'a encore rien répondu pour les alertes", () => {
    expect(alertsPushStep(context(), { messages: null, alerts: null }, "undetermined")).toBe("offer");
    expect(alertsPushStep(context(), { messages: "off", alerts: null }, "granted")).toBe("offer");
    // Déjà d'accord POUR LES ALERTES : rien à demander, l'appareil les reçoit.
    expect(alertsPushStep(context(), { messages: null, alerts: "on" }, "granted")).toBe("adopt");
    // Messages acceptés : leur accord ne vaut pas pour les alertes, l'explication des alertes d'abord.
    expect(alertsPushStep(context(), { messages: "on", alerts: null }, "granted")).toBe("offer");
    // « Plus tard » déjà répondu, iOS les refuse, site, notifications coupées sur le serveur, build sans module.
    expect(alertsPushStep(context(), { messages: null, alerts: "off" }, "undetermined")).toBe("none");
    expect(alertsPushStep(context(), { messages: null, alerts: null }, "denied")).toBe("none");
    expect(alertsPushStep(context({ platform: "web" }), { messages: null, alerts: null }, "undetermined")).toBe("none");
    expect(alertsPushStep(context({ status: { ...ON, push: false } }), { messages: null, alerts: null }, "undetermined")).toBe("none");
    expect(alertsPushStep(context({ supported: false }), { messages: null, alerts: null }, "undetermined")).toBe("none");
    expect(alertsPushPossible(context({ status: { available: false, push: true } }))).toBe(false);
  });

  it("un seul enregistrement à la fois : pendant qu'il part, ni « Plus tard », ni « Activer », ni fermeture (l'accord donné n'est jamais défait)", () => {
    const send = body(sheet, "async function send()", "const dismiss");
    expect(send).toContain("if (!wish || sending.current) return;\n    sending.current = true;");
    expect(send).toContain("sending.current = false;\n      setSaving(false);");
    // Fermer (fond, geste de retour) pendant l'enregistrement : ignoré, même sur l'explication.
    expect(sheet).toContain('const dismiss = () => (saving ? undefined : step === "push" ? offer.dismiss() : onClose());');
    expect(sheet).toContain('<PushOfferPanel kind="alerts" offer={offer} saving={saving} />');
    // Les boutons de l'explication restent désactivés tant que la cloche s'enregistre.
    expect(offer).toContain("const busy = offer.busy || saving;");
    expect(body(offer, "export function PushOfferPanel(", "const styles")).toContain("onPress={later} disabled={busy}");
  });

  it("la feuille de la cloche : l'explication d'abord (seconde étape), puis l'alerte est enregistrée quelle que soit la réponse", () => {
    const save = body(sheet, "async function save()", "async function send()");
    expect(save).toContain("if (switchTurnsOn(choice, status) && userId) {");
    expect(save).toContain('if (next === "offer") {\n        setStep("push");\n        return;');
    expect(save).toContain('if (next === "adopt") await savePushDecision(userId, "on", "alerts")');
    expect(save.indexOf('setStep("push")')).toBeLessThan(save.indexOf("await send();"));
    // « Activer » ou « Plus tard » de la seconde étape : l'alerte part ensuite, interrupteur compris.
    expect(sheet).toContain('const offer = usePushOfferAnswer("alerts", () => void send(), step === "push");');
    expect(sheet).toContain('<PushOfferPanel kind="alerts" offer={offer} saving={saving} />');
    const send = body(sheet, "async function send()", "const dismiss");
    expect(send).toContain("const request = watchRequest(choice, status, undefined, changedTarget);");
    expect(send).toContain("await updateWishAlert(wish.id, request);");
    expect(send).toContain("if (request.enableAlerts && userId) syncPushDevice(userId).catch(() => {});");
  });

  it("la même explication que pour les messages, avec ses textes à elle ; seul « Activer » demande à iOS", () => {
    expect(offer).toContain('const title = kind === "alerts" ? t.wishAlerts.pushOfferTitle : t.push.offerTitle;');
    expect(offer).toContain('const body = kind === "alerts" ? t.wishAlerts.pushOfferBody : t.push.offerBody;');
    expect(offer).toContain("{texts.title}");
    expect(offer).toContain("<Text style={styles.body}>{texts.body}</Text>");
    // enablePush n'est appelée que par la feuille (et les interrupteurs des messages et de l'activité), jamais par la cloche ni les Réglages des alertes.
    expect(using(/\benablePush\(/)).toEqual([
      "components/activity-push-setting.tsx",
      "components/message-push-setting.tsx",
      "components/push-offer-sheet.tsx",
      "lib/push.ts",
      "lib/push.web.ts",
    ]);
    expect(sheet).not.toContain("requestPermissionsAsync");
    expect(setting).not.toContain("requestPermissionsAsync");
  });

  it("dans les Réglages : allumer passe aussi par l'explication, l'interrupteur s'allume après la réponse", () => {
    const toggle = body(setting, "async function toggle(", "if (!status.available) return null;");
    expect(toggle).toContain('if (next === "offer") {\n        setExplaining("enable");\n        return;');
    expect(toggle).toContain("await apply(on);");
    expect(setting).toContain('if (reason === "enable") void apply(true);');
    expect(setting).toContain('<PushOfferSheet\n        kind="alerts"');
    // Nouveau look (version 6) : la ligne commune de Réglages donne ce nom à l'interrupteur (VoiceOver).
    expect(setting).toContain("switchLabel={t.wishAlerts.settingSwitchLabel}");
    expect(read("components/settings-rows.tsx")).toContain("<Switch accessibilityLabel={props.switchLabel ?? props.title} value={on}");
    const apply = body(setting, "async function apply(", "async function toggle(");
    expect(apply).toContain("await updateWishAlertsSettings(enabled);");
    expect(apply).toContain("await syncPushDevice(userId)");
  });

  it("« Alertes prix et stock » dans les Réglages, sous les notifications de messages", () => {
    const settings = read("app/(app)/settings.tsx");
    expect(settings.indexOf("<WishAlertsSetting />")).toBeGreaterThan(settings.indexOf("<MessagePushSetting />"));
  });
});

describe("notifications coupées sur le serveur, et le site", () => {
  // Recette dans le simulateur (retours du fondateur sur le build 11, point 38) : Apple refuse les fonctions annoncées ;
  // plus jamais « les notifications seront bientôt disponibles » : rien n'est dit tant qu'elles ne marchent pas.
  it("notifications pas encore envoyées par le serveur : rien n'est annoncé (refusé : « bientôt disponibles »)", () => {
    expect(pushNote({ available: true, push: false }, "ios")).toBeNull();
    expect(pushNote({ available: true, push: false }, "web")).toBeNull();
    expect(pushNoteText(null)).toBeNull();
    for (const catalog of [JSON.stringify(fr), JSON.stringify(en)]) {
      expect(catalog).not.toMatch(/bientôt disponible|available soon|pushSoon/i);
    }
    expect(pushNote({ available: true, push: true }, "ios")).toBeNull();
    expect(pushNote({ available: false, push: false }, "ios")).toBeNull();
    expect(sheet).toContain("const note = pushNoteText(pushNote(status, Platform.OS));");
    expect(setting).toContain("const note = pushNoteText(pushNote(status, Platform.OS));");
  });

  it("le site : les cloches et l'interrupteur se règlent, les notifications n'arrivent que sur l'iPhone", () => {
    expect(pushNote({ available: true, push: true }, "web")).toBe("iphone_only");
    expect(pushNoteText("iphone_only")).toBe(fr.wishAlerts.iphoneOnly);
    // Aucune explication des notifications ni appel à iOS hors de l'iPhone.
    expect(body(sheet, "async function pushStepNow()", "async function save()")).toContain('if (!userId || Platform.OS !== "ios") return "none";');
    expect(read("lib/push.web.ts")).toContain("export async function syncPushDevice(): Promise<void> {}");
    // La cloche n'est jamais cachée sur le site.
    expect(sheet).not.toMatch(/Platform\.OS === "web"/);
    expect(panel).not.toMatch(/Platform\.OS/);
  });
});

describe("« Plus disponible », avec une confirmation", () => {
  it("le lien n'envoie rien : il ouvre la confirmation ; seul « Oui, plus disponible » signale", () => {
    expect(using(/\breportStockGone\(/)).toEqual(["components/stock-report-sheet.tsx", "lib/api.ts"]);
    // Charte d'homogénéité (R3, 16 décembre 2026) : la confirmation est l'alerte au centre commune (lib/confirm.ts) :
    // « Annuler » ne signale rien, seul le bouton de l'action (« Oui, plus disponible ») appelle confirm().
    const confirm = body(stockSheet, "async function confirm(current: StockReportTarget)", "useEffect(");
    expect(confirm).toContain("await reportStockGone(stockReportRequest(current));");
    expect(stockSheet).toContain("confirmDestructive({");
    expect(stockSheet).toContain("confirmLabel: t.wishAlerts.reportConfirm,");
    expect(stockSheet).toContain("onConfirm: () => void confirm(target),");
    expect(stockSheet).toContain("onCancel: onClose,");
    expect(stockSheet).toContain("accessibilityLabel={t.wishAlerts.reportLinkLabel(pieceName)}");
    // Les écrans retiennent seulement la pièce visée.
    expect(body(result, "function handleStockReport()", "/** Voie B (lot c)")).toContain('setStockReport({ kind: "match", id: piece.id, title: pieceTitle(piece.name) });');
    expect(envie).toContain('setStockReport({ kind: "wish", id: item.id, title: item.title })');
  });

  it("exactement un identifiant part : la proposition, ou l'envie", () => {
    expect(stockReportRequest({ kind: "match", id: "m1", title: "Veste" })).toEqual({ productMatchId: "m1" });
    expect(stockReportRequest({ kind: "wish", id: WISH, title: "Veste" })).toEqual({ wishlistItemId: WISH });
  });

  it("seulement sur une pièce qui a une clé selon le serveur (décision 8) : jamais une place de marché, une page de liste ou de Google sans identifiant", () => {
    // Le serveur le dit pour chaque proposition (alertTrackable) ; absent (ancien serveur, Amazon…) : pas de lien.
    expect(canReportResult(ON, { real: true, merchantUrl: "https://www.amazon.fr/dp/B000123" })).toBe(false);
    expect(canReportResult(ON, { real: true, merchantUrl: "https://boutique.example/veste", alertTrackable: false })).toBe(false);
    expect(canReportResult(ON, { real: true, merchantUrl: "https://boutique.example/veste", alertTrackable: true })).toBe(true);
    expect(read("lib/spot-result.ts")).toContain("...(match.alertTrackable === true ? { alertTrackable: true } : {}),");
  });

  it("seulement de vraies propositions avec un lien ; retours du build 2 : sur la grande carte seulement, plus sur les sections ni la liste triée", () => {
    expect(canReportResult(ON, { real: false, merchantUrl: "https://boutique.example/veste", alertTrackable: true })).toBe(false);
    expect(canReportResult(ON, { merchantUrl: "https://boutique.example/veste", alertTrackable: true })).toBe(false);
    expect(canReportResult(ON, { real: true, merchantUrl: null, alertTrackable: true })).toBe(false);
    expect(canReportResult(ON, { real: true, merchantUrl: "", alertTrackable: true })).toBe(false);
    // Permis : la grande carte, une seule fois dans l'écran.
    expect(result.match(/<StockReportLink/g)?.length).toBe(1);
    expect(result).toContain("onPress={handleStockReport}");
    // Refusé : plus rien passé aux cartes ni aux lignes.
    expect(result).not.toContain("stockFrom");
    expect(result).not.toContain("stockAction=");
    expect(result).not.toContain("onReportGone=");
    for (const path of ["components/result-complement.tsx", "components/price-sorted-list.tsx"]) {
      expect(read(path), path).not.toContain("stockAction");
      expect(read(path), path).not.toContain("onReportGone");
    }
  });

  it("retours du build 2 : la carte n'a plus « Plus disponible ? », mais garde « Voir chez … » hors de la zone qui met en grand (retours du build 5 : plus de ligne de liste triée, une seule carte)", () => {
    expect(card).not.toContain("StockReportLink");
    expect(card).not.toContain("onReportGone");
    expect(card).not.toContain('variant === "row"');
    const grid = card.slice(card.indexOf("return (\n    <View style={column === undefined ? styles.card"), card.indexOf("export function CheapestBadge"));
    expect(grid.indexOf("<ShopLink")).toBeGreaterThan(grid.indexOf("</Pressable>"));
  });

  it("sur la fiche d'une envie : seulement si le serveur la reconnaît", () => {
    expect(canReportWish(ON, state({ trackable: false }))).toBe(false);
    expect(canReportWish(ON, state())).toBe(true);
    expect(envie).toContain("<StockReportSheet target={stockReport} onClose={() => setStockReport(null)} onReported={() => void loadAlert()} />");
  });

  it("refus : limite du jour, pièce non reconnue, introuvable, ou réseau", () => {
    expect(stockReportErrorMessage(apiError(429, "stock_report_limit"))).toBe(fr.wishAlerts.reportLimit);
    expect(stockReportErrorMessage(apiError(429, "rate_limited"))).toBe(fr.wishAlerts.reportLimit);
    expect(stockReportErrorMessage(apiError(422, "alert_not_trackable"))).toBe(fr.wishAlerts.reportNotTrackable);
    expect(stockReportErrorMessage(apiError(404, "product_match_not_found"))).toBe(fr.wishAlerts.reportNotFound);
    expect(stockReportErrorMessage(new TypeError("réseau"))).toBe(fr.wishAlerts.reportError);
  });
});

describe("une alerte touchée ouvre l'envie", () => {
  it("nouvelle version (0041) : les données d'une alerte ne sont QUE l'envie ({ wishlistItemId }) ; une alerte groupée n'a aucune donnée et ouvre vos Envies", () => {
    expect(notificationTarget({ wishlistItemId: WISH })).toEqual({ kind: "wish", id: WISH });
    expect(notificationTarget({})).toEqual({ kind: "wishes" });
    expect(notificationTarget(null)).toEqual({ kind: "wishes" });
    expect(notificationTarget(undefined)).toEqual({ kind: "wishes" });
    for (const data of [
      { wishlistItemId: "../reglages" },
      { wishlistItemId: 12 },
      // Rien d'autre que l'envie : une donnée en plus (sorte, titre, prix…), et rien ne s'ouvre.
      { kind: "wish_alert", wishlistItemId: WISH },
      { wishlistItemId: WISH, title: "Veste" },
      { autre: "x" },
      "texte",
      [WISH],
    ]) {
      expect(notificationTarget(data), JSON.stringify(data)).toBeNull();
    }
  });

  it("une notification de message n'est jamais prise pour une alerte (elle porte toujours `conversationId`, lue en premier)", () => {
    const conversation = "c0000000-0000-4000-8000-000000000001";
    expect(notificationTarget({ conversationId: conversation })).toEqual({ kind: "conversation", id: conversation });
    expect(notificationHref({ kind: "conversation", id: conversation })).toEqual(conversationHref(conversation));
    // Un identifiant de conversation illisible : rien ne s'ouvre (jamais vos Envies à sa place).
    expect(notificationTarget({ conversationId: "pas-un-id" })).toBeNull();
    expect(notificationTarget({ conversationId: conversation, wishlistItemId: WISH })).toEqual({ kind: "conversation", id: conversation });
    // La bannière d'une conversation à l'écran reste cachée ; celle d'une alerte s'affiche.
    setOpenConversation(conversation);
    expect(shouldShowBanner({ conversationId: conversation })).toBe(false);
    expect(shouldShowBanner({ wishlistItemId: WISH })).toBe(true);
    expect(shouldShowBanner({})).toBe(true);
    setOpenConversation(null);
  });

  it("la fiche de l'envie (clic vers la boutique compté « price_alert »), ou l'onglet Envies du Profil", () => {
    expect(notificationHref({ kind: "wish", id: WISH })).toEqual({ pathname: "/envie", params: { id: WISH, from: FROM_ALERT } });
    expect(notificationHref({ kind: "wishes" })).toEqual({ pathname: "/profile", params: { segment: WISHLIST_SEGMENT } });
    expect(MERCHANT_LINK_CONTEXTS).toContain("price_alert");
    expect(envie).toContain("const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();");
    expect(envie).toContain('context={from === FROM_ALERT ? "price_alert" : "wishlist"}');
  });

  it("branché là où les notifications touchées sont déjà routées ; bannière app ouverte pour une alerte", () => {
    // Nouveau look (version 9) : l'animation du logo à l'ouverture s'arrête d'abord.
    // 30 décembre 2026 : un achat confirmé est demandé tout de suite (tests/achat-confirme.test.ts).
    expect(read("lib/use-push-notifications.ts")).toContain("listenToNotifications((target) => {\n      skipOpening();\n      if (target.kind === \"purchases\") lookForPurchases();\n      router.push(notificationHref(target));\n    }, lookForPurchases)");
    expect(push).toContain("const target = notificationTarget(response.notification.request.content.data);");
    expect(push).toContain("if (target && firstTimeHandled(response.notification.request.identifier)) open(target);");
    expect(shouldShowBanner({ wishlistItemId: WISH })).toBe(true);
  });
});

describe("l'appareil reste enregistré tant que les messages OU les alertes sont allumés", () => {
  it("messages allumés : gardé, avec les messages ; seulement les alertes : gardé, sans les messages", () => {
    expect(deviceRegistration({ messages: "on", alerts: null }, false)).toEqual({ keep: true, messages: true, alerts: false });
    expect(deviceRegistration({ messages: "on", alerts: "on" }, true)).toEqual({ keep: true, messages: true, alerts: true });
    expect(deviceRegistration({ messages: "off", alerts: "on" }, true)).toEqual({ keep: true, messages: false, alerts: true });
    // « Plus tard » pour les alertes, messages acceptés : gardé pour les messages, JAMAIS pour les alertes.
    expect(deviceRegistration({ messages: "on", alerts: "off" }, true)).toEqual({ keep: true, messages: true, alerts: false });
    // Alertes acceptées mais interrupteur coupé (ou alertes indisponibles) : oublié.
    expect(deviceRegistration({ messages: "off", alerts: "on" }, false)).toEqual({ keep: false, messages: false, alerts: true });
    expect(deviceRegistration({ messages: null, alerts: null }, true)).toEqual({ keep: false, messages: false, alerts: false });
    expect(alertsKeepDevice(ON)).toBe(true);
    expect(alertsKeepDevice({ ...ON, enabled: false })).toBe(false);
    expect(alertsKeepDevice({ available: false, enabled: true, helpOthers: true, push: true })).toBe(false);
  });

  it("une réponse par sorte et par compte ; celle des messages garde sa clé d'avant", () => {
    expect(pushDecisionKey("u1")).toBe("spotto.push-decision.u1");
    expect(pushDecisionKey("u1", "messages")).toBe("spotto.push-decision.u1");
    expect(pushDecisionKey("u1", "alerts")).toBe("spotto.alerts-push-decision.u1");
    expect(alertsPushOn({ messages: null, alerts: "on" }, "granted")).toBe(true);
    // Les messages acceptés ne font jamais recevoir les alertes (« Plus tard » respecté).
    expect(alertsPushOn({ messages: "on", alerts: null }, "granted")).toBe(false);
    expect(alertsPushOn({ messages: "on", alerts: "off" }, "granted")).toBe(false);
    expect(alertsPushOn({ messages: null, alerts: "on" }, "denied")).toBe(false);
    expect(alertsPushOn({ messages: "off", alerts: "off" }, "granted")).toBe(false);
  });

  it("couper les messages, alertes allumées : réenregistré avec `messages: false` (oublié si ça échoue) ; sinon oublié", () => {
    const disable = body(push, "export async function disablePush(", "/** Réenregistre l'appareil");
    expect(disable).toContain('await savePushDecision(userId, "off", kind);');
    expect(disable).toContain("if (!registration.keep) return forgetPushToken();");
    expect(disable).toContain("await registerAgain(registration);");
    expect(disable).toContain("} catch {\n    await forgetPushToken();");
    // Le jeton part toujours avec `messages` ET `alerts` (contrat du serveur, migration 0036), et
    // (lot « découverte », migration 0051) les quatre réponses de l'activité.
    expect(push).toContain('await registerPushToken(data, "ios", kinds.messages, kinds.alerts, activity);');
    expect(api).toContain("const payload: RegisterPushTokenRequest = { token, platform, messages, alerts, ...activity };");
    // Accepter une sorte ne rallume jamais l'autre si elle est coupée.
    const enable = body(push, "export async function enablePush(", "/** « Plus tard »");
    expect(enable).toContain('messages: kind === "messages" || messagesDecision === "on",');
    expect(enable).toContain('alerts: kind === "alerts" || alertsDecision === "on",');
  });

  it("l'interrupteur des alertes change : l'appareil suit, sans jamais rien demander à iOS", () => {
    const sync = body(push, "export async function syncPushDevice(", "/** À l'ouverture");
    expect(sync).toContain("if (!registration.keep) return forgetPushToken();");
    expect(sync).toContain("await refreshPushToken(userId);");
    expect(sync).not.toContain("requestPermissionsAsync");
    // À l'ouverture : rafraîchi pour les messages OU les alertes.
    const hook = read("lib/use-push-notifications.ts");
    expect(hook).toContain("const alertsPush = alerts.available && alerts.enabled && alerts.push;");
    expect(hook).toContain("(!messagesPush && !alertsPush && !activityOn)) return;");
    // La déconnexion oublie toujours l'appareil (inchangé).
    expect(read("lib/auth-context.tsx")).toContain("await forgetPushToken().catch(() => {});");
  });
});

describe("textes en français et en anglais", () => {
  it("les mots du fondateur, en vouvoyant", () => {
    expect(fr.wishAlerts.kinds.price_drop).toBe("Baisse de prix");
    expect(fr.wishAlerts.kinds.restock).toBe("Retour en stock");
    expect(fr.wishAlerts.settingTitle).toBe("Alertes prix et stock");
    expect(fr.wishAlerts.reportLink).toBe("Plus disponible ?");
    expect(en.wishAlerts.kinds.price_drop).toBe("Price drop");
    expect(en.wishAlerts.kinds.restock).toBe("Back in stock");
    expect(en.wishAlerts.settingTitle).toBe("Price and stock alerts");
    expect(en.wishAlerts.reportLink).toBe("No longer available?");
    const french = JSON.stringify(fr.wishAlerts);
    expect(french).toContain("vous");
    expect(french).not.toMatch(/(?<!\p{L})(tu|ton|ta|tes|toi|te)(?!\p{L})/iu);
    // Jamais qui a cherché ni qui suit la pièce.
    expect(fr.wishAlerts.sheetIntro).toContain("Personne ne sait qui l'a cherchée, ni qui la suit.");
    expect(fr.wishAlerts.reportBody).toContain("Personne ne saura que c'est vous.");
    // Nouvelle version (0041) : un signalement seul ne change que vos envies ; celles des
    // autres une fois la pièce signalée par trois membres d'affilée.
    expect(fr.wishAlerts.reportBody).toContain("une fois que trois membres l'ont signalée d'affilée");
    expect(en.wishAlerts.reportBody).toContain("once three members have reported it in a row");
    // Un achat ne sert plus aux alertes des autres : plus jamais promis.
    expect(fr.wishAlerts.sheetIntro).not.toMatch(/achat/);
    expect(en.wishAlerts.sheetIntro).not.toMatch(/purchase/);
    // La notification ne dit ni la pièce, ni la boutique, ni le prix.
    expect(fr.wishAlerts.pushOfferBody).toContain("Elle ne dit ni la pièce, ni la boutique, ni le prix");
    expect(en.wishAlerts.pushOfferBody).toContain("It doesn't show the piece, the shop or the price");
    for (const text of [fr.wishAlerts.reportBody, en.wishAlerts.reportBody]) expect(text).not.toMatch(/reviendra|comes back/);
  });

  it("les libellés composés suivent la langue de l'app", () => {
    expect(alertKindsText(["price_drop", "restock"])).toBe("baisse de prix et retour en stock");
    setActiveLocale("en");
    expect(alertKindsText(["price_drop", "restock"])).toBe("price drop and back in stock");
    expect(alertKindsText(["restock"])).toBe("back in stock");
    expect(bellLabel("Suede jacket", state({ priceDrop: true }))).toBe("Alert on for Suede jacket: price drop. Tap to change it");
    expect(bellButtonText(null)).toBe("Create an alert");
  });

  it("aucun texte en dur : écrans et composants passent par t.wishAlerts", () => {
    for (const [name, source] of [
      ["wish-alert-sheet", sheet],
      ["stock-report-sheet", stockSheet],
      ["wish-alerts-setting", setting],
    ] as const) {
      expect(source, name).toMatch(/t\.wishAlerts\./);
    }
  });
});

describe("nouvelle version (0041) : le seuil de la baisse de prix", () => {
  it("pré-rempli avec le seuil enregistré, sinon le dernier prix vu ; vide sans prix connu", () => {
    expect(initialTarget(state({ targetPrice: 80, lastPrice: 120 }))).toBe(80);
    expect(initialTarget(state({ lastPrice: 120 }))).toBe(120);
    expect(initialTarget(state())).toBeNull();
    expect(initialTarget(null)).toBeNull();
    expect(targetPriceText(89.9, "fr")).toBe("89,9");
    expect(targetPriceText(89.9, "en")).toBe("89.9");
    expect(targetPriceText(null, "fr")).toBe("");
    expect(currencySymbol("EUR")).toBe("€");
    expect(currencySymbol("GBP")).toBe("£");
    expect(currencySymbol("CHF")).toBe("CHF");
  });

  it("un prix saisi : virgule ou point, au centime ; vide : aucun ; sinon invalide", () => {
    expect(parseTargetPrice("89,90")).toBe(89.9);
    expect(parseTargetPrice(" 89.9 ")).toBe(89.9);
    expect(parseTargetPrice("120")).toBe(120);
    expect(parseTargetPrice("1 200,5")).toBe(1200.5);
    expect(parseTargetPrice("")).toBeNull();
    for (const text of ["0", "0,00", "-5", "abc", "12,345", "1e3", "89,9€", "999999999"]) expect(parseTargetPrice(text), text).toBe("invalid");
  });

  it("le seuil part seulement si « Baisse de prix » est cochée et que la personne l'a changé (null : champ vidé)", () => {
    const priceDrop = choiceOf(state({ priceDrop: true }));
    expect(watchRequest(priceDrop, ON, false, 80)).toEqual({ priceDrop: true, restock: false, targetPrice: 80 });
    expect(watchRequest(priceDrop, ON, false, null)).toEqual({ priceDrop: true, restock: false, targetPrice: null });
    expect(watchRequest(priceDrop, ON)).toEqual({ priceDrop: true, restock: false });
    expect(watchRequest(choiceOf(state({ restock: true })), ON, false, 80)).toEqual({ priceDrop: false, restock: true });
  });

  it("la feuille montre « Prévenez-moi si le prix passe sous [ ] € » sous « Baisse de prix », clavier décimal, nommé pour VoiceOver", () => {
    expect(fr.wishAlerts.targetLabel).toBe("Prévenez-moi si le prix passe sous");
    expect(en.wishAlerts.targetLabel).toBe("Notify me if the price drops below");
    // Nouveau look (version 6) : juste sous l'interrupteur « Baisse de prix » qu'il règle, avant « Retour en stock ».
    expect(sheet).toContain(') : kind === "price_drop" && choice.price_drop && targetFieldShown ? (');
    expect(sheet).toMatch(/<Text style=\{styles\.targetLabel\}[^>]*>\s*\{t\.wishAlerts\.targetLabel\}/);
    expect(sheet).toContain('keyboardType="decimal-pad"');
    // Charte (R8) : le champ commun, dont le libellé est aussi le nom lu par VoiceOver (components/text-field.tsx).
    expect(sheet).toMatch(/<TextField\s+label=\{t\.wishAlerts\.targetFieldLabel\(currencySymbol\(targetCurrency\)\)\}/);
    expect(read("components/text-field.tsx")).toContain("accessibilityLabel={label}");
    expect(sheet).toContain("const changedTarget = targetFieldShown && targetText !== initialTargetText.current && target !== \"invalid\" ? target : undefined;");
  });
});

// Retour du build 15 (point 10 ; croquis validé le 28 décembre 2026) : la réglette remplace les trois choix tout prêts du
// build 13 et le clavier, dès que le prix de la boutique est connu (ses prix : tests/alerte-page.test.ts).
describe("le seuil dans la feuille de la cloche", () => {
  it("un seuil proposé : un montant rond, au centime pour un petit prix, jamais au-dessus du prix de la boutique", () => {
    expect([0, 10, 20].map((percent) => discountedTarget(89.9, percent))).toEqual([89.9, 80, 71]);
    expect([0, 10, 20].map((percent) => discountedTarget(9.99, percent))).toEqual([9.99, 8.99, 7.99]);
    expect(discountedTarget(0.01, 20)).toBe(0.01);
  });

  it("le prix de la boutique connu : la réglette, la même que dans la page ; sinon le champ, avec son clavier", () => {
    expect(sheet).toContain("{kind === \"price_drop\" && choice.price_drop && targetFieldShown && lastPrice !== null && targetCurrency !== null ? (");
    expect(sheet).toContain("<PriceChoice shopPrice={lastPrice} currency={targetCurrency} prices={rulerPrices(lastPrice, state?.targetPrice)} value={chosenTarget ?? lastPrice} onChange={(price) => editTarget(targetPriceText(price, locale))} disabled={saving} />");
    expect(sheet.indexOf("<PriceChoice")).toBeLessThan(sheet.indexOf("<TextField"));
    expect(sheet).not.toContain("TARGET_DISCOUNTS");
  });

  it("sous la grande carte : le prix choisi est écrit seulement s'il est sous le prix de la boutique", () => {
    const own = (text: string | null) => (text ?? "").replace(/[\u00a0\u202f]/g, " ");
    expect(own(ownTargetText(state({ priceDrop: true, targetPrice: 80, targetCurrency: "EUR", lastPrice: 89.9, lastCurrency: "EUR" }), "fr"))).toBe("80 €");
    expect(ownTargetText(state({ priceDrop: true, targetPrice: 89.9, targetCurrency: "EUR", lastPrice: 89.9, lastCurrency: "EUR" }), "fr")).toBeNull();
    expect(ownTargetText(state({ priceDrop: false, targetPrice: 80, targetCurrency: "EUR", lastPrice: 89.9, lastCurrency: "EUR" }), "fr")).toBeNull();
    expect(ownTargetText(undefined, "fr")).toBeNull();
  });
});

describe("revue (0041) : la fiche dit ce qui a changé, la feuille dit d'où vient le prix, le clavier se ferme", () => {
  /** Espaces insécables d'Intl ramenées à des espaces. */
  const plain = (text: string | null) => (text ?? "").replace(/[\u00a0\u202f]/g, " ");

  it("fiche d'une envie : « Dernier prix vu : 89,90 € » et l'état du stock, seulement quand ils sont connus (FR et EN)", () => {
    expect(alertDetails(state({ lastPrice: 89.9, lastCurrency: "EUR", stock: "sold_out" }), "fr").stock).toBe("Épuisée");
    expect(plain(alertDetails(state({ lastPrice: 89.9, lastCurrency: "EUR" }), "fr").lastPrice)).toBe("Dernier prix vu : 89,90 €");
    expect(alertDetails(state({ stock: "in_stock" }), "fr")).toEqual({ lastPrice: null, stock: "Disponible" });
    expect(alertDetails(state(), "fr")).toEqual({ lastPrice: null, stock: null });
    expect(alertDetails(null, "fr")).toEqual({ lastPrice: null, stock: null });
    setActiveLocale("en");
    expect(plain(alertDetails(state({ lastPrice: 120, lastCurrency: "GBP", stock: "in_stock" }), "en").lastPrice)).toBe("Last price seen: £120");
    expect(alertDetails(state({ stock: "sold_out" }), "en").stock).toBe("Sold out");
  });

  it("la fiche affiche ces lignes depuis l'état de la cloche qu'elle charge déjà (la notification reste générique)", () => {
    expect(envie).toContain("const details = alertDetails(alertState, getActiveLocale());");
    expect(envie).toContain('testID="dernier-prix-vu"');
    expect(envie).toContain('testID="etat-du-stock"');
    // Fluidité (30 décembre 2026) : la même lecture, sortie du `try` de l'écran pour que le compilateur React sache le lire.
    expect(envie).toContain("return status.available ? await fetchWishAlert(id) : null;");
    expect(envie).toContain("setAlertState(await readAlert(id));");
  });

  it("indication sous le seuil : seuil enregistré, pré-rempli par le dernier prix vu, tapé par la personne, ou champ vide", () => {
    const saved = state({ targetPrice: 120, lastPrice: 89, lastCurrency: "EUR" });
    expect(plain(targetHint(saved, "120", "120", "fr"))).toBe("Votre seuil enregistré. Dernier prix vu : 89 €.");
    expect(targetHint(state({ targetPrice: 120 }), "120", "120", "fr")).toBe("Votre seuil enregistré.");
    const prefilled = state({ lastPrice: 89, lastCurrency: "EUR" });
    // Retour du fondateur sur le build 13 : le prix de la boutique dit ce qu'il veut dire, enregistré ou seulement proposé.
    expect(targetHint(prefilled, "89", "89", "fr")).toBe("C'est le prix de la boutique : l'alerte part dès qu'il baisse.");
    expect(targetHint(state({ targetPrice: 89, lastPrice: 89, lastCurrency: "EUR" }), "89", "89", "fr")).toBe("C'est le prix de la boutique : l'alerte part dès qu'il baisse.");
    // Tapé par la personne : jamais « pré-rempli ».
    expect(plain(targetHint(prefilled, "75", "89", "fr"))).toBe("Dernier prix vu : 89 €.");
    expect(targetHint(state(), "75", "", "fr")).toBeNull();
    // Champ vide : le dernier prix vu servira de seuil s'il est connu, sinon le premier prix vu.
    expect(plain(targetHint(prefilled, "", "89", "fr"))).toBe("Sans prix indiqué, le dernier prix vu (89 €) servira de seuil.");
    expect(targetHint(state(), "", "", "fr")).toBe("Sans prix indiqué, le premier prix vu servira de seuil.");
    setActiveLocale("en");
    expect(plain(targetHint(saved, "120", "120", "en"))).toBe("Your saved threshold. Last price seen: €89.");
    for (const text of [fr.wishAlerts.targetHintSaved, fr.wishAlerts.targetHintNoCountry, fr.wishAlerts.lastSeenPrice("89 €")]) expect(text).not.toMatch(/[Pp]ré-rempli/);
    expect(sheet).toContain("const hint = targetHint(state, targetText, initialTargetText.current, locale);");
    expect(sheet).not.toContain("targetText === \"\" ? t.wishAlerts.targetHintNone : t.wishAlerts.targetHintLast");
  });

  it("devise inconnue (aucun pays pris en charge) : pas de champ, mais une indication honnête sous « Baisse de prix »", () => {
    expect(fr.wishAlerts.targetHintNoCountry).toBe("Le premier prix vu en France, au Royaume-Uni, en Suisse ou aux États-Unis servira de seuil ; vous pourrez ensuite le baisser.");
    expect(en.wishAlerts.targetHintNoCountry).toContain("The first price seen in France, the UK, Switzerland or the US");
    expect(sheet).toMatch(/\) : kind === "price_drop" && choice\.price_drop \? \(\s*<Text style=\{styles\.optionHint\}>\{t\.wishAlerts\.targetHintNoCountry\}<\/Text>/);
  });

  it("iPhone : le pavé numérique se ferme (« OK » / « Done ») et la feuille remonte au-dessus du clavier, comme l'écran de connexion", () => {
    expect(sheet).toContain('returnKeyType="done"');
    expect(sheet).toContain("inputAccessoryViewButtonLabel={t.wishAlerts.keyboardDone}");
    expect(sheet).toContain("onSubmitEditing={() => Keyboard.dismiss()}");
    // Build 11 (troisième vague, 15 décembre 2026) : la feuille partagée (components/sheet.tsx) monte au-dessus du
    // clavier quand on le lui demande (avoidKeyboard) ; « Enregistrer » est dedans.
    // Charte (croquis 27) : le titre et « Enregistrer » (footer) passés à la feuille commune.
    expect(sheet).toMatch(/<Sheet\s+visible=\{visible\}\s+onClose=\{dismiss\}\s+dismissible=\{!saving\}\s+closeViaVisible\s+avoidKeyboard\s+style=\{styles\.sheet\}/);
    expect(sheet.indexOf("<Sheet visible")).toBeLessThan(sheet.indexOf('testID="enregistrer-alerte"'));
    expect(sheet.indexOf("</Sheet>")).toBeGreaterThan(sheet.indexOf('testID="enregistrer-alerte"'));
    const shared = read("components/sheet.tsx");
    // Retour du build 14 (« Nouvelle collection » : le clavier couvrait la feuille) : la feuille mesure elle-même la place du clavier.
    expect(shared).toContain("const keyboardSpace = useKeyboardSpace(avoidKeyboard && shown, windowHeight);");
    expect(shared).toContain('<View style={[styles.dock, { paddingTop: insets.top, paddingBottom: keyboardSpace }]} pointerEvents="box-none">');
    expect(fr.wishAlerts.keyboardDone).toBe("OK");
    expect(en.wishAlerts.keyboardDone).toBe("Done");
  });
});

describe("nouvelle version (0041) : « Aider les autres membres »", () => {
  it("un réglage à part, sous « Alertes prix et stock », allumé par défaut, avec ses textes FR et EN", () => {
    expect(fr.wishAlerts.helpOthersTitle).toBe("Aider les autres membres");
    expect(fr.wishAlerts.helpOthersOn).toBe("Vos recherches et vos signalements « Plus disponible » aident, sans votre nom, les alertes des autres membres.");
    expect(en.wishAlerts.helpOthersTitle).toBe("Help other members");
    expect(en.wishAlerts.helpOthersOn).toBe("Your searches and your “No longer available” reports help other members' alerts, without your name.");
    expect(fr.wishAlerts.helpOthersOff).toContain("ne servent qu'à vos propres envies");
    expect(ALERTS_UNAVAILABLE.helpOthers).toBe(true);
    // Une ligne sous « Alertes prix et stock » (là où la politique de confidentialité l'annonce), avec son propre interrupteur, son propre enregistrement, et
    // la phrase qui dit ce qu'il fait toujours écrite dessous (il est allumé par défaut).
    const help = body(setting, "export function HelpOthersSetting()", "testID=\"interrupteur-aider-membres\"");
    expect(help).toContain("if (!status.available) return null;");
    expect(help).toContain("switchValue={status.helpOthers}");
    expect(help).toContain("await updateWishAlertsSettings({ helpOthers: on });");
    expect(help).toContain("switchLabel={t.wishAlerts.helpOthersSwitchLabel}");
    expect(help).toContain("footnote={status.helpOthers ? t.wishAlerts.helpOthersOn : t.wishAlerts.helpOthersOff}");
    const settings = read("app/(app)/settings.tsx");
    expect(settings.slice(settings.lastIndexOf("<SettingsGroup", settings.indexOf("<HelpOthersSetting />")), settings.indexOf("<HelpOthersSetting />"))).toContain("label={t.settings.notificationsTitle}");
    expect(api).toContain('const payload: UpdateWishAlertsSettingsRequest = typeof choice === "boolean" ? { enabled: choice } : choice;');
  });

  it("l'état partagé suit ce réglage (les écrans sont prévenus quand il change)", () => {
    const seen: boolean[] = [];
    const stop = onWishAlertsStatus((status) => seen.push(status.helpOthers));
    setWishAlertsStatus(ON);
    setWishAlertsStatus({ ...ON, helpOthers: false });
    stop();
    expect(seen).toEqual([true, false]);
  });
});

describe("politique de confidentialité et App Privacy (brouillons « à vérifier »)", () => {
  const all = (doc: typeof privacyPolicy) => doc.sections.flatMap((s) => [s.title, ...s.blocks.flat()]).join("\n");
  const section = (doc: typeof privacyPolicy, title: string) => {
    const found = doc.sections.find((s) => s.title === title);
    expect(found, title).toBeDefined();
    return found!.blocks.flat().join("\n");
  };

  // Lot politique du 2026-11-15 : la nouvelle version des alertes (0040,
  // 0041) a sa section, d'après docs/alertes-v2/changements-confidentialite.md.
  // Les phrases de l'ancienne version devenues fausses ont disparu.
  // Prix la nuit (30 décembre 2026, NIGHT_PRICE_CHECK_ENABLED) : dit au conditionnel, en français et en anglais.
  it("permis : la page de la boutique relue la nuit, ce que la boutique voit, robots, devise, silence de 22 h à 9 h ; refusé : un texte de l'app qui ne parle que des recherches des membres", () => {
    const frSection = section(privacyPolicy, "Alertes prix et stock");
    for (const sentence of ["Selon un réglage de notre serveur, il peut aussi relire lui-même, une fois par nuit au plus, la page publique de la boutique d'une Envie dont la cloche est allumée", "rien sur vous, ni sur qui suit la pièce", "Les pages qu'une boutique ferme aux robots ne sont pas lues", "que s'il est dans la devise du pays de votre Envie", "aucune notification d'alerte ne part entre 22 h et 9 h (heure de Paris)"]) expect(frSection).toContain(sentence);
    const enSection = section(privacyPolicyEn, "Price and stock alerts");
    for (const sentence of ["Depending on a setting on our server, it may also re-read by itself, once a night at most", "nothing about you, nor about who follows the piece", "Pages that a shop closes to robots are not read", "no alert notification goes out between 10 pm and 9 am (Paris time)"]) expect(enSection).toContain(sentence);
    for (const text of [fr.wishAlerts.sheetIntro, fr.wishAlerts.newsSource, en.wishAlerts.sheetIntro, en.wishAlerts.newsSource]) expect(text).not.toMatch(/recherches? faites? dans|searche?s? made in/);
  });

  it("section « Alertes prix et stock » : réglage, seuils, signalements par pays, 3 d'affilée, notification générique, jours seulement, 3e jour, 30 jours", () => {
    const frSection = section(privacyPolicy, "Alertes prix et stock");
    for (const sentence of [
      "l'interrupteur « Alertes prix et stock » des Réglages est coupé par défaut",
      "vous fixez un seuil : le prix que vous indiquez, ou à défaut le dernier prix vu",
      "sa devise, son pays et le fait qu'il soit déjà franchi ou non",
      "Aider les autres membres : ce réglage est activé par défaut",
      "Si vous le désactivez (Réglages → Alertes prix et stock), ils ne servent qu'à vos propres Envies",
      "ne comptent pas dans les séries de signalements",
      "Une pièce notée « Je l'ai achetée » ne sert jamais aux alertes des autres membres",
      "Les prix et le stock ne se comparent qu'entre recherches faites depuis le même pays",
      "l'identifiant du membre qui cherche est transmis à notre base de données pour appliquer son réglage et la règle des signalements ; il n'est pas gardé",
      "3 membres différents d'affilée, depuis ce pays",
      "le pays de votre recherche (France, Royaume-Uni, Suisse ou États-Unis), si vous aidiez alors les autres membres",
      "Ils sont effacés au bout de 30 jours, figurent dans l'export de vos données et ne sont jamais reliés à une alerte",
      "Aucun nom de boutique n'est gardé pour ce suivi",
      "Le dernier prix vu et l'état du stock s'affichent sur la fiche de l'Envie",
      "dans la limite de 5 alertes par jour",
      "« Baisse de prix sur l'une de vos Envies », « L'une de vos Envies est de nouveau disponible » ou « Plusieurs de vos Envies ont du nouveau »",
      "Elle ne contient ni le titre de la pièce, ni la boutique, ni le prix",
      "garde seulement le jour de sa création et celui de son envoi",
      "l'heure exacte n'existe que pendant l'envoi (15 minutes au plus)",
      "Une alerte qui n'a pas pu partir expire le 3e jour",
      "Les alertes sont effacées au bout de 30 jours",
      "aucun membre ne peut savoir qui c'était",
      // Étagères des amis (refonte, décision du fondateur) : le Vault est vu par les amis par défaut.
      "Vos amis voient vos achats, sauf si vous l'éteignez dans Réglages, et seulement après que vous en avez été informé dans l'app",
      // La limite écrite honnêtement (section 5 de la liste).
      "Une limite, cependant",
      "retrouver la recherche probablement à l'origine d'une alerte",
      "Les auteurs d'une série de signalements y sont aussi connus",
      "n'apparaissent dans les journaux du serveur, les rapports d'erreur ou les statistiques d'usage",
    ]) {
      expect(frSection).toContain(sentence);
    }
    const enSection = section(privacyPolicyEn, "Price and stock alerts");
    for (const sentence of [
      "the “Price and stock alerts” switch in Settings is off by default",
      "you set a threshold: the price you enter or, failing that, the last price seen",
      "Help other members: this setting is on by default",
      "they are only used for your own wishes",
      "A piece marked “I bought it” is never used for other members' alerts",
      "Prices and stock are only compared between searches made from the same country",
      "it is not kept",
      "3 different members in a row, from that country",
      "whether you were helping other members at the time",
      "No shop name is kept for this tracking",
      "up to 5 alerts a day",
      "“Price drop on one of your Wishes”, “One of your Wishes is available again” or “Several of your Wishes have news”",
      "It contains neither the title of the piece, nor the shop, nor the price",
      "only keeps the day it was created and the day it was sent",
      "An alert that could not go out expires on the 3rd day",
      "Alerts are deleted after 30 days",
      "no member can find out who it was",
      "There is a limit, however",
      "find the search that probably triggered an alert",
    ]) {
      expect(enSection).toContain(sentence);
    }
    // Plus aucun délai ni décalage d'un jour.
    expect(frSection).not.toMatch(/2 à 8|la veille|le lendemain|ne vous montre ni le stock/);
  });

  it("les phrases de l'ancienne version devenues fausses ont disparu (achats comparés, heure gardée, contenu de la notification, prix de référence), et jamais « personne ne peut savoir »", () => {
    const frText = all(privacyPolicy);
    const enText = all(privacyPolicyEn);
    for (const gone of [
      "les résultats des recherches et des achats faits dans",
      "garde en interne l'heure à laquelle elle a été préparée et envoyée",
      "Une notification d'alerte contient",
      "3 de vos envies ont du nouveau",
      "prix de référence",
      "Personne n'est identifié à personne",
      "personne ne peut savoir",
      "jamais qui a cherché, acheté ou signalé",
    ]) {
      expect(frText).not.toContain(gone);
    }
    for (const gone of [
      "the results of searches and purchases made in",
      "keeps internally the time it was prepared and sent",
      "An alert notification contains",
      "3 of your wishes have news",
      "reference price",
      "Nobody is identified to anyone",
      "nobody can know",
      "never who searched for, bought or reported",
    ]) {
      expect(enText).not.toContain(gone);
    }
  });

  it("le reste de la politique renvoie à la section : données, qui voit quoi, durées, suppression du compte, droits", () => {
    const frText = all(privacyPolicy);
    const enText = all(privacyPolicyEn);
    expect(frText).toContain("Vos alertes prix et stock : les Envies dont vous allumez la cloche, ce que vous suivez (baisse de prix, retour en stock), vos seuils de prix");
    // Étagères des amis (refonte) : l'alerte de prix et son seuil sont vus par les amis qui voient vos Envies.
    expect(section(privacyPolicy, "Qui peut voir quoi dans Spotto")).toContain(
      "Vos nouveautés d'alerte, vos notifications et vos signalements « Plus disponible » : vous seul. Votre alerte de prix sur une Envie (allumée ou non, et son seuil) : vous, et vos amis s'ils voient vos Envies"
    );
    // Refusé : l'ancienne promesse, devenue fausse.
    expect(section(privacyPolicy, "Qui peut voir quoi dans Spotto")).not.toContain("Vos alertes, vos seuils de prix et vos signalements « Plus disponible » : vous seul");
    expect(frText).not.toContain("Votre Vault reste visible par vous seul");
    expect(enText).not.toContain("Your Vault remains visible to you alone");
    expect(section(privacyPolicy, "Combien de temps")).toContain("une alerte qui n'a pas pu partir expire le 3e jour");
    expect(section(privacyPolicy, "Combien de temps")).toContain("alertes et signalements « Plus disponible »");
    expect(section(privacyPolicy, "Vos droits")).toContain("Couper vos alertes prix et stock, ou ne plus aider les alertes des autres membres : Réglages → Alertes prix et stock.");
    expect(section(privacyPolicy, "Pourquoi, et sur quelle base")).toContain("(réglage « Aider les autres membres », activé par défaut, que vous pouvez désactiver) : notre intérêt légitime");
    expect(enText).toContain("Your price and stock alerts: the wishes whose bell you turn on");
    expect(section(privacyPolicyEn, "Your rights")).toContain("Turn off your price and stock alerts, or stop helping other members' alerts: Settings → Price and stock alerts.");
    expect(section(privacyPolicyEn, "Why, and on what basis")).toContain("(“Help other members” setting, on by default, which you can turn off): our legitimate interest");
  });

  it("Expo et Apple (sous-traitants) : les notifications des messages ET des alertes (et de l'activité, lot « découverte »), une notification d'alerte générique, et l'adresse de l'appareil gardée tant que l'une est activée", () => {
    const frExpo = all(privacyPolicy).split("\n").find((line) => line.startsWith("Expo (650 Industries, Inc., États-Unis) :"))!;
    for (const sentence of [
      "les notifications de messages ou celles des alertes prix et stock",
      "service de notifications d'Apple (Apple Inc., États-Unis)",
      "Une notification de message contient seulement « Spotto »",
      "Une notification d'alerte est générique (« Baisse de prix sur l'une de vos Envies »",
      "elle ne contient ni le titre de la pièce, ni la boutique, ni le prix, seulement un identifiant de l'Envie (aucun pour une notification groupée)",
      "jamais qui a cherché ou signalé la pièce",
      "tant que l'une de ces notifications y est activée",
      "elle est effacée quand vous les coupez toutes",
      // La note « à vérifier » est réglée depuis le 31 décembre 2026.
      "comme sous-traitant",
    ]) {
      expect(frExpo).toContain(sentence);
    }
    expect(frExpo).not.toContain("si vous activez les notifications de messages sur votre iPhone");
    const enExpo = all(privacyPolicyEn).split("\n").find((line) => line.startsWith("Expo (650 Industries, Inc., United States):"))!;
    for (const sentence of [
      "message notifications or price and stock alert notifications",
      "An alert notification is generic (“Price drop on one of your Wishes”",
      "it contains neither the title of the piece, nor the shop, nor the price, only an identifier of the wish (none for a grouped notification)",
      "it is deleted when you turn them all off",
      "as a processor",
    ]) {
      expect(enExpo).toContain(sentence);
    }
  });

  it("la version de la politique n'a pas changé (à dater après relecture, avant la mise en ligne)", () => {
    expect(LEGAL_DOCUMENT_VERSIONS.privacy_policy).toBe("projet-2026-11-05");
  });

  it("le brouillon App Privacy est clairement marqué, catégories « à vérifier »", () => {
    const apple = readFileSync(join(__dirname, "../app-store/CONFIDENTIALITE-APPLE.md"), "utf8");
    const draft = apple.slice(apple.indexOf("## 7. BROUILLON — alertes prix et stock"));
    expect(draft.length).toBeGreaterThan(100);
    for (const category of ["Purchase History", "Product Interaction", "Search History", "Device ID"]) expect(draft).toContain(category);
    expect(draft.match(/à vérifier/g)!.length).toBeGreaterThanOrEqual(5);
    expect(draft).toContain("Suivi (*Tracking*) | Non");
  });
});
