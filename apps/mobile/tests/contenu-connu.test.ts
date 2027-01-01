import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ChatMessage, ConversationThread, WishlistItemDetail } from "@monapp/shared-types";
import { KNOWN_MESSAGES, createKnownContent, createStartedReading, forgetKnownContent, isVaultDetail, isWishDetail, knownFriendCollections, knownPeople, knownWishes, messagesAfterReload, startedFriendCollections, threadToKeep, wishPreviewOf, withinTime } from "../src/lib/known-content";
import { changeCounter } from "../src/lib/attempt";

// Fluidité (30 décembre 2026, demande du fondateur) : une publication, une envie, une pièce, un profil ou une conversation
// s'ouvre avec ce que l'app a déjà, relu sans bruit derrière (lib/known-content.ts).

const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
const message = (id: string, at: number, text = id): ChatMessage => ({ id, mine: false, text, wish: null, post: null, createdAt: `2026-12-30T10:${String(at).padStart(2, "0")}:00.000Z` });

describe("la petite mémoire", () => {
  it("refusé : montrer à un compte ce qu'un autre avait lu sur ce téléphone, ou sans compte", () => {
    const known = createKnownContent<string>(3);
    known.keep("camille", "a", "de Camille");
    expect(known.get("camille", "a")).toBe("de Camille");
    expect(known.get("noe", "a")).toBeNull();
    expect(known.get(undefined, "a")).toBeNull();
    known.keep("noe", "b", "de Noé");
    // Le changement de compte a tout oublié, même si le premier revient.
    expect(known.get("camille", "a")).toBeNull();
    known.keep(null, "c", "personne");
    expect(known.get("noe", "c")).toBeNull();
    expect(known.get("noe", "b")).toBe("de Noé");
  });

  it("bornée : au-delà du nombre prévu, le plus ancien s'en va ; revu, un élément redevient récent", () => {
    const known = createKnownContent<number>(2);
    known.keep("camille", "a", 1);
    known.keep("camille", "b", 2);
    known.keep("camille", "a", 3);
    known.keep("camille", "c", 4);
    expect([known.get("camille", "a"), known.get("camille", "b"), known.get("camille", "c")]).toEqual([3, null, 4]);
    known.forget("a");
    known.forget(undefined);
    expect(known.get("camille", "a")).toBeNull();
  });

  it("un membre bloqué : tout est oublié, dès le blocage réussi", () => {
    knownPeople.keep("camille", "conversation", { id: "noe", username: "noe", displayName: "Noé", avatarUrl: null });
    forgetKnownContent();
    expect(knownPeople.get("camille", "conversation")).toBeNull();
    const menu = read("components/report-block-menu.tsx");
    expect(menu.indexOf("forgetKnownContent();")).toBeGreaterThan(menu.indexOf("await blockUser(userId);"));
  });
});

describe("ce que montre la grille, ou la fiche entière", () => {
  it("une case d'envie ouvre sa fiche sur sa photo, son nom, son prix et sa boutique ; jamais prise pour la fiche entière", () => {
    const preview = wishPreviewOf({ id: "w", name: "Veste en laine", imageUrl: "u", imageHdUrl: null, edgeColor: null, priceFrom: 129, currency: "EUR", merchantName: "Boutique" });
    expect(preview).toEqual({ id: "w", title: "Veste en laine", imageUrl: "u", imageHdUrl: null, edgeColor: undefined, priceMin: 129, currency: "EUR", merchantName: "Boutique" });
    expect(isWishDetail(preview)).toBe(false);
    expect(isWishDetail({ ...preview, sharedPost: null } as unknown as WishlistItemDetail)).toBe(true);
    expect(isWishDetail(null)).toBe(false);
    expect(isVaultDetail(null)).toBe(false);
  });

  it("une fiche déjà lue n'est pas remplacée par la case de la grille", () => {
    expect(read("components/wishlist-panel.tsx")).toContain("if (!isWishDetail(knownWishes.get(userId, item.id))) knownWishes.keep(userId, item.id, wishPreviewOf(item));");
    expect(knownWishes.get("camille", "w")).toBeNull();
  });
});

