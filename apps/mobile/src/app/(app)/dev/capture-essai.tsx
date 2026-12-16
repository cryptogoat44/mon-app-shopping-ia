// Route d'essai de l'image du lecteur officiel (build 9, lot 2) — DÉVELOPPEMENT SEULEMENT. Elle ne rend rien dans un
// build publié (première ligne : `__DEV__` faux → retour à l'accueil) et aucun lien n'y mène. Elle sert au
// prototype sur un VRAI iPhone (build de développement fait sur le Mac ; jamais le simulateur : il voit la vidéo
// alors que l'iPhone ne la voit pas) : elle essaie les trois méthodes sur la même pause et montre les trois images
// côte à côte, avec leur durée et leur taille.
//   <schéma>://dev/capture-essai?tiktok=7312345678901234567            lecteur officiel de TikTok (ses commandes)
//   <schéma>://dev/capture-essai?instagram=<lien d'une publication>    carte officielle d'Instagram (par notre serveur)
//   <schéma>://dev/capture-essai?video=http://<IP du Mac>:8082/mire.mp4 une mire dans la page elle-même (« même origine »)
// Paramètres facultatifs : `photo=1` (une publication de photos : instantané d'abord), `zone=x,y,largeur,hauteur`
// (en points, dans le lecteur ; absente : tout le lecteur). Le terrain « cadre d'un autre site » (une mire servie
// par un autre site que la page) n'est pas possible ici : la vue web du lecteur refuse tout cadre qui n'est ni
// TikTok ni Instagram (lib/player-link.ts, isAllowedNavigation), et cette règle ne change pas pour un essai.
// Boutons : redraw, canvas, snapshot (une méthode), all (les trois à la suite, chacune garde son image), order
// (captureFrame : l'ordre de l'écran, avec le repli), clear (tout effacer). Le journal de développement reçoit
// chaque essai : « [capture-essai] redraw ok 948×1686 312 ms ».
import { useEffect, useMemo, useRef, useState } from "react";
import { Image, Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { Redirect, useLocalSearchParams } from "expo-router";
import type { WebView } from "react-native-webview";
import { EmbeddedPlayer } from "@/components/embedded-player";
import { PUBLIC_WEB_URL } from "@/constants/brand";
import { fetchInstagramEmbed } from "@/lib/api";
import { canvasFrameScript, createCanvasChannel, joinFrameScripts } from "@/lib/player-canvas";
import {
  canvasCapture,
  captureFrame,
  createPlayerCapturer,
  redrawCapture,
  snapshotCapture,
  viewTagOf,
  type CaptureMethod,
  type CaptureOutcome,
  type CaptureRect,
  type PlayerCapture,
} from "@/lib/player-capture";
import { escapeHtmlAttribute, hostOrigin, instagramHostPage, tiktokHostPage } from "@/lib/player-host-page";
import { TIKTOK_PLAYER_PARAMS_NATIVE, playerBaseUrl, type PlayerPlatform } from "@/lib/player-link";
import { color, font, radius, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

export default function CaptureEssai() {
  if (!__DEV__) return <Redirect href="/" />;
  if (Platform.OS !== "ios") return <Redirect href="/" />;
  return <Essai />;
}

interface Shot {
  key: string;
  method: CaptureMethod | "order";
  outcome: CaptureOutcome | "needs_screenshot" | "inactive" | "cancelled";
  ms: number;
  uri: string | null;
  width: number;
  height: number;
}

interface Page {
  html: string;
  baseUrl: string;
  platform: PlayerPlatform;
}

/** Une mire servie par le Mac, dans la page elle-même (essai « même origine »), avec les commandes du système. */
function mirePage(videoUrl: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no"><style>html,body{margin:0;height:100%;background:#000}video{width:100%;height:100%;object-fit:contain;display:block}</style></head><body><video src="${escapeHtmlAttribute(videoUrl)}" playsinline webkit-playsinline controls muted preload="auto"></video></body></html>`;
}

function parseZone(raw: string | undefined): CaptureRect | null {
  if (typeof raw !== "string") return null;
  const parts = raw.split(",").map(Number);
  if (parts.length !== 4 || !parts.every(Number.isFinite)) return null;
  const [x, y, width, height] = parts as [number, number, number, number];
  return { x, y, width, height };
}

function httpUrl(raw: string | undefined): URL | null {
  if (typeof raw !== "string") return null;
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

function Essai() {
  const params = useLocalSearchParams<{ tiktok?: string; instagram?: string; video?: string; photo?: string; zone?: string }>();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const webRef = useRef<WebView>(null);
  const frameRef = useRef<View>(null);
  const [page, setPage] = useState<Page | null>(null);
  const [shots, setShots] = useState<Shot[]>([]);
  const [busy, setBusy] = useState(false);
  const kind = params.photo === "1" ? "photo" : "video";
  const zone = parseZone(params.zone);
  const channel = useMemo(() => createCanvasChannel((message) => webRef.current?.postMessage(message)), []);
  // Un preneur par bouton : chacun garde sa propre image (une seule à la fois), pour comparer les trois.
  const lastAttempt = useRef<{ outcome: CaptureOutcome; ms: number } | null>(null);
  const capturers = useMemo(() => {
    const onAttempt = (attempt: { outcome: CaptureOutcome; ms: number }) => {
      lastAttempt.current = attempt;
    };
    return { redraw: createPlayerCapturer(onAttempt), canvas: createPlayerCapturer(onAttempt), snapshot: createPlayerCapturer(onAttempt), order: createPlayerCapturer(onAttempt) };
  }, []);

  useEffect(() => {
    let alive = true;
    const video = httpUrl(params.video);
    if (typeof params.tiktok === "string") {
      const html = tiktokHostPage(params.tiktok, "TikTok", TIKTOK_PLAYER_PARAMS_NATIVE);
      if (html) setPage({ html, baseUrl: playerBaseUrl(PUBLIC_WEB_URL), platform: "tiktok" });
      else console.info("[capture-essai] identifiant TikTok refusé");
    } else if (typeof params.instagram === "string") {
      fetchInstagramEmbed(params.instagram)
        .then((embed) => {
          const html = instagramHostPage(embed.html, "Instagram");
          if (!alive) return;
          if (html) setPage({ html, baseUrl: playerBaseUrl(PUBLIC_WEB_URL), platform: "instagram" });
          else console.info("[capture-essai] carte Instagram refusée");
        })
        .catch((error: unknown) => console.info("[capture-essai] carte Instagram indisponible", error));
    } else if (video) {
      setPage({ html: mirePage(video.href), baseUrl: `${video.origin}/`, platform: "instagram" });
    } else {
      console.info("[capture-essai] paramètre attendu : tiktok, instagram ou video");
    }
    return () => {
      alive = false;
    };
  }, [params.tiktok, params.instagram, params.video]);

  useEffect(
    () => () => {
      for (const capturer of Object.values(capturers)) capturer.close();
      channel.release();
    },
    [capturers, channel]
  );

  const frameScript = page ? joinFrameScripts(canvasFrameScript(hostOrigin(page.baseUrl))) : undefined;
  const playerHeight = Math.round(Math.min(screenHeight * 0.52, ((screenWidth - space.md * 2) * 16) / 9));
  const playerWidth = Math.round((playerHeight * 9) / 16);

  async function run(method: CaptureMethod | "order") {
    if (!page) return;
    const started = Date.now();
    lastAttempt.current = null;
    let result;
    if (method === "order") {
      result = await captureFrame({ viewRef: frameRef, rect: zone, platform: page.platform, kind, canvas: frameScript ? channel : null }, capturers.order);
    } else {
      // La méthode seule, sans repli (le preneur de ce bouton efface sa propre image précédente).
      const capture: PlayerCapture = method === "redraw" ? redrawCapture : method === "snapshot" ? snapshotCapture : canvasCapture(channel);
      result = await capturers[method].capture({ viewTag: viewTagOf(frameRef), platform: page.platform, kind, rect: zone, captures: [capture] });
    }
    const ms = Date.now() - started;
    // Rempli par onAttempt pendant l'attente (la dernière méthode essayée).
    const attempt = lastAttempt.current as { outcome: CaptureOutcome; ms: number } | null;
    const shot: Shot =
      "uri" in result
        ? { key: `${method}-${started}`, method, outcome: "ok", ms: attempt?.ms ?? ms, uri: result.uri, width: result.width, height: result.height }
        : { key: `${method}-${started}`, method, outcome: attempt?.outcome ?? result.error, ms, uri: null, width: 0, height: 0 };
    console.info("[capture-essai]", method, shot.outcome, shot.uri ? `${shot.width}×${shot.height}` : "", `${shot.ms} ms`);
    setShots((list) => [shot, ...list.filter((one) => one.method !== method)]);
  }

  async function runAll() {
    setBusy(true);
    try {
      for (const method of ["redraw", "canvas", "snapshot"] as const) await run(method);
    } finally {
      setBusy(false);
    }
  }

  async function runOne(method: CaptureMethod | "order") {
    setBusy(true);
    try {
      await run(method);
    } finally {
      setBusy(false);
    }
  }

  function clearAll() {
    for (const capturer of Object.values(capturers)) capturer.close();
    setShots([]);
  }

  const buttons: { label: string; onPress: () => void }[] = [
    { label: "redraw", onPress: () => void runOne("redraw") },
    { label: "canvas", onPress: () => void runOne("canvas") },
    { label: "snapshot", onPress: () => void runOne("snapshot") },
    { label: "all", onPress: () => void runAll() },
    { label: "order", onPress: () => void runOne("order") },
    { label: "clear", onPress: clearAll },
  ];

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
      {page ? (
        <EmbeddedPlayer
          html={page.html}
          baseUrl={page.baseUrl}
          width={playerWidth}
          height={playerHeight}
          scrollable={page.platform === "instagram"}
          webRef={webRef}
          frameRef={frameRef}
          onMessage={() => {}}
          onLeave={() => console.info("[capture-essai] lien du lecteur ignoré")}
          onLoadFailure={() => console.info("[capture-essai] page non chargée")}
          onCrash={() => console.info("[capture-essai] vue web arrêtée")}
          frameScript={frameScript}
          captureChannel={channel}
        />
      ) : null}
      <View style={styles.row}>
        {buttons.map((button) => (
          <Pressable key={button.label} accessibilityRole="button" disabled={busy && button.label !== "clear"} onPress={button.onPress} style={styles.button}>
            <Text style={styles.buttonLabel}>{button.label}</Text>
          </Pressable>
        ))}
      </View>
      <ScrollView horizontal contentContainerStyle={styles.shots} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
        {shots.map((shot) => (
          <View key={shot.key} style={styles.shot}>
            {shot.uri ? (
              <Image source={{ uri: shot.uri }} style={{ width: playerWidth / 2, height: shot.width > 0 ? (playerWidth / 2) * (shot.height / shot.width) : playerHeight / 2 }} resizeMode="contain" />
            ) : (
              <View style={{ width: playerWidth / 2, height: playerHeight / 2 }} />
            )}
            <Text style={styles.caption}>{`${shot.method} · ${shot.outcome}`}</Text>
            <Text style={styles.caption}>{shot.uri ? `${shot.width}×${shot.height} · ${shot.ms} ms` : `${shot.ms} ms`}</Text>
          </View>
        ))}
      </ScrollView>
    </ScrollView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  content: { padding: space.md, gap: space.md, alignItems: "center" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, justifyContent: "center" },
  button: { paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.piece, borderWidth: 1, borderColor: color.filet, backgroundColor: color.surface },
  buttonLabel: { fontSize: font.secondary, color: color.encre },
  shots: { gap: space.md },
  shot: { gap: space.xs, alignItems: "center" },
  caption: { fontSize: font.caption, color: color.acier },
}));
