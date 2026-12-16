// Retours du build 4 (fondateur, 29 novembre 2026) : « une seule voie »,
// entourer. Plus de champ des mots sur « Entourez la pièce », un conseil
// « Zone large » (jamais un blocage), l'image gardée jusqu'à la fermeture
// des résultats pour « Entourer une autre pièce », plus de clavier ouvert
// d'office.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WHOLE_IMAGE, zoneLooksWide } from "../src/lib/crop-geometry";
import { WHOLE_IMAGE_ZONE, zoneFromCrop } from "../src/lib/piece-trace";
import { KEEP_SEARCHED_IMAGE_UNTIL_CLOSE, SPOT_WORDS_FIELD } from "../src/lib/spot-flags";
import { clearDraft, discardSearchedImage, getDraft, leaveLaunchScreen, setDraftImageDiscarder, startDraft, updateDraft } from "../src/lib/spot-draft";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

const code = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");

/** Une zone tracée (le tracé lui-même importe peu ici : seule sa présence compte). */
const traced = (x: number, y: number, width: number, height: number) => zoneFromCrop({ x, y, width, height });

describe("conseil « Zone large » : règle géométrique pure", () => {
  it("refusé : une petite zone (une veste dans une photo)", () => {
    expect(zoneLooksWide(traced(0.3, 0.25, 0.4, 0.3))).toBe(false);
  });

  it("refusé : « Utiliser toute l'image », choix volontaire (zone sans tracé)", () => {
    expect(zoneLooksWide({ ...WHOLE_IMAGE_ZONE })).toBe(false);
    expect(zoneLooksWide({ crop: WHOLE_IMAGE, trace: null })).toBe(false);
  });

  it("refusé : aucune zone tracée", () => {
    expect(zoneLooksWide(null)).toBe(false);
  });

  it("permis : 60 % de la surface de l'image", () => {
    expect(zoneLooksWide(traced(0.1, 0.1, 0.8, 0.75))).toBe(true);
  });

  it("permis : une silhouette de 70 % de haut et 35 % de large ; refusé : 70 % de haut sur 20 % de large (une pièce longue et fine)", () => {
    expect(zoneLooksWide(traced(0.3, 0.1, 0.35, 0.7))).toBe(true);
    expect(zoneLooksWide(traced(0.4, 0.1, 0.2, 0.7))).toBe(false);
  });

  it("aux seuils : 55 % de la surface compte ; 54 % non (hauteur 60 %)", () => {
    expect(zoneLooksWide(traced(0, 0, 0.55, 1))).toBe(true);
    expect(zoneLooksWide(traced(0, 0, 0.9, 0.6))).toBe(false);
  });
});

