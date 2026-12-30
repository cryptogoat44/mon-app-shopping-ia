// Retours du build 5 (2 décembre 2026), lot « entourer », partie A : préciser
// la pièce. Les mots du fondateur : « le préciser n'est pas assez visible. Et
// lorsqu'on clique dessus, on ne peut pas en ressortir. Et en plus de ça,
// l'effet fondu en bas de l'encadré quand il faut taper, je n'en suis pas fan
// du tout. Il faut vraiment que les gens puissent savoir que si ils ne
// précisent pas lorsqu'il y a 2 éléments, eh bien la recherche ne va pas être
// bonne. » Et sa règle de la nuit du 2 décembre : « Note au toucher, mais je
// ne veux pas que ça gâche la possibilité de voir le bouton pour spotter. »
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  photoFrameHeight,
  photoLevel,
  photoWordsMode,
  photoWordsNoteShown,
  searchButtonVisible,
  PHOTO_MIN_HEIGHT_NOTED,
  type PhotoFrameInput,
  type PhotoLevel,
} from "../src/lib/words-outcome";
import { shopWordsAllowed } from "../src/lib/spot-draft";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

const code = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
const views = code("src/components/spot-launch-views.tsx");
const launch = code("src/app/(app)/spot/lancer.tsx");
// Lot « socle » du build 7 : le bloc « question » (sous l'image) et ses hauteurs ont quitté lancer.tsx.
const question = code("src/lib/use-spot-question.ts");
const questionView = code("src/components/spot-question.tsx");
const words = views.slice(views.indexOf("function PhotoWords("), views.indexOf("/** Lot 7B : l'accord, une phrase et deux boutons"));
const styleOf = (name: string) => {
  const start = views.indexOf(`\n  ${name}: {`);
  return views.slice(start, views.indexOf("},", start) + 2);
};

describe("toujours visible : plus de lien à ouvrir", () => {
  it("permis : le bloc est là avant tout tracé, petite zone, zone large, toute l'image (le mode ne dépend que des interrupteurs)", () => {
    expect(photoWordsMode({ fieldAlways: false, whenWide: true })).toBe("field");
    expect(question).toContain("const wordsMode: PhotoWordsMode = photoWordsMode({ fieldAlways: SPOT_WORDS_FIELD, whenWide: wordsWhenWide });");
  });

  it("refusé : le lien « Préciser la pièce », l'ouverture et le focus forcé (wordsOpened, focusWords, focusOnShow)", () => {
    for (const gone of ["spot-name-piece", "nameThePiece", "focusOnShow", "onOpen"]) expect(views).not.toContain(gone);
    for (const gone of ["wordsOpened", "focusWords", "openWords"]) for (const file of [launch, question, questionView]) expect(file).not.toContain(gone);
  });

  it("les deux lignes au-dessus du champ, la question en texte courant à l'encre ; refusé : en petit texte discret", () => {
    // 30 décembre 2026 : la seconde ligne dit aussi où en est la pièce écrite (repérée, pas repérée).
    const second = words.indexOf("{status ?? t.launch.wordsRisk}");
    expect(words.indexOf("{t.launch.wordsWideQuestion}")).toBeLessThan(second);
    expect(second).toBeLessThan(words.indexOf("<QueryInput"));
    expect(styleOf("wordsQuestion")).toContain("fontSize: font.secondary");
    expect(styleOf("wordsQuestion")).toContain("color: color.encre");
    expect(styleOf("wordsQuestion")).not.toContain("font.caption");
  });

  it("le clavier ne s'ouvre jamais tout seul ; le champ garde le texte gris « Facultatif · … »", () => {
    expect(words).not.toContain("autoFocus");
    expect(words).toContain("placeholder={t.launch.photoWordsOptional}");
    expect(words).toContain("shortPlaceholder={t.launch.photoWordsExample}");
  });
});

