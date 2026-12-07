import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_FRAME_RATE,
  END_AUDIO_GAP_S,
  LOADING_DRIFT_MS,
  driftFraction,
  LAUNCH_TITLE_BLOCK,
  LOADING_LINE_MS,
  LOADING_SLOW_MS,
  OPEN_ACTIONS_HEIGHT,
  VIEWER_START,
  captureSeconds,
  circledHeight,
  fallbackDue,
  frameMatches,
  loadingLine,
  momentOfFrame,
  openFrame,
  pickItem,
  startSeconds,
  traceActive,
  viewerReducer,
  type ViewerState,
} from "../src/lib/viewer-state";
import { MEDIA_READY_TIMEOUT_MS, type LocalMedia } from "../src/lib/spot-media";
import { WHOLE_IMAGE_ZONE, type PieceZone } from "../src/lib/piece-trace";
import { PHOTO_FIXED_HEIGHT, SMALL_SCREEN_EXTRA, photoFrameHeight, searchButtonVisible } from "../src/lib/words-outcome";
import { CONTROLS_HEIGHT } from "../src/lib/player-state";
import { NATIVE_VIEWER } from "../src/lib/player-flags";
import { lightPalette, darkPalette } from "../src/theme/tokens";
import { formatPlayerTime } from "../src/lib/player-state";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

// Build 7 (voie B), lot « lecteur » : le lecteur de Spotto — regarder, mettre en pause, entourer directement sur la
// vidéo, un seul écran (NativeSpot), derrière NATIVE_VIEWER = false. Logique pure (lib/viewer-state.ts) et tests qui
// lisent le source (aucun rendu React Native ici).

const raw = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
const code = (path: string) =>
  raw(path)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
const spot = code("src/components/native-spot.tsx");
const stage = code("src/components/media-stage.tsx");
const preparing = code("src/components/media-preparing.tsx");
const capture = code("src/lib/frame-capture.ts");
const captureWeb = code("src/lib/frame-capture.web.ts");
const state = code("src/lib/viewer-state.ts");
const route = raw("src/app/(app)/dev/lecteur-essai.tsx");
const NEW_FILES = [
  "src/components/native-spot.tsx",
  "src/components/media-stage.tsx",
  "src/components/media-preparing.tsx",
  "src/lib/frame-capture.ts",
  "src/lib/frame-capture.web.ts",
  "src/lib/viewer-state.ts",
  "src/app/(app)/dev/lecteur-essai.tsx",
];

const video = (over: Partial<Extract<LocalMedia["items"][number], { kind: "video" }>> = {}): LocalMedia["items"][number] => ({
  kind: "video",
  uri: "file:///cache/medias/a.mp4",
  width: 1080,
  height: 1920,
  durationSeconds: 12.7,
  bytes: 1_000_000,
  ...over,
});
const photo: LocalMedia["items"][number] = { kind: "photo", uri: "file:///cache/medias/p.jpg", width: 1080, height: 1350, bytes: 600_000 };
const zone: PieceZone = { crop: { x: 0.2, y: 0.3, width: 0.4, height: 0.5 }, trace: [{ x: 0.2, y: 0.3 }] };

describe("l'élément montré (lot « photos » : une vidéo, une photo, ou un élément d'une publication)", () => {
  it("permis : une vidéo seule (index 0 par défaut ou donné)", () => {
    const one = pickItem({ items: [video()] }, undefined);
    expect(one.ok && one.index).toBe(0);
    expect(pickItem({ items: [video()] }, { itemIndex: 0, seconds: 3 }).ok).toBe(true);
  });

  it("refusé (« unreadable », l'appelant replie) : aucun élément, un fichier vide seul, plus de 20 éléments, aucun fichier", () => {
    expect(pickItem({ items: [] }, undefined)).toEqual({ ok: false, reason: "unreadable" });
    expect(pickItem({ items: [video({ uri: "" })] }, undefined)).toEqual({ ok: false, reason: "unreadable" });
    expect(pickItem({ items: Array.from({ length: 21 }, () => photo) }, undefined)).toEqual({ ok: false, reason: "unreadable" });
    expect(pickItem({ items: [video({ uri: "" }), { ...photo, uri: "" }] }, undefined)).toEqual({ ok: false, reason: "unreadable" });
  });

  it("permis (lot « photos », le refus provisoire du lot « lecteur » est retiré) : une photo, plusieurs éléments, l'index demandé, ramené dans la liste", () => {
    expect(pickItem({ items: [photo] }, undefined)).toMatchObject({ ok: true, index: 0, item: photo });
    expect(pickItem({ items: [video(), photo] }, { itemIndex: 1 })).toMatchObject({ ok: true, index: 1, item: photo });
    expect(pickItem({ items: Array.from({ length: 20 }, () => photo) }, { itemIndex: 19 })).toMatchObject({ ok: true, index: 19 });
    expect(pickItem({ items: [video()] }, { itemIndex: 1 })).toMatchObject({ ok: true, index: 0 });
    expect(pickItem({ items: [video(), photo] }, { itemIndex: -3 })).toMatchObject({ ok: true, index: 0 });
  });
});

