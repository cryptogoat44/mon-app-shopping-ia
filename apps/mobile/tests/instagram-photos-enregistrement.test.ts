import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { IG_PILOT_SETTINGS, instagramPilotScript } from "../src/lib/instagram-frame-script";

// Build 10, enregistrement d'écran du fondateur du 13 décembre 2026 (publication de photos Instagram, iPhone) :
// - « des blancs » : le cadre devenait tout blanc pendant les changements de photo, et des bandes blanches entouraient
//   la photo juste après. Cause : la carte d'Instagram pose `background-color: white` sur son cadre, et sur l'iPhone la
//   page cachée ne peint pas son propre fond sombre ;
// - « on ne voit clairement que c'est Instagram, il n'y a pas le logo en haut à gauche comme TikTok ».

const MOBILE = join(__dirname, "..");
const read = (...parts: string[]) => readFileSync(join(MOBILE, ...parts), "utf8");
const SCREEN = read("src", "components", "official-spot.tsx");
const STAGE = read("src", "components", "official-stage.tsx");

describe("photos Instagram : plus jamais de blanc dans le cadre", () => {
  it("le script pose un fond sombre VISIBLE sur tout le cadre, sous la photo et sous la copie d'un changement", () => {
    const script = instagramPilotScript("https://hote.example") ?? "";
    expect(script).toContain('backdrop = doc.createElement("div");');
    expect(script).toContain('put(backdrop, { visibility: "visible", position: "fixed", top: "0", left: "0", right: "0", bottom: "0", margin: "0", padding: "0", border: "0", background: S.background, "pointer-events": "none", "z-index": "2147483642" }, "shield");');
    // Sous la copie de la photo d'avant (2147483643), la copie de la photo demandée (2147483645) et la photo
    // (2147483646) ; le bouclier reste au-dessus de tout (2147483647).
    expect(script).toContain('ghost = copyOf(target, "2147483643");');
    expect(script).toContain('var copy = copyOf(element, "2147483645");');
    expect(script).toContain('"z-index": "2147483646"');
    expect(script).toContain('"z-index": "2147483647"');
    // Retiré par la page : remis ; jamais pris pour l'en-tête d'Instagram.
    expect(script).toContain("if (backdrop && backdrop.isConnected === false) (doc.body || doc.documentElement).appendChild(backdrop);");
    expect(script).toContain("if (child === shield || child === backdrop || child === target) continue;");
    expect(IG_PILOT_SETTINGS.background).toBe("#1E1C1A");
  });

  it("pendant un changement de photo, l'image de la photo d'avant reste à l'écran (le pont) jusqu'à celle de la nouvelle", () => {
    expect(SCREEN).toContain('if (platform === "instagram") bridgePosed();');
    expect(SCREEN).toContain("posed={posed ?? bridge}");
    // Le pont n'est qu'affiché : ni entourable, ni agrandi, ni cherché (seule l'image posée l'est).
    expect(SCREEN).toContain("traceAllowed={hook.frameConfirmed || posed !== null}");
    expect(SCREEN).toContain("const zoomEnabled = paused && revealed && layersShown && posed !== null && !scrubbing;");
    // Son fichier n'est pas effacé : le preneur l'efface quand la nouvelle image est écrite (ou à la sortie).
    const bridged = SCREEN.slice(SCREEN.indexOf("const bridgePosed = useCallback(() => {"), SCREEN.indexOf("}, [dropPosed]);"));
    expect(bridged).not.toContain("capturer.clear()");
    expect(bridged).toContain("if (kept?.early || (!kept && !bridgeRef.current)) return dropPosed();");
    // Il part dès que la nouvelle photo est à l'écran (quelques images peintes : 48 ms), et aussi avec la nouvelle
    // image, un échec de prise, et tout ce qui jette l'image posée.
    expect(SCREEN).toMatch(/setPosed\(next\);\s*setBridge\(null\);/);
    expect(SCREEN).toMatch(/setCaptureFailed\(true\);\s*setBridge\(null\);/);
    expect(SCREEN).toMatch(/setPosed\(null\);\s*\}\s*setBridge\(null\);\s*setCaptureFailed\(false\);\s*\}, \[capturer, forgetEarly\]\);/);
    expect(SCREEN).toContain("const BRIDGE_AFTER_MS = 48;");
    expect(SCREEN).toMatch(/bridgeTimer\.current = setTimeout\(\(\) => \{\s*bridgeTimer\.current = null;\s*setBridge\(null\);\s*\}, BRIDGE_AFTER_MS\);/);
    // Retour du fondateur (« quand je défile vite, je ne vois pas les images qui défilent ») : une fois lancé, le
    // retrait n'est pas annulé par le point suivant.
    expect(SCREEN).toContain("if (bridgeTimer.current || !hook.frameConfirmed || tk.pendingPhoto !== null) return;");
    // TikTok : inchangé (on y voit la photo glisser).
    expect(SCREEN).toContain("else dropPosed();");
  });
});

