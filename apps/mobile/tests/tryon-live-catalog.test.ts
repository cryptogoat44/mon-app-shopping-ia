import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import marque from "@monapp/shared-types/marque.json";
import { APP_NAME_DISPLAY } from "../src/constants/brand";
import { setActiveLocale } from "../src/i18n";
import { tryonLiveText } from "../src/i18n/tryon-live";
import { tryonLiveEn } from "../src/i18n/tryon-live-en";
import { TRYON_LIVE_CONSENT_TEXT_VERSION, tryonLiveFr } from "../src/i18n/tryon-live-fr";

// Vidéo et miroir de l'essayage : leurs textes, y compris ceux de chaque mode (tryon-video-*, tryon-mirror-*). Mêmes contrôles
// que tests/tryon-catalog.test.ts et tests/i18n.test.ts, qui ne lisent pas ce catalogue.

/** Tous les textes d'un catalogue, fonctions appelées avec des nombres, puis avec des mots. */
function texts(node: unknown): string[] {
  if (typeof node === "string") return [node];
  if (typeof node === "function") return [...texts(node(2, 3)), ...texts(node("Alba", "Solis"))];
  if (Array.isArray(node)) return node.flatMap(texts);
  if (node && typeof node === "object") return Object.values(node).flatMap(texts);
  return [];
}

function keys(node: unknown, prefix = ""): string[] {
  if (!node || typeof node !== "object" || Array.isArray(node)) return [prefix];
  return Object.entries(node).flatMap(([key, value]) => keys(value, prefix ? `${prefix}.${key}` : key));
}

const FRENCH_MARKS = /[àâçéèêëîïôûùœ«»]|\b(vous|votre|le|la|les|des|une|pour|avec)\b/i;
const TUTOIEMENT = /(?<!\p{L})(tu|te|toi|ton|ta|tes)(?!\p{L})|(?<!\p{L})t'/iu;
const N = "\u00a0";

afterEach(() => {
  setActiveLocale("fr");
  vi.doUnmock("@monapp/shared-types/marque.json");
  vi.resetModules();
});

describe("catalogue de la vidéo et du miroir", () => {
  it("les deux langues ont exactement les mêmes clés, dans le même ordre", () => {
    expect(keys(tryonLiveEn)).toEqual(keys(tryonLiveFr));
    expect(texts(tryonLiveEn)).toHaveLength(texts(tryonLiveFr).length);
  });

  it("aucun texte vide ; aucun français dans l'anglais ; aucun texte identique dans les deux langues", () => {
    const french = texts(tryonLiveFr);
    const english = texts(tryonLiveEn);
    for (const text of [...french, ...english]) expect(text.trim().length, text).toBeGreaterThan(0);
    expect(english.filter((text) => FRENCH_MARKS.test(text))).toEqual([]);
    // « Photo » se dit de même dans les deux langues, au singulier comme « Video » et « Mirror » à côté.
    expect(french.filter((text, index) => text === english[index])).toEqual(["Photo"]);
  });

  it("français : vouvoiement, espaces insécables devant « : ; ? ! % » et dans les guillemets, ni tiret long ni « · » de liste", () => {
    const all = texts(tryonLiveFr);
    expect(all.join("\n")).not.toMatch(TUTOIEMENT);
    for (const text of all) {
      expect(text, text).not.toMatch(/ [:;?!%»]|« /);
      expect(text, text).not.toMatch(new RegExp(`[^${N}\\s][:;?!]( |$)`));
      expect(text, text).not.toMatch(/[—–]|\s·\s/);
    }
  });

  it("la langue suit celle de l'app, lue à chaque affichage", () => {
    expect([tryonLiveText.modes.photo, tryonLiveText.modes.video, tryonLiveText.modes.miroir]).toEqual(["Photo", "Vidéo", "Miroir"]);
    setActiveLocale("en");
    expect(tryonLiveText.modes.miroir).toBe("Mirror");
  });

  it("les mots des croquis, à l'identique", () => {
    const { intro, video, mirror, invite, modes } = tryonLiveFr;
    expect(modes.label).toBe("Façon d'essayer");
    expect(intro.video).toEqual({ title: "Filmez-vous, la pièce vous suit", body: "5 secondes pour vous placer, puis 10 secondes filmées. Tournez-vous comme vous voulez." });
    expect(intro.miroir).toEqual({ title: "Votre iPhone devient un miroir", body: "Préparez jusqu'à 5 pièces, puis passez de l'une à l'autre. Éteignez quand vous voulez." });
    expect(intro.sentTo).toBe(`Votre image est envoyée à Decart, aux États-Unis, le temps de l'essai. ${APP_NAME_DISPLAY} n'enregistre rien.`);
    expect([video.acceptAndFilm, mirror.acceptAndTurnOn, invite.see]).toEqual(["Accepter et filmer", "Accepter et allumer", "Voir les formules"]);
  });
});

