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
    expect(arrival).toContain('if ((state.phase === "playing" && focused && appActive) || state.phase === "circled") playedItem.current = tk.photoIndex;');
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
    expect(between(SCREEN, "const tapPaused = useCallback(", "}, [busy, play, hook.revealed, landing, playOnceLanded]);")).toContain("if (!hook.revealed || landing) return playOnceLanded();");
    // Relecture du build 15 : « Reprendre la vidéo », touché avant que le lecteur soit prêt, ne faisait rien.
    expect(between(SCREEN, "const playWhenFree = useCallback(", "}, [busy, play, hook.revealed, landing, playOnceLanded]);")).toContain("if (!hook.revealed || landing) return playOnceLanded();");
    // Réseau lent, moment gardé encore en route : Lecture attend son image (lancée tout de suite, elle finissait arrêtée) ;
    // s'il bute, elle part sans l'attendre.
    expect(SCREEN).toContain("const landing = momentToSeek !== null && momentToSeek.sent && !hook.frameConfirmed && !hook.loadingFrame;");
    // Relecture du 1er janvier 2027 : la demande est aussi dite au lecteur d'Instagram, qui la refait une fois rouvert.
    expect(between(SCREEN, "const playOnceLanded = useCallback(", "}, [invalidateFrame, dropPosed, onPlayWanted]);")).toMatch(/if \(posedRef\.current\?\.held === true\) dropPosed\(\);\s*dispatch\(\{ type: "clear" \}\);\s*playedItem\.current = null;/);
  });

  it("la barre ou un pas pendant que le moment gardé arrive : le membre a pris la main, la vidéo ne part pas de l'image choisie", () => {
    const seek = between(SCREEN, "const seek = useCallback(", "[hook, invalidateFrame, dropPosed]");
    expect(seek).toMatch(/if \(hook\.layersShown\) \{\s*playedItem\.current = tkRef\.current\.photoIndex;\s*setMomentToSeek\(null\);\s*\}\s*hook\.seek\(seconds\);/);
  });

  it("revenu à un lecteur déjà ouvert pour une autre pièce, ou rouvert après s'être arrêté en pause : en pause à son moment", () => {
    expect(between(SCREEN, "if (startKey) setResultBehind(startKey);", "const image = momentRef.current")).toContain("playedItem.current = startAt?.photoIndex ?? tkRef.current.photoIndex;");
    expect(SCREEN).toContain("const playedItem = useRef<number | null>(playWhenReady ? null : arrivalStart);");
    // 1er janvier 2027 : un lecteur arrêté pendant qu'il jouait, ou avant d'avoir joué, se relance tout seul.
    expect(read("src", "components", "official-gate.tsx")).toContain("playWhenReady={stage.playNow && (resume === null || resume.play)}");
  });

  it("une recherche rouverte sur le 3e élément d'une publication mêlée : la vidéo du 1er ne part pas avant", () => {
    expect(SCREEN).toContain("const awaitedItem = useRef<number | null>(arrivalStart > 0 ? arrivalStart : null);");
    expect(SCREEN).toContain("if (awaitedItem.current === tk.photoIndex) awaitedItem.current = null;");
  });
});

