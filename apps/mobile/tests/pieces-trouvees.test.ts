import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { ANALYTICS_EVENTS, sanitizeProps } from "../src/lib/analytics-events";
import { ApiError } from "../src/lib/api-error";
import { ATTEST_RETRY_MS, PROBABLE_SOURCES, attestLineAfter, attestLineShown, attestWithRetry, foundPiecesOff, readFoundPieceDetail, readFoundPieces } from "../src/lib/found-pieces";
import { PROBABLE_PIECE_ATTEST } from "../src/lib/player-flags";

// Build 9, lot « Instagram prévisible » : la carte « À voir dans Instagram », les pièces déjà trouvées depuis la vidéo,
// la page d'une pièce et « C'est bien cette pièce » sur ses propres résultats. Logique pure exécutée ; écrans lus
// dans le source (pas de rendu de composants ici : vitest.config.ts).

const SRC = join(__dirname, "../src");
const read = (path: string) => readFileSync(join(SRC, path), "utf8");
const KEY = "a".repeat(64);
const piece = (extra: Record<string, unknown> = {}) => ({
  productKey: KEY,
  productName: "Sac besace en cuir cognac",
  brand: null,
  imageUrl: "https://images.example/sac.jpg",
  priceMin: 89,
  currency: "EUR",
  merchantName: "Maison Orme",
  merchantUrl: "https://boutique.example/sac",
  isAffiliate: false,
  finders: 12,
  confirmations: 0,
  ...extra,
});

describe("réponses du serveur, relues avant d'être affichées", () => {
  it("permis : les pièces dans l'ordre du serveur, 12 au plus", () => {
    const list = readFoundPieces({ link: null, pieces: [piece(), piece({ productKey: "b".repeat(64), productName: "Veste croisée kaki", finders: 7 })] });
    expect(list.map((one) => one.productName)).toEqual(["Sac besace en cuir cognac", "Veste croisée kaki"]);
    expect(readFoundPieces({ pieces: Array.from({ length: 20 }, () => piece()) })).toHaveLength(12);
  });

  it("refusé : une pièce sans clé valide, sans nom, sans image ou avec un lien qui n'est pas web est écartée ; une réponse illisible ne donne rien", () => {
    const bad = [piece({ productKey: "pas-une-cle" }), piece({ productName: "" }), piece({ imageUrl: null }), piece({ merchantUrl: "javascript:alert(1)" })];
    expect(readFoundPieces({ pieces: bad })).toEqual([]);
    expect(readFoundPieces(null)).toEqual([]);
    expect(readFoundPieces({ pieces: "x" })).toEqual([]);
    // Nombres absurdes : ramenés à ce qui peut s'afficher.
    expect(readFoundPieces({ pieces: [piece({ finders: -3, confirmations: 1.5, priceMin: "89" })] })[0]).toMatchObject({ finders: 1, confirmations: 0, priceMin: null });
  });

  it("la page d'une pièce : la pièce, ses autres boutiques, le jour des prix ; illisible → null", () => {
    const detail = readFoundPieceDetail({ piece: piece(), offers: [{ productName: "Sac", brand: null, imageUrl: "https://images.example/b.jpg", priceValue: 92, currency: "EUR", merchantName: "Galeries du Port", merchantUrl: "https://port.example/sac", isAffiliate: true }, { productName: "" }], notedOn: "2026-12-03" });
    expect(detail?.offers).toEqual([{ productName: "Sac", brand: null, imageUrl: "https://images.example/b.jpg", priceValue: 92, currency: "EUR", merchantName: "Galeries du Port", merchantUrl: "https://port.example/sac", isAffiliate: true, mark: null }]);
    expect(detail?.notedOn).toBe("2026-12-03");
    expect(readFoundPieceDetail({ piece: piece(), offers: [], notedOn: "3 décembre" })).toBeNull();
    expect(readFoundPieceDetail({ piece: piece({ productKey: "x" }), offers: [], notedOn: "2026-12-03" })).toBeNull();
  });

  it("la mention des boutiques douteuses d'une offre (« Prix inhabituellement bas »…) est gardée ; une valeur inconnue est ignorée", () => {
    const offer = (mark: unknown) => ({ productName: "Sac", brand: null, imageUrl: "https://images.example/b.jpg", priceValue: 20, currency: "EUR", merchantName: "Comptoir", merchantUrl: "https://comptoir.example/sac", isAffiliate: false, mark });
    const detail = readFoundPieceDetail({ piece: piece(), offers: [offer("unusual_price"), offer("official_shop"), offer("vraie boutique"), offer(undefined)], notedOn: "2026-12-04" });
    expect(detail?.offers.map((one) => one.mark)).toEqual(["unusual_price", "official_shop", null, null]);
  });

  it("serveur coupé ou plus ancien : « found_pieces_off », « video_memory_unavailable » et « Not Found » (adresse inconnue d'un serveur d'avant) veulent dire « rien à montrer »", () => {
    for (const error of ["found_pieces_off", "video_memory_unavailable", "Not Found"]) expect(foundPiecesOff(new ApiError(404, { error, message: "x" })), error).toBe(true);
    // Refusé : une autre erreur reste une erreur (« Réessayer »).
    expect(foundPiecesOff(new ApiError(404, { error: "video_product_not_found", message: "x" }))).toBe(false);
    expect(foundPiecesOff(new ApiError(500, { error: "internal_error", message: "x" }))).toBe(false);
    expect(foundPiecesOff(new ApiError(503, { error: "Not Found", message: "x" }))).toBe(false);
    expect(foundPiecesOff(new TypeError("Network request failed"))).toBe(false);
    const api = read("lib/api.ts");
    expect(api).toContain("if (foundPiecesOff(error)) return null;");
    expect(api).toContain('if (foundPiecesOff(error)) return "off";');
    expect(api).not.toContain("function foundPiecesOff");
  });
});

