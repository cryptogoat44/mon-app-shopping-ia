import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

// « Mes vidéos et photos » (build 7, voie B, lot « garder ») : les publications TÉLÉCHARGÉES sur le téléphone, gardées 30 jours.
// Build 9 (lot « branchement ») : le téléchargement est RETIRÉ (règle Apple 5.2.3) ; « Mes vidéos et photos » garde des TRACES
// (le lien, l'instant, l'élément, la copie du moment spotté : tests/traces-mes-videos.test.ts). Ce fichier garde les
// règles de l'ancien index des builds 7-8, lues une fois pour la migration (ses entrées deviennent des traces, ses
// fichiers sont effacés), et épingle l'absence de tout ce qui téléchargeait ou gardait un fichier. Les écrans sont lus
// comme du texte. Aucun contenu réel : liens, pseudos et fichiers fabriqués. Un cas refusé et un cas permis par règle.
vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.exemple.test";
});
vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("../src/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } }));
vi.mock("../src/lib/auth-context", () => ({ useAuth: () => ({ session: null }) }));
vi.mock("../src/lib/image-file", () => ({ imageFileFromUri: vi.fn() }));
vi.mock("../src/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("expo-file-system", () => {
  class Node {
    constructor(..._parts: unknown[]) {}
  }
  return { Directory: Node, File: Node, Paths: { cache: "/cache", availableDiskSpace: 0 } };
});

import * as rules from "../src/lib/media-library-rules";
import { LIBRARY_TTL_MS, emptyIndex, expiresAt, isExpired, libraryKey, libraryKind, ownerFolder, parseIndex, serializeIndex, strangerFolders, tracesFromLegacy, type LibraryEntry } from "../src/lib/media-library-rules";
import * as library from "../src/lib/media-library";
import * as webLibrary from "../src/lib/media-library.web";
import { ANALYTICS_EVENTS, sanitizeProps } from "../src/lib/analytics-events";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { eraseAlertText } from "../src/lib/history-erase";

const SRC = join(__dirname, "../src");
const source = (path: string) => readFileSync(join(SRC, path), "utf8");
const code = (path: string) =>
  source(path)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

const MB = 1024 * 1024;
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 5, 12);
const USER = "11111111-2222-3333-4444-555555555555";
const OTHER = "99999999-8888-7777-6666-555555555555";
const REEL = "https://www.instagram.com/reel/AbCdEf12345/";
const POST = "https://www.instagram.com/p/XyZ98765abc/";
const TIKTOK = "https://www.tiktok.com/@exemple/video/7300000000000000001";

function entry(id: string, patch: Partial<LibraryEntry> = {}): LibraryEntry {
  return {
    id,
    key: "instagram:AbCdEf12345",
    url: REEL,
    platform: "instagram",
    creatorHandle: null,
    files: [{ name: "video-1.mp4", kind: "video", bytes: 10 * MB, width: 720, height: 1280, durationSeconds: 12 }],
    poster: { name: "affiche.jpg", bytes: 20_000 },
    bytes: 10 * MB + 20_000,
    importedAt: NOW - DAY,
    lastOpenedAt: NOW - DAY,
    moments: [],
    ...patch,
  };
}

// ---- L'ancien index (builds 7-8), lu pour la migration ----

describe("règles : comptes et liens", () => {
  it("refusé : un identifiant de compte qui pourrait désigner un autre chemin ; permis : un identifiant ordinaire", () => {
    for (const bad of ["../autre", "a/b", "", null, undefined, "x".repeat(65)]) expect(ownerFolder(bad as string)).toBeNull();
    expect(ownerFolder(USER)).toBe(USER);
    expect(strangerFolders([USER, OTHER, "vieux"], USER)).toEqual([OTHER, "vieux"]);
    expect(strangerFolders([USER, OTHER], null)).toEqual([USER, OTHER]);
  });

  it("le même lien, avec ou sans paramètres de suivi, a la même clé ; un lien inconnu n'en a pas", () => {
    expect(libraryKey(`${REEL}?igsh=suivi&utm_source=x`)).toMatchObject({ key: "instagram:AbCdEf12345", url: REEL });
    expect(libraryKey(TIKTOK)?.key).toBe("tiktok:7300000000000000001");
    expect(libraryKey("https://exemple.test/video")).toBeNull();
  });
});