describe("startAt : l'instant d'ouverture, exact et borné", () => {
  it("permis : l'instant demandé tel quel ; durée inconnue : tel quel", () => {
    expect(startSeconds(3.9, 12.7)).toBe(3.9);
    expect(startSeconds(3.9, null)).toBe(3.9);
    expect(startSeconds(undefined, 12.7)).toBe(0);
  });
  it("refusé : au-delà de la fin (ramené à durée − 0,1), négatif ou illisible (0)", () => {
    expect(startSeconds(99, 12.7)).toBe(12.6);
    expect(startSeconds(-2, 12.7)).toBe(0);
    expect(startSeconds(Number.NaN, 12.7)).toBe(0);
  });
});

describe("les états de l'écran (viewerReducer)", () => {
  const paused: ViewerState = { phase: "paused", zone: null };
  const circled: ViewerState = { phase: "circled", zone };

  it("ouverture : seule « prête » (ou un échec) la fait sortir — en pause, sans zone", () => {
    expect(viewerReducer(VIEWER_START, { type: "play" })).toBe(VIEWER_START);
    expect(viewerReducer(VIEWER_START, { type: "zone", zone })).toBe(VIEWER_START);
    expect(viewerReducer(VIEWER_START, { type: "ready" })).toEqual({ phase: "paused", zone: null });
    expect(viewerReducer(VIEWER_START, { type: "fail" })).toEqual({ phase: "failed", zone: null });
  });

  it("toute lecture et tout saut effacent la zone", () => {
    expect(viewerReducer(circled, { type: "play" })).toEqual({ phase: "playing", zone: null });
    expect(viewerReducer(circled, { type: "seek" })).toEqual({ phase: "paused", zone: null });
    expect(viewerReducer({ phase: "playing", zone: null }, { type: "seek" })).toEqual({ phase: "playing", zone: null });
  });

  it("permis : entourer en pause, retracer une fois entourée ; refusé : entourer en lecture", () => {
    expect(viewerReducer(paused, { type: "zone", zone })).toEqual(circled);
    const other: PieceZone = { ...WHOLE_IMAGE_ZONE };
    expect(viewerReducer(circled, { type: "zone", zone: other })).toEqual({ phase: "circled", zone: other });
    const playing: ViewerState = { phase: "playing", zone: null };
    expect(viewerReducer(playing, { type: "zone", zone })).toBe(playing);
  });

  it("pause : seulement depuis la lecture (l'arrière-plan d'iOS met en pause : l'écran suit) ; une zone n'est pas perdue par une pause", () => {
    expect(viewerReducer({ phase: "playing", zone: null }, { type: "pause" })).toEqual(paused);
    expect(viewerReducer(circled, { type: "pause" })).toBe(circled);
  });

  it("un échec est final : plus rien ne change ensuite", () => {
    const failed = viewerReducer(circled, { type: "fail" });
    expect(failed).toEqual({ phase: "failed", zone: null });
    for (const event of [{ type: "ready" }, { type: "play" }, { type: "zone", zone }] as const) expect(viewerReducer(failed, event)).toBe(failed);
  });

  it("la couche de tracé prend le doigt en pause et une fois entourée, jamais en lecture ni à l'ouverture", () => {
    expect(traceActive("paused")).toBe(true);
    expect(traceActive("circled")).toBe(true);
    expect(traceActive("playing")).toBe(false);
    expect(traceActive("opening")).toBe(false);
    expect(traceActive("failed")).toBe(false);
  });
});