describe("conseil « Zone large » : à l'écran", () => {
  const views = code("src/components/spot-launch-views.tsx");
  const launch = code("src/app/(app)/spot/lancer.tsx");
  // Lot « socle » du build 7 : la question et les hauteurs de « Entourez la pièce » vivent dans le bloc partagé.
  const question = code("src/lib/use-spot-question.ts");

  it("sous l'image, dans le cadre commun (photo, capture, image du lecteur, « Entourer une autre pièce »)", () => {
    const frame = views.slice(views.indexOf("export function PhotoFrame("), views.indexOf("function WideZoneHint("));
    const tracer = frame.indexOf("<PieceTracer");
    // Lot 7A : la taille de l'image compte aussi (règle « silhouette »).
    const hint = frame.indexOf("<WideZoneHint wide={wideHint && zoneLooksWide(zone, imageSize)}");
    expect(tracer).toBeGreaterThan(-1);
    expect(hint).toBeGreaterThan(tracer);
    expect(hint).toBeLessThan(frame.indexOf("t.targeting.wholeImage"));
  });

  it("seulement sur une zone tracée par le membre : refusé sur le cadre posé par l'IA (et par défaut), permis une fois que le membre a tracé", () => {
    const frame = views.slice(views.indexOf("export function PhotoFrame("), views.indexOf("function WideZoneHint("));
    expect(frame).toContain("wideHint = false,");
    // Lot 7A : avec la précision par écrit, la question « Plusieurs pièces… » au-dessus du champ remplace ce conseil sur cet écran.
    // Décision du fondateur du 16 décembre 2026 (au soir) : plus de cadre posé par l'IA sur le moment d'une vidéo ; la zone
    // est toujours celle du membre (par défaut, aucun conseil : PhotoFrame le garde éteint).
    expect(launch).toContain("wideHint={!wordsWhenWide}");
    expect(launch).not.toContain("zoneFromAi");
    // Ciblage : la zone est toujours celle du membre ; croquis 48 (16 décembre 2026) : le même bloc que la photo, donc la
    // même règle (la question « Plusieurs pièces… » remplace ce conseil avec la précision par écrit).
    const ciblage = code("src/app/(app)/spot/ciblage.tsx");
    expect(ciblage.slice(ciblage.indexOf("<PhotoFrame"), ciblage.indexOf("height={photoHeight}"))).toContain("wideHint={!wordsWhenWide}");
    // « N moments trouvés » (cadre de l'IA) : retiré au build 9 avec l'analyse d'un lien (plus aucun cadre posé par l'IA ici).
    expect(existsSync(join(__dirname, "../src/components/video-link-analysis.tsx"))).toBe(false);
  });

  it("jamais un blocage : « Chercher cette pièce » n'attend que la zone ; refusé : le bouton lié au conseil", () => {
    expect(question).toContain("canLaunch: zoneReady(zone),");
    // Lot 7A : la zone large décide du champ, jamais du bouton.
    for (const file of [launch, question]) expect(file).not.toMatch(/canLaunch:[^\n]*(zoneWide|zoneLooksWide|wordsMode)/);
  });

  it("annoncé une fois à VoiceOver, en région polie, sans prendre le focus", () => {
    const hint = views.slice(views.indexOf("function WideZoneHint("), views.indexOf("/** Le champ « Que cherchez-vous ? »"));
    expect(hint).toContain('accessibilityLiveRegion="polite"');
    expect(hint).toContain("if (!wide || announced.current) return;");
    expect(hint).toContain('if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(t.launch.wideZoneHint);');
    expect(hint).not.toMatch(/setAccessibilityFocus|autoFocus/);
  });

  it("sa hauteur est comptée : la photo rétrécit d'autant, le bouton reste visible sans défiler", () => {
    // Lot 7A (correction du tour 1) : le conseil et la pastille comptent toujours ; la note et la question au niveau
    // « champ » seulement, mesurées d'avance (lib/words-outcome.ts, photoFrameHeight). Retours du build 5 : la note au niveau « noted ».
    expect(question).toContain("context: contextHeights.context + captionExtra(");
    expect(question).toContain("hint: contextHeights.hint,");
    expect(question).toContain('note: level === "noted" ? contextHeights.note : 0,');
    expect(launch).toContain("onHintMeasure={measureHint}");
  });

  it("textes FR et EN, en « vous »", () => {
    expect(fr.launch.wideZoneHint).toBe("Zone large : entourez seulement la pièce, le résultat sera plus juste.");
    expect(en.launch.wideZoneHint).toBe("Wide area: circle only the piece for a more accurate result.");
  });
});

