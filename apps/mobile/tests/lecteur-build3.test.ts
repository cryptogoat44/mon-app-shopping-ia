import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Retours du build 3 (lot « lecteur vidéo ») : le bouton Lecture vaut accord
// (rien n'est chargé avant), notre barre de lecture ivoire SOUS la vidéo, la
// zone d'actions mesurée, et l'image du moment demandée au serveur. Tests qui
// lisent le source (style du projet) et appels au serveur simulés (`fetch`
// remplacé : jamais un vrai appel).
const { ExpoFile } = vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.exemple.test";
  class ExpoFile {
    constructor(public uri: string) {}
  }
  return { ExpoFile };
});
vi.mock("../src/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "jeton-factice" } } }) } } }));
vi.mock("../src/lib/analytics", () => ({ track: vi.fn(), setAnalyticsConsent: vi.fn() }));
vi.mock("expo-file-system", () => ({ File: ExpoFile }));

import { fetchVideoLinkFrame } from "../src/lib/api";
import { ANALYTICS_EVENTS, sanitizeProps } from "../src/lib/analytics-events";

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

/** Le rendu de l'étape « firstPlay », de son `else if` au suivant. */
function firstPlayBranch(): string {
  const screen = code(SCREEN);
  const start = screen.indexOf('} else if (stage.kind === "firstPlay") {');
  const end = screen.indexOf("} else {", start);
  expect(start).toBeGreaterThan(0);
  return screen.slice(start, end);
}

/** Le rendu de l'étape « player » (le dernier `else`). */
function playerBranch(): string {
  const screen = code(SCREEN);
  const start = screen.indexOf("} else {", screen.indexOf('} else if (stage.kind === "firstPlay") {'));
  return screen.slice(start, screen.indexOf("return (", start));
}

describe("le bouton Lecture vaut accord (plus d'écran d'accord)", () => {
  it("la constante est à true ; l'ancien écran reste joignable en la changeant (les deux chemins présents)", () => {
    expect(code("src/lib/spot-flags.ts")).toContain("export const PLAYER_CONSENT_BY_PLAY_BUTTON = true;");
    expect(code("src/lib/spot-flags.ts")).toContain("export const PLAYER_CONSENT_GATE = true;");
    const screen = code(SCREEN);
    expect(screen).toContain('if (decision.kind === "consent") return setStage(PLAYER_CONSENT_BY_PLAY_BUTTON ? { kind: "firstPlay" } : { kind: "consent" });');
    // L'écran d'accord d'avant n'est pas supprimé.
    expect(screen).toContain('} else if (stage.kind === "consent") {');
    expect(screen).toContain("t.player.gate.body(name)");
  });

  it("refusé : avant le premier appui, rien n'est chargé chez TikTok ni chez Instagram (ni lecteur, ni code d'intégration, ni image)", () => {
    const branch = firstPlayBranch();
    for (const forbidden of ["startPlayer", "fetchInstagramEmbed", "tiktokHostPage", "instagramHostPage", "EmbeddedPlayer", "<Image", "SpotImage", "uri:"]) {
      expect(branch, forbidden).not.toContain(forbidden);
    }
  });

  it("permis : le premier appui enregistre l'accord, PUIS charge le lecteur (decide avec l'accord)", () => {
    const screen = code(SCREEN);
    const fn = screen.slice(screen.indexOf("async function firstPlay()"), screen.indexOf("async function acceptConsent()"));
    expect(fn).toContain('track("player_consent", { platform, choice: "play", link_platform: platform });');
    expect(fn.indexOf("await grantPlayerConsent(platform);")).toBeGreaterThan(0);
    expect(fn.indexOf("void decide(lookup, true)")).toBeGreaterThan(fn.indexOf("await grantPlayerConsent(platform);"));
    // Le disque central ET le bouton de la barre au repos mènent au même premier appui.
    expect(firstPlayBranch().match(/void firstPlay\(\)/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it("la première fois : bouton de lecture avec libellé et indice, phrase-lien vers Réglages (« Réglages » souligné), « Spotter » grisé, « Trouver la pièce » utilisable", () => {
    const branch = firstPlayBranch();
    // Build 7 (lot 4) : un lien Instagram « /p/ » a son libellé neutre (« Afficher la publication Instagram »).
    expect(branch).toContain("accessibilityLabel={post ? t.player.postPlay(name) : t.player.firstPlay.play(name)}");
    // Correction après relecture : l'indice VoiceOver est neutre lui aussi pour « /p/ ».
    expect(branch).toContain("accessibilityHint={post ? t.player.postHint : t.player.firstPlay.hint}");
    expect(branch).toContain('onPress={() => router.push("/settings")}');
    expect(branch).toContain('accessibilityRole="link"');
    expect(branch).toContain("<Text style={styles.consentLink}>{t.player.firstPlay.lineLink}</Text>");
    // Lot « soulignés nets et continus » : « Réglages » est au milieu de la phrase (texte imbriqué) : trait d'iOS.
    expect(code(SCREEN)).toMatch(/consentLink: \{ \.\.\.lienDansUnePhrase,/);
    expect(branch).toMatch(/style=\{\[styles\.primary, styles\.primaryDisabled\]\} disabled accessibilityRole="button" accessibilityState=\{\{ disabled: true \}\}/);
    expect(branch).toContain("onPress={playerToAuto}");
    // Analyse coupée : il reste un chemin sans lecteur (la capture d'écran).
    expect(branch).toContain("captureLink");
  });

  it("Réglages : après retrait, le texte dit que la prochaine vidéo ne sera chargée qu'au toucher de Lecture", () => {
    expect(code("src/components/player-consent-setting.tsx")).toContain("PLAYER_CONSENT_BY_PLAY_BUTTON ? t.player.settings.withdrawnPlay : t.player.settings.withdrawn");
  });

  it("Réglages sans aucun accord (lien « Réglages » de la première fois) : la section s'affiche avec la règle, sans bouton", () => {
    const setting = code("src/components/player-consent-setting.tsx");
    // Permis : bouton Lecture = accord → titre et règle même sans accord.
    expect(setting).toContain("const playIsConsent = PLAYER_CONSENT_GATE && PLAYER_CONSENT_BY_PLAY_BUTTON;");
    expect(setting).toContain('if (!isPlayerAvailable() || state === "loading" || (state === "none" && !playIsConsent)) return null;');
    expect(setting).toContain('state === "none" ? t.player.settings.none');
    // Refusé : rien sans accord (l'ancien comportement), ni le bouton « Retirer » sans accord.
    expect(setting).not.toContain('if (!isPlayerAvailable() || state === "none") return null;');
    expect(setting).toContain('{state === "given" ? (');
    // Refusé : « Accord retiré » pour qui n'a jamais donné d'accord.
    // Build 7 (lot juridique) : avec le relais du serveur, une vidéo TikTok peut être chargée par NOTRE serveur sans
    // Lecture ; la règle vraie est celle du téléphone (aucun contact du téléphone avec la plateforme avant Lecture).
    expect(read("src/i18n/fr.ts")).toContain(`none: "Votre téléphone ne charge aucune vidéo chez TikTok ou Instagram tant que vous n'avez pas touché Lecture.",`);
    expect(read("src/i18n/en.ts")).toContain(`none: "Your phone loads no video from TikTok or Instagram until you press Play.",`);
    expect(read("src/i18n/fr.ts")).not.toContain(`none: "Aucune vidéo n'est chargée chez TikTok ou Instagram`);
    expect(read("src/i18n/en.ts")).not.toContain(`none: "No video is loaded from TikTok or Instagram`);
  });
});

describe("le lecteur : actions visibles, barre de lecture sous la vidéo", () => {
  it("« Spotter ce moment » désactivé tant que la vidéo n'est pas lancée ; « Trouver la pièce automatiquement » sans lien avec `ready`", () => {
    const branch = playerBranch();
    // Lot 4b : aussi inactif sous le voile de l'amorçage et pendant un moment en cours.
    expect(branch).toContain("const spotDisabled = !ready || busy !== null || veiled || moment !== null;");
    expect(branch).toContain("disabled={spotDisabled}");
    const find = branch.slice(branch.indexOf("onPress={playerToAuto}") - 120, branch.indexOf("onPress={playerToAuto}") + 40);
    expect(find).not.toMatch(/disabled|ready/);
  });

  it("la zone d'actions est mesurée (onLayout) et sa hauteur donne la taille de la vidéo", () => {
    const screen = code(SCREEN);
    expect(screen.match(/<View style=\{styles\.actions\} onLayout=\{\(event\) => setActionsHeight\(Math\.ceil\(event\.nativeEvent\.layout\.height\)\)\}>/g)).toHaveLength(3);
    // Retours du build 5 : la pellicule a la même zone d'actions mesurée, et la place de la barre.
    expect(screen).toContain("actionsHeight ?? estimatedActionsHeight({ analysis: analysisEnabled, firstPlay: stage.kind === \"firstPlay\", controls: ourControls || stage.kind === \"filmstrip\" })");
    expect(screen).toMatch(/playerLayout\(\s*screen\.width,\s*screen\.height - insets\.top - insets\.bottom,\s*actionsHeight/);
  });

  it("refusé : aucun dégradé ; notre barre vient APRÈS le lecteur, hors de son cadre (les vues posées dessus : tests/lecteur-build5.test.ts)", () => {
    const branch = playerBranch();
    expect(branch).not.toContain("LinearGradient");
    expect(code(CONTROLS)).not.toContain("LinearGradient");
    // Lot 4c : le dernier réglage de la vue web est le script d'Instagram (rien d'autre entre onCrash et la fin).
    expect(branch).toMatch(/onCrash=\{onCrash\}\s*frameScript=\{[^}]*\}\s*\/>/);
    expect(branch.indexOf("<PlayerControls")).toBeGreaterThan(branch.indexOf("<EmbeddedPlayer"));
    expect(code("src/components/embedded-player.tsx")).not.toContain("PlayerControls");
  });

  it("notre barre : TikTok tant qu'elle n'est pas remplacée par le repli ; lot 4c : Instagram adopté (ou sa place gardée sous le voile)", () => {
    expect(playerBranch()).toContain("{hasOurControls || igPending ? (");
    expect(code(SCREEN)).toContain('const hasOurControls = stage.kind === "player" && ((platform === "tiktok" && controlsMode === "ours") || (platform === "instagram" && igMode === "adopted"));');
  });

  it("repli honnête : sans temps 5 s après la première lecture, le lecteur est rechargé UNE fois avec les commandes de TikTok", () => {
    const screen = code(SCREEN);
    expect(screen).toContain("const CONTROLS_FALLBACK_MS = 5_000;");
    expect(screen).toContain('if (!alive.current || gotDuration.current || !sawPlaying.current || controlsModeRef.current !== "ours") return;');
    expect(screen).toContain('controlsModeRef.current = "tiktok";');
    expect(screen).toContain('controlsModeRef.current === "tiktok" ? TIKTOK_PLAYER_PARAMS_NATIVE : undefined');
  });

  it("phrase de confidentialité : celle du serveur seulement quand il sera vraiment demandé (TikTok, temps du lecteur arrivé) ; sinon celle d'avant", () => {
    const branch = playerBranch();
    // Permis : interrupteur allumé, lecteur TikTok (ou Instagram adopté, lot 4c), une durée arrivée (comme la demande au serveur).
    // Build 7 (lot 4) : lien Instagram « /p/ » sans image du serveur : la phrase neutre (« Publication affichée par… »).
    expect(branch).toContain("{privacyAsksServer ? t.player.privacyFrame(name) : post ? t.player.postPrivacy(name) : t.player.privacy(name)}");
    expect(branch).toContain("const privacyAsksServer = progress !== null && (isTikTokPlayer || hasOurControls) && platform !== null && shouldAskServer({ platform, frame: frameEnabled, frameInstagram: frameInstagramEnabled, lastTime: 0 });");
    // Refusé : la phrase du serveur pour toute vidéo TikTok, temps arrivé ou non (repli sans temps, « Spotter » trop tôt).
    expect(branch).not.toContain('{frameEnabled && platform === "tiktok" ? t.player.privacyFrame(name)');
  });

  it("phrase du serveur : elle dit aussi le secours (l'image prise sur le téléphone, envoyée puis effacée DE VOTRE TÉLÉPHONE), FR et EN", () => {
    const fr = read("src/i18n/fr.ts");
    const en = read("src/i18n/en.ts");
    // Permis : l'effacement borné au téléphone (Google Lens garde sa copie ; celle de Spotto part au plus tard en une heure).
    expect(fr).toContain("et ne la garde pas. À défaut, seule l'image prise sur votre téléphone est envoyée, puis effacée de votre téléphone.`");
    expect(en).toContain("and does not keep it. Failing that, only the frame taken on your phone is sent, then deleted from your phone.`");
    // Refusé : « puis effacée » sans portée, qui promettrait l'effacement partout.
    expect(fr).not.toContain("est envoyée, puis effacée.`");
    expect(en).not.toContain("is sent, then deleted.`");
  });

  it("phrase du serveur et demande au serveur lisent le même fait : une durée arrivée du lecteur rechargé", () => {
    const screen = code(SCREEN);
    // Permis : la demande exige la durée affichée AU TOUCHER (progress, celle de la phrase), lue avant l'attente de la pause,
    // et le temps est remis à zéro à chaque lecteur.
    const start = screen.indexOf("async function spotMoment() {");
    const fn = screen.slice(start, screen.indexOf("function cancelMoment()", start));
    // Lot 4b : lue au toucher, AVANT la première attente (il n'y a plus d'attente de la pause).
    expect(fn).toContain("const hadDuration = progress !== null;");
    expect(fn.indexOf("const hadDuration = progress !== null;")).toBeGreaterThan(0);
    expect(fn.indexOf("const hadDuration = progress !== null;")).toBeLessThan(fn.indexOf("await "));
    expect(screen).toContain("const askServer = video !== null && at !== null && hadDuration && shouldAskServer(");
    expect(screen).toMatch(/gotDuration\.current = false;\s*lastTime\.current = null;/);
    expect(screen).toMatch(/gotDuration\.current = true;\s*setProgress\(\{ currentTime: hostMessage\.currentTime, duration: hostMessage\.duration \}\);/);
    // Refusé : une demande sur le seul temps (un temps de durée 0, ou resté d'un lecteur précédent), phrase d'avant à l'écran.
    expect(screen).not.toContain("const askServer = video !== null && at !== null && shouldAskServer(");
    // Refusé : la durée relue APRÈS l'attente de la pause (une durée arrivée pendant l'attente ferait demander le serveur
    // alors que la phrase lue disait « sans téléchargement »).
    expect(screen).not.toContain("&& gotDuration.current && shouldAskServer(");
  });

  it("« Trouver la pièce automatiquement » pendant l'attente de l'image du moment : la demande est abandonnée (rien ne part par-dessus l'analyse)", () => {
    const screen = code(SCREEN);
    const start = screen.indexOf("function backToAuto() {");
    const body = screen.slice(start, screen.indexOf("\n  }", start));
    // Permis : l'abandon d'abord, puis l'étape « auto ».
    expect(body).toContain("spotAbort.current?.abort();");
    expect(body.indexOf("spotAbort.current?.abort();")).toBeLessThan(body.indexOf('setStage({ kind: "auto" })'));
    expect(screen).toMatch(/function playerToAuto\(\) \{[\s\S]*?backToAuto\(\);/);
    // Refusé : un résultat arrivé après l'abandon ne mène ni à « Entourez la pièce » ni au secours.
    const spot = screen.slice(screen.indexOf("async function spotMoment()"), screen.indexOf("async function firstPlay()"));
    // Lot 4b : seule la sortie « Continuer avec l'image de l'écran » (raison « use_screen ») passe après une annulation.
    const guard = "if (!alive.current || (controller.signal.aborted && !usingScreen)) return;";
    expect(spot.indexOf(guard)).toBeGreaterThan(0);
    expect(spot.indexOf(guard)).toBeLessThan(spot.indexOf('return fallback("snapshot_failed")'));
    expect(spot.indexOf(guard)).toBeLessThan(spot.indexOf('router.push({ pathname: "/spot/lancer"'));
  });

  it("vidéo et fond de la première fois arrondis au jeton radius.piece (14), courbe continue", () => {
    expect(code("src/components/embedded-player.tsx")).toContain('frame: { backgroundColor: color.nuit, overflow: "hidden", borderRadius: radius.piece, borderCurve: "continuous" },');
    // Lot « fidélité aux maquettes » : le fond de la première fois prend la teinte du cadre (sur nuit, il était invisible), même rayon.
    expect(code(SCREEN)).toMatch(/poster: \{\s+backgroundColor: color\.nuitCadre,\s+borderWidth: StyleSheet\.hairlineWidth,\s+borderColor: color\.nuitFilet,\s+borderRadius: radius\.piece,\s+borderCurve: "continuous"/);
    expect(code(SCREEN)).not.toContain("poster: { backgroundColor: color.nuit,");
    expect(read("src/theme/tokens.ts")).toMatch(/^\s+piece: 14,/m);
    // Assemblage : plus de constante locale en double du jeton.
    expect(read("src/components/embedded-player.tsx")).not.toMatch(/VIDEO_RADIUS|borderRadius: 14\b/);
    expect(read(SCREEN)).not.toMatch(/VIDEO_RADIUS|borderRadius: 14\b/);
  });
});

describe("components/player-controls.tsx", () => {
  const controls = code(CONTROLS);

  it("PanResponder et Animated de React Native ; jamais gesture-handler ni Reanimated", () => {
    expect(controls).toContain("PanResponder.create(");
    expect(controls).not.toMatch(/react-native-gesture-handler|react-native-reanimated/);
  });

  it("le trait est réglable pour VoiceOver (± 1 s, lot 4b : les pas font le dixième), avec sa position en toutes lettres au dixième", () => {
    expect(controls).toContain('accessibilityRole="adjustable"');
    expect(controls).toContain("accessibilityLabel={t.player.controls.position}");
    expect(controls).toContain('accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}');
    expect(controls).toContain("const ACCESSIBILITY_STEP_S = 1;");
    expect(controls).toContain("t.player.scrub.value(formatPreciseTime(shown.current, locale), formatPlayerTime(p.duration))");
  });

  it("aucune couleur en dur : jetons seulement (piste filet, partie lue et rond encre, temps et son acier)", () => {
    expect(controls).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    expect(controls).toContain("backgroundColor: color.filet");
    expect(controls).toContain("backgroundColor: color.encre");
    expect(controls).toContain('fontVariant: ["tabular-nums"]');
  });

  it("éteinte tant qu'aucune durée n'est arrivée : le trait ne prend pas le doigt, ni rond ni temps", () => {
    expect(controls).toContain("const enabled = fraction !== null && !p.idle && !p.locked;");
    expect(controls).toContain("const canDrag = () => live.current.enabled && live.current.trackWidth > 0;");
    expect(controls).toContain("onStartShouldSetPanResponder: canDrag,");
    expect(controls).toContain("onMoveShouldSetPanResponder: canDrag,");
    expect(controls).toContain("{enabled ? <Animated.View");
  });

  it("un seekTo au plus toutes les 250 ms pendant le glissé, un dernier au lâcher ; les temps plus anciens ignorés 400 ms", () => {
    expect(controls).toContain("const SEEK_THROTTLE_MS = 250;");
    expect(code("src/lib/player-state.ts")).toContain("export const SEEK_SETTLE_MS = 400;");
    expect(controls).toContain("if (now - lastSeekAt.current < SEEK_SETTLE_MS && Math.abs(current - lastTarget.current) > 0.25) return;");
    expect(controls).toContain("seekTo(target, false);");
    expect(controls).toContain("seekTo(target, true);");
  });

  it("largeur (lot 4b) : toute la largeur de la colonne, jamais celle de la vidéo ; le temps plafonné en grand texte", () => {
    // Permis : la barre s'étire sur la colonne (358 pt sur 390).
    expect(controls).toContain('root: { alignSelf: "stretch", height: CONTROLS_HEIGHT, zIndex: 1 },');
    expect(controls).toContain("maxFontSizeMultiplier={TIME_MAX_FONT_SCALE}");
    expect(controls).toContain("const TIME_MAX_FONT_SCALE = 1.3;");
    // Refusé : la rangée à la largeur de la vidéo (ni p.width, ni controlsRowWidth).
    expect(controls).not.toContain("{ width: p.width }");
    expect(controls).not.toContain("controlsRowWidth");
    expect(code("src/lib/player-state.ts")).not.toContain("controlsRowWidth");
  });

  it("glissé : le défilement de l'écran est bloqué pendant le geste ; geste repris, le dernier seekTo part quand même", () => {
    expect(controls).toContain("reportDragging(true);");
    // Lot 4b : lâcher et geste repris passent par endDrag, qui envoie la dernière position et rend le défilement.
    expect(controls.match(/reportDragging\(false\);/g)).toHaveLength(1);
    const endDrag = controls.slice(controls.indexOf("function endDrag("), controls.indexOf("const pan = useRef("));
    expect(endDrag).toContain("seekTo(target, true);");
    expect(endDrag).toContain("reportDragging(false);");
    const terminate = controls.slice(controls.indexOf("onPanResponderTerminate:"), controls.indexOf("})", controls.indexOf("onPanResponderTerminate:")));
    expect(terminate).toContain("endDrag(lastTarget.current);");
    // Rangée retirée en plein glissé : le défilement revient.
    expect(controls).toContain("if (draggingNow.current) live.current.onDraggingChange?.(false);");
    const screen = code(SCREEN);
    expect(screen).toContain("onDraggingChange={onScrubbingChange}");
    expect(screen).toMatch(/function onScrubbingChange\(value: boolean\) \{[\s\S]*?setDragging\(value\);/);
    expect(screen).toContain("scrollEnabled={!dragging}");
  });

  it("le son : un bouton toujours là, trois états, libellés « Son », « Couper le son », « Activer le son »", () => {
    expect(controls).toContain('p.sound === "on" ? t.player.controls.mute : p.sound === "muted" ? t.player.controls.unmute : t.player.controls.sound');
    const screen = code(SCREEN);
    expect(screen).toContain('const next: PlayerSound = sound === "on" ? "muted" : "on";');
    expect(screen).toContain('sendCommand(playerCommand(next === "muted" ? "mute" : "unMute"));');
  });
});

describe("« Spotter ce moment » : l'image du serveur, puis l'instantané contrôlé", () => {
  const screen = code(SCREEN);

  it("l'image du serveur et l'instantané demandés en même temps, seulement si shouldAskServer", () => {
    expect(screen).toContain("shouldAskServer({ platform, frame: frameEnabled, frameInstagram: frameInstagramEnabled, lastTime: at })");
    expect(screen).toContain("await Promise.allSettled([snapshotTask, serverTask]);");
    expect(screen).toContain("fetchVideoLinkFrame({ url: video.canonicalUrl, atSeconds: frameSeconds(at) }, controller.signal)");
  });

  it("l'instantané qui n'a pas servi est toujours effacé ; écran quitté : la demande est abandonnée", () => {
    expect(screen).toContain("if (shot) discardLocalFile(shot.uri);");
    expect(screen).toContain("spotAbort.current?.abort();");
  });

  it("lot 4b : plus aucune attente de la pause avant l'instantané (l'instant est celui du doigt) ; PAUSE_WAIT_MS et waitForPause retirés", () => {
    expect(screen).not.toContain("PAUSE_WAIT_MS");
    expect(screen).not.toContain("waitForPause");
    expect(screen).not.toContain("pauseWaiter");
  });
});

describe("statistiques (ajouts seulement)", () => {
  it("player_spot.image_source : server ou snapshot ; autre valeur jetée", () => {
    expect(sanitizeProps("player_spot", { platform: "tiktok", link_platform: "tiktok", image_source: "server" })).toMatchObject({ image_source: "server" });
    expect(sanitizeProps("player_spot", { image_source: "data:image/jpeg;base64,xx" })).toEqual({});
  });

  it("player_unavailable.reason gagne snapshot_blurry ; les anciennes valeurs restent", () => {
    expect(sanitizeProps("player_unavailable", { reason: "snapshot_blurry" })).toEqual({ reason: "snapshot_blurry" });
    expect(sanitizeProps("player_unavailable", { reason: "snapshot_failed" })).toEqual({ reason: "snapshot_failed" });
  });

  it("player_frame_failed : la raison et link_platform seulement ; jamais l'adresse, le temps ni « platform »", () => {
    expect(Object.keys(ANALYTICS_EVENTS.player_frame_failed).sort()).toEqual(["link_platform", "reason"]);
    expect(sanitizeProps("player_frame_failed", { reason: "timeout", link_platform: "tiktok", url: "https://www.tiktok.com/x", atSeconds: 3.2 })).toEqual({ reason: "timeout", link_platform: "tiktok" });
    expect(sanitizeProps("player_frame_failed", { reason: "https://www.tiktok.com/x" })).toEqual({});
  });
});

describe("POST /api/video-links/frame (simulé)", () => {
  const fetchMock = vi.fn<typeof fetch>();
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("permis : { url, atSeconds } en JSON avec la session ; la réponse vérifiée est rendue", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { image: "data:image/jpeg;base64,/9j/4AAQ", width: 720, height: 1280, timeSeconds: 3.2 }));
    const frame = await fetchVideoLinkFrame({ url: "https://www.tiktok.com/@a/video/7312345678901234567", atSeconds: 3.215 });
    expect(frame).toEqual({ image: "data:image/jpeg;base64,/9j/4AAQ", width: 720, height: 1280, timeSeconds: 3.2 });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.exemple.test/api/video-links/frame");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(init?.body as string)).toEqual({ url: "https://www.tiktok.com/@a/video/7312345678901234567", atSeconds: 3.215 });
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer jeton-factice");
  });

  it("refusé : réponse qui n'est pas une image JPEG en « data: » → erreur « invalid_frame » ; erreur du serveur → ApiError", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { image: "https://exemple.test/a.jpg", width: 720, height: 1280 }));
    await expect(fetchVideoLinkFrame({ url: "u", atSeconds: 1 })).rejects.toMatchObject({ status: 502, body: { error: "invalid_frame" } });
    fetchMock.mockResolvedValueOnce(json(503, { error: "video_frame_disabled", message: "m" }));
    await expect(fetchVideoLinkFrame({ url: "u", atSeconds: 1 })).rejects.toMatchObject({ status: 503, body: { error: "video_frame_disabled" } });
  });

  it("délai de l'app : 30 s, puis une erreur reconnaissable (« frame_timeout »)", () => {
    const api = code("src/lib/api.ts");
    expect(api).toContain("export const VIDEO_LINK_FRAME_TIMEOUT_MS = 30_000;");
    expect(api).toContain('if (wasTimedOut(controller.signal)) throw new Error("frame_timeout");');
  });
});
