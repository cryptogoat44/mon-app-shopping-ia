import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Effacer l'historique de ses recherches (lot « effacer l'historique »), côté
// app : le statut du serveur, les appels, les cases cachées pendant
// l'effacement, la feuille de confirmation, et les écrans lus comme du texte
// (pas de rendu ici). `fetch` est simulé. Un cas refusé, un cas permis par règle.
vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.exemple.test";
});
vi.mock("../src/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "jeton-factice" } } }) } } }));
vi.mock("../src/lib/analytics", () => ({ track: vi.fn(), setAnalyticsConsent: vi.fn() }));
vi.mock("../src/lib/auth-context", () => ({ useAuth: () => ({ session: null }) }));
vi.mock("../src/lib/image-file", () => ({ imageFileFromUri: vi.fn() }));

import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { setActiveLocale } from "../src/i18n";
import {
  deleteAllSearches,
  deleteSearch,
  erasedLocally,
  fetchHistoryEraseStatus,
  readHistoryEraseStatus,
  resetHistoryEraseForTests,
  eraseMessage,
  eraseAlertText,
  visibleHistory,
} from "../src/lib/history-erase";
import { historyRows, historyStickyIndices } from "../src/lib/history-rows";

const SRC = join(__dirname, "../src");
const source = (path: string) => readFileSync(join(SRC, path), "utf8");

type Call = { url: string; init: RequestInit | undefined };
let calls: Call[] = [];
function answer(status: number, body: unknown = null) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    })
  );
}