// Relecture de ces changements (27 décembre 2026) : les cas trouvés et corrigés avant l'envoi.
describe("la lecture toute seule ne gêne jamais", () => {
  it("écran quitté pendant « Préparation… » : TikTok est arrêté dès qu'il part, et se lit au retour", () => {
    const covered = between(SCREEN, "const musicStarted = useRef(false);", "}, [platform, tk.playing, tk.music, focused, appActive, toggleMusic]);");
    expect(covered).toContain('if (platform !== "tiktok") return;');
    expect(covered).toContain('if ((away && (tk.playing || tk.music === true)) || (first && phaseRef.current === "circled")) pauseRef.current();');
    // Relecture du build 15 : l'app au second plan (Centre de contrôle) compte comme un écran recouvert ; la musique d'un
    // diaporama arrêtée ainsi avant qu'on l'ait entendue part au retour, une fois, jamais sous une pièce entourée.
    expect(covered).toContain("const away = !focused || !appActive;");
    expect(covered).toMatch(/if \(first\) \{\s*musicStarted\.current = true;\s*musicOwed\.current = away;\s*\}/);
    expect(covered).toMatch(/if \(away \|\| !musicOwed\.current\) return;\s*musicOwed\.current = false;\s*if \(tk\.music === false && phaseRef\.current !== "circled"\) toggleMusic\(\);/);
    // La lecture d'arrivée n'est tenue pour faite que devant la personne.
    expect(SCREEN).toContain("if (focusedRef.current && appActive) playedItem.current = tkRef.current.photoIndex;");
  });

  it("une recherche rouverte sur une vidéo d'une publication : le saut à son moment part avant la lecture ; un autre élément demandé l'oublie", () => {
    const seek = SCREEN.indexOf("seekMoment(momentToSeek.seconds);");
    expect(seek).toBeGreaterThan(-1);
    expect(seek).toBeLessThan(SCREEN.indexOf("if (playedItem.current === tk.photoIndex || awaitedItem.current !== null || tk.pendingPhoto !== null) return;"));
    expect(SCREEN).toContain("const seekMoment = hook.seek;");
    // La lecture attend l'image du moment (lancée pendant un saut lent, la vidéo finissait arrêtée, sans rien à entourer) ;
    // et le moment attend le toucher demandé par iOS en mode économie d'énergie.
    expect(SCREEN).toContain("if (hook.frameConfirmed || tk.playing) setMomentToSeek(null);");
    expect(SCREEN).toContain("if (momentToSeek === null || !hook.revealed || !hook.layersShown || !canPlay || tk.pendingPhoto !== null || tk.photoIndex !== momentToSeek.item) return;");
    expect(SCREEN).toMatch(/if \(momentToSeek !== null\) return;\s*if \(playedItem\.current === tk\.photoIndex/);
    expect(between(SCREEN, "const goTo = useCallback(", "dispatch({ type: \"item\", kind: \"photo\" });").match(/setMomentToSeek\(null\);/g)).toHaveLength(2);
    // Revenu à un lecteur déjà ouvert : après la demande de l'élément (qui l'aurait oublié).
    expect(SCREEN).toMatch(/goTo\(startAt\.photoIndex\);\s*setMomentToSeek\(keptMoment\(startAt\)\);/);
  });

  it("d'une vidéo à une autre : pas de voile « Préparation… » avant un vrai retard, et rien d'entourable entre-temps", () => {
    expect(SCREEN).toContain('const rejoining = platform === "instagram" && isPhotos && !revealed && openedOnce.current;');
    expect(SCREEN).toContain("revealed={revealed || (rejoining && !veil.late)}");
    expect(SCREEN).toContain("traceAllowed={hook.frameConfirmed || posed !== null}");
    expect(read("src", "lib", "use-official-driver.ts")).toContain("export const IG_ITEM_VEIL_AFTER_MS = 600;");
  });

  it("la musique d'un diaporama : la photo entourée par VoiceOver est gardée ; elle s'arrête quand la recherche part", () => {
    expect(between(SCREEN, "const chooseZone = useCallback(", "[ensureFrame, hook]")).toContain("if (tkRef.current.music === true) hook.keepPhoto();");
    expect(between(SCREEN, "const holdShown = useCallback(", "}, [hook]);")).toContain("if (tkRef.current.music === true) hook.keepPhoto();");
    expect(SCREEN).toMatch(/if \(!working\) return;\s*Keyboard\.dismiss\(\);\s*if \(tkRef\.current\.music === true\) pauseRef\.current\(\);\s*\}, \[working\]\);/);
  });
});

describe("publication Instagram mêlée : revenir à une photo montre cette photo", () => {
  it("une pièce entourée pendant l'arrivée attend que la photo soit calée ; l'image n'est jamais prise avant", () => {
    const capture = between(SCREEN, "const captureNow = useCallback(", "const result = await captureFrame(");
    expect(capture).toMatch(/if \(arrivingRef\.current && at\.still === droppedStill\.current\) \{\s*for \(let waited = 0; waited < IG_ARRIVAL_WAIT_MS && arrivingRef\.current; waited \+= 40\)/);
    expect(capture).toContain("await new Promise<void>((resolve) => setTimeout(resolve, IG_STILL_AFTER_MS));");
    expect(capture).toContain("if (!alive.current || token !== captureToken.current) return null;");
  });

  it("une photo demandée pendant l'amorçage de la vidéo rejointe n'est plus perdue : elle part dès que la vidéo est prête", () => {
    expect(SCREEN).toContain("if (next >= 0 && (hook.revealed ? current.pendingPhoto !== null : openedOnce.current)) {");
    expect(SCREEN).toMatch(/if \(!hook\.revealed \|\| tk\.pendingPhoto !== null \|\| wantedPhoto\.current === null\) return;\s*const wanted = wantedPhoto\.current;/);
    expect(SCREEN).toContain("}, [hook.revealed, tk.pendingPhoto, tk.photoIndex, goTo]);");
  });
});
