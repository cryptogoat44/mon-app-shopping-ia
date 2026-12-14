import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  HOST_MESSAGE_SOURCE,
  INSTAGRAM_EMBED_SCRIPT,
  INSTAGRAM_PAGE_CSP,
  INSTAGRAM_RELAY,
  INSTAGRAM_RELAY_SHA256,
  TIKTOK_PAGE_CSP,
  TIKTOK_RELAY,
  TIKTOK_RELAY_SHA256,
  escapeHtmlAttribute,
  instagramHostPage,
  sanitizeInstagramEmbed,
  tiktokHostPage,
  tiktokScaleRule,
} from "../src/lib/player-host-page";
import { TIKTOK_OFFICIAL_PARAMS, TIKTOK_PLAYER_PARAMS, TIKTOK_PLAYER_PARAMS_NATIVE } from "../src/lib/player-link";
import { radius } from "../src/theme/tokens";
import { IG_PILOT_SETTINGS } from "../src/lib/instagram-frame-script";

// Mission « liens vidéo » : les pages hôtes sont écrites par l'app, n'affichent
// rien d'elles-mêmes, ne touchent jamais au lecteur officiel et ne font que
// relayer ses messages. TikTok : le lecteur construit depuis l'identifiant
// seul. Instagram : le code d'intégration du serveur, vérifié, puis embed.js
// (le seul script tiers admis).
const ID = "6718335390845095173";
const PERMALINK = "https://www.instagram.com/reel/CWqAgUZgCku/?utm_source=ig_embed&amp;utm_campaign=loading";
/** Forme du code renvoyé par l'oEmbed de Meta (omitscript=true), abrégée. */
const OFFICIAL = `<blockquote class="instagram-media" data-instgrm-captioned data-instgrm-permalink="${PERMALINK}" data-instgrm-version="14" style=" background:#FFF; border:0; margin: 1px; max-width:540px;"><div style="padding:16px;"> <a href="${PERMALINK}" style=" background:#FFFFFF; text-decoration:none;" target="_blank"> <div style=" display: flex;"><svg width="50px" height="50px" viewBox="0 0 60 60" version="1.1" xmlns="https://www.w3.org/2000/svg" xmlns:xlink="https://www.w3.org/1999/xlink"><g stroke="none" fill="none"><path d="M556.869,30.41 C554.814,30.41"></path></g></svg></div></a><p style=" margin:8px 0 0 0;"><a href="${PERMALINK}" style=" color:#c9c8cd;" target="_blank">Une publication partagée par Big data: la mode (@mode.fr)</a></p></div></blockquote>`;

const visibleText = (html: string) =>
  html
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<style[\s\S]*?<\/style>/g, "")
    .replace(/<[^>]+>/g, "")
    .trim();
const inlineScripts = (page: string) => [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1] ?? "");
const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("base64");
const tiktokPage = () => tiktokHostPage(ID, "Vidéo TikTok")!;
const instagramPage = () => instagramHostPage(OFFICIAL, "Vidéo Instagram")!;
const directive = (csp: string, name: string) => csp.split("; ").find((d) => d.startsWith(`${name} `));