describe("règles : l'ancien index, lu une fois pour la migration", () => {
  it("refusé : JSON cassé, autre version, autre compte → illisible ; permis : l'index du compte", () => {
    expect(parseIndex("{cassé", USER)).toBeNull();
    expect(parseIndex(JSON.stringify({ v: 2, owner: USER, entries: [] }), USER)).toBeNull();
    expect(parseIndex(JSON.stringify({ v: 1, owner: OTHER, entries: [] }), USER)).toBeNull();
    expect(parseIndex(null, USER)).toEqual(emptyIndex(USER));
    const index = { v: 1, owner: USER, entries: [entry("m_a")] };
    expect(parseIndex(serializeIndex(index), USER)).toEqual(index);
  });

  it("refusé : une entrée dont l'adresse n'est pas le lien public de la publication (adresse d'un fichier), un nom de fichier qui sort du dossier, un doublon", () => {
    const cdn = entry("m_b", { url: "https://scontent.cdninstagram.com/v/fabrique.mp4" });
    const escape = entry("m_c", { key: "instagram:XyZ98765abc", url: POST, files: [{ name: "../../vol.mp4", kind: "video", bytes: 1, width: null, height: null, durationSeconds: null }] });
    const twin = entry("m_d");
    const parsed = parseIndex(JSON.stringify({ v: 1, owner: USER, entries: [entry("m_a"), cdn, escape, twin] }), USER)!;
    expect(parsed.entries.map((e) => e.id)).toEqual(["m_a"]);
  });

  it("30 jours à partir de l'import : une entrée expirée ne devient pas une trace ; permis : une entrée récente, avec ses moments", () => {
    const old = entry("m_old", { importedAt: NOW - LIBRARY_TTL_MS, lastOpenedAt: NOW });
    const young = entry("m_young", { key: "instagram:XyZ98765abc", url: POST, importedAt: NOW - 29 * DAY, moments: [{ searchId: "s1", itemIndex: 0, seconds: 3.4, searchedAt: NOW - DAY }] });
    expect(isExpired(old, NOW)).toBe(true);
    expect(expiresAt(young)).toBe(NOW + DAY);
    const traces = tracesFromLegacy({ v: 1, owner: USER, entries: [old, young] }, NOW);
    expect(traces.map((trace) => trace.url)).toEqual([POST]);
  });

  it("la sorte : une vidéo seule, une photo, plusieurs éléments", () => {
    expect(libraryKind([{ kind: "video" }])).toBe("video");
    expect(libraryKind([{ kind: "photo" }])).toBe("photo");
    expect(libraryKind([{ kind: "photo" }, { kind: "video" }])).toBe("photos");
  });
});

// ---- Build 9 : plus rien n'est téléchargé ni gardé en fichier ----