describe("photos et vidéos Instagram : le logo d'Instagram en haut à gauche, devant le compte", () => {
  it("le glyphe (carré arrondi, objectif, point), en blanc, puis le compte ; plus le mot « Instagram » à droite, sous le bouton des réglages", () => {
    expect(STAGE).toContain("<InstagramGlyph />");
    expect(STAGE).toContain('<Rect x={2.25} y={2.25} width={19.5} height={19.5} rx={5.5} fill="none" stroke={color.surNuit} strokeWidth={2} />');
    expect(STAGE).toContain('<Circle cx={12} cy={12} r={4.4} fill="none" stroke={color.surNuit} strokeWidth={2} />');
    expect(STAGE).toContain("<Circle cx={17.45} cy={6.55} r={1.25} fill={color.surNuit} />");
    expect(STAGE).not.toContain("p.badge.platform");
    // Build 11 (croquis 20, validé le 15 décembre 2026) : posés SUR l'image, dans une pastille sombre translucide en haut
    // à gauche (14 pt des bords), aux couleurs des jetons (le voile des images, le texte sur nuit).
    const badge = STAGE.slice(STAGE.indexOf("  badge: {"), STAGE.indexOf("},", STAGE.indexOf("  badge: {")));
    for (const rule of ['position: "absolute"', "top: 14", "left: 14", 'maxWidth: "75%"', "minHeight: 32", 'flexDirection: "row"', "gap: 8", "borderRadius: radius.full", "backgroundColor: color.voileImage"]) {
      expect(badge, rule).toContain(rule);
    }
    expect(STAGE).toContain("const GLYPH = 18;");
    // Charte d'homogénéité (R21) : 15 pt par son jeton, `secondary` (avant `font.caption + 2`, la même taille).
    expect(STAGE).toContain('badgeText: { flexShrink: 1, fontSize: font.secondary, fontWeight: "600", color: color.surNuit },');
    expect(SCREEN).toContain('badge={platform === "instagram" && !hook.card ? { account: shownHandle } : null}');
    // Décoratif : VoiceOver lit le compte et « Instagram » sous le cadre.
    expect(STAGE).toMatch(/style=\{styles\.badge\} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">\s*<InstagramGlyph \/>/);
  });
});

describe("photos Instagram, doigt qui glisse vite sur les points : chaque photo défile", () => {
  const DRIVER = read("src", "lib", "use-official-driver.ts");

  it("une photo demandée pendant un changement est montrée tout de suite par sa copie ; le carrousel ne rejoint que la dernière", () => {
    const script = instagramPilotScript("https://hote.example") ?? "";
    // Le carrousel d'Instagram est envoyé vers chaque photo demandée, aussitôt : il remet sa photo dans la page (il n'y
    // garde que la photo montrée et ses voisines), et sa copie s'affiche à la vérification suivante.
    expect(script).toMatch(/if \(settling && navList\) \{\s*goal = index;\s*pressTowards\(navList, heading, index\);\s*peek\(index\);\s*\} else queued = index;/);
    // Enregistrement d'écran du fondateur (la première photo réapparaissait entre deux photos) : la nouvelle copie
    // par-dessus, et les précédentes ne partent qu'une fois son image décodée (dessinée), 0,25 s au plus.
    expect(script).toMatch(/preview = copy;\s*layers\.push\(copy\);\s*whenPainted\(copy, function \(\) \{/);
    expect(script).toContain("copy.decode().then(once, once);");
    expect(script).toContain("setTimeout(once, S.paintMs);");
    // Le parcours en coulisse ne rend la photo au carrousel qu'une fois sa copie dessinée.
    expect(script).toMatch(/whenPainted\(ghost, function \(\) \{\s*if \(mine !== nav\) return;\s*walk\(list, origin\);/);
    // L'attente suit la dernière photo visée ; la photo d'une case traversée n'est jamais calée devant la copie.
    expect(script).toContain("var want = goal;");
    expect(script).toContain("if (media && loaded(media)) showPreview(media, want);");
    // Les flèches : dans la bande du carrousel lui-même (une photo éloignée n'est pas dans la page).
    expect(script).toContain("var rect = list.getBoundingClientRect();");
  });

  it("la prise d'image attend que la photo reste un instant (pas une prise par photo traversée)", () => {
    expect(DRIVER).toContain("export const IG_STILL_AFTER_MS = 180;");
    expect(DRIVER).toMatch(/if \(!ig\.canTrace\) return;\s*const timer = setTimeout\(\(\) => setStill\(\(value\) => value \+ 1\), stillAfter\);\s*return \(\) => clearTimeout\(timer\);\s*\}, \[ig\.canTrace, ig\.item\.index, stillAfter\]\);/);
    // Retour du build 14 (26 décembre 2026) : dans une publication MÊLÉE seulement, une photo rejointe attend d'être calée.
    expect(DRIVER).toContain("const arriving = igArriving(ig, mixed);");
    expect(DRIVER).toContain("const stillAfter = arriving ? IG_ARRIVAL_WAIT_MS : IG_STILL_AFTER_MS;");
    expect(DRIVER).toContain("export const IG_ARRIVAL_WAIT_MS = 900;");
  });
});

describe("ouverture d'une publication de photos Instagram : la mise en page des photos dès le début", () => {
  const GATE = read("src", "components", "official-gate.tsx");
  const PRECHECK = read("src", "components", "instagram-precheck-gate.tsx");
  const DRIVER = read("src", "lib", "use-official-driver.ts");

  it("la sorte lue par la pré-lecture est transmise au lecteur ; avant elle, celle du lien (« /p/ » : des photos le plus souvent)", () => {
    expect(PRECHECK).toContain("if (precheck.playable === true) setKnownKind(precheck.kind);");
    expect(SCREEN).toContain("const known = useContext(IgKnownKindContext);");
    expect(SCREEN).toContain('const guess = known ?? (rest.url && isInstagramPost(rest.url) ? "photos" : null);');
    expect(GATE).toContain('const guess = known ?? (isInstagramPost(url) ? "photos" : "video");');
    expect(GATE).toContain('(platform === "instagram" && isInstagramPost(canonicalUrl)) ? "photos" : "video";');
    expect(GATE).toContain("<InstagramWaiting platform={platform} url={url} handle={handle} openUrl={openUrl} since={openedAt} />");
  });

  it("une sorte devinée ne tient que tant que la page d'Instagram n'a rien dit : une vidéo annoncée l'emporte", () => {
    expect(DRIVER).toContain("const pageSaid = flags !== null || ig.media !== null;");
    expect(DRIVER).toContain('const guessed = !pageSaid && (input.guess === "photos" || input.guess === "mixed");');
    expect(DRIVER).toContain('const kind: OfficialKind = photosSeen.current || guessed ? "photos" : "video";');
    expect(DRIVER).toContain('const mixed = mixedSeen.current || (!pageSaid && input.guess === "mixed");');
  });
});

describe("entrée par un partage depuis une autre app : le lecteur sans à-coup", () => {
  const LAYOUT = read("src", "app", "(app)", "_layout.tsx");
  const ENTRY = read("src", "lib", "use-link-entry.ts");
  const HOME = read("src", "app", "(app)", "(tabs)", "index.tsx");

  it("le lecteur ouvert par un partage arrive en fondu (0,2 s), sans glisser depuis la droite ; ouvert autrement : inchangé", () => {
    expect(ENTRY).toContain('export const SHARED_LINK_ENTRY = "partage";');
    expect(ENTRY).toContain('params: source === "share" ? { url: step.url, entree: SHARED_LINK_ENTRY } : { url: step.url }');
    // Build 11, troisième vague : ouvert autrement, le geste de retour depuis le bord gauche (lib/back-gesture.ts) ;
    // l'entrée en fondu d'un partage est inchangée, geste coupé (il repartirait en fondu, sans suivre le doigt).
    expect(LAYOUT).toContain('options={({ route }) => (resultEntry(route.params) === SHARED_LINK_ENTRY ? { gestureEnabled: false, animation: "fade", animationDuration: duration.quick } : EDGE_BACK_GESTURE)}');
  });

  it("le Spotter ne se montre pas entre le démarrage et le lecteur ; de retour sur lui, il se montre de nouveau", () => {
    expect(HOME).toContain('const hiddenForShare = shareReading || pendingShared?.kind === "link" || entries.openingShared;');
    expect(HOME).toContain("const HIDDEN_FOR_SHARE: ViewStyle = { opacity: 0 };");
    // Relecture du build 10 : le focus ne rend l'écran visible que si aucune ouverture n'a commencé depuis qu'il a été quitté.
    expect(HOME).not.toContain("useFocusEffect(useCallback(() => setOpeningShared(false), []));");
    expect(HOME).toContain("if (left !== null && left === sharedOpenings.current) setOpeningShared(false);");
    expect(HOME).toContain("leftAtOpening.current = sharedOpenings.current;");
    expect(HOME).toMatch(/sharedOpenings\.current \+= 1;\s*setOpeningShared\(true\);\s*const outcome = await openLink\(item\.text, "share"\);\s*if \(outcome\.kind !== "opened"\) setOpeningShared\(false\);/);
  });
});

describe("vidéos Instagram (troisième enregistrement d'écran du fondateur) : la pause et la préparation", () => {
  const GATE = read("src", "components", "official-gate.tsx");

  it("la prise de la page qui ne montre que le fond sombre du lecteur est une image ratée (plus jamais un cadre sombre à la pause)", async () => {
    const { BLANK_LIMITS, isBlankFrame } = await import("../src/lib/player-state");
    const uniform = (value: number): FrameSampleLike => ({ gray: new Uint8Array(96 * 171).fill(value), width: 96, height: 171, colors: [] });
    // Le fond du lecteur (#1E1C1A, luminance ≈ 28), un peu plus ou moins clair selon l'écran : raté.
    for (const value of [17, 24, 28, 33, 39]) expect(isBlankFrame(uniform(value)), String(value)).toBe(true);
    expect(BLANK_LIMITS).toEqual({ blackP99Max: 24, whiteP1Min: 245, backdropP1Min: 16, backdropP99Max: 40 });
    // Une vraie image, même sombre, reste une image : des points plus clairs (un visage, un vêtement).
    const scene = uniform(28);
    for (let i = 0; i < scene.gray.length; i += 7) scene.gray[i] = 120;
    expect(isBlankFrame(scene)).toBe(false);
    // Un gris moyen uni (un mur) reste une image.
    expect(isBlankFrame(uniform(90))).toBe(false);
  });

  it("Instagram : une prise ratée (rien de dessiné encore) est retentée une fois, 0,4 s plus tard, avant d'afficher l'échec", () => {
    expect(SCREEN).toContain("const CAPTURE_RETRY_MS = 400;");
    expect(SCREEN).toMatch(/if \(platform === "instagram" && retriedStill\.current !== at\.still\) \{\s*retriedStill\.current = at\.still;/);
    // Relecture du build 10 : celui qui attendait la prise (cadre entouré) reçoit le résultat de la seconde.
    expect(SCREEN).toContain("resolve(alive.current && token === captureToken.current ? captureNowRef.current() : null);");
    expect(SCREEN).toContain("return await new Promise<Posed | null>((resolve) => {");
  });

  it("« Préparation… » part de l'ouverture du lien, pas de l'arrivée du lecteur (plus de cadre vide sans message)", () => {
    expect(GATE).toContain("const openedAt = useRef(Date.now()).current;");
    expect(GATE.match(/waitingSince=\{openedAt\}/g)).toHaveLength(2);
    expect(SCREEN).toContain("const mountedAt = useRef(waitingSince ?? Date.now()).current;");
    // Retours du build 14 : la même ; seule la vidéo d'une publication qui tarde à venir compte depuis sa demande.
    expect(SCREEN).toContain("const [veil, setVeil] = useState({ since: mountedAt, late: false });");
    expect(SCREEN).toContain("preparingSince={veil.since}");
  });
});

type FrameSampleLike = { gray: Uint8Array; width: number; height: number; colors: number[] };
