import { afterEach, describe, expect, it, vi } from "vitest";
import { SEARCH_CHRONO_STEPS } from "@monapp/shared-types";
import {
  CHRONO_LOG_MESSAGE,
  CHRONO_STEPS,
  addStep,
  chronoLogLine,
  chronoReply,
  flushParkedChronos,
  noteAppRequest,
  notePrepared,
  noteShopsDone,
  parkedChrono,
  resetSearchChronos,
  settleLaunch,
  startChrono,
  timed,
} from "../src/lib/searchChrono.js";
import { chronoEntries, chronoReport, countBy, median, percentile, summarizeSteps } from "../scripts/lib/chrono-recherche.js";

// Chronomètre d'une recherche (build 9, lot « vitesse de la recherche ») :
// la logique sans réseau — la ligne (des durées, des issues, 8 caractères de
// l'identifiant ; rien de personnel), la ligne gardée jusqu'à l'issue des
// boutiques, et le script qui en tire médiane et 90ᵉ centile.

const ID = "a1b2c3d4-0000-4000-8000-00000000abcd";

function fakeLog() {
  const lines: { line: Record<string, unknown>; msg: string }[] = [];
  return { lines, info: (line: Record<string, unknown>, msg: string) => void lines.push({ line, msg }) };
}

afterEach(() => {
  resetSearchChronos();
  vi.useRealTimers();
});

describe("la ligne du chronomètre", () => {
  it("permis : 8 caractères de l'identifiant, toutes les étapes (null quand elles n'ont pas eu lieu), des millisecondes entières, des issues", () => {
    const chrono = startChrono(ID, 1_000);
    addStep(chrono, "photoMs", 412.6);
    addStep(chrono, "lensMs", 5_000);
    addStep(chrono, "lensMs", 1);
    chrono.lensFrom = "call";
    chrono.lens = "found";
    const line = chronoLogLine(chrono);
    expect(line.id).toBe("a1b2c3d4");
    expect(line.photoMs).toBe(413);
    expect(line.lensMs).toBe(5_001);
    expect(line.cacheMs).toBeNull();
    expect(Object.keys(line)).toEqual(["id", "launch", "http", "lensFrom", "lens", "shopsMode", "shops", ...CHRONO_STEPS]);
  });

  it("refusé : ni l'identifiant entier, ni compte, ni mots, ni titre — seulement des nombres, null et des codes courts", () => {
    const chrono = startChrono(ID, 0);
    for (const step of CHRONO_STEPS) addStep(chrono, step, 7);
    Object.assign(chrono, { lensFrom: "cache", lens: "nothing_buyable", launch: "ok", http: 200, shopsMode: "early", shops: "shown" });
    const line = chronoLogLine(chrono);
    expect(JSON.stringify(line)).not.toContain(ID);
    for (const [key, value] of Object.entries(line)) {
      if (key === "id") continue;
      expect(value === null || typeof value === "number" || /^[a-z_]{2,16}$/.test(String(value)), key).toBe(true);
    }
  });

  it("timed : mesure une étape réussie comme une étape en erreur ; sans chronomètre, rien de plus", async () => {
    let clock = 100;
    const now = () => clock;
    const chrono = startChrono(ID, 0);
    await timed(chrono, "uploadMs", async () => void (clock += 30), now);
    await expect(timed(chrono, "reserveMs", async () => ((clock += 12), Promise.reject(new Error("panne"))), now)).rejects.toThrow("panne");
    expect(chrono.steps).toMatchObject({ uploadMs: 30, reserveMs: 12 });
    await expect(timed(null, "lensMs", async () => 42)).resolves.toBe(42);
    addStep(chrono, "lensMs", -5);
    expect(chrono.steps.lensMs).toBe(0);
  });

  it("préparation : sa durée et l'attente jusqu'au lancement, une seule fois ; plus de 10 minutes : oubliée", () => {
    notePrepared(ID, 180, 10_000);
    const chrono = startChrono(ID, 11_500);
    expect(chrono.steps).toMatchObject({ prepareMs: 180, gapMs: 1_500 });
    expect(startChrono(ID, 11_600).steps.prepareMs).toBeUndefined();
    notePrepared(ID, 180, 0);
    expect(startChrono(ID, 10 * 60_000 + 1).steps.prepareMs).toBeUndefined();
  });
});

