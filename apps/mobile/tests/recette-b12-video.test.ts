import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Recette du build 12 dans le simulateur de l'iPhone (Mac du fondateur, 17 décembre 2026, tête bca9993), lot « vidéo » :
// - 40 (BLOQUANT) : après « Autre moment » ou « Une autre pièce de cette vidéo », la vidéo revenait SANS sa barre, sans
//   Lecture/Pause ni « ‹ » « › » (3 fois sur 3, TikTok et Instagram) ;
// - 42 : la phrase d'accord (« En touchant Lecture… ») était sous le bas de l'écran sur un iPhone de 6,1 pouces ;
// - 43 : TikTok en pause, l'écran « More videos on TikTok » finit par être dans la page ; entourer alors : « L'image n'a
//   pas pu être prise » ;
// - 47 : « ‹ » puis « › » pouvait montrer l'image voisine ;
// - 48 : depuis la vidéo rouverte par « Une autre pièce », « ‹ » menait à Spotter au lieu du résultat.
// Pas de rendu ici (vitest.config.ts) : les règles pures sont jouées sur les vraies suites d'états, les écrans lus comme
// du texte.
vi.mock("../src/lib/spot-draft", () => ({ clearDraft: vi.fn() }));

import { belowFrame, heldRetake, viewerReducer, viewerStart, type ViewerEvent, type ViewerState } from "../src/lib/viewer-state";
import { FINE_STEP_SECONDS, STEP_TRAIL_MAX, stepBase, stepMoves, trailAfter, trailBack, type StepTrailEntry } from "../src/lib/circled-row";
import { stepSeconds } from "../src/lib/player-state";
import { OFFICIAL_BELOW_VIDEO, OFFICIAL_NAV_HEIGHT, officialFrame } from "../src/lib/official-layout";
import { forgetVideoReturn, playerBack, requestVideoReturn, resultBehindOnFocus, takeVideoReturn, takeVideoReturnFrom } from "../src/lib/spot-return";
import { returnToVideo } from "../src/lib/spot-navigation";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

const SRC = join(__dirname, "../src");
const source = (path: string) => readFileSync(join(SRC, path), "utf8");
const SPOT = source("components/official-spot.tsx");
const between = (text: string, from: string, to: string) => {
  const start = text.indexOf(from);
  expect(start, from).toBeGreaterThanOrEqual(0);
  const end = text.indexOf(to, start + from.length);
  expect(end, to).toBeGreaterThan(start);
  return text.slice(start, end);
};

beforeEach(() => {
  forgetVideoReturn();
});

// ---- Point 40 ----

