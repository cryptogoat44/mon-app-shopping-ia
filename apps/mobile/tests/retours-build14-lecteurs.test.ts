import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Retours du fondateur sur le build 14, essayé sur son iPhone (26 décembre 2026), pour les lecteurs :
// - « pour toutes les vidéos (Instagram et TikTok compris), je veux qu'elle se lise par défaut dès qu'elle est chargée,
//   ensuite la personne met pause » ;
// - « lorsque je reviens à la première photo […] j'ai un bug et ce n'est pas la première photo » ;
// - « dès que je change de photo, le son se coupe » (la machine : tests/tiktok-pause-tenue.test.ts).
const read = (...path: string[]) => readFileSync(join(__dirname, "..", ...path), "utf8");
const SCREEN = read("src", "components", "official-spot.tsx");
const between = (text: string, start: string, end: string) => {
  const from = text.indexOf(start);
  expect(from, start).toBeGreaterThan(-1);
  const to = text.indexOf(end, from);
  expect(to, end).toBeGreaterThan(from);
  return text.slice(from, to);
};

describe("toute vidéo se lit toute seule dès qu'elle est chargée", () => {
  const arrival = between(SCREEN, "// La lecture d'arrivée, quand la machine du lecteur ne l'a pas faite elle-même", "const chooseZone = useCallback(");

  it("chaque vidéo rejointe, une seule fois : la première pause du membre n'est jamais suivie d'une relance", () => {
    expect(arrival).toContain('if (state.phase === "playing" || state.phase === "circled") playedItem.current = tk.photoIndex;');
    expect(arrival).toContain("if (playedItem.current === tk.photoIndex || awaitedItem.current !== null || tk.pendingPhoto !== null) return;");
    expect(arrival).toMatch(/playedItem\.current = tk\.photoIndex;\s*play\(\);\s*\}, \[/);
    // L'élément suivant d'une publication mêlée a droit à la sienne.
    expect(SCREEN).toContain("if (playedItem.current !== tk.photoIndex) playedItem.current = null;");
  });

  it("jamais sous un doigt qui trace ou glisse la barre, ni écran recouvert, ni avant que la vidéo soit prête et peinte", () => {
    expect(arrival).toContain('if (!hook.revealed || !hook.layersShown || !canPlay || state.phase !== "paused" || busy || tracing || scrubbing || !appActive || !focused) return;');
    expect(arrival).toContain("if (bridge) return;");
  });

  it("une pièce entourée sur la copie du moment, ou un doigt posé dessus, retient la lecture ; un simple toucher la demande", () => {
    expect(SCREEN).toContain("if (dragging && posedRef.current?.early) playedItem.current = tkRef.current.photoIndex;");
    expect(between(SCREEN, "const tapPaused = useCallback(", "}, [busy, play, hook.revealed]);")).toContain("if (!hook.revealed) playedItem.current = null;");
  });

  it("revenu à un lecteur déjà ouvert pour une autre pièce, ou rouvert après un arrêt de sa vue web : en pause à son moment", () => {
    expect(between(SCREEN, "if (startKey) setResultBehind(startKey);", "const image = momentRef.current;")).toContain("playedItem.current = startAt?.photoIndex ?? tkRef.current.photoIndex;");
    expect(SCREEN).toContain("const playedItem = useRef<number | null>(playWhenReady ? null : arrivalStart);");
    expect(read("src", "components", "official-gate.tsx")).toContain("playWhenReady={stage.playNow && stage.mount === 0}");
  });

  it("une recherche rouverte sur le 3e élément d'une publication mêlée : la vidéo du 1er ne part pas avant", () => {
    expect(SCREEN).toContain("const awaitedItem = useRef<number | null>(arrivalStart > 0 ? arrivalStart : null);");
    expect(SCREEN).toContain("if (awaitedItem.current === tk.photoIndex) awaitedItem.current = null;");
  });
});

describe("publication Instagram mêlée : revenir à une photo montre cette photo", () => {
  it("une pièce entourée pendant l'arrivée attend que la photo soit calée ; l'image n'est jamais prise avant", () => {
    const capture = between(SCREEN, "const captureNow = useCallback(", "const result = await captureFrame(");
    expect(capture).toMatch(/if \(arrivingRef\.current\) \{\s*for \(let waited = 0; waited < IG_ARRIVAL_WAIT_MS && arrivingRef\.current; waited \+= 40\)/);
    expect(capture).toContain("await new Promise<void>((resolve) => setTimeout(resolve, IG_STILL_AFTER_MS));");
    expect(capture).toContain("if (!alive.current || token !== captureToken.current) return null;");
  });

  it("une photo demandée pendant l'amorçage de la vidéo rejointe n'est plus perdue : elle part dès que la vidéo est prête", () => {
    expect(SCREEN).toContain("if (next >= 0 && (hook.revealed ? current.pendingPhoto !== null : openedOnce.current)) {");
    expect(SCREEN).toMatch(/if \(!hook\.revealed \|\| tk\.pendingPhoto !== null \|\| wantedPhoto\.current === null\) return;\s*const wanted = wantedPhoto\.current;/);
    expect(SCREEN).toContain("}, [hook.revealed, tk.pendingPhoto, tk.photoIndex, goTo]);");
  });
});
