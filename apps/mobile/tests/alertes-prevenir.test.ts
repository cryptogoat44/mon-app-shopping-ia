// Croquis 30 « Alertes de prix qui préviennent » (validé par le fondateur le 16 décembre 2026, « Okay très bien ») et
// analyse « expérience » du 16 décembre 2026 (n° 2) : juste après le premier « Garder », « Gardée. On vous prévient si
// le prix baisse ? » puis la demande d'iOS (jamais au lancement, plus jamais une fois répondu) ; les baisses de prix dans
// Activité, une pastille sur la cloche et sur Profil, qui s'ouvre alors sur les Envies.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { WishAlertNews } from "@monapp/shared-types";
import { dropPercent, dropRow, hasUnseenDrops, newsDay, priceDrops } from "../src/lib/wish-alert-news";
import { alertsPushStep } from "../src/lib/push-state";
import { unreadBadge } from "../src/lib/conversations";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
const result = read("src/app/(app)/spot/result.tsx");
const offerSheet = read("src/components/push-offer-sheet.tsx");
const activity = read("src/app/(app)/(tabs)/activite.tsx");
const tabs = read("src/app/(app)/(tabs)/_layout.tsx");
const profile = read("src/app/(app)/(tabs)/profile/index.tsx");

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
function drop(n: number, overrides: Partial<WishAlertNews> = {}): WishAlertNews {
  return { id: id(n), wishlistItemId: id(100 + n), kind: "price_drop", title: "Mini sac", merchantName: "Miu Miu", price: 319, threshold: 375, currency: "EUR", seenOn: "2026-12-16", ...overrides };
}
const restock = (n: number): WishAlertNews => ({ ...drop(n), kind: "restock", price: null, threshold: null, currency: null });

describe("la proposition des notifications après le premier « Garder »", () => {
  it("seulement quand cet appareil n'a encore rien répondu pour les alertes (iPhone, alertes et notifications du serveur)", () => {
    const context = { platform: "ios", status: { available: true, push: true }, supported: true };
    expect(alertsPushStep(context, { messages: null, alerts: null }, "undetermined")).toBe("offer");
    // Plus jamais une fois répondu : « Activer » (on) ou « Plus tard » (off), ou iOS les refuse.
    expect(alertsPushStep(context, { messages: null, alerts: "on" }, "granted")).not.toBe("offer");
    expect(alertsPushStep(context, { messages: null, alerts: "off" }, "undetermined")).toBe("none");
    expect(alertsPushStep(context, { messages: null, alerts: null }, "denied")).toBe("none");
    // Jamais sur le site, ni sans les notifications du serveur.
    expect(alertsPushStep({ ...context, platform: "web" }, { messages: null, alerts: null }, "undetermined")).toBe("none");
    expect(alertsPushStep({ ...context, status: { available: true, push: false } }, { messages: null, alerts: null }, "undetermined")).toBe("none");
  });

  it("la feuille commune des notifications (« Activer », « Plus tard », R29), une fois par visite, la sorte « alerts »", () => {
    const hook = offerSheet.slice(offerSheet.indexOf("export function usePushOffer("), offerSheet.indexOf("const styles"));
    expect(hook).toContain('if (kind === "alerts") {');
    expect(hook).toContain('if (alertsPushStep({ platform: Platform.OS, status: wishAlertsStatus(), supported }, { messages, alerts }, permission) !== "offer") return;');
    expect(hook).toContain('if (offered.current || !userId || Platform.OS !== "ios") return;');
    expect(hook).toContain("<PushOfferSheet kind={kind} visible={visible} onClose={() => setVisible(false)} texts={texts} />");
    // Les textes de la proposition remplacent ceux de la sorte ; « Activer » demande toujours pour les alertes.
    expect(offerSheet).toContain("const texts = custom ? { ...offerTexts(kind), ...custom, hint: custom.hint ?? null } : offerTexts(kind);");
    expect(offerSheet).toContain("await enablePush(userId, kind)");
  });

  it("l'écran Résultat : après « Garder » touché, l'alerte allumée, le seuil fixé par le serveur ; jamais pour la question « Vous l'avez achetée ? »", () => {
    expect(result).toContain('const alertsPushOffer = usePushOffer("alerts");');
    // Fin du morceau : la fonction qui suit keepPiece (l'ancien commentaire « le menu des catégories » n'existe plus).
    const end = result.indexOf("function startKeep(");
    expect(end).toBeGreaterThan(-1);
    const keep = result.slice(result.indexOf("async function keepPiece("), end);
    // Recette du build 12 : jamais pour une pièce dont « Gardée » a été touchée pendant que « Garder » finissait.
    // Retour du build 15 : pas non plus quand l'alerte vient de la ligne de la page (elle propose elle-même les notifications).
    expect(keep).toContain('if (origin === "save" && !asked && alert && !tryonOpen.current && !unkeepAfterKeep.current.has(piece.id)) {');
    expect(keep).toContain("alert.targetPrice !== null && alert.targetCurrency ? formatPrice(alert.targetPrice, alert.targetCurrency, getActiveLocale()) : null");
    expect(keep).toContain("alertsPushOffer.offer({ title: t.wishAlerts.keepPushOfferTitle, body: t.wishAlerts.keepPushOfferBody(below), hint: null });");
    // Après l'Envie créée et l'alerte allumée (jamais avant, jamais quand « Garder » échoue).
    expect(keep.indexOf("alertsPushOffer.offer(")).toBeGreaterThan(keep.indexOf("await turnOnKeepAlert("));
    expect(keep.indexOf("alertsPushOffer.offer(")).toBeLessThan(keep.indexOf("} catch {"));
    expect(result).toContain("{alertsPushOffer.sheet}");
  });

  it("textes FR et EN (« vous », espace insécable devant « ? »)", () => {
    expect(fr.wishAlerts.keepPushOfferTitle).toBe("Gardée. On vous prévient si le prix baisse\u00a0?");
    expect(fr.wishAlerts.keepPushOfferBody("375 €")).toBe("Une notification quand son prix passe sous 375 €. Rien d'autre.");
    expect(fr.wishAlerts.keepPushOfferBody(null)).toBe("Une notification quand son prix baisse. Rien d'autre.");
    expect(en.wishAlerts.keepPushOfferTitle).toBe("Kept. Shall we tell you if the price drops?");
    expect(en.wishAlerts.keepPushOfferBody("€375")).toBe("A notification when its price drops below €375. Nothing else.");
  });
});

