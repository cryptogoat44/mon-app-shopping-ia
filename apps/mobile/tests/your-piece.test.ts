import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { SpotDraft } from "../src/lib/spot-draft";
import { YOUR_PIECES_KEPT_MAX, forgetYourPieces, launchNotes, rememberLaunch, rememberYourPiece, reopenedYourPiece, seenImage, yourPieceImage, yourPieceView } from "../src/lib/your-piece";

// Lot résultats lisibles : « Votre pièce », la zone montrée à Spotto, au-dessus
// de la meilleure proposition — seulement quand l'image est encore sur
// l'appareil, juste après le lancement. Rien n'est envoyé ni gardé pour elle.
const ZONE = { x: 0.25, y: 0.5, width: 0.5, height: 0.25 };

function draft(overrides: Partial<SpotDraft> = {}): SpotDraft {
  return {
    searchId: null,
    localImageUri: "file:///cache/photo.jpg",
    imageSize: { width: 1200, height: 1600 },
    crop: ZONE,
    words: null,
    ...overrides,
  };
}

describe("« Votre pièce » : présente ou non", () => {
  it("juste après le lancement : l'image de l'appareil et la zone analysée", () => {
    expect(yourPieceImage(true, draft())).toEqual({ uri: "file:///cache/photo.jpg", size: { width: 1200, height: 1600 }, crop: ZONE });
  });

  it("résultat rouvert (historique, page rechargée) : rien, même si un brouillon traîne en mémoire", () => {
    expect(yourPieceImage(false, draft())).toBeNull();
    expect(yourPieceImage(false, null)).toBeNull();
  });

  it("brouillon déjà oublié (« Fermer », autre onglet) : rien", () => {
    expect(yourPieceImage(true, null)).toBeNull();
  });

  it("aucune image : rien", () => {
    expect(yourPieceImage(true, draft({ localImageUri: null }))).toBeNull();
  });

  it("zone connue mais taille de l'image inconnue : rien plutôt qu'une mauvaise zone", () => {
    expect(yourPieceImage(true, draft({ imageSize: null }))).toBeNull();
    expect(yourPieceImage(true, draft({ imageSize: { width: 0, height: 0 } }))).toBeNull();
  });

  it("sans zone (image entière analysée) : l'image entière, même sans sa taille", () => {
    expect(yourPieceImage(true, draft({ crop: null }))).toEqual({ uri: "file:///cache/photo.jpg", size: { width: 1200, height: 1600 }, crop: null });
    expect(yourPieceImage(true, draft({ crop: null, imageSize: null }))).toEqual({ uri: "file:///cache/photo.jpg", size: null, crop: null });
  });
});

describe("« Votre pièce » : vignette de la seule zone analysée", () => {
  it("le cadre prend les proportions de la zone, sans dépasser la taille prévue", () => {
    // Zone de 600 × 400 pixels : plus large que haute.
    const view = yourPieceView({ uri: "file:///p.jpg", size: { width: 1200, height: 1600 }, crop: ZONE }, 56, 70);
    expect(view.frame.width).toBe(56);
    expect(view.frame.height).toBeCloseTo(56 / 1.5);
    // L'image entière est décalée pour que seule la zone paraisse dans le cadre.
    expect(view.image).not.toBeNull();
    expect(view.image!.left).toBeCloseTo(-0.25 * view.image!.width);
    expect(view.image!.top).toBeCloseTo(-0.5 * view.image!.height);
  });

  it("zone haute et étroite : limitée en hauteur", () => {
    const view = yourPieceView({ uri: "file:///p.jpg", size: { width: 1000, height: 1000 }, crop: { x: 0, y: 0, width: 0.2, height: 0.8 } }, 56, 70);
    expect(view.frame.height).toBe(70);
    expect(view.frame.width).toBeCloseTo(70 / 4);
  });

  it("sans zone : l'image entière, à ses proportions", () => {
    const view = yourPieceView({ uri: "file:///p.jpg", size: { width: 1600, height: 1200 }, crop: null }, 56, 70);
    expect(view.frame).toEqual({ width: 56, height: 42 });
    expect(view.image!.width).toBeCloseTo(56);
    expect(view.image!.height).toBeCloseTo(42);
    expect(Math.abs(view.image!.left) + Math.abs(view.image!.top)).toBe(0);
  });

  it("taille inconnue : l'image entière, contenue dans le cadre le plus grand", () => {
    expect(yourPieceView({ uri: "file:///p.jpg", size: null, crop: null }, 56, 70)).toEqual({ frame: { width: 56, height: 70 }, image: null });
  });
});

