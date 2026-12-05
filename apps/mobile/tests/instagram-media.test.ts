import { describe, expect, it } from "vitest";
import { INSTAGRAM_EMBED_MAX_CHARS, parseInstagramEmbed, safeInstagramMediaUrl } from "../src/lib/instagram-media";
import { MEDIA_MAX_ITEMS } from "../src/lib/spot-media";

// Voie B, lot 4 : la page d'intégration d'Instagram, lue dans son HTML brut.
// Toutes les pages sont FABRIQUÉES d'après le squelette anonyme des sondes du
// 5 décembre 2026 (retours6/consignes/sondes-reseau.md) : aucun nom de compte,
// légende ni image réelle.

const CDN = "https://scontent-exemple-1.cdninstagram.com/v/t51/";
const photoUrl = (name: string, w: number) => `${CDN}${name}_${w}.jpg?stp=dst-jpg&_nc_ht=exemple&oh=00_AAA&oe=6750ABCD`;
const videoUrl = (name: string) => `${CDN}${name}.mp4?_nc_vs=exemple&efg=e30&oh=00_BBB&oe=6750ABCD`;

/** display_resources à trois tailles, dans le désordre (la plus grande n'est pas la dernière). */
const resources = (name: string) => [
  { src: photoUrl(name, 640), config_width: 640, config_height: 800 },
  { src: photoUrl(name, 1440), config_width: 1440, config_height: 1800 },
  { src: photoUrl(name, 150), config_width: 150, config_height: 150 },
];

const photoNode = (name: string, extra: Record<string, unknown> = {}) => ({
  id: "1",
  shortcode: "CodeExemple1",
  is_video: false,
  display_url: photoUrl(name, 1080),
  display_resources: resources(name),
  dimensions: { height: 1800, width: 1440 },
  accessibility_caption: null,
  owner: { id: "2", username: "compte.exemple" },
  ...extra,
});

const videoNode = (name: string, extra: Record<string, unknown> = {}) => ({
  ...photoNode(name),
  is_video: true,
  dimensions: { height: 800, width: 640 },
  video_url: videoUrl(name),
  ...extra,
});

const reelMedia = (extra: Record<string, unknown> = {}) => ({
  __typename: "GraphVideo",
  id: "1",
  shortcode: "CodeExemple1",
  is_video: true,
  display_url: photoUrl("reel-affiche", 1080),
  display_resources: resources("reel-affiche"),
  thumbnail_src: photoUrl("reel-vignette", 640),
  dimensions: { height: 1920, width: 1080 },
  video_duration: 12.7,
  video_view_count: 1,
  accessibility_caption: null,
  edge_media_to_caption: { edges: [{ node: { text: "texte fabriqué" } }] },
  product_type: "clips",
  owner: { id: "2", username: "Compte.Exemple", is_verified: false, profile_pic_url: photoUrl("avatar", 150) },
  video_url: videoUrl("reel"),
  ...extra,
});

const sidecarMedia = (nodes: unknown[]) => ({
  __typename: "GraphSidecar",
  id: "1",
  shortcode: "CodeExemple1",
  is_video: false,
  display_url: photoUrl("couverture", 1080),
  display_resources: resources("couverture"),
  dimensions: { height: 1800, width: 1440 },
  owner: { id: "2", username: "compte.exemple" },
  edge_sidecar_to_children: { edges: nodes.map((node) => ({ node })) },
});

const block = (media: unknown, context: Record<string, unknown> = {}) => ({
  context: { type: "media", shortcode: "CodeExemple1", copyright_blocked: false, ...context },
  gql_data: { shortcode_media: media },
});

/** La page telle que les sondes la décrivent : la valeur de contextJSON est une CHAÎNE JSON
 * (guillemets en \", barres obliques en \/), au milieu d'une très longue ligne ServerJS. */