describe("la note au toucher du champ, et tant qu'il contient des mots", () => {
  it("refusé : champ au repos et vide ; permis : champ touché, ou des mots (même champ quitté)", () => {
    expect(photoWordsNoteShown({ focused: false, query: "" })).toBe(false);
    expect(photoWordsNoteShown({ focused: false, query: "   " })).toBe(false);
    expect(photoWordsNoteShown({ focused: true, query: "" })).toBe(true);
    expect(photoWordsNoteShown({ focused: false, query: "pantalon rose" })).toBe(true);
  });

  it("des mots au lancement → la note est affichée : les mots ne partent vers les boutiques que si elle l'était", () => {
    expect(question).toContain("const noteShown = photoWordsNoteShown({ focused: wordsFocused, query });");
    expect(question).toContain('const shopsNoteShown = wordsMode === "field" && noteShown && wordsPrompt?.shopsNote === true');
    expect(shopWordsAllowed({ words: "pantalon rose", wordsShopAnnounced: false })).toBe(false);
    expect(shopWordsAllowed({ words: "pantalon rose", wordsShopAnnounced: true })).toBe(true);
  });

  it("la note et l'accord de l'IA ne changent pas d'un mot ; la note est rendue seulement si noteShown", () => {
    expect(words).toContain("{prompt.noteShown ? <Text style={styles.photoNote}>{photoWordsNoteText(ask, prompt)}</Text> : null}");
    expect(fr.launch.namedPieceConsent).toContain("Pour isoler la pièce que vous nommez");
    expect(fr.launch.photoWordsAiShopNote.startsWith("Vos mots et la zone entourée sont analysés par une IA (Anthropic)")).toBe(true);
  });
});

describe("en sortir en un geste ; les mots restent", () => {
  it("la touche du clavier est « OK » (done) et ferme le clavier ; refusé : elle lance la recherche", () => {
    expect(words).toContain('returnKeyType="done"');
    expect(words).toContain("onSubmit={() => Keyboard.dismiss()}");
    expect(words).not.toContain("onLaunch");
    // Les autres champs gardent « Rechercher » (valeur par défaut).
    expect(views).toContain('returnKeyType = "search",');
  });

  it("un toucher sur le titre, la photo ou « Utiliser toute l'image » ferme seulement le clavier (voile posé seulement champ touché)", () => {
    const shield = launch.slice(launch.indexOf("{wordsFocused ? ("), launch.indexOf('testID="spot-words-shield"'));
    expect(shield).toContain("style={StyleSheet.absoluteFill}");
    expect(shield).toContain("Keyboard.dismiss();\n                  setWordsFocused(false);");
    // Le voile est APRÈS la photo, dans le même cadre : il la recouvre, et rien d'autre (le bouton reste touchable).
    expect(launch.indexOf('testID="spot-words-shield"')).toBeGreaterThan(launch.indexOf("<PhotoFrame"));
    expect(launch.indexOf('testID="spot-words-shield"')).toBeLessThan(launch.indexOf("<SpotQuestion question={question}"));
  });

  it("un glissé de la page ferme le clavier ; les touchers sur les boutons passent, clavier ouvert", () => {
    // Sur le site, react-native-web fermerait le clavier à tout défilement (même celui de la photo qui rétrécit).
    expect(launch).toContain('keyboardDismissMode={Platform.OS === "web" ? "none" : "on-drag"}');
    expect(launch).toContain('keyboardShouldPersistTaps="handled"');
  });

  it("refusé : effacer les mots en quittant le champ", () => {
    for (const file of [launch, question]) expect(file).not.toMatch(/setQuery\(""\)[^\n]*[Ff]ocus/);
    expect(views).toContain("onFocusChange?.(false);");
    expect(words).not.toContain('onQuery("")');
  });
});

describe("plus de fondu : un contour entier", () => {
  // Charte d'homogénéité (R8, 16 décembre 2026) : l'aspect du champ commun (components/text-field.tsx) : un filet fin sur
  // les quatre côtés dans les deux thèmes, le bord à l'encre au toucher (comme les champs de connexion).
  it("un filet sur les quatre côtés, dans les deux thèmes ; refusé : un côté à 0 ou un contour réservé au thème clair", () => {
    const input = styleOf("input");
    expect(input).toContain("borderWidth: StyleSheet.hairlineWidth,");
    expect(input).not.toContain("borderBottomWidth");
    expect(input).not.toContain("getActiveScheme");
  });

  it("au toucher, le bord passe à l'encre (le champ commun)", () => {
    expect(styleOf("inputFocused")).toBe("\n  inputFocused: { borderWidth: 1, borderColor: color.encre },");
  });
});