describe("le chronomètre rendu à l'app (lot « chrono dans les statistiques »)", () => {
  it("la ligne sans l'identifiant, le code de réponse ni l'issue du lancement ; réponse pas encore partie : launchMs compté jusqu'à son envoi", () => {
    const log = fakeLog();
    const chrono = startChrono(ID, 1_000);
    addStep(chrono, "lensMs", 4_200.4);
    Object.assign(chrono, { lensFrom: "call", lens: "found", shopsAwaited: true });
    const sent = chronoReply(chrono, 6_250);
    // 31 décembre 2026 (lot « vitesse du serveur ») : `linksMs`, étape du journal du serveur seulement ;
    // ce que l'app reçoit reste exactement sa liste fermée (SEARCH_CHRONO_STEPS).
    expect(Object.keys(sent)).toEqual(["lensFrom", "lens", "shopsMode", "shops", ...SEARCH_CHRONO_STEPS]);
    expect(CHRONO_STEPS.filter((step) => !(SEARCH_CHRONO_STEPS as readonly string[]).includes(step))).toEqual(["linksMs"]);
    expect(CHRONO_STEPS.indexOf("linksMs")).toBe(CHRONO_STEPS.indexOf("discardMs") + 1);
    expect(sent).toMatchObject({ lensFrom: "call", lens: "found", shopsMode: null, shops: "pending", lensMs: 4_200, launchMs: 5_250, photoMs: null });
    expect(JSON.stringify(sent)).not.toContain(ID.slice(0, 8));
    // Réponse partie : le total réglé, celui de la ligne.
    settleLaunch(chrono, log, 200, 6_400);
    expect(chronoReply(chrono, 99_999).launchMs).toBe(5_400);
  });
});

describe("la ligne est écrite une fois, au bon moment", () => {
  it("sans boutiques attendues : tout de suite, avec le total du lancement et l'issue d'après le code de réponse", () => {
    const log = fakeLog();
    for (const [http, launch] of [
      [200, "ok"],
      [409, "refused"],
      [500, "error"],
      [null, "cancelled"],
    ] as const) {
      const chrono = startChrono(ID, 1_000);
      settleLaunch(chrono, log, http, 4_500);
      expect(log.lines.at(-1)).toEqual({ msg: CHRONO_LOG_MESSAGE, line: expect.objectContaining({ launch, http, launchMs: 3_500 }) });
    }
    expect(log.lines).toHaveLength(4);
  });

  it("boutiques attendues : gardée jusqu'à leur issue ET l'arrivée de la demande de l'app ; « Annuler » : écrite tout de suite", () => {
    const log = fakeLog();
    const chrono = startChrono(ID, 0);
    chrono.shopsAwaited = true;
    settleLaunch(chrono, log, 200, 6_000);
    expect(log.lines).toHaveLength(0);
    expect(parkedChrono(ID)).toBe(chrono);
    noteAppRequest(ID, 6_700);
    expect(log.lines).toHaveLength(0);
    chrono.shopsMode = "app";
    chrono.shops = "shown";
    noteShopsDone(ID);
    expect(log.lines).toEqual([{ msg: CHRONO_LOG_MESSAGE, line: expect.objectContaining({ shopsMode: "app", shops: "shown", appRequestMs: 700, launchMs: 6_000 }) }]);
    expect(parkedChrono(ID)).toBeNull();
    // Une seconde demande n'écrit rien de plus.
    noteAppRequest(ID, 9_000);
    noteShopsDone(ID);
    expect(log.lines).toHaveLength(1);

    const cancelled = startChrono(ID, 0);
    cancelled.shopsAwaited = true;
    settleLaunch(cancelled, log, null, 100);
    expect(log.lines.at(-1)!.line).toMatchObject({ launch: "cancelled", shops: null });
    expect(parkedChrono(ID)).toBeNull();
  });

  it("boutiques attendues mais réponse en erreur (500) : écrite tout de suite, l'app n'attend rien", () => {
    const log = fakeLog();
    const chrono = startChrono(ID, 0);
    chrono.shopsAwaited = true;
    settleLaunch(chrono, log, 500, 2_000);
    expect(log.lines).toEqual([{ msg: CHRONO_LOG_MESSAGE, line: expect.objectContaining({ launch: "error", http: 500, shops: null }) }]);
    expect(parkedChrono(ID)).toBeNull();
  });

  it("lancées tôt : l'attente de la demande de l'app jointe est notée (boutiques prêtes moins arrivée de l'app)", () => {
    const log = fakeLog();
    const chrono = startChrono(ID, 0);
    chrono.shopsAwaited = true;
    settleLaunch(chrono, log, 200, 5_000);
    chrono.shopsMode = "early";
    noteAppRequest(ID, 5_600);
    chrono.steps.shopsReadyMs = 4_000;
    noteShopsDone(ID);
    expect(log.lines[0]!.line).toMatchObject({ shopsMode: "early", appRequestMs: 600, shopsReadyMs: 4_000, joinWaitMs: 3_400 });
  });

  it("l'app ne demande jamais ses boutiques : écrite au bout d'une minute, boutiques « pending »", () => {
    vi.useFakeTimers();
    const log = fakeLog();
    const chrono = startChrono(ID, 0);
    chrono.shopsAwaited = true;
    settleLaunch(chrono, log, 200, 1_000);
    vi.advanceTimersByTime(59_999);
    expect(log.lines).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(log.lines).toEqual([{ msg: CHRONO_LOG_MESSAGE, line: expect.objectContaining({ shops: "pending", shopsMode: null, appRequestMs: null }) }]);
  });

  it("tests : flushParkedChronos écrit les lignes gardées", () => {
    const log = fakeLog();
    const chrono = startChrono(ID, 0);
    chrono.shopsAwaited = true;
    settleLaunch(chrono, log, 200, 1);
    flushParkedChronos();
    expect(log.lines).toHaveLength(1);
  });
});

