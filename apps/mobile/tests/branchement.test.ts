import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Build 9 (lot « branchement », plan 8.3 lot 6 corrigé par sa partie 9) : dans l'app iPhone, un lien TikTok ou
// Instagram s'ouvre dans le lecteur OFFICIEL de la plateforme, piloté par notre écran (components/official-gate.tsx,
// components/official-spot.tsx) ; plus AUCUN média n'est téléchargé (règle Apple 5.2.3). Ce fichier remplace les tests
// du branchement du build 7 (le lecteur de Spotto : obtenir, télécharger, afficher), dont le code est retiré : chaque
// retrait est épinglé ici par un test d'absence. Tests qui lisent le source (aucun rendu React Native ici) et quelques
// règles pures. Aucun contenu réel.
import * as flags from "../src/lib/player-flags";
import { ANALYTICS_EVENTS, sanitizeProps } from "../src/lib/analytics-events";
import { JOURNEY_ENTRIES } from "../src/lib/journey-entries";
import { frameStillCurrent, momentToKeep } from "../src/lib/viewer-state";
import { instagramWholeCrop } from "../src/lib/official-layout";

const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
const between = (source: string, from: string, to: string) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));

/** Tous les fichiers de code de l'app (src/), pour les tests d'absence. */
function sourceFiles(dir = join(root, "src")): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}
/** Le code sans ses commentaires (les commentaires racontent l'histoire : « retiré au build 9 »…). */
const stripComments = (source: string) =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !/^\s*\/\//.test(line))
    .join("\n");
const ALL = sourceFiles().map((path) => ({ path: path.slice(root.length + 1), text: stripComments(readFileSync(path, "utf8")) }));
// Les textes juridiques sont écrits par un seul lot (le dernier, « textes juridiques ») : ils décrivent encore le build 8.
const CODE = ALL.filter((file) => !file.path.startsWith("src/legal/"));

describe("lecteur.tsx : l'aiguillage vers le lecteur officiel, iPhone seulement", () => {
  const screen = read("src/app/(app)/spot/lecteur.tsx");
  const entry = between(screen, "export default function VideoScreen() {", "function SharedVideo(");

  it("permis : un lien d'une publication TikTok ou Instagram, dans l'app iPhone → OfficialGate ; ailleurs, l'écran du build 6", () => {
    expect(entry).toContain('if (Platform.OS === "ios" && platform !== null) {');
    expect(entry).toContain("return <OfficialGate key={url} url={url} platform={platform} search={search} />;");
    expect(entry).toContain("  }\n  // Un lien par ouverture de l'écran : un autre lien ouvre un nouvel écran.\n  return <SharedVideo key={url} url={url} platform={platform} />;\n}");
    // « Une autre pièce de cette vidéo » (paramètre `search`) passe aussi par le lecteur officiel.
    expect(entry).toContain('const search = typeof params.search === "string" && params.search.length > 0 ? params.search : null;');
  });

  it("refusé : le lecteur de Spotto des builds 7-8 et les portes éteintes des lots (plus aucune constante ni aucun écran)", () => {
    const code = stripComments(screen);
    expect(code).not.toMatch(/SpotViewerGate|spot-viewer-gate|NativeSpot|native-spot|OfficialTikTokEntry|NATIVE_VIEWER|OFFICIAL_TIKTOK_SPOT|INSTAGRAM_ELSEWHERE_CARD|LINK_AI_OFFERED/);
    expect(code).not.toMatch(/media-acquire|server-media|media-library|instagram-fetch/);
    // Le repli du build 6 n'a plus de porte du build 7 (« Lecture » de l'accord qui lançait le téléchargement).
    expect(code).not.toMatch(/onConsentPlay|consentJustGiven|downloaded/);
  });

  it("le site et Android : l'écran du build 6 ne contacte jamais le lecteur officiel hors de l'app iPhone (decidePlayer)", () => {
    const decision = read("src/lib/player-decision.ts");
    expect(decision).toContain('if (input.os === "web") return { kind: "web" };');
    expect(decision).toContain('if (input.os !== "ios") return { kind: "fallback", reason: "not_ios" };');
  });
});

