import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Route } from "playwright-core";

// Build 9 : les FABRIQUES des bancs des lecteurs officiels, partagées par les deux bancs Chromium
// (tests/bancLecteurInstagram.test.ts, tests/bancLecteurTiktok.test.ts) et par la sonde en direct en mode --banc
// (scripts/sonde-lecteurs.ts, tests/sondeLecteurs.test.ts). Extraites telles quelles des deux bancs : leur
// comportement ne change pas. Tout est fabriqué et anonyme (aucun compte, aucune légende, aucune image réels) ;
// la mire est fabriquée une fois par ffmpeg (numéro de chaque image incrusté).
// Pas un fichier de tests (il ne finit pas par .test.ts) : test:hors-base ne le lance pas seul.

// ---- Le navigateur ----

/** Chemins de Chrome essayés par les bancs, dans l'ordre (CHROME_PATH d'abord). */
export const CHEMINS_CHROME: readonly (string | undefined)[] = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
];

/** Le premier chemin de Chrome qui existe, ou undefined. */
export function cheminChrome(): string | undefined {
  return CHEMINS_CHROME.find((chemin): chemin is string => Boolean(chemin) && existsSync(chemin!));
}

// ---- Instagram : la fausse page d'intégration, le faux embed.js, la mire ----

export const IG = "https://www.instagram.com";
/** La mire vidéo (144 × 256, 25 images/s, 4 s, numéro de chaque image incrusté). */
export const MIRE: Buffer = readFileSync(fileURLToPath(new URL("./fixtures/banc-instagram/mire-9x16.webm", import.meta.url)));

/** Le code d'intégration, sous la forme de celui de Meta (blockquote « instagram-media », sans script). */
export const BLOCKQUOTE = (code: string) =>
  `<blockquote class="instagram-media" data-instgrm-captioned data-instgrm-permalink="${IG}/reel/${code}/?utm_source=ig_embed" data-instgrm-version="14" style=" background:#FFF; border:0; margin: 1px; max-width:540px; min-width:326px; padding:0; width:99.375%;"><div style="padding:16px;"><a href="${IG}/reel/${code}/" target="_blank">Voir cette publication sur Instagram</a></div></blockquote>`;

/** embed.js fabriqué : remplace le blockquote par le cadre de la page d'intégration, avec les tailles de Meta. */
export const FAUX_EMBED_JS = `(function () {
  function process() {
    var quotes = document.querySelectorAll("blockquote.instagram-media");
    for (var i = 0; i < quotes.length; i += 1) {
      var quote = quotes[i];
      var link = quote.getAttribute("data-instgrm-permalink").split("?")[0];
      var frame = document.createElement("iframe");
      frame.className = "instagram-media instagram-media-rendered";
      frame.src = link + "embed/captioned/";
      frame.setAttribute("scrolling", "no");
      frame.style.cssText = "background: white; max-width: 540px; width: calc(100% - 2px); border-radius: 3px; border: 1px solid rgb(219, 219, 219); box-shadow: none; display: block; margin: 0px 0px 12px; min-width: 326px; padding: 0px; height: 640px;";
      quote.parentNode.replaceChild(frame, quote);
    }
  }
  window.instgrm = { Embeds: { process: process } };
})();`;

