// Pages hôtes du lecteur intégré (mission « liens vidéo ») : écrites par
// l'app, chargées dans la vue web par source={{ html, baseUrl }}
// (react-native-webview 13.16.1). Elles ne contiennent AUCUN texte visible :
// tout texte d'interface reste dans l'app (tests/no-hardcoded-text.test.ts).
// TikTok : la page ne touche jamais au lecteur officiel ; elle relaie ses
// messages et nos commandes (protocole documenté), et rien d'autre.
// Instagram (lot 4c) : la page relaie le protocole fermé du script que l'app
// injecte dans le cadre d'Instagram (instagramFrameScript) ; une fois la vidéo
// adoptée, elle étire ce cadre sur toute la page. (Par-dessus la vue web,
// l'écran de l'app peut poser trois vues, chacune sous sa condition : lot 4b,
// décision 12, spot/lecteur.tsx.)
// - TikTok : le cadre https://www.tiktok.com/player/v1/{id}, construit à
//   partir du seul identifiant de la vidéo (aucun appel à TikTok par l'app).
// - Instagram : le code d'intégration officiel rendu par le serveur
//   (GET /api/video-links/instagram-embed), vérifié ici, puis le seul script
//   officiel https://www.instagram.com/embed.js.
// Elles tournent à l'adresse du site de l'app et ont accès au pont vers
// l'app : une règle de sécurité (Content-Security-Policy) par page n'admet
// que le script de relais écrit ici (et, pour Instagram, embed.js).
// Imports relatifs : fichier testé par vitest.
import { TIKTOK_ORIGIN, tiktokPlayerUrl } from "./player-link";

/** Marque des messages de la page hôte vers l'app (lib/player-state.ts). */
export const HOST_MESSAGE_SOURCE = "spotto-player";

/** Seul script tiers admis, dans la page Instagram seulement. */
export const INSTAGRAM_EMBED_SCRIPT = "https://www.instagram.com/embed.js";

export function escapeHtmlAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/'/g, "&#39;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Relais TikTok (protocole « x-tiktok-player ») : message de NOTRE cadre,
// venu de l'origine du lecteur officiel (si le cadre a été dirigé ailleurs,
// on l'ignore), marqué → relayé à l'app ; commande de l'app (MessageEvent
// sans source) → transmise au lecteur, à sa seule origine, sous la forme
// { type, value, "x-tiktok-player": true }. Une commande sans valeur n'en
// porte aucune. Build 9 : « navigateTo » (photo montrée d'une publication de
// photos), seulement avec un entier de 0 à 99 ; sinon rien n'est envoyé.
export const TIKTOK_RELAY = `(function () {
  var frame = document.getElementById("player");
  var ORIGIN = "${TIKTOK_ORIGIN}";
  var COMMANDS = ["play", "pause", "seekTo", "mute", "unMute", "navigateTo"];
  function toApp(message) {
    message.source = "${HOST_MESSAGE_SOURCE}";
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(message));
  }
  window.addEventListener("message", function (event) {
    if (frame && event.source === frame.contentWindow) {
      if (event.origin !== ORIGIN) return;
      var data = event.data;
      if (!data || data["x-tiktok-player"] !== true || typeof data.type !== "string") return;
      toApp({ kind: "tiktok", type: data.type, value: data.value === undefined ? null : data.value, origin: String(event.origin) });
      return;
    }
    if (event.source !== null || typeof event.data !== "string") return;
    var command;
    try { command = JSON.parse(event.data); } catch (error) { return; }
    if (!command || COMMANDS.indexOf(command.type) < 0 || !frame || !frame.contentWindow) return;
    var out = { "x-tiktok-player": true, type: command.type };
    if (command.type === "seekTo" && typeof command.value === "number") out.value = command.value;
    if (command.type === "navigateTo") {
      if (typeof command.value !== "number" || command.value % 1 !== 0 || command.value < 0 || command.value > 99) return;
      out.value = command.value;
    }
    frame.contentWindow.postMessage(out, ORIGIN);
  });
})();`;

