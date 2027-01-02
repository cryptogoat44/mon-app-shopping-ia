import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as flags from "../src/lib/player-flags";
import { ANALYTICS_EVENTS, sanitizeProps } from "../src/lib/analytics-events";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

// Build 9, lot « TikTok officiel » : l'écran autour du lecteur officiel de TikTok (lecture du source : aucun rendu
// React Native ici). Il ne télécharge rien, ne joint rien d'autre que la vue web du lecteur, cache la vue web à
// VoiceOver quand nos couches sont là. Build 9 (lot « branchement ») : branché, c'est l'écran commun de TikTok ET
// d'Instagram (components/official-gate.tsx) ; chaque plateforme a son pilote (lib/use-official-driver.ts).
const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
const SCREEN = read("src/components/official-spot.tsx");
const STAGE = read("src/components/official-stage.tsx");
const ZOOM = read("src/components/zoom-trace.tsx");
const HOOK = read("src/lib/use-tiktok-official.ts");
const MACHINE = read("src/lib/tiktok-official.ts");
const CAPTURE = read("src/lib/player-capture.ts");
const DRIVER = read("src/lib/use-official-driver.ts");
const NEW_FILES = {
  "official-spot.tsx": SCREEN,
  "official-stage.tsx": STAGE,
  "zoom-trace.tsx": ZOOM,
  "use-tiktok-official.ts": HOOK,
  "tiktok-official.ts": MACHINE,
  "player-capture.ts": CAPTURE,
  "use-official-driver.ts": DRIVER,
  // Assemblage du build 9 : les règles pures de l'image posée de cet écran sont dans le fichier pur du lot 2.
  "player-capture-rules.ts": read("src/lib/player-capture-rules.ts"),
  "official-layout.ts": read("src/lib/official-layout.ts"),
  "zoom-view.ts": read("src/lib/zoom-view.ts"),
};
const between = (source: string, from: string, to: string) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));