describe("une conversation relue", () => {
  const m = [1, 2, 3, 4, 5].map((at) => message(`m${at}`, at));

  it("rien de nouveau : la même liste, rien ne se redessine", () => {
    const page = m.map((one) => ({ ...one }));
    expect(messagesAfterReload(m, page, { before: m, keepOlder: true })).toEqual({ messages: m, keptOlder: false });
    expect(messagesAfterReload(m, page, { before: m, keepOlder: true }).messages).toBe(m);
  });

  it("au retour d'un profil, les messages plus anciens déjà remontés restent ; ceux de la page sont frais", () => {
    const page = [{ ...m[3]!, text: "corrigé" }, { ...m[4]! }, message("m6", 6)];
    const { messages, keptOlder } = messagesAfterReload(m, page, { before: m, keepOlder: true });
    expect(messages.map((one) => one.id)).toEqual(["m1", "m2", "m3", "m4", "m5", "m6"]);
    expect(messages[3]!.text).toBe("corrigé");
    expect(messages[4]).toBe(m[4]);
    expect(keptOlder).toBe(true);
  });

  it("rouverte de mémoire : on ne sait pas ce qui a changé dans les plus anciens, ils sont relus à la demande", () => {
    const { messages, keptOlder } = messagesAfterReload(m, m.slice(3), { before: m, keepOlder: false });
    expect(messages.map((one) => one.id)).toEqual(["m4", "m5"]);
    expect(keptOlder).toBe(false);
  });

  it("refusé : garder un message que le serveur n'a plus, ou relier deux morceaux qui ne se touchent pas", () => {
    // m5 n'est plus rendu (signalé sur un autre appareil).
    expect(messagesAfterReload(m, m.slice(0, 4), { before: m, keepOlder: true }).messages.map((one) => one.id)).toEqual(["m1", "m2", "m3", "m4"]);
    // Plus d'une page est arrivée depuis : la page seule, sans trou au milieu.
    const far = [message("m20", 20), message("m21", 21)];
    expect(messagesAfterReload(m, far, { before: m, keepOlder: true })).toEqual({ messages: far, keptOlder: false });
  });

  it("un message envoyé pendant la lecture reste à l'écran", () => {
    const sent = message("m6", 6);
    expect(messagesAfterReload([...m, sent], m, { before: m, keepOlder: true }).messages).toEqual([...m, sent]);
    expect(messagesAfterReload([], m, { before: [], keepOlder: true }).messages).toEqual(m);
  });

  it("gardée : sa fin seulement, et « messages précédents » reste proposé", () => {
    const thread = { id: "c", hasOlder: false } as ConversationThread;
    expect(threadToKeep(thread, m)).toEqual({ thread, messages: m });
    const long = Array.from({ length: KNOWN_MESSAGES + 5 }, (_, index) => message(`l${index}`, index));
    const kept = threadToKeep(thread, long);
    expect(kept.messages).toHaveLength(KNOWN_MESSAGES);
    expect(kept.messages[KNOWN_MESSAGES - 1]).toBe(long[long.length - 1]);
    expect(kept.thread.hasOlder).toBe(true);
  });
});