describe("une seule voie : plus de champ des mots sur « Entourez la pièce »", () => {
  const views = code("src/components/spot-launch-views.tsx");
  const ask = views.slice(views.indexOf("export function AskView("), views.indexOf("export function FallbackView("));
  // Lot « socle » du build 7 : les mots de départ sont choisis par le bloc partagé.
  const launch = code("src/lib/use-spot-question.ts");

  it("interrupteur éteint : ni le champ ni sa note ne sont rendus", () => {
    expect(SPOT_WORDS_FIELD).toBe(false);
    const guard = ask.indexOf("{SPOT_WORDS_FIELD ? (");
    expect(guard).toBeGreaterThan(-1);
    // Le champ et la note sont À L'INTÉRIEUR de la condition, avant le bouton.
    expect(ask.indexOf('testID="spot-photo-words"')).toBeGreaterThan(guard);
    expect(ask.indexOf("{p.linkWords ? t.launch.linkWordsNote : t.launch.photoWordsNote}")).toBeGreaterThan(guard);
    expect(ask.indexOf(") : null}", guard)).toBeGreaterThan(ask.indexOf("{p.linkWords ? t.launch.linkWordsNote : t.launch.photoWordsNote}"));
  });

  it("aucun mot n'est envoyé : ni ceux de l'adresse ni ceux du brouillon ; refusé : des mots invisibles qui partiraient ; permis : les mots du lien analysé par l'IA (textSearchIfNoPrice), tapés dans le lecteur", () => {
    const initial = launch.slice(launch.indexOf("function initialQuery("), launch.indexOf("/** La consigne sous le titre"));
    expect(initial).toContain("function initialQuery(");
    expect(code("src/app/(app)/spot/lancer.tsx")).not.toContain("initialQuery");
    // Lot 7A : avec SPOT_WORDS_WHEN_WIDE, les mots du brouillon reviennent, mais gardent le champ affiché (photoWordsMode : typed).
    const guard = initial.indexOf('if (!SPOT_WORDS_FIELD && !SPOT_WORDS_WHEN_WIDE && media.draft?.textSearchIfNoPrice !== true) return "";');
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(initial.indexOf('if (typeof param === "string") return param;'));
  });

  it("rien n'est détruit : le code du champ et la note de l'avocat restent dans le source, intacts", () => {
    expect(ask).toContain("placeholder={`${t.launch.photoLabel} · ${t.launch.photoPlaceholder}`}");
    expect(fr.launch.photoWordsNote).toBe(
      "Vos mots servent seulement à trier les propositions : ils ne partent pas avec l'image vers la recherche. Ils ne sont envoyés à un moteur de recherche que si vous lancez vous-même une recherche avec vos mots."
    );
    expect(en.launch.photoWordsNote).toContain("Your words are only used to sort the suggestions");
  });

  it("l'aide de l'écran reste « La recherche porte sur la zone que vous entourez. »", () => {
    expect(fr.targeting.caption).toContain("La recherche porte sur la zone que vous entourez.");
  });
});