// RÈGLE DURE du fondateur : « Chercher cette pièce » entièrement visible et
// touchable, quoi qu'il arrive. Hauteurs utiles (fenêtre moins les marges de
// l'iPhone) : 390 × 844 → 763 ; 375 × 667 → 647 ; 320 × 568 → 548. Part de la
// fenêtre utile cachée par le clavier français avec la barre de suggestions :
// 302 (336 moins la barre d'accueil de 34), 260, 253. Mesures du banc (site) :
// les deux lignes 40 (70 à 320), la note IA et boutiques 112 (148 à 320), la
// place de l'accord 124 (160 à 320). Sous le bouton : la marge du bas, 48.
describe("RÈGLE DURE : « Chercher cette pièce » reste entièrement visible", () => {
  const screens = [
    { name: "390 × 844", available: 763, keyboard: 302, lines: 40, note: 112, consent: 124 },
    { name: "375 × 667", available: 647, keyboard: 260, lines: 40, note: 112, consent: 124 },
    { name: "320 × 568", available: 548, keyboard: 253, lines: 70, note: 148, consent: 160 },
  ];
  const input = (screen: (typeof screens)[number], level: PhotoLevel): PhotoFrameInput => ({
    available: screen.available,
    level,
    context: 0,
    hint: 0,
    lines: screen.lines,
    note: screen.note,
    consent: screen.consent,
  });
  const visible = (screen: (typeof screens)[number], level: PhotoLevel, photo: number, keyboard: number, scrolledToEnd: boolean) =>
    searchButtonVisible({ ...input(screen, level), photo, keyboard, after: 48, scrolledToEnd });

  it("au repos (deux lignes et champ) : visible sans défiler sur les trois écrans", () => {
    for (const screen of screens) expect(visible(screen, "field", photoFrameHeight(input(screen, "field")), 0, false), screen.name).toBe(true);
  });

  it("la note et l'accord apparaissent : la PHOTO rétrécit et le bouton reste visible sans défiler (390 × 844, 375 × 667)", () => {
    for (const screen of screens.slice(0, 2)) {
      const noted = photoFrameHeight(input(screen, "noted"));
      expect(noted, screen.name).toBeLessThan(photoFrameHeight(input(screen, "field")));
      expect(noted, screen.name).toBeGreaterThanOrEqual(PHOTO_MIN_HEIGHT_NOTED);
      expect(visible(screen, "noted", noted, 0, false), screen.name).toBe(true);
    }
  });

  it("refusé : la note qui apparaît sans que la photo rétrécisse (photo de repos) pousse le bouton hors de l'écran", () => {
    for (const screen of screens) expect(visible(screen, "noted", photoFrameHeight(input(screen, "field")), 0, false), screen.name).toBe(false);
  });

  it("clavier ouvert : refusé sans défilement (le bouton sous le clavier) ; permis : la page descendue jusqu'au bouton", () => {
    for (const screen of screens) {
      const noted = photoFrameHeight(input(screen, "noted"));
      expect(visible(screen, "noted", noted, screen.keyboard, false), screen.name).toBe(false);
      expect(visible(screen, "noted", noted, screen.keyboard, true), screen.name).toBe(true);
    }
  });

  it("320 × 568 avec l'accord, ou très grand texte : la photo à son plancher, puis l'écran descend jusqu'au bouton", () => {
    const small = screens[2]!;
    const noted = photoFrameHeight(input(small, "noted"));
    expect(noted).toBe(PHOTO_MIN_HEIGHT_NOTED);
    expect(visible(small, "noted", noted, 0, true)).toBe(true);
    const huge = { ...small, lines: 120, note: 260, consent: 230 };
    expect(visible(huge, "noted", photoFrameHeight(input(huge, "noted")), 0, true)).toBe(true);
  });

  it("à l'écran : la page descend au clavier, quand elle grandit clavier ouvert, et en secours après un changement de taille", () => {
    expect(question).toContain("keyboardShown.current = true;");
    expect(question).toContain("if (grew && keyboardShown.current) scrollRef.current?.scrollToEnd({ animated: !reduceMotionNow() });");
    // Où aller (descendre, ou remonter quand tout tient de nouveau) : lib/words-outcome.ts, tests/retours-simulateur-look.test.ts.
    expect(question).toContain("pageForButton({ overflow: y + height - screenBottom, scrollY: scrollY.current, moved: movedForButton.current })");
    expect(question).toContain("scrollRef.current?.scrollTo({ y: next, animated: !reduceMotionNow() });");
    // Le bas du bouton est suivi : dès qu'il bouge (note, accord, grand texte), la page posée, l'écran descend jusqu'à lui.
    expect(question).toContain("launchButton.current?.measureInWindow(");
    // L'écran branche le suivi de sa page sur le bloc (sa position et sa hauteur).
    expect(launch).toContain("onScroll={question.onScroll}");
    expect(launch).toContain("onContentSizeChange={question.onContentSizeChange}");
    expect(questionView).toContain("buttonRef: launchButton,");
    expect(question).toContain("if (keyboardShown.current) return;");
    expect(views).toContain("ref={p.buttonRef}");
    // La place de l'accord est comptée avec la note : un seul mouvement de la photo.
    expect(question).toContain("consent: level === \"noted\" && consentPossible ? contextHeights.consent : 0,");
    // Le bouton n'est jamais lié aux mots, à la note ni au focus.
    expect(question).toContain("canLaunch: zoneReady(zone),");
  });

  it("la photo ne change jamais de taille quand le doigt se lève : le niveau ne lit ni la zone ni le tracé", () => {
    expect(question).toContain("const level = photoLevel({ fieldAlways: SPOT_WORDS_FIELD, whenWide: wordsWhenWide, noteShown });");
    for (const file of [launch, question]) expect(file).not.toContain("notedOnce");
  });

  it("refusé : la photo reste rétrécie après un toucher curieux du champ ; permis : rétrécie tant que des mots sont écrits", () => {
    const level = (focused: boolean, query: string) => photoLevel({ fieldAlways: false, whenWide: true, noteShown: photoWordsNoteShown({ focused, query }) });
    expect(level(true, "")).toBe("noted");
    expect(level(false, "")).toBe("field");
    expect(level(false, "le pantalon rose")).toBe("noted");
  });

  it("la consigne sous le titre : sa place ne diminue jamais (refusé : la photo grandit quand la consigne de l'IA cède la place)", () => {
    const measure = question.slice(question.indexOf("const measureCaption = useCallback("), question.indexOf("const [query, setQuery]"));
    expect(measure).toContain("const measureCaption = useCallback(");
    expect(measure).toContain("height <= previous.caption + 1 ? previous : { ...previous, caption: height }");
    expect(measure).not.toContain('measureAsk("caption", height)');
    // Permis : les autres parties mesurées suivent leur hauteur réelle, dans les deux sens.
    expect(question).toContain("Math.abs(previous[part] - height) < 1 ? previous : { ...previous, [part]: height }");
  });

  it("le champ quitte l'écran (attente, accord, résultat) : il n'est plus touché, le voile ne reste pas sur la photo", () => {
    expect(question).toContain('if (flow.phase.kind !== "ask") setWordsFocused(false);');
    // Permis : à la question, seul le champ dit s'il est touché.
    expect(question).toContain("onFocusChange: setWordsFocused");
  });
});

describe("textes FR et EN, mot pour mot", () => {
  it("la question (inchangée), le risque et le texte gris du champ", () => {
    expect(fr.launch.wordsWideQuestion).toBe("Plusieurs pièces dans la zone ? Précisez laquelle.");
    expect(en.launch.wordsWideQuestion).toBe("Several pieces in the area? Say which one.");
    expect(fr.launch.wordsRisk).toBe("Sans précision, la recherche peut se tromper de pièce.");
    expect(en.launch.wordsRisk).toBe("Without it, the search may pick the wrong piece.");
    expect(fr.launch.photoWordsOptional).toBe("Facultatif · ex. le pantalon rose");
    expect(en.launch.photoWordsOptional).toBe("Optional · e.g. the pink pants");
  });
});