describe("l'attente d'ouverture (loadingLine) et le repli (fallbackDue)", () => {
  it("rien pendant la première seconde ; la ligne et « Préparation… » à 1 s ; « Encore un instant… » à 3 s", () => {
    expect(loadingLine(0, null)).toEqual({ visible: false, text: null, fraction: null });
    expect(loadingLine(LOADING_LINE_MS - 1, null).visible).toBe(false);
    expect(loadingLine(LOADING_LINE_MS, null)).toEqual({ visible: true, text: "preparing", fraction: null });
    expect(loadingLine(LOADING_SLOW_MS - 1, null).text).toBe("preparing");
    expect(loadingLine(LOADING_SLOW_MS, null).text).toBe("still");
    expect([LOADING_LINE_MS, LOADING_SLOW_MS]).toEqual([1_000, 3_000]);
  });

  it("l'avancement exact quand il est connu, borné à 0..1 ; sinon null (la ligne dérive sans finir)", () => {
    expect(loadingLine(1_500, 0.42).fraction).toBe(0.42);
    expect(loadingLine(1_500, 1.7).fraction).toBe(1);
    expect(loadingLine(1_500, -1).fraction).toBe(0);
    expect(loadingLine(1_500, Number.NaN).fraction).toBeNull();
  });

  it("repli : une erreur du lecteur tout de suite ; 12 s sans lecture possible ; jamais une vidéo prête", () => {
    expect(fallbackDue(0, "error")).toBe("unreadable");
    expect(fallbackDue(MEDIA_READY_TIMEOUT_MS - 1, "loading")).toBeNull();
    expect(fallbackDue(MEDIA_READY_TIMEOUT_MS, "loading")).toBe("timeout");
    expect(fallbackDue(MEDIA_READY_TIMEOUT_MS, "idle")).toBe("timeout");
    expect(fallbackDue(60_000, "readyToPlay")).toBeNull();
    expect(MEDIA_READY_TIMEOUT_MS).toBe(12_000);
  });
});

describe("l'image cherchée = exactement l'image à l'écran (frameMatches)", () => {
  it("permis : l'image affichée à l'instant demandé (elle commence au plus une image plus tôt)", () => {
    expect(frameMatches(3.92, 3.9, 30)).toBe(true);
    expect(frameMatches(3.9, 3.9, 30)).toBe(true);
    expect(frameMatches(3.9, 3.9001, 30)).toBe(true);
  });
  it("refusé : une image plus tard, plus d'une image plus tôt, rien, une cadence plus rapide qui rend l'écart trop grand", () => {
    expect(frameMatches(3.9, 3.95, 30)).toBe(false);
    expect(frameMatches(3.9, 3.85, 30)).toBe(false);
    expect(frameMatches(3.9, null, 30)).toBe(false);
    expect(frameMatches(3.9, undefined, 30)).toBe(false);
    expect(frameMatches(3.92, 3.9, 60)).toBe(false);
  });
  it("cadence inconnue : 30 images par seconde", () => {
    expect(DEFAULT_FRAME_RATE).toBe(30);
    expect(frameMatches(3.92, 3.9, null)).toBe(frameMatches(3.92, 3.9, 30));
    expect(frameMatches(3.92, 3.9, 0)).toBe(true);
  });
  it("l'instant demandé ne dépasse jamais la dernière image ; le moment noté = les secondes entières de l'image", () => {
    expect(captureSeconds(12.7, 12.7)).toBeCloseTo(12.699, 6);
    expect(captureSeconds(3.9, 12.7)).toBe(3.9);
    expect(captureSeconds(-1, null)).toBe(0);
    expect(momentOfFrame(3.9)).toBe(3);
    expect(momentOfFrame(3.9999)).toBe(4);
    expect(momentOfFrame(0)).toBe(0);
  });
});