describe("aucun téléchargement, aucun appel réseau, rien d'autre que la vue web du lecteur", () => {
  it("refusé : obtenir ou télécharger un média (media-library, server-media, media-acquire, instagram-fetch), expo-video, fetch", () => {
    for (const [name, source] of Object.entries(NEW_FILES)) {
      expect(source, name).not.toMatch(/media-library|server-media|media-acquire|instagram-fetch|expo-video|downloadFileAsync|XMLHttpRequest/);
      expect(source, name).not.toMatch(/\bfetch\(|from "@\/lib\/api"|oembed/i);
      expect(source, name).not.toMatch(/react-native-gesture-handler|react-native-reanimated/);
    }
  });

  it("permis : les commandes partent par la vue web (postMessage), comme le lecteur du build 6", () => {
    // Build 10 : le journal de développement des photos est retiré avant le build ; la commande part par la vue web.
    expect(HOOK).toMatch(/const post = useCallback\(\(command: string\) => \{\s*webRef\.current\?\.postMessage\(command\);\s*\}, \[\]\);/);
    expect(HOOK).not.toContain("[photos]");
    expect(HOOK).toContain("post(navigateCommand(command.index));");
    expect(HOOK).toContain("createSeekScheduler(TIKTOK_SEEK_SPACING_MS, (seconds) => post(seekCommand(seconds))");
  });

  it("l'image posée : le redessin, puis le script (si la vue web le porte), derrière l'interface ; jamais hors du premier plan", () => {
    // Build 9 (lot « branchement ») : la prise du lot 2 (décision du fondateur « redessin puis script »), un preneur par écran.
    expect(SCREEN).toContain("const capturer = useMemo(() => createPlayerCapturer(), []);");
    // Build 10 : `live` quand la musique d'un diaporama joue (la photo est prise sans arrêter les médias).
    // Relecture du build 10 : les photos TikTok sont toujours prises sans arrêter les médias (la musique lancée pendant
    // les reprises « au repos » n'est plus arrêtée).
    expect(SCREEN).toContain('{ viewRef: hook.frameRef, platform, kind: isPhotos && !canPlay ? "photo" : "video", canvas: hook.captureChannel, live: (platform === "tiktok" && isPhotos) || tkRef.current.music === true, settle: platform === "tiktok" && isPhotos },');
    expect(DRIVER).toContain("frameScript: joinFrameScripts(canvas.script),");
    expect(SCREEN).toContain("!captureAllowed({ appState: AppState.currentState, focused: focusedRef.current })");
    // La reprise de la lecture efface l'image posée ; l'image cherchée passe au brouillon (effacée à « Fermer »).
    const play = between(SCREEN, "const play = useCallback(() => {", "const pause = useCallback(");
    expect(play).toContain("dropPosed();");
    const ensure = between(SCREEN, "const ensureFrame = useCallback(async () => {", "// ---- Les gestes ----");
    expect(ensure.indexOf("capturer.searched(shot.uri);")).toBeLessThan(ensure.indexOf("beginFromPhoto("));
    expect(ensure).toContain('source: platform === "tiktok" ? "tiktok_player" : "instagram_player"');
    expect(ensure).toContain("discardImageAfterSearch: true");
    // Le redessin est en Swift (le pont seul l'appelle) ; aucun script lancé par l'app dans la page, aucun enregistrement d'écran.
    for (const source of Object.values(NEW_FILES)) expect(source).not.toMatch(/ReplayKit|evaluateJavaScript|injectedJavaScript/);
  });
});

describe("l'écran : la géométrie, les gestes et les textes des croquis v3", () => {
  it("le cadre vient de officialFrame (316 × 563 à 390 × 844) ; seule l'image posée rétrécit, la vue web jamais", () => {
    // Relecture finale : un carrousel dont un élément est une vidéo (Instagram) réserve aussi notre barre (`tk.mixed`).
    // Build 11 : le format d'une publication mêlée d'Instagram (`tk.postAspect`) ; TikTok n'en a jamais (cadre 9:16).
    expect(SCREEN).toContain("const open = officialFrame(windowWidth - insets.left - insets.right, available, tk.kind, tk.mixed, tk.postAspect);");
    expect(read("src/lib/use-official-driver.ts")).toMatch(/kind: tk\.kind,\s*mixed: false,\s*postAspect: null,/);
    expect(SCREEN).toContain("const shrink = circled && posed !== null && panelPlaced;");
    expect(SCREEN).toContain("circledHeight({ questionPhotoHeight: question.photoTarget, openHeight: open.height, available })");
    expect(STAGE).toContain("width={p.frame.width}");
    expect(STAGE).toContain("height={p.frame.height}");
    // La vue web devient transparente quand l'image posée la couvre : la pièce entourée ; build 10, pause tenue : aussi
    // le retour à la pleine hauteur (sans pause tenue, rien ne change : seulement la pièce entourée).
    expect(STAGE).toContain("const covering = p.posed !== null && (circled || (heldVisual && shownHeight < p.frame.height - 1));");
    expect(STAGE).toContain("opacity: covering ? 0 : 1");
  });

  it("la ligne de 44 pt : l'attribution (rôle lien, libellé « Ouvrir dans TikTok ») et « Toute l'image » (libellé « Utiliser toute l'image »)", () => {
    const line = between(SCREEN, "<View style={[styles.line,", "{/* Instagram : un saut");
    expect(line).toContain('accessibilityRole="link" accessibilityLabel={t.player.openIn(platformName)}');
    expect(line).toContain("{t.player.official.wholeImageShort}");
    expect(line).toContain("accessibilityLabel={t.targeting.wholeImage}");
    // En pause seulement ; sa place reste en lecture (rien ne saute).
    expect(line).toContain("style={[styles.wholeSlot, wholeShown ? null : styles.hidden]}");
    expect(SCREEN).toContain("minHeight: OFFICIAL_LINE_HEIGHT");
  });

  it("« Toute l'image » choisit la zone sans la colonne ni l'en-tête de TikTok, à l'échelle du lecteur", () => {
    expect(SCREEN).toContain("chooseZone(zoneFromCrop(hook.wholeCrop))");
    expect(DRIVER).toContain("wholeCrop: tiktokWholeCrop(hook.scale),");
    // Build 10 : des photos à taille réelle (dans un cadre réduit de moitié, le carrousel de TikTok se cale à mi-chemin).
    // Décidé par le LIEN, une fois : la page ne change jamais d'échelle en cours de route (aucun rechargement).
    expect(HOOK).toContain('const fullSize = native || input.kind === "photos";');
    expect(HOOK).not.toContain('state.kind === "photos";');
    expect(HOOK).toContain("const scale = fullSize ? 1 : TIKTOK_PLAYER_SCALE;");
    expect(HOOK).toContain("fullSize ? undefined : TIKTOK_PLAYER_SCALE),");
    expect(HOOK).toContain("[input.videoId, input.title, native, fullSize]");
  });

  it("barre : les sauts espacés du lecteur officiel ; photos : « ‹ 3 / 8 › » (ou « ‹ 3 › », « › » éteint)", () => {
    expect(SCREEN).toContain("seekSpacingMs={hook.seekSpacingMs}");
    expect(DRIVER).toContain("seekSpacingMs: TIKTOK_SEEK_SPACING_MS,");
    // Build 10 : des points à la place de « ‹ 3 / 8 › » (nombre inconnu : un petit point pour la photo suivante).
    // Retours du build 14 : le point de la photo montrée, touché, la garde pendant que la musique joue (onHold).
    expect(SCREEN).toContain("<PhotoDots index={tk.photoIndex} count={tk.photoCount} onGo={goTo} onHold={holdShown} forwardDisabled={!hook.canGoForward} />");
    expect(SCREEN).toContain("const onTapPaused = hook.card ? unfreeze : canPlay || (!hook.revealed && !isPhotos) ? tapPaused : noop;");
    const dots = read("src/components/photo-strip.tsx");
    expect(dots).toContain("const dots = photoDots({ index: centre, count, canForward: !forwardDisabled });");
  });

  // « Ne répond pas » n'a plus ni message ni « Réessayer » : le lecteur se recharge tout seul sous le voile (demande du
  // fondateur du 30 décembre 2026, « on réessaye tout seul, sans que l'utilisateur le voit »).
  it("les messages de TikTok et leurs actions : plus disponible + Ouvrir dans TikTok, Touchez Lecture ; muet : rien, rechargé tout seul", () => {
    expect(DRIVER).toContain('tk.phase === "tapPlay"\n      ? { text: t.player.official.tapPlay, action: null, terminal: false }');
    expect(DRIVER).toContain('? { text: t.player.official.gone, action: "open", terminal: true }');
    expect(DRIVER).not.toMatch(/action: "retry"|hook\.retry/);
    expect(SCREEN).not.toContain("hook.retry");
    expect(read("src/lib/use-tiktok-official.ts")).toContain('latest.current.onFallback(step.state.silent ? "no_answer" : undefined);');
    expect(SCREEN).toContain("{t.player.official.screenshotInstead}");
    expect(SCREEN).toContain("{t.player.native.frameFailed}");
  });

  it("le repli : onFallback une seule fois, sans message", () => {
    expect(SCREEN).toContain("const fallback = useOnce(onFallback);");
    expect(HOOK).toContain('if (step.state.phase === "fallback" && !fellBack.current) {');
  });

  it("arrière-plan et écran recouvert : la vidéo s'arrête", () => {
    expect(SCREEN).toContain('if (next !== "active") pauseRef.current();');
    expect(SCREEN).toContain("useFocusEffect(useCallback(() => () => pauseRef.current(), []));");
  });
});

describe("VoiceOver : aucun bouton de TikTok atteignable quand nos couches sont là", () => {
  it("la vue web est cachée à VoiceOver (prop d'accessibilité du cadre) ; absente, le rendu d'avant", () => {
    expect(STAGE).toContain("hiddenFromAccessibility={p.layersShown}");
    const player = read("src/components/embedded-player.tsx");
    expect(player).toContain('{...(p.hiddenFromAccessibility ? { accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" as const } : null)}');
    expect(player).toContain("hiddenFromAccessibility?: boolean;");
  });

  it("le cadre se lit « Vidéo, en pause à 0:03 » ; le doigt n'atteint la vue web que pendant le repli 3002", () => {
    expect(STAGE).toContain("t.player.native.pausedAt(formatPlayerTime(p.currentTime))");
    expect(STAGE).toContain('pointerEvents={p.layersShown ? "none" : "box-none"}');
    expect(MACHINE).toContain('export const tiktokLayersShown = (state: TikTokState) => state.phase !== "tapPlay";');
  });
});

describe("le zoom ×2 : deux touchers ou pincement, la poudre à l'échelle de l'écran", () => {
  it("la zone est rapportée à l'image entière avant d'être rendue, puis retour à ×1", () => {
    const handle = between(ZOOM, "const handleZone = (zone: PieceZone) => {", "const measure = () => {");
    expect(handle).toContain("const whole = zoneToImage(zone, transform.current, latest.current.frame);");
    expect(handle).toContain("backToOne();");
    // Build 10 : tracée à ×1 sur la vue figée (image posée cachée), elle est d'abord rapportée à l'image posée.
    expect(handle).toContain("const onHeld = !isZoomed(transform.current) && latest.current.restHidden === true;");
    expect(handle).toContain("latest.current.onZone(onHeld && latest.current.restZone ? latest.current.restZone(whole) : whole);");
  });

  it("le pincement ne prend la main qu'à deux doigts ; la couche de tracé lui cède alors (yieldToPinch)", () => {
    expect(ZOOM).toContain("onStartShouldSetPanResponderCapture: (event) => latest.current.zoomEnabled && event.nativeEvent.touches.length >= 2,");
    expect(ZOOM).toContain("onMoveShouldSetPanResponderCapture: (event) => latest.current.zoomEnabled && event.nativeEvent.touches.length >= 2,");
    expect(ZOOM).toContain("yieldToPinch={p.zoomEnabled}");
    const layer = read("src/components/trace-layer.tsx");
    expect(layer).toContain("onPanResponderTerminationRequest: (event) => yieldsGesture(event) || (latest.current.yieldToPinch && event.nativeEvent.touches.length >= 2),");
    expect(layer).toContain("yieldToPinch = false,");
  });

  // Essai du build 16 sur Mac, point 4 : vidéo entourée, un pincement bref passait pour un toucher et la relançait.
  it("un geste à deux doigts n'est jamais un toucher ; à un doigt, rien ne change", () => {
    const layer = read("src/components/trace-layer.tsx");
    expect(layer).toContain("if (stroke.current && gesture.numberActiveTouches >= 2) stroke.current.twoFingers = true;");
    const tap = layer.slice(layer.indexOf('if (kind === "tap" && tap) {'), layer.indexOf("// Refusé : le trait s'éteint seul"));
    expect(tap.indexOf("if (current?.twoFingers) return;")).toBeGreaterThan(-1);
    expect(tap.indexOf("if (current?.twoFingers) return;")).toBeLessThan(tap.indexOf("tap(current && box"));
  });

  it("seule l'image posée s'agrandit (la couche de tracé reste à l'échelle de l'écran) ; la pastille par jetons", () => {
    // Relecture du build 10 : les décalages suivent la taille affichée (cadre rétréci quand une zone est entourée).
    expect(ZOOM).toContain("transform: [{ translateX: shownX }, { translateY: shownY }, { scale }]");
    expect(ZOOM).toContain("const shrink = p.frame.height > 0 ? Math.min(1, p.height / p.frame.height) : 1;");
    expect(ZOOM).toContain("{p.zoomed}");
    expect(ZOOM).toContain("{t.player.official.zoomPill}");
    expect(ZOOM).toContain("backgroundColor: MESSAGE_PILL.background");
    for (const source of [SCREEN, STAGE, ZOOM]) expect(source).not.toMatch(/#[0-9A-Fa-f]{3,8}\b|rgba?\(/);
  });

  it("un mouvement de 240 ms, aucun sous « Réduire les animations » ; statistique : le geste seulement", () => {
    expect(ZOOM).toContain("const ZOOM_MS = 240;");
    expect(ZOOM).toContain("if (!animate || motion.current) {");
    expect(SCREEN).toContain('onZoom={(gesture) => track("player_zoom", { gesture })}');
  });
});

describe("corrections après relecture", () => {
  it("la recherche ne démonte jamais le cadre : l'attente est un calque par-dessus, la vue web de TikTok reste montée (plan 2.3)", () => {
    // Refusé : rendre l'attente À LA PLACE de l'écran (la vue web serait recréée au retour des résultats : rechargement
    // chez TikTok, lecture automatique, retour à 0:00).
    expect(SCREEN).not.toMatch(/phase\.kind === "working"\) return/);
    expect(SCREEN.match(/<SpotQuestionWaiting/g)).toHaveLength(1);
    // Permis : l'écran toujours rendu, l'attente en calque après lui.
    const tree = SCREEN.slice(SCREEN.indexOf("    <View style={styles.root}>"), SCREEN.indexOf("const noop = () => {};"));
    expect(tree.indexOf("<OfficialStage")).toBeGreaterThan(0);
    expect(tree.indexOf("<OfficialStage")).toBeLessThan(tree.indexOf("<SpotQuestionWaiting question={question} />"));
    expect(tree).toContain("{working ? (\n        <View style={StyleSheet.absoluteFill}>\n          <SpotQuestionWaiting question={question} />");
    expect(tree.slice(0, tree.indexOf("<OfficialStage"))).not.toMatch(/working \?\s*\(|working &&|!working/);
    // Dessous, pendant l'attente : ni le doigt ni VoiceOver.
    expect(tree).toContain('pointerEvents={working ? "none" : "auto"}');
    expect(tree).toContain("accessibilityElementsHidden={working}");
    expect(tree).toContain('importantForAccessibility={working ? "no-hide-descendants" : "auto"}');
  });

  it("l'image posée attend l'arrêt confirmé : l'arrêt pendant lequel elle a été jetée n'en reprend pas (saut, lecture, photo)", () => {
    expect(SCREEN).toContain("const droppedStill = useRef<number | null>(tk.still);");
    const drop = between(SCREEN, "const dropPosed = useCallback(() => {", "/** Une prise (une seule à la fois)");
    expect(drop).toContain("droppedStill.current = tkRef.current.still;");
    expect(SCREEN).toContain("if (!stillWantsImage({ still: tk.still, posedStill: posedRef.current?.still ?? null, droppedStill: droppedStill.current })) return;");
    expect(SCREEN).not.toContain("if (posedRef.current?.still === tk.still) return;");
    // Un saut jette toujours (même sans image posée, après une prise refusée).
    const seek = between(SCREEN, "const seek = useCallback(", "const chooseZone = useCallback(");
    expect(seek).toContain("dropPosed();");
    expect(seek).not.toContain("if (posedRef.current || inflight.current) dropPosed();");
  });

  it("la sorte vient de la machine : un lien « /video/ » qui mène à des photos devient des photos à l'écran", () => {
    expect(SCREEN).toContain('const isPhotos = tk.kind === "photos";');
    expect(SCREEN).not.toContain('const isPhotos = kind === "photos";');
    expect(SCREEN).toContain('if (tk.kind === "photos" && openKind === "video") dispatch({ type: "item", kind: "photo" });');
    // Le titre de la page suit le lien : la page ne se recharge pas au basculement.
    expect(SCREEN).toContain('title: kind === "photos" ? t.player.photos.photosTitle(platformName) : t.player.frameTitle(platformName),');
    // Le cadre, la rangée « ‹ 3 / 8 › », le toucher et le contexte de la recherche suivent isPhotos.
    // Relecture finale : une photo n'a pas d'instant ; l'élément vidéo d'un carrousel garde le sien.
    expect(SCREEN).toContain("const stillPhoto = isPhotos && !canPlay;");
    expect(SCREEN).toContain("const seconds = momentUnknown ? null : momentOfFrame(shot.seconds);");
    expect(SCREEN).toContain(") : isPhotos ? (\n");
  });
});

describe("le branchement : le lecteur officiel EST le lecteur (build 9)", () => {
  const screen = read("src/app/(app)/spot/lecteur.tsx");
  const gate = read("src/components/official-gate.tsx");

  it("OFFICIAL_TIKTOK_SPOT et NATIVE_VIEWER n'existent plus : plus d'interrupteur, plus de lecteur des builds 7-8", () => {
    expect("OFFICIAL_TIKTOK_SPOT" in flags).toBe(false);
    expect("NATIVE_VIEWER" in flags).toBe(false);
  });

  it("l'écran est monté par OfficialGate pour tout lien TikTok, dans l'app iPhone ; « Une autre pièce » compris", () => {
    expect(screen).toContain("return <OfficialGate key={url} url={url} platform={platform} search={search} />;");
    expect(screen).not.toContain("OfficialTikTokEntry");
    expect(gate.match(/<OfficialSpot\n/g)).toHaveLength(1);
    // Le repli ne rend plus l'écran du build 8 : le guide de capture.
    expect(gate).toContain('onFallback={(reason) => toFallback(reason ?? "player_error")}');
  });

  it("l'entrée : l'accord pour TikTok d'abord (notre Lecture, une fois) ; un lien court passe par la publication résolue", () => {
    expect(gate).toContain('if (decision.kind === "consent") return setStage({ kind: "consent" });');
    expect(gate).toContain("const target = officialTikTokTarget(resolved);");
    expect(SCREEN).not.toContain("export function OfficialTikTokEntry(");
  });

  it("la route de développement : rien dans un build publié, iPhone seulement", () => {
    const dev = read("src/app/(app)/dev/officiel-essai.tsx");
    const body = between(dev, "export default function OfficielEssai() {", "function Essai()");
    expect(body.split("\n")[1]?.trim()).toBe('if (!__DEV__) return <Redirect href="/" />;');
    expect(body).toContain('if (Platform.OS !== "ios") return <Redirect href="/" />;');
  });
});

describe("statistiques : trois événements, des listes fermées, jamais de contenu", () => {
  it("permis : les valeurs de la liste ; refusé : adresse, identifiant, instant, compte, platform", () => {
    expect(Object.keys(ANALYTICS_EVENTS.player_error).sort()).toEqual(["code", "link_platform"]);
    // « player_capture » a la forme du lot 2 (assemblage du build 9) : l'issue s'appelle « outcome », la durée « ms ».
    expect(Object.keys(ANALYTICS_EVENTS.player_capture).sort()).toEqual(["link_platform", "method", "ms", "outcome"]);
    expect(Object.keys(ANALYTICS_EVENTS.player_zoom)).toEqual(["gesture"]);
    expect(sanitizeProps("player_error", { link_platform: "tiktok", code: "3002", platform: "tiktok", url: "https://www.tiktok.com/@a/video/1", id: "1" })).toEqual({ link_platform: "tiktok", code: "3002" });
    expect(sanitizeProps("player_error", { code: "9999" })).toEqual({});
    expect(sanitizeProps("player_capture", { link_platform: "tiktok", method: "redraw", outcome: "blurry", seconds: 3.2 })).toEqual({ link_platform: "tiktok", method: "redraw", outcome: "blurry" });
    expect(sanitizeProps("player_zoom", { gesture: "pinch", handle: "compte" })).toEqual({ gesture: "pinch" });
    expect(sanitizeProps("player_zoom", { gesture: "triple" })).toEqual({});
  });

  it("documentés dans STATISTIQUES.md", () => {
    const doc = read("STATISTIQUES.md");
    for (const name of ["player_error", "player_capture", "player_zoom"]) expect(doc).toContain(`**\`${name}\`**`);
  });
});

describe("les textes, mot pour mot (FR puis EN)", () => {
  it("le bloc player.official", () => {
    expect(fr.player.official.wholeImageShort).toBe("Toute l'image");
    expect(en.player.official.wholeImageShort).toBe("Whole image");
    expect(fr.player.official.zoomPill).toBe("×2 · touchez deux fois pour revenir");
    expect(en.player.official.zoomPill).toBe("×2 · double-tap to go back");
    expect(fr.player.official.photoPosition(3, 8)).toBe("Photo 3 sur 8");
    expect(en.player.official.photoPosition(3, 8)).toBe("Photo 3 of 8");
    expect(fr.player.official.photoPositionUnknown(3)).toBe("Photo 3");
    expect(en.player.official.photoPositionUnknown(3)).toBe("Photo 3");
    expect(fr.player.official.gone).toBe("Cette publication TikTok n'est plus disponible ici.");
    expect(en.player.official.gone).toBe("This TikTok post is no longer available here.");
    expect(fr.player.official.tapPlay).toBe("Touchez Lecture pour lancer la vidéo.");
    expect(en.player.official.tapPlay).toBe("Tap Play to start the video.");
    expect(fr.player.official.screenshotInstead).toBe("Faire une capture à la place");
    expect(en.player.official.screenshotInstead).toBe("Take a screenshot instead");
  });

  it("les clés reprises telles quelles", () => {
    expect(fr.player.videoBy("TikTok", "compte")).toBe("Vidéo TikTok de @compte");
    expect(fr.player.openIn("TikTok")).toBe("Ouvrir dans TikTok");
    expect(fr.player.photos.photosBy("TikTok", "compte")).toBe("Photos TikTok de @compte");
    expect(fr.player.native.frameFailed).toBe("L'image n'a pas pu être prise. Réessayez.");
    expect(fr.targeting.wholeImage).toBe("Utiliser toute l'image");
  });
});