/** Les clés des deux blocs posés sous le cadre, telles que l'écran les écrit (branche « entourée », puis l'autre). */
function blockKeys(): { circled: string; controls: string } {
  const circled = SPOT.match(/\{circled \? \(\s*<Animated\.View key=\{(\w+)\} style=\{\{ opacity: panel,/);
  const controls = SPOT.match(/\) : \(\s*\/\/[^\n]*\n\s*\/\/[^\n]*\n\s*<Animated\.View key=\{(\w+)\} style=\{\{ transform: \[\{ translateY: glide\.shift \}\] \}\} onLayout=\{floors\.onFoldLayout\}>/);
  expect(circled?.[1], "clé du bas « entourée »").toBeTruthy();
  expect(controls?.[1], "clé des commandes").toBeTruthy();
  return { circled: circled![1]!, controls: controls![1]! };
}

/** Le modèle de l'écran sur l'iPhone (React Native 0.86, Fabric, animations sur le fil de l'affichage) :
 * - React garde la MÊME vue native quand, à la même place, le type et la clé ne changent pas ;
 * - le bas « entourée » lie l'opacité de sa vue à la valeur `panel`, animée à 1 en arrivant ;
 * - en quittant « entourée », l'écran remet `panel` à 0 PENDANT que la liaison existe encore (React Native 0.86 ne la
 *   détache qu'une microtâche plus tard) : la vue qui la portait passe à 0 ; rien ne la rend ensuite à 1 (sur Fabric,
 *   « restoreDefaultValues » ne fait rien).
 * Rend l'opacité de la vue montrée après chaque état. */
function playScreen(events: readonly ViewerEvent[], keyOf: (state: ViewerState) => string | undefined): { state: ViewerState; opacity: number }[] {
  let state = viewerStart("video");
  let view = { key: keyOf(state), opacity: 1, boundToPanel: false };
  const shown: { state: ViewerState; opacity: number }[] = [];
  for (const event of events) {
    const before = state;
    state = viewerReducer(state, event);
    const key = keyOf(state);
    const wasCircled = before.phase === "circled";
    const isCircled = state.phase === "circled";
    // Même place, même type : la vue native n'est remplacée que si la clé change.
    const reused = key === view.key;
    // L'effet « if (!circled) return panel.setValue(0) » part avant le détachement de la liaison.
    if (wasCircled && !isCircled && view.boundToPanel) view.opacity = 0;
    if (!reused) view = { key, opacity: 1, boundToPanel: false };
    if (isCircled) view = { ...view, boundToPanel: true, opacity: 1 };
    else view = { ...view, boundToPanel: false };
    shown.push({ state, opacity: view.opacity });
  }
  return shown;
}

describe("point 40 (BLOQUANT) : les commandes reviennent toujours sous la vidéo", () => {
  const zone = { crop: { x: 0.2, y: 0.2, width: 0.3, height: 0.3 }, trace: null };
  // Les vraies suites d'états de l'écran (components/official-spot.tsx) : ouverture, pause, pièce entourée, puis
  // - « Autre moment » (otherMoment → clearZone : « clear ») ;
  // - « Une autre pièce de cette vidéo » revenue au même lecteur (resumeFromResults → playWhenFree → play : « play ») ;
  // - « ‹ » sur la pièce entourée (stepBack → otherMoment : « clear ») ; un pas en pause (seek : « seek ») ;
  // - la recherche rouverte au même lecteur (effet de `startKey` : « clear »).
  const paths: Record<string, ViewerEvent[]> = {
    autreMoment: [{ type: "ready" }, { type: "zone", zone }, { type: "clear" }],
    uneAutrePiece: [{ type: "ready" }, { type: "play" }, { type: "pause" }, { type: "zone", zone }, { type: "play" }],
    pasEnPause: [{ type: "ready" }, { type: "zone", zone }, { type: "seek" }],
    deuxFois: [{ type: "ready" }, { type: "zone", zone }, { type: "clear" }, { type: "zone", zone }, { type: "clear" }],
  };

  it("le bloc sous le cadre : « entourée » seulement pièce entourée, les commandes partout ailleurs", () => {
    expect(belowFrame("circled")).toBe("entouree");
    for (const phase of ["opening", "paused", "playing", "failed"] as const) expect(belowFrame(phase)).toBe("commandes");
  });

  it("l'écran donne à chaque bloc SA clé (celle de belowFrame), jamais la même vue native pour les deux", () => {
    const keys = blockKeys();
    expect(keys).toEqual({ circled: "below", controls: "below" });
    expect(SPOT).toContain("const below = belowFrame(state.phase);");
    // Seul le bas « entourée » a une opacité animée ; les commandes n'en ont aucune.
    expect(SPOT.match(/opacity: panel/g)).toHaveLength(1);
    expect(SPOT).toContain("if (!circled) return panel.setValue(0);");
  });

  for (const [name, events] of Object.entries(paths)) {
    it(`${name} : pause → pièce entourée → retour : les commandes sont visibles (opacité 1)`, () => {
      const withKeys = playScreen(events, (state) => belowFrame(state.phase));
      const last = withKeys.at(-1)!;
      expect(last.state.phase).not.toBe("circled");
      expect(belowFrame(last.state.phase)).toBe("commandes");
      expect(last.opacity).toBe(1);
      // Chaque passage par « entourée » est bien montré (fondu à 1), chaque retour aussi.
      for (const step of withKeys) expect(step.opacity).toBe(1);
    });
  }

  it("la cause, rejouée : sans clé (une seule vue native pour les deux blocs), les commandes restaient à l'opacité 0", () => {
    const withoutKeys = playScreen(paths.autreMoment!, () => undefined);
    expect(withoutKeys.at(-1)).toMatchObject({ state: { phase: "paused" }, opacity: 0 });
    const resumed = playScreen(paths.uneAutrePiece!, () => undefined);
    expect(resumed.at(-1)).toMatchObject({ state: { phase: "playing" }, opacity: 0 });
  });
});

// ---- Point 42 ----

describe("point 42 : la phrase d'accord se voit sans défiler, juste sous le bouton Lecture", () => {
  const gate = source("components/official-gate.tsx");
  const consent = between(gate, "function OfficialConsent(", "\n}\n");

  it("iPhone 6,1 pouces (390 × 844, encarts 47 et 34) : cadre, barre et ligne du compte prennent toute la hauteur sûre", () => {
    const safe = { width: 390, height: 844 - 47 - 34 };
    const frame = officialFrame(safe.width, safe.height, "video");
    expect(frame).toEqual({ width: 316, height: 563 });
    // Tout ce qui est posé SOUS la ligne du compte est donc sous le bas de l'écran : la phrase n'y est plus.
    expect(OFFICIAL_NAV_HEIGHT + frame.height + OFFICIAL_BELOW_VIDEO).toBe(safe.height);
  });

  it("la phrase est DANS le cadre, sous le disque Lecture, avant la barre et la ligne du compte", () => {
    const poster = consent.indexOf("styles.poster");
    const disc = consent.indexOf("styles.playDisc");
    const sentence = consent.indexOf("<Text style={styles.consentLink}>");
    const controls = consent.indexOf("<View style={styles.controls}>");
    const line = consent.indexOf("<AttributionLine");
    expect(poster).toBeGreaterThan(0);
    expect(poster).toBeLessThan(disc);
    expect(disc).toBeLessThan(sentence);
    expect(sentence).toBeLessThan(controls);
    expect(controls).toBeLessThan(line);
    // Rien après la ligne du compte.
    expect(consent.slice(line)).not.toContain("consentLine");
    // Le texte validé, tel quel (le début, le lien « Réglages », la fin), toujours un lien vers Réglages.
    expect(consent).toContain("{lineLead}");
    expect(consent).toContain("<Text style={styles.consentLink}>{t.player.firstPlay.lineLink}</Text>");
    expect(consent).toContain("{t.player.firstPlay.lineEnd}");
    expect(consent).toContain('onPress={() => router.push("/settings")} style={styles.consentLine} accessibilityRole="link" accessibilityLabel={lineLabel}');
    expect(fr.player.firstPlay.lineLead("TikTok")).toBe("En touchant Lecture, la vidéo est chargée chez TikTok, qui reçoit votre adresse IP et peut utiliser ses propres traceurs. Modifiable dans ");
    expect(en.player.firstPlay.lineLead("TikTok").length).toBeGreaterThan(0);
  });

  it("tout le cadre reste le bouton Lecture (accord), la phrase est le lien ; couleurs de la nuit, texte qui grandit (plafonné ≥ 1,4)", () => {
    expect(consent).toMatch(/<Pressable\s+onPress=\{onPlay\}\s+style=\{StyleSheet\.absoluteFill\}\s+accessibilityRole="button"\s+accessibilityLabel=\{t\.player\.firstPlay\.play\(name\)\}\s+accessibilityHint=\{t\.player\.firstPlay\.hint\}/);
    expect(consent).toContain('<View style={styles.playDisc} pointerEvents="none"');
    expect(gate).toContain('consentText: { fontSize: font.caption, color: color.brume, lineHeight: lineHeight.caption, textAlign: "center" },');
    expect(gate).toContain("consentLink: { ...lienDansUnePhrase, color: color.surNuit },");
    const scale = Number(gate.match(/const CONSENT_MAX_FONT_SCALE = ([\d.]+);/)?.[1]);
    expect(scale).toBeGreaterThanOrEqual(1.4);
    expect(consent).toContain("maxFontSizeMultiplier={CONSENT_MAX_FONT_SCALE}");
  });

  it("au plus grand texte permis, le disque et la phrase tiennent dans le cadre jusqu'à l'iPhone SE (estimation prudente)", () => {
    const scale = Number(gate.match(/const CONSENT_MAX_FONT_SCALE = ([\d.]+);/)?.[1]);
    const longest = Math.max(
      `${fr.player.firstPlay.lineLead("Instagram")}${fr.player.firstPlay.lineLink}${fr.player.firstPlay.lineEnd}`.length,
      `${en.player.firstPlay.lineLead("Instagram")}${en.player.firstPlay.lineLink}${en.player.firstPlay.lineEnd}`.length
    );
    for (const screen of [
      { width: 375, height: 667 - 20 - 0 },
      { width: 390, height: 844 - 47 - 34 },
    ]) {
      const frame = officialFrame(screen.width, screen.height, "video");
      const textWidth = frame.width - 2 * 24;
      // Une lettre moyenne : 0,55 de la taille du texte (prudent pour le texte du système) ; un mot coupé : une ligne de plus.
      const perLine = Math.floor(textWidth / (13 * scale * 0.55));
      const lines = Math.ceil(longest / perLine) + 1;
      const group = 76 + 24 + lines * 18 * scale;
      expect(group, `${screen.width} × ${screen.height}`).toBeLessThan(frame.height);
    }
  });
});

// ---- Point 43 ----

describe("point 43 : TikTok en pause, l'image entourée est celle de l'arrêt, jamais une reprise faite trop tard", () => {
  it("une image d'arrêt refusée : la reprise part dès que la machine a fini, si l'écran est toujours en pause sans image", () => {
    const base = { busy: false, phase: "paused" as const, tenu: true, hasImage: false, visible: true };
    expect(heldRetake(base)).toBe("retake");
    // La machine fige encore, ou l'écran s'ouvre : elle attend.
    expect(heldRetake({ ...base, busy: true })).toBe("wait");
    expect(heldRetake({ ...base, phase: "opening" })).toBe("wait");
    // L'image est là, la vidéo joue, la pièce est entourée, l'app est en retrait, pas de pause tenue : oubliée.
    expect(heldRetake({ ...base, hasImage: true })).toBe("forget");
    expect(heldRetake({ ...base, phase: "playing" })).toBe("forget");
    expect(heldRetake({ ...base, phase: "circled" })).toBe("forget");
    expect(heldRetake({ ...base, visible: false })).toBe("forget");
    expect(heldRetake({ ...base, tenu: false })).toBe("forget");
  });

  it("l'écran : l'arrêt refusé demande la reprise aussitôt ; une image de l'arrêt existe : jamais de reprise", () => {
    const held = between(SPOT, "const freezeHeld = useCallback(", "/** Pause tenue : l'image propre redemandée");
    expect(held).toMatch(/if \(result\.error === "needs_screenshot"\) \{\s*droppedStill\.current = peek\(\)\.still;\s*setCaptureFailed\(true\);\s*setRetakeAsked\(\(value\) => value \+ 1\);\s*\}/);
    const capture = between(SPOT, "const captureNow = useCallback(", "// À chaque arrêt confirmé");
    expect(capture).toMatch(/if \(tenu\) \{[\s\S]{0,200}const kept = posedRef\.current;\s*if \(kept && !kept\.early\) return Promise\.resolve\(kept\);/);
    // La reprise reste bornée comme avant (aucun réglage validé ne change).
    expect(SPOT).toContain("const HOLD_REFRESH_TRIES = 2;");
    const effect = between(SPOT, "const holdBusy = hook.busy;", "// À chaque arrêt confirmé");
    expect(effect).toContain("const decision = heldRetake({ busy: holdBusy, phase: state.phase, tenu, hasImage: posedRef.current !== null, visible: appActive && focused });");
    expect(effect).toContain('if (decision === "wait") return;');
    expect(effect).toContain('if (decision === "retake") void captureNowRef.current();');
    // Entourer prend l'image posée (celle de l'arrêt) sans nouvelle prise ; seulement sans elle, la prise.
    const ensure = between(SPOT, "const ensureFrame = useCallback(async () => {", "// ---- Les gestes ----");
    expect(ensure).toMatch(/let shot = posedRef\.current;\s*if \(!shot\) \{/);
  });
});

// ---- Point 47 ----

describe("point 47 : « ‹ » puis « › » redemandent au lecteur exactement le même instant", () => {
  /** Un pas tel que la barre le fait (components/player-controls.tsx, stepOnce), sans crans. */
  function press(walk: { shown: number; stepFrom: number | null; trail: StepTrailEntry[] }, direction: 1 | -1, duration = 20) {
    const from = stepBase(walk.shown, walk.stepFrom);
    const undone = trailBack(walk.trail, from, direction);
    const next = undone ?? stepSeconds(from, direction * FINE_STEP_SECONDS, duration);
    if (!stepMoves(from, next)) return null;
    walk.trail = trailAfter(walk.trail, from, next, direction);
    walk.stepFrom = next;
    return next;
  }

  it("le départ d'un pas défait est rendu tel quel (un instant d'image comme 3,2333… n'est plus arrondi en 3,233)", () => {
    // Instagram dit l'instant du début de l'image (30 images/s) : la pause tombe sur 97/30 = 3,2333…
    const frame = (seconds: number) => Math.floor(seconds * 30 + 1e-9);
    const pause = 97 / 30;
    const walk = { shown: pause, stepFrom: null as number | null, trail: [] as StepTrailEntry[] };
    const back = press(walk, -1)!;
    expect(back).toBe(3.183);
    walk.shown = frame(back) / 30;
    const again = press(walk, 1)!;
    expect(again).toBe(pause);
    expect(frame(again)).toBe(frame(pause));
    // Avant : l'instant recalculé tombait juste avant le début de l'image de départ, l'image d'avant était montrée.
    const recomputed = stepSeconds(back, FINE_STEP_SECONDS, 20)!;
    expect(recomputed).toBe(3.233);
    expect(frame(recomputed)).toBe(frame(pause) - 1);
  });

  it("aller puis retour (›››, ‹‹‹) : les mêmes instants qu'à l'aller, jusqu'au départ exact ; et l'inverse", () => {
    for (const first of [1, -1] as const) {
      const start = 7.4166667;
      const walk = { shown: start, stepFrom: null as number | null, trail: [] as StepTrailEntry[] };
      const out = [start, press(walk, first)!, press(walk, first)!, press(walk, first)!];
      const back = [press(walk, first === 1 ? -1 : 1)!, press(walk, first === 1 ? -1 : 1)!, press(walk, first === 1 ? -1 : 1)!];
      expect(back).toEqual([out[2], out[1], out[0]]);
      expect(walk.trail).toEqual([]);
      // Puis de nouveau dans le premier sens : les mêmes instants qu'au premier aller (à partir du départ exact).
      expect(press(walk, first)).toBe(out[1]);
    }
  });

  it("‹ › ‹ › répétés : toujours les deux mêmes instants ; la piste reste courte", () => {
    const walk = { shown: 4.21, stepFrom: null as number | null, trail: [] as StepTrailEntry[] };
    const seen = new Set<number>();
    for (let round = 0; round < 50; round += 1) {
      seen.add(press(walk, -1)!);
      seen.add(press(walk, 1)!);
    }
    expect([...seen].sort()).toEqual([4.16, 4.21]);
    expect(walk.trail.length).toBeLessThanOrEqual(1);
  });

  it("un autre instant montré entre-temps (lecture, glissé, le lecteur ailleurs) : la piste repart de zéro ; bornée", () => {
    expect(trailBack([{ from: 3, to: 2.95, direction: -1 }], 8.4, 1)).toBeNull();
    expect(trailAfter([{ from: 3, to: 2.95, direction: -1 }], 8.4, 8.45, 1)).toEqual([{ from: 8.4, to: 8.45, direction: 1 }]);
    let trail: StepTrailEntry[] = [];
    let at = 0;
    for (let i = 0; i < STEP_TRAIL_MAX + 20; i += 1) {
      trail = trailAfter(trail, at, at + 0.05, 1);
      at += 0.05;
    }
    expect(trail).toHaveLength(STEP_TRAIL_MAX);
  });

  it("la barre : le pas défait passe par la piste ; lecture, glissé et VoiceOver l'effacent", () => {
    const controls = source("components/player-controls.tsx");
    const step = between(controls, "function stepOnce(direction: 1 | -1): boolean {", "function stopRepeat()");
    expect(step).toContain("const undone = stops ? null : trailBack(trail.current, from, direction);");
    expect(step).toContain("trail.current = stops || playingNow.current ? [] : trailAfter(trail.current, from, next, direction);");
    expect(controls.match(/trail\.current = \[\];/g)).toHaveLength(3);
    expect(controls).toMatch(/useEffect\(\(\) => \{\s*if \(p\.playing\) trail\.current = \[\];\s*\}, \[p\.playing\]\);/);
  });
});

// ---- Point 48 ----

describe("point 48 : depuis la vidéo rouverte par « Une autre pièce », « ‹ » revient au résultat", () => {
  it("la demande porte la recherche de la page quittée, lue une seule fois ; l'ancienne lecture reste vraie/fausse", () => {
    const router = { dismiss: vi.fn() };
    returnToVideo(router as unknown as Parameters<typeof returnToVideo>[0], { step: "spot/lecteur", count: 1 }, "recherche-s");
    expect(router.dismiss).toHaveBeenCalledWith(1);
    expect(takeVideoReturnFrom("spot/video")).toBeNull();
    expect(takeVideoReturnFrom("spot/lecteur")).toEqual({ searchId: "recherche-s" });
    expect(takeVideoReturnFrom("spot/lecteur")).toBeNull();
    // Sans recherche (vidéo de la galerie, appel d'avant) : la reprise seule.
    requestVideoReturn("spot/lecteur");
    expect(takeVideoReturnFrom("spot/lecteur")).toEqual({ searchId: null });
    requestVideoReturn("spot/lecteur", Date.now(), "");
    expect(takeVideoReturn("spot/lecteur")).toBe(true);
  });

  it("« ‹ » : pièce entourée → l'étape sur place ; revenu par « Une autre pièce » → le résultat ; sinon → quitter", () => {
    expect(playerBack({ circled: true, resultBehind: "recherche-s" })).toBe("step");
    expect(playerBack({ circled: true, resultBehind: null })).toBe("step");
    expect(playerBack({ circled: false, resultBehind: "recherche-s" })).toBe("result");
    expect(playerBack({ circled: false, resultBehind: null })).toBe("leave");
  });

  it("le parcours : lecteur → résultat S → « Une autre pièce » → « ‹ » → S → « ‹ » → lecteur → « ‹ » → Spotter (jamais de boucle)", () => {
    // Le lecteur, tel que l'écran le fait : la demande lue à chaque retour au premier plan (useFocusEffect).
    let resultBehind: string | null = null;
    let focusedKey: string | undefined = undefined;
    const focus = (startKey?: string) => {
      resultBehind = resultBehindOnFocus({ request: takeVideoReturnFrom("spot/lecteur"), startKey, focusedKey });
      focusedKey = startKey;
    };
    const back = () => playerBack({ circled: false, resultBehind });
    focus();
    expect(back()).toBe("leave");
    // « Une autre pièce de cette vidéo › » sur les résultats de S.
    returnToVideo({ dismiss: vi.fn() } as unknown as Parameters<typeof returnToVideo>[0], { step: "spot/lecteur", count: 1 }, "S");
    focus();
    expect(back()).toBe("result");
    expect(resultBehind).toBe("S");
    // « ‹ » rouvre S par-dessus ; « ‹ » de S revient au lecteur par un simple retour (aucune demande) : S est oublié.
    focus();
    expect(back()).toBe("leave");
  });

  it("relecture finale : revenu par router.dismissTo avec une autre recherche, « ‹ » rouvre cette page ; un simple retour l'oublie", () => {
    // La navigation signale le retour au premier plan APRÈS l'effet de `startKey` : la lecture ne l'efface plus.
    expect(resultBehindOnFocus({ request: null, startKey: "S2", focusedKey: "S1" })).toBe("S2");
    expect(resultBehindOnFocus({ request: null, startKey: "S2", focusedKey: undefined })).toBe("S2");
    // Même clé qu'au dernier passage (simple retour d'une page posée par-dessus), ou aucune : « ‹ » quitte le lecteur.
    expect(resultBehindOnFocus({ request: null, startKey: "S2", focusedKey: "S2" })).toBeNull();
    expect(resultBehindOnFocus({ request: null, startKey: "", focusedKey: "S1" })).toBeNull();
    expect(resultBehindOnFocus({ request: null, startKey: undefined, focusedKey: "S1" })).toBeNull();
    // Une demande de « Une autre pièce » passe toujours avant (même sans recherche).
    expect(resultBehindOnFocus({ request: { searchId: "S3" }, startKey: "S2", focusedKey: "S1" })).toBe("S3");
    expect(resultBehindOnFocus({ request: { searchId: null }, startKey: "S2", focusedKey: "S1" })).toBeNull();
    // Le parcours, sans boucle : lecteur ouvert sur S1 → dismissTo avec S2 → « ‹ » → S2 → « ‹ » → lecteur → « ‹ » → quitter.
    let focusedKey: string | undefined = "S1";
    const focus = (startKey: string) => {
      const behind = resultBehindOnFocus({ request: takeVideoReturnFrom("spot/lecteur"), startKey, focusedKey });
      focusedKey = startKey;
      return playerBack({ circled: false, resultBehind: behind });
    };
    expect(focus("S2")).toBe("result");
    expect(focus("S2")).toBe("leave");
  });

  it("l'écran : la demande lue avec sa recherche, « ‹ » et le geste rouvrent la page, la pièce entourée garde l'étape sur place", () => {
    expect(SPOT).toMatch(/const back = takeVideoReturnFrom\("spot\/lecteur"\);\s*const key = startKeyNow\.current;\s*setResultBehind\(resultBehindOnFocus\(\{ request: back, startKey: key, focusedKey: focusedKey\.current \}\)\);\s*focusedKey\.current = key;\s*if \(back\) resumeFromResults\.current\(\);/);
    expect(SPOT).toContain("const startKeyNow = useRef(startKey);\n  startKeyNow.current = startKey;\n  const focusedKey = useRef(startKey);");
    expect(SPOT).toContain('const reopenResult = useCallback((searchId: string) => router.push({ pathname: "/spot/result", params: { searchId } }), [router]);');
    expect(SPOT).toContain('useBackStep(backKind !== "leave" && !searchUnderway(question.flow), backOne);');
    const goBack = between(SPOT, "const goBack = () => {", "};");
    expect(goBack.indexOf("if (circledNow) return stepBack();")).toBeLessThan(goBack.indexOf("if (resultBehind) return reopenResult(resultBehind);"));
    expect(goBack.indexOf("if (resultBehind) return reopenResult(resultBehind);")).toBeLessThan(goBack.indexOf("router.back()"));
    // Revenu au lecteur par router.dismissTo avec une autre recherche : la page de cette recherche est l'étape d'avant.
    expect(between(SPOT, "useEffect(() => {\n    if (startKey === seenKey.current) return;", "}, [startKey]);")).toContain("if (startKey) setResultBehind(startKey);");
    const link = source("components/another-piece-link.tsx");
    expect(link).toContain("if (target.playerBelow && target.backTo) return returnToVideo(router, target.backTo, target.searchId);");
  });
});
