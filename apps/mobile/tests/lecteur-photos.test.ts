import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  OPEN_ACTIONS_HEIGHT,
  STEPPER_HEIGHT,
  STRIP_HEIGHT,
  VIEWER_START,
  circledHeight,
  controlsHeight,
  galleryAspect,
  noneReadable,
  openFrame,
  positionText,
  stepItem,
  traceActive,
  unreadableItems,
  viewerLayout,
  viewerReducer,
  viewerStart,
  type ViewerState,
} from "../src/lib/viewer-state";
import { MEDIA_MAX_ITEMS, type LocalMediaItem } from "../src/lib/spot-media";
import { CONTROLS_HEIGHT } from "../src/lib/player-state";
import { photoFrameHeight, searchButtonVisible } from "../src/lib/words-outcome";
import type { PieceZone } from "../src/lib/piece-trace";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

// Build 7 (voie B), lot « photos » : la même page pour une photo, plusieurs photos et une publication mêlée (photos et
// vidéos). Build 9 (lot « branchement ») : le lecteur des builds 7-8 (fichiers téléchargés, bande de vignettes) est
// retiré ; les photos s'ouvrent dans l'écran du lecteur OFFICIEL (components/official-spot.tsx), avec UN SEUL carrousel,
// identique pour TikTok et Instagram : « ‹ 3 / 8 › », sans vignettes ni points (croquis v3, planche 4). Logique pure
// (lib/viewer-state.ts) et tests qui lisent le source.

