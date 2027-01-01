import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Mission « liens vidéo » : le lecteur officiel revient, avec « Spotter ce
// moment ». Ce fichier vérifie les invariants de la prise d'image (règle
// absolue n° 2) : un seul module natif local, qui ne fait que mettre en pause
// la vue web et en prendre une image — l'instantané (WKWebView.takeSnapshot)
// et, depuis la décision du fondateur du 8 décembre 2026 (« redessin puis
// script », build 9, lot 2), le redessin de la vue web par l'iPhone
// (WKWebView.createPDF, rendu sur le téléphone) — jamais ReplayKit, jamais un
// fichier de la plateforme téléchargé.
// Puis la disponibilité du lecteur d'après les options du build, et l'accord
// préalable. Doubles du stockage et des options seulement.
// (Remplace l'ancien test « le module natif n'existe plus » du lot
// « nettoyage avant le premier build » : la mission a remis le lecteur.)
const { storage, flags, os } = vi.hoisted(() => ({
  storage: new Map<string, string>(),
  flags: { tiktokPlayer: true, instagramPlayer: true },
  os: { OS: "ios" },
}));

vi.mock("react-native", () => ({
  Platform: {
    get OS() {
      return os.OS;
    },
  },
}));
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: vi.fn(async (key: string) => storage.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => void storage.set(key, value)),
    removeItem: vi.fn(async (key: string) => void storage.delete(key)),
  },
}));
// Options du build, lues au moment de l'appel.
vi.mock("../src/lib/features", () => ({
  features: {
    get tiktokPlayer() {
      return flags.tiktokPlayer;
    },
    get instagramPlayer() {
      return flags.instagramPlayer;
    },
  },
}));

import { grantPlayerConsent, isPlayerAvailable, readPlayerConsent, withdrawPlayerConsent } from "../src/lib/player-access";

const MOBILE = fileURLToPath(new URL("..", import.meta.url));
const MODULE = join(MOBILE, "modules", "spotto-player-snapshot");
const SWIFT = join(MODULE, "ios", "SpottoPlayerSnapshotModule.swift");
const read = (path: string) => readFileSync(path, "utf8");
/** Code Swift sans ses commentaires (ils citent ce qui est interdit). */
const swiftCode = (path: string) => read(path).replace(/\/\/.*$/gm, "");

/** Tous les fichiers de l'app (hors dépendances et dossiers générés). */
function files(dir: string, pattern: RegExp): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (["node_modules", "dist", ".expo", "ios", "android"].includes(name) && dir === MOBILE) return [];
    if (name === "node_modules") return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path, pattern);
    return pattern.test(name) ? [path] : [];
  });
}

beforeEach(() => {
  storage.clear();
  Object.assign(flags, { tiktokPlayer: true, instagramPlayer: true });
  os.OS = "ios";
});