// Instagram (lot 4c, « Instagram comme TikTok ») : Instagram n'offre AUCUNE
// commande de lecteur documentée. Un script de l'app (instagramFrameScript,
// ci-dessous), donné à la seule vue web du lecteur, est injecté par la vue web
// dans le cadre d'Instagram : il montre la vidéo seule et la pilote, par un
// protocole fermé avec cette page hôte (marque « x-ig-frame »), qui relaie à
// l'app. Rien de la page d'Instagram n'a pu être vérifié (réseau fermé) : à
// chaque étape, l'app a une minuterie et revient à la carte d'Instagram figée
// (lot 4b) ; INSTAGRAM_OUR_CONTROLS (lib/player-flags.ts) la rend directement.
/** Seule origine admise du cadre d'Instagram, dans les deux sens. */
export const INSTAGRAM_ORIGIN = "https://www.instagram.com";
/** Messages du script vers la page hôte (liste fermée). Build 9 (lot « ig-pilotage », script de
 * lib/instagram-frame-script.ts) : « flags », « rect », « primed », « frame », « item » en plus. */
export const INSTAGRAM_FRAME_MESSAGES = ["hello", "found", "adopted", "state", "time", "muted", "tap", "author", "error", "flags", "rect", "primed", "frame", "item"] as const;

// Relais Instagram : embed.js remplace le blockquote par un cadre ; quand ce
// cadre a fini de charger, la page le dit à l'app (« embedReady ») ; elle
// donne aussi la hauteur du contenu (« size ») pour que l'app dimensionne la
// carte (repli). Lot 4c : un message de CE cadre, venu de l'origine
// d'Instagram, marqué « x-ig-frame » et d'un type de la liste → relayé à
// l'app ({ kind: "ig", type, value }) ; « adopted » → classe « adopted » (la
// page passe au noir, le cadre est étiré sur toute la page, règles CSS de
// instagramHostPage). Commande de l'app (MessageEvent sans source, comme
// TikTok), seulement après « hello » ou « found » (le script est là) : liste
// fermée (adopt, play, pause, seekTo → seek, nombre fini seulement, mute,
// unMute → unmute ; build 9 : adopt peut porter l'instant d'ouverture, nombre
// fini ; item → item, numéro entier de 0 à 99), transmise au cadre, à la seule
// origine d'Instagram. Ce script ajoute lui-même le embed.js officiel
// (adresse fixe), puis appelle instgrm.Embeds.process().
export const INSTAGRAM_RELAY = `(function () {
  var post = document.getElementById("post");
  var lastHeight = 0;
  var IG = "${INSTAGRAM_ORIGIN}";
  var TYPES = ${JSON.stringify(INSTAGRAM_FRAME_MESSAGES)};
  var COMMANDS = { adopt: "adopt", play: "play", pause: "pause", seekTo: "seek", mute: "mute", unMute: "unmute", item: "item" };
  var frame = null;
  var talking = false;
  function toApp(message) {
    message.source = "${HOST_MESSAGE_SOURCE}";
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(message));
  }
  function size() {
    var height = Math.ceil(post.getBoundingClientRect().height);
    if (height > 0 && height !== lastHeight) {
      lastHeight = height;
      toApp({ kind: "embed", type: "size", value: height });
    }
  }
  function watch(candidate) {
    if (candidate.getAttribute("data-spotto") === "1") return;
    candidate.setAttribute("data-spotto", "1");
    frame = candidate;
    candidate.addEventListener("load", function () { toApp({ kind: "embed", type: "embedReady", value: null }); size(); });
  }
  function scan() {
    var frames = post.getElementsByTagName("iframe");
    for (var i = 0; i < frames.length; i += 1) watch(frames[i]);
    size();
  }
  window.addEventListener("message", function (event) {
    try {
      if (frame && event.source === frame.contentWindow) {
        if (event.origin !== IG) return;
        var data = event.data;
        if (!data || typeof data !== "object" || data["x-ig-frame"] !== 1 || TYPES.indexOf(data.type) < 0) return;
        if (data.type === "hello" || data.type === "found") talking = true;
        if (data.type === "adopted") document.documentElement.className = "adopted";
        toApp({ kind: "ig", type: data.type, value: data.value === undefined ? null : data.value });
        return;
      }
      if (event.source !== null || typeof event.data !== "string") return;
      var command = JSON.parse(event.data);
      if (!command || typeof command.type !== "string" || !Object.prototype.hasOwnProperty.call(COMMANDS, command.type)) return;
      if (!talking || !frame || !frame.contentWindow) return;
      var out = { "x-ig-frame": 1, type: COMMANDS[command.type] };
      var value = command.value;
      if (out.type === "seek") {
        if (typeof value !== "number" || !isFinite(value)) return;
        out.value = Math.max(0, value);
      } else if (out.type === "adopt") {
        if (typeof value === "number" && isFinite(value)) out.value = Math.max(0, value);
      } else if (out.type === "item") {
        if (typeof value !== "number" || value !== Math.floor(value) || value < 0 || value > 99) return;
        out.value = value;
      }
      frame.contentWindow.postMessage(out, IG);
    } catch (error) {}
  });
  new MutationObserver(scan).observe(post, { childList: true, subtree: true, attributes: true });
  if (window.ResizeObserver) new ResizeObserver(size).observe(post);
  scan();
  var script = document.createElement("script");
  script.async = true;
  script.src = "${INSTAGRAM_EMBED_SCRIPT}";
  script.onload = function () { if (window.instgrm) window.instgrm.Embeds.process(); };
  document.body.appendChild(script);
})();`;

