import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Croquis 45 « Ne plus attendre sans rien faire » (validé par le fondateur le 16 décembre 2026 ; analyse « expérience »
// n° 7) : « Continuer à naviguer » sous l'attente ; la recherche continue ; une bannière « Votre pièce est trouvée ·
// Voir » (petit retour haptique) n'importe où dans l'app, « Nouveau » sur sa case ; une notification locale seulement si
// elles sont déjà permises et l'app en arrière-plan. Logique pure et lecture des sources. Une règle : un cas refusé, un
// cas permis. Pièces et boutiques fictives.
import type { Piece, SpotResult } from "../src/api/types";
import { setActiveLocale } from "../src/i18n";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import {
  __resetBackgroundSearches,
  backgroundSnapshot,
  dismissReady,
  forgetBackgroundSearches,
  handOverSearch,
  isFreshSearch,
  markSearchOpened,
  onBackgroundArrival,
  readyFromResult,
  readyTexts,
  settleHandedOver,
  type ReadySearch,
} from "../src/lib/background-search";
import { notificationTarget } from "../src/lib/push-state";

const SRC = join(__dirname, "../src");
const read = (path: string) => readFileSync(join(SRC, path), "utf8");
const NBSP = " ";
const SEARCH = "5e000000-0000-4000-8000-000000000001";

function piece(id: string, priceFrom: number | null, currency: string | null = "EUR"): Piece {
  return { id, name: `Pièce ${id}`, reference: null, material: null, imageUrl: `https://images.example.test/${id}.jpg`, priceFrom, currency, merchantName: "Boutique Exemple", merchantUrl: null, affiliateUrl: null, real: true };
}
function success(pieces: Piece[]): SpotResult {
  return { searchId: SEARCH, status: "success", pieces, similarPieces: [] };
}

beforeEach(() => __resetBackgroundSearches());
afterEach(() => setActiveLocale("fr"));

describe("une recherche confiée : son issue, où que soit le membre", () => {
  it("refusé : une bannière pour une recherche annulée, ou confiée par un autre compte (oubliée) ; permis : une par issue, la plus récente", () => {
    const arrived: ReadySearch[] = [];
    onBackgroundArrival((ready) => arrived.push(ready));
    const cancelled = handOverSearch();
    expect(backgroundSnapshot().running).toBe(1);
    settleHandedOver(cancelled, { kind: "cancelled" });
    expect(backgroundSnapshot()).toMatchObject({ running: 0, ready: null });
    // Déconnexion pendant la recherche : son issue n'affiche rien.
    const forgotten = handOverSearch();
    forgetBackgroundSearches();
    settleHandedOver(forgotten, { kind: "result", searchId: SEARCH, result: success([piece("a", 89)]) });
    expect(backgroundSnapshot().ready).toBeNull();
    expect(arrived).toEqual([]);
    // Permis : l'issue arrive, une seule fois (un second règlement du même ticket ne fait rien).
    const kept = handOverSearch();
    settleHandedOver(kept, { kind: "result", searchId: SEARCH, result: success([piece("a", 89)]) });
    settleHandedOver(kept, { kind: "result", searchId: SEARCH, result: success([piece("a", 89)]) });
    expect(arrived).toHaveLength(1);
    expect(backgroundSnapshot().ready).toMatchObject({ kind: "found", searchId: SEARCH, count: 1 });
  });

  it("« Nouveau » sur la case d'une recherche trouvée, jusqu'à son ouverture (qui range aussi sa bannière) ; jamais pour un échec", () => {
    const failed = handOverSearch();
    settleHandedOver(failed, { kind: "result", searchId: null, result: { searchId: null, status: "failed", pieces: [], similarPieces: [], failReason: "technical" } });
    expect(backgroundSnapshot().fresh.size).toBe(0);
    const found = handOverSearch();
    settleHandedOver(found, { kind: "result", searchId: SEARCH, result: success([piece("a", 89)]) });
    expect(isFreshSearch(backgroundSnapshot(), SEARCH)).toBe(true);
    markSearchOpened(SEARCH);
    expect(isFreshSearch(backgroundSnapshot(), SEARCH)).toBe(false);
    expect(backgroundSnapshot().ready).toBeNull();
  });

  it("la bannière s'en va par son numéro seulement : jamais celle d'une issue plus récente", () => {
    const first = handOverSearch();
    const second = handOverSearch();
    settleHandedOver(first, { kind: "other" });
    const older = backgroundSnapshot().ready!.id;
    settleHandedOver(second, { kind: "unsettled", searchId: SEARCH });
    dismissReady(older);
    expect(backgroundSnapshot().ready?.kind).toBe("running");
    dismissReady(backgroundSnapshot().ready!.id);
    expect(backgroundSnapshot().ready).toBeNull();
  });
});

describe("ce que dit la bannière (croquis : « Votre pièce est trouvée » · « 37 propositions · dès 298 € » · « Voir »)", () => {
  it("trouvée : le nombre de propositions et le prix le plus bas ; refusé : « dès » quand les devises diffèrent", () => {
    const ready = readyFromResult(success([piece("a", 320), piece("b", 298), piece("c", null)]), SEARCH, 1);
    expect(ready).toMatchObject({ kind: "found", count: 3, from: { amount: 298, currency: "EUR" }, imageUrl: "https://images.example.test/a.jpg" });
    const texts = readyTexts(ready, "fr");
    expect(texts.title).toBe("Votre pièce est trouvée");
    expect(texts.detail?.replace(/\s/g, " ")).toBe("3 propositions · dès 298 €");
    expect(texts.detail).toContain(`·${NBSP}dès`);
    // Une recherche qui n'a que des boutiques (« Cette pièce dans d'autres boutiques ») est trouvée, elle aussi.
    const shopsOnly: SpotResult = { ...success([]), complement: { shopping: [piece("s", 120)], words: [], status: null, query: null, suggestText: false, textStatus: null } };
    expect(readyFromResult(shopsOnly, SEARCH, 3)).toMatchObject({ kind: "found", count: 1, from: { amount: 120, currency: "EUR" } });
    expect(readyFromResult(success([]), SEARCH, 4).kind).toBe("empty");
    const mixed = readyFromResult(success([piece("a", 320, "EUR"), piece("b", 298, "USD")]), SEARCH, 2);
    expect(mixed.from).toBeNull();
    expect(readyTexts(mixed, "fr").detail?.replace(/\s/g, " ")).toBe("2 propositions");
  });

  it("rien trouvé, échec, issue inconnue : la même bannière, avec ses mots ; en anglais aussi", () => {
    expect(readyFromResult({ searchId: SEARCH, status: "failed", pieces: [], similarPieces: [], failReason: "no_match" }, SEARCH, 1).kind).toBe("empty");
    expect(readyFromResult({ searchId: null, status: "failed", pieces: [], similarPieces: [], failReason: "technical" }, null, 1).kind).toBe("failed");
    expect(readyTexts({ id: 1, kind: "empty", searchId: SEARCH, count: 0, from: null, imageUrl: null, result: null }, "fr")).toEqual({ title: "Votre recherche est terminée", detail: null });
    expect(readyTexts({ id: 1, kind: "failed", searchId: null, count: 0, from: null, imageUrl: null, result: null }, "fr").title).toBe("Votre recherche n'a pas abouti");
    expect(readyTexts({ id: 1, kind: "running", searchId: SEARCH, count: 0, from: null, imageUrl: null, result: null }, "fr")).toEqual({
      title: fr.searchRecovery.runningTitle,
      detail: `Son résultat apparaîtra dans «${NBSP}Récemment spottées${NBSP}».`,
    });
    setActiveLocale("en");
    const ready = readyFromResult(success([piece("a", 298)]), SEARCH, 1);
    const english = readyTexts(ready, "en");
    expect(english.title).toBe("We found your piece");
    expect(english.detail?.replace(/\s/g, " ")).toBe("1 suggestion · from €298");
  });

  it("textes : mêmes clés, même ordre ; « Continuer à naviguer » et son indication ; « vous »", () => {
    expect(Object.keys(fr.searchReady)).toEqual(Object.keys(en.searchReady));
    expect(Object.keys(fr).indexOf("searchReady")).toBe(Object.keys(en).indexOf("searchReady"));
    expect(fr.analysis.leave).toBe("Continuer à naviguer");
    expect(en.analysis.leave).toBe("Keep browsing");
    expect(fr.analysis.leaveHint).toContain(`continue${NBSP}:`);
    expect(fr.analysis.leaveHint).toContain("vous");
  });
});

describe("l'attente (source) : « Continuer à naviguer », une fois la photo envoyée", () => {
  const waiting = read("components/spot-waiting.tsx");
  const skeleton = read("components/results-skeleton.tsx");

  it("refusé : le bouton avant l'envoi de la photo (la quitter pourrait le perdre) ; permis : dès « Photo envoyée ✓ »", () => {
    expect(waiting).toContain('const leave = onLeave !== undefined && upload === "sent";');
    expect(waiting).toContain("onLeave={leave ? onLeave : undefined}");
    // Le calque d'entrée des résultats le garde, inerte, le temps de son fondu (rien ne saute).
    expect(waiting).toContain("onLeave={look.leave ? noop : undefined}");
  });

  it("le bouton secondaire commun (R9), sous la ligne de durée, en fondu (le fondu commun, rien sous « Réduire les animations »)", () => {
    expect(skeleton).toContain('<Button variant="secondary" label={t.analysis.leave} accessibilityHint={t.analysis.leaveHint} onPress={onLeave} fullWidth testID="attente-continuer" />');
    expect(skeleton).toContain("duration: fadeMs(UPLOAD_FADE_MS, reduceMotion)");
    expect(skeleton).toContain("leave: { marginTop: space.lg },");
  });

  it("les trois attentes le proposent : la photo et la vidéo (bloc « question », lecteur compris) et les corrections", () => {
    expect(read("components/spot-question.tsx")).toContain("onLeave={flow.leave}");
    expect(read("app/(app)/spot/analysis.tsx")).toContain("onLeave={handleLeave}");
  });

  it("la recherche n'est PAS abandonnée : l'écran n'en a plus le contrôleur ; son issue part à la bannière, rien ne s'ouvre", () => {
    const launch = read("lib/use-spot-launch.ts");
    expect(launch).toContain("handedOver.current.set(run.current.id, handOverSearch());");
    expect(launch).toContain("run.current = { ...run.current, id: run.current.id + 1, controller: null };");
    expect(launch).toMatch(/const ticket = handedOver\.current\.get\(id\);\s+if \(ticket !== undefined\) \{\s+handedOver\.current\.delete\(id\);\s+settleHandedOver\(ticket, handedIssue\(outcome\)\);\s+return;/);
    // Puis le parcours se referme comme « Fermer » (retour à Spotter).
    expect(launch).toMatch(/leave: \(\) => \{[\s\S]*?if \(!flow\.handOver\(\)\) return;\s+closeSpotter\(router\);/);
    const analysis = read("app/(app)/spot/analysis.tsx");
    expect(analysis).toContain("handedOver.current.set(running, handOverSearch());");
    expect(analysis).toContain("controller.current = null;\n    closeSpotter(router);");
  });

  it("le geste de retour reste coupé pendant l'attente (R6) : on en sort par « Annuler » ou « Continuer à naviguer »", () => {
    expect(read("app/(app)/_layout.tsx")).toContain('<Stack.Screen name="spot/analysis" options={NO_BACK_GESTURE} />');
    expect(read("app/(app)/spot/lancer.tsx")).toContain("useBackGesture(!searchUnderway(question.flow));");
  });
});

describe("la bannière (source)", () => {
  const banner = read("components/search-ready-banner.tsx");

  it("posée une fois au-dessus de toute l'app connectée ; une carte pleine, jamais du verre (R15)", () => {
    expect(read("app/(app)/_layout.tsx")).toContain("<SearchReadyBanner />");
    expect(banner).not.toMatch(/expo-glass-effect|GlassView|blur/i);
    expect(banner).toContain("backgroundColor: color.surface,");
  });

  it("à l'arrivée : le petit retour haptique de la barre du bas, VoiceOver ; l'app en arrière-plan : la notification locale à la place", () => {
    expect(banner).toContain("Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)");
    expect(banner).toContain('if (AppState.currentState !== "active") {');
    expect(banner).toContain("void notifySearchReady({ title: texts.title, body: texts.detail, searchId: ready.searchId });");
  });

  it("refusé : partir seule pendant que VoiceOver la lit ; permis : 6 s à l'écran, la glisser vers le haut, « Masquer »", () => {
    expect(banner).toContain("if (screenReader || !onScreen) return;");
    expect(banner).toContain("if (gesture.dy < -SWIPE_AWAY) leaveRef.current();");
    expect(banner).toContain('accessibilityActions={[{ name: "escape", label: t.searchReady.dismiss }]}');
  });

  it("« Voir » ouvre le résultat (la copie du lancement, sinon relu) et retire « Nouveau » ; la recherche garde sa relecture au retour dans l'app", () => {
    expect(banner).toContain("if (ready?.result) setLastSpotResult(ready.result);");
    expect(banner).toContain('router.push({ pathname: "/spot/result", params: searchId ? { searchId } : {} });');
    expect(banner).toContain("if (searchId) markSearchOpened(searchId);");
    expect(banner).toContain("if (running > 0) notifyAppForeground();");
  });
});

describe("la notification locale : seulement déjà permise, jamais demandée, jamais confondue avec les autres", () => {
  const notification = read("lib/search-ready-notification.ts");

  it("refusé : une demande d'autorisation, un envoi sans autorisation ; permis : une notification de l'iPhone, tout de suite", () => {
    expect(notification).not.toContain("requestPermissionsAsync");
    expect(notification).toContain('if (permissionFrom(await notifications.getPermissionsAsync()) !== "granted") return;');
    expect(notification).toContain("trigger: null,");
    expect(notification).toContain('if (!requireOptionalNativeModule("ExpoNotificationScheduler")) return null;');
    // Le site : aucune notification, aucun module natif.
    expect(read("lib/search-ready-notification.web.ts")).not.toContain("expo-notifications");
  });

  it("ses données ne ressemblent à aucune autre notification : les notifications des messages, de l'activité et des alertes l'ignorent", () => {
    expect(notificationTarget({ readySearchId: SEARCH })).toBeNull();
    expect(notificationTarget({ readySearchId: null })).toBeNull();
  });
});
