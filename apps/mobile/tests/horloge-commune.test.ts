import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLOCK_MARGIN_MS, createClock, nextMidnight, nextMinute, startOfDay } from "../src/lib/clock";
import { conversationTime } from "../src/lib/message-thread";
import { recentDayShort } from "../src/lib/recent-searches";

// Point 74 des retours du build 12 (recette du lot 8 : le point 70 testé au vrai passage de minuit). L'historique de
// Spotter gardait « Aujourd'hui » même en revenant sur l'écran ; la liste des conversations gardait « 23 h 55 » au lieu
// de « Hier ». L'horloge commune (lib/clock.ts) : une heure partagée, les affichages PRÉVENUS à minuit (écran ouvert), au
// retour sur un écran et au retour au premier plan ; un seul minuteur ; « il y a N min » à la minute seulement tant qu'un
// écran au premier plan le tient. Minuteurs simulés ; sans rendu (vitest.config.ts) : les écrans lus comme du texte.

const SRC = join(__dirname, "../src");
const read = (path: string) => readFileSync(join(SRC, path), "utf8");
const at = (y: number, mo: number, d: number, h = 12, mi = 0, s = 0) => new Date(y, mo - 1, d, h, mi, s).getTime();

/** L'app au premier plan ou non, comme AppState l'annonce. */
function appState() {
  let notify: ((active: boolean) => void) | null = null;
  const stop = vi.fn(() => {
    notify = null;
  });
  return {
    listen: (onActiveChange: (active: boolean) => void) => {
      notify = onActiveChange;
      return stop;
    },
    set: (active: boolean) => notify?.(active),
    listening: () => notify !== null,
    stop,
  };
}

describe("les limites : minuit à l'heure de l'appareil, la minute suivante", () => {
  it("minuit du jour, le prochain minuit (jamais « + 24 h »), le début de la minute suivante", () => {
    expect(startOfDay(at(2026, 12, 19, 23, 55))).toBe(at(2026, 12, 19, 0, 0));
    expect(nextMidnight(at(2026, 12, 19, 23, 55))).toBe(at(2026, 12, 20, 0, 0));
    expect(nextMidnight(at(2026, 12, 31, 8))).toBe(at(2027, 1, 1, 0, 0));
    expect(nextMinute(at(2026, 12, 19, 23, 55, 30))).toBe(at(2026, 12, 19, 23, 56));
    // Un jour de changement d'heure (fin octobre en France) : le prochain minuit est celui du calendrier.
    expect(nextMidnight(at(2026, 10, 25, 1))).toBe(new Date(2026, 9, 26).getTime());
  });
});