describe("les écrans s'ouvrent avec ce que l'app a déjà (lus comme du texte)", () => {
  it("chacun part de ce qui est gardé, sinon de son écran d'attente", () => {
    expect(read("app/(app)/publication.tsx")).toContain("knownPosts.get(viewerId, id)");
    expect(read("app/(app)/profil.tsx")).toContain('(known ? "ready" : "loading")');
    expect(read("app/(app)/envie.tsx")).toContain('(isWishDetail(known) ? "ready" : "loading")');
    expect(read("app/(app)/vault-item/[id].tsx")).toContain("(isVaultDetail(known) ? known : null)");
    expect(read("app/(app)/conversation.tsx")).toContain('(known ? "ready" : "loading")');
  });

  it("introuvable : oublié, et l'écran le dit (rien de gardé ne reste affiché)", () => {
    expect(read("app/(app)/publication.tsx")).toMatch(/status === 404\) \{\s+knownPosts\.forget\(id\);/);
    expect(read("app/(app)/envie.tsx")).toMatch(/status === 404\) \{\s+knownWishes\.forget\(id\);\s+setState\("not_found"\);/);
    expect(read("app/(app)/vault-item/[id].tsx")).toMatch(/status === 404\) \{\s+knownVaultItems\.forget\(id\);\s+setItem\(null\);/);
    expect(read("app/(app)/profil.tsx")).toContain("if (gone) knownProfiles.forget(id);");
    expect(read("app/(app)/conversation.tsx")).toMatch(/state === "not_found"\) \{\s+knownThreads\.forget/);
  });

  it("ce qui agit (boutique, alerte, retirer) attend la fiche lue ; « Modifier » aussi", () => {
    const envie = read("app/(app)/envie.tsx");
    expect(envie).toMatch(/\{item \? \(\s+<>\s+<View style=\{styles\.merchant\} ref=\{keepToastClear\}>/);
    expect(read("app/(app)/vault-item/[id].tsx")).toContain('edit === "1" ? null : knownVaultItems.get(userId, id)');
  });

  it("changer la visibilité pendant une relecture : la réponse au changement reste (attempt.ts, changeCounter)", () => {
    const changes = changeCounter();
    const before = changes.count();
    changes.note();
    expect(changes.count()).not.toBe(before);
    expect(read("app/(app)/publication.tsx")).toContain("if (before === ownerChanges.count() || shownFor.current !== id) setPost(read);");
  });
});

// Essai du build 17 (1er janvier 2027, point 6c) : sur l'iPhone, les collections d'un ami arrivaient 0,4 s après son profil et
// poussaient la grille de ses publications.
describe("les collections d'un ami arrivent avec son profil", () => {
  it("une lecture qui complète l'écran : attendue un moment seulement, et jamais un échec", async () => {
    await expect(withinTime(Promise.resolve([1]), 50)).resolves.toEqual([1]);
    await expect(withinTime(Promise.reject(new Error("panne")), 50)).resolves.toBeNull();
    await expect(withinTime(new Promise(() => {}), 10)).resolves.toBeNull();
  });

  it("arrivées trop tard pour lui : la même lecture est reprise, une seule fois ; échouée, trop vieille ou d'un autre : redemandée", async () => {
    let clock = 0;
    const started = createStartedReading<number[]>(() => clock);
    const reading = Promise.resolve([1]);
    expect(started.start("moi", "ami", reading)).toBe(reading);
    expect(started.take("moi", "autre")).toBeNull();
    expect(started.take("autre-compte", "ami")).toBeNull();
    expect(started.take("moi", "ami")).toBe(reading);
    expect(started.take("moi", "ami")).toBeNull();

    started.start("moi", "ami", reading);
    clock = 15_000;
    expect(started.take("moi", "ami")).toBeNull();

    started.start("moi", "ami", reading);
    started.drop();
    expect(started.take("moi", "ami")).toBeNull();

    const failing = Promise.reject(new Error("panne"));
    await expect(started.start("moi", "ami", failing)).rejects.toThrow("panne");
    expect(started.take("moi", "ami")).toBeNull();

    started.start(undefined, "ami", reading);
    expect(started.take(undefined, "ami")).toBeNull();
  });

  // Second essai du build 17 (1er janvier 2027, point 2d) : plus de 600 ms, la réponse était jetée puis redemandée.
  it("première ouverture : lues avec le profil, gardées avant qu'il s'affiche, pas redemandées ; profil déjà connu : rien de plus", () => {
    const profile = read("app/(app)/profil.tsx");
    expect(profile).toContain("const collections = kept ? null : readCollections(viewerId, id);");
    expect(profile).toContain("startedFriendCollections.start(viewerId, id, fetchUserCollections(id))");
    expect(profile).toContain("const list = followed ? await withinTime(reading, COLLECTIONS_WAIT_MS) : [];");
    const load = profile.slice(profile.indexOf("const load = useCallback("), profile.indexOf("async function handleRefresh("));
    expect(load.indexOf("readCollections(viewerId, id)")).toBeLessThan(load.indexOf("await Promise.all(["));
    expect(load.indexOf("await settleCollections(viewerId, id, collections, loadedProfile.isFollowing);")).toBeGreaterThan(load.indexOf("if (loadedProfile.isMe)"));
    expect(load.indexOf("settleCollections(")).toBeLessThan(load.indexOf('setState("ready")'));
    const section = read("components/friend-collections.tsx");
    expect(section).toContain("(startedFriendCollections.take(viewerId, userId) ?? fetchUserCollections(userId))");
    expect(section).toContain("return known?.followed === refreshKey ? known.list : null;");
    expect(section).toMatch(/if \(known\?\.fresh && known\.followed === refreshKey\) \{[\s\S]*?fresh: false \}\);[\s\S]*?return;/);
  });

  it("membre bloqué : ses collections aussi sont oubliées", () => {
    knownFriendCollections.keep("moi", "ami", { list: [], followed: "true", fresh: false });
    void startedFriendCollections.start("moi", "ami", Promise.resolve([]));
    forgetKnownContent();
    expect(knownFriendCollections.get("moi", "ami")).toBeNull();
    expect(startedFriendCollections.take("moi", "ami")).toBeNull();
  });
});