const code = (path: string) =>
  readFileSync(join(__dirname, "..", path), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
const spot = code("src/components/official-spot.tsx");
const stage = code("src/components/official-stage.tsx");
const strip = code("src/components/photo-strip.tsx");
const driver = code("src/lib/use-official-driver.ts");
const label = code("src/components/video-context-label.tsx");

const photo = (n = 1, over: Partial<Extract<LocalMediaItem, { kind: "photo" }>> = {}): LocalMediaItem => ({
  kind: "photo",
  uri: `file:///cache/medias/p${n}.jpg`,
  width: 1440,
  height: 1920,
  bytes: 600_000,
  ...over,
});
const video = (over: Partial<Extract<LocalMediaItem, { kind: "video" }>> = {}): LocalMediaItem => ({
  kind: "video",
  uri: "file:///cache/medias/v.mp4",
  width: 640,
  height: 800,
  durationSeconds: null,
  bytes: 1_060_000,
  ...over,
});
const eight = Array.from({ length: 8 }, (_, i) => photo(i + 1));
const zone: PieceZone = { crop: { x: 0.2, y: 0.3, width: 0.4, height: 0.5 }, trace: [{ x: 0.2, y: 0.3 }] };

describe("la forme de la page selon la publication", () => {
  it("une vidéo seule (lot « lecteur »), une photo seule, plusieurs photos, une publication mêlée", () => {
    expect(viewerLayout([video()])).toBe("video");
    expect(viewerLayout([photo()])).toBe("photo");
    expect(viewerLayout(eight)).toBe("photos");
    expect(viewerLayout([photo(1), video(), photo(2), photo(3)])).toBe("mixed");
    // Plusieurs vidéos : la bande, et la barre sous elle (comme une publication mêlée).
    expect(viewerLayout([video(), video()])).toBe("mixed");
  });

  it("la place sous le média : la barre (108) ; rien pour une photo seule ; bande + « ‹ 3 / 8 › » = 108, le gabarit de la barre ; mêlée : bande + barre (la plus haute, réservée)", () => {
    expect(STRIP_HEIGHT).toBe(56);
    expect(STEPPER_HEIGHT).toBe(52);
    expect(controlsHeight("video")).toBe(CONTROLS_HEIGHT);
    expect(controlsHeight("photo")).toBe(0);
    expect(controlsHeight("photos")).toBe(CONTROLS_HEIGHT);
    expect(controlsHeight("mixed")).toBe(56 + CONTROLS_HEIGHT);
  });

  it("le cadre à l'ouverture : la vidéo seule inchangée ; les photos ont la même règle avec leur propre place", () => {
    const safe = 844 - 47 - 34;
    expect(openFrame(390, safe, 9 / 16)).toEqual(openFrame(390, safe, 9 / 16, CONTROLS_HEIGHT));
    const single = openFrame(390, safe, 3 / 4, controlsHeight("photo"));
    const many = openFrame(390, safe, 3 / 4, controlsHeight("photos"));
    const mixed = openFrame(390, safe, 3 / 4, controlsHeight("mixed"));
    expect(many.height).toBeLessThanOrEqual(safe - OPEN_ACTIONS_HEIGHT);
    expect(single.height).toBeGreaterThanOrEqual(many.height);
    expect(mixed.height).toBeLessThanOrEqual(safe - (OPEN_ACTIONS_HEIGHT - CONTROLS_HEIGHT) - 56 - CONTROLS_HEIGHT);
  });

  it("le format du cadre d'une publication : le plus haut des formats connus (il ne change pas d'une photo à l'autre) ; aucun connu : null", () => {
    expect(galleryAspect([photo(1, { width: 1080, height: 1350 }), video({ width: 640, height: 800 }), photo(2, { width: 1080, height: 1920 })])).toBeCloseTo(1080 / 1920, 6);
    expect(galleryAspect([photo(1, { width: null, height: null }), photo(2, { width: 1080, height: 1080 })])).toBe(1);
    expect(galleryAspect([photo(1, { width: null, height: null })])).toBeNull();
    expect(galleryAspect([photo(1, { width: 0, height: 100 })])).toBeNull();
  });
});

describe("changer de photo : sous la photo, jamais en glissant dessus", () => {
  it("‹ › : un pas, sans sortir de la liste (rien ne boucle, rien ne se bloque) ; le compteur « 3 / 8 »", () => {
    expect(stepItem(2, 1, 8)).toBe(3);
    expect(stepItem(2, -1, 8)).toBe(1);
    expect(stepItem(7, 1, 8)).toBe(7);
    expect(stepItem(0, -1, 8)).toBe(0);
    expect(positionText(2, 8)).toBe("3 / 8");
    expect(positionText(42, 8)).toBe("8 / 8");
  });

  it("changer d'élément efface la zone ; revenir sur une photo ne la rappelle pas ; une photo est entourable aussitôt, une vidéo s'ouvre", () => {
    const circled: ViewerState = { phase: "circled", zone };
    expect(viewerReducer(circled, { type: "item", kind: "photo" })).toEqual({ phase: "paused", zone: null });
    expect(viewerReducer(circled, { type: "item", kind: "video" })).toEqual({ phase: "opening", zone: null });
    expect(viewerReducer({ phase: "playing", zone: null }, { type: "item", kind: "photo" })).toEqual({ phase: "paused", zone: null });
    // Une vidéo en cours d'ouverture peut être quittée.
    expect(viewerReducer(VIEWER_START, { type: "item", kind: "photo" })).toEqual({ phase: "paused", zone: null });
    // Refusé : un échec reste final.
    expect(viewerReducer({ phase: "failed", zone: null }, { type: "item", kind: "photo" })).toEqual({ phase: "failed", zone: null });
  });

  it("« Effacer » (build 11 : l'ancien « Changer de photo ») efface la zone, la photo reste ; sans zone, rien ne change", () => {
    expect(viewerReducer({ phase: "circled", zone }, { type: "clear" })).toEqual({ phase: "paused", zone: null });
    const paused: ViewerState = { phase: "paused", zone: null };
    expect(viewerReducer(paused, { type: "clear" })).toBe(paused);
    expect(viewerReducer(VIEWER_START, { type: "clear" })).toBe(VIEWER_START);
  });

  it("une photo est TOUJOURS entourable : départ en pause (couche de tracé active) ; une vidéo part de l'ouverture", () => {
    expect(viewerStart("photo")).toEqual({ phase: "paused", zone: null });
    expect(traceActive(viewerStart("photo").phase)).toBe(true);
    expect(viewerStart("video")).toBe(VIEWER_START);
    expect(traceActive(viewerStart("video").phase)).toBe(false);
  });

  it("source : les points (build 10) remplacent la barre ; un toucher court sur une photo ne fait rien ; jamais de glissé sur la photo pour changer", () => {
    // Retours du build 14 : le point de la photo montrée, touché, la garde pendant que la musique joue (onHold).
    expect(spot).toContain("<PhotoDots index={tk.photoIndex} count={tk.photoCount} onGo={goTo} onHold={holdShown} forwardDisabled={!hook.canGoForward} />");
    expect(spot).toContain("const onTapPaused = hook.card ? unfreeze : canPlay || (!hook.revealed && !isPhotos) ? tapPaused : noop;");
    expect(stage).not.toMatch(/onSwipe|pagingEnabled|FlatList/);
    expect(spot).not.toMatch(/pagingEnabled/);
    // Changer efface la zone et l'image déjà prise.
    expect(spot).toMatch(/const goTo = useCallback\([\s\S]*?invalidateFrame\(\);[\s\S]*?dropPosed\(\);[\s\S]*?dispatch\(\{ type: "item", kind: "photo" \}\);/);
    expect(spot).toMatch(/const clearZone = useCallback\(\(\) => \{\s*Keyboard\.dismiss\(\);\s*invalidateFrame\(\);\s*dispatch\(\{ type: "clear" \}\);/);
  });

  it("un seul carrousel, identique pour TikTok et Instagram : aucune vignette ; build 10 : des points seuls (ni flèches, ni compteur) ; Instagram presse les flèches de sa carte", () => {
    expect(strip).not.toMatch(/PhotoStrip|THUMB_WIDTH|FlatList|expo-video|expo-image/);
    expect(strip).toContain("export function PhotoDots(");
    // Décision du fondateur du 10 décembre 2026 : « Points seuls » : plus de flèches, plus de « 3 / 8 » à l'écran.
    expect(strip).not.toMatch(/PhotoStepper|ChevronIcon|positionText|<Text/);
    expect(strip).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    // TikTok : navigateTo (lecteur officiel) ; Instagram : l'élément demandé au script de la carte (goToItem).
    expect(driver).toContain("goToPhoto: hook.goToPhoto,");
    expect(driver).toContain("ig.goToItem(index);");
  });
});

describe("une photo, un carrousel, l'élément vidéo d'un carrousel d'Instagram", () => {
  it("le cadre des photos (348 × 619) : VoiceOver lit l'image « Zone analysée » et son aide ; une vidéo, un bouton", () => {
    expect(stage).toContain('accessibilityRole={p.isPhoto ? undefined : "button"}');
    expect(spot).toContain("isPhoto={!canPlay}");
  });

  it("l'élément vidéo d'un carrousel d'Instagram : toucher = lecture/pause, sous « ‹ 3 / 8 › » (pas de seconde rangée)", () => {
    expect(driver).toContain('itemPlays: ig.media === "video",');
    expect(spot).toContain("const canPlay = tk.itemPlays;");
    expect(spot).toContain("if (!canPlay || !hook.revealed");
  });
});

describe("robustesse : jamais d'impasse, jamais de message d'erreur", () => {
  it("éléments illisibles d'emblée : sans fichier, ou fichier absent du téléphone", () => {
    const exists = (uri: string) => !uri.includes("absent");
    expect([...unreadableItems([photo(1), photo(2, { uri: "file:///absent.jpg" }), photo(3, { uri: "" })], exists)]).toEqual([1, 2]);
    expect(unreadableItems(eight, exists).size).toBe(0);
  });

  it("repli seulement quand AUCUN élément n'est lisible ; un seul illisible au milieu : on passe au suivant", () => {
    expect(noneReadable(new Set([0, 1, 2]), 3)).toBe(true);
    expect(noneReadable(new Set([1]), 3)).toBe(false);
    expect(noneReadable(new Set(), 1)).toBe(false);
    expect(noneReadable(new Set([0]), 1)).toBe(true);
  });

  it("source : jusqu'à 20 éléments relus d'une publication (règle commune) ; l'image posée est une seule image à la fois", () => {
    expect(MEDIA_MAX_ITEMS).toBe(20);
    expect(stage).toContain('zoomed={p.posed ? <Image source={{ uri: p.posed.uri }} style={StyleSheet.absoluteFill} contentFit="fill" cachePolicy="none" accessible={false} /> : null}');
    expect(spot.match(/<OfficialStage/g)).toHaveLength(1);
  });
});

describe("l'image cherchée = l'image de la photo affichée, prise sur le téléphone", () => {
  it("source : une photo d'abord par l'instantané de la vue (une photo est une image ordinaire de la page), effacée après ; jamais d'image demandée au serveur ; pas d'instant", () => {
    expect(spot).toContain('kind: isPhotos && !canPlay ? "photo" : "video"');
    expect(spot).toContain("const stillPhoto = isPhotos && !canPlay;");
    expect(spot).toContain("const seconds = momentUnknown ? null : momentOfFrame(shot.seconds);");
    expect(spot).toContain("discardImageAfterSearch: true,");
    expect(spot).not.toMatch(/fetchVideoLinkFrame|downloadFileAsync|from "@\/lib\/api"/);
    expect(strip).not.toMatch(/fetchVideoLinkFrame|downloadFileAsync|from "@\/lib\/api"|\btrack\(|https?:\/\//);
    expect(code("src/lib/player-capture-rules.ts")).toContain('if (kind === "photo") return ["snapshot", "redraw"];');
  });
});

describe("état « entourée » et textes", () => {
  it("source : build 11 (croquis 22) « ‹ Photo 3/8 › » à gauche, qui change VRAIMENT de photo (une seule photo : rien), « Effacer » à droite, « Utiliser toute l'image » pour VoiceOver, la pastille « Associée aux photos … · 3 / 8 », puis le bloc « question »", () => {
    const circledBranch = spot.slice(spot.indexOf("{circled ? ("), spot.indexOf("{notice ? ("));
    // Les flèches : la même navigation que les points (goTo), éteintes au bout, lues « Photo précédente / suivante ».
    expect(circledBranch).toMatch(/\) : !canPlay \? \(\s*<>\s*\{arrowsShown \? \(/);
    expect(circledBranch).toContain("onPress={() => goToNeighbour(-1)}");
    expect(circledBranch).toContain("onPress={() => goToNeighbour(1)}");
    expect(circledBranch).toContain("accessibilityState={{ disabled: !arrows.back }}");
    expect(circledBranch).toContain("accessibilityState={{ disabled: !arrows.forward }}");
    expect(circledBranch).toContain("accessibilityLabel={stepLabel}");
    expect(spot).toContain("const arrowsShown = isPhotos && arrows.shown;");
    expect(spot).toMatch(/const goToNeighbour = useCallback\([\s\S]*?if \(target !== null\) goTo\(target\);/);
    // « Effacer » : l'ancien geste (la zone seule), sous un nom honnête ; jamais plus « Changer de photo » sur la même photo.
    expect(circledBranch).toMatch(/<Pressable onPress=\{clearZone\} style=\{styles\.clear\} accessibilityRole="button" accessibilityLabel=\{t\.player\.photos\.clearZoneLabel\}>/);
    expect(spot).not.toContain("changePhoto");
    expect(circledBranch.indexOf("t.targeting.wholeImage")).toBeGreaterThan(circledBranch.indexOf("t.player.photos.clearZone"));
    expect(circledBranch).toContain("<VideoContextLabel key={frameReady.key} label={contextLabel} />");
    expect(circledBranch).toContain("<SpotQuestion key={frameReady.key} question={question} photoShown={false} />");
    expect(circledBranch).not.toContain("<PhotoStepper");
    expect(spot).toContain("const contextLabel = isPhotos ? t.player.photos.attachedPhotos(platformName, hook.card ? null : position) : undefined;");
    expect(label).toContain("{override ?? label}");
    // La phrase dessous ne parle pas de « vidéo » pour des photos.
    expect(label).toContain("{override !== undefined ? t.player.photos.sharedAnonymously : <>{t.videoLink.sharedAnonymously}</>}");
  });

  it("« Chercher cette pièce » visible sans défiler, y compris en 320 × 568 : la même règle que la vidéo (la photo rétrécit)", () => {
    for (const available of [548, 763]) {
      const input = { available, level: "field" as const, context: 58, hint: 0, lines: 64, note: 54, consent: 60 };
      const photoHeight = photoFrameHeight(input);
      const shown = circledHeight({ questionPhotoHeight: photoHeight, openHeight: 2_000, available });
      expect(shown).toBeGreaterThan(photoHeight);
      expect(searchButtonVisible({ ...input, photo: photoHeight, keyboard: 0, after: 0, scrolledToEnd: false })).toBe(true);
    }
    expect(spot).toContain("const shrink = circled && posed !== null && panelPlaced;");
  });

  it("VoiceOver : dans une publication, la photo est « réglable » (haut/bas = suivante/précédente), « Photo 3 sur 8 » ; jamais sur le site", () => {
    expect(spot).toContain('const adjustable = isPhotos && hook.revealed && !hook.card && Platform.OS !== "web";');
    expect(spot).toContain('accessibilityRole={adjustable ? "adjustable" : undefined}');
    expect(spot).toContain('if (event.nativeEvent.actionName === "increment") goTo(tk.photoIndex + 1);');
    expect(spot).toContain('else if (event.nativeEvent.actionName === "decrement") goTo(tk.photoIndex - 1);');
    expect(fr.carousel.position(3, 8)).toBe("Photo 3 sur 8");
    expect(en.carousel.position(3, 8)).toBe("Photo 3 of 8");
  });

  it("les nouvelles clés, mot pour mot, FR et EN à égalité", () => {
    const f = fr.player.photos;
    const e = en.player.photos;
    expect(Object.keys(e)).toEqual(Object.keys(f));
    // Build 11 (croquis 22) : « Changer de photo » (qui ne changeait pas de photo) est remplacé.
    expect("changePhoto" in f).toBe(false);
    expect(f.counter(3, 8)).toBe("Photo 3/8");
    expect(e.counter(3, 8)).toBe("Photo 3/8");
    expect([f.previousPhoto, f.nextPhoto, f.clearZone, f.clearZoneLabel]).toEqual(["Photo précédente", "Photo suivante", "Effacer", "Effacer la zone entourée"]);
    expect([e.previousPhoto, e.nextPhoto, e.clearZone, e.clearZoneLabel]).toEqual(["Previous photo", "Next photo", "Clear", "Clear the circled area"]);
    expect(f.photosBy("Instagram", "exemple")).toBe("Photos Instagram de @exemple");
    expect(f.photoBy("TikTok", "exemple")).toBe("Photo TikTok de @exemple");
    expect(f.photosTitle("Instagram")).toBe("Photos Instagram");
    expect(f.photoTitle("Instagram")).toBe("Photo Instagram");
    expect(f.postBy("Instagram", "exemple")).toBe("Publication Instagram de @exemple");
    expect(f.postTitle("Instagram")).toBe("Publication Instagram");
    expect(f.attachedPhotos("Instagram", "3 / 8")).toBe("Associée aux photos Instagram · 3 / 8");
    expect(f.attachedPhotos("Instagram", null)).toBe("Associée aux photos Instagram");
    expect(f.attachedPhoto("Instagram")).toBe("Associée à la photo Instagram");
    expect(f.attachedPost("Instagram", "2 / 4")).toBe("Associée à la publication Instagram · 2 / 4");
    expect(f.videoPosition(2, 4)).toBe("Vidéo 2 sur 4");
    expect(f.previous).toBe("Élément précédent");
    expect(f.next).toBe("Élément suivant");
    expect(e.photosBy("Instagram", "exemple")).toBe("Instagram photos by @exemple");
    expect(e.photoBy("TikTok", "exemple")).toBe("TikTok photo by @exemple");
    expect(e.postBy("Instagram", "exemple")).toBe("Instagram post by @exemple");
    expect(e.attachedPhotos("Instagram", "3 / 8")).toBe("Linked to the Instagram photos · 3 / 8");
    expect(e.attachedPhotos("Instagram", null)).toBe("Linked to the Instagram photos");
    expect(e.attachedPhoto("Instagram")).toBe("Linked to the Instagram photo");
    expect(e.attachedPost("Instagram", "2 / 4")).toBe("Linked to the Instagram post · 2 / 4");
    expect(e.videoPosition(2, 4)).toBe("Video 2 of 4");
    expect(e.previous).toBe("Previous item");
    expect(e.next).toBe("Next item");
    expect(f.sharedAnonymously).toBe("Les pièces trouvées seront ajoutées, sans votre nom, aux pièces repérées de cette publication.");
    expect(e.sharedAnonymously).toBe("The pieces found will be added, without your name, to the pieces spotted in this post.");
    // Jamais « vidéo » pour des photos.
    for (const key of ["previousPhoto", "nextPhoto", "clearZone", "clearZoneLabel", "photosTitle", "photoTitle", "attachedPhoto", "sharedAnonymously"] as const) {
      const value = f[key];
      expect(typeof value === "function" ? value("Instagram") : value).not.toMatch(/vidéo/i);
    }
  });
});

describe("build 9 : le lecteur des builds 7-8 et sa bande de vignettes sont retirés", () => {
  it("refusé : NativeSpot, son cadre, la bande, la vignette d'une vidéo prise sur le fichier téléchargé, la route d'essai", () => {
    for (const path of ["src/components/native-spot.tsx", "src/components/media-stage.tsx", "src/lib/frame-capture.ts", "src/app/(app)/dev/lecteur-essai.tsx"]) {
      expect(existsSync(join(__dirname, "..", path)), path).toBe(false);
    }
    expect(strip).not.toContain("PhotoStrip");
  });
});