export const PHOTO = (n: number, color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350"><rect width="1080" height="1350" fill="${color}"/><text x="540" y="700" font-size="300" text-anchor="middle" fill="#fff">${n}</text></svg>`;

const contexte = (block: unknown) => `<script>window.__donnees = {"contextJSON":${JSON.stringify(JSON.stringify(block))}};</script>`;

const reel = (media: Record<string, unknown>) => ({
  context: { copyright_blocked: false },
  gql_data: { shortcode_media: { __typename: "GraphVideo", is_video: true, video_duration: 4, dimensions: { width: 720, height: 1280 }, owner: { username: "exemple.compte" }, ...media } },
});

const STYLE = `html,body{margin:0;padding:0;background:#fff;font:14px Helvetica,Arial,sans-serif}
.Embed{border:1px solid #dbdbdb;border-radius:3px;background:#fff}
.Header{display:flex;align-items:center;gap:9px;height:52px;padding:0 12px;box-sizing:border-box;border-bottom:1px solid #efefef}
.Avatar{width:32px;height:32px;border-radius:50%;background:#c7c7c7;display:block}
.Names{display:flex;flex-direction:column;flex:1}.Logo{font-weight:600}
.Media{position:relative;background:#000;overflow:hidden}
.Media video{display:block;width:100%;height:auto}
.Play{position:absolute;left:50%;top:50%;width:64px;height:64px;margin:-32px 0 0 -32px;border-radius:50%;background:rgba(255,255,255,.6)}
.Footer{padding:12px;height:160px}
.Track{display:flex;width:300%;transition:transform .25s}.Slide{width:33.3333%;flex:none;height:392px}
.Slide img,.Slide video{display:block;width:100%;height:392px;object-fit:cover}
.Arrow{position:absolute;top:50%;margin-top:-15px;width:30px;height:30px;border:0;border-radius:50%;background:rgba(255,255,255,.8)}`;

const ENTETE = `<div class="Header"><a class="Avatar" href="${IG}/exemple.compte/"></a><div class="Names"><a href="${IG}/exemple.compte/">exemple.compte</a><span>Voir le profil</span></div><a class="Logo" href="${IG}/">Instagram</a></div>`;
const BAS = `<div class="Footer"><a href="${IG}/reel/AbCdE12345/">Voir plus sur Instagram</a><p>Légende fabriquée pour le banc</p></div>`;

/** La fausse page d'intégration d'Instagram : « Verrouille1 » (reel à musique du catalogue, sans fichier),
 * « Carrousel1 » (photo, vidéo, photo), et sinon un reel lisible (la mire). */
export function pageIntegration(code: string): string {
  if (code === "Verrouille1") {
    // Reel à musique du catalogue : pas de fichier, pas de vidéo (« Regarder sur Instagram »).
    return `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${STYLE}</style>${contexte(reel({ video_url: null, clips_music_attribution_info: { uses_original_audio: false } }))}</head><body><div class="Embed">${ENTETE}<div class="Media" style="height:300px"><a href="${IG}/reel/${code}/">Regarder sur Instagram</a></div>${BAS}</div></body></html>`;
  }
  if (code === "Carrousel1") {
    const block = {
      context: { copyright_blocked: false },
      gql_data: {
        shortcode_media: {
          __typename: "GraphSidecar",
          dimensions: { width: 1080, height: 1350 },
          edge_sidecar_to_children: {
            edges: [
              { node: { __typename: "GraphImage", is_video: false, dimensions: { width: 1080, height: 1350 } } },
              { node: { __typename: "GraphVideo", is_video: true, video_url: `${IG}/banc/mire.webm`, dimensions: { width: 720, height: 1280 } } },
              { node: { __typename: "GraphImage", is_video: false, dimensions: { width: 1080, height: 1350 } } },
            ],
          },
        },
      },
    };
    return `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${STYLE}</style>${contexte(block)}</head><body><div class="Embed">${ENTETE}<div class="Media"><div class="Track"><div class="Slide"><img src="/banc/photo-1.svg" alt=""></div><div class="Slide"><video src="/banc/mire.webm" preload="none" muted></video></div><div class="Slide"><img src="/banc/photo-3.svg" alt=""></div></div><button class="Arrow Prev" aria-label="Précédent" style="left:8px">‹</button><button class="Arrow Next" aria-label="Suivant" style="right:8px">›</button></div>${BAS}</div>
<script>(function () { var index = 0; var track = document.querySelector(".Track"); window.__fleches = [];
function aller(pas) { index = Math.max(0, Math.min(2, index + pas)); track.style.transform = "translateX(" + (-index * 100 / 3) + "%)"; window.__fleches.push(pas > 0 ? "suivant" : "précédent"); }
document.querySelector(".Next").addEventListener("click", function () { aller(1); }); document.querySelector(".Prev").addEventListener("click", function () { aller(-1); }); })();</script></body></html>`;
  }
  // Reel lisible : la mire, sans préchargement demandé (comme une page qui laisse le navigateur décider).
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${STYLE}</style>${contexte(reel({ video_url: `${IG}/banc/mire.webm`, clips_music_attribution_info: { uses_original_audio: true, should_mute_audio: false } }))}</head><body><div class="Embed">${ENTETE}<div class="Media"><video src="/banc/mire.webm" preload="none"></video><div class="Play"></div></div>${BAS}</div></body></html>`;
}

/** Sonde en mode banc seulement : requestVideoFrameCallback SIMULÉ dans les cadres d'Instagram, qui rend
 * l'horodatage de l'IMAGE montrée (aligné sur les images de la mire, 25 par seconde : 1,48 s et non 1,5 s après un
 * saut à 1,5 s), comme Chrome ou Safari quand il se déclenche après un saut en pause. Le Chromium sans fenêtre ne le
 * déclenche jamais après un tel saut : sans cette simulation, ce chemin du script de l'app ne serait jamais éprouvé. */
export const RVFC_IMAGES = (imagesParSeconde = 25) => `(function () {
  try {
    if (location.origin !== ${JSON.stringify(IG)} || typeof HTMLVideoElement === "undefined") return;
    var suivant = 1;
    var attente = {};
    HTMLVideoElement.prototype.requestVideoFrameCallback = function (rappel) {
      var video = this;
      var id = suivant++;
      attente[id] = true;
      var tirer = function () {
        if (!attente[id]) return;
        if (video.seeking || video.readyState < 2) return requestAnimationFrame(tirer);
        delete attente[id];
        var image = Math.floor(video.currentTime * ${imagesParSeconde} + 1e-6) / ${imagesParSeconde};
        var maintenant = performance.now();
        rappel(maintenant, { mediaTime: image, presentationTime: maintenant, expectedDisplayTime: maintenant, width: video.videoWidth, height: video.videoHeight, presentedFrames: 1, processingDuration: 0 });
      };
      requestAnimationFrame(function () { requestAnimationFrame(tirer); });
      return id;
    };
    HTMLVideoElement.prototype.cancelVideoFrameCallback = function (id) { delete attente[id]; };
  } catch (erreur) {}
})();`;

/** Sert un média, avec les demandes de plage d'octets (Range) comme un vrai serveur de vidéos. */
export function servirMedia(route: Route, body: Buffer, type: string) {
  const range = /bytes=(\d*)-(\d*)/.exec(route.request().headers().range ?? "");
  if (!range) return route.fulfill({ status: 200, headers: { "content-type": type, "accept-ranges": "bytes" }, body });
  const start = range[1] ? Number(range[1]) : 0;
  const end = range[2] ? Math.min(Number(range[2]), body.length - 1) : body.length - 1;
  return route.fulfill({
    status: 206,
    headers: { "content-type": type, "accept-ranges": "bytes", "content-range": `bytes ${start}-${end}/${body.length}`, "content-length": String(end - start + 1) },
    body: body.subarray(start, end + 1),
  });
}

// ---- TikTok : le faux cadre player/v1 (le protocole officiel, selon l'identifiant demandé) ----

export const VIDEO_ID = "7300000000000000001";
export const PHOTOS_ID = "7300000000000000002";
export const SILENT_PHOTOS_ID = "7300000000000000003";
export const AUTOPLAY_REFUSED_ID = "7300000000000000004";
/** Sonde en mode banc seulement (`avance`) : un lecteur qui IGNORE seekTo, pour prouver que la sonde le voit. */
export const SEEK_IGNORED_ID = "7300000000000000005";

/** Le faux cadre de TikTok. `avance` (sonde en mode banc seulement) : pendant la lecture, le temps avance et
 * onCurrentTime part toutes les 250 ms, comme le vrai lecteur, et le lecteur SEEK_IGNORED_ID ignore seekTo ; sans
 * lui (les bancs), la page est celle des bancs, octet pour octet. */
export function fauxLecteurTiktok(options: { avance?: boolean } = {}): string {
  const avance = options.avance
    ? `
  setInterval(function () { if (!state.playing) return; state.time = Math.min(state.duration, state.time + 0.25); send("onCurrentTime", { currentTime: state.time, duration: state.duration }); }, 250);`
    : "";
  const sautIgnore = options.avance ? `
    if (data.type === "seekTo" && id === "${SEEK_IGNORED_ID}") return;` : "";
  return `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#111"><script>
(function () {
  var id = location.pathname.split("/").pop();
  var params = new URLSearchParams(location.search);
  window.__received = [];
  var state = { time: 0, duration: 10, playing: false, muted: false, image: 0 };
  function send(type, value) {
    var message = { "x-tiktok-player": true, type: type };
    if (value !== undefined) message.value = value;
    parent.postMessage(message, "*");
  }
  function playing() { state.playing = true; send("onStateChange", 1); send("onCurrentTime", { currentTime: state.time, duration: state.duration }); }
  window.addEventListener("message", function (event) {
    var data = event.data;
    if (!data || data["x-tiktok-player"] !== true) return;
    window.__received.push({ type: data.type, value: data.value === undefined ? null : data.value, origin: event.origin });${sautIgnore}
    if (data.type === "pause") { state.playing = false; send("onStateChange", 2); }
    if (data.type === "play") playing();
    if (data.type === "mute") { state.muted = true; send("onMute", true); }
    if (data.type === "unMute") { state.muted = false; send("onMute", false); }
    if (data.type === "seekTo") { state.time = data.value; if (state.playing) send("onCurrentTime", { currentTime: state.time, duration: state.duration }); }
    if (data.type === "navigateTo" && id === "${PHOTOS_ID}") { state.image = Math.min(data.value, 5); send("onImageChange", state.image); }
  });${avance}
  setTimeout(function () {
    if (id === "${AUTOPLAY_REFUSED_ID}" && params.get("controls") === "0") return send("onPlayerError", { errorCode: 3002, errorType: "AUTOPLAY_ERROR" });
    send("onPlayerReady");
    // La lecture automatique : la vidéo (ou la musique d'un diaporama) part seule.
    if (params.get("autoplay") === "1" && id !== "${AUTOPLAY_REFUSED_ID}") setTimeout(playing, 30);
  }, 30);
})();
</script></body></html>`;
}