// Le script injecté dans le cadre d'Instagram (lot 4c). Il tourne dans TOUS
// les cadres de la vue web d'Instagram (react-native-webview,
// injectedJavaScriptForMainFrameOnly à faux), notre page hôte comprise : il
// ne fait RIEN et n'envoie RIEN hors d'une page d'intégration
// https://www.instagram.com/…/embed…, placée dans un cadre dont le parent a
// l'origine de notre page hôte (location.ancestorOrigins ; sans elle : rien),
// et une seule fois. Il ne lit que la vidéo (temps, durée, état, son, taille)
// et le nom du compte affiché dans l'en-tête ; il n'écrit qu'à notre page hôte
// (postMessage, origine exacte). Il ne lance jamais la lecture de lui-même :
// seulement sur la commande « play », ou sur un toucher du membre quand la
// lecture a été refusée (sans ce toucher, « Touchez la vidéo pour la lancer »
// serait une impasse : le bouclier recouvre les commandes d'Instagram). Il ne
// simule aucun toucher. Tout est sous try/catch ; aucun élément n'est supposé
// exister. « adopt » : styles posés un par un (setProperty, « important »,
// jamais de balise <style>) ; toute la page cachée (visibility), sauf la vidéo
// en plein cadre (object-fit: contain : l'image entière, sans coupe) et un
// bouclier transparent qui prend les touchers (→ « tap ») ; la vidéo en pause,
// là où elle est ; si la vidéo ne couvre pas le cadre, pas d'« adopted » (l'app
// revient à la carte). Retours du build 5 : page d'Instagram chargée et toujours
// AUCUNE balise <video> environ 2 s plus tard (reel qu'Instagram ne laisse lire
// que chez lui : « Regarder sur Instagram ») → « error » / « no_video », une
// seule fois ; l'app n'attend plus les 6 s. Écrit en String.raw : les barres
// obliques inversées des expressions régulières restent telles quelles.
const INSTAGRAM_FRAME_SCRIPT = String.raw`(function () {
  try {
    var HOST = __HOST_ORIGIN__;
    var IG = "https://www.instagram.com";
    var MARK = "x-ig-frame";
    var PATH = /^\/(?:[A-Za-z0-9._]{1,30}\/)?(?:p|reel|reels|tv)\/[A-Za-z0-9_-]{5,64}\/embed(?:\/captioned)?\/?$/;
    if (window.top === window || window.__igFrameAdopter) return;
    if (location.origin !== IG || !PATH.test(location.pathname)) return;
    var ancestors = location.ancestorOrigins;
    if (!ancestors || ancestors.length < 1 || ancestors[0] !== HOST) return;
    window.__igFrameAdopter = true;
    var host = window.parent;
    var video = null;
    var found = false;
    var adopted = false;
    var wantPlay = false;
    var rejected = false;
    var lastSent = 0;
    var tries = 0;
    var observer = null;
    var watcher = null;
    var lostTimer = null;
    var noVideoSent = false;
    var NO_VIDEO_MS = 2000;
    var send = function (type, value) {
      try {
        var message = {};
        message[MARK] = 1;
        message.type = type;
        message.value = value === undefined ? null : value;
        host.postMessage(message, HOST);
      } catch (error) {}
    };
    var finite = function (value) { return typeof value === "number" && isFinite(value); };
    var css = function (element, styles) {
      for (var name in styles) if (Object.prototype.hasOwnProperty.call(styles, name)) element.style.setProperty(name, styles[name], "important");
    };
    var largest = function () {
      var list = document.getElementsByTagName("video");
      var best = null;
      var bestArea = -1;
      for (var i = 0; i < list.length; i += 1) {
        var rect = list[i].getBoundingClientRect();
        var area = rect.width * rect.height;
        if (area > bestArea) { best = list[i]; bestArea = area; }
      }
      return best;
    };
    var readAuthor = function () {
      var links = document.getElementsByTagName("a");
      for (var i = 0; i < links.length && i < 60; i += 1) {
        try {
          var url = new URL(links[i].href);
          var match = /^\/([A-Za-z0-9._]{1,30})\/?$/.exec(url.pathname);
          var text = String(links[i].textContent || "").trim();
          if (url.origin === IG && match && text === match[1]) return text;
        } catch (error) {}
      }
      return null;
    };
    var stopLooking = function () {
      try { if (observer) observer.disconnect(); } catch (error) {}
      if (watcher !== null) clearInterval(watcher);
      observer = null;
      watcher = null;
    };
    var look = function () {
      try {
        if (found) return;
        var candidate = largest();
        if (!candidate) return;
        if (candidate.readyState < 1 && candidate.preload === "none") candidate.preload = "metadata";
        if (!(finite(candidate.duration) && candidate.duration > 0 && candidate.videoWidth > 0 && candidate.videoHeight > 0)) {
          candidate.addEventListener("loadedmetadata", look);
          return;
        }
        found = true;
        video = candidate;
        stopLooking();
        send("found", { duration: candidate.duration, width: candidate.videoWidth, height: candidate.videoHeight });
        var author = readAuthor();
        if (author) send("author", author);
      } catch (error) {}
    };
    var checkNoVideo = function () {
      try {
        if (found || noVideoSent) return;
        if (document.getElementsByTagName("video").length > 0) return;
        noVideoSent = true;
        send("error", "no_video");
      } catch (error) {}
    };
    var armNoVideo = function () {
      try { setTimeout(checkNoVideo, NO_VIDEO_MS); } catch (error) {}
    };
    var sendTime = function (force) {
      var now = Date.now();
      if (!force && now - lastSent < 100) return;
      if (!(finite(video.currentTime) && finite(video.duration) && video.duration > 0)) return;
      lastSent = now;
      send("time", { currentTime: video.currentTime, duration: video.duration });
    };
    var onEvent = function (event) {
      try {
        var type = event.type;
        if (type === "play" || type === "playing") {
          // Instagram qui relance la vidéo de lui-même : elle ne joue que sur notre commande.
          if (!wantPlay) return video.pause();
          send("state", "playing");
        } else if (type === "pause") send("state", "paused");
        else if (type === "waiting") send("state", "buffering");
        else if (type === "ended") {
          wantPlay = false;
          send("state", "ended");
          sendTime(true);
        } else if (type === "volumechange") send("muted", Boolean(video.muted));
        else if (type === "seeked" || type === "durationchange") sendTime(true);
        else if (type === "timeupdate") sendTime(false);
      } catch (error) {}
    };
    var refused = function (error, retried) {
      if (error && error.name === "AbortError") return;
      if (!wantPlay) return;
      // Lecture refusée : le son coupé, puis un second essai ; refusée encore : la vidéo reste en pause.
      if (!retried && !video.muted) {
        video.muted = true;
        return attempt(true);
      }
      wantPlay = false;
      rejected = true;
      send("error", "play_rejected");
    };
    var attempt = function (retried) {
      var result;
      try {
        result = video.play();
      } catch (error) {
        return refused(error, retried);
      }
      if (result && typeof result.then === "function") result.then(null, function (error) { refused(error, retried); });
    };
    var onTap = function (event) {
      try {
        event.preventDefault();
        event.stopPropagation();
      } catch (error) {}
      // Après un refus : le toucher du membre lance la vidéo (son coupé) ; sinon l'app décide (lecture/pause).
      if (rejected) {
        rejected = false;
        wantPlay = true;
        return attempt(true);
      }
      send("tap", null);
    };
    var covers = function () {
      var rect = video.getBoundingClientRect();
      return window.innerWidth > 0 && window.innerHeight > 0 && rect.width >= window.innerWidth * 0.9 && rect.height >= window.innerHeight * 0.9;
    };
    var checkLost = function () {
      try {
        if (video.isConnected === false || !document.documentElement.contains(video)) {
          clearInterval(lostTimer);
          send("error", "video_lost");
        }
      } catch (error) {}
    };
    var adopt = function () {
      if (adopted || !video) return;
      var root = document.documentElement;
      var body = document.body || root;
      css(root, { visibility: "hidden", background: "#000", overflow: "hidden", margin: "0", padding: "0" });
      if (body !== root) css(body, { background: "#000", overflow: "hidden", margin: "0", padding: "0" });
      css(video, { visibility: "visible", position: "fixed", top: "0", left: "0", right: "0", bottom: "0", width: "100%", height: "100%", "max-width": "none", "max-height": "none", "min-width": "0", "min-height": "0", margin: "0", padding: "0", border: "0", transform: "none", opacity: "1", display: "block", "object-fit": "contain", background: "#000", "z-index": "2147483646" });
      if (!covers()) {
        for (var node = video.parentElement; node && node !== root; node = node.parentElement) css(node, { transform: "none", filter: "none", perspective: "none", contain: "none", "will-change": "auto" });
        if (!covers()) return;
      }
      var shield = document.createElement("div");
      css(shield, { visibility: "visible", position: "fixed", top: "0", left: "0", right: "0", bottom: "0", background: "transparent", cursor: "pointer", "z-index": "2147483647" });
      shield.addEventListener("click", onTap, true);
      body.appendChild(shield);
      try { video.playsInline = true; } catch (error) {}
      video.setAttribute("playsinline", "");
      video.setAttribute("webkit-playsinline", "");
      video.controls = false;
      video.removeAttribute("controls");
      video.loop = false;
      video.removeAttribute("loop");
      video.preload = "auto";
      wantPlay = false;
      video.pause();
      var events = ["play", "playing", "pause", "waiting", "ended", "timeupdate", "seeked", "volumechange", "durationchange"];
      for (var i = 0; i < events.length; i += 1) video.addEventListener(events[i], onEvent);
      adopted = true;
      send("adopted", { paused: true, currentTime: finite(video.currentTime) && video.currentTime >= 0 ? video.currentTime : 0 });
      send("muted", Boolean(video.muted));
      lostTimer = setInterval(checkLost, 500);
    };
    window.addEventListener("message", function (event) {
      try {
        if (event.source !== host || event.origin !== HOST) return;
        var data = event.data;
        if (!data || typeof data !== "object" || data[MARK] !== 1) return;
        if (data.type === "adopt") return adopt();
        if (!adopted) return;
        if (data.type === "play") {
          wantPlay = true;
          rejected = false;
          attempt(false);
        } else if (data.type === "pause") {
          wantPlay = false;
          video.pause();
        } else if (data.type === "seek") {
          if (finite(data.value)) video.currentTime = Math.max(0, finite(video.duration) ? Math.min(data.value, video.duration) : data.value);
        } else if (data.type === "mute") video.muted = true;
        else if (data.type === "unmute") video.muted = false;
      } catch (error) {}
    });
    send("hello", { v: 1 });
    look();
    if (window.MutationObserver) {
      observer = new window.MutationObserver(look);
      observer.observe(document.documentElement, { childList: true, subtree: true });
    }
    watcher = setInterval(function () {
      tries += 1;
      look();
      if (tries >= 60) stopLooking();
    }, 300);
    if (document.readyState === "complete") armNoVideo();
    else window.addEventListener("load", armNoVideo);
  } catch (error) {}
})();`;

