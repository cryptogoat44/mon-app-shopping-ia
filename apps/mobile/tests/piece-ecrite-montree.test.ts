// Demande du fondateur du 30 décembre 2026 : plusieurs pièces dans la zone entourée, le membre écrit laquelle ; la
// lumière passe sur CETTE pièce avant la recherche, « pour que la personne sache que c'est bien cette pièce là qui va
// être recherchée ». Le serveur : apps/backend/tests/precisionParEcritIaRoute.test.ts.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { currentAnswer, foundCrop, namedStatus, namedZone } from "../src/lib/named-piece-zone";
import { sameCircle, zoneFromCrop } from "../src/lib/piece-trace";
import { pieceAiAllowed } from "../src/lib/spot-draft";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

const code = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const mine = zoneFromCrop({ x: 0.2, y: 0.1, width: 0.5, height: 0.8 });
const trousers = { x: 0.3, y: 0.45, width: 0.25, height: 0.4 };

describe("la zone de la pièce repérée", () => {
  it("la recherche porte exactement sur le cadre de l'IA ; le tour dessiné est à peine plus large, dans l'image", () => {
    const zone = namedZone(trousers, mine);
    expect(zone.crop).toEqual(trousers);
    expect(zone.from).toBe(mine);
    const xs = zone.trace!.map((p) => p.x);
    const ys = zone.trace!.map((p) => p.y);
    expect(Math.min(...xs)).toBeCloseTo(0.3 - 0.25 * 0.08);
    expect(Math.max(...xs)).toBeCloseTo(0.55 + 0.25 * 0.08);
    expect(Math.min(...ys)).toBeCloseTo(0.45 - 0.4 * 0.08);
    expect(Math.max(...ys)).toBeCloseTo(0.85 + 0.4 * 0.08);
    expect(zone.trace![0].x).toBeCloseTo(zone.trace!.at(-1)!.x);
    expect(zone.trace![0].y).toBeCloseTo(zone.trace!.at(-1)!.y);
    for (const p of namedZone({ x: 0, y: 0, width: 1, height: 1 }, mine).trace!) expect(p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1).toBe(true);
  });

  it("une réponse ne vaut que pour ses mots et sa zone : autre chose, et la lumière revient à la zone du membre", () => {
    const answer = { from: mine, words: "le pantalon rose", zone: namedZone(trousers, mine) };
    expect(currentAnswer(answer, mine, " le pantalon rose ")).toBe(answer);
    expect(currentAnswer(answer, mine, "le sac noir")).toBeNull();
    expect(currentAnswer(answer, mine, "")).toBeNull();
    expect(currentAnswer(answer, zoneFromCrop(mine.crop), "le pantalon rose")).toBeNull();
    expect(currentAnswer(answer, null, "le pantalon rose")).toBeNull();
    expect(currentAnswer(null, mine, "le pantalon rose")).toBeNull();
  });

  it("le même tour : du membre à la pièce, d'une pièce à l'autre, et retour ; jamais avec un nouveau tracé", () => {
    const a = namedZone(trousers, mine);
    const b = namedZone({ ...trousers, y: 0.2 }, mine);
    for (const [x, y] of [[mine, a], [a, mine], [a, b], [mine, mine]] as const) expect(sameCircle(x, y)).toBe(true);
    const again = zoneFromCrop(mine.crop);
    expect(sameCircle(mine, again)).toBe(false);
    expect(sameCircle(a, again)).toBe(false);
  });

  it("la réponse du serveur n'est jamais crue sur parole", () => {
    expect(foundCrop(trousers)).toEqual(trousers);
    for (const bad of [null, undefined, "x", {}, { ...trousers, x: -0.1 }, { ...trousers, width: 0 }, { ...trousers, height: 0.9 }, { ...trousers, y: Number.NaN }, { ...trousers, width: "0.2" }]) expect(foundCrop(bad), JSON.stringify(bad)).toBeNull();
  });
});

