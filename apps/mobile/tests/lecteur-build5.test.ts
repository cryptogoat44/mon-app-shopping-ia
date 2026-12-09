import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ANALYTICS_EVENTS, sanitizeProps } from "../src/lib/analytics-events";
import { IG_MUSIC_REASON_CONFIRMED, IG_MUTED_LINE_CONFIRMED, INSTAGRAM_ELSEWHERE_CARD, INSTAGRAM_OUR_CONTROLS, LINK_AI_OFFERED, MOMENT_TRACES, NATIVE_VIEWER, PAUSED_SEEK_NUDGE, PLAYER_OPEN_PAUSED, PLAYER_STEP_SECONDS, PROBABLE_PIECE_ATTEST, VIDEO_TAP_TOGGLES } from "../src/lib/player-flags";
import { PLAYER_TIMINGS, formatPlayerTime } from "../src/lib/player-state";
const PLAYER_TIMINGS_BACKSTOP = PLAYER_TIMINGS.primeBackstopMs;
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

// Retours du build 4, lot 4b : le lecteur « parfait » pour TikTok — une seule
// voie (entourer), vidéo en pause à l'ouverture, grande barre précise au
// dixième, moment figé au toucher. Tests qui lisent le source (style du
// projet), un cas permis et un cas refusé par règle.
const MOBILE = join(__dirname, "..");
const read = (path: string) => readFileSync(join(MOBILE, path), "utf8");
/** Code sans ses commentaires. */
const code = (path: string) =>
  read(path)
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
const SCREEN = "src/app/(app)/spot/lecteur.tsx";
const CONTROLS = "src/components/player-controls.tsx";
const screen = code(SCREEN);
const between = (text: string, start: string, end: string) => {
  const from = text.indexOf(start);
  expect(from, start).toBeGreaterThanOrEqual(0);
  return text.slice(from, text.indexOf(end, from + start.length));
};
const firstPlayBranch = () => between(screen, '} else if (stage.kind === "firstPlay") {', "} else {");
const playerBranch = () => {
  const start = screen.indexOf("} else {", screen.indexOf('} else if (stage.kind === "firstPlay") {'));
  return screen.slice(start, screen.indexOf("return (", start));
};
const spotFn = () => between(screen, "async function spotMoment() {", "function cancelMoment()");

describe("les réglages du lecteur (lib/player-flags.ts)", () => {
  it("décisions du fondateur : une seule voie, ouverture en pause, pas d'un dixième, toucher = lecture/pause ; relance en pause coupée", () => {
    expect(LINK_AI_OFFERED).toBe(false);
    expect(PLAYER_OPEN_PAUSED).toBe(true);
    expect(PLAYER_STEP_SECONDS).toBe(0.1);
    expect(VIDEO_TAP_TOGGLES).toBe(true);
    expect(PAUSED_SEEK_NUDGE).toBe(false);
    // Lot 4c : Instagram comme TikTok (false = la carte figée du lot 4b, sans script). Build 7 (lot 4) : coupé,
    // la carte d'Instagram telle quelle est le repli de la voie B (nos commandes ne déplaçaient pas l'image : capture 08).
    expect(INSTAGRAM_OUR_CONTROLS).toBe(false);
    // Build 7 : le lecteur de Spotto, allumé par le lot « branchement » (repli automatique sur le build 6).
    expect(NATIVE_VIEWER).toBe(true);
    // Build 9 (lot « Instagram prévisible ») : quatre interrupteurs de plus, tous éteints tant que le build 9 n'est pas assemblé.
    expect([INSTAGRAM_ELSEWHERE_CARD, PROBABLE_PIECE_ATTEST, IG_MUSIC_REASON_CONFIRMED, IG_MUTED_LINE_CONFIRMED]).toEqual([false, false, false, false]);
    // Build 9 (lot « traces ») : « Mes vidéos » sans fichier, éteint jusqu'au lot « branchement ».
    expect(MOMENT_TRACES).toBe(false);
    // Chacune a sa ligne d'explication en français (sept depuis NATIVE_VIEWER, huit avec OFFICIAL_TIKTOK_SPOT, douze
    // avec les quatre du lot « Instagram prévisible », puis treize avec MOMENT_TRACES, build 9).
    expect(read("src/lib/player-flags.ts").match(/\/\*\*[\s\S]*?\*\/\s*export const/g)).toHaveLength(13);
  });
});