describe("« C'est bien cette pièce » sous « Votre pièce » : lien probable seulement", () => {
  const base = { fromLaunch: true, hasResults: true, searchId: "5e000000-0000-4000-8000-000000000001" };
  it("permis : capture associée (share, visual_intelligence, app, web), recherche qui vient d'être lancée, avec des résultats", () => {
    expect(PROBABLE_SOURCES).toEqual(["share", "visual_intelligence", "app", "web"]);
    for (const source of PROBABLE_SOURCES) expect(attestLineShown({ ...base, source }, true), source).toBe(true);
  });

  it("refusé : depuis notre lecteur (lien déjà certain), sans vidéo, sans résultats, résultat rouvert, interrupteur éteint ; build 9 : allumé", () => {
    for (const source of ["tiktok_player", "instagram_player"] as const) expect(attestLineShown({ ...base, source }, true), source).toBe(false);
    expect(attestLineShown({ ...base, source: null }, true)).toBe(false);
    expect(attestLineShown({ ...base, source: "share", hasResults: false }, true)).toBe(false);
    expect(attestLineShown({ ...base, source: "share", fromLaunch: false }, true)).toBe(false);
    expect(attestLineShown({ ...base, source: "share", searchId: null }, true)).toBe(false);
    // Refusé : interrupteur éteint (paramètre de la règle).
    expect(attestLineShown({ ...base, source: "share" }, false)).toBe(false);
    // Build 9 (lot « branchement ») : allumé ; par défaut, la ligne apparaît pour un lien probable.
    expect(PROBABLE_PIECE_ATTEST).toBe(true);
    expect(attestLineShown({ ...base, source: "share" })).toBe(true);
  });

  it("« spot_not_found » (le spot part juste avant) : UNE nouvelle tentative après 1 s ; jamais plus ; une réponse nette n'en déclenche aucune", async () => {
    const wait = vi.fn(async () => {});
    const send = vi.fn().mockResolvedValueOnce("spot_not_found").mockResolvedValueOnce("attested");
    expect(await attestWithRetry(send, wait)).toBe("attested");
    expect(send).toHaveBeenCalledTimes(2);
    expect(wait).toHaveBeenCalledWith(ATTEST_RETRY_MS);
    expect(ATTEST_RETRY_MS).toBe(1_000);
    const twice = vi.fn().mockResolvedValue("spot_not_found");
    expect(await attestWithRetry(twice, wait)).toBe("spot_not_found");
    expect(twice).toHaveBeenCalledTimes(2);
    const once = vi.fn().mockResolvedValue("not_needed");
    expect(await attestWithRetry(once, wait)).toBe("not_needed");
    expect(once).toHaveBeenCalledTimes(1);
  });

  it("refusé : « spot_not_found » deux fois (sa recherche précédente sur cette vidéo est déjà notée) ou serveur coupé → la ligne disparaît, jamais la phrase d'échec", async () => {
    const wait = vi.fn(async () => {});
    const twice = vi.fn().mockResolvedValue("spot_not_found");
    expect(attestLineAfter(await attestWithRetry(twice, wait))).toBe("gone");
    const off = vi.fn().mockResolvedValue("off");
    expect(attestLineAfter(await attestWithRetry(off, wait))).toBe("gone");
    // Serveur coupé : aucune nouvelle tentative.
    expect(off).toHaveBeenCalledTimes(1);
    // Permis : la réponse du serveur donne le « Merci ».
    expect(attestLineAfter("attested")).toBe("done");
    expect(attestLineAfter("not_needed")).toBe("done");
    const line = read("components/video-attest-line.tsx");
    expect(line).toContain("setState(attestLineAfter(answer));");
    expect(line).toContain('if (state === "gone") return null;');
    // La phrase d'échec seulement pour un vrai échec (une erreur levée).
    expect(line.match(/setState\("failed"\)/g)).toHaveLength(1);
    expect(line.indexOf('setState("failed")')).toBeGreaterThan(line.indexOf("} catch {"));
  });

  it("la ligne est montée sur l'écran Résultat avec la vidéo lue au lancement, derrière PROBABLE_PIECE_ATTEST", () => {
    const result = read("app/(app)/spot/result.tsx");
    // Version 6 : la vidéo rangée au lancement avec le NUMÉRO de cette recherche (lib/your-piece.ts), jamais celle du
    // brouillon en cours, qui peut déjà être celui d'une autre pièce.
    expect(result).toContain("const [launch] = useState(() => launchNotes(shownSearchId));");
    expect(result).toContain("const [attestVideo] = useState(() => (fromLaunch.current ? (launch?.draft.video ?? null) : null));");
    expect(read("lib/use-spot-launch.ts")).toContain("rememberLaunch(outcome.searchId, getDraft(), launchedUri.current, getSpotVideo() !== null);");
    expect(result).toContain("<VideoAttestLine video={attestVideo} searchId={result.searchId} fromLaunch={fromLaunch.current} hasResults={allPieces(result).length > 0} />");
    const line = read("components/video-attest-line.tsx");
    expect(line).toContain("if (!video || !searchId || !attestLineShown({ fromLaunch, source: video.source, hasResults, searchId })) return null;");
    expect(line).toContain("attestWithRetry(() => attestVideoPiece(target))");
    expect(line).toContain("t.videoLink.confirm");
  });
});

