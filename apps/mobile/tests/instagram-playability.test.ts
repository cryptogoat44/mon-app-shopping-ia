import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { IG_PLAYABILITY_MAX_CHARS, igCardDecision, parseInstagramPlayability, playabilityKind, playabilityVerdict, type IgPlayability } from "../src/lib/instagram-playability";
import { IG_MUSIC_REASON_CONFIRMED, IG_MUTED_LINE_CONFIRMED } from "../src/lib/player-flags";

// Build 9, lot « Instagram prévisible » : les oui/non lus dans la page d'intégration d'Instagram, sans jamais rendre une
// chaîne venue de la page. Pages FABRIQUÉES (squelette « contextJSON » anonyme : aucun compte, aucune légende ni image
// réels) ; les adresses de fichiers sont inventées et ne nomment aucun hôte réel.

const FILE = "https://fichiers.example/v/clip.mp4?signature=abc123";
const CAPTION = "Légende inventée pour l'essai";
const ACCOUNT = "compte.exemple";

type Node = Record<string, unknown>;
const video = (extra: Node = {}): Node => ({ __typename: "GraphVideo", is_video: true, dimensions: { width: 1080, height: 1920 }, video_duration: 12.74, video_url: FILE, ...extra });
const photo = (extra: Node = {}): Node => ({ __typename: "GraphImage", is_video: false, dimensions: { width: 1080, height: 1350 }, display_url: "https://fichiers.example/p/photo.jpg", ...extra });

/** Une page d'intégration fabriquée : le bloc `contextJSON` échappé deux fois, comme celles des sondes. */
function page(media: Node | null, context: Node = { type: "media", copyright_blocked: false }): string {
  const contextJson = JSON.stringify({ context, gql_data: media ? { shortcode_media: { owner: { username: ACCOUNT }, edge_media_to_caption: { edges: [{ node: { text: CAPTION } }] }, ...media } } : {} });
  return `<html><head><title>Instagram</title></head><script>s.handle({"require":[["PolarisEmbedSimple","init",[],[{"contextJSON":${JSON.stringify(contextJson)}}]]]});</script></html>`;
}
const read = (html: string | null, status = 200, finalUrl: string | null = "https://www.instagram.com/reel/CodeExemple1/embed/") => parseInstagramPlayability({ status, finalUrl, html });

describe("parseInstagramPlayability : lisible", () => {
  it("vidéo avec fichier → lisible, sorte « video », un élément, format et durée ; jamais muette sans le drapeau", () => {
    expect(read(page(video()))).toEqual({ playable: true, kind: "video", items: 1, aspect: 0.56, durationSeconds: 12.7, lockedItems: [], muted: false });
  });

  it("photo seule → lisible, sorte « photos »", () => {
    expect(read(page(photo()))).toEqual({ playable: true, kind: "photos", items: 1, aspect: 0.8, durationSeconds: null, lockedItems: [], muted: false });
  });

  it("carrousel de photos → « photos » ; avec une vidéo sans fichier → « mixed », l'élément verrouillé listé, les photos restent lisibles", () => {
    const photos = { __typename: "GraphSidecar", dimensions: { width: 1080, height: 1350 }, edge_sidecar_to_children: { edges: [{ node: photo() }, { node: photo() }, { node: photo() }] } };
    expect(read(page(photos))).toEqual({ playable: true, kind: "photos", items: 3, aspect: 0.8, durationSeconds: null, lockedItems: [], muted: false });
    const mixed = { __typename: "GraphSidecar", edge_sidecar_to_children: { edges: [{ node: photo() }, { node: video({ video_url: "" }) }, { node: video() }] } };
    expect(read(page(mixed))).toEqual({ playable: true, kind: "mixed", items: 3, aspect: 0.8, durationSeconds: null, lockedItems: [1], muted: false });
  });

  it("should_mute_audio vrai → lisible mais muette (la ligne « son réservé » reste derrière IG_MUTED_LINE_CONFIRMED, éteint)", () => {
    expect(read(page(video({ clips_music_attribution_info: { uses_original_audio: false, should_mute_audio: true } })))).toMatchObject({ playable: true, muted: true });
    expect(IG_MUTED_LINE_CONFIRMED).toBe(false);
  });
});

