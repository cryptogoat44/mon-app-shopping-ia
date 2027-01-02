import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage, MessageWishCard, Post, PostTryonVote, TryonStatus } from "@monapp/shared-types";

// « Avis dans le Fil » (demande du fondateur du 30 décembre 2026) : publier un essai avec sa pièce, et y répondre depuis le
// Fil. Ce qui part, jamais deux publications pour un seul geste, une réponse affichée tout de suite mais toujours vraie, la
// même d'un écran à l'autre, et « Image générée par IA » toujours lisible. Aucun appel réseau.
vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.exemple.test";
});
vi.mock("../src/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "jeton-factice" } } }) } } }));
vi.mock("../src/lib/analytics", () => ({ track: vi.fn(), setAnalyticsConsent: vi.fn(), analyticsAccount: () => null }));
vi.mock("../src/lib/image-file", async () => import("../src/lib/image-file.web"));

import { track } from "../src/lib/analytics";
import { fetchFeed, fetchMyLifestylePosts, fetchPost, publishTryonPost, updatePostPrivacy, voteOnTryonPost } from "../src/lib/api";
import { ApiError, NoSessionError } from "../src/lib/api-error";
import { attachedLabels, messageSpokenLabel } from "../src/lib/conversations";
import { mergeFeedOnFocus, noteOwnPost, takeOwnPost } from "../src/lib/feed-focus-merge";
import { nextMoment } from "../src/lib/history-marks";
import { noteVoteAnswer, voteReducer, voteSender, voteShares, voteStateOf, withVoteAnswers, type VoteAction, type VoteState } from "../src/lib/post-vote";
import { imagesSideBySide, mayHavePublished, noteConfirmedPost, publishErrorMessage, publishedAlready, rewordedSince, sameImages, TRYON_BAND_OUT, tryonPhotoFit, type TryonEntry } from "../src/lib/tryon-publish";
import { readTryonStatus } from "../src/lib/tryon-read";
import { fr } from "../src/i18n/fr";
import { tryonEn } from "../src/i18n/tryon-en";
import { tryonFr } from "../src/i18n/tryon-fr";

const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
const NBSP = "\u00a0";
/** Deux faux JPEG : seuls les octets comptent. */
const BYTES = [37, 91].map((step) => Uint8Array.from({ length: 1000 }, (_, index) => (index < 2 ? [0xff, 0xd8][index]! : (index * step) % 256)));
const IMAGES = BYTES.map((bytes) => `data:image/jpeg;base64,${Buffer.from(bytes).toString("base64")}`);
const STATUS = { enabled: true, ageGate: "adult", consent: { required: false, version: "2026-12-v4" }, remaining: { free: 4, bonus: 0, nextReset: "2027-01-12T09:00:00.000Z" } } satisfies TryonStatus;

const fetching = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
beforeEach(() => {
  fetching.mockReset();
  vi.mocked(track).mockClear();
  vi.stubGlobal("fetch", fetching);
});
afterEach(() => vi.unstubAllGlobals());

const piece = (title: string): MessageWishCard => ({
  title,
  imageUrl: "https://images.example/robe.jpg",
  imageThumbUrl: "https://images.example/robe-petite.jpg",
  merchantName: "Maison Rivière",
  merchantUrl: "https://maison-riviere.example/robe",
  isAffiliate: false,
  productMatchId: null,
  priceMin: 89,
  currency: "EUR",
});
const vote = (counts: number[] | null, choice: number | null, kind: PostTryonVote["kind"] = "yes_no"): PostTryonVote => ({ kind, counts, choice });
const post = (id: string, fields: Partial<Post> = {}): Post => ({ id, caption: "Je la prends ?", createdAt: "2026-12-30T10:00:00.000Z", viewerHasReacted: false, reactionCount: 0, mediaUrl: "https://images.example/essai.jpg", mediaThumbUrl: null, tryon: { pieces: [piece("Robe en laine")], vote: vote(null, null) }, ...fields }) as Post;

describe("proposé", () => {
  it("« Dans mon Fil » : seulement quand le serveur le dit, en toutes lettres", () => {
    expect(readTryonStatus({ ...STATUS, publishing: true })).toEqual({ ...STATUS, publishing: true });
    for (const publishing of [undefined, false, "true", 1, null]) expect(readTryonStatus({ ...STATUS, publishing })).toEqual(STATUS);
    // Allumé pendant que l'app est ouverte : l'état change, la feuille suit.
    expect(read("src/lib/tryon-status.ts")).toContain("(a.publishing === true) === (b.publishing === true) &&");
  });

  it("entre l'ami et l'autre app ; chacun son interrupteur ; ni l'un ni l'autre : le partage de l'iPhone, comme avant", () => {
    const opinion = read("src/components/tryon-opinion.tsx");
    // Relecture du 30 décembre : une fois publié, « Voir ma publication » prend la place de « Dans mon Fil ».
    const rows = ["{sharing ? <SheetRow label={opinion.friend}", "{mine ? (\n              <SheetRow label={opinion.seePost}", ") : publishing ? (\n              <SheetRow label={opinion.feed}", "<SheetRow label={opinion.otherApp}"].map((row) => opinion.indexOf(row));
    expect(rows.every((at) => at > 0)).toBe(true);
    expect(rows).toEqual([...rows].sort((a, b) => a - b));
    const cabin = read("src/components/tryon-cabin.tsx");
    expect(cabin).toContain("const publishing = status.enabled && status.publishing === true;");
    expect(cabin).toContain("if (sharing || publishing) setAsking(image);\n    else void share(image, true);");
    expect([tryonFr.opinion.feed, tryonFr.opinion.feedDetail]).toEqual(["Dans mon Fil", "Ceux que vous choisissez donnent leur avis"]);
  });
});

describe("ce qui part", () => {
  it("les images reçues, dans l'ordre, à l'octet près, le texte, la visibilité et la question ; jamais les pièces, ni de suivi", async () => {
    fetching.mockResolvedValue(answer(post("p1"), 201));
    await publishTryonPost({ images: IMAGES, caption: "Je la prends ?", privacy: "followers", ask: true });
    const [url, init] = fetching.mock.calls[0]!;
    expect(url).toMatch(/^https:\/\/api\.exemple\.test\/api\/tryon\/posts(\?v=\d+)?$/);
    expect(init?.method).toBe("POST");
    const form = init!.body as FormData;
    expect([...form.keys()]).toEqual(["caption", "privacy", "ask", "images", "images"]);
    expect([form.get("caption"), form.get("privacy"), form.get("ask")]).toEqual(["Je la prends ?", "followers", "1"]);
    for (const [index, file] of (form.getAll("images") as File[]).entries()) {
      expect(file.type).toBe("image/jpeg");
      expect(Buffer.from(await file.arrayBuffer()).equals(Buffer.from(BYTES[index]!))).toBe(true);
    }
    // La politique de confidentialité le promet : rien de l'essayage ne part dans les statistiques d'usage.
    expect(track).not.toHaveBeenCalled();
  });

  it("sans question : « 0 »", async () => {
    fetching.mockResolvedValue(answer(post("p1"), 201));
    await publishTryonPost({ images: [IMAGES[0]!], caption: "", privacy: "private", ask: false });
    expect((fetching.mock.calls[0]![1]!.body as FormData).get("ask")).toBe("0");
  });

  it("un avis : le choix, rien d'autre", async () => {
    fetching.mockResolvedValue(answer(vote([1, 0], 0)));
    await expect(voteOnTryonPost("p/1", 0)).resolves.toEqual(vote([1, 0], 0));
    const [url, init] = fetching.mock.calls[0]!;
    expect(url).toContain("/api/posts/p%2F1/tryon-vote");
    expect(JSON.parse(init!.body as string)).toEqual({ choice: 0 });
  });
});

describe("l'app dit au serveur qu'elle sait écrire la mention", () => {
  // Sans ce niveau, le serveur retient l'image d'un essai publié : une app d'avant la montrerait comme une vraie photo.
  it("sur chaque lecture d'une publication, et sur ce qui en renvoie une", async () => {
    const calls: [string, () => Promise<unknown>, unknown][] = [
      ["/api/feed?v=3", () => fetchFeed(), { posts: [], nextCursor: null }],
      ["/api/posts/mine?v=3", () => fetchMyLifestylePosts(), []],
      ["/api/posts/p1?v=3", () => fetchPost("p1"), post("p1")],
      ["/api/posts/p1?v=3", () => updatePostPrivacy("p1", "private"), post("p1")],
      ["/api/tryon/posts?v=3", () => publishTryonPost({ images: [IMAGES[0]!], caption: "", privacy: "private", ask: false }), post("p1")],
    ];
    for (const [path, call, body] of calls) {
      fetching.mockReset();
      fetching.mockResolvedValue(answer(body));
      await call();
      expect(fetching.mock.calls[0]![0]).toBe(`https://api.exemple.test${path}`);
    }
    // Une page suivante garde son repère.
    fetching.mockReset();
    fetching.mockResolvedValue(answer({ posts: [], nextCursor: null }));
    await fetchFeed("suite");
    expect(fetching.mock.calls[0]![0]).toBe("https://api.exemple.test/api/feed?cursor=suite&v=3");
  });
});

describe("jamais deux publications pour un seul geste", () => {
  const sent = { caption: "Je la prends ?", ask: true, images: 1, at: Date.parse("2026-12-30T10:00:00.000Z") };

  it("un envoi sans réponse a pu réussir ; un refus du serveur ou une session finie, non", () => {
    for (const error of [new TypeError("Network request failed"), new ApiError(503, { error: "x", message: "x" }), new SyntaxError("<html>")]) expect(mayHavePublished(error)).toBe(true);
    for (const error of [new ApiError(400, { error: "x", message: "x" }), new ApiError(403, { error: "tryon_image_unknown", message: "x" }), new ApiError(429, { error: "x", message: "x" }), new NoSessionError()]) expect(mayHavePublished(error)).toBe(false);
  });

  it("accord retiré, texte à relire ou compte de mineur : un refus, rien n'est publié, et la phrase du serveur se lit", () => {
    for (const code of ["tryon_consent_required", "tryon_consent_outdated", "tryon_minor"]) {
      const refus = new ApiError(403, { error: code, message: "Du serveur." });
      expect(mayHavePublished(refus)).toBe(false);
      expect(publishErrorMessage(refus)).toBe("Du serveur.");
    }
  });

  // Relecture du 30 décembre : on compte les images, et non les pièces, que le serveur peut ne pas avoir su lire.
  it("déjà là : la même légende, autant d'images, pas plus vieille que l'envoi (à deux minutes près)", () => {
    const found = (fields: Partial<Post>) => publishedAlready([post("p1", fields)], [sent])?.post.id ?? null;
    expect(found({})).toBe("p1");
    expect(found({ createdAt: "2026-12-30T09:58:30.000Z" })).toBe("p1");
    expect(found({ createdAt: "2026-12-30T09:50:00.000Z" })).toBeNull();
    expect(found({ caption: "Une autre" })).toBeNull();
    // Une espace insécable d'un côté, simple de l'autre : la même.
    expect(publishedAlready([post("p3", { caption: "Je la\u00a0prends " })], [{ ...sent, caption: "Je la prends" }])?.post.id).toBe("p3");
    const deux = ["a", "b"].map((name) => ({ url: `https://images.example/${name}.jpg`, thumbUrl: `https://images.example/${name}-petite.jpg` }));
    expect(found({ media: deux, tryon: { pieces: [piece("A"), piece("B")], vote: null } })).toBeNull();
    expect(found({ tryon: { pieces: [], vote: null } })).toBe("p1");
    expect(found({ tryon: undefined })).toBeNull();
    // Publiée sans texte : le serveur rend « null ».
    expect(publishedAlready([post("p2", { caption: null })], [{ ...sent, caption: "" }])?.post.id).toBe("p2");
  });

  it("plusieurs envois sans réponse : n'importe lequel compte, et l'app sait lequel est arrivé", () => {
    const second = { ...sent, caption: "Et avec des bottes ?", at: sent.at + 60_000 };
    expect(publishedAlready([post("p1", { caption: second.caption, createdAt: "2026-12-30T10:01:00.000Z" })], [sent, second])).toMatchObject({ post: { id: "p1" }, sent: second });
    expect(publishedAlready([post("p1")], [sent, second])).toMatchObject({ post: { id: "p1" }, sent });
    expect(publishedAlready([post("p1")], [])).toBeNull();
  });

  it("un autre essai publié à l'instant avec la même question, réponse reçue : ce n'est pas celui qu'on cherche", () => {
    expect(publishedAlready([post("autre-essai")], [sent])?.post.id).toBe("autre-essai");
    noteConfirmedPost("autre-essai");
    expect(publishedAlready([post("autre-essai")], [sent])).toBeNull();
    expect(publishedAlready([post("autre-essai"), post("celui-ci")], [sent])?.post.id).toBe("celui-ci");
  });

  it("le texte ou la question changés depuis : la première version reste, et l'app le dit ; la visibilité, elle, se change", () => {
    expect(rewordedSince(sent, { caption: " Je la\u00a0prends ? ", ask: true })).toBe(false);
    expect(rewordedSince(sent, { caption: "Je la prends ?", ask: false })).toBe(true);
    expect(rewordedSince(sent, { caption: "Plutôt la bleue ?", ask: true })).toBe(true);
    const sheet = read("src/components/tryon-publish-sheet.tsx");
    // Attendue avant de dire « Publié » : une image passée en « Privé » ne reste pas publique.
    const order = ["if (there.post.privacy !== privacy) await updatePostPrivacy(there.post.id, privacy);", "noteOwnPost();", "showToast(reworded ? publish.firstVersion : t.publish.published);", "onClose();\n  }"].map((part) => sheet.indexOf(part));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect([tryonFr.publish.firstVersion, tryonEn.publish.firstVersion]).toEqual(["Votre première version est déjà publiée", "Your first version is already posted"]);
  });

  it("« Annuler » puis rouvrir sur les mêmes images : l'envoi sans réponse n'est pas oublié ; d'autres images : rien à relire", () => {
    const entry = (image: string) => ({ image, piece: {} }) as TryonEntry;
    expect(sameImages([entry("a")], [entry("a")])).toBe(true);
    expect(sameImages([entry("a")], [entry("b")])).toBe(false);
    expect(sameImages([entry("a"), entry("b")], [entry("a")])).toBe(false);
    expect(sameImages([entry("a"), entry("b")], [entry("b"), entry("a")])).toBe(false);
    const sheet = read("src/components/tryon-publish-sheet.tsx");
    const composer = sheet.indexOf("function Composer({");
    // Gardé par la feuille, pas par le brouillon qui disparaît avec elle.
    expect(sheet.indexOf("const [unanswered, setUnanswered] = useState")).toBeLessThan(composer);
    expect(sheet.indexOf("const [unanswered, setUnanswered] = useState")).toBeGreaterThan(-1);
    expect(sheet).toContain("const sent = unanswered && sameImages(unanswered.entries, opened) ? unanswered.sent : [];");
  });

  it("une fois publié : « Voir ma publication », qui l'ouvre quand la cabine est partie ; jamais une seconde publication", () => {
    const opinion = read("src/components/tryon-opinion.tsx");
    expect(opinion).toContain("onPress={() => image && follow(() => onOpenPost(mine.postId))}");
    // Une autre image essayée ensuite : « Dans mon Fil » revient.
    expect(opinion).toContain("const mine = posted && posted.image === shown ? posted : null;");
    const page = read("src/components/tryon-window.tsx");
    expect(page).toContain('setView(null);\n    next.schedule(() => {\n      onClose();\n      router.push({ pathname: "/publication", params: { id } });');
    expect([tryonFr.opinion.seePost, tryonFr.opinion.seePostDetail, tryonEn.opinion.seePost, tryonEn.opinion.seePostDetail]).toEqual(["Voir ma publication", "Déjà dans votre Fil", "See my post", "Already on your Feed"]);
  });

  it("la feuille : relire avant de renvoyer, le bouton fermé pendant l'envoi et après, « Annuler » rend le résultat", () => {
    const sheet = read("src/components/tryon-publish-sheet.tsx");
    // Relecture du 30 décembre : tous les envois sans réponse comptent, et seul un envoi (pas une relecture) en ajoute un.
    expect(sheet).toContain("unanswered.length > 0 ? publishedAlready(await fetchMyLifestylePosts(), unanswered) : null;");
    expect(sheet).toContain("} else {\n        postId = await publishNow(text);\n      }");
    expect(sheet).toContain("if (mayHavePublished(e)) onUnanswered({ caption: text, ask, images: entries.length, at });\n      throw e;");
    expect(sheet).toContain("loading={busy}");
    expect(sheet).toContain("closeViaVisible\n      dismissible={!busy}");
    // Un texte intact (ou vide) se ferme sans question.
    expect(sheet).toContain('if (caption.trim() === "" || caption === question) return onClose();');
    // Pas encore publiée : en mémoire seulement.
    expect(sheet).toContain('cachePolicy="memory"');
  });

  it("plusieurs pièces : « Qui peut voir » avant leurs lignes, jamais caché sous « Publier » ; l'interrupteur commun de l'app", () => {
    const sheet = read("src/components/tryon-publish-sheet.tsx");
    expect(sheet).toContain('import { Switch } from "@/components/switch";');
    const order = ["{several ? null : lines}", "<View style={styles.ask}>", 'testID="visibilite-essai"', "{several ? lines : null}"].map((part) => sheet.indexOf(part));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    // Une fenêtre très basse : la mention « Image générée par IA » tient encore sur une ligne.
    expect(sheet).toContain("tallest={Math.max(210, Math.min(300, height * 0.36))}");
  });

  it("un essai trop ancien : la phrase d'une publication, pas celle d'un envoi à un ami ; sinon, celle du serveur", () => {
    expect(publishErrorMessage(new ApiError(403, { error: "tryon_image_unknown", message: "Du serveur." }))).toBe(tryonFr.publish.imageUnknown);
    expect(publishErrorMessage(new ApiError(400, { error: "content_not_allowed", message: "Du serveur." }))).toBe("Du serveur.");
    expect(publishErrorMessage(new TypeError("Network request failed"))).toBe(fr.common.offline);
  });
});

describe("dans le Fil", () => {
  it("la publication paraît tout en haut au prochain retour, une seule fois", () => {
    expect(takeOwnPost()).toBe(false);
    noteOwnPost();
    expect([takeOwnPost(), takeOwnPost()]).toEqual([true, false]);
    // Descendu dans sa liste, le membre ne la verrait pas : le Fil se remet en haut avant de fusionner la page relue.
    expect(mergeFeedOnFocus([{ id: "a" }], [{ id: "mienne" }, { id: "a" }], false).posts.map(({ id }) => id)).toEqual(["a"]);
    expect(mergeFeedOnFocus([{ id: "a" }], [{ id: "mienne" }, { id: "a" }], true).posts.map(({ id }) => id)).toEqual(["mienne", "a"]);
    const feed = read("src/app/(app)/(tabs)/feed/index.tsx");
    expect(feed.indexOf("if (takeOwnPost()) {")).toBeLessThan(feed.indexOf("mergeFeedOnFocus(postsRef.current"));
    expect(feed).toContain("followingAtTop.current = true;\n        followingList.current?.scrollToOffset({ offset: 0, animated: false });");
  });

  it("une image seule ; deux ou trois côte à côte ; au-delà, le carrousel", () => {
    expect([1, 2, 3, 4, 5].map(imagesSideBySide)).toEqual([false, true, true, false, false]);
  });

  it("« Image générée par IA » : la bande du serveur hors du cadre, la mention écrite par l'app, une seule fois", () => {
    // La bande tient sur 5,5 % de la hauteur (apps/backend/src/lib/tryon/band.ts) : le cadre en laisse un peu plus dehors.
    expect(read("../backend/src/lib/tryon/band.ts")).toMatch(/0\.055/);
    expect(TRYON_BAND_OUT).toBeGreaterThan(0.055);
    expect(TRYON_BAND_OUT).toBeLessThan(0.07);
    const photo = read("src/components/tryon-photo.tsx");
    expect(photo).toContain("height: `${100 / (1 - TRYON_BAND_OUT)}%`");
    expect(photo.match(/position="top"/g)).toHaveLength(3);
    // Entière quand elle est aussi haute que le cadre, ou plus (3:4, écran de téléphone) : la bande est alors sous lui.
    expect([[1200, 1600], [700, 1295], [1000, 1000], [1600, 1200]].map(([width, height]) => tryonPhotoFit({ width: width!, height: height! }))).toEqual(["contain", "contain", "cover", "cover"]);
    const card = read("src/components/post-card.tsx");
    expect(card).toContain("{tryon && photos.length > 1 ? <AiLine /> : null}");
    // Sur une grille aussi, la case le dit (à l'œil et à VoiceOver).
    for (const grid of ["src/components/saved-posts-grid.tsx", "src/app/(app)/profil.tsx", "src/app/(app)/(tabs)/profile/index.tsx"]) {
      expect(read(grid), grid).toContain("<TryonThumb post={post} />");
      expect(read(grid), grid).toContain("gridPostLabel(post, ");
    }
  });

  it("les pièces une seule fois : celles de l'essai, jamais aussi celles des anciennes versions de l'app", () => {
    const card = read("src/components/post-card.tsx");
    // Relecture du 30 décembre : si le serveur n'a pas pu lire celles de l'essai, celles des anciennes versions les remplacent.
    expect(card).toContain("{tryon && tryon.pieces.length > 0 ? <PostTryonDetails");
    expect(card).toContain("{!tryon?.pieces.length && post.taggedPieces.length > 0 ? (");
    expect(card).toContain("mine={session?.user.id === post.author.id}");
  });
});

describe("envoyé dans une conversation", () => {
  const camille = { id: "u-1", displayName: "Camille", username: "camille", avatarUrl: null };
  const card = { available: true, id: "p1", caption: "Je la prends ?", thumbUrl: "https://images.example/essai.jpg", author: camille } as const;
  const message = { id: "m1", mine: false, text: null, wish: null, createdAt: "2026-12-30T10:00:00.000Z", post: card } as unknown as ChatMessage;

  it("VoiceOver dit « Image générée par IA », pour la carte comme pour celle qu'on joint ; rien de plus pour une photo", () => {
    expect(messageSpokenLabel({ ...message, post: { ...card, tryon: true } }, "Camille", "fr")).toContain("Publication de Camille, Image générée par IA, Je la prends ?");
    expect(messageSpokenLabel(message, "Camille", "fr")).not.toContain("IA");
    expect(attachedLabels({ title: "Publication de Camille", kind: "post", tryon: true }).title).toBe("Publication de Camille, Image générée par IA");
    expect(read("src/components/message-post-card.tsx")).toContain("accessibilityLabel={card.tryon ? `${t.messageActions.openPost(card.author.displayName)}, ${tryonText.post.aiImage}`");
  });

  it("la photo : le cadre du Fil, qui garde le haut et laisse la bande dehors, et la mention dessus ; jointe, la mention à côté, en toutes lettres", () => {
    const photo = read("src/components/message-photo.tsx");
    expect(photo.slice(photo.indexOf("if (tryon && uri)"), photo.indexOf("<AiPill />"))).toMatch(/<TryonFrame [\s\S]*position="top"/);
    const screen = read("src/app/(app)/conversation.tsx");
    expect(screen).toContain('kind: "post", tryon: post.tryon !== undefined }');
    expect(screen).toContain("{wish.imageUrl && wish.tryon ? (");
    expect(screen).toContain("const attachedKind = wish?.tryon ? tryonText.post.aiImage :");
  });
});

describe("l'avis (logique)", () => {
  const play = (state: VoteState, ...actions: VoteAction[]) => actions.reduce(voteReducer, state);

  it("les pourcentages font toujours 100", () => {
    expect(voteShares([18, 4])).toEqual([82, 18]);
    expect(voteShares([1, 1, 1])).toEqual([34, 33, 33]);
    expect(voteShares([1, 2])).toEqual([33, 67]);
    expect(voteShares([0, 0])).toEqual([0, 0]);
    for (const counts of [[7, 3, 9], [1, 6], [2, 2, 3, 1, 5]]) expect(voteShares(counts).reduce((sum, share) => sum + share, 0)).toBe(100);
  });

  it("première réponse : le choix tout de suite, le résultat quand le serveur le dit", () => {
    const chosen = play(voteStateOf(vote(null, null)), { type: "chosen", choice: 0 });
    expect(chosen).toEqual({ vote: vote(null, 0), sending: true });
    expect(play(chosen, { type: "confirmed", vote: vote([5, 2], 0) })).toEqual({ vote: vote([5, 2], 0), sending: false });
  });

  it("changer d'avis : la réponse passe d'un choix à l'autre, sans attendre", () => {
    const state = voteStateOf(vote([5, 2], 0));
    expect(play(state, { type: "chosen", choice: 1 }).vote).toEqual(vote([4, 3], 1));
    expect(play(voteStateOf(vote([1, 0, 3], 2, "which")), { type: "chosen", choice: 1 }).vote).toEqual(vote([1, 1, 2], 1, "which"));
  });

  it("refusée : exactement ce qui était affiché", () => {
    const before = voteStateOf(vote([5, 2], 0));
    expect(play(before, { type: "chosen", choice: 1 }, { type: "rollback", before })).toEqual(before);
    const first = voteStateOf(vote(null, null));
    expect(play(first, { type: "chosen", choice: 1 }, { type: "rollback", before: first })).toEqual(first);
  });

  it("relue : ignorée pendant un envoi, suivie ensuite ; la même chose ne redessine rien", () => {
    const state = voteStateOf(vote([5, 2], 0));
    expect(play(state, { type: "synced", vote: vote([5, 2], 0) })).toBe(state);
    const sending = play(state, { type: "chosen", choice: 1 });
    expect(play(sending, { type: "synced", vote: vote([9, 2], 0) })).toBe(sending);
    expect(play(state, { type: "synced", vote: vote([6, 2], 0) }).vote).toEqual(vote([6, 2], 0));
  });
});

describe("se corriger pendant l'envoi", () => {
  /** Un serveur qui répond quand on le lui dit. */
  function slowServer() {
    const asked: { choice: number; answer: (vote: PostTryonVote) => void; refuse: (error: unknown) => void }[] = [];
    const ask = voteSender((choice) => new Promise((resolve, reject) => asked.push({ choice, answer: resolve, refuse: reject })));
    return { asked, ask };
  }
  const first = voteStateOf(vote(null, null));

  it("« Oui » puis « Non » aussitôt : un seul envoi à la fois, et c'est le dernier geste qui reste", async () => {
    const { asked, ask } = slowServer();
    const outcome = ask(0, first);
    await expect(ask(1, first)).resolves.toBeNull();
    expect(asked.map(({ choice }) => choice)).toEqual([0]);
    asked[0]!.answer(vote([5, 2], 0));
    await vi.waitFor(() => expect(asked.map(({ choice }) => choice)).toEqual([0, 1]));
    asked[1]!.answer(vote([4, 3], 1));
    await expect(outcome).resolves.toEqual({ action: { type: "confirmed", vote: vote([4, 3], 1) } });
  });

  it("revenu au premier choix avant la réponse : rien de plus ne part", async () => {
    const { asked, ask } = slowServer();
    const outcome = ask(0, first);
    await ask(1, first);
    await ask(0, first);
    asked[0]!.answer(vote([5, 2], 0));
    await expect(outcome).resolves.toEqual({ action: { type: "confirmed", vote: vote([5, 2], 0) } });
    expect(asked).toHaveLength(1);
  });

  it("la correction refusée : retour à la première réponse, enregistrée ; la première refusée : à l'écran d'avant ; puis tout repart", async () => {
    const { asked, ask } = slowServer();
    const corrected = ask(0, first);
    await ask(1, first);
    asked[0]!.answer(vote([5, 2], 0));
    await vi.waitFor(() => expect(asked).toHaveLength(2));
    const coupure = new TypeError("Network request failed");
    asked[1]!.refuse(coupure);
    await expect(corrected).resolves.toEqual({ action: { type: "rollback", before: voteStateOf(vote([5, 2], 0)) }, error: coupure });
    const refused = ask(1, first);
    asked[2]!.refuse(coupure);
    await expect(refused).resolves.toEqual({ action: { type: "rollback", before: first }, error: coupure });
    const again = ask(1, first);
    asked[3]!.answer(vote([5, 3], 1));
    await expect(again).resolves.toMatchObject({ action: { type: "confirmed" } });
  });
});

describe("la même réponse d'un écran à l'autre", () => {
  it("une page partie avant la réponse la garde ; partie après, elle dit vrai ; sans avis demandé, rien ne change", () => {
    const asked = nextMoment();
    noteVoteAnswer("p1", vote([5, 2], 0));
    const plain = post("p1", { tryon: { pieces: [piece("Robe")], vote: null } });
    const [seen] = withVoteAnswers([post("p1")], asked);
    expect(seen!.tryon).toEqual({ pieces: [piece("Robe en laine")], vote: vote([5, 2], 0) });
    expect(withVoteAnswers([plain], asked)[0]).toBe(plain);
    const late = post("p1");
    expect(withVoteAnswers([late], nextMoment())[0]).toBe(late);
  });

  it("le Fil et l'écran d'une publication passent par là, réponse arrivée pendant leur lecture", async () => {
    for (const [reading, body] of [[() => fetchFeed().then((page) => page.posts[0]), { posts: [post("p2")], nextCursor: null }], [() => fetchPost("p2"), post("p2")]] as const) {
      fetching.mockImplementation(async () => {
        noteVoteAnswer("p2", vote([3, 1], 1));
        return answer(body);
      });
      expect((await reading())?.tryon?.vote).toEqual(vote([3, 1], 1));
    }
    const api = read("src/lib/api.ts");
    expect(api).toContain("withVoteAnswers(withLikeAnswers(posts, askedAt), askedAt)");
    expect(api).toContain("withVoteAnswers(withLikeAnswers<Post>(await response.json(), askedAt), askedAt)");
    expect(api).toContain("noteVoteAnswer(postId, vote);");
  });
});

describe("sous la publication", () => {
  const details = read("src/components/post-tryon.tsx");

  it("l'auteur lit, les autres répondent ; un refus revient en arrière et se dit", () => {
    expect(details).toContain("onChoose: mine ? undefined : () => void choose(index),");
    // Relecture du 30 décembre : l'envoi (lib/post-vote.ts, voteSender, joué plus haut) dit où l'on revient, et pourquoi.
    expect(details).toContain('dispatch(outcome.action);\n    if ("error" in outcome) return showToast(loadErrorMessage(outcome.error, tryonText.post.voteError));');
    expect(tryonFr.post.noAnswer).toBe("Pas encore de réponse");
    expect([tryonFr.post.answers(1), tryonFr.post.answers(12), tryonEn.post.answers(1), tryonEn.post.answers(12)]).toEqual(["1 réponse", "12 réponses", "1 answer", "12 answers"]);
  });

  it("sa réponse : un contour et une coche, jamais la couleur seule ; l'état se dit à VoiceOver", () => {
    expect(details.match(/<CheckIcon size=\{16\}/g)).toHaveLength(2);
    expect(details).toContain("accessibilityState={{ checked: chosen }}");
    // L'auteur : un simple texte. Un bouton inactif se dirait « estompé ».
    expect(details).toContain("if (!onChoose)\n    return (\n      <View accessible accessibilityLabel={label}");
    expect(details).not.toContain("disabled={!onChoose}");
    expect(details).toContain("if (reduceMotion) return progress.setValue(target);");
  });

  it("aux très grandes tailles de texte, « Oui » et « Non » l'un sous l'autre, à la hauteur de leurs mots", () => {
    const source = read("src/components/post-tryon.tsx");
    expect(source).toContain("stacked ? styles.choiceStacked : styles.choiceBeside");
    // Une base nulle dans une colonne coupait les mots à 48 points.
    expect(source).not.toContain("flexBasis: 0");
    expect(source).toContain("choiceBeside: { flex: 1 }");
  });

  it("une pièce s'ouvre par le passage unique des liens marchands, avec sa mention d'affiliation", () => {
    expect(details).toContain('openTriedPiece(piece, "post")');
    expect(details).toContain('context="post"');
    // Relecture du 30 décembre : un gris plus foncé, pour se lire aussi sur la barre du résultat (tests/contrast.test.ts).
    expect(details).toContain("<AffiliateMention isAffiliate={piece.isAffiliate} url={piece.merchantUrl} onTint />");
  });
});

describe("ce qui est dit", () => {
  it("les mots du croquis", () => {
    expect(tryonFr.publish.piece(`89${NBSP}€`)).toBe(`Pièce essayée · 89${NBSP}€`);
    expect(tryonFr.publish.ask).toBe(`Demander «${NBSP}Oui${NBSP}» ou «${NBSP}Non${NBSP}»`);
    expect(tryonFr.publish.kept(false)).toBe("Spotto garde cette image tant que la publication existe.");
    expect([tryonFr.post.yes, tryonFr.post.no, tryonFr.post.aiImage, tryonFr.post.aiImages, tryonFr.post.share("82")]).toEqual(["Oui", "Non", "Image générée par IA", "Images générées par IA", `82${NBSP}%`]);
  });

  it("l'accord et la politique : gardée tant que la publication existe, les réponses avec elle, sans dire de qui", () => {
    expect(tryonFr.consent.promise).toContain("ou la publiez dans votre Fil (tant que la publication existe)");
    expect(tryonFr.consent.kept).toContain("elle est gardée, avec les réponses reçues, tant que la publication existe");
    expect(tryonEn.consent.promise).toContain("or post it on your Feed (for as long as the post exists)");
    const policy = read("src/legal-extra/confidentialite-extra.ts");
    expect(policy).toContain("qui a répondu n'est montré à personne");
    expect(policy).toContain("who answered is shown to no one");
  });
});