describe("OfficialGate : accord, décision, écran, erreurs, guide de capture", () => {
  const gate = read("src/components/official-gate.tsx");

  it("les lectures ensemble : le lien sur notre serveur (gratuit), l'accord, la trace de la recherche rouverte", () => {
    // Demande du fondateur du 30 décembre 2026 : redemandé tout seul tant que la panne est passagère (tests/player-patience).
    expect(gate).toContain("withTimeout(PLAYER_ATTEMPT_TIMEOUT_MS, (signal) => lookupVideoLink(url, signal))");
    expect(gate).toContain("void readPlayerConsent().then((value) => live && setConsent(!PLAYER_CONSENT_GATE || value[platform]));");
    expect(gate).toContain("const start = useTraceStart(search);");
    expect(gate).toContain('if (stage.kind !== "checking" || lookup === undefined || consent === null || start.pending) return;');
  });

  it("la décision : build, coupe-circuits du serveur, module de l'image, accord (TikTok compris désormais)", () => {
    expect(gate).toContain('const decision = decidePlayer({ platform, os: "ios", build: features, server: response?.players ?? null, snapshotReady: snapshotAvailable, consent: consentNow });');
    expect(gate).toContain('if (decision.kind === "consent") return setStage({ kind: "consent" });');
    // Notre Lecture vaut accord, une fois, puis la vidéo joue.
    const accept = between(gate, "const acceptAndPlay = useCallback(async () => {", "// ---- 5.");
    expect(accept).toContain('track("player_consent", { platform, choice: "play", link_platform: platform });');
    expect(accept).toContain("await grantPlayerConsent(platform);");
    expect(accept).toContain("decide(lookup ?? null, true, true);");
    expect(gate).toContain("playWhenReady={stage.playNow}");
  });

  it("TikTok : le lecteur officiel sur la publication RÉSOLUE (un lien court passe par notre serveur) ; sinon le guide", () => {
    expect(gate).toContain("const target = officialTikTokTarget(resolved);");
    expect(gate).toContain('if (!target) return setStage({ kind: "fallback", reason: "player_error" });');
    expect(gate).toContain("<OfficialSpot\n        videoId={stage.videoId}");
  });

  it("Instagram : le code d'intégration officiel, la pré-lecture en même temps, nos commandes sauf si le serveur les coupe", () => {
    expect(gate).toContain("withTimeout(PLAYER_ATTEMPT_TIMEOUT_MS, (signal) => fetchInstagramEmbed(igCanonical, signal))");
    expect(gate).toContain("const html = instagramHostPage(embed.html, title);");
    expect(gate).toContain("<InstagramPrecheckGate url={stage.canonicalUrl} readings={stage.readings} paused={!focused} held={occupied} onRead={onRead}>");
    expect(gate).toContain("const driven = lookup?.players.instagramControls !== false;");
    expect(gate).toContain("controlsAllowed={driven}");
    // 1er janvier 2027 (retour sur le build 16) : ni le refus de Meta ni une seule lecture ne mettent la carte ; la porte
    // compte les lectures (lib/instagram-verdict.ts, tests/instagram-verdict.test.ts), jamais une carte morte.
    expect(gate).toContain("const html = reason === \"embed_refused\" ? instagramHostPage(standardInstagramEmbed(igCanonical), title) : null;");
    expect(gate).toContain("{ ...current, html, readings: igRefused(current.readings, driven) }");
    expect(gate).toContain("onSaid={onSaid}");
  });

  // 30 décembre 2026 (demande du fondateur) : plus de « Réessayer » ; une panne qui dure pose le même guide par-dessus,
  // et les essais continuent derrière.
  it("le guide de capture « Spottez cette vidéo » : refus, ou panne qui dure (posé par-dessus) ; le lien en attente 10 minutes", () => {
    expect(gate).toContain("guidePage(<VideoFallback lead={fallbackLead(stage.reason, post)} {...guideProps} />, null)");
    expect(gate).toContain("<WaitingFallback guide={guide} {...guideProps} />,");
    expect(gate).toContain("void pendingVideoLinks.hold({ url: canonicalUrl, platform, creatorHandle: handle });");
    expect(gate).toContain('const fallbackShown = stage.kind === "fallback" || guideShown;');
    // Refusé : un repli vers le lecteur du build 6 ou vers un téléchargement.
    expect(gate).not.toMatch(/SharedVideo|renderBuild6|acquireMedia|importMedia/);
  });

  it("la trace : chaque recherche montrée depuis ce lecteur, au lien résolu ; la copie du moment posée aussitôt", () => {
    expect(gate).toContain("useMomentTraceRecorder(playerUrl, () => lastShot.current);");
    expect(gate).toContain('const playerUrl = stage.kind === "tiktok" || stage.kind === "instagram" ? stage.canonicalUrl : null;');
    expect(gate).toContain("momentImage={opening?.image ?? null}");
    // La recherche rouverte change sans démontage (« Une autre pièce » revient à ce lecteur) : la clé suit `search`.
    expect(gate).toContain('const startAt: OfficialStart = { key: search ?? "",');
  });

  it("refusé : aucun téléchargement, aucun relais, aucune image du serveur, aucune analyse d'un lien", () => {
    for (const source of [gate, read("src/components/official-spot.tsx"), read("src/lib/use-official-driver.ts")].map(stripComments)) {
      expect(source).not.toMatch(/media-acquire|server-media|native-spot|media-library"|importMedia|downloadFileAsync|fetchVideoLinkFrame|fetchVideoLinkFilmstrip|requestVideoLinkMedia|videoLinkMediaFile|video-links\/(analyze|media|frame|filmstrip)/);
    }
  });
});

describe("retraits : le chemin de téléchargement des builds 7-8, le relais, l'image du serveur, l'analyse d'un lien", () => {
  const REMOVED_FILES = [
    "src/components/spot-viewer-gate.tsx",
    "src/components/native-spot.tsx",
    "src/components/media-stage.tsx",
    "src/lib/media-acquire.ts",
    "src/lib/server-media.ts",
    "src/lib/media-poster.ts",
    "src/lib/frame-capture.ts",
    "src/lib/frame-capture.web.ts",
    "src/lib/instagram-media.ts",
    "src/app/(app)/dev/lecteur-essai.tsx",
    "src/lib/video-link-analysis.ts",
    "src/lib/use-video-link-analysis.ts",
    "src/components/video-link-analysis.tsx",
    "src/lib/video-link-run.ts",
  ];

  it("permis : ces fichiers n'existent plus (le build 8 reste dans l'historique git, étiquette sur c43dddf)", () => {
    for (const path of REMOVED_FILES) expect(existsSync(join(root, path)), path).toBe(false);
  });

  it("refusé : aucun fichier de l'app n'appelle le relais, l'image du serveur, la pellicule ni l'analyse d'un lien", () => {
    for (const file of CODE) {
      expect(file.text, file.path).not.toMatch(/requestVideoLinkMedia|videoLinkMediaFile|fetchVideoLinkFrame|fetchVideoLinkFilmstrip|readVideoLinkStatusBody|fetchVideoLinkAnalysisStatus|analyzeVideoLink|useVideoLinkAnalysis/);
      expect(file.text, file.path).not.toMatch(/\/api\/video-links\/(analyze|media|frame|filmstrip)\b/);
    }
  });

  it("refusé : aucun fichier de l'app ne télécharge un média (importMedia, File.downloadFileAsync)", () => {
    for (const file of CODE) expect(file.text, file.path).not.toMatch(/\bimportMedia\b|downloadFileAsync/);
  });

  it("refusé : les constantes retirées n'existent plus (ni dans le code, ni exportées)", () => {
    for (const name of ["LINK_AI_OFFERED", "NATIVE_VIEWER", "OFFICIAL_TIKTOK_SPOT", "INSTAGRAM_ELSEWHERE_CARD", "MOMENT_TRACES"]) {
      expect(name in flags, name).toBe(false);
      for (const file of CODE.filter((other) => other.path !== "src/lib/player-flags.ts")) expect(file.text, `${file.path} : ${name}`).not.toContain(name);
    }
  });

  it("permis : « C'est bien cette pièce » est allumé ; la raison « musique » aussi (mesurée le 1er janvier 2027) ; « sans son » reste éteinte", () => {
    expect(flags.PROBABLE_PIECE_ATTEST).toBe(true);
    expect(flags.IG_MUSIC_REASON_CONFIRMED).toBe(true);
    expect(flags.IG_MUTED_LINE_CONFIRMED).toBe(false);
  });

  it("le client de l'API : la phrase qui dit pourquoi ces appels ont disparu, et rien d'autre à leur place", () => {
    const api = read("src/lib/api.ts");
    expect(api).toContain("// ---- Build 9 (lot « branchement ») : plus aucun téléchargement de média ----");
    expect(api).not.toMatch(/VideoLinkFrameRequest|VideoLinkFilmstripResponse|VideoLinkAnalysisRequest/);
  });

  it("la lecture de la page d'Instagram par le téléphone : réduite aux oui/non (aucune adresse de média lue)", () => {
    const fetcher = stripComments(read("src/lib/instagram-fetch.ts"));
    expect(fetcher).not.toMatch(/fetchInstagramMedia|parseInstagramEmbed|instagram-media|RemoteMedia/);
    expect(fetcher).toContain("export function sameHost(");
    expect(fetcher).toContain("export async function boundedText(");
  });

  it("« Mes vidéos et photos » : le magasin des traces, sans plus aucun fichier de la plateforme ; l'ancien index lu pour la migration", () => {
    const library = stripComments(read("src/lib/media-library.ts"));
    expect(library).not.toMatch(/findKept|mediaForSearch|recordMoment|runImport|joinFlight|makePoster|liveFolders/);
    expect(library).toContain("export async function listKept(userId: string | null | undefined): Promise<KeptMedia[]> {\n  return listTraces(userId);\n}");
    expect(library).toContain("const incoming = tracesFromLegacy(readIndex(owner), Date.now());");
  });
});

describe("le coupe-circuit du serveur `instagramControls`", () => {
  it("permis : un champ facultatif qui ne peut valoir que `false` (absent = permis : un ancien serveur ne coupe rien)", () => {
    const types = read("../../packages/shared-types/src/index.ts");
    expect(types).toContain("  instagramControls?: false;");
    const driver = read("src/lib/use-official-driver.ts");
    // Faux : aucun script dans la carte, la carte d'Instagram telle quelle (useInstagramPlayer, `allowed`).
    expect(driver).toContain("const ig = useInstagramPlayer({ webRef, baseUrl: input.baseUrl, startAt: input.startAt, allowed: input.allowed, reel: input.reel, silenced: input.silenced });");
  });
});

describe("l'écran commun : la trace et l'image cherchée", () => {
  const spot = read("src/components/official-spot.tsx");

  it("momentToKeep : vidéo seule — l'instant exact s'il est celui de la pastille (permis), sinon la seconde arrondie (refusé)", () => {
    expect(momentToKeep({ itemIndex: 0, seconds: 3.967 }, 3)).toEqual({ itemIndex: 0, seconds: 3.967 });
    expect(momentToKeep({ itemIndex: 0, seconds: 7.2 }, 3)).toEqual({ itemIndex: 0, seconds: 3 });
    expect(momentToKeep(null, 3)).toEqual({ itemIndex: 0, seconds: 3 });
  });

  it("momentToKeep : photo ou élément d'une publication — l'élément pris est gardé, avec l'instant d'une vidéo", () => {
    expect(momentToKeep({ itemIndex: 3, seconds: null }, null)).toEqual({ itemIndex: 3, seconds: null });
    expect(momentToKeep({ itemIndex: 1, seconds: 2.533 }, null)).toEqual({ itemIndex: 1, seconds: 2.533 });
    expect(momentToKeep(null, null)).toEqual({ itemIndex: 0, seconds: null });
  });

  it("l'image cherchée dit son élément et son instant exact (onShot) ; la source dit le lecteur de la plateforme", () => {
    expect(spot).toContain('onShotRef.current?.({ itemIndex: shot.photoIndex, seconds: momentUnknown ? null : shot.seconds, kind: isPhotos ? "photos" : "video" });');
    expect(spot).toContain('source: platform === "tiktok" ? "tiktok_player" : "instagram_player"');
  });

  it("l'image prise n'est cherchée que si elle est encore celle du brouillon en cours", () => {
    expect(frameStillCurrent("file:///cache/snap/a.jpg", "file:///cache/snap/a.jpg")).toBe(true);
    expect(frameStillCurrent("file:///cache/snap/a.jpg", "file:///cache/snap/b.jpg")).toBe(false);
    expect(frameStillCurrent("file:///cache/snap/a.jpg", null)).toBe(false);
    expect(frameStillCurrent(null, null)).toBe(false);
    expect(spot).toContain('if (kept.status !== "ready" || frameStillCurrent(kept.draft.localImageUri, getDraft()?.localImageUri)) return;\n      invalidateFrame();\n      dispatch({ type: "clear" });');
    expect(spot).toContain('if (kept.status === "ready" && frameStillCurrent(kept.draft.localImageUri, getDraft()?.localImageUri)) return;');
  });

  it("« Toute l'image » d'Instagram : l'image sous l'en-tête, en proportions du cadre entier (permis) ; rien d'aberrant (refusé)", () => {
    const frame = { width: 316, height: 563 };
    // Le rectangle exact envoyé par le script (une vidéo 9:16 sous un en-tête de 51 pt, centrée).
    expect(instagramWholeCrop(frame, 51, { x: 14, y: 51, width: 288, height: 512 })).toEqual({ x: 0.0443, y: 0.0906, width: 0.9114, height: 0.9094 });
    // Sans rectangle : tout ce qui est sous l'en-tête.
    expect(instagramWholeCrop(frame, 51, null)).toEqual({ x: 0, y: 0.0906, width: 1, height: 0.9094 });
    // Refusé : un en-tête qui prendrait la moitié du cadre, un rectangle minuscule, un cadre nul → toute l'image.
    expect(instagramWholeCrop(frame, 400, null)).toEqual({ x: 0, y: 0, width: 1, height: 1 });
    expect(instagramWholeCrop(frame, null, { x: 0, y: 0, width: 4, height: 4 })).toEqual({ x: 0, y: 0, width: 1, height: 1 });
    expect(instagramWholeCrop({ width: 0, height: 0 }, 51, null)).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  });
});

describe("statistiques (les apps installées des builds 7-8 les envoient encore : le catalogue les garde)", () => {
  it("catalogue fermé : les trois événements du lecteur des builds 7-8, jamais d'adresse ni de pseudo", () => {
    expect(Object.keys(ANALYTICS_EVENTS.viewer_opened)).toEqual(["link_platform", "media", "from", "ready_ms"]);
    expect(sanitizeProps("viewer_opened", { link_platform: "instagram", media: "video", from: "phone", url: "https://www.instagram.com/reel/CodeExemple1/", handle: "compte.exemple" })).toEqual({ link_platform: "instagram", media: "video", from: "phone" });
    expect(sanitizeProps("viewer_fallback", { link_platform: "tiktok", reason: "timeout" })).toEqual({ link_platform: "tiktok", reason: "timeout" });
    expect(sanitizeProps("viewer_frame", { result: "retried" })).toEqual({ result: "retried" });
    expect(JOURNEY_ENTRIES).toContain("link_kept");
  });

  it("refusé : le lecteur officiel n'envoie plus ces événements (ce sont ceux du lecteur retiré)", () => {
    for (const file of CODE.filter((other) => other.path !== "src/lib/analytics-events.ts")) expect(file.text, file.path).not.toMatch(/track\("viewer_(opened|fallback|frame)"/);
  });
});

describe("retours du build 7 : « Une autre pièce de cette vidéo › » aussi sur un résultat rouvert depuis l'historique", () => {
  const screen = read("src/app/(app)/spot/result.tsx");
  const row = screen.slice(screen.indexOf("{videoLink || sheetActions.length > 0 || anotherPiece.pending ? ("), screen.indexOf("<WordsOutcome"));
  const link = read("src/components/another-piece-link.tsx");

  it("permis : le lien lit la trace, dans l'app iPhone (plus de constante du lecteur des builds 7-8)", () => {
    // Lue dès le chargement d'une pièce rouverte (simulateur du fondateur sur 2e5b8be, 26 décembre 2026).
    expect(screen).toContain('const anotherPiece = useAnotherPieceLookup(result?.searchId ?? (state.kind === "loading" ? state.searchId : null), Platform.OS === "ios");');
  });

  it("permis : le lien est posé seul à gauche de la rangée (croquis 29 : « Votre pièce » est sur la grande image) ; jamais deux lignes", () => {
    // Retours du fondateur sur le build 11 (16 décembre 2026, points 17 et 20) : un seul lien vers la vidéo, la trace du
    // lecteur officiel ou la vidéo de la galerie restée dessous (retour au choix du moment, au même moment).
    expect(row).toContain("{videoLink ? <AnotherPieceButton kind={videoLink.kind} onPress={videoLink.open} /> : null}");
    expect(screen).toContain("? { kind: anotherTarget.kind, open: () => openAnotherPiece(router, anotherTarget) }");
    expect(screen).toContain('? { kind: "video" as const, open: () => returnToVideo(router, galleryVideo) }');
    expect(screen).toContain('const galleryVideo = !anotherTarget && corrections.context.hasVideo && videoBelow?.step === "spot/video" ? videoBelow : null;');
    expect(row.match(/AnotherPieceButton/g)?.length).toBe(1);
    // La pastille « Votre pièce » ne refait jamais la même action : avec le lien, elle ne fait que montrer la zone.
    expect(screen).toContain('!videoLink && successList.includes("reframe") && !anotherPiece.pending');
  });

  it("le bouton seul : même texte, même nom VoiceOver et même toucher que la ligne d'action", () => {
    expect(link).toContain("export function AnotherPieceButton(");
    expect(link).toContain("accessibilityLabel={t.retrouverPieces.library.anotherLabel(kind)}");
    expect(link).toContain("{t.retrouverPieces.library.another(kind)}");
  });
});

describe("retours du build 7 : l'ouverture du lecteur du build 6 (site, Android) ne dit pas « vidéo » pour une publication", () => {
  const screen = read("src/app/(app)/spot/lecteur.tsx");

  it("permis : lien court TikTok et /photo/ → « Ouverture de la publication… »", () => {
    expect(screen).toContain('const neutralOpening = post || (platform === "tiktok" && (parseVideoLink(url)?.kind === "tiktok_short" || /\\/photo\\/\\d/.test(url)));');
    // Charte d'homogénéité (R25, 16 décembre 2026) : l'attente commune des médias (components/media-preparing.tsx) ;
    // « post » y dit « Ouverture de la publication… », « video » « Préparation de la vidéo… ».
    expect(screen).toContain('<MediaPreparing kind={neutralOpening ? "post" : "video"}');
  });

  it("refusé : la phrase d'ouverture qui ne regarde que les /p/ d'Instagram", () => {
    expect(screen).not.toContain("{post ? t.player.postOpening : t.player.opening}");
  });
});