describe("image gardée jusqu'à la fermeture des résultats (« Entourer une autre pièce »)", () => {
  const discard = vi.fn();
  const SNAPSHOT = "file:///cache/lecteur-instantane/a.jpg";
  const CAPTURE = "file:///cache/recherche-image/b.jpg";

  beforeEach(() => {
    setDraftImageDiscarder(discard);
    clearDraft();
    discard.mockReset();
  });

  it("interrupteur allumé (lot « textes juridiques » du build 5) : la politique dit que l'image reste jusqu'à la fermeture des résultats, plus « effacée dès que la recherche est partie »", () => {
    expect(KEEP_SEARCHED_IMAGE_UNTIL_CLOSE).toBe(true);
    expect(code("src/lib/spot-draft.ts")).toContain("keepUntilClose: boolean = KEEP_SEARCHED_IMAGE_UNTIL_CLOSE");
    const fr = code("src/legal/confidentialite.ts");
    const en = code("src/legal/confidentialite.en.ts");
    // Refusé : l'ancienne promesse, devenue fausse.
    expect(fr).not.toContain("elle est effacée de votre téléphone dès que la recherche est partie");
    expect(fr).not.toContain("la copie est supprimée une fois la recherche lancée");
    expect(en).not.toContain("it is deleted from your phone as soon as the search has started");
    expect(en).not.toContain("the copy is deleted once the search has started");
    // Permis : la nouvelle vérité, en français et en anglais.
    expect(fr).toContain("pour que vous puissiez entourer une autre pièce sur la même image");
    expect(fr).toContain("quand vous fermez les résultats, quand vous commencez une autre recherche ou quittez l'écran où vous entourez la pièce, ou, si l'app est fermée entre-temps, à son lancement suivant");
    expect(en).toContain("so that you can circle another piece on the same image");
    expect(en).toContain("when you close the results, when you start another search or leave the screen where you circle the piece, or, if the app is closed in the meantime, when it is next opened");
  });

  it("par défaut (allumé) : refusé, l'image effacée dès l'envoi ; permis, gardée tant que le brouillon la montre, puis effacée à « Fermer »", () => {
    const draft = startDraft({ searchId: null, localImageUri: SNAPSHOT, imageSize: null, discardImageAfterSearch: true });
    discardSearchedImage(draft);
    expect(discard).not.toHaveBeenCalled();
    expect(getDraft()?.localImageUri).toBe(SNAPSHOT);
    clearDraft();
    expect(discard).toHaveBeenCalledWith(SNAPSHOT);
  });

  it("allumé : l'image survit à l'envoi de la recherche, puis « Fermer » l'efface", () => {
    const draft = startDraft({ searchId: null, localImageUri: SNAPSHOT, imageSize: null, discardImageAfterSearch: true });
    discardSearchedImage(draft, true);
    expect(discard).not.toHaveBeenCalled();
    expect(getDraft()?.localImageUri).toBe(SNAPSHOT);
    clearDraft();
    expect(discard).toHaveBeenCalledWith(SNAPSHOT);
  });

  it("allumé : effacée au brouillon suivant", () => {
    const draft = startDraft({ searchId: null, localImageUri: CAPTURE, imageSize: null, discardImageAfterSearch: true });
    discardSearchedImage(draft, true);
    startDraft({ searchId: null, localImageUri: "file:///cache/photo.jpg", imageSize: null });
    expect(discard).toHaveBeenCalledWith(CAPTURE);
  });

  it("allumé : effacée quand « Entourez la pièce » est quitté", () => {
    const draft = startDraft({ searchId: null, localImageUri: CAPTURE, imageSize: null, discardImageAfterSearch: true });
    discardSearchedImage(draft, true);
    leaveLaunchScreen();
    expect(discard).toHaveBeenCalledWith(CAPTURE);
    expect(getDraft()).toBeNull();
  });

  it("allumé, réentourée puis relancée : toujours là pour un nouvel essai, effacée à « Fermer »", () => {
    startDraft({ searchId: null, localImageUri: SNAPSHOT, imageSize: null, discardImageAfterSearch: true });
    const reframed = updateDraft({ crop: { x: 0.2, y: 0.5, width: 0.3, height: 0.3 } })!;
    discardSearchedImage(reframed, true);
    expect(getDraft()?.localImageUri).toBe(SNAPSHOT);
    clearDraft();
    expect(discard).toHaveBeenCalledTimes(1);
  });

  it("allumé, mais le brouillon en cours ne montre plus cette image : effacée tout de suite (personne ne peut la réentourer)", () => {
    const searched = startDraft({ searchId: null, localImageUri: SNAPSHOT, imageSize: null, discardImageAfterSearch: true });
    updateDraft({ localImageUri: "file:///cache/autre.jpg" });
    discardSearchedImage(searched, true);
    expect(discard).toHaveBeenCalledWith(SNAPSHOT);
  });

  it("éteint : le comportement du build 4 (effacée dès l'envoi, « Recadrer » n'est plus proposé)", () => {
    const draft = startDraft({ searchId: null, localImageUri: SNAPSHOT, imageSize: null, discardImageAfterSearch: true });
    discardSearchedImage(draft, false);
    expect(discard).toHaveBeenCalledWith(SNAPSHOT);
    expect(getDraft()?.localImageUri).toBeNull();
    clearDraft();
    expect(discard).toHaveBeenCalledTimes(1);
  });

  it("dans les deux cas : jamais gardée après « Fermer » ; une photo choisie, jamais effacée", () => {
    for (const keep of [true, false]) {
      discard.mockReset();
      const draft = startDraft({ searchId: null, localImageUri: CAPTURE, imageSize: null, discardImageAfterSearch: true });
      discardSearchedImage(draft, keep);
      clearDraft();
      expect(discard).toHaveBeenCalledWith(CAPTURE);
      expect(getDraft()).toBeNull();
    }
    discard.mockReset();
    const photo = startDraft({ searchId: null, localImageUri: "file:///cache/photo.jpg", imageSize: null });
    discardSearchedImage(photo, false);
    expect(discard).not.toHaveBeenCalled();
  });

  it("ménage du lancement suivant (app fermée en plein parcours) : les deux dossiers sont vidés", () => {
    // Instantanés du lecteur : « lecteur-instantane/ » du cache, vidé au lancement.
    expect(code("src/app/_layout.tsx")).toContain("useEffect(clearPlayerSnapshots, []);");
    // Captures de la recherche d'image d'iOS : « recherche-image/ » du cache, vidé au lancement.
    const intake = code("src/lib/visual-search-intake.ts");
    const start = intake.slice(intake.indexOf("export function startVisualSearchIntake("));
    expect(start.indexOf("clearOldCopies();")).toBeGreaterThan(-1);
    expect(intake).toContain('const CACHE_FOLDER = "recherche-image";');
  });

  it("l'action s'appelle « Entourer une autre pièce » (FR) / « Circle another piece » (EN) ; refusé : « Recadrer »", () => {
    expect(fr.result.reframe).toBe("Entourer une autre pièce");
    expect(en.result.reframe).toBe("Circle another piece");
    expect(fr.result.reframe).not.toBe("Recadrer");
  });
});