describe("page hôte TikTok : le lecteur officiel, depuis l'identifiant seul", () => {
  it("cadre https://www.tiktok.com/player/v1/{id}, lecture automatique, aucun texte visible", () => {
    const page = tiktokPage();
    // Retours du build 3 : commandes de TikTok cachées (les « & » échappés dans l'attribut).
    expect(page).toContain(`<iframe id="player" src="https://www.tiktok.com/player/v1/${ID}?autoplay=1&amp;controls=0&amp;progress_bar=0&amp;rel=0"`);
    expect(page).toContain('title="Vidéo TikTok"');
    expect(page).toContain('allow="autoplay; encrypted-media"');
    expect(visibleText(page)).toBe("");
  });

  it("retours du build 3 : coins arrondis à 14 px en CSS ; repli sur les commandes de TikTok par le 3e paramètre", () => {
    expect(tiktokPage()).toContain("html,body{margin:0;height:100%;background:#000;overflow:hidden;border-radius:14px}");
    expect(tiktokPage()).toMatch(/#player\{[^}]*border-radius:14px\}/);
    expect(instagramPage()).toContain("html,body{margin:0;background:#fff;border-radius:14px;overflow:hidden}");
    // Assemblage : le CSS garde son 14px écrit en clair, mais il doit valoir le jeton radius.piece (tokens.ts).
    const cssRadii = [...`${tiktokPage()}${instagramPage()}`.matchAll(/border-radius:(\d+)px/g)].map((m) => Number(m[1]));
    expect(cssRadii.length).toBe(3);
    for (const px of cssRadii) expect(px).toBe(radius.piece);
    // Lot 4c : la carte d'Instagram ne défile plus (la vue web non plus, lot 4b) ; refusé : une page Instagram qui défile.
    expect(instagramPage()).toMatch(/html,body\{[^}]*overflow:hidden/);
    expect(instagramPage()).not.toMatch(/overflow:(?:auto|scroll)/);
    expect(tiktokHostPage(ID, "t", TIKTOK_PLAYER_PARAMS_NATIVE)).toContain(`src="https://www.tiktok.com/player/v1/${ID}?autoplay=1"`);
    // Le CSS ne change ni le relais, ni ses empreintes, ni la règle de sécurité.
    expect(sha256(TIKTOK_RELAY)).toBe(TIKTOK_RELAY_SHA256);
  });

  it("identifiant qui n'est pas fait de chiffres : aucune page (écran de secours)", () => {
    for (const id of [`${ID}"><img src=x onerror=alert(1)>`, "abc12345678", "12345 ", "", "12345", `${ID}${ID}`, "../player/v1/1", "1".repeat(26)]) {
      expect(tiktokHostPage(id, "t")).toBeNull();
    }
  });

  it("titre de l'app échappé", () => {
    expect(escapeHtmlAttribute(`a"<b>&'`)).toBe("a&quot;&lt;b&gt;&amp;&#39;");
    expect(tiktokHostPage(ID, 'a"><img onerror=x>')).toContain('title="a&quot;&gt;&lt;img onerror=x&gt;"');
  });

  it("aucun autre script que le relais, aucun attribut d'événement", () => {
    const page = tiktokPage();
    expect(inlineScripts(page)).toEqual([TIKTOK_RELAY]);
    expect(page.match(/<script/g)).toHaveLength(1);
    expect(page.replace(/<script>[\s\S]*?<\/script>/g, "")).not.toMatch(/\son[a-z]+\s*=/i);
  });
});

describe("relais TikTok : messages au format x-tiktok-player, origine vérifiée", () => {
  // Le script de relais exécuté avec une fausse page : un cadre, le pont vers l'app.
  function runRelay() {
    const toApp: string[] = [];
    const toPlayer: unknown[][] = [];
    const contentWindow = { postMessage: (...args: unknown[]) => toPlayer.push(args) };
    let listener: ((event: { source: unknown; origin: string; data: unknown }) => void) | null = null;
    const fakeWindow = {
      ReactNativeWebView: { postMessage: (message: string) => toApp.push(message) },
      addEventListener: (_type: string, fn: typeof listener) => {
        listener = fn;
      },
    };
    const fakeDocument = { getElementById: () => ({ contentWindow }) };
    new Function("window", "document", TIKTOK_RELAY)(fakeWindow, fakeDocument);
    return { toApp, toPlayer, contentWindow, dispatch: (event: { source: unknown; origin: string; data: unknown }) => listener?.(event) };
  }
  const fromPlayer = (type: string, value?: unknown) => ({ "x-tiktok-player": true, type, ...(value === undefined ? {} : { value }) });

  it("événements du lecteur (onPlayerReady, onStateChange, onCurrentTime, onPlayerError) relayés à l'app, marqués", () => {
    const relay = runRelay();
    relay.dispatch({ source: relay.contentWindow, origin: "https://www.tiktok.com", data: fromPlayer("onPlayerReady") });
    relay.dispatch({ source: relay.contentWindow, origin: "https://www.tiktok.com", data: fromPlayer("onStateChange", 1) });
    relay.dispatch({ source: relay.contentWindow, origin: "https://www.tiktok.com", data: fromPlayer("onCurrentTime", { currentTime: 3.7, duration: 12 }) });
    relay.dispatch({ source: relay.contentWindow, origin: "https://www.tiktok.com", data: fromPlayer("onPlayerError", { errorCode: 1001, errorType: "invalid" }) });
    expect(relay.toApp.map((message) => JSON.parse(message))).toEqual([
      { kind: "tiktok", type: "onPlayerReady", value: null, origin: "https://www.tiktok.com", source: HOST_MESSAGE_SOURCE },
      { kind: "tiktok", type: "onStateChange", value: 1, origin: "https://www.tiktok.com", source: HOST_MESSAGE_SOURCE },
      { kind: "tiktok", type: "onCurrentTime", value: { currentTime: 3.7, duration: 12 }, origin: "https://www.tiktok.com", source: HOST_MESSAGE_SOURCE },
      { kind: "tiktok", type: "onPlayerError", value: { errorCode: 1001, errorType: "invalid" }, origin: "https://www.tiktok.com", source: HOST_MESSAGE_SOURCE },
    ]);
  });

  it("message d'une autre origine, d'un autre cadre, ou sans la marque x-tiktok-player : ignoré", () => {
    const relay = runRelay();
    for (const origin of ["https://evil.example", "https://tiktok.com", "https://www.tiktok.com.evil.example", "null", ""]) {
      relay.dispatch({ source: relay.contentWindow, origin, data: fromPlayer("onPlayerReady") });
    }
    relay.dispatch({ source: { postMessage: () => {} }, origin: "https://www.tiktok.com", data: fromPlayer("onPlayerReady") });
    relay.dispatch({ source: relay.contentWindow, origin: "https://www.tiktok.com", data: { type: "onPlayerReady" } });
    expect(relay.toApp).toEqual([]);
    expect(relay.toPlayer).toEqual([]);
  });

  it("commandes de l'app (play, pause, seekTo, mute, unMute) : { type, value, x-tiktok-player } à la seule origine du lecteur", () => {
    const relay = runRelay();
    for (const type of ["play", "pause", "mute", "unMute"]) relay.dispatch({ source: null, origin: "", data: JSON.stringify({ type }) });
    relay.dispatch({ source: null, origin: "", data: JSON.stringify({ type: "seekTo", value: 3 }) });
    relay.dispatch({ source: null, origin: "", data: JSON.stringify({ type: "eval" }) });
    relay.dispatch({ source: null, origin: "", data: "pas du JSON" });
    expect(relay.toPlayer).toEqual([
      [{ "x-tiktok-player": true, type: "play" }, "https://www.tiktok.com"],
      [{ "x-tiktok-player": true, type: "pause" }, "https://www.tiktok.com"],
      [{ "x-tiktok-player": true, type: "mute" }, "https://www.tiktok.com"],
      [{ "x-tiktok-player": true, type: "unMute" }, "https://www.tiktok.com"],
      [{ "x-tiktok-player": true, type: "seekTo", value: 3 }, "https://www.tiktok.com"],
    ]);
    expect(TIKTOK_RELAY).not.toContain('"*"');
  });

  it("build 9 — permis : navigateTo avec un entier de 0 à 99, relayé à la seule origine du lecteur", () => {
    const relay = runRelay();
    for (const value of [0, 3, 99]) relay.dispatch({ source: null, origin: "", data: JSON.stringify({ type: "navigateTo", value }) });
    expect(relay.toPlayer).toEqual([
      [{ "x-tiktok-player": true, type: "navigateTo", value: 0 }, "https://www.tiktok.com"],
      [{ "x-tiktok-player": true, type: "navigateTo", value: 3 }, "https://www.tiktok.com"],
      [{ "x-tiktok-player": true, type: "navigateTo", value: 99 }, "https://www.tiktok.com"],
    ]);
  });

  it("build 9 — refusé : navigateTo sans entier de 0 à 99 (−1, 1,5, 100, « 3 », rien) : rien n'est envoyé", () => {
    const relay = runRelay();
    for (const value of [-1, 1.5, 100, "3", null, true]) relay.dispatch({ source: null, origin: "", data: JSON.stringify({ type: "navigateTo", value }) });
    relay.dispatch({ source: null, origin: "", data: JSON.stringify({ type: "navigateTo" }) });
    expect(relay.toPlayer).toEqual([]);
  });

  it("build 9 — onImageChange du lecteur est relayé à l'app comme les autres événements", () => {
    const relay = runRelay();
    relay.dispatch({ source: relay.contentWindow, origin: "https://www.tiktok.com", data: fromPlayer("onImageChange", 2) });
    expect(relay.toApp.map((message) => JSON.parse(message))).toEqual([{ kind: "tiktok", type: "onImageChange", value: 2, origin: "https://www.tiktok.com", source: HOST_MESSAGE_SOURCE }]);
  });
});

describe("build 9 : la page TikTok du lecteur officiel piloté (paramètres, échelle)", () => {
  /** La page du build 6, telle qu'elle était écrite avant ce lot (règle de style comprise). */
  const BUILD_6_STYLE = "<style>html,body{margin:0;height:100%;background:#000;overflow:hidden;border-radius:14px}#player{position:absolute;top:0;left:0;width:100%;height:100%;border:0;border-radius:14px}</style>";

  it("sans échelle, la page est identique à celle d'avant (le build 6 l'utilise) ; une échelle de 1 ne change rien", () => {
    const page = tiktokPage();
    expect(page).toContain(BUILD_6_STYLE);
    expect(tiktokHostPage(ID, "Vidéo TikTok", undefined, undefined)).toBe(page);
    expect(tiktokHostPage(ID, "Vidéo TikTok", TIKTOK_PLAYER_PARAMS, 1)).toBe(page);
  });

  it("échelle 0,5 : une seule règle CSS ajoutée (200 % puis réduit de moitié, depuis le coin) ; règle de sécurité et empreinte inchangées", () => {
    const page = tiktokPage();
    const scaled = tiktokHostPage(ID, "Vidéo TikTok", undefined, 0.5)!;
    const rule = "#player{width:200%;height:200%;transform:scale(0.5);transform-origin:0 0}";
    expect(tiktokScaleRule(0.5)).toBe(rule);
    expect(scaled).toBe(page.replace("</style>", `${rule}</style>`));
    expect(scaled.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)?.[1]).toBe(TIKTOK_PAGE_CSP);
    expect(inlineScripts(scaled)).toEqual([TIKTOK_RELAY]);
    expect(sha256(TIKTOK_RELAY)).toBe(TIKTOK_RELAY_SHA256);
    // Hors bornes : aucune règle.
    for (const value of [0, -1, 0.1, 1, 2, Number.NaN]) expect(tiktokScaleRule(value), String(value)).toBe("");
  });

  it("les paramètres du lecteur piloté : toutes les commandes et tous les textes de TikTok cachés, la lecture automatique gardée", () => {
    expect(TIKTOK_OFFICIAL_PARAMS).toBe(
      "autoplay=1&controls=0&progress_bar=0&play_button=0&timestamp=0&volume_control=0&fullscreen_button=0&closed_caption=0&description=0&music_info=0&native_context_menu=0&rel=0&loop=0"
    );
    // Les réglages du build 6 et son repli ne changent pas.
    expect(TIKTOK_PLAYER_PARAMS).toBe("autoplay=1&controls=0&progress_bar=0&rel=0");
    expect(TIKTOK_PLAYER_PARAMS_NATIVE).toBe("autoplay=1");
    expect(tiktokHostPage(ID, "t", TIKTOK_OFFICIAL_PARAMS, 0.5)).toContain(`src="https://www.tiktok.com/player/v1/${ID}?autoplay=1&amp;controls=0&amp;progress_bar=0&amp;play_button=0&amp;`);
  });
});