/** Origine admise pour la page hôte écrite dans le script : « https://hôte » (ou http, en développement). */
const HOST_ORIGIN_SHAPE = /^https?:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?$/;

/** L'origine de notre page hôte a-t-elle la forme admise dans un script injecté (lib/instagram-frame-script.ts aussi) ? */
export function isHostOrigin(origin: string): boolean {
  return HOST_ORIGIN_SHAPE.test(origin);
}

/** Origine de la page hôte (playerBaseUrl, lib/player-link.ts) ; null si l'adresse est illisible. */
export function hostOrigin(baseUrl: string): string | null {
  try {
    return new URL(baseUrl).origin;
  } catch {
    return null;
  }
}

/** Le script injecté dans le cadre d'Instagram, avec l'origine de notre page hôte (seul destinataire de ses
 * messages et seul expéditeur admis de ses commandes). null : origine illisible → pas de script, la carte figée. */
export function instagramFrameScript(origin: string | null): string | null {
  if (!origin || !isHostOrigin(origin)) return null;
  return INSTAGRAM_FRAME_SCRIPT.replace("__HOST_ORIGIN__", JSON.stringify(origin));
}

// Empreintes SHA-256 des deux relais ci-dessus (le script injecté dans le cadre
// d'Instagram n'est pas dans la page : la vue web le donne elle-même). À recalculer à chaque
// modification d'un script : tests/player-host-page.test.ts compare et donne
// la bonne valeur.
export const TIKTOK_RELAY_SHA256 = "vJD2hpRbjO/FmYQooHOSC0XnW+3eLhaAp4gaj6CbjAA=";
export const INSTAGRAM_RELAY_SHA256 = "pImDI2X78gU0m/ralKJCO3GUxdOdvkpC3V8mfoLdFD8=";