// Recette du build 12 dans le simulateur (17 décembre 2026, point 53 : « la vignette « Votre pièce » disparaît de la
// photo quand on revient au résultat ») : la page revenue par « ‹ » depuis la vidéo rouverte par « Une autre pièce » est
// une NOUVELLE page ; elle reprend la vignette retenue au lancement, tant que l'image est encore celle du brouillon.
describe("« Votre pièce » : page des résultats rouverte (point 53)", () => {
  beforeEach(() => forgetYourPieces());

  it("revenue par « ‹ » depuis la vidéo : la vignette du lancement, tant que le brouillon montre la même image", () => {
    const launched = yourPieceImage(true, draft());
    rememberYourPiece("s-1", launched);
    expect(reopenedYourPiece("s-1", draft())).toEqual(launched);
  });

  it("autre image au brouillon (une autre pièce entourée : l'ancienne image est effacée), « Fermer » (brouillon oublié) : rien", () => {
    rememberYourPiece("s-1", yourPieceImage(true, draft()));
    expect(reopenedYourPiece("s-1", draft({ localImageUri: "file:///cache/autre.jpg" }))).toBeNull();
    expect(reopenedYourPiece("s-1", draft({ localImageUri: null }))).toBeNull();
    expect(reopenedYourPiece("s-1", null)).toBeNull();
  });

  it("recherche jamais retenue, sans identifiant, ou lancement sans vignette : rien", () => {
    rememberYourPiece("s-1", yourPieceImage(true, draft()));
    expect(reopenedYourPiece("s-2", draft())).toBeNull();
    expect(reopenedYourPiece(undefined, draft())).toBeNull();
    rememberYourPiece(null, yourPieceImage(true, draft()));
    rememberYourPiece("s-3", null);
    expect(reopenedYourPiece("s-3", draft())).toBeNull();
  });

  it("la zone reste celle du lancement, même si la même image a été entourée de nouveau depuis", () => {
    rememberYourPiece("s-1", yourPieceImage(true, draft()));
    const other = { x: 0, y: 0, width: 0.5, height: 0.5 };
    expect(reopenedYourPiece("s-1", draft({ crop: other }))?.crop).toEqual(ZONE);
  });

  it("la ligne locale d'une capture d'iOS n'est pas retenue (ce qu'iOS a envoyé ne vit que dans le brouillon)", () => {
    rememberYourPiece("s-1", { uri: "file:///cache/photo.jpg", size: { width: 1200, height: 1600 }, crop: ZONE, diagnostic: "Reçu d'iOS" });
    expect(reopenedYourPiece("s-1", draft())).toEqual({ uri: "file:///cache/photo.jpg", size: { width: 1200, height: 1600 }, crop: ZONE });
  });

  it("en mémoire seulement, au plus 20 recherches (les plus anciennes oubliées)", () => {
    expect(YOUR_PIECES_KEPT_MAX).toBe(20);
    for (let index = 0; index <= YOUR_PIECES_KEPT_MAX; index += 1) rememberYourPiece(`s-${index}`, yourPieceImage(true, draft()));
    expect(reopenedYourPiece("s-0", draft())).toBeNull();
    expect(reopenedYourPiece("s-1", draft())).not.toBeNull();
    expect(reopenedYourPiece(`s-${YOUR_PIECES_KEPT_MAX}`, draft())).not.toBeNull();
    const lib = readFileSync(join(__dirname, "..", "src", "lib", "your-piece.ts"), "utf8");
    expect(lib).not.toMatch(/AsyncStorage|SecureStore|expo-file-system|fetch\(/);
  });

  // Nouveau look (version 6) : la vignette est retenue à la fin du lancement, juste avant d'ouvrir ses résultats, avec le
  // NUMÉRO de la recherche ; l'écran la lit par ce numéro, jamais dans le brouillon d'une autre pièce.
  it("l'écran Résultat : retenue par chaque lancement avant d'ouvrir ses résultats, lue par le numéro de la recherche, page rouverte comprise", () => {
    const read = (path: string) => readFileSync(join(__dirname, "..", "src", path), "utf8");
    const screen = read("app/(app)/spot/result.tsx");
    expect(screen).toContain('const shownSearchId = state.kind === "ready" ? state.result.searchId : searchId;');
    expect(screen).toContain("const [yourPiece] = useState(() => seenImage(shownSearchId, fromLaunch.current, getDraft()));");
    // Les deux seuls endroits d'où un lancement ouvre ses résultats.
    const launches: [string, string, string][] = [
      ["lib/use-spot-launch.ts", "rememberLaunch(outcome.searchId, getDraft(), launchedUri.current, getSpotVideo() !== null);", "router.push({"],
      ["app/(app)/spot/analysis.tsx", "rememberLaunch(outcome.searchId, getDraft(), imageUri, getSpotVideo() !== null);", "router.replace({"],
    ];
    for (const [path, remember, open] of launches) {
      const source = read(path);
      const opening = source.indexOf(`${open} pathname: "/spot/result", params });`);
      expect(opening, path).toBeGreaterThan(-1);
      expect(source.lastIndexOf(remember, opening), path).toBeGreaterThan(-1);
      expect(source.slice(source.lastIndexOf(remember, opening), opening).split("\n").length, path).toBeLessThanOrEqual(4);
    }
  });

  it("un lancement retient l'image, sa zone et ses mots avec son numéro ; la ligne « Reçu d'iOS » seulement juste après lui", () => {
    const sent = draft({ words: "robe en lin", visualCapture: null });
    rememberLaunch("s-1", sent, "file:///cache/photo.jpg");
    expect(launchNotes("s-1")).toEqual({ source: { kind: "yourImage" }, draft: { ...sent, visualCapture: null } });
    for (const fromLaunch of [true, false]) expect(seenImage("s-1", fromLaunch, sent)).toEqual(yourPieceImage(true, sent));
    // Refusé : une autre recherche, un autre brouillon, ou un brouillon qui ne montre pas l'image partie.
    expect(seenImage("s-2", true, sent)).toBeNull();
    expect(launchNotes("s-2")).toBeNull();
    expect(seenImage("s-1", true, draft({ localImageUri: "file:///cache/autre.jpg" }))).toBeNull();
    rememberLaunch("s-3", sent, "file:///cache/autre.jpg");
    expect(launchNotes("s-3")).toBeNull();
    expect(seenImage("s-3", true, sent)).toBeNull();
  });
});