describe("l'écran vidéo (build 9) : la pré-lecture tourne EN MÊME TEMPS que le lecteur officiel d'Instagram, dans l'app iPhone", () => {
  it("la porte entoure le lecteur officiel d'Instagram (OfficialGate) ; plus d'interrupteur ; jamais l'écran du build 8", () => {
    const official = read("components/official-gate.tsx");
    expect(official).toContain("<InstagramPrecheckGate url={stage.canonicalUrl} unplayable={stage.unplayable} onCard={onPreReadCard}>");
    expect(official.match(/<InstagramPrecheckGate/g)).toHaveLength(1);
    const screen = read("app/(app)/spot/lecteur.tsx");
    expect(screen).not.toMatch(/InstagramPrecheckGate|INSTAGRAM_ELSEWHERE_CARD/);
  });

  it("la porte : pré-lecture et pièces ensemble, attente de 1,5 s au plus, verdict tardif seulement compté, accord du lecteur d'Instagram exigé", () => {
    const gate = read("components/instagram-precheck-gate.tsx");
    expect(gate).toContain("export const IG_PRECHECK_WAIT_MS = 1_500;");
    expect(gate).toContain("loadPieces();\n    const timer = setTimeout(");
    expect(gate).toContain('track("ig_playability", { verdict: playabilityVerdict(precheck), source: "precheck", kind: playabilityKind(precheck), late: decided ? "yes" : "no" });\n      if (decided) return;');
    expect(gate).toContain("const consent = PLAYER_CONSENT_GATE ? (await readPlayerConsent()).instagram : true;");
    // Sans accord : aucune pré-lecture.
    expect(gate.indexOf("if (!consent) {")).toBeLessThan(gate.indexOf("await precheckInstagram(url"));
    // Le lecteur officiel est monté TOUT DE SUITE (sous son propre voile) ; la carte le remplace seulement si besoin.
    // Build 11 : avec le format lu et la fin de la pré-lecture (celui d'une publication attend cette fin : official-gate).
    expect(gate).toMatch(/if \(cardReason === null\)\s*return \(\s*<IgKnownKindContext\.Provider value=\{knownKind\}>\s*<IgPreReadContext\.Provider value=\{preRead\}>\{children\}<\/IgPreReadContext\.Provider>\s*<\/IgKnownKindContext\.Provider>\s*\);/);
    expect(gate).toContain('if (decision.show !== "card") return setState({ kind: "children" });');
    // L'appelant peut aussi demander la carte (Meta refuse l'intégration ; le script lit que la vidéo ne se lit pas ici).
    expect(gate).toContain('const cardReason = state.kind === "card" ? state.reason : unplayable;');
    // La phrase des 10 minutes est vraie : le lien est mis en attente quand la carte s'affiche (des deux façons).
    expect(gate.match(/void pendingVideoLinks\.hold\(\{ url: openUrl, platform: "instagram", creatorHandle: link\?\.creatorHandle \?\? null \}\);/g)).toHaveLength(2);
  });
});

