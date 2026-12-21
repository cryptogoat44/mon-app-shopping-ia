import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as filmstrip from "../src/lib/filmstrip";
import { adjacentStop, nearestStopIndex, snapToStop } from "../src/lib/filmstrip";
import { sanitizeProps } from "../src/lib/analytics-events";

// Retours du build 5, lot « lecteur Instagram » : la pellicule (quelques images fixes de toute la vidéo, tirées par
// notre service vidéo). Build 9 (lot « branchement ») : elle est RETIRÉE de l'app — notre service téléchargeait la
// vidéo (règle Apple 5.2.3). Restent les crans de la barre (components/player-controls.tsx, prop `stops`) et les
// valeurs de statistiques que les apps installées envoient encore. Logique pure, puis tests qui lisent le source : un
// cas permis et un cas refusé par règle.
const MOBILE = join(__dirname, "..");
const code = (path: string) =>
  readFileSync(join(MOBILE, path), "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
const screen = code("src/app/(app)/spot/lecteur.tsx");
const controls = code("src/components/player-controls.tsx");
const api = code("src/lib/api.ts");

describe("les crans de la barre", () => {
  const stops = [0.5, 3.2, 6.5];
  it("le cran le plus proche ; « ‹ » « › » de cran en cran, rien au bout", () => {
    expect(nearestStopIndex(stops, 0)).toBe(0);
    expect(nearestStopIndex(stops, 4.5)).toBe(1);
    expect(nearestStopIndex(stops, 5)).toBe(2);
    expect(snapToStop(stops, 9)).toBe(6.5);
    expect(adjacentStop(stops, 3.2, 1)).toBe(6.5);
    expect(adjacentStop(stops, 3.3, -1)).toBe(0.5);
    expect(adjacentStop(stops, 6.5, 1)).toBeNull();
    expect(adjacentStop(stops, 0.5, -1)).toBeNull();
    expect(adjacentStop([], 1, 1)).toBeNull();
    expect(snapToStop([], 2)).toBe(2);
  });

  it("la barre : sans `stops`, Lecture et son comme avant ; avec, ni l'un ni l'autre, et un cran par position", () => {
    expect(controls).toContain("const stills = p.stops !== undefined;");
    expect(controls).toContain("{stills ? null : (");
    // Retours du build 11 (point 16) : sans crans, un pas part de `stepBase` (l'instant demandé par le pas d'avant) ; avec
    // les crans, toujours de l'instant montré.
    expect(controls).toContain("const from = stops ? shown.current : stepBase(shown.current, stepFrom.current);");
    // Recette du build 12 (point 47) : sans crans, un pas qui défait le dernier redemande exactement l'instant d'où il
    // partait (lib/circled-row.ts, trailBack) ; avec les crans, comme avant.
    expect(controls).toContain("const next = stops ? adjacentStop(stops, from, direction) : (undone ?? stepSeconds(from, direction * live.current.step, live.current.duration));");
  });
});

describe("build 9 : la pellicule est retirée de l'app", () => {
  it("refusé : la relecture de la réponse du serveur et la règle « pellicule d'abord » n'existent plus", () => {
    expect("parseFilmstrip" in filmstrip).toBe(false);
    expect("afterUnplayable" in filmstrip).toBe(false);
    expect("FILMSTRIP_MAX_FRAMES" in filmstrip).toBe(false);
  });

  it("refusé : aucun appel à POST /api/video-links/filmstrip, aucun écran « pellicule » dans l'écran du build 6", () => {
    expect(api).not.toMatch(/filmstrip/i);
    expect(screen).not.toMatch(/filmstrip|spotFilmstrip|filmSeek|startFilmstrip/);
    expect(screen).not.toContain('stage.kind === "filmstrip"');
  });

  it("permis : l'écran de secours suit directement un lecteur qui ne peut pas lire (aucune étape de plus)", () => {
    expect(screen).toContain('if (platform) track("player_unavailable", { platform, reason, next: "screenshot", link_platform: platform });\n    setStage({ kind: "fallback", reason });');
  });
});

describe("statistiques (les apps installées du build 5 au build 8 les envoient encore : le catalogue les garde)", () => {
  it("permis : player_filmstrip shown / failed, player_spot filmstrip, player_unavailable next filmstrip ; refusé : une autre valeur", () => {
    expect(sanitizeProps("player_filmstrip", { result: "shown", link_platform: "instagram" })).toEqual({ result: "shown", link_platform: "instagram" });
    expect(sanitizeProps("player_filmstrip", { result: "failed" })).toEqual({ result: "failed" });
    expect(sanitizeProps("player_filmstrip", { result: "0:04" })).toEqual({});
    expect(sanitizeProps("player_spot", { image_source: "filmstrip" }).image_source).toBe("filmstrip");
    expect(sanitizeProps("player_unavailable", { next: "filmstrip" }).next).toBe("filmstrip");
  });
});
