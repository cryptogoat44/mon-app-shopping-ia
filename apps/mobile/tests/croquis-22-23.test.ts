import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FINE_STEP_SECONDS, STEP_FROM_TOLERANCE_S, arrowTarget, itemArrows, stepBase, stepMoves } from "../src/lib/circled-row";
import { formatFineTime, stepSeconds, type HostMessage } from "../src/lib/player-state";
import { viewerReducer, type ViewerState } from "../src/lib/viewer-state";
import { tiktokStart, tiktokStep, type TikTokCommand, type TikTokEvent, type TikTokState } from "../src/lib/tiktok-official";
import type { PieceZone } from "../src/lib/piece-trace";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

// Build 11 : « Croquis 22 23 validés » (le fondateur, 15 décembre 2026). Sa plainte : « Changer de photo… je retourne
// exactement au même endroit… adapter cette fonctionnalité… photos seules, carrousels, Instagram ou TikTok, photos et
// vidéos emmêlées, vidéos ».
// - Croquis 22 : une fois la pièce entourée sur des photos, « ‹ Photo 3/8 › » change VRAIMENT de photo (la navigation des
//   points), « Effacer » efface la zone et garde la photo ; une seule photo : ni flèches ni compteur. Une photo de la
//   galerie : « Choisir une autre photo » rouvre la photothèque.
// - Croquis 23 : une vidéo entourée garde « Reprendre la vidéo » et gagne « Autre moment » (zone effacée SANS lecture) ;
//   en pause, la barre se glisse et les pas sont précis ; vidéo TikTok tenue : le nouveau moment est l'image montrée.
//   Une vidéo de la galerie : « Choisir un autre moment » revient au choix du moment.
// - Retours du fondateur sur le build 11 (16 décembre 2026, point 16 : « les pas −1 s / +1 s ne vont pas. Voulu : pas de
//   0,05 s ; si la place manque, simplement ‹ › ») : les capsules d'une seconde deviennent « ‹ » « › » de part et
//   d'autre de Lecture, au pas de 0,05 s, le temps au centième.
// Logique pure (lib/circled-row.ts, la machine du lecteur TikTok) et tests qui lisent le source (style du projet).