describe("une seule voie : la porte unique dans load()", () => {
  it("permis : l'analyse et ses propositions passent par LINK_AI_OFFERED, et c'est la seule source de analysisRef / setAnalysisEnabled", () => {
    const load = between(screen, "async function load() {", "function openPlayerPath()");
    expect(load).toContain("const enabled = LINK_AI_OFFERED && status.enabled;");
    expect(load).toContain("setPiecesEnabled(LINK_AI_OFFERED && status.pieces);");
    expect(screen.match(/analysisRef\.current = /g)).toEqual(["analysisRef.current = "]);
    expect(screen.match(/setAnalysisEnabled\(/g)).toHaveLength(1);
    expect(load).toContain("setAnalysisEnabled(enabled);");
  });

  it("refusé : `status.enabled` ou `status.pieces` lus ailleurs sans la constante ; le crochet de l'analyse actif sans elle", () => {
    expect(screen.match(/status\.enabled/g)).toHaveLength(1);
    expect(screen.match(/status\.pieces/g)).toHaveLength(1);
    // Le crochet ne s'allume (et ne lit l'accord de l'IA) qu'avec analysisEnabled, faux tant que la constante l'est.
    expect(screen).toContain("active: analysisEnabled,");
    expect(code("src/lib/use-video-link-analysis.ts")).toContain("if (active && !choice.current) loadChoice().catch(() => undefined);");
  });

  it("permis : le code de l'analyse est toujours là (rien de supprimé), le statut est toujours lu pour `frame`", () => {
    for (const path of ["src/components/video-link-analysis.tsx", "src/lib/use-video-link-analysis.ts", "src/lib/video-link-analysis.ts"]) expect(existsSync(join(MOBILE, path)), path).toBe(true);
    expect(screen).toContain('} else if (stage.kind === "auto") {');
    expect(screen).toContain("setFrameEnabled(status.frame);");
    expect(screen).toContain("setFrameInstagramEnabled(status.frameInstagram);");
    // player-decision.ts inchangé : avec l'analyse coupée, openingPath et afterPlayerFailure rendent déjà « decide » / « screenshot ».
    expect(screen).toContain('if (openingPath({ os: Platform.OS, offered, analysis: enabled }) === "auto") return setStage({ kind: "auto" });');
  });

  it("« Faire une capture à la place » : sur la première fois, sous la carte Instagram, sous l'avis « Image floue » ; jamais sous un lecteur TikTok qui marche", () => {
    expect(firstPlayBranch()).toContain("captureLink");
    const branch = playerBranch();
    expect(branch).toMatch(/\{noticeWithCapture\(shownNotice\) \? \(\s*<View style=\{staleBlurry \? styles\.reserved : null\} \{\.\.\.reserved\}>\s*\{captureLink\}/);
    // Lot 4c : sous la carte Instagram figée seulement (jamais sous Instagram adopté, qui a nos commandes).
    expect(branch).toContain("{igCard ? captureLink : null}");
    expect(branch.match(/captureLink/g)).toHaveLength(2);
  });
});

describe("ouverture en pause : l'amorçage et son voile", () => {
  it("permis : amorçage pour une page TikTok avec nos commandes ; refusé : juste après l'appui sur Lecture (firstPlay) et en repli", () => {
    const decide = between(screen, "async function decide(", "async function load()");
    expect(decide).toContain("primeNext.current = PLAYER_OPEN_PAUSED && consentOverride !== true;");
    const firstPlay = between(screen, "async function firstPlay()", "async function acceptConsent()");
    expect(firstPlay).toContain("void decide(lookup, true)");
    const start = between(screen, "async function startPlayer(", "async function decide(");
    expect(start).toContain('if (primeNext.current && controlsModeRef.current === "ours") beginPrime();');
    // Rechargement après un arrêt de la vue web : l'amorçage repart, avec nos commandes seulement.
    expect(between(screen, "function onCrash()", "function openVideo()")).toContain('if (PLAYER_OPEN_PAUSED && platform === "tiktok" && controlsModeRef.current === "ours") beginPrime();');
  });

  it("refusé : rien de l'amorçage ni du lecteur dans l'étape firstPlay (rien n'est chargé avant l'appui)", () => {
    const branch = firstPlayBranch();
    for (const forbidden of ["beginPrime", "veiled", "startPlayer", "EmbeddedPlayer", "preparingVideo"]) expect(branch, forbidden).not.toContain(forbidden);
    expect(playerBranch()).toContain("{t.player.preparingVideo}");
  });

  it("refusé : barre, pas, Lecture/son et « Spotter ce moment » actifs sous le voile ; minuterie du repli avant la fin de l'amorçage", () => {
    const branch = playerBranch();
    expect(branch).toContain("locked={veiled}");
    expect(branch).toContain("const spotDisabled = !ready || busy !== null || veiled || moment !== null;");
    expect(code(CONTROLS)).toContain('<View style={styles.root} pointerEvents={p.locked ? "none" : "auto"}>');
    expect(code(CONTROLS)).toContain("const enabled = fraction !== null && !p.idle && !p.locked;");
    expect(screen).toContain('if (!isTikTokPlayer || controlsMode !== "ours" || !ready || !link || veiled) return;');
    expect(screen).toContain("}, [isTikTokPlayer, controlsMode, ready, generation, link, veiled]);");
  });

  it("le premier Lecture après l'amorçage remet le son (unMute puis play) ; l'amorçage n'envoie jamais « play »", () => {
    const play = between(screen, "function playVideo() {", "function pauseVideo()");
    expect(play.indexOf('sendCommand(playerCommand("unMute"));')).toBeGreaterThan(0);
    expect(play.indexOf('sendCommand(playerCommand("unMute"));')).toBeLessThan(play.indexOf('sendCommand(playerCommand("play"));'));
    const prime = between(screen, "function primeEvent(", "function onHostMessage(");
    expect(prime).not.toContain('"play"');
    expect(prime).toContain("primeStep(current, event)");
    expect(prime).toContain('track("player_prime", { result, link_platform: platform });');
  });

  it("le retour à 0 de l'amorçage passe par seekVideo : un temps d'avant, déjà en route, ne remet pas la barre à 0:00,5", () => {
    const prime = between(screen, "function primeEvent(", "function onHostMessage(");
    // Permis : seekVideo(0) (lastSeekAt noté, acceptPlayerTime filtre 400 ms), et lastSeekAt noté au voile levé.
    expect(prime).toContain('if (command === "seekStart") seekVideo(0);');
    expect(prime).toContain("lastSeekAt.current = lastTimeAt.current;");
    // Refusé : la commande brute, sans rien noter.
    expect(prime).not.toContain("seekCommand(0)");
  });
});

describe("amorçage : ce qui reste sûr quand TikTok n'obéit pas ou tarde", () => {
  const prime = () => between(screen, "function primeEvent(", "function onHostMessage(");
  it("pause ignorée — permis : au voile levé, Lecture/Pause suit l'état réel du lecteur ; refusé : forcé à « en pause »", () => {
    expect(prime()).toContain('setPlaying(playerState.current === "playing" || playerState.current === "buffering");');
    expect(prime()).not.toContain("setPlaying(false)");
    // L'état est noté avant d'être donné à l'amorçage.
    const state = between(screen, 'if (hostMessage.kind === "state") {', 'if (hostMessage.kind === "muted")');
    expect(state.indexOf("playerState.current = hostMessage.state;")).toBeLessThan(state.indexOf("primeEvent({ kind: \"state\""));
  });

  it("les 4 s comptent depuis le premier message de la page ; une minuterie de secours, sous les 12 s, lève le voile si elle ne dit rien", () => {
    const begin = between(screen, "function beginPrime() {", "function armPrime()");
    expect(begin).toContain("PLAYER_TIMINGS.primeBackstopMs");
    expect(begin).not.toContain("PLAYER_TIMINGS.primeMs)");
    const arm = between(screen, "function armPrime() {", "function primeEvent(");
    expect(arm).toContain("if (primeArmed.current || primeOver(primeRef.current)) return;");
    expect(arm).toContain("PLAYER_TIMINGS.primeMs");
    const host = between(screen, "function onHostMessage(", 'if (hostMessage.kind === "other")');
    expect(host).toContain("armPrime();");
  });

  it("« prêt » tardif après un amorçage abandonné : le son est coupé quand même (au pire le build 4, son coupé)", () => {
    const fn = prime();
    expect(fn.indexOf("primeLateCommands(current, event)")).toBeGreaterThan(0);
    expect(fn.indexOf("primeLateCommands(current, event)")).toBeLessThan(fn.indexOf("if (current === null || primeOver(current)) return;"));
    expect(fn).toMatch(/primeLateCommands\(current, event\)\) \{\s*sendCommand\(playerCommand\(command\)\);\s*unmuteOnPlay\.current = true;\s*setSound\("muted"\);/);
  });

  it("lecture automatique refusée puis lancée par le membre sur le lecteur de TikTok : le son revient ; refusé : sans refus (lecture automatique muette), pas d'unMute", () => {
    const state = between(screen, 'if (hostMessage.kind === "state") {', 'if (hostMessage.kind === "muted")');
    expect(state).toMatch(/if \(autoplayRefusedRef\.current && unmuteOnPlay\.current && primeOver\(primeRef\.current\)\) \{\s*unmuteOnPlay\.current = false;\s*sendCommand\(playerCommand\("unMute"\)\);\s*setSound\("on"\);/);
    // La ref suit l'état à chaque changement (aucun appel direct à setAutoplayRefused ailleurs).
    expect(screen.match(/setAutoplayRefused\(/g)).toHaveLength(1);
    expect(screen).toContain("autoplayRefusedRef.current = value;");
  });
});

describe("grand texte et colonne étroite : l'instant ne se perd jamais", () => {
  const controls = code(CONTROLS);
  it("carte du moment — permis : le titre rapetisse (jusqu'à 70 %), la ligne d'attente et « Continuer… » passent sur deux lignes ; refusé : titre coupé sur une ligne fixe", () => {
    const card = between(controls, "export function MomentCard(", "const styles = ");
    expect(card).toContain("<Text style={styles.momentTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={TIME_MAX_FONT_SCALE}>");
    expect(card).toContain("<Text style={styles.momentLine} numberOfLines={2} maxFontSizeMultiplier={TIME_MAX_FONT_SCALE}>");
    expect(card).toContain("<Text style={styles.momentLink} numberOfLines={2} maxFontSizeMultiplier={TIME_MAX_FONT_SCALE}>");
    expect(card).not.toContain("<Text style={styles.momentTitle} numberOfLines={1} maxFontSizeMultiplier");
  });

  it("carte du moment, grand texte et « Continuer… » — permis : la ligne d'attente s'efface, le lien garde deux lignes ; refusé : les trois ensemble au-delà de 108 pt", () => {
    const card = between(controls, "export function MomentCard(", "const styles = ");
    expect(card).toContain("const { fontScale } = useWindowDimensions();");
    expect(card).toContain("const showLine = !p.onUseScreen || fontScale <= 1;");
    expect(card).toMatch(/\{showLine \? \(\s*<Text style=\{styles\.momentLine\}/);
    expect(card).not.toMatch(/<\/Text>\s*<Text style=\{styles\.momentLine\}/);
    // Sans le lien (« Image du moment en préparation… ») la ligne reste, quelle que soit la taille du texte.
    expect(card).toContain("{p.onUseScreen ? (");
    expect(controls).toContain("height: CONTROLS_HEIGHT,");
  });

  it("bulle du glissé — permis : son temps plafonné comme les autres (1,3×) ; refusé : un texte sans plafond", () => {
    expect(controls).toContain("<LiveTime ref={bubbleTime} initial={shown.current} style={styles.bubbleText} maxFontSizeMultiplier={TIME_MAX_FONT_SCALE} />");
    const live = between(controls, "const LiveTime = forwardRef", "function bubbleRange(");
    expect(live).toContain("<Text style={style} maxFontSizeMultiplier={maxFontSizeMultiplier}>");
    expect(live).not.toContain("<Text style={style}>");
  });
});

describe("les vues posées sur le lecteur (décision 12, remplace l'ancienne règle « rien dessus »)", () => {
  const branch = playerBranch();
  const frameBox = between(branch, "<View style={{ width: frameWidth, height: frameHeight }}>", "<View style={styles.actions}");

  it("permis : exactement le voile (amorçage), la couche tactile (réglage et nos commandes), l'image figée et le liseré (moment)", () => {
    const afterPlayer = frameBox.slice(frameBox.indexOf("onCrash={onCrash}"));
    expect(afterPlayer.match(/styles\.overlay/g)).toHaveLength(4);
    expect(afterPlayer).toContain('{veiled ? (\n            <View pointerEvents="none" style={[styles.poster, styles.overlay]}>');
    expect(afterPlayer).toContain('{tapLayer ? <Pressable onPress={toggleFromVideo} style={styles.overlay} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" /> : null}');
    expect(afterPlayer).toContain("{momentCard && moment.thumb ? <Image source={{ uri: moment.thumb }} style={[styles.overlay, styles.frozen]}");
    expect(afterPlayer).toContain('{momentCard ? (\n            <View pointerEvents="none" style={[styles.overlay, styles.momentFrame]}>');
    expect(branch).toContain('const tapLayer = VIDEO_TAP_TOGGLES && isTikTokPlayer && controlsMode === "ours" && !veiled && !autoplayRefused && moment === null;');
    expect(branch).toContain("const momentCard = moment !== null && moment.card;");
    expect(code(SCREEN)).toContain('overlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },');
  });

  it("refusé : toute autre vue posée (overlay ailleurs, position absolue écrite dans le rendu), l'une des trois sans sa condition, un dégradé", () => {
    expect(branch.match(/styles\.overlay/g)).toHaveLength(4);
    expect(branch).not.toMatch(/position: "absolute"/);
    expect(branch).not.toContain("LinearGradient");
    // Chacune derrière sa condition : aucune ligne de vue posée qui ne commence par « {condition ? ».
    for (const line of frameBox.split("\n").filter((l) => l.includes("styles.overlay"))) expect(line.trim().startsWith("{") || /\? \($/.test(frameBox.slice(0, frameBox.indexOf(line)).trimEnd().split("\n").pop() ?? "")).toBe(true);
    // Le voile et l'image figée ne prennent pas le doigt.
    expect(frameBox.match(/pointerEvents="none"/g)).toHaveLength(2);
  });

  it("la bulle du glissé, seule vue de la barre qui déborde sur la vidéo, ne prend jamais le doigt et n'apparaît que pendant le glissé", () => {
    const controls = code(CONTROLS);
    expect(controls).toContain("style={[styles.bubble, { opacity: bubbleOpacity, transform: [{ translateX: bubbleX }] }]}");
    expect(controls).toMatch(/<Animated\.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style=\{\[styles\.bubble/);
    expect(controls).toContain("bubbleOpacity.setValue(1);");
    expect(between(controls, "function endDrag(", "const pan = useRef(")).toContain("Animated.timing(bubbleOpacity, { toValue: 0");
  });
});

describe("« Spotter ce moment » : l'instant du doigt, figé tout de suite", () => {
  it("permis : l'instant (timeAtTap), la vibration et le moment affiché AVANT la première attente ; instantané et serveur lancés ensemble", () => {
    const fn = spotFn();
    const firstAwait = fn.indexOf("await ");
    expect(firstAwait).toBeGreaterThan(0);
    for (const before of ["const at = tap && now - tap.tappedAt < TAP_FRESH_MS ? tap.at : instantNow(now);", "Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});", "setMoment({ at, startedAt: now", "AccessibilityInfo.announceForAccessibility(", "const snapshotTask = ", "const serverTask = "]) {
      expect(fn.indexOf(before), before).toBeGreaterThan(0);
      expect(fn.indexOf(before), before).toBeLessThan(firstAwait);
    }
    expect(fn.slice(firstAwait)).toMatch(/^await Promise\.allSettled\(\[snapshotTask, serverTask\]\);/);
    expect(screen).toContain("return timeAtTap({ lastTime: lastTime.current, lastTimeAt: lastTimeAt.current, now, state: playerState.current, duration: progress?.duration ?? null });");
    // L'instant est noté quand le doigt se pose.
    expect(playerBranch()).toContain("onPressIn={spotPressIn}");
  });

  it("refusé : le temps relu après une attente ; une attente de la pause avant l'instantané", () => {
    const fn = spotFn();
    expect(fn.slice(fn.indexOf("await "))).not.toContain("lastTime.current");
    expect(fn).not.toContain("waitForPause");
    // La pause part sans être attendue.
    expect(fn).toContain('if (playerTalks && readyRef.current && wasPlaying) sendCommand(playerCommand("pause"));');
  });

  it("« Continuer avec l'image de l'écran » — permis : la raison « use_screen » mène à beginFromPhoto avec l'instantané ; refusé : « Annuler » ou écran quitté", () => {
    const fn = spotFn();
    expect(fn).toContain('const usingScreen = controller.signal.aborted && stopReason.current === "use_screen" && shot !== null;');
    const guard = fn.indexOf("if (!alive.current || (controller.signal.aborted && !usingScreen)) return;");
    expect(guard).toBeGreaterThan(0);
    expect(guard).toBeLessThan(fn.indexOf("beginFromPhoto("));
    // Avec l'écran : la demande au serveur est ignorée, l'instantané contrôlé part.
    expect(fn).toContain('const server: ServerFrame | null = !usingScreen && serverResult.status === "fulfilled" ? serverResult.value : null;');
    const useScreen = between(screen, "function continueWithScreen()", "/** Retours du build 3 : le premier appui");
    expect(useScreen).toContain("if (!moment?.thumb) return;");
    expect(useScreen.indexOf('stopReason.current = "use_screen";')).toBeLessThan(useScreen.indexOf("spotAbort.current?.abort();"));
    const cancel = between(screen, "function cancelMoment()", "function continueWithScreen()");
    expect(cancel.indexOf('stopReason.current = "cancel";')).toBeLessThan(cancel.indexOf("spotAbort.current?.abort();"));
    // Annuler : pause puis saut à l'instant pris AVANT de retirer l'image figée.
    expect(cancel.indexOf("restoreAt(moment.at);")).toBeLessThan(cancel.indexOf("setMoment(null);"));
    // Écran quitté : l'abandon sans raison « use_screen ».
    const unmount = between(screen, "alive.current = false;", "function clearPrimeTimers()");
    expect(unmount).toContain("spotAbort.current?.abort();");
    expect(unmount).not.toContain("use_screen");
    // L'instantané qui n'a pas servi est toujours effacé.
    expect(fn).toContain("if (shot) discardLocalFile(shot.uri);");
  });

  it("le lien de sortie n'apparaît qu'après 10 s ET avec un instantané contrôlé", () => {
    expect(playerBranch()).toContain("onUseScreen={moment.slow && moment.thumb ? continueWithScreen : null}");
    expect(screen).toContain("PLAYER_TIMINGS.momentSlowMs");
  });

  it("image floue — permis : on reste sur le lecteur, avis « Image floue » et capture dessous ; refusé : l'écran de secours pour le flou", () => {
    const fn = spotFn();
    const blurry = between(fn, 'if (choice.reason === "snapshot_blurry") {', "return fallback(");
    expect(blurry).toContain("restoreAt(at);");
    expect(blurry).toContain("setMoment(null);");
    expect(blurry).toContain('setNotice("blurry");');
    expect(blurry).toContain('track("player_moment", { action: "blurry", link_platform: platform });');
    expect(fn).not.toContain('fallback("snapshot_blurry")');
    expect(fn).not.toContain("fallback(choice.reason)");
    expect(fn).toContain('return fallback("snapshot_failed");');
    const branch = playerBranch();
    expect(branch.indexOf("<Text style={styles.notice}>{noticeLine}</Text>")).toBeLessThan(branch.indexOf("{noticeWithCapture(shownNotice) ? ("));
  });

  it("l'instant noté avec le spot : celui de l'image du serveur s'il est proche, sinon celui du doigt", () => {
    expect(spotFn()).toContain('momentSeconds: choice.source === "server" ? momentFromServer(at, choice.timeSeconds) : momentSeconds(at),');
  });

  it("carte du moment — permis : seulement avec nos commandes, à leur place ; refusé : pour la carte Instagram figée ou le repli « commandes de TikTok »", () => {
    expect(spotFn()).toContain("card: hasOurControls, thumb");
    const branch = playerBranch();
    const zone = between(branch, "{hasOurControls || igPending ? (", "{igCard ? <Text");
    expect(zone).toContain("momentCard ? (");
    expect(zone).toContain("<MomentCard");
    expect(zone).toContain("<PlayerControls");
    expect(branch.match(/<MomentCard/g)).toHaveLength(1);
    // Même hauteur que la barre et sa rangée : la vidéo ne change pas de taille au toucher.
    expect(code(CONTROLS)).toMatch(/momentCard: \{\s+height: CONTROLS_HEIGHT,/);
    expect(code(CONTROLS)).toContain('root: { alignSelf: "stretch", height: CONTROLS_HEIGHT, zIndex: 1 },');
  });

  it("pendant un moment, la ligne d'avis reste celle du toucher (rien n'apparaît ni ne disparaît) ; le bouton garde une ligne", () => {
    const branch = playerBranch();
    expect(branch).toContain("const shownNotice = moment ? moment.notice : notice;");
    expect(branch).toContain("{moment ? t.player.moment.button : t.player.spot}");
    expect(branch).toMatch(/numberOfLines=\{1\} adjustsFontSizeToFit minimumFontScale=\{0\.8\}>\s*\{moment \? t\.player\.moment\.button : t\.player\.spot\}/);
  });

  it("pendant un nouveau moment, l'avis « Image floue » d'avant et son lien gardent leur place, invisibles et inactifs ; hors moment, ils sont là", () => {
    const branch = playerBranch();
    expect(branch).toContain('const staleBlurry = moment !== null && noticeWithCapture(shownNotice);');
    expect(branch).toContain('const reserved = staleBlurry ? ({ pointerEvents: "none", accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" } as const) : null;');
    // Permis : sans moment, ni opacité 0 ni blocage (staleBlurry faux) ; refusé : le lien rendu nu, actif pendant un moment.
    expect(branch).toContain("<View style={[styles.noticeBox, staleBlurry ? styles.reserved : null]} {...reserved}>");
    expect(branch).not.toContain('{shownNotice === "blurry" ? captureLink : null}');
    expect(screen).toContain("reserved: { opacity: 0 },");
  });

  it("« Faire une capture à la place » pendant un moment (carte Instagram) : le moment est arrêté comme par « Annuler » ; refusé : laissé en route", () => {
    const fn = between(screen, "function showCapture() {", "function backToAuto()");
    const stop = fn.indexOf("if (spotAbort.current) {");
    expect(stop).toBeGreaterThan(0);
    expect(fn.indexOf('stopReason.current = "cancel";')).toBeGreaterThan(stop);
    expect(fn.indexOf("spotAbort.current.abort();")).toBeGreaterThan(stop);
    expect(fn.indexOf("setMoment(null);")).toBeGreaterThan(stop);
    expect(fn.indexOf("spotAbort.current.abort();")).toBeLessThan(fn.indexOf("setStage("));
    // Le moment arrêté ne mène plus nulle part : spotMoment s'arrête sur un abandon sans « use_screen ».
    expect(spotFn()).toContain("if (!alive.current || (controller.signal.aborted && !usingScreen)) return;");
  });

  it("double toucher — refusé : un second « Spotter ce moment » pendant que le premier part (même image) ; permis : le premier", () => {
    const fn = spotFn();
    // La garde lit une ref (spotAbort), posée avant la première attente : l'état du rendu ne suffit pas.
    expect(fn).toContain("if (!platform || busy || moment || spotAbort.current) return;");
    expect(fn.indexOf("spotAbort.current = controller;")).toBeLessThan(fn.indexOf("await "));
  });

  it("mise en page des maquettes : 4 pt entre les commandes (ou la carte du moment) et « Vidéo TikTok de… »", () => {
    const zone = between(playerBranch(), "{hasOurControls || igPending ? (", "{igCard ? <Text");
    expect(zone).toContain("<View style={styles.controlsSlot}>");
    expect(screen).toContain('controlsSlot: { alignSelf: "stretch", marginBottom: -space.xs },');
    // Refusé : un écart propre à la carte du moment (elle et la barre partagent la même place).
    expect(zone.match(/controlsSlot/g)).toHaveLength(1);
  });

  it("retour d'« Entourez la pièce » — permis : le moment remis à null au retour ; refusé : l'image figée encore posée", () => {
    const focus = between(screen, "useFocusEffect(", "const momentStartedAt");
    expect(focus).toContain("setMoment(null);");
    expect(focus).toContain("return () => pausePlayer();");
    // L'image figée et le liseré n'existent qu'avec un moment.
    expect(playerBranch()).toContain("{momentCard && moment.thumb ? <Image");
  });
});

describe("Instagram : sa carte, figée (lot 4b ; lot 4c : le repli)", () => {
  it("refusé : le cadre d'Instagram qui défile ; permis : la marche à suivre et la capture sous la carte", () => {
    const branch = playerBranch();
    expect(branch).toContain("scrollable={false}");
    expect(branch).not.toContain("embedBox.scroll");
    expect(branch).not.toMatch(/scrollable=\{isEmbed/);
    // Build 7 (lot 4) : lien « /p/ » → la marche à suivre neutre ; « /reel/ » et « /tv/ » → celle d'avant.
    expect(branch).toContain("{igCard ? <Text style={styles.help}>{post ? t.player.postHelp : t.player.instagramHelp}</Text> : null}");
    expect(branch.indexOf("{igCard ? <Text style={styles.help}>")).toBeLessThan(branch.indexOf("{igCard ? captureLink : null}"));
  });
});

describe("la grande barre (components/player-controls.tsx)", () => {
  const controls = code(CONTROLS);

  it("PanResponder et Animated seulement ; jamais gesture-handler ni Reanimated", () => {
    expect(controls).toContain("PanResponder.create(");
    expect(controls).not.toMatch(/react-native-gesture-handler|react-native-reanimated/);
  });

  it("fluidité : pendant le geste, aucun état de la barre ni de l'écran n'est changé (valeurs Animated, temps à part, fin du geste seulement)", () => {
    const move = between(controls, "onPanResponderMove:", "onPanResponderRelease:");
    // Aucun appel d'état React (setXxx) ; seules les valeurs Animated (.setValue) bougent.
    expect(move).not.toMatch(/(^|[^.\w])set[A-Z]\w*\(/m);
    expect(move).toContain("show(target);");
    expect(move).toContain("seekTo(target, false);");
    const show = between(controls, "function show(seconds: number) {", "useEffect(");
    expect(show).toContain("position.setValue(");
    expect(show).not.toMatch(/(^|[^.\w])set[A-Z]\w*\(/m);
    // L'écran : la position par les refs pendant le geste, l'état à la fin (settle).
    const seek = between(screen, "function seekVideo(seconds: number) {", "function settle(");
    expect(seek).not.toContain("setProgress");
    expect(between(screen, "function settle(seconds: number) {", "function onScrubbed(")).toContain("setProgress(");
    expect(playerBranch()).toContain("onSettled={settle}");
  });

  it("toucher le rond l'attrape sans saut (22 pt) ; ailleurs, la vidéo saute là ; glissé relatif (dragSeconds)", () => {
    expect(controls).toContain("const KNOB_GRAB_SLOP = 22;");
    // Retours du build 5 : snap() ramène à l'image la plus proche avec la pellicule (`stops`), sinon laisse tel quel.
    expect(controls).toContain("dragStart.current = grabbed ? shown.current : snap(seekSeconds((x - KNOB / 2) / width, duration));");
    expect(controls).toContain("const target = snap(dragSeconds(dragStart.current, gesture.dx, width, duration));");
    expect(controls).toContain("const snap = (seconds: number) => (live.current.stops ? snapToStop(live.current.stops, seconds) : seconds);");
    expect(controls).toContain("const KNOB = 24;");
    expect(controls).toContain("const KNOB_DRAGGING = 32;");
  });

  it("les pas : un dixième, répétés après 400 ms toutes les 100 ms, demande au plus toutes les 150 ms (la dernière toujours)", () => {
    expect(controls).toContain("const STEP_THROTTLE_MS = 150;");
    expect(controls).toContain("const STEP_REPEAT_DELAY_MS = 400;");
    expect(controls).toContain("const STEP_REPEAT_MS = 100;");
    expect(controls).toContain("seekTo(next, false, STEP_THROTTLE_MS);");
    expect(between(controls, "function onStepPressOut()", "function onStepPress(")).toContain("sendPending();");
    expect(controls).toContain("accessibilityLabel={t.player.scrub.back}");
    expect(controls).toContain("accessibilityLabel={t.player.scrub.forward}");
    expect(playerBranch()).toContain("step={PLAYER_STEP_SECONDS}");
    // Pas de « réglage fin » caché (glissé ralenti selon la hauteur du doigt).
    expect(controls).not.toMatch(/gesture\.dy|moveY/);
  });

  it("la consigne : seulement tant que la barre n'a pas servi depuis le lancement (variable du module, aucun stockage) et barre active", () => {
    expect(controls).toContain("let usedSinceLaunch = false;");
    expect(controls).toContain("const showHint = Boolean(p.hint) && !hintGone && enabled;");
    expect(controls).not.toMatch(/AsyncStorage|SecureStore|localStorage/);
    expect(playerBranch()).toContain("hint={t.player.scrub.hint}");
  });

  it("aucune couleur en dur : jetons seulement", () => {
    expect(controls).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  });
});

describe("« Entourez la pièce » : l'instant pris suit le libellé", () => {
  const label = code("src/components/video-context-label.tsx");

  it("permis : momentSeconds 7 → « · 0:07 » ; refusé : sans instant, le libellé d'avant", () => {
    expect(label).toContain("const label = video.momentSeconds !== null && video.momentSeconds !== undefined ? `${base} · ${formatPlayerTime(video.momentSeconds)}` : base;");
    expect(formatPlayerTime(7)).toBe("0:07");
    expect(formatPlayerTime(7.9)).toBe("0:07");
  });
});

describe("statistiques du lot 4b (ajouts seulement ; jamais le temps, l'adresse ni « platform »)", () => {
  it("player_prime : result et link_platform seulement", () => {
    expect(Object.keys(ANALYTICS_EVENTS.player_prime).sort()).toEqual(["link_platform", "result"]);
    expect(sanitizeProps("player_prime", { result: "ready", link_platform: "tiktok", currentTime: 0.2 })).toEqual({ result: "ready", link_platform: "tiktok" });
    expect(sanitizeProps("player_prime", { result: "0:07" })).toEqual({});
  });

  it("player_moment : action (cancel, use_screen, blurry) et link_platform ; autre valeur jetée", () => {
    expect(Object.keys(ANALYTICS_EVENTS.player_moment).sort()).toEqual(["action", "link_platform"]);
    for (const action of ["cancel", "use_screen", "blurry"]) expect(sanitizeProps("player_moment", { action, link_platform: "tiktok" })).toEqual({ action, link_platform: "tiktok" });
    expect(sanitizeProps("player_moment", { action: "7.4", atSeconds: 7.4 })).toEqual({});
  });

  it("player_spot gagne adjusted ; image_source inchangé ; le temps jamais", () => {
    expect(sanitizeProps("player_spot", { image_source: "server", adjusted: "both", link_platform: "tiktok" })).toEqual({ image_source: "server", adjusted: "both", link_platform: "tiktok" });
    expect(sanitizeProps("player_spot", { adjusted: "7.4", momentSeconds: 7 })).toEqual({});
    expect(read("STATISTIQUES.md")).toContain("`player_prime`");
    expect(read("STATISTIQUES.md")).toContain("`player_moment`");
    expect(read("STATISTIQUES.md")).toContain("`adjusted`");
  });
});

describe("textes du lot 4b (FR et EN, mêmes clés)", () => {
  it("les textes exacts de la fiche", () => {
    expect(fr.player.preparingVideo).toBe("Préparation de la vidéo…");
    expect(en.player.preparingVideo).toBe("Preparing the video…");
    expect(fr.player.scrub.hint).toBe("Glissez jusqu'au bon moment");
    expect(en.player.scrub.hint).toBe("Slide to the right moment");
    expect(fr.player.scrub.value("0:07,4", "0:30")).toBe("0:07,4 sur 0:30");
    expect(en.player.scrub.value("0:07.4", "0:30")).toBe("0:07.4 of 0:30");
    expect(fr.player.moment.title("0:07,4")).toBe("Moment 0:07,4");
    expect(fr.player.moment.announce("0:07")).toBe("Moment 0:07 choisi.");
    expect(en.player.moment.announce("0:07")).toBe("Moment 0:07 chosen.");
    // Jamais « nette » : l'app ne sait pas si la règle de l'image nette est allumée sur le service vidéo.
    expect(fr.player.moment.preparing).toBe("Image du moment en préparation…");
    expect(en.player.moment.preparing).toBe("Preparing the image of this moment…");
    for (const text of [fr.player.moment.preparing, fr.player.moment.button, fr.player.moment.slow]) expect(text).not.toMatch(/nette/i);
    for (const text of [en.player.moment.preparing, en.player.moment.button, en.player.moment.slow]) expect(text).not.toMatch(/sharp/i);
    expect(fr.player.moment.blurry).toBe("Image floue à ce moment. Essayez un peu avant ou après.");
    expect(en.player.moment.useScreen).toBe("Continue with the on-screen image");
    expect(fr.player.instagramHelp).toBe("Mettez la vidéo en pause au bon moment, puis touchez « Spotter ce moment ».");
    expect(Object.keys(fr.player.moment).sort()).toEqual(Object.keys(en.player.moment).sort());
    expect(Object.keys(fr.player.scrub).sort()).toEqual(Object.keys(en.player.scrub).sort());
  });
});

// ---- Lot 4c : Instagram comme TikTok (la vidéo seule, nos commandes, en pause à l'ouverture) ----
describe("lot 4c — consentement : rien d'Instagram avant le premier appui sur Lecture", () => {
  it("refusé : le script du cadre (ou sa prop) dans l'étape firstPlay ; permis : dans l'étape player, pour Instagram seulement", () => {
    const branch = firstPlayBranch();
    for (const forbidden of ["frameScript", "injectedJavaScript", "IG_FRAME_SCRIPT", "igScripted", "EmbeddedPlayer"]) expect(branch, forbidden).not.toContain(forbidden);
    expect(playerBranch()).toContain("frameScript={isEmbed && igScripted && IG_FRAME_SCRIPT ? IG_FRAME_SCRIPT : undefined}");
    expect(screen.match(/frameScript=\{/g)).toHaveLength(1);
    // Le script n'est donné qu'à la vue web qu'ouvre startPlayer (étape player, après l'accord).
    const start = between(screen, "async function startPlayer(", "async function decide(");
    expect(start).toContain("const scripted = IG_FRAME_SCRIPT !== null;");
    expect(start).toContain("setIgScripted(scripted);");
  });

  it("injectedJavaScriptForMainFrameOnly à faux seulement avec frameScript ; refusé : sur la vue web TikTok (aucun script injecté sans lui)", () => {
    const player = code("src/components/embedded-player.tsx");
    // Build 9 (lot « ig-pilotage ») : même règle, avec le choix du moment de l'injection (début ou fin de page) ;
    // sans frameScript, toujours aucun script, à aucun moment.
    expect(player).toContain(
      "{...(p.frameScript\n          ? p.frameScriptAtStart\n            ? { injectedJavaScriptBeforeContentLoaded: p.frameScript, injectedJavaScriptBeforeContentLoadedForMainFrameOnly: false }\n            : { injectedJavaScript: p.frameScript, injectedJavaScriptForMainFrameOnly: false }\n          : null)}"
    );
    expect(player.match(/injectedJavaScriptForMainFrameOnly/g)).toHaveLength(1);
    expect(player.match(/injectedJavaScriptBeforeContentLoadedForMainFrameOnly/g)).toHaveLength(1);
    expect(player.match(/injectedJavaScriptBeforeContentLoaded\b/g)).toHaveLength(1);
    expect(player.match(/injectedJavaScript\b/g)).toHaveLength(1);
    // Le filtre du pont reste.
    expect(player).toContain("if (!sameDocument(event.nativeEvent.url, p.baseUrl)) return;");
  });

  it("une ligne revient à la carte figée : INSTAGRAM_OUR_CONTROLS coupé → aucun script, mode « card » dès le départ", () => {
    expect(screen).toContain("const IG_FRAME_SCRIPT = INSTAGRAM_OUR_CONTROLS ? instagramFrameScript(hostOrigin(BASE_URL)) : null;");
    expect(between(screen, "async function startPlayer(", "async function decide(")).toContain('setIgMode(scripted ? "looking" : "card");');
  });
});

describe("lot 4c — la poignée de main et le chien de garde (jamais un cadre vide)", () => {
  const fn = (name: string, next: string) => between(screen, `function ${name}(`, `function ${next}(`);

  it("permis : 6 s après le chargement du cadre sans « found » → la carte ; 1,5 s après « adopt » sans « adopted » → la carte", () => {
    expect(fn("igEmbedReady", "igFound")).toContain('igTimers.current.push(setTimeout(() => igToCard("not_found"), PLAYER_TIMINGS.igFoundMs));');
    const found = fn("igFound", "igAdopted");
    expect(found).toContain('sendCommand(playerCommand("adopt"));');
    expect(found).toContain('igTimers.current.push(setTimeout(() => igToCard("not_adopted"), PLAYER_TIMINGS.igAdoptMs));');
    expect(found.indexOf("setIgAspect(width / height);")).toBeLessThan(found.indexOf('sendCommand(playerCommand("adopt"));'));
    // Cadre d'Instagram jamais chargé : la carte au bout de 10 s (avant l'écran de secours des 12 s) ; ces 10 s cèdent la place aux 6 s.
    expect(between(screen, "async function startPlayer(", "async function decide(")).toContain('if (scripted) igTimers.current.push(setTimeout(() => igToCard("not_found"), PLAYER_TIMINGS.primeBackstopMs));');
    expect(PLAYER_TIMINGS_BACKSTOP).toBeLessThan(12_000);
    expect(fn("igEmbedReady", "igFound").indexOf("clearIgTimers();")).toBeLessThan(fn("igEmbedReady", "igFound").indexOf("PLAYER_TIMINGS.igFoundMs"));
    // Refusé : un « found » ou un « adopted » hors de son étape (en retard, ou après le repli).
    expect(found).toContain('if (igModeRef.current !== "looking") return;');
    expect(fn("igAdopted", "igTap")).toContain('if (igModeRef.current !== "adopting") return;');
  });

  it("le repli : la carte posée (mode « card ») avant ou avec la levée du voile ; si le script a touché la page, rechargée SANS script", () => {
    const toCard = fn("igToCard", "sendCommand");
    expect(toCard.indexOf('setIgMode("card");')).toBeGreaterThan(0);
    expect(toCard.indexOf('setIgMode("card");')).toBeLessThan(toCard.indexOf("setVeiled("));
    expect(toCard).toContain("if (!touched && !callerReloads) return setVeiled(false);");
    expect(toCard.indexOf("setIgScripted(false);")).toBeLessThan(toCard.indexOf("setGeneration("));
    expect(toCard).toContain("igTimers.current.push(setTimeout(() => setVeiled(false), PLAYER_TIMINGS.igFoundMs));");
    // La taille de la carte suit le mode « card » (même rendu que la levée du voile).
    const branch = playerBranch();
    expect(branch).toContain('const igCard = isEmbed && igMode === "card";');
    expect(branch).toContain("const frameWidth = igCard ? embedWidth : layout.width;");
    expect(branch).toContain("const frameHeight = igCard ? embedBox.height : layout.height;");
    // Vidéo perdue après l'adoption, ou vue web arrêtée : la carte, sans script.
    expect(fn("igError", "igToCard")).toContain('if (code === "video_lost") return igToCard("lost");');
    expect(between(screen, "function onCrash()", "function openVideo()")).toContain('if (platform === "instagram" && igModeRef.current !== "card") igToCard("lost", true);');
    // Toutes les minuteries s'arrêtent avec l'écran et avec l'écran de secours.
    expect(between(screen, "alive.current = false;", "function clearPrimeTimers()")).toContain("clearIgTimers();");
    expect(between(screen, "function fallback(", "async function startPlayer(")).toContain("clearIgTimers();");
  });

  it("en pause à l'ouverture : le voile dès le chargement, levé à l'adoption ; refusé : « play » à l'adoption, sauf la toute première vidéo", () => {
    const start = between(screen, "async function startPlayer(", "async function decide(");
    expect(start).toContain("setVeiled(scripted);");
    expect(start).toContain("igPlayOnAdopt.current = !primeNext.current;");
    const adopted = fn("igAdopted", "igTap");
    expect(adopted).toContain("setVeiled(false);");
    expect(adopted).toContain("setPlaying(false);");
    expect(adopted).toMatch(/if \(igPlayOnAdopt\.current\) \{\s*igPlayOnAdopt\.current = false;\s*playVideo\(\);/);
    // playVideo : unMute puis play (premier Lecture).
    expect(adopted).toContain("unmuteOnPlay.current = true;");
  });
});

describe("lot 4c — nos commandes pour Instagram adopté, jamais sur la carte figée", () => {
  it("permis : la barre, la carte du moment, la pause, Annuler pour Instagram adopté ; refusé : avant l'adoption (seule la place, au repos et inactive, sous le voile)", () => {
    expect(screen).toContain('const igPending = stage.kind === "player" && platform === "instagram" && (igMode === "looking" || igMode === "adopting");');
    expect(screen.match(/setIgMode\("adopted"\)/g)).toHaveLength(1);
    expect(between(screen, "function igAdopted(", "function igTap(")).toContain('setIgMode("adopted");');
    // Sous le voile, la barre n'a pas de durée (rien n'est accepté d'Instagram avant l'adoption) et ne prend pas le doigt.
    expect(screen).toContain('if (platform === "instagram" && igModeRef.current !== "adopted" && (hostMessage.kind === "state" || hostMessage.kind === "time" || hostMessage.kind === "muted")) return;');
    expect(playerBranch()).toContain("locked={veiled}");
    // La carte du moment suit nos commandes ; le repli la retire.
    expect(spotFn()).toContain("card: hasOurControls, thumb");
    expect(between(screen, "function igToCard(", "function sendCommand(")).toContain("setMoment((current) => (current ? { ...current, card: false } : current));");
    // Annuler et l'image floue : les refs, pour les deux plateformes.
    expect(between(screen, "function ourControlsNow()", "function igEmbedReady()")).toContain('(platform === "instagram" && igModeRef.current === "adopted")');
    expect(between(screen, "function restoreAt(", "async function spotMoment()")).toContain("if (!ourControlsNow() || !readyRef.current) return;");
    // La pause (arrière-plan, écran recouvert) : TikTok et Instagram adopté.
    expect(screen).toContain('const playerTalks = stage.kind === "player" && (platform === "tiktok" || (platform === "instagram" && igMode === "adopted"));');
  });

  it("toucher la vidéo (message « tap ») — permis : Instagram adopté, hors voile et hors moment ; refusé : sinon, et après un refus de lecture (le script lance lui-même au toucher)", () => {
    const tap = between(screen, "function igTap() {", "function igError(");
    expect(tap).toContain('if (!VIDEO_TAP_TOGGLES || igModeRef.current !== "adopted" || veiled || moment !== null || autoplayRefusedRef.current) return;');
    expect(tap).toContain("toggleFromVideo();");
  });

  it("la relance en pause (PAUSED_SEEK_NUDGE) : TikTok seulement", () => {
    expect(between(screen, "function scheduleNudge(", "function finishNudge(")).toContain('if (!PAUSED_SEEK_NUDGE || platform !== "tiktok" || playerState.current === "playing") return;');
  });

  it("le moment envoyé avec le spot : connu pour Instagram dès qu'un temps l'est (aucune exception Instagram)", () => {
    expect(spotFn()).not.toMatch(/platform === "tiktok" \? [^:]*momentSeconds/);
    expect(spotFn()).toContain('momentSeconds: choice.source === "server" ? momentFromServer(at, choice.timeSeconds) : momentSeconds(at),');
  });

  it("le nom du compte relayé : seulement s'il est inconnu ; refusé : envoyé au serveur ou appris dans pendingVideoLinks", () => {
    const line = screen.split("\n").find((l) => l.includes('hostMessage.kind === "author"')) ?? "";
    expect(line).toContain("setPageHandle((current) => current ?? hostMessage.handle)");
    expect(line).not.toContain("setHandle(");
    expect(line).not.toContain("pendingVideoLinks");
    expect(screen.match(/pendingVideoLinks\.learn\(/g)).toHaveLength(2);
  });

  it("le nom lu dans la page : permis sur la ligne sous la vidéo ; refusé dans pendingVideoLinks.hold et le contexte du spot", () => {
    expect(screen).toContain("const shownHandle = handle ?? pageHandle;");
    // Build 7 (lot 4) : lien « /p/ » → « Publication Instagram (de @…) » ; sinon « Vidéo Instagram (de @…) ».
    expect(screen).toContain("const videoLabel = post ? (shownHandle ? t.player.postBy(name, shownHandle) : t.player.postTitle(name)) : shownHandle ? t.player.videoBy(name, shownHandle) : t.player.frameTitle(name);");
    // pageHandle n'est lu QUE pour la ligne sous la vidéo : sa déclaration et shownHandle, rien d'autre.
    expect(screen.match(/\bpageHandle\b/g)).toHaveLength(2);
    expect(screen.match(/\bshownHandle\b/g)).toHaveLength(5);
    const hold = screen.split("\n").find((l) => l.includes("pendingVideoLinks.hold(")) ?? "";
    expect(hold).toContain("creatorHandle: handle });");
    expect(hold).not.toMatch(/pageHandle|shownHandle/);
    expect(spotFn()).toContain("creatorHandle: handle,");
    expect(spotFn()).not.toMatch(/pageHandle|shownHandle/);
  });

  it("phrase de confidentialité et image du serveur pour Instagram : permis avec frameInstagram ; refusé sans", async () => {
    const { shouldAskServer } = await import("../src/lib/spot-moment");
    expect(shouldAskServer({ platform: "instagram", frame: true, frameInstagram: true, lastTime: 3 })).toBe(true);
    expect(shouldAskServer({ platform: "instagram", frame: true, frameInstagram: false, lastTime: 3 })).toBe(false);
    expect(shouldAskServer({ platform: "instagram", frame: true, lastTime: 3 })).toBe(false);
    expect(spotFn()).toContain("shouldAskServer({ platform, frame: frameEnabled, frameInstagram: frameInstagramEnabled, lastTime: at })");
    expect(playerBranch()).toContain("{privacyAsksServer ? t.player.privacyFrame(name) : post ? t.player.postPrivacy(name) : t.player.privacy(name)}");
  });
});

describe("lot 4c — statistiques", () => {
  it("player_ig_video : result (adopted, not_found, not_adopted, lost) et link_platform ; autre valeur jetée", () => {
    expect(Object.keys(ANALYTICS_EVENTS.player_ig_video).sort()).toEqual(["link_platform", "result"]);
    for (const result of ["adopted", "not_found", "not_adopted", "lost"]) expect(sanitizeProps("player_ig_video", { result, link_platform: "instagram" })).toEqual({ result, link_platform: "instagram" });
    expect(sanitizeProps("player_ig_video", { result: "exemple.compte", handle: "exemple.compte", currentTime: 3 })).toEqual({});
    expect(read("STATISTIQUES.md")).toContain("`player_ig_video`");
  });
});
