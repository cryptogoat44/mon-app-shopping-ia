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
    // Décision du fondateur du 16 décembre 2026 (au soir) : plus de vidéo sur cet écran (ni aperçu, ni cadre de l'IA).
    // Nouveau look (version 8) : l'image en grand pour entourer (`largePhoto`) ; sa hauteur reste calculée par le bloc.
    expect(launch).toContain("const question = useSpotQuestion({ media, params, zone, imageSize, largePhoto: true });");
    expect(launch).toContain("height={photoHeight}");
    for (const gone of ["useSpotLaunch(", "photoFrameHeight(", "useSmoothHeight(", "useNamedPieceAi(", "useSearchLimits(", "<AskView", "<PhaseContent", "Keyboard.addListener"]) {
      expect(launch, gone).not.toContain(gone);
    }
    // Ce qui est à l'écran reste à l'écran : sa zone, sa photo, le brouillon abandonné au départ. Décision du fondateur du
    // 16 décembre 2026 (au soir) : une vidéo ne passe plus par cet écran (une adresse d'avant mène au choix du moment) ;
    // c'est l'écran du moment qui la tient ouverte.
    expect(launch).toContain("useEffect(() => leaveLaunchScreen, []);");
    expect(launch).toContain('if (source !== "photo") return <Redirect href="/spot/video" />;');
    expect(launch).not.toContain("getSpotVideo");
    expect(code("src/app/(app)/spot/video.tsx")).toContain("holdSpotVideo();");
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
    // Décision du fondateur du 16 décembre 2026 (au soir) : plus d'analyse d'une vidéo par l'IA, donc plus de son attente
    // (« Spotto repère la pièce… ») : toujours l'identification de la zone entourée, comme une photo.
    expect(view).not.toContain("SLOW_VIDEO_MS");
    expect(view).toContain("const SLOW_PHOTO_MS = 20_000;");
    expect(view).toContain('if (flow.phase.kind !== "working") return null;');
    expect(view).toContain("title={t.analysis.title}");
    expect(view).toContain('query=""');
    expect(view).toContain("usual={t.analysis.usual}");
    expect(view).toContain("slowAfterMs={SLOW_PHOTO_MS}");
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

  // Décision du fondateur du 16 décembre 2026 (au soir) : l'accord de l'IA, « pièce non repérée », la panne de l'analyse
  // et la préparation d'un moment de l'IA n'existent plus.
  it("chaque état du lancement a sa vue (question, recherche à vérifier) ; refusé : les états de l'analyse automatique d'une vidéo", () => {
    for (const kind of ['case "ask":', 'case "working":', 'case "unsettled":']) {
      expect(view, kind).toContain(kind);
    }
    for (const gone of ['case "consent":', 'case "not_found":', 'case "failed":', 'case "prepare_failed":', "ConsentView", "videoAuto"]) {
      expect(view, gone).not.toContain(gone);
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