const MOBILE = join(__dirname, "..");
/** Code sans ses commentaires. */
const code = (path: string) =>
  readFileSync(join(MOBILE, path), "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
const between = (text: string, start: string, end: string) => {
  const from = text.indexOf(start);
  expect(from, start).toBeGreaterThanOrEqual(0);
  const to = text.indexOf(end, from + start.length);
  expect(to, end).toBeGreaterThan(from);
  return text.slice(from, to);
};
const SPOT = code("src/components/official-spot.tsx");
const CONTROLS = code("src/components/player-controls.tsx");

describe("croquis 22 : les flèches de la rangée « entourée » (logique pure)", () => {
  it("un carrousel de 8 : « Photo 3/8 », les deux flèches ; au bout, la flèche est éteinte (rien ne boucle)", () => {
    expect(itemArrows({ index: 2, count: 8, canGoForward: true })).toEqual({ shown: true, back: true, forward: true, position: 3, count: 8 });
    expect(itemArrows({ index: 0, count: 8, canGoForward: true })).toMatchObject({ shown: true, back: false, forward: true, position: 1 });
    expect(itemArrows({ index: 7, count: 8, canGoForward: false })).toMatchObject({ shown: true, back: true, forward: false, position: 8 });
    // Le pilote dit « rien après » même si le nombre semble le permettre : éteinte.
    expect(itemArrows({ index: 3, count: 8, canGoForward: false })).toMatchObject({ forward: false });
    // Un index hors de la liste est ramené dedans.
    expect(itemArrows({ index: 42, count: 8, canGoForward: true })).toMatchObject({ position: 8, forward: false });
  });

  it("une seule photo : ni flèches ni compteur ; nombre inconnu (TikTok) : selon ce qui a répondu", () => {
    expect(itemArrows({ index: 0, count: 1, canGoForward: false }).shown).toBe(false);
    expect(itemArrows({ index: 0, count: 1, canGoForward: true })).toMatchObject({ shown: false, back: false, forward: false });
    expect(itemArrows({ index: 0, count: null, canGoForward: false }).shown).toBe(false);
    expect(itemArrows({ index: 0, count: null, canGoForward: true })).toMatchObject({ shown: true, back: false, forward: true, count: null });
    expect(itemArrows({ index: 3, count: null, canGoForward: false })).toMatchObject({ shown: true, back: true, forward: false, position: 4 });
  });

  it("l'élément demandé par une flèche ; éteinte : rien", () => {
    const middle = itemArrows({ index: 2, count: 8, canGoForward: true });
    expect(arrowTarget(middle, -1)).toBe(1);
    expect(arrowTarget(middle, 1)).toBe(3);
    expect(arrowTarget(itemArrows({ index: 0, count: 8, canGoForward: true }), -1)).toBeNull();
    expect(arrowTarget(itemArrows({ index: 7, count: 8, canGoForward: true }), 1)).toBeNull();
    expect(arrowTarget(itemArrows({ index: 0, count: 1, canGoForward: true }), 1)).toBeNull();
  });

  it("changer d'élément efface la zone et rend une photo entourable ; « Effacer » efface la zone, la photo reste", () => {
    const zone: PieceZone = { crop: { x: 0.2, y: 0.2, width: 0.4, height: 0.4 }, trace: null };
    const circled: ViewerState = { phase: "circled", zone };
    expect(viewerReducer(circled, { type: "item", kind: "photo" })).toEqual({ phase: "paused", zone: null });
    expect(viewerReducer(circled, { type: "clear" })).toEqual({ phase: "paused", zone: null });
  });
});

describe("croquis 22 : l'écran (source)", () => {
  const circledBranch = between(SPOT, "{circled ? (", "{notice ? (");

  it("les flèches passent par `goTo`, la navigation des points (zone et image posée effacées, autre élément montré)", () => {
    expect(SPOT).toMatch(/const goToNeighbour = useCallback\(\s*\(direction: -1 \| 1\) => \{\s*const current = tkRef\.current;\s*const target = arrowTarget\(itemArrows\(\{ index: current\.photoIndex, count: current\.photoCount, canGoForward: hook\.canGoForward \}\), direction\);\s*if \(target !== null\) goTo\(target\);/);
    // Jamais l'ancien « Changer de photo » qui restait sur la même photo.
    expect(SPOT).not.toContain("changePhoto");
    expect(fr.player.photos).not.toHaveProperty("changePhoto");
  });

  it("à l'écran : « ‹ Photo 3/8 › » (VoiceOver : « Photo précédente », « Photo 3 sur 8 », « Photo suivante » ; éteinte au bout) puis « Effacer »", () => {
    const photos = between(circledBranch, ") : !canPlay ? (", ") : (");
    expect(photos.indexOf("{arrowsShown ? (")).toBeLessThan(photos.indexOf("onPress={clearZone}"));
    expect(photos).toContain("accessibilityLabel={previousLabel}");
    expect(photos).toContain("accessibilityLabel={nextLabel}");
    expect(photos).toContain("disabled={!arrows.back}");
    expect(photos).toContain("disabled={!arrows.forward}");
    expect(photos).toContain("accessibilityState={{ disabled: !arrows.back }}");
    expect(photos).toContain("accessibilityState={{ disabled: !arrows.forward }}");
    expect(photos).toContain("<View style={arrows.back ? null : styles.arrowOff}>");
    expect(photos).toContain("accessibilityLabel={stepLabel}");
    expect(photos).toContain("{t.player.photos.clearZone}");
    expect(SPOT).toContain("const arrowsShown = isPhotos && arrows.shown;");
    // Publication mêlée : l'élément d'à côté peut être une vidéo.
    expect(SPOT).toContain("const previousLabel = tk.mixed ? t.player.photos.previous : t.player.photos.previousPhoto;");
    expect(SPOT).toContain("const nextLabel = tk.mixed ? t.player.photos.next : t.player.photos.nextPhoto;");
    // « Toute l'image » reste dans la rangée pour VoiceOver, après le reste.
    expect(circledBranch.indexOf("t.targeting.wholeImage")).toBeGreaterThan(circledBranch.indexOf("t.player.native.otherMoment"));
    // 44 pt à toucher : les flèches, « Effacer », « Autre moment ».
    expect(SPOT).toContain("arrow: { width: sizes.touchTarget, height: sizes.touchTarget,");
    expect(SPOT).toContain("clear: { minHeight: sizes.touchTarget, minWidth: sizes.touchTarget,");
    // Aucune hauteur de plus : une seule rangée de 44 pt (elle ne passe à la ligne qu'en très grand texte).
    expect(SPOT).toMatch(/zoneRow: \{ flexDirection: "row", flexWrap: "wrap",[^}]*minHeight: sizes\.touchTarget/);
  });

  it("une photo de la galerie : « Choisir une autre photo » rouvre la photothèque et remplace la photo sur place", () => {
    const launch = code("src/app/(app)/spot/lancer.tsx");
    const choose = between(launch, "async function chooseAnotherPhoto() {", "\n  }\n");
    const order = ["await importPhotoForSpotter()", 'if (picked.kind !== "picked") return;', "await beginPhotoSearch(", "setMedia({ draft });", "setZone(null);"].map((part) => choose.indexOf(part));
    for (const at of order) expect(at).toBeGreaterThan(-1);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(launch).toContain("another={media.draft?.fromLibrary === true ? { label: t.targeting.anotherPhoto, onPress: () => void chooseAnotherPhoto(), busy: picking } : undefined}");
    // Le cadre est neuf pour une autre photo.
    expect(launch).toMatch(/<PhotoFrame\s+key=\{photoUri\}/);
    // Sur la ligne de « Utiliser toute l'image » : aucune hauteur de plus.
    const frame = between(code("src/components/spot-launch-views.tsx"), "export function PhotoFrame(", "function WideZoneHint(");
    expect(frame.indexOf("{another ? (")).toBeLessThan(frame.indexOf("t.targeting.wholeImage"));
    expect(frame).toContain("<View style={another ? styles.frameActions : null}>");
  });
});

describe("croquis 23 : une vidéo, un autre moment sans relancer", () => {
  it("« Autre moment » efface la zone SANS lecture (la relance en attente est oubliée), la consigne se pose sur le cadre", () => {
    const other = between(SPOT, "const otherMoment = useCallback(() => {", "}, [clearZone]);");
    expect(other).toMatch(/resumeWanted\.current = null;\s*clearZone\(\);\s*setMomentHint\(true\);/);
    expect(other).not.toMatch(/play\(|hook\.seek|dropPosed/);
    const circledBranch = between(SPOT, "{circled ? (", "{notice ? (");
    const video = circledBranch.slice(circledBranch.indexOf("<Pressable onPress={playWhenFree} style={styles.resume}"));
    expect(video.indexOf("<Pressable onPress={otherMoment}")).toBeGreaterThan(-1);
    expect(video).toContain("accessibilityHint={t.player.native.otherMomentHint}");
    // La consigne : jamais pendant le glissé ni le tracé ; partie au tracé, à la lecture, à un autre élément.
    expect(SPOT).toContain("const momentHintShown = momentHint && paused && canPlay && revealed && layersShown && !card && !scrubbing && !tracing;");
    for (const fn of ["const play = useCallback(() => {", "const chooseZone = useCallback(", "const goTo = useCallback("]) {
      expect(SPOT.slice(SPOT.indexOf(fn), SPOT.indexOf("}, [", SPOT.indexOf(fn)))).toContain("setMomentHint(false);");
    }
    // Retours du fondateur sur le build 11 (point 28, ecran-19/20) : la consigne se posait PAR-DESSUS « Entourez la pièce
    // avec votre doigt » (deux textes dans la capsule). Elle prend désormais la place de cette consigne, dans la capsule
    // de la couche de tracé (une seule consigne à la fois) ; refusé : une seconde capsule posée sur le cadre.
    expect(SPOT).toContain("instruction={momentHintShown ? t.player.native.slideThenCircle : undefined}");
    expect(SPOT).not.toContain("styles.momentHint");
    expect(SPOT).not.toContain("{t.player.native.slideThenCircle}");
    expect(code("src/components/official-stage.tsx")).toContain("instruction={p.instruction}");
    expect(code("src/components/zoom-trace.tsx")).toContain("instruction={p.instruction}");
    const layer = code("src/components/trace-layer.tsx");
    expect(layer).toContain('const instruction = givenInstruction ?? (currentDevice() === "computer" ? t.targeting.instruction.mouse : t.targeting.instruction.finger);');
    expect(layer).toContain("const message = drawing || !active ? null : rejected ? t.targeting.tooSmall : zone ? null : instruction;");
    // Une seule capsule de consigne dans la couche (un seul texte à la fois).
    expect(layer.match(/<View style=\{styles\.message\}>/g)).toHaveLength(1);
  });

  it("ecran-21 : la zone effacée (« Autre moment », « Entourer à nouveau »), la page remonte : le cadre entier et la pastille du compte visibles", () => {
    expect(SPOT).toMatch(/if \(wasCircled\.current && !circled\) question\.scrollRef\.current\?\.scrollTo\(\{ y: 0, animated: !reduceMotion \}\);\s*wasCircled\.current = circled;/);
  });

  it("notre barre sous la vidéo (point 16) : « ‹ » « › » de 0,05 s contre Lecture, au centre exact ; le temps au bout gauche, le son au bout droit", () => {
    expect(FINE_STEP_SECONDS).toBe(0.05);
    const controls = between(SPOT, "const playerControls = (", "  );\n");
    expect(controls).toContain("step={FINE_STEP_SECONDS}");
    expect(controls).toContain("fineSteps");
    expect(controls).not.toContain("capsules");
    // L'attente avant le lecteur (et l'accord de la première fois) montre la même rangée : rien ne change de place.
    expect(code("src/components/official-gate.tsx").match(/step=\{FINE_STEP_SECONDS\} fineSteps/g)).toHaveLength(2);
    const row = between(CONTROLS, "{fine ? (", ") : (");
    const parts = ["{timeText}", "{fineStep(-1)}", "{playDisc}", "{fineStep(1)}", "{soundButton}"].map((part) => row.indexOf(part));
    for (const at of parts) expect(at).toBeGreaterThan(-1);
    expect([...parts].sort((a, b) => a - b)).toEqual(parts);
    // Plus de capsules ni de leurs textes « −1 s » « +1 s ».
    expect(CONTROLS).not.toMatch(/capsule|secondBack|secondForward/);
    // Les pas fins : la même mécanique que les pas (appui tenu qui répète, dernier saut toujours envoyé), 44 pt à toucher,
    // sans cadre, l'appui visible, éteints (et dits éteints) tant que la barre ne sert pas.
    const step = between(CONTROLS, "const fineStep = (direction: 1 | -1) => (", "\n  );\n");
    expect(step).toContain("onPressIn={() => onStepPressIn(direction)}");
    expect(step).toContain("onPressOut={onStepPressOut}");
    expect(step).toContain("onPress={() => onStepPress(direction)}");
    expect(step).toContain("accessibilityLabel={direction < 0 ? t.player.scrub.fineBack : t.player.scrub.fineForward}");
    expect(step).toContain("accessibilityState={{ disabled: !enabled }}");
    expect(step).toContain("<ChevronIcon back={direction < 0} stroke={enabled ? color.encre : color.acier} />");
    expect(step).toContain("pressed && enabled ? pressedStyle : null");
    expect(CONTROLS).toContain('fineStep: { width: 44, height: 44, alignItems: "center", justifyContent: "center", flexShrink: 0 },');
    // Le temps au centième (rangée, bulle, VoiceOver) sous les pas fins ; au dixième ailleurs (lecteur de Spotto).
    expect(CONTROLS).toContain("const fine = p.fineSteps === true;");
    expect(CONTROLS).toContain("<LiveTime ref={rowTime} initial={shown.current} style={styles.timeNow} fine={fine} />");
    expect(CONTROLS).toContain("fine ? formatFineTime(shown.current, locale) : formatPreciseTime(shown.current, locale)");
    expect(CONTROLS).toContain("return fine ? formatFineTime(seconds, getActiveLocale()) : formatPreciseTime(seconds, getActiveLocale());");
    // La même hauteur de rangée qu'avant : rien ne saute.
    expect(CONTROLS).toContain('row: { height: CONTROLS_ROW_HEIGHT, flexDirection: "row", alignItems: "center", alignSelf: "stretch" },');
    // Les couleurs : jetons seulement.
    expect(CONTROLS).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  });

  it("le temps au centième : « 0:07,45 » (fr), « 0:07.45 » (en), arrondi vers le bas, jamais négatif", () => {
    expect(formatFineTime(7.45, "fr")).toBe("0:07,45");
    expect(formatFineTime(7.45, "en")).toBe("0:07.45");
    expect(formatFineTime(0.29, "fr")).toBe("0:00,29");
    expect(formatFineTime(3.3333, "fr")).toBe("0:03,33");
    expect(formatFineTime(63.05, "fr")).toBe("1:03,05");
    expect(formatFineTime(-1, "fr")).toBe("0:00,00");
    expect(formatFineTime(Number.NaN, "en")).toBe("0:00.00");
    // Chaque pas de 0,05 s change le temps montré.
    const shown = [0, 1, 2, 3, 4].map((n) => formatFineTime(stepSeconds(3.3, n * FINE_STEP_SECONDS, 15) ?? 0, "fr"));
    expect(new Set(shown).size).toBe(5);
  });

  it("d'où part un pas : de l'instant demandé par le dernier pas fait en pause, tant que le lecteur montre son image ; sinon de l'instant montré", () => {
    expect(STEP_FROM_TOLERANCE_S).toBe(0.25);
    // Instagram montre l'image entière la plus proche (ici 15 images/s : une image toutes les 0,0667 s) et dit son
    // instant à elle (le début de l'image).
    const frame = (seconds: number) => Math.floor(seconds * 15 + 1e-6) / 15;
    const walk = (useFrom: boolean) => {
      let from: number | null = null;
      let shown = frame(3.35);
      const seen: number[] = [];
      for (let press = 0; press < 6; press += 1) {
        const next: number = stepSeconds(useFrom ? stepBase(shown, from) : shown, FINE_STEP_SECONDS, 20) ?? 0;
        from = next;
        shown = frame(next);
        seen.push(shown);
      }
      return seen;
    };
    // En repartant de l'instant demandé : une image de plus au moins tous les deux pas (6 pas de 0,05 s = 0,3 s).
    const seen = walk(true);
    expect(seen.at(-1)! - frame(3.35)).toBeGreaterThanOrEqual(0.25);
    for (let i = 2; i < seen.length; i += 1) expect(seen[i]).toBeGreaterThan(seen[i - 2]);
    // En repartant de l'image montrée (avant), la même vidéo restait sur la même image, pas après pas.
    expect(new Set(walk(false)).size).toBe(1);
    // Après une lecture, un glissé ou VoiceOver (aucun dernier pas), ou loin de lui : de l'instant montré.
    expect(stepBase(3.34, null)).toBe(3.34);
    expect(stepBase(8.4, 3.35)).toBe(8.4);
    expect(stepBase(3.29, 3.35)).toBe(3.35);
    expect(stepBase(Number.NaN, null)).toBe(0);
    // Le branchement : la pellicule garde ses crans ; sinon `stepBase`, et « mène-t-il ailleurs ? » depuis le même départ ;
    // le dernier pas n'est retenu qu'en pause, oublié à la lecture, au glissé et au réglage VoiceOver.
    expect(CONTROLS).toContain("const from = stops ? shown.current : stepBase(shown.current, stepFrom.current);");
    expect(CONTROLS).toContain("stepFrom.current = playingNow.current ? null : next;");
    expect(CONTROLS).toMatch(/useEffect\(\(\) => \{\s*if \(p\.playing\) stepFrom\.current = null;\s*\}, \[p\.playing\]\);/);
    expect(CONTROLS.match(/stepFrom\.current = null;/g)).toHaveLength(3);
  });

  it("un pas borné à [0, durée − 0,1] ; au bout, aucun saut (ni fin de pas avec un instant d'avant)", () => {
    expect(stepSeconds(7, -FINE_STEP_SECONDS, 15)).toBe(6.95);
    expect(stepSeconds(0.04, -FINE_STEP_SECONDS, 15)).toBe(0);
    expect(stepSeconds(14.88, FINE_STEP_SECONDS, 15)).toBe(14.9);
    expect(stepMoves(0.04, stepSeconds(0.04, -FINE_STEP_SECONDS, 15))).toBe(true);
    expect(stepMoves(0, stepSeconds(0, -FINE_STEP_SECONDS, 15))).toBe(false);
    expect(stepMoves(14.9, stepSeconds(14.9, FINE_STEP_SECONDS, 15))).toBe(false);
    expect(stepMoves(3, stepSeconds(3, FINE_STEP_SECONDS, null))).toBe(false);
    expect(CONTROLS).toContain("if (!stepMoves(from, next)) return false;");
    expect(between(CONTROLS, "function onStepPressIn(direction: 1 | -1) {", "function onStepPressOut()")).toMatch(/if \(!stepOnce\(direction\)\) return;\s*holdingStep\.current = true;/);
  });

  it("vidéo TikTok tenue : un saut en pause montre le NOUVEAU moment, sans lecture visible ni le message « pause » (mécanismes existants)", () => {
    const message = (value: HostMessage, now: number): TikTokEvent => ({ type: "message", message: value, now });
    const run = (start: TikTokState, events: readonly TikTokEvent[]) => {
      let state = start;
      const commands: TikTokCommand[] = [];
      const playing: boolean[] = [];
      for (const event of events) {
        const step = tiktokStep(state, event);
        state = step.state;
        commands.push(...step.commands);
        playing.push(state.playing);
      }
      return { state, commands, playing };
    };
    // Ouverte en pause à 0, figée par le téléphone.
    const paused = run(tiktokStart({ kind: "video", startAt: 0, hold: true }).state, [
      message({ kind: "ready" }, 0),
      message({ kind: "state", state: "playing" }, 1_000),
      message({ kind: "time", currentTime: 0, duration: 15 }, 1_300),
      { type: "timer", name: "primeSeek", now: 1_400 },
      { type: "frozen", ok: true, held: true, now: 1_500 },
      // Le membre ouvre le son (sinon coupé depuis l'ouverture) : le pas le coupe, puis le rend.
      { type: "sound" },
    ]).state;
    expect(paused).toMatchObject({ phase: "ready", playing: false, held: true, muted: false });
    // La barre glissée en pause jusqu'à 7 s : son coupé, saut, courte lecture SOUS la vue figée ; « lecture » annoncée,
    // l'image du saut est figée : une nouvelle vue figée remplace l'ancienne, au nouveau moment.
    const moved = run(paused, [
      { type: "seek", seconds: 7, now: 3_000 },
      message({ kind: "state", state: "playing" }, 3_100),
      { type: "timer", name: "stepFreeze", now: 3_220 },
      { type: "frozen", ok: true, held: true, now: 3_300 },
    ]);
    const sent = moved.commands.filter((command) => command.kind !== "cancel");
    expect(sent.slice(0, 3)).toEqual([{ kind: "send", command: "mute" }, { kind: "seekNow", seconds: 7 }, { kind: "send", command: "play" }]);
    expect(sent).toContainEqual({ kind: "freeze" });
    // Le son est rendu avec la nouvelle image ; la minuterie d'après ne fait que préparer la reprise (retour du build 14).
    expect(sent.slice(-2)).toEqual([{ kind: "send", command: "unMute" }, { kind: "timer", name: "quietPause", ms: 200 }]);
    // Jamais le message « pause » (TikTok montrerait ses vidéos suggérées), jamais la vue figée retirée pendant le pas.
    expect(sent.some((command) => command.kind === "send" && command.command === "pause")).toBe(false);
    expect(sent.some((command) => command.kind === "release")).toBe(false);
    // Pour l'écran, la vidéo n'a jamais joué ; l'instant montré est le nouveau.
    expect(moved.playing.every((value) => value === false)).toBe(true);
    expect(moved.state).toMatchObject({ currentTime: 7, held: true, stepping: false, freezing: null, playing: false });
    // Le téléphone pose la nouvelle vue figée AVANT de retirer l'ancienne : à aucun instant la page de TikTok en pause.
    const swift = readFileSync(join(MOBILE, "modules/spotto-player-snapshot/ios/SpottoPlayerSnapshotModule.swift"), "utf8");
    const place = between(swift, "private func placeHold(over webView: WKWebView) -> Bool {", "\n}\n");
    expect(place.indexOf("host.addSubview(replica)")).toBeLessThan(place.indexOf("previous.forEach { $0.removeFromSuperview() }"));
    // L'écran : le saut efface la zone et l'image posée, puis la machine fait le pas (rien d'autre à faire ici).
    const seek = between(SPOT, "const seek = useCallback(", "const chooseZone = useCallback(");
    // Retours du build 14 : entre les deux, la lecture d'arrivée est seulement notée comme faite (le membre a pris la main).
    expect(seek).toMatch(/invalidateFrame\(\);[\s\S]*dropPosed\(\);\s*dispatch\(\{ type: "seek" \}\);\s*(\/\/[^\n]*\s*)*if \(hook\.layersShown\) \{\s*playedItem\.current = tkRef\.current\.photoIndex;\s*setMomentToSeek\(null\);\s*\}\s*hook\.seek\(seconds\);/);
  });

  it("une vidéo de la galerie : « Choisir un autre moment » revient au choix du moment (jamais après « Recadrer »)", () => {
    expect(code("src/app/(app)/spot/video.tsx")).toContain('router.push({ pathname: "/spot/ciblage", params: { searchId: draft.searchId ?? "", moment: "1" } });');
    const ciblage = code("src/app/(app)/spot/ciblage.tsx");
    expect(ciblage).toContain('another={moment === "1" ? { label: t.targeting.anotherMoment, onPress: () => router.back() } : undefined}');
    // « Recadrer » rouvre cet écran sans `moment` ; croquis 42 (16 décembre 2026) : avec le cercle de la recherche (`again`).
    expect(code("src/components/spot-corrections.tsx")).toContain('router.replace({ pathname: "/spot/ciblage", params: { again: "1" } })');
  });
});

describe("textes : les deux catalogues, mêmes clés, même ordre, « vous »", () => {
  it("mot pour mot", () => {
    expect(fr.player.photos.counter(3, 8)).toBe("Photo 3/8");
    expect(fr.player.official.photoPosition(3, 8)).toBe("Photo 3 sur 8");
    expect([fr.player.photos.previousPhoto, fr.player.photos.nextPhoto, fr.player.photos.clearZone]).toEqual(["Photo précédente", "Photo suivante", "Effacer"]);
    expect([fr.player.native.otherMoment, fr.player.native.slideThenCircle]).toEqual(["Autre moment", "Glissez la barre, puis entourez la pièce"]);
    expect([fr.player.scrub.fineBack, fr.player.scrub.fineForward]).toEqual(["Reculer de 5 centièmes de seconde", "Avancer de 5 centièmes de seconde"]);
    expect([en.player.scrub.fineBack, en.player.scrub.fineForward]).toEqual(["Back five hundredths of a second", "Forward five hundredths of a second"]);
    expect("secondBack" in fr.player.scrub || "secondBackShort" in en.player.scrub).toBe(false);
    expect([fr.targeting.anotherPhoto, fr.targeting.anotherMoment]).toEqual(["Choisir une autre photo", "Choisir un autre moment"]);
    expect([en.player.native.otherMoment, en.player.native.slideThenCircle, en.targeting.anotherPhoto, en.targeting.anotherMoment]).toEqual([
      "Another moment",
      "Drag the bar, then circle the piece",
      "Choose another photo",
      "Choose another moment",
    ]);
    for (const section of ["photos", "native", "scrub"] as const) expect(Object.keys(en.player[section])).toEqual(Object.keys(fr.player[section]));
    expect(Object.keys(en.targeting)).toEqual(Object.keys(fr.targeting));
    // « vous », jamais « tu ».
    expect(fr.player.native.otherMomentHint).not.toMatch(/\btu\b|\bton\b|\bta\b|\btes\b/);
  });
});