// Règles communes : aucun attribut onerror/onload, aucun lien javascript:,
// aucun plugin, aucun <base>, aucun formulaire.
const COMMON_CSP = ["script-src-attr 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'"];

/** TikTok : seul le relais s'exécute ; un seul cadre admis, le lecteur officiel. */
export const TIKTOK_PAGE_CSP = [`script-src 'sha256-${TIKTOK_RELAY_SHA256}'`, ...COMMON_CSP, `frame-src ${TIKTOK_ORIGIN}`].join("; ");

/** Instagram : le relais et embed.js (cette adresse exacte, sans « strict-dynamic » :
 * aucun autre script ne peut s'ajouter) ; cadres d'Instagram seulement. */
export const INSTAGRAM_PAGE_CSP = [
  `script-src 'sha256-${INSTAGRAM_RELAY_SHA256}' ${INSTAGRAM_EMBED_SCRIPT}`,
  ...COMMON_CSP,
  "frame-src https://www.instagram.com https://instagram.com",
].join("; ");

// Règle écrite telle quelle dans l'attribut : texte fixe, sans guillemet ni chevron (vérifié par le test).
const head = (csp: string) =>
  `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">`;

/** Build 9 : le lecteur rendu plus grand puis réduit à l'écran (colonne, en-tête et logo de TikTok plus petits, tous
 * visibles). Bornes admises de la réduction ; hors bornes (ou 1) : aucune règle ajoutée. */