function page(value: unknown): string {
  const inner = JSON.stringify(value);
  const encoded = JSON.stringify(inner).replace(/\//g, "\\/");
  return [
    "<!DOCTYPE html><html><head><title>Instagram</title></head><body>",
    '<script nonce="abc">requireLazy(["TimeSliceImpl","ServerJS"],function(TimeSlice,ServerJS){var s=(new ServerJS());s.handle({"define":[],"require":[',
    `["PolarisEmbedSimple@0123","init",[],[{"isRichEmbed":true,"isSidecar":false,"isGuideEmbed":false,"isProfileEmbed":false,"contextJSON":${encoded}}]],`,
    '["NavigationMetrics@0123","setPage",[],[{"page":"XPolarisEmbedPostController"}]]]});});</script>',
    "</body></html>",
  ].join("");
}

describe("parseInstagramEmbed : ce que la page contient", () => {
  it("reel : UNE vidéo, ses dimensions, sa durée, et le nom du compte (en minuscules)", () => {
    expect(parseInstagramEmbed(page(block(reelMedia())))).toEqual({
      ok: true,
      items: [{ kind: "video", url: videoUrl("reel"), width: 1080, height: 1920, durationSeconds: 12.7 }],
      creatorHandle: "compte.exemple",
    });
  });

  it("photo seule : la plus grande entrée de display_resources (pas la dernière, pas display_url)", () => {
    const result = parseInstagramEmbed(page(block(photoNode("seule"))));
    expect(result).toEqual({ ok: true, items: [{ kind: "photo", url: photoUrl("seule", 1440), width: 1440, height: 1800 }], creatorHandle: "compte.exemple" });
  });

  it("photo seule sans display_resources utilisable : display_url, avec les dimensions de la publication", () => {
    const result = parseInstagramEmbed(page(block(photoNode("seule", { display_resources: [{ src: "http://ailleurs.example/a.jpg", config_width: 2000, config_height: 2000 }] }))));
    expect(result).toEqual({ ok: true, items: [{ kind: "photo", url: photoUrl("seule", 1080), width: 1440, height: 1800 }], creatorHandle: "compte.exemple" });
  });

  it("carrousel de photos : tous les éléments, dans l'ordre", () => {
    const names = ["un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit"];
    const result = parseInstagramEmbed(page(block(sidecarMedia(names.map((name) => photoNode(name))))));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items.map((item) => item.url)).toEqual(names.map((name) => photoUrl(name, 1440)));
    expect(result.items.every((item) => item.kind === "photo")).toBe(true);
  });

  it("carrousel mélangé (photo, vidéo, photo, photo) : la vidéo à sa place, sans durée (les éléments n'en ont pas)", () => {
    const result = parseInstagramEmbed(page(block(sidecarMedia([photoNode("a"), videoNode("b"), photoNode("c"), photoNode("d")]))));
    expect(result).toEqual({
      ok: true,
      items: [
        { kind: "photo", url: photoUrl("a", 1440), width: 1440, height: 1800 },
        { kind: "video", url: videoUrl("b"), width: 640, height: 800, durationSeconds: null },
        { kind: "photo", url: photoUrl("c", 1440), width: 1440, height: 1800 },
        { kind: "photo", url: photoUrl("d", 1440), width: 1440, height: 1800 },
      ],
      creatorHandle: "compte.exemple",
    });
  });

  it("permis : 20 éléments (le maximum d'Instagram) ; refusé : 21 éléments", () => {
    const nodes = (count: number) => Array.from({ length: count }, (_, index) => photoNode(`p${index}`));
    const twenty = parseInstagramEmbed(page(block(sidecarMedia(nodes(MEDIA_MAX_ITEMS)))));
    expect(twenty.ok && twenty.items.length).toBe(MEDIA_MAX_ITEMS);
    expect(parseInstagramEmbed(page(block(sidecarMedia(nodes(MEDIA_MAX_ITEMS + 1)))))).toEqual({ ok: false, reason: "no_media" });
  });

  it("nom du compte illisible : null (la publication reste lisible)", () => {
    const result = parseInstagramEmbed(page(block(reelMedia({ owner: { username: "pas un pseudo !" } }))));
    expect(result.ok && result.creatorHandle).toBe(null);
  });

  it("une valeur échappée deux fois est lue aussi (une seconde lecture, pas plus)", () => {
    const twice = page(JSON.stringify(block(reelMedia())));
    expect(parseInstagramEmbed(twice).ok).toBe(true);
  });
});