describe("module natif de l'image du lecteur : takeSnapshot et le redessin (createPDF), rien d'autre", () => {
  it("un module local Expo, iOS seulement, une seule classe", () => {
    expect(JSON.parse(read(join(MODULE, "expo-module.config.json")))).toEqual({ platforms: ["apple"], apple: { modules: ["SpottoPlayerSnapshotModule"] } });
    expect(existsSync(SWIFT)).toBe(true);
    // Build 9, lot 2 : PDFKit, pour rendre en image la page redessinée (un seul chemin : jamais CGPDFDocument en plus).
    expect(read(join(MODULE, "ios", "SpottoPlayerSnapshot.podspec"))).toMatch(/s\.frameworks\s*=\s*'WebKit', 'UIKit', 'PDFKit'\n/);
  });

  it("deux fonctions, `snapshot` puis `capture` (build 9, lot 2) : pause des médias de la vue web, puis WKWebView.takeSnapshot ou WKWebView.createPDF ; JPEG 1 600 px, qualité 0,8", () => {
    const code = swiftCode(SWIFT);
    // Build 10 : `hold` et `release` posent et retirent « la vue figée » (une vue d'iOS par-dessus le lecteur) : ni
    // image écrite, ni pixel lu.
    // `freeze` (12 décembre) : la pause en un seul geste (arrêt, redessin au même instant, vue figée).
    // `freezeScreen` (décision du fondateur du 13 décembre 2026, dans le respect des règles d'Apple) : la même pause, avec
    // l'image de l'ÉCRAN prise avant l'arrêt par la fonction publique d'UIKit (UIView.drawHierarchy).
    expect([...code.matchAll(/(?:Async)?Function\("([^"]+)"\)/g)].map((match) => match[1])).toEqual(["snapshot", "capture", "freeze", "freezeScreen", "hold", "release"]);
    const screenFreeze = code.slice(code.indexOf('AsyncFunction("freezeScreen")'), code.indexOf('AsyncFunction("hold")'));
    // Dans l'ordre, d'un seul geste : l'image de l'écran (avant tout arrêt), l'arrêt, le redessin gardé en secours, la
    // vue figée, puis l'écriture de l'image.
    const order = ["screenImage(of: webView", "webView.pauseAllMediaPlayback(completionHandler: nil)", "redraw(webView", "outcome.held = placeHold(over: webView)", "outcome.screen = saveJPEG(screen"].map((piece) => screenFreeze.indexOf(piece));
    expect(order.every((at) => at > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(screenFreeze).toContain("guard UIApplication.shared.applicationState == .active else {");
    // Une seule fonction publique d'UIKit, sur notre propre vue ; aucune API privée, aucun pixel lu, aucun réseau.
    const screenImage = code.slice(code.indexOf("private func screenImage("), code.indexOf("private func saveJPEG("));
    expect(screenImage).toContain("drawn = webView.drawHierarchy(in: whole, afterScreenUpdates: false)");
    expect(screenImage).toContain("return drawn ? image : nil");
    expect(code.match(/drawHierarchy\(/g)).toHaveLength(1);
    expect(code).not.toMatch(/URLSession|_UI|performSelector|NSClassFromString|valueForKey/);
    const hold = code.slice(code.indexOf('AsyncFunction("hold")'), code.indexOf("private func findWebView"));
    expect(hold).toContain("promise.resolve(placeHold(over: webView))");
    expect(hold).not.toMatch(/writeJPEG|jpegData|UIGraphicsImageRenderer|takeSnapshot|createPDF|FileManager/);
    const placeHold = code.slice(code.indexOf("private func placeHold("), code.indexOf("private func takeImage("));
    expect(placeHold).toContain("webView.snapshotView(afterScreenUpdates: false)");
    expect(placeHold).toContain("replica.isUserInteractionEnabled = false");
    expect(placeHold).not.toMatch(/writeJPEG|jpegData|UIGraphicsImageRenderer|takeSnapshot|createPDF|FileManager/);
    // L'ordre de `freeze` : arrêt demandé, redessin demandé AUSSITÔT (passé 4 ms, TikTok a dessiné ses vidéos
    // suggérées), vue figée ensuite.
    const freeze = code.slice(code.indexOf('AsyncFunction("freeze")'), code.indexOf('AsyncFunction("hold")'));
    const pauseAt = freeze.indexOf("webView.pauseAllMediaPlayback(completionHandler: nil)");
    const redrawAt = freeze.indexOf("redraw(webView, area: area");
    const holdAt = freeze.indexOf("outcome.held = placeHold(over: webView)");
    expect(pauseAt).toBeGreaterThan(0);
    expect(redrawAt).toBeGreaterThan(pauseAt);
    expect(holdAt).toBeGreaterThan(redrawAt);
    expect(freeze).not.toMatch(/asyncAfter|pauseAllMediaPlayback \{/);
    expect(code).toContain("webView.pauseAllMediaPlayback");
    expect(code).toContain("webView.takeSnapshot(with: configuration)");
    expect(code).toContain("webView.createPDF(configuration: configuration)");
    expect(code).toContain("maxSide: CGFloat = 1600");
    expect(code).toContain("quality: CGFloat = 0.8");
    expect(code).toContain("jpegData(compressionQuality: quality)");
    expect(code).toContain("config.cacheDirectory");
  });

  it("jamais d'enregistrement de l'écran, de réseau, de script lancé dans la page ni de lecture d'un fichier de la plateforme", () => {
    const code = swiftCode(SWIFT);
    // Build 9, lot 2 : createPDF et PDFKit sortent de la liste (décision du fondateur du 8 décembre 2026) ; tout le reste y reste.
    for (const forbidden of ["ReplayKit", "RPScreenRecorder", "startCapture", "URLSession", "URLRequest", "Data(contentsOf", "AVAsset", "AVPlayer", "evaluateJavaScript", "callAsyncJavaScript"]) {
      expect(code, forbidden).not.toContain(forbidden);
    }
    // La décision du fondateur, datée, remplace l'avertissement « S'ARRÊTER LÀ » en tête des deux fichiers.
    expect(read(SWIFT)).toContain("DÉCISION DU FONDATEUR DU 8 DÉCEMBRE 2026 : « REDESSIN PUIS SCRIPT »");
    expect(read(join(MOBILE, "src", "lib", "player-snapshot.ts"))).toContain("DÉCISION DU FONDATEUR DU 8 DÉCEMBRE 2026 : « REDESSIN PUIS SCRIPT »");
    for (const path of [SWIFT, join(MOBILE, "src", "lib", "player-snapshot.ts")]) expect(read(path), path).not.toContain("S'ARRÊTER LÀ");
  });

  it("retours du build 2 : l'image noire est refusée par un CONTRÔLE en JS (pont), le module natif reste l'instantané seul", () => {
    const bridge = read(join(MOBILE, "src", "lib", "player-snapshot.ts"));
    // Retours du build 3 : le même contrôle, étendu à l'image floue (« blurry_frame »), sur la même petite copie.
    expect(bridge).toContain("const unusable = await looksUnusable(uri, blurCheckApplies(platform));");
    expect(bridge).toContain("if (!checkBlur) return null;");
    expect(bridge).toContain("if (unusable) throw new Error(unusable);");
    expect(bridge).toContain("const sample = decodePngSample(base64ToBytes(saved.base64));");
    expect(bridge).toContain('if (isBlankFrame(sample)) return "blank_frame";');
    expect(bridge).toContain('return isBlurryFrame(sample) ? "blurry_frame" : null;');
    // Le pont n'appelle que `snapshot`, puis `capture` (build 9, lot 2), puis `capture` encore pour la prise brute du
    // prototype du build 10 (capturePlayerRaw) ; aucun autre appel natif, aucun téléchargement.
    // Build 10 : `hold` et `release` (la vue figée : aucune image n'en sort).
    expect([...bridge.matchAll(/native\.([a-zA-Z]+)\(/g)].map((match) => match[1])).toEqual(["snapshot", "capture", "capture", "hold", "release", "freezeScreen", "freeze"]);
    // La pause : l'image de l'écran d'abord, contrôlée comme une image prise pendant la lecture (noire : la vidéo n'y est
    // pas ; floue : seulement le fond de TikTok) ; refusée, elle est effacée et le redessin sert de secours.
    const freeze = bridge.slice(bridge.indexOf("export async function freezePlayer("));
    expect(freeze).toContain('typeof native.freezeScreen === "function" ? await native.freezeScreen(input.viewTag, rect, input.replaces) : await native.freeze(input.viewTag, rect, input.full, input.replaces);');
    expect(freeze).toContain("const refused = judgeSample(witness, true);");
    expect(freeze).toMatch(/note\("screen"\);\s*return \{ uri: screen, width, height, held, screen: true \};/);
    expect(freeze).toMatch(/\}\s*discardLocalFile\(screen\);\s*\} else \{/);
    // Le journal de développement dit laquelle des deux images sert (jamais l'image elle-même).
    expect(freeze).toContain('if (typeof __DEV__ !== "undefined" && __DEV__) console.info("[player] pause image:", which);');
    expect(freeze).toContain("return { uri, width, height, held, screen: false };");
    // Le Swift ne lit aucun pixel (les contrôles restent en JS). Build 9, lot 2 : le contexte de dessin (cgContext) est
    // admis pour le seul dessin de la page redessinée — retournement du repère, puis la page — et nulle part ailleurs.
    const swift = swiftCode(SWIFT);
    expect(swift).not.toMatch(/cgImage|dataProvider|luminance|CVPixelBuffer|CGPDF/i);
    expect(swift.split("\n").filter((line) => /cgContext/i.test(line)).map((line) => line.trim())).toEqual([
      "context.cgContext.translateBy(x: -box.minX, y: box.maxY)",
      "context.cgContext.scaleBy(x: 1, y: -1)",
      "page.draw(with: .mediaBox, to: context.cgContext)",
    ]);
  });

  it("aucun autre code natif dans l'app : ce module, la recherche d'image d'iOS (plugin), le contour de la pièce entourée, la page d'une boutique, la photo du miroir, la zone d'écriture qui suit le clavier et le flou derrière le menu d'un message", () => {
    const native = files(MOBILE, /\.(swift|m|mm|h|podspec)$/).map((path) => relative(MOBILE, path).split("\\").join("/"));
    expect(native.sort()).toEqual(
      [
        // 1er janvier 2027 : la zone d'écriture des messages, sur la courbe du clavier de l'iPhone.
        "modules/typing-dock/ios/TypingDock.podspec",
        "modules/typing-dock/ios/TypingDockModule.swift",
        "modules/typing-dock/ios/TypingDockView.swift",
        "modules/typing-dock/ios/TypingWatch.swift",
        // 1er janvier 2027 : le flou de tout l'écran derrière le menu d'un message, dessiné par l'iPhone.
        "modules/screen-blur/ios/ScreenBlur.podspec",
        "modules/screen-blur/ios/ScreenBlurModule.swift",
        "modules/screen-blur/ios/ScreenBlurView.swift",
        "modules/spotto-player-snapshot/ios/SpottoPlayerSnapshot.podspec",
        "modules/spotto-player-snapshot/ios/SpottoPlayerSnapshotModule.swift",
        "plugins/recherche-image/SpottoRechercheImage.swift",
        // Croquis n° 3 de l'entourage, validé le 29 décembre 2026 : la lumière suit le vrai contour, calculé sur l'image déjà
        // affichée. Ce module ne lit ni l'écran, ni le lecteur (tests/piece-contour.test.ts).
        ...["PieceContour.swift", "PieceFinder.swift", "PieceLayers.swift", "PieceOutline.podspec", "PieceOutlineModule.swift", "SubjectMask.swift"].map((name) => `modules/piece-outline/ios/${name}`),
        // Croquis « direct », validé le 30 décembre 2026 : la photo du miroir de l'essayage, prise sur la vidéo du direct déjà
        // ouverte. Ce module ne lit ni l'écran, ni le lecteur, et ne touche ni à la caméra ni au son. VideoMention.swift grave la
        // mention « générée par IA » dans la vidéo produite, un fichier de l'app, quand le membre l'enregistre ou la partage.
        ...["FrameTaker.swift", "MirrorJPEG.swift", "MirrorPicture.podspec", "MirrorPictureModule.swift", "MirrorPixels.swift", "VideoMention.swift"].map((name) => `modules/mirror-picture/ios/${name}`),
        // Retour du fondateur du 30 décembre 2026 (« parfois le lien qu'on a retenu ne renvoie pas vers la pièce ») : la page
        // d'une boutique dans l'écran Safari d'iOS, et l'adresse où la boutique l'a renvoyée (tests/annonce-retiree.test.ts).
        "modules/shop-browser/ios/ShopBrowser.podspec",
        "modules/shop-browser/ios/ShopBrowserModule.swift",
      ].sort()
    );
    expect(readdirSync(join(MOBILE, "modules")).sort()).toEqual(["mirror-picture", "piece-outline", "screen-blur", "shop-browser", "spotto-player-snapshot", "typing-dock"]);
    // La zone d'écriture ne lit que la place du clavier : aucune image, aucun média, aucun mot tapé.
    for (const path of native.filter((name) => name.startsWith("modules/typing-dock/") && name.endsWith(".swift"))) {
      expect(swiftCode(join(MOBILE, path)), path).not.toMatch(/WebKit|WKWebView|AVFoundation|drawHierarchy|takeSnapshot|createPDF|UITextField|UITextView|URLSession/);
    }
    for (const path of native.filter((name) => /^modules\/(piece-outline|shop-browser|mirror-picture|screen-blur)\//.test(name) && name.endsWith(".swift"))) {
      const swift = swiftCode(join(MOBILE, path));
      expect(swift, path).not.toMatch(/WebKit|WKWebView|UIScreen|drawHierarchy|takeSnapshot|createPDF/);
      // Aucun ne lit ni ne copie un média : sauf la vidéo produite par l'essayage, prise d'un fichier de l'app et de rien d'autre.
      if (path.endsWith("/VideoMention.swift")) expect(swift).toContain("guard source.isFileURL, target.isFileURL else { return done(false) }");
      else expect(swift, path).not.toMatch(/AVFoundation/);
    }
  });

  it("aucun fichier de l'app n'appelle une autre capture ; AUCUN ne télécharge un média (build 9 : le téléchargement du build 7 est retiré)", () => {
    const forbidden = /ReplayKit|RPScreenRecorder|captureScreen|createPDF|captureWebView|downloadFileAsync|downloadAsync|createDownloadResumable|XMLHttpRequest/;
    // Build 7 (voie B) : le média d'une publication était téléchargé sur le téléphone par media-library.ts. Build 9
    // (lot « branchement », règle Apple 5.2.3) : plus aucun — le lecteur officiel de la plateforme le remplace, et
    // media-library.ts ne garde plus que des traces (aucune exception à la règle).
    const code = [...files(join(MOBILE, "src"), /\.(ts|tsx)$/), ...files(join(MOBILE, "plugins"), /\.(js|swift)$/), join(MOBILE, "app.json"), join(MOBILE, "package.json")];
    // Build 8 (lot « attente », 1 bis) : le lancement d'une recherche part par XMLHttpRequest pour suivre l'envoi de la
    // photo — upload-request.ts SEUL (avec ses deux fichiers de plateforme, qui le construisent), qui ne télécharge
    // rien : il envoie la requête à notre serveur et lit sa réponse en texte. Il reste soumis à tout le reste de la règle.
    const uploader = join(MOBILE, "src", "lib", "upload-request.ts");
    const uploaderPorts = [join(MOBILE, "src", "lib", "upload-body.ts"), join(MOBILE, "src", "lib", "upload-body.web.ts")];
    const sendsOnly = [uploader, ...uploaderPorts];
    expect(code.filter((path) => !sendsOnly.includes(path) && forbidden.test(read(path))).map((path) => relative(MOBILE, path))).toEqual([]);
    // Refusé : l'ancien téléchargeur (et toute autre exception).
    expect(read(join(MOBILE, "src", "lib", "media-library.ts"))).not.toContain("downloadFileAsync");
    for (const path of sendsOnly) expect(read(path).replace(/XMLHttpRequest/g, ""), path).not.toMatch(forbidden);
    // Refusé : une réponse lue autrement qu'en texte (un média téléchargé) ; permis : le texte de la réponse seulement.
    expect(read(uploader)).not.toMatch(/responseType|\.response\b|"blob"|"arraybuffer"|downloadProgress|onprogress/);
    expect(read(uploader)).toContain("xhr.responseText");
    for (const path of uploaderPorts) expect(read(path)).toContain("createXhr: () => new XMLHttpRequest()");
    // Un seul appelant : authorizedFetch (api.ts), vers notre serveur.
    expect(code.filter((path) => read(path).includes("fetchWithUploadSteps(")).map((path) => relative(MOBILE, path)).sort()).toEqual([join("src", "lib", "api.ts"), join("src", "lib", "upload-request.ts")].sort());
    expect(read(join(MOBILE, "src", "lib", "api.ts"))).toContain("fetchWithUploadSteps(`${apiUrl}${path}`, request, upload, uploadPorts)");
    // Le module natif n'est appelé que par son pont.
    expect(code.filter((path) => read(path).includes("SpottoPlayerSnapshot")).map((path) => relative(MOBILE, path))).toEqual([join("src", "lib", "player-snapshot.ts")]);
  });

  it("les fichiers du lecteur ne font aucun appel réseau (ni fetch, ni oEmbed) : tout passe par le serveur de l'app", () => {
    for (const name of ["src/lib/player-link.ts", "src/lib/player-host-page.ts", "src/lib/player-state.ts", "src/lib/player-decision.ts", "src/lib/player-snapshot.ts", "src/components/embedded-player.tsx", "src/app/(app)/spot/lecteur.tsx"]) {
      const code = read(join(MOBILE, name));
      expect(code, name).not.toMatch(/\bfetch\(|oembed|graph\.facebook\.com/i);
    }
  });
});

describe("lecteur possible d'après les options du build (app iPhone seulement)", () => {
  it("les deux options allumées (par défaut) : TikTok et Instagram", () => {
    expect(isPlayerAvailable()).toBe(true);
    expect(isPlayerAvailable("tiktok")).toBe(true);
    expect(isPlayerAvailable("instagram")).toBe(true);
  });

  it("une option coupée ne coupe pas l'autre ; les deux coupées : aucun lecteur", () => {
    flags.tiktokPlayer = false;
    expect(isPlayerAvailable("tiktok")).toBe(false);
    expect(isPlayerAvailable("instagram")).toBe(true);
    flags.instagramPlayer = false;
    expect(isPlayerAvailable()).toBe(false);
  });

  it("jamais sur le site ni sur Android", () => {
    for (const platform of ["web", "android"]) {
      os.OS = platform;
      expect(isPlayerAvailable()).toBe(false);
      expect(isPlayerAvailable("tiktok")).toBe(false);
    }
  });
});

describe("accord préalable au lecteur officiel (CNIL)", () => {
  it("donné par plateforme, retiré dans Réglages", async () => {
    expect(await readPlayerConsent()).toEqual({ tiktok: false, instagram: false });
    await grantPlayerConsent("tiktok");
    expect(await readPlayerConsent()).toEqual({ tiktok: true, instagram: false });
    await withdrawPlayerConsent();
    expect(await readPlayerConsent()).toEqual({ tiktok: false, instagram: false });
  });
});