const TIKTOK_SCALE_MIN = 0.25;

/** La règle CSS de la réduction (`scale` 0,5 : le cadre fait 200 % × 200 %, puis il est réduit de moitié depuis son
 * coin) ; "" sans réduction. CSS seulement : ni le relais, ni son empreinte, ni la règle de sécurité ne changent. */
export function tiktokScaleRule(scale: number | undefined): string {
  if (scale === undefined || !Number.isFinite(scale) || scale < TIKTOK_SCALE_MIN || scale >= 1) return "";
  const size = `${Math.round((100 / scale) * 1000) / 1000}%`;
  return `#player{width:${size};height:${size};transform:scale(${scale});transform-origin:0 0}`;
}

/** TikTok : le lecteur officiel en plein cadre, construit depuis l'identifiant seul ; `params` : ses
 * réglages (lib/player-link.ts, commandes cachées par défaut). Coins arrondis à 14 px (retours du build 3),
 * en CSS seulement, en plus du cadre natif arrondi : la règle de sécurité n'a pas de style-src et les
 * empreintes des scripts ne changent pas. Build 9 : `scale` (facultatif, lib/official-layout.ts
 * TIKTOK_PLAYER_SCALE) ajoute seulement la règle de tiktokScaleRule ; sans lui, la page est identique,
 * octet pour octet, à celle du build 6 (qui l'utilise toujours). null : identifiant refusé. */