describe("la carte « À voir dans Instagram »", () => {
  const card = read("components/instagram-elsewhere-card.tsx");

  it("l'ordre du serveur est gardé ; un toucher ouvre la page de la pièce avec le lien et la clé, et compte open_piece", () => {
    expect(card).toContain("{state.pieces.map((piece) => (\n            <FoundPieceRow key={piece.productKey} piece={piece} onPress={() => onOpen(piece)} />");
    expect(card).toContain('track("ig_not_playable_action", { action: "open_piece" });\n    router.push({ pathname: "/spot/piece-video", params: { url, key: piece.productKey } });');
    expect(card).not.toMatch(/\.sort\(/);
  });

  it("chaque état : chargement (squelette des lignes, pas de rond), vide, erreur ou hors ligne avec « Réessayer », section absente quand le serveur ne la donne pas", () => {
    expect(card).toContain('state.kind === "loading"');
    expect(card).not.toContain("ActivityIndicator");
    // Charte d'homogénéité (R25 et R16, 16 décembre 2026) : le squelette commun, puis l'état « erreur » commun.
    expect(card).toContain("<Skeleton style={styles.thumb} />");
    expect(card).toContain("t.videoLink.elsewhere.piecesEmpty");
    expect(card).toContain("<LoadFailure message={state.offline ? t.common.offline : t.videoLink.elsewhere.piecesFailed} onRetry={onRetry} />");
    expect(card).toContain('{pieces.kind !== "off" ? <FoundPiecesSection state={pieces} onRetry={onRetry} onOpen={openPiece} /> : null}');
  });

  it("une ligne = un seul libellé VoiceOver, rôle bouton, 44 points ; les liens de la carte aussi", () => {
    expect(card).toContain('accessibilityRole="button" accessibilityLabel={label}');
    expect(card).toContain("minHeight: size.touchTarget, padding: space.sm");
    expect(card).toContain('notThere: { marginTop: 10, minHeight: size.touchTarget, justifyContent: "center" }');
    expect(card).toContain("accessibilityState={{ expanded: stepsOpen }}");
  });

  it("ni nom ni image de l'autre personne : la carte ne reçoit que des pièces (aucun champ de membre)", () => {
    expect(card).not.toMatch(/username|userId|avatar|searchId/);
  });

  it("les gestes comptés : open_instagram, open_piece, screenshot_steps (à l'ouverture seulement), back (dans la porte)", () => {
    expect(card).toContain('track("ig_not_playable_action", { action: "open_instagram" });');
    expect(card).toContain('if (!stepsOpen) track("ig_not_playable_action", { action: "screenshot_steps" });');
    // Build 9 : la porte ne montre plus que la carte (le lecteur est monté sinon) : « back » y est toujours compté.
    expect(read("components/instagram-precheck-gate.tsx")).toContain('const back = () => {\n    track("ig_not_playable_action", { action: "back" });');
  });
});

describe("la page « La pièce trouvée depuis cette vidéo »", () => {
  const page = read("app/(app)/spot/piece-video.tsx");

  it("jamais « Votre pièce », jamais l'image de la recherche d'origine, jamais un identifiant", () => {
    expect(page).not.toMatch(/yourPiece|YourPiece|getDraft|searchId|matchId: piece|userId/);
    expect(page).toContain("matchId={null}");
  });

  it("le bouton marchand habituel (mention « Lien affilié » comprise) ; les autres boutiques par le même chemin", () => {
    expect(page).toContain('<MerchantLinkButton url={piece.merchantUrl} merchantName={piece.merchantName} matchId={null} context="result" isAffiliate={piece.isAffiliate} primary externalIcon />');
    expect(page).toContain('shop.open("result", () => openMerchantLink({ matchId: null, url: offer.merchantUrl, context: "result" }))');
    expect(page).toContain("t.result.complementTitleAi");
    // La mention des boutiques douteuses, hors de la zone du lien, comme sur la page look.
    expect(page).toContain("{offer.mark ? <OfferMarkNote piece={{ offerMark: offer.mark }} /> : null}");
    expect(page.indexOf("<OfferMarkNote")).toBeGreaterThan(page.indexOf("</Pressable>"));
  });

  it("chaque état : chargement (ligne fine), pièce plus montrée, erreur, hors ligne avec « Réessayer » ; prix datés du jour de la recherche", () => {
    // Charte d'homogénéité (R16 et R25, 16 décembre 2026) : le squelette de la page, l'état « erreur » commun, l'état vide
    // commun pour la pièce plus montrée (une phrase, UNE action).
    expect(page).toContain("<LoadFailure message={state.offline ? t.common.offline : t.common.genericError} onRetry={load} />");
    expect(page).toContain("<EmptyState title={t.videoLink.elsewhere.pieceGone}");
    expect(page).toContain("<Skeleton style={styles.skeletonButton} />");
    expect(page).not.toContain("ActivityIndicator");
    expect(page).toContain("t.videoLink.elsewhere.pieceTop(formatDayMonth(notedOn, locale))");
    expect(page).toContain("<ResultTabBar");
  });

  it("aucune nouvelle recherche, aucun crédit : la page ne lance rien d'autre que sa lecture", () => {
    expect(page).not.toMatch(/startSearch|launchSearch|identify|searchLaunched|uploadImage|beginPhotoSearch/);
    expect(page.match(/fetchFoundPiece\(/g)).toHaveLength(1);
  });
});

describe("textes (français et anglais, « vous »)", () => {
  const NB = " ";
  it("les deux langues ont les mêmes clés ; singulier et pluriel de « Trouvée par »", () => {
    expect(Object.keys(fr.videoLink.elsewhere).sort()).toEqual(Object.keys(en.videoLink.elsewhere).sort());
    expect(fr.videoLink.elsewhere.foundBy(1)).toBe(`Trouvée par 1${NB}personne depuis cette vidéo`);
    expect(fr.videoLink.elsewhere.foundBy(12)).toBe(`Trouvée par 12${NB}personnes depuis cette vidéo`);
    expect(en.videoLink.elsewhere.foundBy(1)).toBe("Found by 1 person from this video");
    expect(en.videoLink.elsewhere.foundBy(7)).toBe("Found by 7 people from this video");
  });

  it("mot pour mot, espaces insécables avant « : » et « ? »", () => {
    expect(fr.videoLink.elsewhere.title).toBe("À voir dans Instagram");
    expect(fr.videoLink.elsewhere.notThereLead).toBe(`Votre pièce n'y est pas${NB}?`);
    expect(fr.videoLink.elsewhere.attestThanks).toBe(`Merci${NB}: elle pourra être montrée, sans votre nom, aux personnes qui ouvrent cette vidéo.`);
    expect(fr.videoLink.elsewhere.heldCapture).toBe("Votre prochaine capture d'écran (dans les 10 minutes) sera associée à cette vidéo. Vous pourrez retirer ce lien.");
    expect(fr.videoLink.elsewhere.pieceTop("3 décembre")).toBe("Trouvée par la communauté Spotto · prix relevés le 3 décembre");
    expect(en.videoLink.elsewhere.pieceTop("December 3")).toBe("Found by the Spotto community · prices checked on December 3");
    // Jamais « vérifiés à l'instant » : rien n'est relu.
    for (const catalogue of [fr, en]) expect(JSON.stringify(catalogue.videoLink.elsewhere)).not.toMatch(/instant|verified/i);
  });
});

describe("statistiques : catalogue fermé", () => {
  it("ig_playability et ig_not_playable_action : seulement les valeurs de la liste, jamais de lien ni de « platform »", () => {
    expect(Object.keys(ANALYTICS_EVENTS.ig_playability).sort()).toEqual(["kind", "late", "source", "verdict"]);
    expect(Object.keys(ANALYTICS_EVENTS.ig_not_playable_action)).toEqual(["action"]);
    expect(sanitizeProps("ig_playability", { verdict: "music_locked", source: "precheck", kind: "unknown", late: "no", url: "https://www.instagram.com/reel/x/", platform: "instagram" })).toEqual({ verdict: "music_locked", source: "precheck", kind: "unknown", late: "no" });
    expect(sanitizeProps("ig_playability", { verdict: "https://exemple" })).toEqual({});
    expect(sanitizeProps("ig_not_playable_action", { action: "open_piece" })).toEqual({ action: "open_piece" });
    expect(sanitizeProps("ig_not_playable_action", { action: "Sac besace" })).toEqual({});
  });

  it("documentés dans STATISTIQUES.md", () => {
    const doc = readFileSync(join(__dirname, "../STATISTIQUES.md"), "utf8");
    for (const word of ["`ig_playability`", "`ig_not_playable_action`", "`music_locked`", "`login_wall`", "`page_changed`", "`late`", "`open_piece`", "`screenshot_steps`"]) expect(doc, word).toContain(word);
  });
});
