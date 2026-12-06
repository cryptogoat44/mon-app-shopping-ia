import { readFileSync } from "node:fs";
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
// vidéos), derrière NATIVE_VIEWER = false. Logique pure (lib/viewer-state.ts) et tests qui lisent le source.

const code = (path: string) =>
  readFileSync(join(__dirname, "..", path), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
const spot = code("src/components/native-spot.tsx");
const stage = code("src/components/media-stage.tsx");
const strip = code("src/components/photo-strip.tsx");
const capture = code("src/lib/frame-capture.ts");
const captureWeb = code("src/lib/frame-capture.web.ts");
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

  it("« Changer de photo » efface la zone (la bande revient) ; sans zone, rien ne change", () => {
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

  it("source : la bande (un toucher affiche la photo) et « ‹ 3 / 8 › » remplacent la barre ; un toucher court sur la photo ne fait rien", () => {
    expect(spot).toContain("onTapPaused={videoItem ? play : noop}");
    expect(spot).toContain("onSelect={(at) => goTo(at)}");
    expect(spot).toContain("onStep={(delta) => goTo(stepItem(index, delta, count))}");
    // La photo ne prend aucun glissé pour changer : seule la couche de tracé est posée dessus.
    expect(stage).not.toMatch(/PanResponder|onSwipe|pagingEnabled|FlatList/);
    expect(spot).not.toMatch(/pagingEnabled/);
    // Changer efface la zone et l'image déjà prise.
    expect(spot).toMatch(/const goTo = useCallback\([\s\S]*?invalidateFrame\(\);[\s\S]*?dispatch\(\{ type: "item", kind \}\);/);
    expect(spot).toMatch(/const clearZone = useCallback\(\(\) => \{\s*Keyboard\.dismiss\(\);\s*invalidateFrame\(\);\s*dispatch\(\{ type: "clear" \}\);/);
  });

  it("source : la bande — vignettes de 44 × 52 pt (cible tactile), la photo affichée cernée, défilement libre, ▶ sur une vidéo, décodées petites", () => {
    expect(strip).toContain("export const THUMB_WIDTH = 44;");
    expect(strip).toContain("export const THUMB_HEIGHT = 52;");
    expect(strip).toContain("horizontal");
    expect(strip).not.toContain("pagingEnabled");
    expect(strip).toContain("scrollsToTop={false}");
    expect(strip).toContain("thumbSelected: { borderColor: color.encre }");
    expect(strip).toContain("accessibilityState={{ selected }}");
    expect(strip).toMatch(/item\.kind === "video" \? \(\s*<View style=\{styles\.playBadge\}/);
    expect(strip).toContain("enforceEarlyResizing");
    // ‹ › : les boutons de pas de la barre (même dessin), inactifs aux bouts.
    expect(strip).toContain("<ChevronIcon back stroke={canBack ? color.encre : color.acier} />");
    expect(strip).toContain("disabled={!canForward}");
    expect(strip).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  });
});

describe("une photo seule, une publication mêlée", () => {
  it("une photo seule : ni bande ni compteur ; l'écran « Entourez la pièce » sur la photo (VoiceOver : l'image « Zone analysée » et son aide)", () => {
    expect(spot).toMatch(/\{multi \? \(\s*<View style=\{styles\.controls\}>\s*<PhotoStrip/);
    expect(spot).toMatch(/\) : multi \? \(\s*<View style=\{layout === "mixed" \? styles\.reserved : null\}>\s*<PhotoStepper/);
    expect(stage).toContain('accessibilityRole={isPhoto ? undefined : "button"}');
  });

  it("mêlée : la barre de lecture SOUS la bande pour une vidéo, la rangée pour une photo, la place la plus haute réservée (108)", () => {
    expect(spot).toContain("reserved: { height: CONTROLS_HEIGHT },");
    const below = spot.slice(spot.indexOf("<PhotoStrip"), spot.indexOf("<PhotoStepper"));
    expect(below).toContain("<PlayerControls");
  });

  it("mêlée : la vignette d'une vidéo prise sur le téléphone (petite, au début), une à la fois, libérée avec l'écran ; à défaut, la plinthe et ▶", () => {
    expect(capture).toContain("export async function videoPoster(localUri: string, maxEdge: number): Promise<VideoThumbnail | null>");
    expect(capture).toContain("spare.generateThumbnailsAsync(0, { maxWidth: maxEdge, maxHeight: maxEdge })");
    expect(capture).toMatch(/export async function videoPoster[\s\S]*?finally \{\s*spare\?\.release\(\);/);
    expect(spot).toContain("const POSTER_EDGE = 160;");
    expect(spot).toMatch(/for \(const poster of made\) \{\s*try \{\s*poster\.release\(\);/);
    expect(captureWeb).toMatch(/export async function videoPoster[\s\S]*?return null;/);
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

  it("source : une photo illisible (décodage, vignette, 12 s) montre la plinthe et ne prend pas le doigt ; la bande et ‹ › restent", () => {
    expect(spot).toContain("onPhotoError={() => markUnreadable(indexRef.current)}");
    expect(spot).toContain("onUnreadable={markUnreadable}");
    expect(spot).toContain("unreadable={isBad ? item.kind : null}");
    expect(stage).toContain("active={traceActive(p.phase) && p.revealed && !p.scrubbing && !unreadable}");
    expect(stage).toContain('{unreadable === "video" ? <PlayIcon size={28} fill={color.acier} /> : null}');
    // Un élément illisible n'est pas une vidéo jouable : la rangée ‹ › reste pour passer au suivant.
    expect(spot).toContain('const videoItem = item.kind === "video" && !isBad ? item : null;');
  });

  it("source : jusqu'à 20 éléments ; une seule grande image décodée à la fois (aucune gardée en mémoire), les autres en vignettes", () => {
    expect(MEDIA_MAX_ITEMS).toBe(20);
    expect(stage).toMatch(/<Image\s+source=\{\{ uri: p\.photo\.uri \}\}[\s\S]*?cachePolicy="none"/);
    expect(stage).toContain('contentFit="contain"');
    expect(spot.match(/<MediaStage/g)).toHaveLength(1);
  });

  it("source : un signal d'un élément quitté ne compte jamais (index noté avec chaque signal)", () => {
    expect(spot).toContain('if (indexRef.current !== shown) return;\n      if (next === "error") markUnreadable(shown);');
    expect(spot).toContain("if (readyOnce || indexRef.current !== shown) return;");
    expect(spot).toContain("const opening = shown === startIndex && !startUsed.current;");
  });
});

describe("l'image cherchée = le fichier de la photo affichée", () => {
  it("source : réduite au bord 1 600 par le chemin d'une photo importée (un nouveau JPEG, effacé après) ; jamais d'image demandée au serveur ; pas d'instant", () => {
    expect(spot).toContain("const prepared = await prepareSharedPhoto(item.uri, known?.width ?? null, known?.height ?? null);");
    expect(spot).toContain("momentSeconds: null, actualTime: null, retried: false");
    expect(spot).toContain("discardImageAfterSearch: true,");
    expect(spot).not.toMatch(/fetchVideoLinkFrame|downloadFileAsync|from "@\/lib\/api"|\btrack\(/);
    expect(strip).not.toMatch(/fetchVideoLinkFrame|downloadFileAsync|from "@\/lib\/api"|\btrack\(|https?:\/\//);
    // Une vidéo d'une publication : le moyen du lot « lecteur », sans instant noté (il ne dirait pas de quel élément).
    expect(spot).toContain("momentSeconds: multi ? null : momentOfFrame(result.frame.actualTime)");
  });
});

describe("état « entourée » et textes", () => {
  it("source : « ‹ Changer de photo » à gauche (une seule photo : rien), « Utiliser toute l'image » à droite, la pastille « Associée aux photos … · 3 / 8 », puis le bloc « question »", () => {
    const circledBranch = spot.slice(spot.indexOf("{circled ? ("), spot.indexOf("{multi ? (\n              <View style={styles.controls}>"));
    expect(circledBranch).toMatch(/\) : multi \? \(\s*<Pressable onPress=\{clearZone\}[\s\S]*?t\.player\.photos\.changePhoto/);
    expect(circledBranch.indexOf("t.targeting.wholeImage")).toBeGreaterThan(circledBranch.indexOf("t.player.photos.changePhoto"));
    expect(circledBranch).toContain("<VideoContextLabel key={frameReady.key} label={contextLabel} />");
    expect(circledBranch).toContain("<SpotQuestion key={frameReady.key} question={question} photoShown={false} />");
    expect(circledBranch).not.toContain("<PhotoStrip");
    expect(spot).toContain("t.player.photos.attachedPhotos(platformName, positionText(index, count))");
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
    expect(spot).toContain("boxHeight={multi ? stageHeight : undefined}");
  });

  it("VoiceOver : dans une publication, la photo est « réglable » (haut/bas = suivante/précédente), « Photo 3 sur 8 » ; jamais sur le site", () => {
    expect(spot).toContain('const adjustable = multi && (isPhoto || isBad) && Platform.OS !== "web";');
    expect(spot).toContain('accessibilityRole={adjustable ? "adjustable" : undefined}');
    expect(spot).toContain('if (event.nativeEvent.actionName === "increment") goTo(stepItem(index, 1, count), true);');
    expect(spot).toContain('else if (event.nativeEvent.actionName === "decrement") goTo(stepItem(index, -1, count), true);');
    expect(fr.carousel.position(3, 8)).toBe("Photo 3 sur 8");
    expect(en.carousel.position(3, 8)).toBe("Photo 3 of 8");
  });

  it("les nouvelles clés, mot pour mot, FR et EN à égalité", () => {
    const f = fr.player.photos;
    const e = en.player.photos;
    expect(Object.keys(e)).toEqual(Object.keys(f));
    expect(f.changePhoto).toBe("Changer de photo");
    expect(e.changePhoto).toBe("Change photo");
    expect(f.photosBy("Instagram", "exemple")).toBe("Photos Instagram de @exemple");
    expect(f.photoBy("TikTok", "exemple")).toBe("Photo TikTok de @exemple");
    expect(f.photosTitle("Instagram")).toBe("Photos Instagram");
    expect(f.photoTitle("Instagram")).toBe("Photo Instagram");
    expect(f.postBy("Instagram", "exemple")).toBe("Publication Instagram de @exemple");
    expect(f.postTitle("Instagram")).toBe("Publication Instagram");
    expect(f.attachedPhotos("Instagram", "3 / 8")).toBe("Associée aux photos Instagram · 3 / 8");
    expect(f.attachedPhoto("Instagram")).toBe("Associée à la photo Instagram");
    expect(f.attachedPost("Instagram", "2 / 4")).toBe("Associée à la publication Instagram · 2 / 4");
    expect(f.videoPosition(2, 4)).toBe("Vidéo 2 sur 4");
    expect(f.previous).toBe("Élément précédent");
    expect(f.next).toBe("Élément suivant");
    expect(e.photosBy("Instagram", "exemple")).toBe("Instagram photos by @exemple");
    expect(e.photoBy("TikTok", "exemple")).toBe("TikTok photo by @exemple");
    expect(e.postBy("Instagram", "exemple")).toBe("Instagram post by @exemple");
    expect(e.attachedPhotos("Instagram", "3 / 8")).toBe("Linked to the Instagram photos · 3 / 8");
    expect(e.attachedPhoto("Instagram")).toBe("Linked to the Instagram photo");
    expect(e.attachedPost("Instagram", "2 / 4")).toBe("Linked to the Instagram post · 2 / 4");
    expect(e.videoPosition(2, 4)).toBe("Video 2 of 4");
    expect(e.previous).toBe("Previous item");
    expect(e.next).toBe("Next item");
    expect(f.sharedAnonymously).toBe("Les pièces trouvées seront ajoutées, sans votre nom, aux pièces repérées de cette publication.");
    expect(e.sharedAnonymously).toBe("The pieces found will be added, without your name, to the pieces spotted in this post.");
    // Jamais « vidéo » pour des photos.
    for (const key of ["changePhoto", "photosTitle", "photoTitle", "attachedPhoto", "sharedAnonymously"] as const) {
      const value = f[key];
      expect(typeof value === "function" ? value("Instagram") : value).not.toMatch(/vidéo/i);
    }
  });
});

describe("rien ne change pour l'app publiée ni pour les props du lecteur", () => {
  it("les props de NativeSpot restent celles du lot « lecteur », dans le même ordre, plus `onShot` (lot « branchement ») et `belowFold` (relecture finale), facultatives", () => {
    const props = spot.slice(spot.indexOf("export interface NativeSpotProps {"), spot.indexOf("}\n", spot.indexOf("export interface NativeSpotProps {")));
    const names = [...props.matchAll(/^\s{2}(\w+)\??:/gm)].map((match) => match[1]);
    expect(names).toEqual(["media", "startAt", "onFailure", "onReady", "onFrame", "onShot", "preparingSince", "preparingProgress", "onBack", "belowFold"]);
    // Facultatives : un appelant qui ne les donne pas (route d'essai) reste valable ; onShot dit l'élément et l'instant.
    expect(props).toContain("  onShot?: (shot: { itemIndex: number; seconds: number | null }) => void;");
    expect(props).toContain("  belowFold?: ReactNode;");
  });

  it("la route d'essai accepte une publication fabriquée (plusieurs fichiers du dossier « Documents »), développement seulement", () => {
    const route = readFileSync(join(__dirname, "../src/app/(app)/dev/lecteur-essai.tsx"), "utf8");
    expect(route.split("\n").find((line) => line.includes("__DEV__") && line.includes("return"))).toContain('if (!__DEV__) return <Redirect href="/" />;');
    expect(route).toContain("params.fichiers.split(\",\").filter((one) => /^[\\w.-]+$/.test(one)).slice(0, 20)");
    expect(route).toContain("itemIndex: Number.isFinite(element) ? element : 0");
  });
});