export function tiktokHostPage(videoId: string, title: string, params?: string, scale?: number): string | null {
  const src = tiktokPlayerUrl(videoId, params);
  if (!src) return null;
  return `${head(TIKTOK_PAGE_CSP)}<style>html,body{margin:0;height:100%;background:#000;overflow:hidden;border-radius:14px}#player{position:absolute;top:0;left:0;width:100%;height:100%;border:0;border-radius:14px}${tiktokScaleRule(scale)}</style></head><body><iframe id="player" src="${escapeHtmlAttribute(src)}" allow="autoplay; encrypted-media" title="${escapeHtmlAttribute(title)}"></iframe><script>${TIKTOK_RELAY}</script></body></html>`;
}

// ---- Code d'intégration Instagram : vérifié avant d'être écrit ----

const EMBED_MAX_LENGTH = 30_000;
/** Balises refusées partout dans le code d'intégration (même dans un SVG). */
const FORBIDDEN_TAG =
  /<\s*\/?\s*(?:script|iframe|frame|frameset|object|embed|applet|link|meta|base|form|input|button|textarea|select|option|style|template|noscript|foreignobject|use|animate|animatemotion|animatetransform|set|handler|portal|math|image)\b/i;
/** Attribut d'événement (onload, onerror…) ou cadre en ligne. */
const EVENT_ATTRIBUTE = /[\s"'/;]on[a-z]+\s*=|\ssrcdoc\s*=/i;
/** Valeur d'attribut qui est une adresse exécutant ou contenant du code. */
const DANGEROUS_URL = /^(?:javascript|vbscript|data|blob|file):/i;
const ATTRIBUTE_VALUE = /=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+))/g;
const OPENING = /^<blockquote\s[^>]*\bclass\s*=\s*"[^"]*\binstagram-media\b[^"]*"[^>]*>/i;
const PERMALINK = /\bdata-instgrm-permalink\s*=\s*"https:\/\/www\.instagram\.com\/(?:[A-Za-z0-9._]{1,30}\/)?(?:p|reel|reels|tv)\/[A-Za-z0-9_-]{5,64}\/?[^"]*"/i;

/** Valeurs d'attributs décodées (entités numériques et nommées utiles,
 * blancs retirés) : « &#106;avascript: » ou « java&Tab;script: » sont lus
 * comme le navigateur les lirait. */
