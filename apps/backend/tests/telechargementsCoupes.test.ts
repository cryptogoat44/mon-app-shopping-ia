import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Build 9 (lot « branchement ») : l'app ne télécharge plus aucun média (règle Apple 5.2.3) et n'appelle plus les
// routes qui en font télécharger un par le service vidéo (relais, image du moment, pellicule, analyse d'un lien).
// Côté serveur, ces routes restent pour les apps déjà installées (builds 6 à 8) jusqu'au build 10 : chacune répond
// « désactivé » (503) tant que son interrupteur est éteint (tests/videoLinkMedia.test.ts, videoLinkFrame.test.ts,
// videoLinkFilmstrip.test.ts, videoLinkAnalysis.test.ts), et chaque interrupteur est ÉTEINT par défaut : seule la
// valeur exacte « true » l'allume. Une ancienne app retombe alors sur son lecteur officiel ou son écran de secours.
const ENV = readFileSync(new URL("../src/env.ts", import.meta.url), "utf8");
const DOWNLOAD_SWITCHES = [
  "VIDEO_LINK_MEDIA_ENABLED",
  "VIDEO_LINK_MEDIA_INSTAGRAM_ENABLED",
  "VIDEO_LINK_FRAME_ENABLED",
  "VIDEO_LINK_FRAME_INSTAGRAM_ENABLED",
  "VIDEO_LINK_FILMSTRIP_ENABLED",
  "VIDEO_LINK_ANALYSIS_ENABLED",
] as const;

describe("les routes qui font télécharger un média : éteintes par défaut", () => {
  it("chaque interrupteur ne s'allume que par la valeur exacte « true » (absent = éteint)", () => {
    for (const name of DOWNLOAD_SWITCHES) {
      expect(ENV, name).toContain(`  ${name}: z\n    .string()\n    .optional()\n    .transform((value) => value === "true"),`);
    }
  });

  it("refusé : un interrupteur de téléchargement allumé par défaut (« !== \"false\" »), comme les coupe-circuits", () => {
    for (const name of DOWNLOAD_SWITCHES) {
      const block = ENV.slice(ENV.indexOf(`  ${name}: z`), ENV.indexOf("),", ENV.indexOf(`  ${name}: z`)));
      expect(block, name).not.toContain('!== "false"');
    }
  });

  it("permis : les coupe-circuits des lecteurs officiels (et du script d'Instagram) restent permis par défaut", () => {
    for (const name of ["TIKTOK_PLAYER_ENABLED", "INSTAGRAM_PLAYER_ENABLED", "INSTAGRAM_CONTROLS_ENABLED"]) {
      expect(ENV, name).toContain(`  ${name}: z\n    .string()\n    .optional()\n    .transform((value) => value !== "false"),`);
    }
  });
});
