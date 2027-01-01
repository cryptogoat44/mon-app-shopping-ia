import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage, MemberRow, MessageWishCard, TryonStatus } from "@monapp/shared-types";

// « Avis » (décision du fondateur du 30 décembre 2026) : demander l'avis d'un ami Spotto sur un essai. Ce qui part du
// téléphone (les octets exacts reçus du serveur), à qui, ce qui s'affiche dans la conversation, et la mémoire des images.
// Aucun appel réseau : api.ts lit l'adresse du serveur et le client Supabase au chargement, remplacés ici.
vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.exemple.test";
});
vi.mock("../src/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "jeton-factice" } } }) } } }));
vi.mock("../src/lib/analytics", () => ({ track: vi.fn(), setAnalyticsConsent: vi.fn(), analyticsAccount: () => null }));
vi.mock("../src/lib/image-file", async () => import("../src/lib/image-file.web"));

import { fetchTryonMessageImage, sendTryonMessage } from "../src/lib/api";
import { messageActionsFor, messageSpokenLabel } from "../src/lib/conversations";
import { decodeBase64, encodeBase64 } from "../src/lib/data-uri";
import { friendsAmong, sendRoute } from "../src/lib/send-sheet";
import { tryonImages } from "../src/lib/tryon-message-image";
import { isJpegDataUri, readTryonStatus } from "../src/lib/tryon-read";
import { tryonEn } from "../src/i18n/tryon-en";
import { tryonFr } from "../src/i18n/tryon-fr";

const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
/** Un faux JPEG : seuls les octets comptent. */
const BYTES = Uint8Array.from({ length: 1000 }, (_, index) => (index < 2 ? [0xff, 0xd8][index]! : (index * 37) % 256));
const IMAGE = `data:image/jpeg;base64,${Buffer.from(BYTES).toString("base64")}`;
const FRIEND = "b0000000-0000-4000-8000-000000000002";
const MESSAGE = "a0000000-0000-4000-8000-000000000009";
const STATUS = { enabled: true, ageGate: "adult", consent: { required: false, version: "2026-12-v2" }, remaining: { free: 4, bonus: 0, nextReset: "2027-01-12T09:00:00.000Z" } } satisfies TryonStatus;

const fetching = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
beforeEach(() => {
  fetching.mockReset();
  vi.stubGlobal("fetch", fetching);
});
afterEach(() => vi.unstubAllGlobals());

const piece = (title: string, fields: Partial<MessageWishCard> = {}): MessageWishCard => ({
  title,
  imageUrl: "https://images.example/robe.jpg",
  imageThumbUrl: "https://images.example/robe-petite.jpg",
  merchantName: "Maison Rivière",
  merchantUrl: "https://maison-riviere.example/robe",
  isAffiliate: false,
  productMatchId: null,
  priceMin: 320,
  currency: "EUR",
  ...fields,
});

describe("ce qui part", () => {
  it("l'image reçue, à l'octet près, la question et la personne ; jamais la pièce : le serveur la connaît", async () => {
    fetching.mockResolvedValue(new Response(JSON.stringify({ message: { id: MESSAGE } }), { status: 201, headers: { "Content-Type": "application/json" } }));
    await sendTryonMessage({ recipientId: FRIEND, image: IMAGE, text: tryonFr.opinion.question });
    const [url, init] = fetching.mock.calls[0]!;
    expect(url).toMatch(/^https:\/\/api\.exemple\.test\/api\/messages\/tryon\?v=\d+$/);
    expect(init?.method).toBe("POST");
    const form = init!.body as FormData;
    expect([...form.keys()].sort()).toEqual(["image", "recipientId", "text"]);
    expect(form.get("recipientId")).toBe(FRIEND);
    const file = form.get("image") as File;
    expect(file.type).toBe("image/jpeg");
    expect(Buffer.from(await file.arrayBuffer()).equals(Buffer.from(BYTES))).toBe(true);
  });

  it("l'image d'un message se lit avec la connexion du membre, jamais mise en cache ; la modération a sa route", async () => {
    fetching.mockImplementation(async () => new Response(BYTES, { status: 200, headers: { "Content-Type": "image/jpeg" } }));
    const image = await fetchTryonMessageImage(MESSAGE);
    expect(image).toBe(IMAGE);
    expect(isJpegDataUri(image)).toBe(true);
    await fetchTryonMessageImage(MESSAGE, true);
    expect(fetching.mock.calls.map(([url]) => url)).toEqual([`https://api.exemple.test/api/messages/${MESSAGE}/tryon-image`, `https://api.exemple.test/api/admin/moderation/messages/${MESSAGE}/tryon-image`]);
    for (const [, init] of fetching.mock.calls) {
      expect(init?.cache).toBe("no-store");
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer jeton-factice");
    }
  });

  it("base64 : aller et retour, à toute longueur", () => {
    for (const length of [0, 1, 2, 3, 4, 5, 255]) {
      const bytes = BYTES.slice(0, length);
      expect(encodeBase64(bytes)).toBe(Buffer.from(bytes).toString("base64"));
      expect(decodeBase64(encodeBase64(bytes))).toEqual(bytes);
    }
  });
});

describe("à qui", () => {
  it("proposé seulement quand le serveur le dit, en toutes lettres", () => {
    expect(readTryonStatus({ ...STATUS, sharing: true })).toEqual({ ...STATUS, sharing: true });
    for (const sharing of [undefined, false, "true", 1, null]) expect(readTryonStatus({ ...STATUS, sharing })).toEqual(STATUS);
    expect(readTryonStatus({ enabled: false, sharing: true })).toEqual({ enabled: false });
  });

  it("les comptes suivis qui vous suivent aussi ; une liste illisible n'invente personne", () => {
    const member = (id: string) => ({ id, username: id, displayName: id, avatarUrl: null, isMe: false }) as unknown as MemberRow;
    const [a, b, c] = ["a", "b", "c"].map(member) as [MemberRow, MemberRow, MemberRow];
    expect(friendsAmong([a, b], [b, c])).toEqual([b]);
    expect(friendsAmong(null, [b])).toBeNull();
    expect(friendsAmong([a], null)).toBeNull();
  });

  it("par les Messages, et seulement eux", () => {
    const card = { kind: "tryon", image: IMAGE, text: "?" } as const;
    expect(sendRoute(card, { enabled: true, actions: false })).toBe("messages");
    expect(sendRoute(card, { enabled: false, actions: false })).toBeNull();
  });

  // « Dans mon Fil » (migration 0067) ouvre la même feuille : chaque ligne a son interrupteur (tests/avis-fil.test.ts).
  it("sans l'envoi à un ami ni la publication, « Avis » ouvre tout de suite le partage de l'iPhone", () => {
    const cabin = read("src/components/tryon-cabin.tsx");
    expect(cabin).toContain("const sharing = status.enabled && status.sharing === true;");
    expect(cabin).toContain("if (sharing || publishing) setAsking(image);\n    else void share(image, true);");
    expect(cabin).toContain("{sharing || publishing ? <TryonOpinion ");
  });
});

describe("dans la conversation", () => {
  const message = {
    id: MESSAGE,
    mine: true,
    text: "Je la prends ?",
    wish: piece("Robe écossaise"),
    createdAt: "2026-12-30T10:00:00.000Z",
    tryon: { image: { width: 600, height: 900, expiresAt: "2027-01-29T10:00:00.000Z" }, pieces: [piece("Robe écossaise"), piece("Veste en daim", { merchantName: "Atelier Nord", priceMin: null })] },
  } as ChatMessage;

  it("VoiceOver lit que l'image est générée par IA, puis chaque pièce, sa boutique et son prix, une seule fois", () => {
    const spoken = messageSpokenLabel(message, "Camille", "fr");
    expect(spoken).toMatch(/image générée par IA.*Robe écossaise, Maison Rivière, 320.*Veste en daim, Atelier Nord.*Je la prends/);
    expect(spoken.match(/Robe écossaise/g)).toHaveLength(1);
  });

  it("un essai ne se transfère pas : le serveur n'accepte que l'image de vos propres essais", () => {
    expect(messageActionsFor(message, { actions: true, open: true, canWrite: true, reactions: true })).toEqual(["reply", "copy", "delete"]);
  });

  it("l'image entière, sans adresse, en mémoire seulement ; une ligne par pièce, par le passage unique des liens marchands", () => {
    const image = read("src/components/tryon-message-image.tsx");
    expect(image).toContain('contentFit="contain"');
    expect(image).toContain('cachePolicy="memory"');
    const card = read("src/components/message-tryon-card.tsx");
    expect(card).toContain("card.pieces.map(");
    expect(card).toContain('(mine ? "wishlist" : "received")');
    // La ligne d'une pièce, la même sous une publication (components/post-tryon.tsx).
    const line = read("src/components/tried-piece-line.tsx");
    expect(line).toContain("openMerchantLink({ matchId: piece.productMatchId, url: piece.merchantUrl, context })");
    expect(line).toContain("<AffiliateMention isAffiliate={piece.isAffiliate} url={piece.merchantUrl} />");
    const screen = read("src/app/(app)/conversation.tsx");
    expect(screen).toContain("{message.tryon ? (\n                    <MessageTryonCard ");
  });

  it("ce qui est dit avant l'envoi : les mots qui partent, 30 jours, et comment l'effacer", () => {
    for (const { opinion } of [tryonFr, tryonEn]) {
      const note = opinion.note(opinion.question);
      expect(note).toContain(opinion.question);
      expect(note).toContain("30");
    }
    // Texte exact de l'avocat (30 décembre 2026) : une copie reste possible, et la modération garde l'image d'un message signalé.
    expect(tryonFr.opinion.note("x")).toContain(
      "Votre ami pourra la voir 30 jours au plus, et pourrait en garder une copie. Supprimer le message l'efface. S'il a été signalé, notre modération garde l'image, dans la même limite."
    );
  });
});

describe("les images gardées en mémoire", () => {
  it("lues une fois, même demandées ensemble ; un échec se redemande ; les plus anciennes partent", async () => {
    const reading = vi.fn(async (key: string) => `image-${key}`);
    const images = tryonImages(reading, 2);
    expect(images.kept("moi", "1")).toBeNull();
    expect(await Promise.all([images.load("moi", "1"), images.load("moi", "1")])).toEqual(["image-1", "image-1"]);
    expect(reading).toHaveBeenCalledTimes(1);
    expect(images.kept("moi", "1")).toBe("image-1");
    reading.mockRejectedValueOnce(new Error("réseau"));
    await expect(images.load("moi", "2")).rejects.toThrow("réseau");
    expect(await images.load("moi", "2")).toBe("image-2");
    await images.load("moi", "3");
    expect([images.kept("moi", "1"), images.kept("moi", "2"), images.kept("moi", "3")]).toEqual([null, "image-2", "image-3"]);
  });

  it("un autre compte ne voit rien du précédent, même une image encore en route", async () => {
    let answer: (image: string) => void = () => {};
    const images = tryonImages(() => new Promise((resolve) => (answer = resolve)));
    const late = images.load("moi", "1");
    expect(images.kept("autre", "1")).toBeNull();
    answer("image-1");
    await late;
    expect(images.kept("autre", "1")).toBeNull();
    expect(images.kept("moi", "1")).toBeNull();
  });
});