describe("ce qui est dit", () => {
  const found = { from: mine, words: "x", zone: namedZone(trousers, mine) };

  it("repérée, pas repérée, en cours ; rien sans l'IA ni avant qu'on la demande", () => {
    expect(namedStatus(true, found, false)).toBe("found");
    expect(namedStatus(true, { ...found, zone: null }, false)).toBe("missing");
    expect(namedStatus(true, null, true)).toBe("searching");
    expect(namedStatus(true, null, false)).toBeNull();
    expect(namedStatus(false, found, true)).toBeNull();
  });

  it("à la place de la ligne « Sans précision… », jamais plus longue : la photo ne change pas de taille", () => {
    for (const texts of [fr, en]) for (const text of Object.values(texts.launch.namedPieceStatus)) expect(text.length).toBeLessThanOrEqual(texts.launch.wordsRisk.length);
    expect(Object.keys(fr.launch.namedPieceStatus)).toEqual(Object.keys(en.launch.namedPieceStatus));
  });
});

describe("le parcours", () => {
  const question = code("lib/use-spot-question.ts");
  const hook = code("lib/use-named-piece-zone.ts");
  const launch = question.slice(question.indexOf("async function launchNamed()"), question.indexOf("const wasTyping"));

  it("les trois écrans où l'on entoure éclairent la même zone", () => {
    expect(code("app/(app)/spot/lancer.tsx")).toContain("zone={question.shownZone}");
    expect(code("app/(app)/spot/ciblage.tsx")).toContain("zone={question.shownZone}");
    expect(code("components/official-spot.tsx")).toContain("zone={question.shownZone ?? state.zone}");
    expect(question).toContain("const shownZone = (pieceAi ? named.answer?.zone : null) ?? zone;");
  });

  it("montrée, puis cherchée : la recherche part sur la zone montrée, sans second appel à l'IA", () => {
    expect(launch).toContain('if (outcome.kind === "found") flow.launchPhotoWith("shown", outcome.zone.crop);');
    // Pas reconnue : la zone du membre, sans redemander ; demande qui n'a pas abouti : le serveur essaie, comme avant.
    expect(launch).toContain('else flow.launchPhotoWith(outcome.kind === "failed");');
    expect(launch.indexOf("PIECE_SHOWN_MS")).toBeLessThan(launch.indexOf("flow.launchPhotoWith("));
    expect(pieceAiAllowed({ words: "le pantalon", pieceAiAsked: "shown" })).toBe(true);
    expect(pieceAiAllowed({ words: "", pieceAiAsked: "shown" })).toBe(false);
  });

  it("changer les mots ou la zone, ou quitter l'écran, arrête le départ avant la recherche", () => {
    expect(question).toContain("useEffect(() => stopDeparture, [stopDeparture, zone, query]);");
    expect(question.slice(question.indexOf("useFocusEffect("), question.indexOf("async function launchNamed()"))).toContain("stopDeparture();");
    expect(launch).toContain("departure.current === mine && stillAsking.current()");
    expect(launch).toContain("if (!going()) return;");
  });

  it("un seul appel pour les mêmes mots ; dix secondes au plus ; jamais sans l'accord", () => {
    expect(hook).toContain("if (running.current) return running.current.outcome;");
    expect(hook).toContain("[uri, zone, typed]");
    expect(hook).toContain("const LOCATE_TIMEOUT_MS = 10_000;");
    expect(question).toContain("if (pieceAi && stillAsking.current()) void named.locate();");
    expect(question).toContain("...(pieceAi ? { onLaunch: () => void launchNamed() } : {})");
  });

  it("la lumière d'avant s'efface pendant que la nouvelle arrive ; jamais redessinée pendant qu'elle bouge", () => {
    const light = code("components/piece-light.tsx");
    expect(light).toContain("key={item.id}");
    expect(light).toContain("Animated.timing(opacity, { toValue: 0, duration: duration.standard");
    expect(light).toContain("last.before === item ? { ...last, before: null } : last");
    // Elle arrive en se resserrant, sauf quand l'écran s'ouvre avec elle.
    expect(code("lib/use-piece-light.ts")).toContain("const arriving = fresh.current === zone || (zone.from !== undefined && zone !== opened.current);");
  });
});