describe("l'accord de Decart", () => {
  it("nomme le prestataire et le pays, dit ce qui part, ce qui n'est pas gardé, et que la personne filmée est le membre", () => {
    for (const [consent, words] of [
      [tryonLiveFr.consent, ["Decart", "États-Unis", "la vidéo que vous filmez", "aucun son", "cette personne, c'est vous", "Réglages"]],
      [tryonLiveEn.consent, ["Decart", "United States", "the video you film", "any sound", "this person is you", "Settings"]],
    ] as const) {
      const shown = [consent.body, consent.promise, consent.choice].join(" ");
      for (const word of words) expect(shown).toContain(word);
    }
    expect(tryonLiveFr.consent.kept).toContain("ne garde ni ce que vous filmez, ni la vidéo créée, ni l'image du miroir");
    expect(tryonLiveFr.consent.usage).toContain("12 mois");
    expect(tryonLiveFr.consent.rules.join(" ")).toMatch(/autre personne.*mineur.*maillots de bain et la lingerie/);
  });

  it("sa version est celle que le serveur attend, jamais celle de la photo ni du contrat partagé", () => {
    const server = readFileSync(join(__dirname, "../../backend/src/lib/tryon/liveConfig.ts"), "utf8");
    expect(server).toContain(`export const TRYON_LIVE_CONSENT_VERSION = "${TRYON_LIVE_CONSENT_TEXT_VERSION}";`);
    expect(readFileSync(join(__dirname, "../../../packages/shared-types/src/index.ts"), "utf8")).not.toContain(`"${TRYON_LIVE_CONSENT_TEXT_VERSION}"`);
  });
});

describe("nom du produit et moment de la lecture", () => {
  it("avec un autre nom dans marque.json, le nouveau nom arrive dans les textes, l'ancien nulle part", async () => {
    vi.resetModules();
    vi.doMock("@monapp/shared-types/marque.json", () => ({ default: { ...marque, nom: "Zorglub" } }));
    const [{ tryonLiveFr: fr }, { tryonLiveEn: en }] = await Promise.all([import("../src/i18n/tryon-live-fr"), import("../src/i18n/tryon-live-en")]);
    for (const catalog of [fr, en]) {
      const all = texts(catalog);
      expect(all.filter((text) => text.toLowerCase().includes(marque.nom.toLowerCase()))).toEqual([]);
      expect(all.some((text) => text.includes("Zorglub"))).toBe(true);
    }
  });

  it("aucun fichier ne fige un texte au chargement d'un module", () => {
    const SRC = join(__dirname, "../src");
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
      });
    // Une constante du premier niveau (sans retrait) qui lit le catalogue sur sa ligne, hors d'une fonction.
    const frozen = files(SRC).filter((file) => /^(export )?const [^=\n]*=(?![^\n]*(=>|function))[^\n]*tryonLiveText\./m.test(readFileSync(file, "utf8")));
    expect(frozen.map((file) => relative(SRC, file))).toEqual([]);
  });
});