describe("plus de clavier qui s'ouvre tout seul", () => {
  it("refusé : autoFocus sur la question d'une vidéo du téléphone et sur « Envoyer à un ami »", () => {
    for (const file of ["src/app/(app)/spot/lancer.tsx", "src/lib/use-spot-question.ts", "src/components/spot-question.tsx"]) expect(code(file)).not.toContain("autoFocus");
    const views = code("src/components/spot-launch-views.tsx");
    const askProps = views.slice(views.indexOf("export interface AskProps"), views.indexOf("export function AskView("));
    expect(askProps).not.toContain("autoFocus");
    // Décision du fondateur du 16 décembre 2026 (au soir) : la question d'une vidéo du téléphone (« Que cherchez-vous ? »,
    // pour l'IA) n'existe plus ; le champ des mots sous l'image ne s'ouvre jamais seul non plus.
    expect(views).not.toContain('testID="spot-query"');
    expect(views.slice(views.indexOf("export function AskView("), views.indexOf("export function FallbackView("))).not.toContain("autoFocus");
    expect(views.slice(views.indexOf("function PhotoWords("), views.indexOf("function NamedPieceConsent("))).not.toContain("autoFocus");
    expect(code("src/app/(app)/envoyer-envie.tsx")).not.toContain("autoFocus");
  });

  it("permis : les champs ouverts après un geste gardent leur clavier", () => {
    // « Rechercher un profil » (charte d'homogénéité, R5) : le champ de la recherche du Fil, ouvert d'emblée.
    expect(code("src/app/(app)/people-search.tsx")).toContain("useProfileSearch({ openAtStart: true })");
    expect(code("src/components/profile-search.tsx")).toContain("autoFocus");
    expect(code("src/components/wishlist-tools.tsx")).toContain("autoFocus={searchOpened}");
    expect(code("src/components/collection-name-sheet.tsx")).toContain("autoFocus");
    expect(code("src/app/(app)/vault-item/[id].tsx")).toContain("autoFocus");
  });
});