describe("parseInstagramPlayability : non lisible (la vraie carte « Regarder sur Instagram »)", () => {
  it("vidéo sans fichier et musique du catalogue (uses_original_audio faux) → music_locked", () => {
    expect(read(page(video({ video_url: null, clips_music_attribution_info: { uses_original_audio: false, should_mute_audio: false } })))).toEqual({ playable: false, reason: "music_locked" });
  });

  it("vidéo sans fichier, autre cas (son original, pas de bloc musique, chaîne vide) → no_video_url", () => {
    expect(read(page(video({ video_url: undefined, clips_music_attribution_info: { uses_original_audio: true } })))).toEqual({ playable: false, reason: "no_video_url" });
    expect(read(page(video({ video_url: undefined })))).toEqual({ playable: false, reason: "no_video_url" });
    expect(read(page(video({ video_url: "" })))).toEqual({ playable: false, reason: "no_video_url" });
  });

  it("copyright_blocked vrai → copyright_blocked, même avec un fichier", () => {
    expect(read(page(video(), { copyright_blocked: true }))).toEqual({ playable: false, reason: "copyright_blocked" });
  });

  // 1er janvier 2027 (essai du build 16) : les pages verrouillées des vraies vidéos portent les deux à la fois ; la carte dit la
  // musique quand c'est elle, et « seulement dans son app » quand on ne le sait pas.
  it("verrouillée par les droits : avec une musique du catalogue → music_locked ; un son d'origine, une photo, aucune publication → copyright_blocked", () => {
    const locked = { copyright_blocked: true };
    const song = (own: boolean) => video({ video_url: null, clips_music_attribution_info: { uses_original_audio: own, artist_name: "Artiste inventé", song_name: "Titre inventé" } });
    expect(read(page(song(false), locked))).toEqual({ playable: false, reason: "music_locked" });
    expect(read(page(song(true), locked))).toEqual({ playable: false, reason: "copyright_blocked" });
    expect(read(page(photo(), locked))).toEqual({ playable: false, reason: "copyright_blocked" });
    expect(read(page(null, locked))).toEqual({ playable: false, reason: "copyright_blocked" });
  });

  it("carrousel entièrement verrouillé → no_video_url", () => {
    const locked = { __typename: "GraphSidecar", edge_sidecar_to_children: { edges: [{ node: video({ video_url: null }) }, { node: video({ video_url: "" }) }] } };
    expect(read(page(locked))).toEqual({ playable: false, reason: "no_video_url" });
  });

  it("statut 404 → not_embeddable", () => {
    expect(read("<html>introuvable</html>", 404)).toEqual({ playable: false, reason: "not_embeddable" });
  });
});

describe("parseInstagramPlayability : inconnu (passager : on ne conclut rien)", () => {
  it("redirection vers /accounts/login, ou page sans bloc avec un titre de connexion → login_wall", () => {
    expect(read(page(video()), 200, "https://www.instagram.com/accounts/login/?next=%2Freel%2F")).toEqual({ playable: "unknown", reason: "login_wall" });
    expect(read("<html><head><title>Login • Instagram</title></head></html>")).toEqual({ playable: "unknown", reason: "login_wall" });
    expect(read("<html><head><title>Connexion • Instagram</title></head></html>")).toEqual({ playable: "unknown", reason: "login_wall" });
  });

  it("une seule photo (vraies pages, 9 décembre) : pas de bloc de la publication, seulement le réglage de page et la photo → photos, 1 élément", () => {
    const settings = `<script>{"contextJSON":${JSON.stringify(JSON.stringify({ page: "embed", page_type: "media", page_uri: "/p/x/embed/" }))}}</script>`;
    const single = `<html><head><title>Instagram</title></head><body>${settings}<img class="EmbeddedMediaImage" alt=""></body></html>`;
    expect(read(single)).toEqual({ playable: true, kind: "photos", items: 1, aspect: null, durationSeconds: null, lockedItems: [], muted: false });
    expect(read(`<html><body><img class="EmbeddedMediaImage"></body></html>`)).toMatchObject({ playable: true, kind: "photos" });
    // Page blanche (aucune photo) ou une balise vidéo : on ne conclut rien.
    expect(read(`<html><body>${settings}</body></html>`)).toEqual({ playable: "unknown", reason: "page_changed" });
    expect(read(`<html><body><img class="EmbeddedMediaImage"><video playsinline></video></body></html>`)).toEqual({ playable: "unknown", reason: "page_changed" });
  });

  it("page lue sans bloc, bloc illisible ou sans publication → page_changed", () => {
    expect(read("<html><head><title>Instagram</title></head><body></body></html>")).toEqual({ playable: "unknown", reason: "page_changed" });
    expect(read('<script>{"contextJSON":"{pas du json"}</script>')).toEqual({ playable: "unknown", reason: "page_changed" });
    expect(read(page(null))).toEqual({ playable: "unknown", reason: "page_changed" });
  });

  it("autre statut, page non lue ou trop lourde → unreachable ; jamais d'exception", () => {
    expect(read(page(video()), 500)).toEqual({ playable: "unknown", reason: "unreachable" });
    expect(read(page(video()), 429)).toEqual({ playable: "unknown", reason: "unreachable" });
    expect(read(null)).toEqual({ playable: "unknown", reason: "unreachable" });
    expect(read("x".repeat(IG_PLAYABILITY_MAX_CHARS + 1))).toEqual({ playable: "unknown", reason: "unreachable" });
    expect(() => parseInstagramPlayability({ status: 200, finalUrl: "pas une adresse", html: {} as unknown as string })).not.toThrow();
  });
});

