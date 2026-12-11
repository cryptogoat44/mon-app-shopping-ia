// Route d'essai de la PAUSE du lecteur officiel de TikTok (prototype du build 10) — DÉVELOPPEMENT SEULEMENT. Elle ne
// rend rien dans un build publié (première ligne : `__DEV__` faux → retour à l'accueil) et aucun lien n'y mène. Elle
// sert sur un VRAI iPhone (build de développement relié au Mac) : TikTok refuse le Mac, donc seul l'iPhone montre son
// lecteur.
//   spotto://dev/tiktok-essai                       la vidéo d'exemple de la documentation de TikTok
//   spotto://dev/tiktok-essai?id=<identifiant>      une autre vidéo
// Ce qu'elle mesure (retours du build 9 : en pause, TikTok assombrit sa vidéo et affiche « More videos on TikTok ») :
// - « Essai automatique » : lecture, puis une image prise PENDANT la lecture (redraw-live : redessin de la vue web
//   sans pause avant), puis « pause » et des images à +0,1 / +0,3 / +0,6 / +1 / +2 s (l'écran de TikTok apparaît-il,
//   et quand ?), un saut en pause, la reprise, et la prise du build 9 (pause native d'abord). Pour chaque image :
//   sa durée et sa luminosité moyenne (une image assombrie par l'écran de TikTok est nettement plus sombre).
//   La cadence des temps annoncés par TikTok (onCurrentTime) est relevée aussi.
// - Les réglages : échelle du cadre (0,5 = build 9, 0,75, 1 = builds 4 à 6) et paramètres (build 9, ou build 6).
// - « Pause propre » : la solution décidée le 10 décembre. L'image est prise pendant que la vidéo joue, posée
//   par-dessus le lecteur, puis « pause » est envoyé : on doit voir l'image nette, jamais l'écran de TikTok.
// Tout est écrit dans le journal de développement, lignes « [tiktok-essai] … » ; rien n'est envoyé ailleurs. Les
// images restent dans le cache de l'app (dossier vidé à chaque lancement). Rien n'est lu dans la page de TikTok :
// seulement ses messages officiels et des images de NOTRE vue web.
import { useEffect, useMemo, useRef, useState } from "react";
import { Image, Platform, Pressable, ScrollView, Text, TextInput, View, findNodeHandle, useWindowDimensions } from "react-native";
import { Redirect, useLocalSearchParams } from "expo-router";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import type { WebView } from "react-native-webview";
import { EmbeddedPlayer } from "@/components/embedded-player";
import { PUBLIC_WEB_URL } from "@/constants/brand";
import { tiktokHostPage } from "@/lib/player-host-page";
import { TIKTOK_OFFICIAL_PARAMS, TIKTOK_PLAYER_PARAMS, playerBaseUrl } from "@/lib/player-link";
import { capturePlayerRaw, type RawCaptureMethod } from "@/lib/player-snapshot";
import { playerCommand, seekCommand, type HostMessage } from "@/lib/player-state";
import { base64ToBytes, decodePngSample } from "@/lib/png-pixels";
import { discardLocalFile } from "@/lib/video-frames";
import { color, font, radius, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

export default function TiktokEssai() {
  if (!__DEV__) return <Redirect href="/" />;
  if (Platform.OS !== "ios") return <Redirect href="/" />;
  return <Essai />;
}

/** La vidéo d'exemple de la documentation du lecteur intégré de TikTok. */
const EXAMPLE_ID = "6718335390845095173";

type Method = RawCaptureMethod;

interface Setting {
  key: string;
  label: string;
  scale: number;
  params: string;
}

const SETTINGS: Setting[] = [
  { key: "A", label: "A · 0,5 · build 9", scale: 0.5, params: TIKTOK_OFFICIAL_PARAMS },
  { key: "B", label: "B · 1 · build 9", scale: 1, params: TIKTOK_OFFICIAL_PARAMS },
  { key: "C", label: "C · 1 · build 6", scale: 1, params: TIKTOK_PLAYER_PARAMS },
  { key: "D", label: "D · 0,5 · build 6", scale: 0.5, params: TIKTOK_PLAYER_PARAMS },
  { key: "E", label: "E · 0,75 · build 9", scale: 0.75, params: TIKTOK_OFFICIAL_PARAMS },
];

interface Shot {
  key: string;
  label: string;
  method: Method;
  uri: string | null;
  /** Luminosité moyenne (0 noir, 255 blanc) ; null : illisible. */
  light: number | null;
  ms: number;
  width: number;
  height: number;
  error: string | null;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function imageSize(uri: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => Image.getSize(uri, (width, height) => resolve({ width, height }), reject));
}

/** Luminosité moyenne d'une petite copie de 96 px (effacée aussitôt), comme le contrôle « image noire » de l'app. */
async function meanLight(uri: string): Promise<number | null> {
  try {
    const context = ImageManipulator.manipulate(uri);
    context.resize({ width: 96 });
    const rendered = await context.renderAsync();
    const saved = await rendered.saveAsync({ format: SaveFormat.PNG, base64: true });
    discardLocalFile(saved.uri);
    if (!saved.base64) return null;
    const sample = decodePngSample(base64ToBytes(saved.base64));
    if (sample.gray.length === 0) return null;
    let sum = 0;
    for (let index = 0; index < sample.gray.length; index += 1) sum += sample.gray[index] ?? 0;
    return Math.round(sum / sample.gray.length);
  } catch {
    return null;
  }
}

function idFrom(raw: string): string | null {
  const text = raw.trim();
  const inLink = /\/(?:video|photo)\/(\d{6,25})/.exec(text);
  if (inLink?.[1]) return inLink[1];
  return /^\d{6,25}$/.test(text) ? text : null;
}

function Essai() {
  const params = useLocalSearchParams<{ id?: string }>();
  const { width: screenWidth } = useWindowDimensions();
  const webRef = useRef<WebView>(null);
  const frameRef = useRef<View>(null);
  const [videoId, setVideoId] = useState(() => (typeof params.id === "string" ? idFrom(params.id) : null) ?? EXAMPLE_ID);
  const [typed, setTyped] = useState("");
  const [setting, setSetting] = useState<Setting>(SETTINGS[0]!);
  const [mount, setMount] = useState(0);
  const [lines, setLines] = useState<string[]>([]);
  const [shots, setShots] = useState<Shot[]>([]);
  const [busy, setBusy] = useState(false);
  const [cover, setCover] = useState<string | null>(null);
  const [shownTime, setShownTime] = useState<string>("—");

  // L'état vivant du lecteur, lu par les essais (jamais rendu tel quel).
  const live = useRef({ startedAt: Date.now(), ready: false, state: "?", time: -1, duration: 0, times: [] as { at: number; time: number }[], errors: [] as number[], coverUntilTime: false });

  const log = (text: string) => {
    const line = `${String(Date.now() - live.current.startedAt).padStart(6, " ")} ms  ${text}`;
    console.info("[tiktok-essai]", line);
    setLines((list) => [...list.slice(-13), line]);
  };

  const html = useMemo(() => tiktokHostPage(videoId, "TikTok", setting.params, setting.scale < 1 ? setting.scale : undefined), [videoId, setting]);
  const baseUrl = playerBaseUrl(PUBLIC_WEB_URL);

  // Chaque réglage (ou vidéo) recharge la page : l'état repart de zéro.
  useEffect(() => {
    live.current = { startedAt: Date.now(), ready: false, state: "?", time: -1, duration: 0, times: [], errors: [], coverUntilTime: false };
    setLines([]);
    setCover(null);
    setShownTime("—");
    console.info("[tiktok-essai]", `=== réglage ${setting.label} · vidéo ${videoId} · montage ${mount}`);
  }, [videoId, setting, mount]);

  const send = (command: string, label: string) => {
    webRef.current?.postMessage(command);
    log(`→ ${label}`);
  };

  function onMessage(message: HostMessage) {
    const now = Date.now();
    if (message.kind === "ready") {
      live.current.ready = true;
      log("← prêt (onPlayerReady)");
    } else if (message.kind === "state") {
      live.current.state = message.state;
      log(`← état : ${message.state}`);
    } else if (message.kind === "time") {
      const advanced = message.currentTime > live.current.time + 0.01;
      live.current.time = message.currentTime;
      live.current.duration = message.duration;
      live.current.times.push({ at: now, time: message.currentTime });
      if (live.current.times.length > 400) live.current.times.shift();
      setShownTime(`${message.currentTime.toFixed(2)} / ${message.duration.toFixed(1)} s`);
      // « Pause propre », à la reprise : notre image reste jusqu'à ce qu'un temps prouve que la vidéo avance.
      if (live.current.coverUntilTime && advanced && live.current.state === "playing") {
        live.current.coverUntilTime = false;
        setCover(null);
        log("image retirée (la vidéo avance)");
      }
    } else if (message.kind === "muted") {
      log(`← son coupé : ${message.muted ? "oui" : "non"}`);
    } else if (message.kind === "error") {
      live.current.errors.push(message.code);
      log(`← ERREUR ${message.code} ${message.errorType ?? ""}`);
    } else if (message.kind === "other") {
      log(`← autre : ${message.type}`);
    }
  }

  async function capture(method: Method, label: string): Promise<Shot> {
    const started = Date.now();
    const base = { key: `${label}-${started}`, label, method };
    const viewTag = frameRef.current ? findNodeHandle(frameRef.current) : null;
    if (typeof viewTag !== "number") {
      const shot: Shot = { ...base, uri: null, light: null, ms: 0, width: 0, height: 0, error: "vue absente" };
      setShots((list) => [...list, shot]);
      log(`image « ${label} » : vue absente`);
      return shot;
    }
    try {
      const uri = await capturePlayerRaw(viewTag, method);
      const ms = Date.now() - started;
      const [size, light] = await Promise.all([imageSize(uri).catch(() => ({ width: 0, height: 0 })), meanLight(uri)]);
      const shot: Shot = { ...base, uri, light, ms, width: size.width, height: size.height, error: null };
      setShots((list) => [...list, shot]);
      log(`image « ${label} » (${method}) : ${ms} ms · luminosité ${light ?? "?"} · ${size.width}×${size.height}`);
      return shot;
    } catch (error) {
      const ms = Date.now() - started;
      const reason = error instanceof Error ? error.message.slice(0, 80) : "erreur";
      const shot: Shot = { ...base, uri: null, light: null, ms, width: 0, height: 0, error: reason };
      setShots((list) => [...list, shot]);
      log(`image « ${label} » (${method}) : ÉCHEC ${reason} (${ms} ms)`);
      return shot;
    }
  }

  async function waitFor(test: () => boolean, timeoutMs: number): Promise<boolean> {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      if (test()) return true;
      await wait(50);
    }
    return test();
  }

  /** Des images aux instants voulus après `from` (ms) ; une prise plus lente que l'écart décale les suivantes. */
  async function captureAt(from: number, offsets: number[], prefix: string): Promise<Shot[]> {
    const list: Shot[] = [];
    for (const offset of offsets) {
      const remaining = from + offset - Date.now();
      if (remaining > 0) await wait(remaining);
      list.push(await capture("redraw-live", `${prefix} +${Date.now() - from} ms`));
    }
    return list;
  }

  function cadence(sinceMs: number) {
    const times = live.current.times.filter((entry) => entry.at >= sinceMs);
    const gaps: number[] = [];
    for (let index = 1; index < times.length; index += 1) gaps.push(times[index]!.at - times[index - 1]!.at);
    gaps.sort((a, b) => a - b);
    const steps = times.slice(0, 14).map((entry) => entry.time.toFixed(2));
    return { count: times.length, medianGapMs: gaps.length > 0 ? gaps[Math.floor(gaps.length / 2)]! : null, minGapMs: gaps[0] ?? null, maxGapMs: gaps[gaps.length - 1] ?? null, firstTimes: steps };
  }

  async function runAuto() {
    setBusy(true);
    setShots([]);
    setCover(null);
    const summary: Record<string, unknown> = { reglage: setting.label, echelle: setting.scale, video: videoId };
    try {
      log(`ESSAI AUTOMATIQUE · ${setting.label}`);
      if (!(await waitFor(() => live.current.ready, 15_000))) {
        log("le lecteur n'a jamais dit « prêt » : essai arrêté");
        summary.arret = "pas pret";
        return;
      }
      send(playerCommand("mute"), "mute");
      const playAt = Date.now();
      send(playerCommand("play"), "play");
      const before = live.current.time;
      if (!(await waitFor(() => live.current.time > before + 0.2 && live.current.state === "playing", 10_000))) {
        log(`la lecture n'a pas démarré (état ${live.current.state}, erreurs ${live.current.errors.join(",") || "aucune"}) : essai arrêté`);
        summary.arret = "pas de lecture";
        summary.erreurs = live.current.errors;
        return;
      }
      summary.delaiLectureMs = Date.now() - playAt;
      const playingSince = Date.now();
      await wait(3_000);
      summary.cadence = cadence(playingSince);

      // 1. Pendant la lecture : l'image sans pause avant (la solution), puis l'instantané sans pause.
      const timeBefore = live.current.time;
      const liveShot = await capture("redraw-live", "en lecture");
      summary.enLecture = { ms: liveShot.ms, luminosite: liveShot.light, erreur: liveShot.error, tempsAvant: timeBefore, tempsApres: live.current.time };
      const liveSnapshot = await capture("snapshot-live", "en lecture (instantané)");
      summary.enLectureInstantane = { ms: liveSnapshot.ms, luminosite: liveSnapshot.light, erreur: liveSnapshot.error };

      // 2. Pause par le message officiel : l'écran de TikTok apparaît-il, et quand ?
      const pauseAt = Date.now();
      send(playerCommand("pause"), "pause");
      const paused = await captureAt(pauseAt, [100, 300, 600, 1_000, 2_000], "pause");
      summary.pause = paused.map((shot) => ({ image: shot.label, ms: shot.ms, luminosite: shot.light }));
      summary.etatApresPause = live.current.state;

      // 3. Un saut en pause : l'image change-t-elle sous l'écran ?
      const timesBeforeSeek = live.current.times.length;
      const seekAt = Date.now();
      send(seekCommand(1), "seekTo 1.0 (en pause)");
      const seeked = await captureAt(seekAt, [600, 1_500], "saut en pause");
      summary.sautEnPause = { images: seeked.map((shot) => ({ image: shot.label, luminosite: shot.light })), tempsRecus: live.current.times.length - timesBeforeSeek, tempsAnnonce: live.current.time };

      // 4. La reprise : en combien de temps l'écran disparaît-il ?
      const resumeAt = Date.now();
      send(playerCommand("play"), "play (reprise)");
      const resumed = await captureAt(resumeAt, [100, 400, 800, 1_500], "reprise");
      summary.reprise = resumed.map((shot) => ({ image: shot.label, luminosite: shot.light }));

      // 5. La prise du build 9 (pause native de la vue web d'abord, puis redessin) pendant la lecture.
      await waitFor(() => live.current.state === "playing", 3_000);
      await wait(600);
      const b9 = await capture("redraw", "build 9 (pause native puis redessin)");
      summary.build9 = { ms: b9.ms, luminosite: b9.light, erreur: b9.error };
      const afterNative = await captureAt(Date.now(), [600], "après la pause native");
      summary.apresPauseNative = { luminosite: afterNative[0]?.light ?? null, etat: live.current.state };
      send(playerCommand("pause"), "pause (fin)");
      summary.erreurs = live.current.errors;
    } finally {
      console.info("[tiktok-essai] RESULTAT", JSON.stringify(summary));
      log("essai fini");
      setBusy(false);
    }
  }

  /** La solution décidée : l'image d'abord (prise pendant la lecture), posée sur le lecteur, PUIS « pause ». */
  async function cleanPause() {
    setBusy(true);
    try {
      const shot = await capture("redraw-live", "pause propre");
      if (shot.uri) setCover(shot.uri);
      send(playerCommand("pause"), "pause (après l'image)");
    } finally {
      setBusy(false);
    }
  }

  function resume() {
    live.current.coverUntilTime = cover !== null;
    send(playerCommand("play"), "play");
    // Filet : si aucun temps n'arrive, l'image ne reste pas indéfiniment.
    setTimeout(() => {
      if (!live.current.coverUntilTime) return;
      live.current.coverUntilTime = false;
      setCover(null);
    }, 1_500);
  }

  function choose(next: Setting) {
    setSetting(next);
    setShots([]);
    setMount((value) => value + 1);
  }

  function openTyped() {
    const id = idFrom(typed);
    if (!id) return;
    setVideoId(id);
    setShots([]);
    setMount((value) => value + 1);
  }

  const playerWidth = Math.min(Math.round(screenWidth - space.md * 2), 343);
  const playerHeight = Math.round((playerWidth * 16) / 9);

  const actions: { label: string; onPress: () => void; always?: boolean }[] = [
    { label: "ESSAI AUTOMATIQUE", onPress: () => void runAuto() },
    { label: "Pause propre", onPress: () => void cleanPause() },
    { label: "Reprendre", onPress: resume, always: true },
    { label: "Pause de TikTok", onPress: () => send(playerCommand("pause"), "pause (seule)"), always: true },
    { label: "Lecture", onPress: () => send(playerCommand("play"), "play"), always: true },
    { label: "Son", onPress: () => send(playerCommand("unMute"), "unMute"), always: true },
    { label: "Muet", onPress: () => send(playerCommand("mute"), "mute"), always: true },
    { label: "Recharger", onPress: () => setMount((value) => value + 1), always: true },
  ];

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>{`Essai TikTok · ${setting.label}`}</Text>
      <View style={styles.row}>
        {SETTINGS.map((one) => (
          <Pressable key={one.key} accessibilityRole="button" disabled={busy} onPress={() => choose(one)} style={[styles.button, one.key === setting.key ? styles.buttonOn : null]}>
            <Text style={styles.buttonLabel}>{one.label}</Text>
          </Pressable>
        ))}
      </View>
      <View style={{ width: playerWidth, height: playerHeight }}>
        {html ? (
          <EmbeddedPlayer
            key={`${videoId}-${setting.key}-${mount}`}
            html={html}
            baseUrl={baseUrl}
            width={playerWidth}
            height={playerHeight}
            scrollable={false}
            webRef={webRef}
            frameRef={frameRef}
            onMessage={onMessage}
            onLeave={() => log("lien du lecteur ignoré")}
            onLoadFailure={() => log("page non chargée")}
            onCrash={() => log("vue web arrêtée")}
          />
        ) : null}
        {cover ? <Image source={{ uri: cover }} style={styles.cover} resizeMode="stretch" /> : null}
      </View>
      <Text style={styles.caption}>{`temps annoncé : ${shownTime}${cover ? " · NOTRE IMAGE est posée" : ""}`}</Text>
      <View style={styles.row}>
        {actions.map((action) => (
          <Pressable key={action.label} accessibilityRole="button" disabled={busy && !action.always} onPress={action.onPress} style={styles.button}>
            <Text style={styles.buttonLabel}>{action.label}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.row}>
        <TextInput value={typed} onChangeText={setTyped} placeholder="lien ou identifiant TikTok" autoCapitalize="none" autoCorrect={false} style={styles.input} />
        <Pressable accessibilityRole="button" disabled={busy} onPress={openTyped} style={styles.button}>
          <Text style={styles.buttonLabel}>Ouvrir</Text>
        </Pressable>
      </View>
      <View style={styles.shots}>
        {shots.map((shot) => (
          <View key={shot.key} style={styles.shot}>
            {shot.uri ? <Image source={{ uri: shot.uri }} style={{ width: 96, height: 171 }} resizeMode="contain" /> : <View style={{ width: 96, height: 171 }} />}
            <Text style={styles.shotCaption}>{shot.label}</Text>
            <Text style={styles.shotCaption}>{shot.error ? `ÉCHEC ${shot.error}` : `lum. ${shot.light ?? "?"} · ${shot.ms} ms`}</Text>
          </View>
        ))}
      </View>
      <View style={styles.log}>
        {lines.map((line, index) => (
          <Text key={`${index}-${line}`} style={styles.logLine}>
            {line}
          </Text>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  content: { padding: space.md, paddingTop: space.xl * 2, gap: space.sm, alignItems: "center" },
  title: { fontSize: font.secondary, color: color.encre },
  row: { flexDirection: "row", flexWrap: "wrap", gap: space.xs, justifyContent: "center", alignItems: "center" },
  button: { paddingHorizontal: space.sm, paddingVertical: space.sm, borderRadius: radius.piece, borderWidth: 1, borderColor: color.filet, backgroundColor: color.surface },
  buttonOn: { borderColor: color.vert, borderWidth: 2 },
  buttonLabel: { fontSize: font.caption, color: color.encre },
  cover: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, width: "100%", height: "100%", borderRadius: 14 },
  caption: { fontSize: font.caption, color: color.acier },
  input: { minWidth: 200, borderWidth: 1, borderColor: color.filet, borderRadius: radius.piece, paddingHorizontal: space.sm, paddingVertical: space.sm, fontSize: font.caption, color: color.encre, backgroundColor: color.surface },
  shots: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, justifyContent: "center" },
  shot: { width: 104, alignItems: "center", gap: 2 },
  shotCaption: { fontSize: 10, color: color.acier, textAlign: "center" },
  log: { alignSelf: "stretch", gap: 1 },
  logLine: { fontSize: 10, color: color.acier, fontVariant: ["tabular-nums"] },
}));
