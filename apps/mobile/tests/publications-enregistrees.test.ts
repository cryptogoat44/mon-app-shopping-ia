import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CollectionSummary, Post } from "@monapp/shared-types";

// Publications enregistrées (lot « vie sociale », migration 0048), côté app :
// l'état du signet (affiché tout de suite, confirmé ou annulé), les choix de
// la feuille « Ranger dans une collection », l'adresse de la liste, ce que
// l'app lit de l'état des collections, les appels au serveur, les textes et
// la politique de confidentialité. Sans rendu ; `fetch` est simulé.
vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.exemple.test";
});
vi.mock("../src/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "jeton-factice" } } }) } } }));
const tracked = vi.hoisted(() => [] as string[]);
vi.mock("../src/lib/analytics", () => ({ track: vi.fn((event: string) => tracked.push(event)), setAnalyticsConsent: vi.fn() }));
vi.mock("../src/lib/image-file", () => ({ imageFileFromUri: vi.fn(async () => new Blob(["photo"], { type: "image/jpeg" })) }));

import { setActiveLocale } from "../src/i18n";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { privacyPolicy } from "../src/legal/confidentialite";
import { privacyPolicyEn } from "../src/legal/confidentialite.en";
import { ApiError } from "../src/lib/api-error";
import { readCollectionsStatus } from "../src/lib/collections";
import { ANALYTICS_EVENTS } from "../src/lib/analytics-events";
import {
  NOT_SAVED,
  appendSavedPage,
  bookmarkA11y,
  bookmarkShown,
  bookmarkTapAction,
  filedMessage,
  parseSavedListParams,
  saveReducer,
  saveRequestCollection,
  saveSheetOptions,
  saveStateOf,
  savedListEmptyText,
  savedListRoute,
  type SaveState,
} from "../src/lib/saved-posts";

const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
const POST = "a1000000-0000-4000-8000-000000000001";
const SUMMER = "c5000000-0000-4000-8000-000000000001";
const WINTER = "c5000000-0000-4000-8000-000000000002";
const collection = (id: string, name: string): CollectionSummary => ({ id, name, visibility: "private", itemCount: 0, createdAt: "2026-11-01T00:00:00+00:00", hidden: false });
const COLLECTIONS = [collection(SUMMER, "Été"), collection(WINTER, "Hiver")];
const post = (id: string) => ({ id }) as Post;

afterEach(() => setActiveLocale("fr"));

describe("le signet : seulement quand le serveur connaît les publications enregistrées", () => {
  it("absent d'un serveur sans 0048 (pas de `viewerHasSaved`) ; présent, plein ou vide, sinon", () => {
    expect(bookmarkShown({})).toBe(false);
    expect(bookmarkShown({ viewerHasSaved: undefined })).toBe(false);
    expect(bookmarkShown({ viewerHasSaved: false })).toBe(true);
    expect(bookmarkShown({ viewerHasSaved: true })).toBe(true);
  });

  it("l'état de départ suit le serveur ; une collection n'est lue que pour une publication enregistrée", () => {
    expect(saveStateOf({})).toEqual(NOT_SAVED);
    expect(saveStateOf({ viewerHasSaved: true, viewerSavedCollectionId: SUMMER })).toEqual({ saved: true, collectionId: SUMMER });
    expect(saveStateOf({ viewerHasSaved: true, viewerSavedCollectionId: null })).toEqual({ saved: true, collectionId: null });
    expect(saveStateOf({ viewerHasSaved: true })).toEqual({ saved: true, collectionId: null });
    expect(saveStateOf({ viewerHasSaved: false, viewerSavedCollectionId: SUMMER })).toEqual(NOT_SAVED);
  });
});

describe("l'état du signet : affiché tout de suite, confirmé par le serveur, annulé s'il refuse", () => {
  it("enregistrer : plein tout de suite, sans collection ; déjà enregistrée, la collection reste", () => {
    expect(saveReducer(NOT_SAVED, { type: "save" })).toEqual({ saved: true, collectionId: null });
    const filed: SaveState = { saved: true, collectionId: SUMMER };
    expect(saveReducer(filed, { type: "save" })).toBe(filed);
  });

  it("ranger : dans une collection, ailleurs, nulle part ; retirer : vide", () => {
    let state = saveReducer(NOT_SAVED, { type: "file", collectionId: SUMMER });
    expect(state).toEqual({ saved: true, collectionId: SUMMER });
    state = saveReducer(state, { type: "file", collectionId: WINTER });
    expect(state).toEqual({ saved: true, collectionId: WINTER });
    state = saveReducer(state, { type: "file", collectionId: null });
    expect(state).toEqual({ saved: true, collectionId: null });
    expect(saveReducer(state, { type: "unsave" })).toEqual(NOT_SAVED);
  });

  it("la réponse du serveur fait foi ; un refus ramène exactement l'état d'avant le geste", () => {
    const before: SaveState = { saved: true, collectionId: SUMMER };
    const optimistic = saveReducer(before, { type: "unsave" });
    expect(saveReducer(optimistic, { type: "rollback", state: before })).toEqual(before);
    expect(saveReducer({ saved: true, collectionId: null }, { type: "confirmed", state: { saved: true, collectionId: WINTER } })).toEqual({ saved: true, collectionId: WINTER });
  });

  it("la publication relue fait foi : le signet se recale (enregistrée ou rangée ailleurs) ; rien ne change si l'état est le même", () => {
    const current: SaveState = { saved: true, collectionId: SUMMER };
    expect(saveReducer(current, { type: "synced", state: { saved: true, collectionId: SUMMER } })).toBe(current);
    expect(saveReducer(NOT_SAVED, { type: "synced", state: { saved: true, collectionId: SUMMER } })).toEqual({ saved: true, collectionId: SUMMER });
    expect(saveReducer(current, { type: "synced", state: { saved: true, collectionId: WINTER } })).toEqual({ saved: true, collectionId: WINTER });
    expect(saveReducer(current, { type: "synced", state: NOT_SAVED })).toEqual(NOT_SAVED);
  });

  it("un signet resté en retard ne sort jamais une publication de sa collection", () => {
    // Le fil : P n'est pas enregistrée. Sur l'écran de la publication, le membre la range dans « Été » ;
    // au retour, le fil relu dit « enregistrée, dans Été » à la même carte.
    const shown = saveStateOf({ viewerHasSaved: false });
    const reread = saveStateOf({ viewerHasSaved: true, viewerSavedCollectionId: SUMMER });
    // Recalée, la carte montre le signet plein : le toucher ouvre les choix, rien n'est envoyé.
    expect(bookmarkTapAction(saveReducer(shown, { type: "synced", state: reread }))).toBe("openSheet");
    // Même encore en retard (signet vide) : le toucher enregistre SANS collection envoyée,
    // et le serveur garde « Été » (la réponse le dit, la carte le confirme).
    expect(bookmarkTapAction(shown)).toBe("save");
    expect(saveRequestCollection("save")).toBeUndefined();
    const optimistic = saveReducer(shown, { type: "save" });
    expect(saveReducer(optimistic, { type: "confirmed", state: { saved: true, collectionId: SUMMER } })).toEqual(reread);
    // Un choix de la feuille envoie la collection, ou null pour « Sans collection ».
    expect(saveRequestCollection({ collectionId: WINTER })).toBe(WINTER);
    expect(saveRequestCollection({ collectionId: null })).toBeNull();
  });

  it("le toucher enregistre une publication qui ne l'est pas, et ouvre les choix d'une publication enregistrée (le même chemin sur le site)", () => {
    expect(bookmarkTapAction(NOT_SAVED)).toBe("save");
    expect(bookmarkTapAction({ saved: true, collectionId: null })).toBe("openSheet");
  });

  it("pour les lecteurs d'écran : l'état dans le libellé, et ce que fait le toucher quand il ouvre les choix", () => {
    expect(bookmarkA11y(NOT_SAVED)).toEqual({ label: "Enregistrer la publication", hint: undefined });
    // Charte d'homogénéité (R30, glossaire du 16 décembre 2026) : « Ajouter à une collection », jamais « Ranger ».
    expect(bookmarkA11y({ saved: true, collectionId: null })).toEqual({ label: "Publication enregistrée", hint: "Ouvre les choix\u00a0: l'ajouter à une collection, ou la retirer." });
    setActiveLocale("en");
    expect(bookmarkA11y(NOT_SAVED).label).toBe("Save post");
    expect(bookmarkA11y({ saved: true, collectionId: null }).label).toBe("Post saved");
  });
});

describe("la feuille « Ranger dans une collection »", () => {
  it("ses collections dans leur ordre, puis « Sans collection », puis « Retirer des enregistrées » ; un seul choix coché", () => {
    const options = saveSheetOptions(COLLECTIONS, { saved: true, collectionId: WINTER });
    expect(options.map((option) => [option.kind, option.label, option.selected])).toEqual([
      ["collection", "Été", false],
      ["collection", "Hiver", true],
      ["none", "Sans collection", false],
      ["remove", "Retirer des enregistrées", false],
    ]);
    expect(saveSheetOptions(COLLECTIONS, { saved: true, collectionId: null }).filter((option) => option.selected).map((option) => option.kind)).toEqual(["none"]);
  });

  it("une publication pas encore enregistrée (appui long) : rien de coché, et pas de « Retirer »", () => {
    const options = saveSheetOptions(COLLECTIONS, NOT_SAVED);
    expect(options.map((option) => option.kind)).toEqual(["collection", "collection", "none"]);
    expect(options.some((option) => option.selected)).toBe(false);
  });

  it("collections illisibles : les deux derniers choix restent ; une collection disparue n'est pas cochée (« Sans collection » non plus)", () => {
    expect(saveSheetOptions(null, { saved: true, collectionId: null }).map((option) => option.kind)).toEqual(["none", "remove"]);
    expect(saveSheetOptions([collection(SUMMER, "Été")], { saved: true, collectionId: WINTER }).some((option) => option.selected)).toBe(false);
  });

  it("le message après un choix nomme la collection ; sans collection, le dit", () => {
    // Charte (R30) : « Ajouter à une collection » (guillemets avec espaces insécables).
    expect(filedMessage(SUMMER, COLLECTIONS)).toBe("Ajoutée à «\u00a0Été\u00a0»");
    expect(filedMessage(null, COLLECTIONS)).toBe("Enregistrée sans collection");
    expect(filedMessage(SUMMER, null)).toBe("Enregistrée");
    setActiveLocale("en");
    expect(filedMessage(WINTER, COLLECTIONS)).toBe("Added to “Hiver”");
  });

  it("le composant : boutons radio dans un groupe, « Retirer » à part, collections relues à chaque ouverture", () => {
    const sheet = read("components/save-post-sheet.tsx");
    expect(sheet).toContain('accessibilityRole="radiogroup"');
    expect(sheet).toContain('accessibilityRole="radio"');
    // Charte (croquis 27) : les lignes communes de la feuille, la coche sur le choix en cours.
    expect(sheet).toContain("checked={option.selected}");
    expect(sheet).toContain("<Sheet visible={visible} onClose={onClose} title={t.savedPosts.sheetTitle}");
    expect(sheet).not.toContain("t.common.close");
    expect(sheet).toContain("fetchCollections()");
    expect(sheet).toContain("if (!visible) return;");
    expect(sheet).toContain("t.savedPosts.privateNote");
  });
});

describe("la carte d'une publication", () => {
  const card = read("components/post-card.tsx");

  // Croquis 24 « Publication » (charte d'homogénéité, 16 décembre 2026) : le cœur, les commentaires, « Envoyer », puis le
  // signet tout à droite ; « Partager » est passé dans le menu de la publication (« ••• » et appui long).
  it("le signet est au bout de la rangée des actions (croquis 24), « Partager » dans le menu de la publication", () => {
    const actions = card.slice(card.indexOf("<View style={styles.actions}>"), card.indexOf("{withBookmark ? (\n        <SavePostSheet"));
    expect(card).toContain('actions.push({ key: "share", label: t.post.share, systemImage: "square.and.arrow.up", onPress: () => void share() });');
    const order = ["bouton-jaime", "t.comments.countLabel", "envoyer-publication", "bouton-enregistrer"].map((marker) => actions.indexOf(marker));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("caché sans 0048 ; affiché tout de suite, annulé avec la phrase du serveur ; l'appui long ouvre les choix", () => {
    expect(card).toContain("const withBookmark = bookmarkShown(post);");
    expect(card).toContain("{withBookmark ? (");
    expect(card).toContain('dispatchSave({ type: "rollback", state: before });');
    expect(card).toContain("e instanceof ApiError ? e.message");
    expect(card).toContain("onLongPress={() => setSaveSheetOpen(true)}");
    // Avec VoiceOver, l'action « Ranger » fait la même chose que l'appui long.
    expect(card).toContain('accessibilityActions={[{ name: "file", label: t.savedPosts.file }]}');
    expect(card).toContain("accessibilityLabel={bookmarkA11y(saveState).label}");
    // L'auteur n'apprend rien : aucun compteur d'enregistrements n'est affiché.
    expect(card).not.toMatch(/saveCount|savedCount/);
  });

  it("le signet suit la publication relue (même carte, fil relu), jamais pendant une demande ; un simple toucher n'envoie aucune collection", () => {
    expect(card).toContain('if (!saveBusy) dispatchSave({ type: "synced", state: saveStateOf(post) });');
    expect(card).toContain("}, [post.viewerHasSaved, post.viewerSavedCollectionId]);");
    expect(card).toContain("await savePost(post.id, saveRequestCollection(action), { firstSave: !before.saved });");
    // L'ancien calcul renvoyait null depuis un signet en retard, et sortait la publication de sa collection.
    expect(card).not.toContain("before.saved ? before.collectionId : null");
  });
});

describe("la liste « Publications enregistrées »", () => {
  it("l'adresse : toutes, ou celles d'une de ses collections ; un identifiant qui n'en est pas un ne demande rien au serveur", () => {
    // Croquis 40 (16 décembre 2026) : la puce Publications d'Enregistrements ; l'ancienne adresse y mène.
    expect(savedListRoute()).toEqual({ pathname: "/enregistrements", params: { section: "publications" } });
    expect(savedListRoute(SUMMER)).toEqual({ pathname: "/enregistrements", params: { section: "publications", collection: SUMMER } });
    expect(parseSavedListParams({})).toEqual({ collectionId: null });
    expect(parseSavedListParams({ collection: "" })).toEqual({ collectionId: null });
    expect(parseSavedListParams({ collection: SUMMER.toUpperCase() })).toEqual({ collectionId: SUMMER });
    expect(parseSavedListParams({ collection: "../profil" })).toBeNull();
    expect(parseSavedListParams({ collection: ["a", "b"] })).toBeNull();
  });

  it("la phrase d'une liste vide, et une page ajoutée sans doublon", () => {
    expect(savedListEmptyText(false)).toBe(fr.savedPosts.listEmpty);
    expect(savedListEmptyText(true)).toBe("Aucune publication rangée dans cette collection");
    expect(appendSavedPage([post("a"), post("b")], [post("b"), post("c")]).map((value) => value.id)).toEqual(["a", "b", "c"]);
  });

  it("l'écran : la règle des pages vides des listes de membres, « Réessayer », vous seul, relu au retour", () => {
    // Croquis 40 (16 décembre 2026) : la grille est l'onglet Publications d'Enregistrements (components/saved-posts-grid.tsx) ;
    // l'ancienne adresse /enregistrees y mène (« ?collection=… » compris), un identifiant faux revient au Profil.
    const screen = read("components/saved-posts-grid.tsx");
    const old = read("app/(app)/enregistrees.tsx");
    const hub = read("app/(app)/enregistrements.tsx");
    expect(screen).toContain("nextEmptyStreak(");
    expect(screen).toContain("loadsWithoutTap(emptyStreak)");
    expect(screen).toContain("<LoadFailure");
    expect(screen).toContain("t.savedPosts.privateNote");
    expect(screen).toContain("useFocusEffect(");
    expect(old).toContain('<Redirect href="/profile" />');
    expect(old).toContain("return <Redirect href={savedListRoute(target.collectionId)} />;");
    expect(hub).toContain('if (!target) return <Redirect href="/profile" />;');
    // Charte d'homogénéité (16 décembre 2026) : la barre commune des écrans poussés (R11), l'écran vide commun (R16) ;
    // l'appui long sur une case ouvre le menu d'iOS (R4) : « Retirer des enregistrées » enlève la case tout de suite et
    // la remet si le serveur refuse, avec un message (R26) ; « Partager ».
    expect(hub).toMatch(/<PushedHeader\s+onBack=\{onBack\}\s+title=\{t\.savedHub\.title\}/);
    expect(hub).toContain("<SavedPostsGrid collectionId={null} scrollProps={scrollProps} />");
    // Les publications d'une collection : leur écran, sous la barre « Publications enregistrées », comme avant.
    expect(hub).toContain("<PushedHeader onBack={onBack} title={t.savedPosts.listTitle} scrolled={scrolled} />");
    expect(hub).toContain("<SavedPostsGrid collectionId={collectionId} scrollProps={scrollProps} />");
    // Point 41 (retours du build 12, 17 décembre 2026) : la largeur calculée de la case, donnée au menu d'iOS. Version 6 :
    // trois colonnes égales, 6 points entre elles (lib/piece-grid.ts), la même largeur sur la case et sur son menu.
    expect(screen).toContain("const cellWidth = pieceSmallCellWidth(windowWidth, PROFILE_GRID_MAX_WIDTH);");
    expect(read("lib/piece-grid.ts")).toContain("export const PIECE_GRID_SMALL = { columns: 3, gap: 6, rowGap: 6, margin: space.page } as const;");
    expect(screen).toContain("<View key={post.id} style={{ width: cellWidth }}>");
    expect(screen).toContain("<ActionContextMenu actions={cellActions(post)} width={cellWidth}>");
    expect(screen).toContain('{ key: "unsave", label: t.savedPosts.unsave, systemImage: "bookmark", onPress: () => void unsave(post) }');
    // Croquis 41 « Annuler plutôt que confirmer » (16 décembre 2026) : la case est cachée tout de suite, « Annuler » 4 s ;
    // le serveur n'est appelé qu'à la fin du message ; un refus la remet à sa place, avec sa phrase.
    expect(screen).toContain('kind: "savedPost",');
    expect(screen).toContain("send: () => unsavePost(post.id),");
    // Retours du build 11 (point 9) : la grille est posée dès le premier chargement (sa roue tourne en haut).
    expect(screen).toContain('const shownPosts = (posts ?? []).filter((post) => !removalHidden("savedPost", post.id));');
    expect(screen).toContain("data={pieceRows(shownPosts, PIECE_GRID_SMALL.columns)}");
    expect(screen).toContain("failedMessage: (e) => (e instanceof ApiError ? e.message : t.savedPosts.unsaveError),");
    expect(screen).toContain("title={savedListEmptyText(collectionId !== null)}");
  });

  it("l'entrée, sous les Envies, et le lien d'une collection : seulement quand le serveur les connaît", () => {
    const panel = read("components/wishlist-panel.tsx");
    // Croquis 40 (16 décembre 2026) : l'entrée d'Enregistrements (Pièces et Reçues toujours) ; son onglet Publications
    // n'existe que quand le serveur connaît les publications enregistrées (lib/saved-hub.ts). Version 6 : l'entrée est le
    // titre des envies du Profil, « Enregistrements › ».
    expect(panel).toMatch(/<SectionTitle\s+title=\{t\.savedHub\.title\}\s+open=\{\{ onPress: \(\) => router\.push\(savedHubRoute\(\)\),/);
    expect(read("lib/saved-hub.ts")).toContain('section === "posts" ? status.enabled && status.savedPosts === true');
    // Retours du build 2 : le lien d'une collection passe dans le « … » de la collection choisie. Charte d'homogénéité
    // (R2, R4, 16 décembre 2026) : une action de son menu d'iOS (et de l'appui long sur sa couverture), seulement quand le
    // serveur connaît les publications enregistrées.
    expect(panel).toMatch(/\.\.\.\(collectionsAvailable\.savedPosts\s+\? \[\{ key: "posts", label: t\.collections\.ownOptionsPosts, systemImage: "bookmark" as const, onPress: \(\) => router\.push\(savedListRoute\(collection\.id\)\) \}\]\s+: \[\]\)/);
    expect(panel.match(/collectionsAvailable\.savedPosts\s+\?/g)).toHaveLength(1);
    // Version 6 : la même action à l'appui long sur sa couverture, à la même condition.
    const covers = read("components/collections-grid.tsx");
    expect(covers).toMatch(/\.\.\.\(status\.savedPosts\s+\? \[\{ key: "posts", label: t\.collections\.ownOptionsPosts, systemImage: "bookmark" as const, onPress: \(\) => router\.push\(savedListRoute\(collection\.id\)\) \}\]\s+: \[\]\)/);
    expect(covers).toContain("<ActionContextMenu actions={actionsOf(collection)} title={collectionState(collection)} width={cellWidth}>");
  });

  it("l'état des collections : `savedPosts` n'est gardé que vrai, et seulement avec les collections", () => {
    expect(readCollectionsStatus({ enabled: true, reportable: true, savedPosts: true })).toEqual({ enabled: true, reportable: true, savedPosts: true });
    expect(readCollectionsStatus({ enabled: true, reportable: true, savedPosts: false })).toEqual({ enabled: true, reportable: true });
    expect(readCollectionsStatus({ enabled: true, reportable: true })).toEqual({ enabled: true, reportable: true });
    expect(readCollectionsStatus({ enabled: false, savedPosts: true })).toEqual({ enabled: false, reportable: false });
    expect(readCollectionsStatus({ enabled: true, savedPosts: "oui" })).toEqual({ enabled: true, reportable: false });
  });
});

describe("appels au serveur", () => {
  function serveur(reponse: unknown = {}, status = 200) {
    const demandes: { method: string; chemin: string; corps: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        demandes.push({ method: init?.method ?? "GET", chemin: url.replace("https://api.exemple.test", ""), corps: typeof init?.body === "string" ? JSON.parse(init.body) : null });
        return new Response(status === 204 ? null : JSON.stringify(reponse), { status });
      })
    );
    return demandes;
  }
  beforeEach(() => {
    vi.unstubAllGlobals();
    tracked.length = 0;
  });
  afterEach(() => vi.unstubAllGlobals());

  it("enregistrer : PUT avec la collection (null : sans ; absente pour un simple toucher) ; l'événement « post_saved » seulement au premier enregistrement, sans rien d'autre", async () => {
    const { savePost } = await import("../src/lib/api");
    const demandes = serveur({ saved: true, collectionId: SUMMER });
    expect(await savePost(POST, SUMMER, { firstSave: true })).toEqual({ saved: true, collectionId: SUMMER });
    await savePost(POST, null);
    await savePost(POST);
    await savePost(POST, undefined);
    expect(demandes).toEqual([
      { method: "PUT", chemin: `/api/posts/${POST}/save`, corps: { collectionId: SUMMER } },
      { method: "PUT", chemin: `/api/posts/${POST}/save`, corps: { collectionId: null } },
      { method: "PUT", chemin: `/api/posts/${POST}/save`, corps: {} },
      { method: "PUT", chemin: `/api/posts/${POST}/save`, corps: {} },
    ]);
    expect(tracked).toEqual(["post_saved"]);
    expect(ANALYTICS_EVENTS.post_saved).toEqual({});
  });

  it("retirer : DELETE ; la liste : le curseur et la collection dans l'adresse", async () => {
    const { fetchSavedPosts, unsavePost } = await import("../src/lib/api");
    const demandes = serveur({ posts: [], nextCursor: null });
    await fetchSavedPosts();
    await fetchSavedPosts("2026-11-15T10:00:00.123456+00:00", SUMMER);
    serveur({}, 204);
    await unsavePost(POST);
    expect(demandes.map((demande) => [demande.method, demande.chemin])).toEqual([
      // 30 décembre 2026 : l'app dit aussi qu'elle sait écrire « Image générée par IA » sur un essai publié (« v=3 »).
      ["GET", "/api/saved-posts?v=3"],
      ["GET", `/api/saved-posts?cursor=2026-11-15T10%3A00%3A00.123456%2B00%3A00&collectionId=${SUMMER}&v=3`],
    ]);
  });

  it("un refus du serveur arrive en ApiError, avec sa phrase (montrée telle quelle par la carte)", async () => {
    const { savePost } = await import("../src/lib/api");
    serveur({ error: "saved_posts_full", message: "Vous avez atteint la limite de publications enregistrées." }, 409);
    const failure = await savePost(POST, null, { firstSave: true }).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(ApiError);
    expect((failure as ApiError).message).toBe("Vous avez atteint la limite de publications enregistrées.");
    expect(tracked).toEqual([]);
  });
});

describe("textes", () => {
  it("la section « savedPosts » est ajoutée à la fin des deux catalogues, avec les textes de la fiche", () => {
    // Puis seulement les sections des fiches suivantes (épingles, migration 0049 ; « Pour vous », 0050).
    for (const catalog of [fr, en]) {
      const keys = Object.keys(catalog);
      expect(keys.slice(keys.indexOf("savedPosts") + 1)).toEqual(["profilePins", "forYou", "activityPush", "look", "friendShelves"]);
    }
    const expected: [keyof typeof fr.savedPosts, string, string][] = [
      ["save", "Enregistrer", "Save"],
      ["unsave", "Retirer des enregistrées", "Remove from saved"],
      ["saved", "Enregistrée", "Saved"],
      // Charte (R30, glossaire du 16 décembre 2026) : « Ajouter à une collection », comme en anglais et pour les envies.
      ["file", "Ajouter à une collection", "Add to a collection"],
      ["sheetTitle", "Ajouter à une collection", "Add to a collection"],
      ["noCollection", "Sans collection", "No collection"],
      ["listTitle", "Publications enregistrées", "Saved posts"],
      // Charte d'homogénéité (R16, croquis 26, 16 décembre 2026) : l'écran vide commun, un titre court puis une phrase.
      ["listEmpty", "Aucune publication enregistrée", "No saved posts yet"],
      ["listEmptyHint", "Touchez le signet sous une publication pour la retrouver ici.", "Tap the bookmark under a post to find it here."],
      // Version 6 : le titre d'un écran vide, sans point.
      ["collectionEmpty", "Aucune publication rangée dans cette collection", "No posts in this collection"],
      ["privateNote", "Vous seul voyez vos publications enregistrées.", "Only you can see your saved posts."],
      ["savedLabel", "Publication enregistrée", "Post saved"],
      ["notSavedLabel", "Enregistrer la publication", "Save post"],
    ];
    for (const [key, french, english] of expected) {
      expect(fr.savedPosts[key], key).toBe(french);
      expect(en.savedPosts[key], key).toBe(english);
    }
    // Jamais de tutoiement.
    for (const text of Object.values(fr.savedPosts)) expect(typeof text === "string" ? text : (text as (a: string) => string)("Été"), "tutoiement").not.toMatch(/\b(tu|toi|ton|ta|tes)\b/i);
  });

  it("la politique de confidentialité le dit, en français et en anglais (sans changer de version)", () => {
    const frText = JSON.stringify(privacyPolicy);
    const enText = JSON.stringify(privacyPolicyEn);
    expect(frText).toContain(
      "Vous pouvez enregistrer une publication pour la retrouver, et la ranger dans une de vos collections. Vos publications enregistrées ne sont visibles que par vous : ni leur auteur ni vos amis ne les voient. Une publication enregistrée disparaît de votre liste si vous n'avez plus le droit de la voir."
    );
    expect(enText).toContain(
      "You can save a post to find it again, and add it to one of your collections. Your saved posts are visible only to you: neither their author nor your friends can see them. A saved post disappears from your list if you are no longer allowed to see it."
    );
    // Parmi les données gardées, et parmi celles effacées avec le compte.
    expect(frText.match(/publications enregistrées, /g)?.length).toBeGreaterThanOrEqual(2);
    expect(enText.match(/saved posts, /g)?.length).toBeGreaterThanOrEqual(2);
    // Dans la section « Qui peut voir quoi », juste après les identifications.
    expect(frText.indexOf("Vous pouvez enregistrer une publication")).toBeGreaterThan(frText.indexOf("Une publication peut contenir jusqu'à 5 photos."));
  });
});