function decodedForCheck(html: string): string {
  return html
    .replace(/&#x([0-9a-f]+);?/gi, (_match, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16) || 32))
    .replace(/&#(\d+);?/g, (_match, decimal: string) => String.fromCodePoint(Number(decimal) || 32))
    .replace(/&colon;/gi, ":")
    .replace(/&(?:tab|newline);/gi, "")
    .replace(/[\u0000- ]+/g, "");
}

function hasDangerousUrl(markup: string): boolean {
  for (const match of markup.matchAll(ATTRIBUTE_VALUE)) {
    if (DANGEROUS_URL.test(decodedForCheck(match[1] ?? match[2] ?? match[3] ?? ""))) return true;
  }
  return false;
}

/** Le code d'intégration rendu par le serveur, tel qu'il sera écrit dans la
 * page ; null s'il n'a pas la forme officielle attendue : un seul blockquote
 * « instagram-media » qui porte l'adresse d'une publication Instagram, sans
 * aucun script (le seul admis, embed.js, est ajouté par la page elle-même),
 * sans cadre, attribut d'événement, adresse javascript:/data: ni balise
 * active. Refusé : l'app montre l'écran de secours. */
export function sanitizeInstagramEmbed(html: unknown): string | null {
  if (typeof html !== "string") return null;
  const markup = html.trim();
  if (markup.length === 0 || markup.length > EMBED_MAX_LENGTH) return null;
  const opening = OPENING.exec(markup);
  if (!opening || !PERMALINK.test(opening[0]) || !/<\/blockquote>$/i.test(markup)) return null;
  if (FORBIDDEN_TAG.test(markup) || EVENT_ATTRIBUTE.test(markup)) return null;
  if (hasDangerousUrl(markup)) return null;
  return markup;
}

/** Instagram : le code officiel vérifié, puis embed.js et instgrm.Embeds.process(). Coins arrondis
 * (retours du build 3) par le cadre natif ; ici `border-radius`. Lot 4c : `overflow:hidden` (la carte ne
 * défile plus, la vue web non plus) ; classe « adopted » posée par le relais quand le script a adopté la
 * vidéo : page noire, le cadre d'Instagram étiré sur toute la page (règles « !important » : elles passent
 * devant les tailles qu'embed.js écrit sur le cadre). Build 9 : `min-width:0` sur la carte et son cadre dans
 * TOUS les modes (le code de Meta écrit `min-width:326px` ; à 320 pt, la carte n'a que 288 pt et serait coupée
 * à droite, logo compris). null : code refusé (écran de secours). */
export function instagramHostPage(embedHtml: unknown, title: string): string | null {
  const markup = sanitizeInstagramEmbed(embedHtml);
  if (!markup) return null;
  return `${head(INSTAGRAM_PAGE_CSP)}<style>${INSTAGRAM_PAGE_STYLE}</style></head><body><div id="post" role="region" aria-label="${escapeHtmlAttribute(title)}">${markup}</div><script>${INSTAGRAM_RELAY}</script></body></html>`;
}

/** CSS de la page Instagram (carte, puis vidéo adoptée). Build 10 (enregistrement d'écran du fondateur du 13 décembre
 * 2026) : une fois adoptée, le cadre de la carte prend le fond sombre du lecteur (#1E1C1A, `IG_PILOT_SETTINGS.background`)
 * à la place du blanc qu'Instagram lui pose (`background-color: white`), qui se voyait autour des photos sur l'iPhone. */
export const INSTAGRAM_PAGE_STYLE =
  "html,body{margin:0;background:#fff;border-radius:14px;overflow:hidden}#post{display:flex;justify-content:center}" +
  "#post .instagram-media,#post iframe{min-width:0!important}" +
  "html.adopted,html.adopted body{background:#1E1C1A;height:100%}" +
  "html.adopted #post iframe{position:fixed!important;top:0!important;left:0!important;width:100%!important;height:100%!important;min-width:0!important;max-width:none!important;min-height:0!important;max-height:none!important;margin:0!important;border:0!important;border-radius:0!important;box-shadow:none!important;background:#1E1C1A!important}";
