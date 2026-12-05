import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Lot « socle » du build 7 : le bloc « question » de « Entourez la pièce » (tout ce qui est sous l'image) sort de
// spot/lancer.tsx pour qu'un autre écran puisse l'afficher sous un autre média — sans rien changer à l'écran.
// Les règles elles-mêmes (hauteurs, accord de l'IA, mots, lancement) restent épinglées par leurs tests d'origine,
// qui lisent désormais lib/use-spot-question.ts et components/spot-question.tsx.

const code = (path: string) =>
  readFileSync(join(__dirname, "..", path), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
const launch = code("src/app/(app)/spot/lancer.tsx");
const question = code("src/lib/use-spot-question.ts");
const view = code("src/components/spot-question.tsx");

describe("lancer.tsx rend le bloc partagé, dans le même ordre qu'avant", () => {
  it("permis : l'avis des limites, puis l'image, puis la question ; refusé : la question rendue deux fois ou avant l'image", () => {
    const limits = launch.indexOf("<SpotQuestionLimits question={question} style={styles.limits} />");
    const photo = launch.indexOf("<PhotoFrame");
    const block = launch.indexOf("<SpotQuestion question={question} photoShown={Boolean(photoUri)} />");
    expect(limits).toBeGreaterThan(-1);
    expect(photo).toBeGreaterThan(limits);
    expect(block).toBeGreaterThan(photo);
    expect(launch.match(/<SpotQuestion /g)).toHaveLength(1);
  });

  it("l'écran ne recalcule rien du bloc : ni la hauteur de la photo, ni le lancement, ni la question", () => {
    expect(launch).toContain("const question = useSpotQuestion({ media, setMedia, params, preview, zone, zoneFromAi, imageSize });");
    expect(launch).toContain("height={photoHeight}");
    for (const gone of ["useSpotLaunch(", "photoFrameHeight(", "useSmoothHeight(", "useNamedPieceAi(", "useSearchLimits(", "<AskView", "<PhaseContent", "Keyboard.addListener"]) {
      expect(launch, gone).not.toContain(gone);
    }
    // Ce qui est à l'écran reste à l'écran : sa zone, sa photo, la vidéo tenue, le brouillon abandonné au départ.
    expect(launch).toContain("useEffect(() => leaveLaunchScreen, []);");
    expect(launch).toContain("holdSpotVideo();");
    expect(question).not.toContain("leaveLaunchScreen");
  });
});

describe("l'attente : un seul point du code", () => {
  it("permis : rendue par SpotQuestionWaiting seulement ; refusé : SpotWaitingScreen dans l'écran ou dans le hook", () => {
    expect(view.match(/<SpotWaitingScreen/g)).toHaveLength(1);
    expect(launch).not.toContain("SpotWaitingScreen");
    expect(question).not.toContain("SpotWaitingScreen");
    expect(launch).toContain('if (question.flow.phase.kind === "working") return <SpotQuestionWaiting question={question} />;');
    expect(launch.match(/<SpotQuestionWaiting/g)).toHaveLength(1);
  });

  it("la même attente qu'avant : titres, mots, durées avant « plus long que d'habitude », Annuler et Fermer", () => {
    expect(view).toContain("const SLOW_VIDEO_MS = 45_000;");
    expect(view).toContain("const SLOW_PHOTO_MS = 20_000;");
    expect(view).toContain('if (flow.phase.kind !== "working") return null;');
    expect(view).toContain("const identifying = !isVideo || Boolean(flow.waitingImage?.crop);");
    expect(view).toContain("title={identifying ? t.analysis.title : t.launch.waitingVideo}");
    expect(view).toContain('query={identifying ? "" : query}');
    expect(view).toContain("usual={isVideo ? t.launch.usualVideo : t.analysis.usual}");
    expect(view).toContain("slowAfterMs={isVideo ? SLOW_VIDEO_MS : SLOW_PHOTO_MS}");
    expect(view).toContain("onCancel={flow.cancel}");
    expect(view).toContain("onClose={flow.close}");
  });
});

describe("le bloc partagé", () => {
  it("permis : « Chercher cette pièce » désactivé quand les limites bloquent ; refusé : un lancement malgré elles", () => {
    expect(view).toContain("...(blocked ? { ...ask, canLaunch: false } : ask),");
    expect(view).toContain('return question.flow.phase.kind === "ask" && question.blocked ? <SearchLimitsNotice notice={question.limits.notice} style={style} /> : null;');
    expect(question).toContain('auto: params.auto === "1" && !blocked');
  });

  it("chaque état du lancement a sa vue (question, accord, pièce non trouvée, panne, préparation, recherche à vérifier)", () => {
    for (const kind of ['case "ask":', 'case "working":', 'case "consent":', 'case "not_found":', 'case "failed":', 'case "prepare_failed":', 'case "unsettled":']) {
      expect(view, kind).toContain(kind);
    }
  });

  it("le hook n'affiche rien (pas de JSX) et ne prend aucune bibliothèque de gestes ; refusé : react-native-gesture-handler ou Reanimated", () => {
    // Un fichier .ts : TypeScript y refuserait du JSX. Aucun rendu non plus par createElement.
    expect(question).not.toMatch(/return \(\s*</);
    expect(question).not.toContain("createElement");
    for (const file of [question, view, launch]) expect(file).not.toMatch(/react-native-gesture-handler|react-native-reanimated/);
  });

  it("ce que l'écran branche est rendu par le hook : hauteur de l'image, mesures, page, bouton suivi", () => {
    const returned = question.slice(question.indexOf("  return {\n    media,"), question.indexOf("export type SpotQuestionState"));
    for (const key of ["photoHeight,", "measureHint,", "measureCaption,", "measureAsk,", "wordsFocused,", "setWordsFocused,", "scrollRef,", "onScroll,", "onContentSizeChange,", "launchButton,", "flow,", "blocked,", "wordsWhenWide,"]) {
      expect(returned, key).toContain(key);
    }
  });
});