describe("les baisses de prix dans Activité", () => {
  it("les baisses lisibles seulement, dans l'ordre du serveur ; la pastille de la cloche pour une baisse pas encore vue", () => {
    const items = [drop(1), restock(2), drop(3, { currency: null })];
    expect(priceDrops(items).map((item) => item.id)).toEqual([id(1)]);
    expect(hasUnseenDrops(items, new Set())).toBe(true);
    expect(hasUnseenDrops(items, new Set([id(1)]))).toBe(false);
    // Un retour en stock seul n'allume pas la cloche (il reste dans le bandeau des Envies, pastille sur Profil).
    expect(hasUnseenDrops([restock(2)], new Set())).toBe(false);
  });

  it("l'écart avec VOTRE seuil en pour cent arrondi ; rien sous 1 %", () => {
    expect(dropPercent({ price: 319, threshold: 375 })).toBe(15);
    expect(dropPercent({ price: 151, threshold: 189 })).toBe(20);
    expect(dropPercent({ price: 99.8, threshold: 100 })).toBeNull();
    expect(dropPercent({ price: null, threshold: 100 })).toBeNull();
    expect(dropPercent({ price: 10, threshold: 0 })).toBeNull();
  });

  it("le jour : aujourd'hui, hier, sinon le jour et le mois", () => {
    expect(newsDay("2026-12-16", "2026-12-16", "fr")).toBe("aujourd'hui");
    expect(newsDay("2026-12-15", "2026-12-16", "fr")).toBe("hier");
    expect(newsDay("2026-12-03", "2026-12-16", "fr")).toBe("3 décembre");
    expect(newsDay("2026-12-01", "2026-12-16", "fr")).toBe("1er décembre");
  });

  // Nouveau look (version 6) : une phrase, le prix vu d'abord ; ni flèche, ni parenthèses, ni « · ».
  it("la ligne : « 319 €, 15 % sous votre seuil de 375 € », « chez Miu Miu, aujourd'hui » ; VoiceOver : le prix vu, sous votre seuil", () => {
    const row = dropRow(drop(1), "2026-12-16", "fr");
    expect(row.change).toMatch(/^319\s€, 15\u00a0% sous votre seuil de 375\s€$/);
    expect(row.meta).toBe("chez Miu Miu, aujourd'hui");
    expect(row.label).toMatch(/^Mini sac\u00a0: 319.*€, sous votre seuil de 375.*€, chez Miu Miu, aujourd'hui$/);
    // Sans boutique connue : le jour seul.
    expect(dropRow(drop(1, { merchantName: null }), "2026-12-17", "fr").meta).toBe("hier");
    expect(en.wishAlerts.dropChange("€375", "€319", 15)).toBe("€319, 15% below your €375 threshold");
    expect(en.wishAlerts.dropMeta("Miu Miu", "today")).toBe("at Miu Miu, today");
    expect(fr.wishAlerts.activityDropsTitle).toBe("Baisses de prix");
    expect(en.wishAlerts.activityDropsTitle).toBe("Price drops");
  });

  it("l'écran : la section en tête de la liste ; vues en arrivant (la pastille s'en va), leur point le temps de la visite", () => {
    expect(activity).toContain("const drops = priceDrops(news.items);");
    expect(activity).toContain('<View style={styles.drops} testID="section-baisses">');
    expect(activity).toContain("fresh={freshDrops.has(item.id)}");
    expect(activity).toMatch(/if \(!focused \|\| unseenDrops === ""\) return;\s+const ids = unseenDrops\.split\("\\n"\);\s+setFreshDrops\(\(previous\) => new Set\(\[\.\.\.previous, \.\.\.ids\]\)\);\s+markNewsSeen\(ids\);/);
    // Écran quitté : plus aucun point ; relues à chaque retour.
    expect(activity).toMatch(/return \(\) => \{\s+setFocused\(false\);\s+setFreshDrops\(new Set\(\)\);\s+\};/);
    expect(activity).toContain("refreshNews();");
    // L'écran n'est jamais « vide » sous des baisses de prix.
    expect(activity).toContain("const isEmpty = notifications?.length === 0 && drops.length === 0;");
    expect(activity).toContain("drops.length > 0 ? null : (");
  });

  it("refusé : une ligne qui ouvre l'Envie comme une notification d'alerte, ou des statistiques en plus (la confidentialité ne les annonce pas)", () => {
    // Fluidité (30 décembre 2026) : les lignes de l'Activité sont mémorisées ; leurs gestes ne changent jamais d'identité.
    expect(activity).toContain('openWish: (wishId) => router.push({ pathname: "/envie", params: { id: wishId } })');
    expect(activity).toContain("onPress={() => gestures.openWish(item.wishlistItemId)}");
    expect(activity).not.toContain("FROM_ALERT");
    expect(activity).not.toMatch(/trackNews|track\(/);
    // La vignette vient des Envies déjà lues pendant la session, pour ce compte seulement : rien n'est demandé de plus.
    expect(activity).toContain("cachedWishlist<{ id: string; imageUrl?: string | null }>(session?.user.id, null)");
  });
});

describe("les pastilles de la barre du bas, et Profil qui s'ouvre sur les Envies", () => {
  // Version 8 (retour du fondateur) : la même pastille chiffrée que Messages, au lieu d'un point.
  it("la cloche : les activités non lues ET les baisses de prix pas encore vues, comptées ; Profil : les nouveautés des Envies pas encore vues", () => {
    expect(tabs).toContain("const activityCount = unread + news.unseenDropsCount;");
    expect(tabs).toContain("tabBarBadge: unreadBadge(activityCount) ?? undefined,");
    expect(tabs).toContain("tabBarBadge: unreadBadge(news.unseenCount) ?? undefined,");
    // Rien à voir : aucune pastille (jamais « 0 »).
    expect(unreadBadge(0)).toBeNull();
    expect(unreadBadge(3)).toBe("3");
    // Dite aussi à VoiceOver : « Activité, 3 non lues », « Profil, avec des nouveautés ».
    expect(tabs).toContain("activityCount > 0 ? t.tabs.unread(t.notifications.title, activityCount) : t.notifications.title,");
    expect(tabs).toContain("tabBarAccessibilityLabel: news.hasUnseen ? t.wishAlerts.newsTabLabel(t.tabs.profile) : t.tabs.profile,");
    // Lue à l'ouverture et au retour dans l'app ; jamais une demande d'autorisation (push.test.ts le vérifie aussi).
    expect(tabs).toMatch(/useEffect\(\(\) => \{\s+refreshNews\(\);\s+\}, \[refreshNews\]\);/);
    expect(tabs).not.toMatch(/enablePush|usePushOffer|PushOfferSheet/);
  });

  it("le Profil au premier plan avec une nouveauté pas encore vue : l'onglet Envies ; sinon l'onglet choisi reste", () => {
    // Fluidité (30 décembre 2026) : à chaque retour et à chaque nouveauté, sans état « devant » (il redessinait toute la grille
    // à chaque changement d'onglet) ; toujours après l'onglet demandé par un lien, qu'une nouveauté l'emporte comme avant.
    expect(profile).toMatch(/useFocusEffect\(\s+useCallback\(\(\) => \{\s+if \(newsUnseen\) setSegment\("wishlist"\);\s+\}, \[newsUnseen\]\)\s+\);/);
    expect(profile.indexOf('if (newsUnseen) setSegment("wishlist")')).toBeGreaterThan(profile.indexOf("setSegment(requested)"));
    expect(profile).toContain("const newsUnseen = news.hasUnseen;");
  });
});
