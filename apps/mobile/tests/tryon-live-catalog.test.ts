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
    expect([video.acceptAndFilm, mirror.acceptAndTurnOn, invite.see]).toEqual(["Accepter et filmer", "Accepter et allumer", "Voir les formules"]);
  });
});

describe("l'accord de Decart", () => {
  // Réécrit le 30 décembre 2026 : le texte de l'avocat, un par mode, remplace celui du croquis, qui parlait du « temps de l'essai »
  // alors que Decart peut garder les images et s'en servir. Deux écarts avec son texte : « il n'y a que moi à l'image » (il écrivait
  // « je suis seul ») et, à la place d'une promesse au nom de FASHN, un fait (décision du fondateur).
  it("le texte de l'avocat, à l'identique, un par mode ; la case, et les deux réponses", () => {
    const { consent } = tryonLiveFr;
    expect(consent.miroir).toMatchObject({
      title: "Avant d'utiliser le Miroir",
      sent: "L'image de votre caméra, avec votre visage et votre corps, est envoyée en direct à Decart, une société américaine. Decart voit aussi votre adresse IP.",
      stop: "Vous pouvez arrêter le Miroir à tout moment dans Réglages. Cela n'efface pas ce que Decart a déjà reçu.",
    });
    expect(consent.video).toMatchObject({
      title: "Avant d'utiliser la Vidéo",
      sent: "La vidéo que vous filmez, avec votre visage et votre corps, est envoyée à Decart, une société américaine.",
      stop: "Vous pouvez arrêter la Vidéo à tout moment dans Réglages. Cela n'efface pas ce que Decart a déjà reçu.",
    });
    expect(consent.training).toBe(
      `Decart peut garder ces images et s'en servir pour entraîner son intelligence artificielle, sans limite de durée. Ni vous ni ${APP_NAME_DISPLAY} ne pourrez annuler cette utilisation.`
    );
    expect(consent.avoid).toBe(`Vous préférez éviter${N}? L'essayage photo ne passe pas par Decart.`);
    expect(consent.agree).toBe("J'ai 18 ans ou plus, il n'y a que moi à l'image, et j'accepte que Decart utilise mes images pour entraîner son IA.");
    expect(consent.photo).toBe("Essayer en photo");
    expect(tryonLiveFr.reminder).toBe("Decart peut utiliser ces images pour entraîner son IA.");
    expect(consent.usage).toContain("12 mois");
    expect(consent.rules.join(" ")).toMatch(/autre personne.*mineur.*maillots de bain et la lingerie/);
  });

  it("la vidéo passe par notre serveur : seul le miroir montre l'adresse IP à Decart", () => {
    for (const { consent } of [tryonLiveFr, tryonLiveEn]) {
      expect(texts(consent.miroir).join(" ")).toMatch(/adresse IP|IP address/);
      expect(texts({ ...consent, miroir: "" }).join(" ")).not.toMatch(/\bIP\b/);
    }
  });

  it("jamais dire que Decart efface ou n'entraîne pas, ni que l'image ne part que le temps de l'essai", () => {
    for (const catalog of [tryonLiveFr, tryonLiveEn]) {
      for (const text of texts(catalog)) {
        expect(text, text).not.toMatch(/le temps de l'essai|for the length of the try-on|n'enregistre rien|records nothing/);
        if (/Decart/.test(text)) expect(text, text).not.toMatch(/Decart (n'entraîne|ne garde|efface|supprime|doesn't (train|keep)|deletes|erases)/);
      }
    }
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