describe("les hauteurs : la vidéo rétrécit, « Chercher cette pièce » reste visible sans défiler", () => {
  it("à l'ouverture : la plus grande place au-dessus de la barre (108), la ligne du compte et « Utiliser toute l'image »", () => {
    expect(OPEN_ACTIONS_HEIGHT).toBe(CONTROLS_HEIGHT + 4 + 36 + 8 + 44);
    const tall = openFrame(390, 844 - 47 - 34, 9 / 16);
    expect(tall.height).toBeLessThanOrEqual(844 - 47 - 34 - OPEN_ACTIONS_HEIGHT);
    expect(tall.width).toBe(Math.floor(tall.height * (9 / 16)));
  });

  it("entourée : la hauteur de la photo de « Entourez la pièce » + le titre et la consigne que cet écran n'a pas ; jamais plus grande qu'à l'ouverture", () => {
    expect(LAUNCH_TITLE_BLOCK).toBe(66);
    expect(circledHeight({ questionPhotoHeight: 300, openHeight: 500, available: 763 })).toBe(366);
    expect(circledHeight({ questionPhotoHeight: 300, openHeight: 330, available: 763 })).toBe(330);
    // Petit écran : la seconde ligne de consigne de « Entourez la pièce » est rendue aussi.
    expect(circledHeight({ questionPhotoHeight: 120, openHeight: 400, available: 548 })).toBe(120 + 66 + SMALL_SCREEN_EXTRA);
  });

  it("320 × 568 (texte agrandi, juste entourée) et 390 × 844 (note et accord affichés) : la même règle que « Entourez la pièce » — le bouton entièrement visible", () => {
    // Cet écran = « Entourez la pièce » sans son titre ni sa consigne (66, + 20 sur petit écran), avec une vidéo plus
    // haute d'autant : le bas de « Chercher cette pièce » est au même endroit. (Au-delà du plancher de la photo, la
    // descente de secours du bloc « question » — keepButtonInView — joue ici comme là-bas.)
    const cases = [
      { available: 548, level: "field" as const, context: 58, hint: 0, lines: 64, note: 54, consent: 60 },
      { available: 763, level: "noted" as const, context: 58, hint: 0, lines: 64, note: 54, consent: 60 },
    ];
    for (const input of cases) {
      const available = input.available;
      const photo = photoFrameHeight(input);
      const video = circledHeight({ questionPhotoHeight: photo, openHeight: 2_000, available });
      const extra = LAUNCH_TITLE_BLOCK + (available < 600 ? SMALL_SCREEN_EXTRA : 0);
      expect(video - extra).toBe(photo);
      expect(searchButtonVisible({ ...input, photo, keyboard: 0, after: 0, scrolledToEnd: false })).toBe(true);
    }
    expect(PHOTO_FIXED_HEIGHT).toBe(283);
  });
});