describe("refusé : rien de la page ne sort", () => {
  it("ni adresse, ni nom de compte, ni légende, quel que soit le cas", () => {
    const cases = [
      page(video()),
      page(video({ video_url: null, clips_music_attribution_info: { uses_original_audio: false, artist_name: "Artiste inventé", song_name: "Titre inventé" } })),
      page({ __typename: "GraphSidecar", edge_sidecar_to_children: { edges: [{ node: photo() }, { node: video({ video_url: "" }) }] } }),
      page(video(), { copyright_blocked: true }),
    ];
    for (const html of cases) {
      const text = JSON.stringify(read(html));
      for (const forbidden of ["http", "fichiers.example", ACCOUNT, CAPTION, "Artiste", "Titre", "signature"]) expect(text, forbidden).not.toContain(forbidden);
    }
  });

  it("le module ne nomme aucun hôte de fichiers d'Instagram, ne lit jamais l'adresse (seulement « une chaîne non vide »), ni le réseau", () => {
    const source = readFileSync(join(__dirname, "../src/lib/instagram-playability.ts"), "utf8");
    expect(source).not.toMatch(/cdninstagram|fbcdn|fetch\(|new URL\(.*video_url/);
    expect(source).toContain('const hasFile = (value: unknown): boolean => typeof value === "string" && value !== "";');
  });
});

describe("igCardDecision : ce que voit la personne", () => {
  const playable: IgPlayability = { playable: true, kind: "video", items: 1, aspect: 0.56, durationSeconds: 12, lockedItems: [], muted: false };
  it("permis : non lisible → la carte, avec sa raison ; « musique » seulement si la sonde l'a confirmée", () => {
    expect(igCardDecision({ precheck: { playable: false, reason: "music_locked" }, embed: "pending" }, false)).toEqual({ show: "card", reason: "app_only" });
    expect(igCardDecision({ precheck: { playable: false, reason: "music_locked" }, embed: "pending" }, true)).toEqual({ show: "card", reason: "music" });
    expect(igCardDecision({ precheck: { playable: false, reason: "copyright_blocked" }, embed: "pending" }, true)).toEqual({ show: "card", reason: "app_only" });
    expect(igCardDecision({ precheck: { playable: false, reason: "no_video_url" }, embed: "ok" }, true)).toEqual({ show: "card", reason: "app_only" });
    expect(igCardDecision({ precheck: { playable: false, reason: "not_embeddable" }, embed: "pending" })).toEqual({ show: "card", reason: "refused" });
    // 1er janvier 2027 (essai du build 16) : la constante est allumée, la raison mesurée sur de vraies vidéos.
    expect(IG_MUSIC_REASON_CONFIRMED).toBe(true);
    expect(igCardDecision({ precheck: { playable: false, reason: "music_locked" }, embed: "pending" })).toEqual({ show: "card", reason: "music" });
  });

  it("oEmbed refusé par notre serveur (404 embed_unavailable) → la carte « refusée », quelle que soit la pré-lecture", () => {
    expect(igCardDecision({ precheck: playable, embed: "refused" })).toEqual({ show: "card", reason: "refused" });
    expect(igCardDecision({ precheck: { playable: "unknown", reason: "login_wall" }, embed: "refused" })).toEqual({ show: "card", reason: "refused" });
  });

  it("refusé : un cas inconnu ne montre JAMAIS la carte (on ne dit jamais « réservée ») ; lisible → le lecteur", () => {
    for (const reason of ["login_wall", "timeout", "page_changed", "unreachable"] as const) {
      for (const embed of ["ok", "busy", "pending"] as const) expect(igCardDecision({ precheck: { playable: "unknown", reason }, embed }), `${reason} ${embed}`).toEqual({ show: "player_with_hint" });
    }
    expect(igCardDecision({ precheck: playable, embed: "busy" })).toEqual({ show: "player" });
    expect(igCardDecision({ precheck: { ...playable, muted: true }, embed: "ok" })).toEqual({ show: "player" });
  });

  it("statistique : le verdict (lisible ou la raison) et la sorte (« unknown » sans verdict lisible)", () => {
    expect([playabilityVerdict(playable), playabilityKind(playable)]).toEqual(["playable", "video"]);
    expect([playabilityVerdict({ playable: false, reason: "music_locked" }), playabilityKind({ playable: false, reason: "music_locked" })]).toEqual(["music_locked", "unknown"]);
    expect(playabilityVerdict({ playable: "unknown", reason: "timeout" })).toBe("timeout");
  });
});