describe("build 9 : le téléchargement et la garde des fichiers sont retirés", () => {
  it("refusé : les règles du téléchargement (garder, reconnaître un fichier, plafonds des fichiers, avancement, moments de l'ancien index)", () => {
    for (const name of ["planKeep", "checkRemote", "sniffType", "typeMatches", "itemFileName", "itemTooLarge", "overallProgress", "addMoment", "forgetSearchPlan", "planSweep", "normalizeMoment", "keptView", "visibleEntries", "entryIntact", "momentFor", "DOWNLOAD_CONCURRENCY", "MIN_FREE_BYTES", "ENTRY_MAX_BYTES", "LIBRARY_MAX_BYTES", "PARTIAL_PREFIX", "SESSION_PREFIX"]) {
      expect(name in rules, name).toBe(false);
    }
  });

  it("refusé : obtenir, télécharger, rouvrir un fichier gardé, noter un moment sur un fichier (téléphone et site)", () => {
    for (const name of ["importMedia", "findKept", "mediaForSearch", "recordMoment"]) {
      expect(name in library, name).toBe(false);
      expect(name in webLibrary, name).toBe(false);
    }
    expect(code("lib/media-library.ts")).not.toMatch(/downloadFileAsync|fetch\(|makePoster|expo-image-manipulator|expo-video/);
  });

  it("permis : les fonctions publiques passent toutes par les traces ; la migration lit l'ancien index puis efface ses fichiers", () => {
    const store = code("lib/media-library.ts");
    for (const [name, trace] of [["listKept", "listTraces"], ["remove", "removeTrace"], ["removeAll", "removeAllTraces"], ["forgetSearch", "forgetTrace"], ["sweep", "sweepTraces"]]) {
      expect(store).toMatch(new RegExp(`export async function ${name}\\([^)]*\\)[^{]*\\{\\s*return ${trace}\\(`));
    }
    expect(store).toContain("return keepOnlyTraceOwner(userId);");
    expect(store).toContain("const incoming = tracesFromLegacy(readIndex(owner), Date.now());");
    expect(store).toContain("for (const name of childNames(dir)) deleteChild(dir, name);");
  });

  it("le site ne garde rien : chaque fonction répond « rien »", async () => {
    expect(await webLibrary.listKept(USER)).toEqual([]);
    expect(await webLibrary.traceForSearch(USER, "s1")).toBeNull();
    expect(await webLibrary.anotherPieceFor(USER, "s1")).toBeNull();
    expect(source("lib/media-library.web.ts")).not.toMatch(/expo-file-system|fetch\(/);
  });
});

// ---- Écrans, textes, statistiques (lus comme du texte) ----

describe("branchements", () => {
  it("« Mes vidéos et photos » est sur l'accueil, juste au-dessus de « Récemment spottées » ; la ligne de Réglages après l'effacement de l'historique", () => {
    const home = source("app/(app)/(tabs)/index.tsx");
    expect(home.indexOf("<MyVideosRow />")).toBeGreaterThan(-1);
    expect(home.indexOf("<MyVideosRow />")).toBeLessThan(home.indexOf("<HistoryHeader history={history} />"));
    const row = source("components/my-videos-row.tsx");
    expect(row).toContain("if (items.length === 0) return null;");
    // Le toucher rouvre le lecteur officiel au dernier moment spotté (la trace), sinon le lien seul.
    expect(row).toContain('if (item.lastSearchId) return router.push({ pathname: "/spot/lecteur", params: { url: item.url, search: item.lastSearchId } });');
    // Charte d'homogénéité (R4, 16 décembre 2026) : l'appui long ouvre le menu de l'affiche (« Rouvrir », « Retirer » en
    // rouge) ; VoiceOver garde les deux actions.
    // Point 41 (retours du build 12, 17 décembre 2026) : la largeur fixe de l'affiche, donnée au menu d'iOS.
    expect(row).toContain("<ActionContextMenu actions={actions} width={POSTER_WIDTH}>");
    expect(row).toContain('{ key: "remove", label: t.retrouverPieces.library.removeAction, systemImage: "minus.circle", destructive: true, onPress: onRemove },');
    // Croquis 41 « Annuler plutôt que confirmer » (16 décembre 2026) : plus de question, l'affiche part tout de suite avec
    // « Annuler » 4 s ; la trace ne quitte le téléphone qu'à la fin du message (tests/annuler-plutot.test.ts).
    expect(row).not.toContain("confirmMediaRemove(");
    expect(row).toContain('kind: "media",');
    expect(row).toContain("send: () => remove(userId, item.id),");
    expect(row).toContain('const items = kept.filter((item) => !removalHidden("media", item.id));');
    expect(row).toContain("setTimeout(() => void sweep(userId), SWEEP_DELAY_MS)");
    const settings = source("app/(app)/settings.tsx");
    expect(settings.indexOf("<MediaLibrarySetting />")).toBeGreaterThan(settings.indexOf("<HistoryEraseSetting />"));
    expect(source("components/media-library-setting.tsx")).toContain("if (items.length === 0 || !userId) return null;");
  });

  it("décision B du fondateur (15 décembre 2026) : la déconnexion GARDE tout ; la suppression du compte retire tout AVANT de fermer la session ; un autre compte connecté efface les dossiers des autres", () => {
    const auth = source("lib/auth-context.tsx");
    const close = auth.slice(auth.indexOf("const closeSession = useCallback"));
    expect(close.indexOf("if (erasePhone) await keepOnlyOwner(null).catch(() => {});")).toBeGreaterThan(-1);
    expect(close.indexOf("if (erasePhone) await keepOnlyOwner(null)")).toBeLessThan(close.indexOf("await supabase.auth.signOut("));
    expect(auth).toContain("const signOut = useCallback(() => closeSession(false), [closeSession]);");
    expect(auth).toContain("const signOutAfterDeletion = useCallback(() => closeSession(true), [closeSession]);");
    // Personne de connecté : rien n'est effacé ; un compte connecté : seuls ses dossiers restent.
    expect(auth).toContain("if (current) void keepOnlyOwner(current).catch(() => {});");
    expect(auth.match(/keepOnlyOwner\(null\)/g)).toHaveLength(1);
    expect(source("app/(app)/settings.tsx")).toContain("<DeleteAccountSection onDeleted={signOutAfterDeletion} />");
  });

  it("les effacements de l'historique retirent les traces, seulement après la réponse « fait » du serveur", () => {
    const sheet = source("components/history-erase-sheet.tsx");
    expect(sheet).toContain('if (result === "done" && userId) await (current.scope === "one" ? forgetSearch(userId, current.searchId) : removeAll(userId, "history")).catch(() => {});');
    expect(source("components/history-erase-setting.tsx")).toContain('if (result === "done" && userId) await removeAll(userId, "history").catch(() => {});');
  });

  it("le lien des résultats : un seul chemin de code ; lecteur.tsx et result.tsx ne lisent pas la bibliothèque eux-mêmes", () => {
    for (const file of ["app/(app)/spot/result.tsx", "app/(app)/spot/lecteur.tsx"]) expect(code(file)).not.toMatch(/media-library|MyVideosRow/);
    expect(source("app/(app)/spot/result.tsx")).toContain('import { AnotherPieceButton, openAnotherPiece, useAnotherPieceLookup } from "@/components/another-piece-link";');
    const link = source("components/another-piece-link.tsx");
    // Ménage avant le build 16 : le composant AnotherPieceLink, que plus aucun écran n'affichait, est retiré (avec son
    // « if (!target) return null; ») ; l'écran des résultats ne montre le bouton que si la publication est retrouvée.
    expect(source("app/(app)/spot/result.tsx")).toContain("? { kind: anotherTarget.kind, open: () => openAnotherPiece(router, anotherTarget) }");
    expect(link).toContain("...lienSouligne");
    expect(link).toContain('router.push({ pathname: "/spot/lecteur", params: { url: target.url, search: target.searchId } });');
  });
});

describe("textes FR et EN : ceux des traces (plus aucune phrase sur des vidéos gardées)", () => {
  it("mêmes clés, aucun texte vide, aucun mot interdit", () => {
    expect(Object.keys(en.retrouverPieces.library).sort()).toEqual(Object.keys(fr.retrouverPieces.library).sort());
    expect(Object.keys(en.retrouverPieces.library.traces).sort()).toEqual(Object.keys(fr.retrouverPieces.library.traces).sort());
    expect(fr.retrouverPieces.library.title).toBe("Mes vidéos et photos");
    expect(en.retrouverPieces.library.title).toBe("My videos and photos");
    expect(fr.retrouverPieces.library.another("video")).toBe("Une autre pièce de cette vidéo\u00a0›");
    for (const catalog of [fr.retrouverPieces.library.traces, en.retrouverPieces.library.traces]) {
      for (const value of Object.values(catalog)) {
        const text = typeof value === "function" ? (value as (...a: unknown[]) => string)("video", "4 janvier") : value;
        expect(String(text).trim().length).toBeGreaterThan(0);
        expect(String(text)).not.toMatch(/authentique|promotion|prix de référence|gardée|kept/i);
      }
    }
  });

  // L'alerte vraiment affichée (eraseAlertText), et non plus l'ancienne feuille, retirée avant le build 16.
  it("l'alerte « Effacer l'historique » : permis, la phrase des traces quand « Mes vidéos et photos » a quelque chose ; refusé, quand il est vide", () => {
    expect(eraseAlertText("all", false).message).not.toContain(fr.retrouverPieces.library.traces.eraseAllKept);
    expect(eraseAlertText("all", false, true).message).toContain(fr.retrouverPieces.library.traces.eraseAllKept);
    expect(eraseAlertText("one", false, true).message).toContain(fr.retrouverPieces.library.traces.eraseOneKept);
    // Refusé : la phrase des builds 7-8 (« vidéos et photos gardées »), qui serait fausse (sa clé a quitté les catalogues
    // le 16 décembre 2026 : plus aucun code ne la lisait).
    expect(eraseAlertText("all", false, true).message).not.toContain("Les vidéos et photos gardées sur ce téléphone sont aussi retirées.");
    expect(eraseAlertText("all", true, true).message).toContain(fr.retrouverPieces.eraseAllWhileSearching);
  });
});

describe("statistiques : ajouts seulement, jamais de contenu", () => {
  it("permis : les valeurs de la liste ; refusé : lien, pseudo, adresse, identifiant de recherche, platform", () => {
    expect(sanitizeProps("library_kept", { kind: "video", link_platform: "tiktok", url: REEL, handle: "exemple", platform: "ios" })).toEqual({ kind: "video", link_platform: "tiktok" });
    expect(sanitizeProps("library_removed", { how: "history", searchId: "s1" })).toEqual({ how: "history" });
    expect(sanitizeProps("library_not_kept", { reason: "autre" })).toEqual({});
    expect(sanitizeProps("library_reopened", { from: "list", kind: "photos" })).toEqual({ from: "list", kind: "photos" });
    expect(Object.keys(ANALYTICS_EVENTS).slice(-1)).toEqual(["piece_gallery_swiped"]);
    const doc = readFileSync(join(__dirname, "../STATISTIQUES.md"), "utf8");
    for (const name of ["library_kept", "library_not_kept", "library_reopened", "library_removed"]) expect(doc).toContain(`\`${name}\``);
  });

  it("refusé : le téléchargement retiré n'envoie plus « gardée » ni « pas gardée »", () => {
    for (const file of ["lib/media-library.ts", "components/my-videos-row.tsx"]) expect(code(file)).not.toMatch(/library_kept|library_not_kept/);
  });
});