describe("NativeSpot : un seul écran, des fichiers du téléphone, jamais d'image demandée au serveur", () => {
  it("n'obtient ni ne télécharge rien, ne demande aucune image au serveur, aucune vue web, aucune statistique nouvelle", () => {
    for (const path of NEW_FILES) {
      const source = code(path);
      expect(source, path).not.toMatch(/fetchVideoLinkFrame|react-native-webview|downloadFileAsync|from "@\/lib\/api"|from "\.\/api"/);
      expect(source, path).not.toMatch(/\btrack\(/);
      expect(source, path).not.toMatch(/react-native-gesture-handler|react-native-reanimated/);
      expect(source, path).not.toMatch(/https?:\/\/(?!www\.(instagram|tiktok)\.com\/(reel\/ESSAI|@essai))/);
    }
  });

  it("la vidéo : VideoView sans commandes natives, sans image dans l'image ni plein écran ; lecteur coupé, sans couper la musique", () => {
    expect(stage).toContain("nativeControls={false}");
    expect(stage).toContain("allowsPictureInPicture={false}");
    expect(stage).toContain("fullscreenOptions={{ enable: false }}");
    expect(stage).toContain('contentFit="contain"');
    expect(spot).toContain("useVideoPlayer(videoItem ? { uri: videoItem.uri } : null, (created) => {");
    expect(spot).toContain("created.muted = true;");
    expect(spot).toContain('created.audioMixingMode = "mixWithOthers";');
    // Le son ouvert au premier Lecture : la musique d'une autre app s'arrête alors.
    expect(spot).toContain('player.audioMixingMode = "auto";');
  });

  it("les gestes : la couche de tracé seulement en pause (et pas pendant le glissé de la barre) ; toucher = lecture en pause, pause en lecture", () => {
    expect(stage).toContain("active={traceActive(p.phase) && p.revealed && !p.scrubbing && !unreadable}");
    expect(stage).toContain("onTap={p.onTapPaused}");
    expect(stage).toMatch(/\{playing && !p\.photo \? \(\s*<Pressable[\s\S]*?onPress=\{p\.onTapPlaying\}/);
    expect(spot).toContain("onTapPaused={videoItem ? play : noop}");
    expect(spot).toContain("onTapPlaying={pause}");
    expect(spot).toContain("player.scrubbingModeOptions = { scrubbingModeEnabled: dragging };");
    expect(spot).toContain("seekSpacingMs={SEEK_SPACING_MS}");
  });

  it("la barre du build 6 reste telle quelle pour le lecteur officiel : 250 ms sans la prop ; le lecteur de Spotto la règle à 33 ms", () => {
    const controls = code("src/components/player-controls.tsx");
    expect(controls).toContain("const SEEK_THROTTLE_MS = 250;");
    expect(controls).toContain("const seekSpacing = p.seekSpacingMs ?? SEEK_THROTTLE_MS;");
    expect(controls).toContain("function seekTo(target: number, force: boolean, spacing = live.current.seekSpacing) {");
    expect(spot).toContain("const SEEK_SPACING_MS = 33;");
    // Le lecteur officiel ne la passe pas.
    expect(code("src/app/(app)/spot/lecteur.tsx")).not.toContain("seekSpacingMs");
  });

  it("l'image : générée sur le téléphone à l'instant du lecteur (bord 1 600), contrôlée, secours sur le même fichier, JPEG", () => {
    expect(capture).toContain("player.generateThumbnailsAsync(seconds, { maxWidth: SPOTTER_IMAGE_MAX_EDGE, maxHeight: SPOTTER_IMAGE_MAX_EDGE })");
    expect(capture).toContain("frameMatches(seconds, thumb.actualTime, frameRate, duration)");
    // La durée du lecteur arrive jusqu'au contrôle, pour le lecteur affiché comme pour le secours.
    expect(capture).toContain("matchingThumbnail(player, seconds, options.frameRate, options.duration)");
    expect(capture).toContain("spareThumbnail(options.localUri, seconds, options.frameRate, options.duration)");
    expect(capture).toContain("createVideoPlayer({ uri: localUri })");
    expect(capture).toContain("spare?.release();");
    expect(capture).toContain("SaveFormat.JPEG");
    // L'instant lu sur le lecteur APRÈS la pause, jamais un temps estimé.
    expect(spot).toContain("await captureFrame(player, player.currentTime, { localUri: videoItem.uri, duration, frameRate: frameRate.current });");
    // Site : aucune image, et rien demandé à la place.
    expect(captureWeb).toContain("return { ok: false };");
  });

  it("l'image n'est envoyée qu'avec la recherche : un brouillon de photo, image effacée après, la zone donnée au bloc seulement une fois l'image prise", () => {
    expect(spot).toMatch(/beginFromPhoto\(\s*shot\.uri,/);
    expect(spot).toContain("discardImageAfterSearch: true,");
    expect(spot).toContain('source: platform === "tiktok" ? "tiktok_player" : "instagram_player",');
    expect(spot).toContain("momentSeconds: multi ? null : momentOfFrame(result.frame.actualTime)");
    expect(spot).toContain("momentSeconds: shot.momentSeconds,");
    expect(spot).toContain('zone: frameReady && state.phase === "circled" ? state.zone : null,');
    // Une image prise trop tard (la vidéo est repartie) est effacée.
    expect(spot).toMatch(/token !== captureToken\.current \|\| !alive\.current\) \{\s*if \(shot\.ok\) discardLocalFile\(shot\.uri\);/);
    // Échec : le message sous la vidéo, la zone gardée.
    expect(spot).toContain('{frame.status === "failed" ? (');
    expect(spot).toContain("{t.player.native.frameFailed}");
  });

  it("entourée : « Reprendre la vidéo » · « Utiliser toute l'image », puis le bloc « question » du lot « socle », l'attente au même endroit que « Entourez la pièce »", () => {
    const circledBranch = spot.slice(spot.indexOf("{circled ? ("), spot.indexOf("{multi ? (\n              <View style={styles.controls}>"));
    expect(circledBranch.indexOf("t.player.native.resume")).toBeGreaterThan(-1);
    expect(circledBranch.indexOf("t.targeting.wholeImage")).toBeGreaterThan(circledBranch.indexOf("t.player.native.resume"));
    expect(circledBranch).toContain("<SpotQuestion key={frameReady.key} question={question} photoShown />");
    expect(circledBranch).not.toContain("<PlayerControls");
    expect(circledBranch).not.toContain("<PhotoStrip");
    expect(spot).toContain('if (question.flow.phase.kind === "working") return <SpotQuestionWaiting question={question} />;');
    expect(spot).toContain("circledHeight({ questionPhotoHeight: question.photoHeight, openHeight: open.height, available })");
  });

  it("repli : onFailure une seule fois, sans message ; erreur, 12 s, fichier absent, élément refusé", () => {
    expect(spot).toMatch(/function useFailOnce[\s\S]*?if \(done\.current\) return;\s*done\.current = true;/);
    // Lot « photos » : une erreur rend l'élément illisible ; plus AUCUN élément lisible (une vidéo seule) → repli.
    expect(spot).toContain('if (next === "error") markUnreadable(shown);');
    expect(spot).toContain('if (noneReadable(unreadable, count)) failNow("unreadable");');
    expect(spot).toContain("const left = Math.max(0, MEDIA_READY_TIMEOUT_MS - (Date.now() - itemShownAt.current));");
    expect(spot).toContain("fallbackDue(Date.now() - (shown === startIndex && !moved ? mountedAt : itemShownAt.current),");
    expect(spot).toMatch(/if \(multi\) markUnreadable\(shown\);\s*else failNow\(due\);/);
    expect(spot).toContain("unreadableItems(props.media.items, localFileExists)");
    // startAt : lu quand la vidéo est prête (dernière valeur reçue), saut exact, en pause.
    expect(spot).toContain("const start = opening ? startSeconds(startRef.current?.seconds, known ?? null) : 0;");
    expect(spot).toContain("if (start > 0) player.currentTime = start;");
    expect(spot).toMatch(/function Refused[\s\S]*?return <View style=\{styles\.screen\} \/>;/);
  });
});

describe("l'attente d'ouverture : un composant à part, réutilisable", () => {
  it("lit loadingLine, garde son début (`since`) d'un écran à l'autre, et dit « Préparation de la vidéo… » / « des photos… » puis « Encore un instant… »", () => {
    expect(preparing).toContain("export function MediaPreparing({ kind, progress, since, width, height }: MediaPreparingProps)");
    expect(preparing).toContain("loadingLine(elapsed, progress)");
    expect(preparing).toContain("useRef(since ?? Date.now())");
    // Build 8 (lot « relais ») : la sorte pas encore connue (lien court TikTok) dit « Ouverture de la publication… ».
    expect(preparing).toContain('const preparingText = kind === "photos" ? t.player.native.preparingPhotos : kind === "post" ? t.player.postOpening : t.player.preparingVideo;');
    expect(preparing).toContain('const label = line.text === "still" ? t.player.moment.slow : preparingText;');
    expect(preparing).toContain("accessibilityLabel={preparingText}");
    // Pas de rond qui tourne.
    expect(preparing).not.toContain("ActivityIndicator");
    expect(stage).toContain('<MediaPreparing key={p.preparingSince} kind={p.preparingKind ?? "video"} progress={p.preparingProgress} since={p.preparingSince}');
  });
});

describe("le lecteur de Spotto n'est monté que par l'aiguillage du lot « branchement »", () => {
  // Lot « branchement » : spot/lecteur.tsx ne monte jamais NativeSpot lui-même ; seul l'aiguillage
  // (components/spot-viewer-gate.tsx) le fait, derrière NATIVE_VIEWER et la garde iPhone.
  it("NATIVE_VIEWER est allumé (lot « branchement ») ; spot/lecteur.tsx ne monte NativeSpot que par l'aiguillage, iPhone seulement", () => {
    expect(NATIVE_VIEWER).toBe(true);
    const screen = raw("src/app/(app)/spot/lecteur.tsx");
    expect(screen).not.toMatch(/native-spot|NativeSpot/);
    expect(screen).toContain('if (NATIVE_VIEWER && Platform.OS === "ios" && platform !== null) {');
    expect(raw("src/components/spot-viewer-gate.tsx")).toContain("<NativeSpot");
  });

  it("la route d'essai ne rend rien hors développement (première ligne) ni hors iPhone, et aucun lien n'y mène", () => {
    const body = route.slice(route.indexOf("export default function LecteurEssai() {"));
    const firstLine = body.split("\n")[1]!.trim();
    expect(firstLine).toBe('if (!__DEV__) return <Redirect href="/" />;');
    expect(body.split("\n")[2]!.trim()).toBe('if (Platform.OS !== "ios") return <Redirect href="/" />;');
    const SRC = join(__dirname, "../src");
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
      });
    const linking = files(SRC).filter((file) => /dev\/lecteur-essai|lecteur-essai/.test(readFileSync(file, "utf8")) && !relative(SRC, file).startsWith("app/(app)/dev/"));
    expect(linking).toEqual([]);
    expect(existsSync(join(SRC, "app/(app)/dev/lecteur-essai.tsx"))).toBe(true);
  });

  it("le site garde l'écran du build 6 : variante web de la prise d'image, aucune image générée", () => {
    expect(existsSync(join(__dirname, "../src/lib/frame-capture.web.ts"))).toBe(true);
    expect(captureWeb).not.toMatch(/generateThumbnailsAsync|expo-image-manipulator|expo-file-system/);
    expect(state).not.toMatch(/from "react-native"|expo-/);
  });
});

describe("textes FR et EN (contrat § 5 : clés existantes d'abord)", () => {
  it("les nouvelles clés, mot pour mot, à égalité", () => {
    const { pausedAt, ...strings } = fr.player.native;
    expect(strings).toEqual({
      preparingPhotos: "Préparation des photos…",
      resume: "Reprendre la vidéo",
      frameFailed: "L'image n'a pas pu être prise. Réessayez.",
      videoPlaying: "Vidéo en lecture",
      pauseHint: "Touchez deux fois pour la mettre en pause.",
      zoneChosen: "Zone choisie.",
      playHint: "Touchez deux fois pour la lire.",
      resumeClearsHint: "Touchez deux fois pour relancer la vidéo. La zone choisie sera effacée.",
    });
    expect(pausedAt("0:03")).toBe("Vidéo, en pause à 0:03");
    expect(en.player.native.pausedAt("0:03")).toBe("Video, paused at 0:03");
    expect(en.player.native.playHint).toBe("Double-tap to play it.");
    expect(en.player.native.resumeClearsHint).toBe("Double-tap to resume the video. The chosen area will be cleared.");
    expect(Object.keys(en.player.native)).toEqual(Object.keys(fr.player.native));
    for (const value of Object.values(en.player.native)) expect(typeof value === "function" ? value("0:03") : value).toMatch(/^[A-Z]/);
  });

  it("les clés existantes reprises : « Préparation de la vidéo… », « Encore un instant… », la pastille, « Utiliser toute l'image »", () => {
    expect(fr.player.preparingVideo).toBe("Préparation de la vidéo…");
    expect(fr.player.moment.slow).toBe("Encore un instant…");
    expect(fr.targeting.instruction.finger).toBe("Entourez la pièce avec votre doigt");
    expect(fr.targeting.wholeImage).toBe("Utiliser toute l'image");
    expect(spot).toContain("t.targeting.wholeImage");
    expect(spot).toContain("t.player.videoBy(platformName, handle)");
  });
});

describe("corrections après relecture", () => {
  it("fin de la vidéo : la dernière image, qui commence avant l'instant demandé (piste du son plus longue), est admise", () => {
    // Durée 12,7 s (piste du son), instant demandé 12,699 (captureSeconds), dernière image 40 ms plus tôt.
    expect(frameMatches(captureSeconds(12.7, 12.7), 12.659, 30, 12.7)).toBe(true);
    expect(frameMatches(12.699, 12.699 - END_AUDIO_GAP_S, 30, 12.7)).toBe(true);
  });
  it("refusé : loin de la fin (ou durée inconnue), une image plus tôt reste une autre image ; une image plus tard, jamais", () => {
    expect(frameMatches(5, 4.9, 30, 12.7)).toBe(false);
    expect(frameMatches(12.699, 12.659, 30)).toBe(false);
    expect(frameMatches(12.699, 12.659, 30, null)).toBe(false);
    expect(frameMatches(12.699, 12.75, 30, 12.7)).toBe(false);
    expect(frameMatches(12.699, 12.3, 30, 12.7)).toBe(false);
  });
  it("début de la vidéo : la première image qui commence un peu après 0 est admise ; au-delà d'une image, non", () => {
    expect(frameMatches(0, 0.02, 30)).toBe(true);
    expect(frameMatches(0, 0.05, 30)).toBe(false);
    expect(frameMatches(0.5, 0.52, 30)).toBe(false);
  });

  it("la ligne de l'attente reprend où l'écran d'avant l'a laissée (même début), jamais à 0", () => {
    expect(driftFraction(0)).toBe(0);
    expect(driftFraction(LOADING_DRIFT_MS / 2)).toBeCloseTo(0.675, 6);
    expect(driftFraction(LOADING_DRIFT_MS)).toBeCloseTo(0.9, 6);
    expect(driftFraction(60_000)).toBeCloseTo(0.9, 6);
    expect(driftFraction(3_000)).toBeGreaterThan(0.4);
    expect(driftFraction(Number.NaN)).toBe(0);
    expect(preparing).toContain("new Animated.Value(line.fraction ?? driftFraction(elapsed))");
    expect(preparing).toContain("const left = Math.max(0, LOADING_DRIFT_MS - (Date.now() - start));");
    // L'avancement exact de l'appelant (1 : téléchargement fini) passe jusqu'à l'attente ; plus de null en dur.
    expect(stage).toContain('<MediaPreparing key={p.preparingSince} kind={p.preparingKind ?? "video"} progress={p.preparingProgress} since={p.preparingSince}');
    expect(stage).not.toContain("progress={null}");
    // L'élément d'ouverture garde l'avancement de l'appelant ; un autre élément a sa propre attente (lot « photos »).
    expect(spot).toContain("preparingProgress={moved ? null : (preparingProgress ?? null)}");
  });

  it("entourée : le bloc « question » est là dès la zone choisie, « Chercher cette pièce » grisé tant que l'image n'est pas prise", () => {
    const circledBranch = spot.slice(spot.indexOf("{circled ? ("), spot.indexOf("{multi ? (\n              <View style={styles.controls}>"));
    expect(circledBranch).toContain("<SpotQuestion key={frameReady.key} question={question} photoShown />");
    // Refusé : sans image, jamais lançable ; permis : l'image prête, le bloc tel quel.
    expect(circledBranch).toMatch(/<SpotQuestion key="pending" question=\{\{ \.\.\.question, ask: \{ \.\.\.question\.ask, canLaunch: false,/);
    expect(circledBranch).not.toMatch(/\{frameReady \? <SpotQuestion[^>]*\/> : null\}/);
    // La pastille à sa place, mesurée comme celle du bloc, à l'instant du lecteur ; sa croix attend le brouillon.
    expect(circledBranch).toContain('question.measureAsk("context", event.nativeEvent.layout.height)');
    expect(circledBranch).toContain("momentSeconds: momentOfFrame(currentTime),");
    const label = code("src/components/video-context-label.tsx");
    expect(label).toContain("useState(() => preview ?? draftVideo())");
    expect(label).toContain("disabled={preview !== undefined}");
  });

  it("VoiceOver : la vidéo en pause est un bouton « Vidéo, en pause à 0:03 » ; entourée, l'aide dit que la zone sera effacée", () => {
    expect(stage).toContain('accessibilityRole={isPhoto ? undefined : "button"}');
    expect(stage).toContain("accessibilityLabel={isPhoto ? undefined : t.player.native.pausedAt(formatPlayerTime(p.currentTime))}");
    expect(stage).toContain("accessibilityHint={isPhoto ? undefined : circled ? t.player.native.resumeClearsHint : t.player.native.playHint}");
    expect(fr.player.native.pausedAt(formatPlayerTime(3.9))).toBe("Vidéo, en pause à 0:03");
    // Refusé ailleurs : sans ces props, la couche de tracé reste l'image « Zone analysée » et son aide (« Entourez la pièce »).
    const layer = code("src/components/trace-layer.tsx");
    expect(layer).toContain('accessibilityRole = "image",');
    expect(layer).toContain("accessibilityLabel = t.crop.label,");
    expect(layer).toContain("accessibilityHint={accessibilityHint ?? t.crop.hint(instruction, t.targeting.wholeImage)}");
    expect(code("src/app/(app)/spot/lancer.tsx")).not.toMatch(/<TraceLayer[^>]*accessibilityRole/);
  });

  it("VoiceOver : l'échec de l'image est annoncé (accessibilityLiveRegion n'existe pas sur iPhone)", () => {
    expect(spot).toMatch(
      /if \(!shot\.ok\) \{[\s\S]*?if \(Platform\.OS !== "web"\) AccessibilityInfo\.announceForAccessibility\(t\.player\.native\.frameFailed\);\s*return setFrame\(\{ status: "failed" \}\);/
    );
    // Une image prise : rien d'annoncé de plus.
    expect(spot.match(/announceForAccessibility\(t\.player\.native\.frameFailed\)/g)).toHaveLength(1);
  });

  it("« Préparation de la vidéo… » sur la plinthe : le gris prévu pour elle (AA dans les deux thèmes), pas l'acier", () => {
    expect(preparing).toContain("color: color.acierSurPlinthe");
    expect(preparing).not.toMatch(/label: \{[^}]*color: color\.acier[,\s]/);
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const ratio = (a: string, b: string) => {
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
      return (hi! + 0.05) / (lo! + 0.05);
    };
    expect(ratio(lightPalette.acier, lightPalette.plinthe)).toBeLessThan(4.5);
    for (const palette of [lightPalette, darkPalette]) expect(ratio(palette.acierSurPlinthe, palette.plinthe)).toBeGreaterThanOrEqual(4.5);
  });
});