describe("page hôte Instagram : le code officiel du serveur, vérifié, puis embed.js seulement", () => {
  it("le code est écrit tel quel dans la page, puis le relais ajoute https://www.instagram.com/embed.js", () => {
    const page = instagramPage();
    expect(page).toContain(OFFICIAL);
    expect(INSTAGRAM_EMBED_SCRIPT).toBe("https://www.instagram.com/embed.js");
    expect(INSTAGRAM_RELAY).toContain('script.src = "https://www.instagram.com/embed.js"');
    expect(INSTAGRAM_RELAY).toContain("window.instgrm.Embeds.process()");
    expect(inlineScripts(page)).toEqual([INSTAGRAM_RELAY]);
    expect(page.match(/<script/g)).toHaveLength(1);
    // Aucune autre adresse dans le relais : l'origine d'Instagram (lot 4c : seul cadre qui parle, seule cible des commandes) et embed.js.
    expect([...INSTAGRAM_RELAY.matchAll(/https:\/\/[^"\s]+/g)].map((match) => match[0])).toEqual(["https://www.instagram.com", "https://www.instagram.com/embed.js"]);
  });

  it("code d'intégration refusé (null : écran de secours) sans le blockquote « instagram-media » ni l'adresse d'une publication Instagram", () => {
    for (const html of [
      "",
      null,
      42,
      "<div>rien</div>",
      '<blockquote class="tiktok-embed" data-instgrm-permalink="https://www.instagram.com/reel/CWqAgUZgCku/"></blockquote>',
      '<blockquote class="instagram-media"></blockquote>',
      '<blockquote class="instagram-media" data-instgrm-permalink="https://evil.example/reel/CWqAgUZgCku/"></blockquote>',
      '<blockquote class="instagram-media" data-instgrm-permalink="https://www.instagram.com.evil.example/reel/CWqAgUZgCku/"></blockquote>',
      `<p>avant</p>${OFFICIAL}`,
      `${OFFICIAL}<p>après</p>`,
      `${OFFICIAL.slice(0, -"</blockquote>".length)}`,
      "x".repeat(40_000),
    ]) {
      expect(sanitizeInstagramEmbed(html), String(html).slice(0, 60)).toBeNull();
      expect(instagramHostPage(html, "t")).toBeNull();
    }
  });

  it("code d'intégration refusé s'il contient un autre <script>, un cadre, un attribut d'événement ou une adresse javascript:/data:", () => {
    const inject = (piece: string) => OFFICIAL.replace("<p ", `${piece}<p `);
    for (const piece of [
      '<script src="https://www.instagram.com/embed.js"></script>',
      "<script>window.ReactNativeWebView.postMessage(1)</script>",
      "<SCRIPT>alert(1)</SCRIPT>",
      '<iframe src="https://www.instagram.com/"></iframe>',
      '<iframe srcdoc="<script>parent.ReactNativeWebView.postMessage(1)</script>"></iframe>',
      '<img src=x onerror="alert(1)">',
      "<svg onload=alert(1)></svg>",
      '<a href="javascript:alert(1)">#mode</a>',
      '<a href="  JaVaScRiPt:alert(1)">x</a>',
      '<a href="&#106;avascript:alert(1)">x</a>',
      '<a href="java&Tab;script:alert(1)">x</a>',
      '<a href="data:text/html,<b>x</b>">x</a>',
      '<object data="x"></object>',
      '<embed src="x">',
      '<link rel="stylesheet" href="https://evil.example/x.css">',
      '<meta http-equiv="refresh" content="0;url=https://evil.example">',
      '<base href="https://evil.example/">',
      '<form action="https://evil.example"><input></form>',
      "<style>body{background:url(https://evil.example)}</style>",
      '<svg><use href="#x"></use></svg>',
      '<svg><animate attributeName="href" to="javascript:alert(1)"/></svg>',
      "<svg><foreignObject><div>x</div></foreignObject></svg>",
    ]) {
      expect(sanitizeInstagramEmbed(inject(piece)), piece).toBeNull();
    }
  });

  it("le code officiel passe, légende comprise (« Big data: la mode » n'est pas une adresse data:)", () => {
    expect(sanitizeInstagramEmbed(`  ${OFFICIAL}\n`)).toBe(OFFICIAL);
    expect(visibleText(instagramPage())).toContain("Une publication partagée");
    expect(instagramHostPage(OFFICIAL, 'a"><img onerror=x>')).toContain('aria-label="a&quot;&gt;&lt;img onerror=x&gt;"');
  });

  it("relais Instagram : syntaxe valide, marque de la page hôte, hauteur et chargement du cadre envoyés", () => {
    expect(() => new Function(INSTAGRAM_RELAY)).not.toThrow();
    expect(INSTAGRAM_RELAY).toContain(HOST_MESSAGE_SOURCE);
    expect(INSTAGRAM_RELAY).toContain('type: "size"');
    expect(INSTAGRAM_RELAY).toContain('type: "embedReady"');
  });
});

describe("relais Instagram, lot 4c : le protocole fermé du script injecté (« x-ig-frame »)", () => {
  // Le relais exécuté avec une fausse page : #post et le cadre créé par embed.js, le pont vers l'app.
  function runRelay() {
    const toApp: string[] = [];
    const toFrame: unknown[][] = [];
    const contentWindow = { postMessage: (...args: unknown[]) => toFrame.push(args) };
    const frame = { contentWindow, attributes: {} as Record<string, string>, getAttribute: (name: string) => frame.attributes[name] ?? null, setAttribute: (name: string, value: string) => (frame.attributes[name] = value), addEventListener: () => {} };
    let listener: ((event: { source: unknown; origin: string; data: unknown }) => void) | null = null;
    const root = { className: "" };
    const fakeWindow = {
      ReactNativeWebView: { postMessage: (message: string) => toApp.push(message) },
      addEventListener: (_type: string, fn: typeof listener) => {
        listener = fn;
      },
    };
    const post = { getBoundingClientRect: () => ({ height: 600 }), getElementsByTagName: () => [frame] };
    const fakeDocument = {
      documentElement: root,
      getElementById: () => post,
      createElement: () => ({}),
      body: { appendChild: () => {} },
    };
    class FakeObserver {
      observe() {}
    }
    new Function("window", "document", "MutationObserver", INSTAGRAM_RELAY)(fakeWindow, fakeDocument, FakeObserver);
    toApp.length = 0;
    const dispatch = (event: { source: unknown; origin: string; data: unknown }) => listener?.(event);
    const fromFrame = (type: string, value?: unknown, origin = "https://www.instagram.com", source: unknown = contentWindow) => dispatch({ source, origin, data: { "x-ig-frame": 1, type, ...(value === undefined ? {} : { value }) } });
    const fromApp = (command: unknown) => dispatch({ source: null, origin: "", data: JSON.stringify(command) });
    return { toApp: () => toApp.map((message) => JSON.parse(message)), toFrame, contentWindow, root, dispatch, fromFrame, fromApp };
  }

  it("permis : message de https://www.instagram.com, venu du cadre d'embed.js, marqué, d'un type connu → relayé à l'app ; « adopted » pose la classe", () => {
    const relay = runRelay();
    relay.fromFrame("hello", { v: 1 });
    relay.fromFrame("found", { duration: 14, width: 720, height: 1280 });
    relay.fromFrame("adopted", { paused: true, currentTime: 0 });
    relay.fromFrame("tap");
    expect(relay.toApp()).toEqual([
      { kind: "ig", type: "hello", value: { v: 1 }, source: HOST_MESSAGE_SOURCE },
      { kind: "ig", type: "found", value: { duration: 14, width: 720, height: 1280 }, source: HOST_MESSAGE_SOURCE },
      { kind: "ig", type: "adopted", value: { paused: true, currentTime: 0 }, source: HOST_MESSAGE_SOURCE },
      { kind: "ig", type: "tap", value: null, source: HOST_MESSAGE_SOURCE },
    ]);
    expect(relay.root.className).toBe("adopted");
  });

  it("refusé : autre origine, autre fenêtre, sans la marque, type inconnu → ni relayé, ni classe", () => {
    const relay = runRelay();
    for (const origin of ["https://evil.example", "https://instagram.com", "https://www.instagram.com.evil.example", "null"]) relay.fromFrame("adopted", { paused: true, currentTime: 0 }, origin);
    relay.fromFrame("adopted", { paused: true, currentTime: 0 }, "https://www.instagram.com", { postMessage: () => {} });
    relay.dispatch({ source: relay.contentWindow, origin: "https://www.instagram.com", data: { type: "adopted", value: null } });
    relay.dispatch({ source: relay.contentWindow, origin: "https://www.instagram.com", data: { "x-ig-frame": true, type: "tap" } });
    relay.fromFrame("eval", "x");
    relay.fromFrame("MEASURE", { height: 900 });
    expect(relay.toApp()).toEqual([]);
    expect(relay.root.className).toBe("");
  });

  it("commandes — permis : après « found », liste fermée traduite, à la seule origine d'Instagram ; seek avec un nombre (jamais négatif)", () => {
    const relay = runRelay();
    relay.fromFrame("found", { duration: 14, width: 720, height: 1280 });
    for (const type of ["adopt", "play", "pause", "mute", "unMute"]) relay.fromApp({ type });
    relay.fromApp({ type: "seekTo", value: 7.4 });
    relay.fromApp({ type: "seekTo", value: -2 });
    expect(relay.toFrame).toEqual([
      [{ "x-ig-frame": 1, type: "adopt" }, "https://www.instagram.com"],
      [{ "x-ig-frame": 1, type: "play" }, "https://www.instagram.com"],
      [{ "x-ig-frame": 1, type: "pause" }, "https://www.instagram.com"],
      [{ "x-ig-frame": 1, type: "mute" }, "https://www.instagram.com"],
      [{ "x-ig-frame": 1, type: "unmute" }, "https://www.instagram.com"],
      [{ "x-ig-frame": 1, type: "seek", value: 7.4 }, "https://www.instagram.com"],
      [{ "x-ig-frame": 1, type: "seek", value: 0 }, "https://www.instagram.com"],
    ]);
    expect(INSTAGRAM_RELAY).not.toContain('"*"');
  });

  it("build 9 — permis : les messages du nouveau script (flags, rect, primed, frame, item) relayés tels quels", () => {
    const relay = runRelay();
    relay.fromFrame("hello", { v: 2 });
    relay.fromFrame("flags", { playable: "unknown", reason: "page_changed" });
    relay.fromFrame("rect", { header: 52, x: 14, y: 52, width: 288, height: 511, viewWidth: 316, viewHeight: 563 });
    relay.fromFrame("primed", { time: 0 });
    relay.fromFrame("frame", { time: 3.2, target: 3.2, exact: true, queued: false });
    relay.fromFrame("item", { index: 1, media: "photo" });
    relay.fromFrame("error", "seek_stuck");
    expect(relay.toApp().map((message) => message.type)).toEqual(["hello", "flags", "rect", "primed", "frame", "item", "error"]);
    expect(relay.toApp()[2]).toEqual({ kind: "ig", type: "rect", value: { header: 52, x: 14, y: 52, width: 288, height: 511, viewWidth: 316, viewHeight: 563 }, source: HOST_MESSAGE_SOURCE });
  });

  it("build 9 — commandes permises dès « hello » (photos : pas de « found ») ; adopt avec l'instant d'ouverture ; item avec un numéro entier de 0 à 99", () => {
    const relay = runRelay();
    relay.fromApp({ type: "adopt", value: 2 });
    expect(relay.toFrame).toEqual([]);
    relay.fromFrame("hello", { v: 2 });
    relay.fromApp({ type: "adopt", value: 3.2 });
    relay.fromApp({ type: "adopt", value: -1 });
    relay.fromApp({ type: "adopt" });
    relay.fromApp({ type: "item", value: 0 });
    relay.fromApp({ type: "item", value: 99 });
    expect(relay.toFrame).toEqual([
      [{ "x-ig-frame": 1, type: "adopt", value: 3.2 }, "https://www.instagram.com"],
      [{ "x-ig-frame": 1, type: "adopt", value: 0 }, "https://www.instagram.com"],
      [{ "x-ig-frame": 1, type: "adopt" }, "https://www.instagram.com"],
      [{ "x-ig-frame": 1, type: "item", value: 0 }, "https://www.instagram.com"],
      [{ "x-ig-frame": 1, type: "item", value: 99 }, "https://www.instagram.com"],
    ]);
  });

  it("build 9 — refusé : item sans numéro, négatif, à virgule, au-delà de 99, en texte ; adopt avec une chaîne (envoyé sans valeur)", () => {
    const relay = runRelay();
    relay.fromFrame("hello", { v: 2 });
    for (const value of [undefined, -1, 1.5, 100, "2", Number.NaN, null]) relay.fromApp({ type: "item", value });
    relay.fromApp({ type: "adopt", value: "3" });
    expect(relay.toFrame).toEqual([[{ "x-ig-frame": 1, type: "adopt" }, "https://www.instagram.com"]]);
  });

  it("commandes — refusé : avant « found », seek avec une chaîne, type hors liste (remove, eval, __proto__, seek), pas du JSON, venue d'un cadre", () => {
    const relay = runRelay();
    relay.fromApp({ type: "adopt" });
    expect(relay.toFrame).toEqual([]);
    relay.fromFrame("found", { duration: 14, width: 720, height: 1280 });
    relay.fromApp({ type: "seekTo", value: "3" });
    relay.fromApp({ type: "seekTo" });
    for (const type of ["remove", "eval", "__proto__", "toString", "seek", "unmute"]) relay.fromApp({ type });
    relay.dispatch({ source: null, origin: "", data: "pas du JSON" });
    relay.dispatch({ source: relay.contentWindow, origin: "https://www.instagram.com", data: JSON.stringify({ type: "play" }) });
    expect(relay.toFrame).toEqual([]);
  });
});

describe("page Instagram, lot 4c : la vidéo adoptée remplit la page", () => {
  it("permis : classe « adopted » → page noire, cadre fixe à 100 % × 100 %, en « !important » (devant les tailles d'embed.js) ; refusé : sans la classe, la carte reste", () => {
    const page = instagramPage();
    // Build 10 (enregistrement d'écran du fondateur du 13 décembre 2026 : « des blancs entre chaque photo ») : le fond
    // sombre du lecteur, aussi sur le cadre de la carte, à la place du blanc qu'Instagram lui pose.
    expect(page).toContain("html.adopted,html.adopted body{background:#1E1C1A;height:100%}");
    expect(page).toContain("border-radius:0!important;box-shadow:none!important;background:#1E1C1A!important}");
    expect(IG_PILOT_SETTINGS.background).toBe("#1E1C1A");
    expect(page).toMatch(/html\.adopted #post iframe\{position:fixed!important;top:0!important;left:0!important;width:100%!important;height:100%!important;/);
    // Sans la classe : la carte d'embed.js telle quelle, sauf sa largeur minimale (build 9, ci-dessous) : aucune autre
    // règle sur le cadre.
    const withoutAdopted = page.replace(/html\.adopted[^{]*\{[^}]*\}/g, "");
    expect([...withoutAdopted.matchAll(/[^{}]*iframe[^{}]*\{([^}]*)\}/g)].map((match) => match[1])).toEqual(["min-width:0!important"]);
  });

  it("build 9 — permis : la carte et son cadre sans largeur minimale dans TOUS les modes (à 320 pt, la carte n'a que 288 pt) ; refusé : seulement sous .adopted", () => {
    const page = instagramPage();
    expect(page).toContain("#post .instagram-media,#post iframe{min-width:0!important}");
    // La règle n'est pas rangée sous « html.adopted » : elle vaut aussi pour la carte telle quelle (repli).
    expect(page.indexOf("#post .instagram-media,#post iframe{min-width:0!important}")).toBeLessThan(page.indexOf("html.adopted"));
    expect(page.replace(/html\.adopted[^{]*\{[^}]*\}/g, "")).toContain("min-width:0!important");
    // Le code de Meta garde son style tel quel (la règle « !important » passe devant).
    expect(page).toContain(OFFICIAL);
  });

  it("le script du cadre n'est jamais écrit dans la page (la vue web l'injecte) ; la règle de sécurité ne change pas de forme", () => {
    const page = instagramPage();
    expect(page).not.toContain("x-ig-frame\";");
    expect(page).not.toContain("__igFrameAdopter");
    expect(page.match(/<script/g)).toHaveLength(1);
  });
});

describe("règle de sécurité de chaque page (Content-Security-Policy)", () => {
  it("les empreintes correspondent exactement aux scripts de relais (sinon : valeur à recopier)", () => {
    expect(sha256(TIKTOK_RELAY)).toBe(TIKTOK_RELAY_SHA256);
    expect(sha256(INSTAGRAM_RELAY)).toBe(INSTAGRAM_RELAY_SHA256);
  });

  it("chaque page porte sa règle avant tout script, et elle autorise son seul script", () => {
    for (const [page, csp] of [
      [tiktokPage(), TIKTOK_PAGE_CSP],
      [instagramPage(), INSTAGRAM_PAGE_CSP],
    ] as const) {
      expect(csp).not.toMatch(/["<>&]/);
      expect(page.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)?.[1]).toBe(csp);
      expect(page.indexOf("Content-Security-Policy")).toBeLessThan(page.indexOf("<script"));
      for (const script of inlineScripts(page)) expect(directive(csp, "script-src")).toContain(`'sha256-${sha256(script)}'`);
    }
  });

  it("TikTok : seul le relais ; cadre du lecteur officiel seulement", () => {
    expect(directive(TIKTOK_PAGE_CSP, "script-src")).toBe(`script-src 'sha256-${TIKTOK_RELAY_SHA256}'`);
    expect(directive(TIKTOK_PAGE_CSP, "frame-src")).toBe("frame-src https://www.tiktok.com");
  });

  it("Instagram : le relais et embed.js (cette adresse exacte, sans strict-dynamic) ; cadres d'Instagram seulement", () => {
    expect(directive(INSTAGRAM_PAGE_CSP, "script-src")).toBe(`script-src 'sha256-${INSTAGRAM_RELAY_SHA256}' https://www.instagram.com/embed.js`);
    expect(INSTAGRAM_PAGE_CSP).not.toContain("strict-dynamic");
    expect(directive(INSTAGRAM_PAGE_CSP, "frame-src")).toBe("frame-src https://www.instagram.com https://instagram.com");
  });

  it("jamais de script en ligne permis, ni eval, ni plugin, ni <base>, ni formulaire", () => {
    for (const csp of [TIKTOK_PAGE_CSP, INSTAGRAM_PAGE_CSP]) {
      expect(csp).not.toMatch(/unsafe-inline|unsafe-eval|unsafe-hashes/);
      expect(directive(csp, "script-src-attr")).toBe("script-src-attr 'none'");
      expect(directive(csp, "object-src")).toBe("object-src 'none'");
      expect(directive(csp, "base-uri")).toBe("base-uri 'none'");
      expect(directive(csp, "form-action")).toBe("form-action 'none'");
    }
  });
});