describe("script chrono-recherche : médiane et 90ᵉ centile de chaque étape", () => {
  const line = (id: string, fields: Record<string, unknown>) => JSON.stringify({ level: 30, time: Number.parseInt(id, 16), msg: CHRONO_LOG_MESSAGE, id, ...fields });

  it("lit les lignes collées depuis Render (préfixe toléré), ignore le reste, compte une seule fois une ligne copiée deux fois", () => {
    const text = [
      `2026-12-08T21:00:00.000Z ${line("00000001", { launchMs: 9_000, lensMs: 5_000 })}`,
      "une autre ligne du journal",
      `{"msg":"Mesure recherche","callSeconds":5}`,
      `Dec 8 10:00:01 PM ${line("00000002", { launchMs: 7_000, lensMs: 3_000 })}`,
      line("00000002", { launchMs: 7_000, lensMs: 3_000 }),
      `${CHRONO_LOG_MESSAGE} {pas du json}`,
    ].join("\n");
    const entries = chronoEntries(text);
    expect(entries.map((entry) => entry.id)).toEqual(["00000001", "00000002"]);
  });

  it("médiane (moyenne des deux du milieu) et 90ᵉ centile au rang le plus proche", () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(percentile([], 90)).toBeNull();
    expect(percentile([5], 90)).toBe(5);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90)).toBe(9);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 90)).toBe(10);
  });

  it("par étape : seules les recherches où elle a eu lieu ; rapport par endroit où les boutiques ont été cherchées", () => {
    const entries = chronoEntries(
      [
        line("00000001", { lensMs: 4_000, cacheMs: null, shopsMode: "app", shops: "shown", appRequestMs: 800, shopsReadyMs: 6_000 }),
        line("00000002", { lensMs: 6_000, cacheMs: 50, shopsMode: "early", shops: "shown", appRequestMs: 700, shopsReadyMs: 4_500 }),
        line("00000003", { lensMs: null, cacheMs: 30, shopsMode: "early", shops: "empty", appRequestMs: null, shopsReadyMs: 3_000 }),
      ].join("\n")
    );
    const byStep = Object.fromEntries(summarizeSteps(entries).map((summary) => [summary.step, summary]));
    expect(byStep.lensMs).toEqual({ step: "lensMs", count: 2, median: 5_000, p90: 6_000 });
    expect(byStep.cacheMs).toMatchObject({ count: 2, median: 40 });
    expect(byStep.photoMs).toMatchObject({ count: 0, median: null, p90: null });
    expect(countBy(entries, "shopsMode")).toEqual({ app: 1, early: 2 });
    const report = chronoReport(entries);
    expect(report).toContain("3 recherche(s), dont 3 aboutie(s).");
    expect(report).toContain("Boutiques « app » (1)");
    expect(report).toContain("Boutiques « early » (2)");
    expect(report).toMatch(/lensMs\s+2\s+5\.00 s\s+6\.00 s/);
    expect(chronoReport([])).toContain("Aucune ligne");
  });

  it("refusé : les lancements refusés, en panne ou annulés n'entrent pas dans les durées (seulement dans les issues)", () => {
    const entries = chronoEntries(
      [line("00000001", { launch: "ok", photoMs: 1_000 }), line("00000002", { launch: "refused", photoMs: 9_000 }), line("00000003", { launch: "cancelled", photoMs: 9_000 })].join("\n")
    );
    const report = chronoReport(entries);
    expect(report).toContain("3 recherche(s), dont 1 aboutie(s).");
    expect(report).toMatch(/photoMs\s+1\s+1\.00 s\s+1\.00 s/);
    expect(report).toContain("launch : ok 1, refused 1, cancelled 1");
  });
});