describe("l'horloge commune", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(at(2026, 12, 19, 23, 55, 10));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("passage de minuit, écran ouvert : les affichages sont prévenus juste après minuit, une seule fois ; le jour change", () => {
    const clock = createClock({ now: () => Date.now() });
    const listener = vi.fn();
    clock.subscribe(listener);
    const dayBefore = startOfDay(clock.reading());
    // Les minutes passent sans « il y a N min » à l'écran : personne n'est redessiné avant minuit.
    vi.advanceTimersByTime(4 * 60_000);
    expect(listener).not.toHaveBeenCalled();
    // Minuit passé (la marge comprise) : prévenus, et le jour lu est le nouveau.
    vi.advanceTimersByTime(60_000 + CLOCK_MARGIN_MS);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(startOfDay(clock.reading())).toBe(at(2026, 12, 20, 0, 0));
    expect(startOfDay(clock.reading())).not.toBe(dayBefore);
    // Ce que l'historique et la liste des conversations écrivent alors : « Hier », plus « Aujourd'hui » ni « 23 h 55 ».
    const lastMessage = new Date(at(2026, 12, 19, 23, 55)).toISOString();
    expect(conversationTime(lastMessage, "fr", new Date(dayBefore))).toBe("23 h 55");
    expect(conversationTime(lastMessage, "fr", new Date(startOfDay(clock.reading())))).toBe("Hier");
    expect(recentDayShort(lastMessage, "fr", new Date(dayBefore))).toBe("Aujourd'hui");
    expect(recentDayShort(lastMessage, "fr", new Date(startOfDay(clock.reading())))).toBe("Hier");
    // Et le minuit suivant, encore une fois (le minuteur est réarmé).
    vi.advanceTimersByTime(24 * 60 * 60_000);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("un seul minuteur pour toute l'app, quel que soit le nombre de cases et d'écrans ; aucun sans abonné", () => {
    const clock = createClock({ now: () => Date.now() });
    expect(vi.getTimerCount()).toBe(0);
    const stops = Array.from({ length: 40 }, () => clock.subscribe(vi.fn()));
    expect(vi.getTimerCount()).toBe(1);
    const releases = [clock.holdMinuteTicks(), clock.holdMinuteTicks()];
    expect(vi.getTimerCount()).toBe(1);
    for (const release of releases) release();
    expect(vi.getTimerCount()).toBe(1);
    for (const stop of stops) stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("retour sur un écran (refresh) : relue tout de suite, même si le minuteur a pris du retard ; rien si la minute n'a pas changé", () => {
    const clock = createClock({ now: () => Date.now() });
    const listener = vi.fn();
    clock.subscribe(listener);
    // Même minute : personne n'est redessiné.
    vi.setSystemTime(at(2026, 12, 19, 23, 55, 40));
    clock.refresh();
    expect(listener).not.toHaveBeenCalled();
    // Minuit passé sans que le minuteur ait sonné (application suspendue, minuteur en retard) : le retour suffit.
    vi.setSystemTime(at(2026, 12, 20, 0, 3));
    clock.refresh();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(startOfDay(clock.reading())).toBe(at(2026, 12, 20, 0, 0));
  });

  it("retour au premier plan : relue et les affichages prévenus ; en arrière-plan, aucun minuteur", () => {
    const app = appState();
    const clock = createClock({ now: () => Date.now(), listen: app.listen });
    const listener = vi.fn();
    clock.subscribe(listener);
    expect(app.listening()).toBe(true);
    app.set(false);
    expect(vi.getTimerCount()).toBe(0);
    // La nuit passe, l'app en arrière-plan.
    vi.setSystemTime(at(2026, 12, 20, 8, 15));
    expect(listener).not.toHaveBeenCalled();
    app.set(true);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(startOfDay(clock.reading())).toBe(at(2026, 12, 20, 0, 0));
    expect(vi.getTimerCount()).toBe(1);
  });

  it("« il y a N min » : à la minute tant qu'un écran au premier plan le tient ; lâché, retour à minuit seulement", () => {
    const clock = createClock({ now: () => Date.now() });
    const listener = vi.fn();
    clock.subscribe(listener);
    const release = clock.holdMinuteTicks();
    vi.advanceTimersByTime(50_000 + CLOCK_MARGIN_MS);
    expect(listener).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_000);
    expect(listener).toHaveBeenCalledTimes(2);
    // Le jour, lui, n'a pas changé : une case qui ne lit que le jour (useDayStart) ne serait pas redessinée.
    expect(startOfDay(clock.reading())).toBe(at(2026, 12, 19, 0, 0));
    release();
    release(); // lâché deux fois : sans effet
    vi.advanceTimersByTime(60_000);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("le dernier abonné parti : plus de minuteur ni d'écoute ; un premier affichage repart de l'heure du moment", () => {
    const app = appState();
    const clock = createClock({ now: () => Date.now(), listen: app.listen });
    const stop = clock.subscribe(vi.fn());
    stop();
    stop(); // désabonné deux fois : sans effet
    expect(app.stop).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    vi.setSystemTime(at(2026, 12, 20, 9, 0));
    expect(startOfDay(clock.reading())).toBe(at(2026, 12, 20, 0, 0));
  });

  // Relecture finale du lot 9 : sans minute tenue, l'heure partagée n'avançait qu'à minuit, au changement d'écran et au
  // premier plan ; l'écran qui revenait au premier plan (le Fil, Activité) se dessinait d'abord avec cette heure ancienne.
  it("un affichage lit toujours l'heure du moment, même sans minute tenue ; les abonnés prévenus juste après, une fois", async () => {
    vi.setSystemTime(at(2026, 12, 19, 23, 15, 10));
    const clock = createClock({ now: () => Date.now() });
    const listener = vi.fn();
    clock.subscribe(listener);
    // Vingt minutes sans « il y a N min » à l'écran ni changement d'écran : aucun minuteur n'a sonné.
    vi.setSystemTime(at(2026, 12, 19, 23, 35, 10));
    expect(listener).not.toHaveBeenCalled();
    // Le Fil revient au premier plan : son premier affichage lit l'heure du moment, pas celle d'il y a vingt minutes.
    expect(clock.reading()).toBe(at(2026, 12, 19, 23, 35, 10));
    expect(clock.reading()).toBe(at(2026, 12, 19, 23, 35, 10));
    // Refusé : une heure changée en silence sous des abonnés. Prévenus juste après cet affichage (jamais pendant), une
    // seule fois même si plusieurs affichages ont lu la nouvelle heure.
    expect(listener).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(listener).toHaveBeenCalledTimes(1);
    // Même minute : la même heure (useSyncExternalStore : rien à redessiner), personne de plus prévenu.
    vi.setSystemTime(at(2026, 12, 19, 23, 35, 50));
    expect(clock.reading()).toBe(at(2026, 12, 19, 23, 35, 10));
    await Promise.resolve();
    expect(listener).toHaveBeenCalledTimes(1);
    // Minuit passé, lu par un affichage avant que le minuteur ne sonne : le jour change, les abonnés le savent.
    vi.setSystemTime(at(2026, 12, 20, 0, 0, 5));
    expect(startOfDay(clock.reading())).toBe(at(2026, 12, 20, 0, 0));
    await Promise.resolve();
    expect(listener).toHaveBeenCalledTimes(2);
    // Toujours un seul minuteur.
    expect(vi.getTimerCount()).toBe(1);
  });
});

describe("branchement (lecture du code)", () => {
  it("les crochets : le jour pour tous, la minute seulement écran au premier plan, un texte redessiné quand il change", () => {
    const hooks = read("lib/use-clock.ts");
    expect(hooks).toContain("const subscription = AppState.addEventListener(\"change\", (state) => onActiveChange(state === \"active\"));");
    expect(hooks).toContain("return useSyncExternalStore(clock.subscribe, dayStartReading, dayStartReading);");
    expect(hooks).toContain("const focused = useIsFocused();");
    expect(hooks).toContain("useEffect(() => (focused ? clock.holdMinuteTicks() : undefined), [focused]);");
    expect(hooks).toContain("return useSyncExternalStore(focused ? clock.subscribe : NO_SUBSCRIPTION, clock.reading, clock.reading);");
    expect(hooks).toContain("const read = () => text(clock.reading());");
    // Retour sur un écran : l'adresse change, l'heure est relue (une seule fois, à la racine).
    const layout = read("app/_layout.tsx");
    expect(layout).toMatch(/useEffect\(\(\) => \{\s+refreshClock\(\);\s+\}, \[pathname\]\);/);
    expect(read("lib/clock.ts")).not.toMatch(/^import /m);
  });

  // Chaque date relative de l'app (« Aujourd'hui », « Hier », « 14 h 32 » d'aujourd'hui, « il y a 5 min »,
  // « aujourd'hui à 14 h 32 ») reçoit l'heure ou le jour de l'horloge commune : jamais l'heure par défaut (`new Date()`),
  // qu'une case gardée ou compilée ne relit pas.
  it("toutes les dates relatives des écrans reçoivent l'heure commune (refusé : l'heure par défaut)", () => {
    const NAMES = ["conversationTime", "conversationTimeSpoken", "messageMenuDate", "separatorLabel", "threadLayout", "recentDayLabel", "recentDayShort", "formatReadAt", "timeAgo", "timeAgoSpoken", "noticeText"];
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? walk(path) : name.endsWith(".tsx") ? [path] : [];
      });
    /** Les arguments, au premier niveau, de l'appel dont la parenthèse ouvrante est à `open`. */
    const args = (source: string, open: number): string[] => {
      let depth = 0;
      let current = "";
      const found: string[] = [];
      for (let i = open; i < source.length; i += 1) {
        const char = source[i]!;
        if ("([{".includes(char)) {
          depth += 1;
          if (depth === 1) continue;
        } else if (")]}".includes(char)) {
          depth -= 1;
          if (depth === 0) break;
        } else if (char === "," && depth === 1) {
          found.push(current.trim());
          current = "";
          continue;
        }
        current += char;
      }
      if (current.trim() !== "") found.push(current.trim());
      return found;
    };
    const offenders: string[] = [];
    let calls = 0;
    for (const path of walk(SRC)) {
      const source = readFileSync(path, "utf8");
      const file = path.slice(SRC.length + 1);
      // Seulement les fonctions de lib/ (un écran peut avoir sa propre fonction du même nom, sans date).
      const imported = NAMES.filter((name) => new RegExp(`import \\{[^}]*\\b${name}\\b[^}]*\\} from "@/lib/`).test(source));
      if (imported.length === 0) continue;
      if (!source.includes('from "@/lib/use-clock"')) offenders.push(`${file} : sans l'horloge commune`);
      for (const match of source.matchAll(new RegExp(`\\b(${imported.join("|")})\\(`, "g"))) {
        calls += 1;
        const given = args(source, match.index! + match[0].length - 1);
        // noticeText(notice, now, locale) : l'heure en deuxième ; les autres : en troisième.
        const needed = match[1] === "noticeText" ? 2 : 3;
        if (given.length < needed) offenders.push(`${file} : ${match[1]}(${given.join(", ")})`);
      }
    }
    expect(calls).toBeGreaterThan(15);
    expect(offenders).toEqual([]);
  });
});