describe("parseInstagramEmbed : rien d'exploitable → no_media, jamais d'exception", () => {
  const NONE = { ok: false, reason: "no_media" };

  it("page sans bloc, page vide, texte qui n'est pas une chaîne", () => {
    expect(parseInstagramEmbed("<html><body><video src=\"x\"></video></body></html>")).toEqual(NONE);
    expect(parseInstagramEmbed("")).toEqual(NONE);
    expect(parseInstagramEmbed(null as unknown as string)).toEqual(NONE);
  });

  it("bloc tronqué (chaîne jamais fermée, ou JSON coupé au milieu)", () => {
    const full = page(block(reelMedia()));
    expect(parseInstagramEmbed(full.slice(0, full.indexOf("contextJSON") + 400))).toEqual(NONE);
    const cut = '"contextJSON":"{\\"context\\":{\\"type\\":\\"media\\"},\\"gql_data\\":{\\"shortcode_media\\":{"';
    expect(parseInstagramEmbed(`<script>${cut}</script>`)).toEqual(NONE);
  });

  it("copyright_blocked : rien n'est lu, même si la vidéo est là", () => {
    expect(parseInstagramEmbed(page(block(reelMedia(), { copyright_blocked: true })))).toEqual(NONE);
  });

  it("reel « Regarder sur Instagram » (vidéo sans video_url) : no_media", () => {
    const { video_url: _ignored, ...withoutUrl } = reelMedia();
    expect(parseInstagramEmbed(page(block(withoutUrl)))).toEqual(NONE);
  });

  it("sans shortcode_media : no_media", () => {
    expect(parseInstagramEmbed(page({ context: { copyright_blocked: false }, gql_data: {} }))).toEqual(NONE);
  });

  it("un seul élément de carrousel inutilisable : toute la publication (jamais un carrousel à trous)", () => {
    const { video_url: _ignored, ...videoWithoutUrl } = videoNode("b");
    expect(parseInstagramEmbed(page(block(sidecarMedia([photoNode("a"), videoWithoutUrl, photoNode("c")]))))).toEqual(NONE);
    const foreign = photoNode("x", { display_url: "https://ailleurs.example/x.jpg", display_resources: [] });
    expect(parseInstagramEmbed(page(block(sidecarMedia([photoNode("a"), foreign]))))).toEqual(NONE);
  });

  it("refusé : hôte étranger, http:, blob: ; permis : le même élément sur l'hôte d'Instagram", () => {
    for (const bad of ["https://ailleurs.example/v.mp4", "http://scontent.cdninstagram.com/v.mp4", "blob:https://www.instagram.com/1234"]) {
      expect(parseInstagramEmbed(page(block(reelMedia({ video_url: bad }))))).toEqual(NONE);
    }
    expect(parseInstagramEmbed(page(block(reelMedia({ video_url: "https://scontent.cdninstagram.com/v.mp4" })))).ok).toBe(true);
  });

  it("refusé : dimensions absurdes (négatives, géantes, texte) ; permis : dimensions absentes (null)", () => {
    for (const dimensions of [{ width: -1, height: 800 }, { width: 1080, height: 1e9 }, { width: "1080", height: 1920 }]) {
      expect(parseInstagramEmbed(page(block(reelMedia({ dimensions }))))).toEqual(NONE);
    }
    const result = parseInstagramEmbed(page(block(reelMedia({ dimensions: undefined }))));
    expect(result.ok && result.items[0]).toEqual({ kind: "video", url: videoUrl("reel"), width: null, height: null, durationSeconds: 12.7 });
  });

  it("refusé : page de plus de 2 Mo ; permis : la même publication sous la borne", () => {
    const ok = page(block(reelMedia()));
    expect(parseInstagramEmbed(ok).ok).toBe(true);
    expect(parseInstagramEmbed(ok + " ".repeat(INSTAGRAM_EMBED_MAX_CHARS))).toEqual(NONE);
  });
});

describe("safeInstagramMediaUrl : seuls les fichiers d'Instagram en https", () => {
  it("permis : *.cdninstagram.com et *.fbcdn.net en https", () => {
    expect(safeInstagramMediaUrl("https://scontent.cdninstagram.com/a.jpg")).toBe("https://scontent.cdninstagram.com/a.jpg");
    expect(safeInstagramMediaUrl("https://scontent-cdg4-2.cdninstagram.com/a.jpg?oe=1")).not.toBeNull();
    expect(safeInstagramMediaUrl("https://video.xx.fbcdn.net/a.mp4")).not.toBeNull();
  });

  it("refusé : autre hôte, faux suffixe, http, blob, data, identifiant ou port, adresse trop longue", () => {
    for (const bad of [
      "https://evil.example/a.jpg",
      "https://cdninstagram.com.evil.example/a.jpg",
      "https://evilcdninstagram.com/a.jpg",
      "https://.cdninstagram.com/a.jpg",
      "http://scontent.cdninstagram.com/a.jpg",
      "blob:https://scontent.cdninstagram.com/1",
      "data:image/jpeg;base64,AAAA",
      "https://user@scontent.cdninstagram.com/a.jpg",
      "https://scontent.cdninstagram.com:8443/a.jpg",
      `https://scontent.cdninstagram.com/${"a".repeat(5000)}`,
      42,
    ]) {
      expect(safeInstagramMediaUrl(bad), String(bad).slice(0, 60)).toBeNull();
    }
  });
});