beforeEach(() => {
  calls = [];
  resetHistoryEraseForTests();
  setActiveLocale("fr");
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const entry = (searchId: string) => ({ searchId, createdAt: "2026-11-30T10:00:00Z" });

describe("rien n'apparaît tant que le serveur n'annonce pas la fonction", () => {
  it("refusé : réponse sans `available: true`, serveur sans 0059 ou plus ancien (400, 404) → indisponible ; permis : `available: true`", async () => {
    expect(readHistoryEraseStatus(null)).toEqual({ available: false });
    expect(readHistoryEraseStatus({ available: "true" })).toEqual({ available: false });
    expect(readHistoryEraseStatus({ available: false })).toEqual({ available: false });
    expect(readHistoryEraseStatus({ available: true })).toEqual({ available: true });
    for (const status of [400, 404]) {
      answer(status, { error: "invalid_id", message: "x" });
      expect(await fetchHistoryEraseStatus()).toEqual({ available: false });
    }
    answer(200, { available: true });
    expect(await fetchHistoryEraseStatus()).toEqual({ available: true });
    expect(calls.at(-1)!.url).toMatch(/\/api\/searches\/erase-status$/);
  });

  it("panne du serveur ou hors ligne : une erreur (le hook garde tout caché, redemandé plus tard)", async () => {
    answer(503, { error: "x", message: "x" });
    await expect(fetchHistoryEraseStatus()).rejects.toBeTruthy();
    const hook = source("lib/history-erase.ts");
    expect(hook).toContain("() => active && setAvailable(false)");
    expect(hook).toContain("Boolean(userId && cached?.userId === userId && cached.available)");
  });

  it("l'accueil, la case et Réglages : sans le feu vert, ni lien « Effacer », ni appui long, ni ligne ; avec, les trois", () => {
    const sheet = source("components/history-erase-sheet.tsx");
    expect(sheet).toContain("const context = useMemo<HistoryEraseActions>(() => (available ? { askOne, askAll } : {}), [available, askOne, askAll]);");
    expect(sheet).toContain("export const HistoryEraseContext = createContext<HistoryEraseActions>({});");
    expect(sheet).toMatch(/export function EraseThisSearchLink[\s\S]*?if \(!available\) return null;/);
    const home = source("app/(app)/(tabs)/index.tsx");
    expect(home).toContain("const onEraseAll = useContext(HistoryEraseContext).askAll;");
    expect(home).toContain("{onEraseAll && history.loaded && !history.empty ? (");
    expect(home).toMatch(/<HistoryEraseContext\.Provider value=\{historyErase\.context\}>\n\s+<FlatList[\s\S]*<\/FlatList>|<HistoryEraseContext\.Provider value=\{historyErase\.context\}>[\s\S]*?\/>\n\s+<\/HistoryEraseContext\.Provider>/);
    const tile = source("components/recent-searches.tsx");
    // Hors de l'accueil (contexte vide), ou sans le feu vert : aucun appui long.
    expect(tile).toContain("const askOne = useContext(HistoryEraseContext).askOne;");
    expect(tile).toContain("const onErase = askOne ? () => askOne(entry.searchId) : undefined;");
    // Build 11, troisième vague (croquis 18), puis croquis 44 (validé par le fondateur le 16 décembre 2026) : l'appui long
    // ouvre le menu de la case (le menu d'iOS sur l'iPhone, la feuille commune ailleurs, les mêmes actions pour
    // VoiceOver) ; « Supprimer » n'y est qu'avec le feu vert, et fait la même demande (tests/menus-ios.test.ts).
    expect(tile).toMatch(/const actions = recentSearchMenuActions\(\{[\s\S]*?erase: onErase,\s+\}\);/);
    // Point 41 (retours du build 12, 17 décembre 2026) : sa largeur calculée, donnée dès le premier rendu.
    expect(tile).toContain("<ActionContextMenu actions={actions} width={tileWidth}>");
    expect(tile).toContain("{...menu}");
    const setting = source("components/history-erase-setting.tsx");
    expect(setting).toMatch(/const available = useHistoryEraseAvailable\(\);[\s\S]*?if \(!available\) return null;[\s\S]*?<SettingsRow title=\{t\.retrouverPieces\.eraseSettingsEntry\} onPress=\{\(\) => setAsking\(true\)\} sign="none" destructive busy=\{busy\} testID="reglages-effacer-historique" \/>/);
    // Version 6 : la ligne commune porte son filet (components/settings-rows.tsx) : pas de ligne, pas de filet.
    expect(source("components/settings-rows.tsx")).toMatch(/export function SettingsLine\(\{ children \}: \{ children: ReactNode \}\) \{\s*return \(\s*<View>\s*\{children\}\s*<View pointerEvents="none" style=\{styles\.divider\} \/>/);
    expect(source("app/(app)/settings.tsx")).toContain("<HistoryEraseSetting />");
  });
});

describe("confirmation obligatoire", () => {
  it("refusé : l'appui long, le lien et la ligne n'ouvrent que la feuille (aucun appel) ; permis : seul « Effacer » efface", () => {
    const sheet = source("components/history-erase-sheet.tsx");
    // Demander = poser la question ; seul onConfirm (bouton rouge) appelle remove / clearAll / deleteSearch.
    // Charte d'homogénéité (R3, 16 décembre 2026) : l'alerte au centre commune (lib/confirm.ts) ; « Annuler », toucher à
    // côté (Android) et Échap (site) appellent onCancel, ici onClose.
    expect(sheet.match(/history\.remove\(|history\.clearAll\(|deleteSearch\(/g)?.length).toBe(3);
    expect(sheet).toContain("confirmDestructive({ title: text.title, message: text.message, confirmLabel: text.confirm, onConfirm, onCancel: onClose });");
    const confirm = source("lib/confirm.ts");
    expect(confirm).toContain('{ text: request.confirmLabel, style: "destructive", onPress: request.onConfirm },');
    expect(confirm).toContain('{ text: t.common.cancel, style: "cancel", onPress: request.onCancel },');
    const setting = source("components/history-erase-setting.tsx");
    expect(setting.match(/deleteAllSearches\(/g)?.length).toBe(1);
    expect(setting).toMatch(/async function confirm\(\) \{[\s\S]*?deleteAllSearches\(\)/);
  });

  // Ménage avant le build 16 : les deux phrases de l'ancienne feuille (eraseSheetText), que plus personne ne lisait, sont
  // retirées ; ces vérifications portent sur l'alerte vraiment affichée (eraseAlertText).
  it("l'alerte dit ce qui part (une recherche) ou ce qui reste (tout) ; « tout » pendant une recherche dans l'historique le précise", () => {
    const one = eraseAlertText("one", false);
    expect(one.title).toBe("Supprimer cette recherche ?");
    expect(one.message).toContain("de votre historique");
    const all = eraseAlertText("all", false);
    // « Vault » devient « Mes achats » (décision du fondateur du 16 décembre 2026) : « vos achats » dans la phrase.
    for (const kept of ["Envies", "vos achats", "restent"]) expect(all.message).toContain(kept);
    for (const text of [one, all]) expect(text.message).not.toContain("Vault");
    expect(all.message).not.toContain(fr.retrouverPieces.eraseAllWhileSearching);
    expect(eraseAlertText("all", true).message).toContain(fr.retrouverPieces.eraseAllWhileSearching);
    expect(fr.retrouverPieces.eraseConfirm).toBe("Effacer");
    // « Annuler » de l'alerte : le mot commun (lib/confirm.ts, t.common.cancel, vérifié plus haut).
    expect(fr.common.cancel).toBe("Annuler");
  });

  it("refusé : « Effacer » n'est jamais le bouton par défaut ; permis : « Annuler » en gras (le bouton par défaut d'iOS), « Effacer » en rouge", () => {
    // Charte d'homogénéité (R3, 16 décembre 2026) : l'alerte au centre commune : « Annuler » (style cancel, en gras sur
    // l'iPhone), le verbe en rouge (style destructive) ; la boîte du site, de même.
    const confirm = source("lib/confirm.ts");
    expect(confirm).toContain('style: "cancel"');
    expect(confirm).toContain('style: "destructive"');
    const dialog = source("components/confirm-dialog.tsx");
    expect(dialog).toContain('<Button variant="destructive" label={shown?.confirmLabel ?? ""}');
  });
});

describe("la case disparaît tout de suite, et revient si le serveur échoue", () => {
  it("refusé : une case en cours d'effacement (ou tout, pendant « tout effacer ») n'est plus montrée ; permis : retirée de la liste d'attente, elle revient à sa place", () => {
    const entries = [entry("a"), entry("b"), entry("c")];
    expect(visibleHistory(entries, new Set(["b"]), false).map((e) => e.searchId)).toEqual(["a", "c"]);
    expect(visibleHistory(entries, new Set(), true)).toEqual([]);
    expect(visibleHistory(entries, new Set(), false).map((e) => e.searchId)).toEqual(["a", "b", "c"]);
  });

  it("refusé : en cas d'échec (hors ligne, panne), rien n'est retenu comme effacé et le message le dit ; permis : effacée, elle ne revient pas à la relecture", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Network request failed");
      })
    );
    expect(await deleteSearch("a")).toBe("failed");
    expect(erasedLocally("a")).toBe(false);
    expect(eraseMessage("one", "failed")).toBe("L'effacement n'a pas abouti. Vérifiez votre connexion, puis réessayez.");
    answer(204);
    expect(await deleteSearch("a")).toBe("done");
    expect(erasedLocally("a")).toBe(true);
    // Une relecture partie avant l'effacement ne la remontre pas.
    expect(visibleHistory([entry("a"), entry("b")], new Set(), false).map((e) => e.searchId)).toEqual(["b"]);
    // Lot 7 (fluidité, 18 décembre 2026) : la copie suivie par l'accueil (useErasedThisVisit) donne la même règle.
    expect(visibleHistory([entry("a"), entry("b")], new Set(), false, new Set(["a"])).map((e) => e.searchId)).toEqual(["b"]);
    expect(visibleHistory([entry("a"), entry("b")], new Set(["b"]), false, new Set(["a"]))).toEqual([]);
    expect(calls.at(-1)!.init?.method).toBe("DELETE");
    expect(calls.at(-1)!.url).toMatch(/\/api\/searches\/a$/);
  });

  it("recherche en cours : 409 → « en cours », rien n'est retenu comme effacé", async () => {
    answer(409, { error: "search_running", message: "x" });
    expect(await deleteSearch("b")).toBe("running");
    expect(erasedLocally("b")).toBe(false);
    expect(eraseMessage("one", "running")).toBe(fr.retrouverPieces.eraseRunning);
  });

  it("le crochet de l'historique : la case cachée revient en cas d'échec, et rien n'est retiré de la liste avant la réponse", () => {
    const hook = source("lib/use-search-history.ts");
    const remove = hook.slice(hook.indexOf("const remove = useCallback("), hook.indexOf("const clearAll = useCallback("));
    expect(remove.indexOf("setHidden((previous) => new Set(previous).add(searchId));")).toBeLessThan(remove.indexOf("await deleteSearch(searchId)"));
    expect(remove).toMatch(/next\.delete\(searchId\);[\s\S]*?if \(result !== "done"\) return result;[\s\S]*?setEntries\(remaining\)/);
    const clearAll = hook.slice(hook.indexOf("const clearAll = useCallback("));
    expect(clearAll).toMatch(/if \(result !== "done"\) \{\n\s+setClearing\(false\);\n\s+void load\(\);\n\s+return result;/);
    // Lot 7 (fluidité, 18 décembre 2026) : les recherches effacées pendant la visite sont suivies par le crochet (une
    // recherche effacée depuis le résultat disparaît de l'accueil, même gardé par le compilateur React).
    expect(hook).toContain("const erased = useErasedThisVisit();");
    expect(hook).toContain("entries: visibleHistory(entries, hidden, clearing, erased),");
  });
});

describe("tout effacer", () => {
  it("le corps obligatoire { scope: \"all\" } part avec la demande ; échec → « failed »", async () => {
    answer(204);
    expect(await deleteAllSearches()).toBe("done");
    expect(calls[0]!.init?.method).toBe("DELETE");
    expect(calls[0]!.url).toMatch(/\/api\/searches$/);
    expect(JSON.parse(String(calls[0]!.init?.body))).toEqual({ scope: "all" });
    answer(500, { error: "internal_error", message: "x" });
    expect(await deleteAllSearches()).toBe("failed");
    // Un message court, sans point final (glossaire).
    expect(eraseMessage("all", "done")).toBe("Historique effacé");
  });

  it("tout effacé → aucune ligne, aucun champ accroché (lib/history-rows.ts inchangé)", () => {
    const rows = historyRows([], false);
    expect(rows).toEqual([]);
    expect(historyStickyIndices(rows, true)).toEqual([]);
  });
});

describe("textes FR et EN", () => {
  it("mêmes clés, aucun texte vide, « vous » en français ; aucun mot interdit", () => {
    expect(Object.keys(en.retrouverPieces).filter((k) => k.startsWith("erase")).sort()).toEqual(Object.keys(fr.retrouverPieces).filter((k) => k.startsWith("erase")).sort());
    for (const value of [...Object.entries(fr.retrouverPieces).filter(([k]) => k.startsWith("erase")).map(([, v]) => v), ...Object.entries(en.retrouverPieces).filter(([k]) => k.startsWith("erase")).map(([, v]) => v)]) {
      expect(typeof value === "string" && value.trim().length > 0).toBe(true);
      expect(String(value)).not.toMatch(/authentique|promotion|prix de référence/i);
    }
    expect(fr.retrouverPieces.eraseOneAlertBody).toContain("votre");
    for (const body of [fr.retrouverPieces.eraseOneAlertBody, fr.retrouverPieces.eraseAllAlertBody]) expect(body).not.toMatch(/\btu\b|\bton\b|\btes\b/);
    setActiveLocale("en");
    // Glossaire : « Delete » une recherche, « Clear » tout l'historique (comme Safari).
    expect(eraseAlertText("one", false).title).toBe("Delete this search?");
    expect(eraseMessage("all", "done")).toBe("History cleared");
  });
});
