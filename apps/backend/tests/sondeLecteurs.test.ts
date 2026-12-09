import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cheminChrome } from "./bancLecteurs.js";

// Build 9 : la SONDE EN DIRECT des lecteurs officiels (scripts/sonde-lecteurs.ts), éprouvée en mode --banc : la même
// sonde, lancée comme sur le Mac (un processus tsx à part), contre les fausses pages et la mire des bancs
// (tests/bancLecteurs.ts), réseau entièrement coupé. Elle doit trouver OK les étapes clés sur les fausses pages, et
// un lien en panne (une page d'Instagram injoignable, un lien TikTok illisible) doit donner quand même un rapport
// complet, sans arrêter les autres liens. Le rapport et les captures sont écrits dans un dossier temporaire, jamais
// dans le dépôt ; ni le nom du compte ni la légende des fausses pages n'y entrent.
const CHROME = cheminChrome();
const BACKEND = fileURLToPath(new URL("..", import.meta.url));
/** La ligne de commande de tsx, lancée par ce même Node (comme `pnpm sonde:lecteurs`, sans dépendre du dossier .bin). */
const TSX = createRequire(import.meta.url).resolve("tsx/cli");
const SORTIE = mkdtempSync(join(tmpdir(), "sonde-lecteurs-test-"));
const PANNE_IG = "https://www.instagram.com/reel/PanneReseau1/";
const ILLISIBLE_TT = "https://www.tiktok.com/@exemple/video/pas-un-identifiant";

interface Etape {
  nom: string;
  statut: "OK" | "ÉCHEC" | "N/A";
  valeur: string | number | null;
  note: string | null;
}
interface Lien {
  plateforme: string;
  code: string;
  etapes: Etape[];
  captures: string[];
  donnees: Record<string, any>;
  dureeMs: number | null;
}
interface Rapport {
  mode: string;
  origineHote: string;
  liens: Lien[];
  abandonnees: { nombre: number; hotes: string[] };
  totaux: { ok: number; echec: number; na: number };
  erreur: string | null;
}

function lancer(args: string[], timeoutMs: number): Promise<{ code: number; sortie: string }> {
  return new Promise((done) => {
    execFile(process.execPath, [TSX, "scripts/sonde-lecteurs.ts", ...args], { cwd: BACKEND, env: { ...process.env, CHROME_PATH: CHROME }, timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 }, (erreur, stdout, stderr) => {
      const code = erreur ? (typeof erreur.code === "number" ? erreur.code : 99) : 0;
      done({ code, sortie: `${stdout}${stderr}` });
    });
  });
}

let rapport: Rapport;
let execution: { code: number; sortie: string };

const lien = (code: string) => {
  const trouve = rapport.liens.find((un) => un.code === code);
  if (!trouve) throw new Error(`lien ${code} absent du rapport`);
  return trouve;
};
const statuts = (code: string) => Object.fromEntries(lien(code).etapes.map((etape) => [etape.nom, etape.statut]));
const etape = (code: string, nom: string) => lien(code).etapes.find((une) => une.nom === nom);

beforeAll(async () => {
  if (!CHROME) throw new Error("Chrome introuvable (indiquez CHROME_PATH) : la sonde tourne dans un vrai navigateur.");
  execution = await lancer(["--banc", "--sortie", SORTIE, "--instagram", PANNE_IG, "--tiktok", ILLISIBLE_TT], 280_000);
  if (!existsSync(join(SORTIE, "rapport.json"))) throw new Error(`aucun rapport écrit (code ${execution.code}) :\n${execution.sortie.slice(-2000)}`);
  rapport = JSON.parse(readFileSync(join(SORTIE, "rapport.json"), "utf8")) as Rapport;
}, 300_000);

afterAll(() => {
  rmSync(SORTIE, { recursive: true, force: true });
});

describe("sonde des lecteurs, mode banc : la sonde elle-même marche, sans Instagram ni TikTok", () => {
  it("rapport complet, réseau coupé : seules les adresses du lien en panne sont abandonnées ; l'origine de l'app sert la page hôte", () => {
    expect(rapport.mode).toBe("banc");
    expect(rapport.erreur).toBeNull();
    expect(rapport.origineHote).toMatch(/^https:\/\/[a-z0-9.-]+$/);
    expect(rapport.liens.map((un) => `${un.plateforme}:${un.code}`)).toEqual([
      "instagram:AbCdE12345",
      "instagram:Verrouille1",
      "instagram:Carrousel1",
      "instagram:PanneReseau1",
      "tiktok:7300000000000000001",
      "tiktok:7300000000000000002",
      "tiktok:illisible-6",
    ]);
    expect(new Set(rapport.abandonnees.hotes)).toEqual(new Set(["www.instagram.com"]));
    // Des échecs (les deux liens en panne) : la sonde le dit par son code de sortie, après avoir tout écrit.
    expect(execution.code).toBe(1);
    expect(existsSync(join(SORTIE, "resume.txt"))).toBe(true);
    for (const un of rapport.liens) for (const capture of un.captures) expect(existsSync(join(SORTIE, capture))).toBe(true);
  });

  it("reel lisible : pré-lecture, adoption, en-tête, Toute l'image, élément vidéo, canevas, lecture, pause, saut 1,5 s, pas, son", () => {
    const attendus = [
      "pré-lecture",
      "code d'intégration (Meta)",
      "page d'intégration et script",
      "adoption",
      "oui/non dans le navigateur",
      "sorte détectée",
      "en-tête 30–120 pt",
      "Toute l'image",
      "élément vidéo",
      "canevas",
      "lecture 2 s",
      "pause",
      "saut à 1,5 s",
      "pas de +0,1 s",
      "son coupé puis remis",
    ];
    const vus = statuts("AbCdE12345");
    for (const nom of attendus) expect([nom, vus[nom]]).toEqual([nom, "OK"]);
    expect(vus["carrousel : éléments"]).toBe("N/A");
    expect(lien("AbCdE12345").donnees.preLecture.verdict).toMatchObject({ playable: true, kind: "video", items: 1 });
    // La mire vient du même domaine que la fausse page : le canevas se relit (sur Instagram : « tainted », attendu).
    expect(etape("AbCdE12345", "canevas")?.valeur).toBe("posé, lisible");
    expect(etape("AbCdE12345", "en-tête 30–120 pt")?.valeur).toBe("53 pt");
    expect(lien("AbCdE12345").donnees.vueWeb).toMatchObject({ width: 316, height: 563, sorte: "video" });
  });

  it("question E2 sur la fausse vidéo verrouillée : les oui/non bruts relevés (Node et navigateur), la carte attendue", () => {
    const verrou = lien("Verrouille1");
    expect(verrou.donnees.preLecture.verdict).toEqual({ playable: false, reason: "music_locked" });
    expect(verrou.donnees.preLecture.ouiNonBruts).toMatchObject({ blocContextJSON: true, copyright_blocked: false, is_video: true, video_url: "null", uses_original_audio: false, should_mute_audio: "absent" });
    expect(verrou.donnees.ouiNonBrutsNavigateur).toMatchObject({ is_video: true, video_url: "null", uses_original_audio: false });
    expect(verrou.donnees.relectureDansLaPage).toEqual({ playable: false, reason: "music_locked" });
    expect(etape("Verrouille1", "adoption")).toMatchObject({ statut: "OK", valeur: "carte attendue : not_playable" });
    expect(etape("Verrouille1", "lecture 2 s")?.statut).toBe("N/A");
  });

  it("carrousel photo, vidéo, photo : 3 éléments, › jusqu'au bout, ‹ retour, l'élément vidéo amorcé et piloté", () => {
    const vus = statuts("Carrousel1");
    for (const nom of ["adoption", "sorte détectée", "Toute l'image", "carrousel : éléments", "carrousel : › jusqu'au bout", "carrousel : ‹ retour", "carrousel : élément vidéo", "élément vidéo", "lecture 2 s", "saut à 1,5 s"]) {
      expect([nom, vus[nom]]).toEqual([nom, "OK"]);
    }
    expect(etape("Carrousel1", "carrousel : éléments")?.valeur).toBe(3);
    expect(etape("Carrousel1", "sorte détectée")?.valeur).toBe("mixed");
    expect(lien("Carrousel1").donnees.vueWeb).toMatchObject({ sorte: "photos", melee: true });
  });

  it("TikTok par le seul protocole : prêt, amorçage, play qui avance, pause, seekTo 2, mute et unMute ; diaporama de 6 photos ; colonne réduite", () => {
    const video = statuts("7300000000000000001");
    for (const nom of ["page hôte", "onPlayerReady", "amorçage", "play (onCurrentTime avance)", "pause", "seekTo 2", "mute", "unMute", "colonne réduite ×0,5"]) expect([nom, video[nom]]).toEqual([nom, "OK"]);
    expect(video["photos : nombre (protocole)"]).toBe("N/A");
    const photos = statuts("7300000000000000002");
    for (const nom of ["onPlayerReady", "amorçage", "photos : nombre (protocole)", "photos : navigation", "mute", "unMute", "colonne réduite ×0,5"]) expect([nom, photos[nom]]).toEqual([nom, "OK"]);
    expect(etape("7300000000000000002", "photos : nombre (protocole)")?.valeur).toBe(6);
    expect(photos["play (onCurrentTime avance)"]).toBe("N/A");
  });

  it("liens en panne : un rapport quand même, toutes les étapes notées, et les autres liens intacts", () => {
    const panne = lien("PanneReseau1");
    expect(panne.etapes.length).toBeGreaterThanOrEqual(18);
    expect(panne.etapes.every((une) => ["OK", "ÉCHEC", "N/A"].includes(une.statut))).toBe(true);
    expect(etape("PanneReseau1", "pré-lecture")).toMatchObject({ statut: "ÉCHEC" });
    expect(panne.donnees.preLecture.verdict).toEqual({ playable: "unknown", reason: "unreachable" });
    expect(etape("PanneReseau1", "code d'intégration (Meta)")).toMatchObject({ statut: "ÉCHEC", valeur: "unreachable" });
    expect(etape("PanneReseau1", "adoption")?.statut).toBe("ÉCHEC");
    expect(panne.dureeMs).not.toBeNull();
    expect(etape("illisible-6", "page hôte")?.statut).toBe("ÉCHEC");
    expect(lien("illisible-6").etapes.every((une) => une.statut === "ÉCHEC")).toBe(true);
    // Le lien d'après la panne a tourné normalement.
    expect(statuts("7300000000000000001")["play (onCurrentTime avance)"]).toBe("OK");
  });

  it("rien de la publication n'entre dans le rapport ni dans le résumé : ni nom de compte, ni légende, ni adresse de média", () => {
    const texte = readFileSync(join(SORTIE, "rapport.json"), "utf8");
    const resume = readFileSync(join(SORTIE, "resume.txt"), "utf8");
    for (const contenu of [texte, resume, execution.sortie]) {
      expect(contenu).not.toContain("exemple.compte");
      expect(contenu).not.toContain("Légende fabriquée");
      expect(contenu).not.toMatch(/mire\.webm|photo-\d\.svg/);
    }
    // Une ligne par lien et par étape, avec le seul code du lien.
    expect(resume).toMatch(/^IG AbCdE12345 {2}pré-lecture +OK {5}lisible : video/m);
    expect(resume).toMatch(/^TT 7300000000000000002 {2}photos : nombre \(protocole\) +OK {5}6$/m);
    expect(resume).toMatch(/^Totaux : \d+ OK · \d+ ÉCHEC · \d+ non applicable/m);
  });
});

describe("sonde des lecteurs : garde-fous", () => {
  it("un dossier de sortie dans le dépôt est refusé avant toute écriture (aucun contenu tiers n'entre dans le dépôt)", async () => {
    const dansLeDepot = join(BACKEND, "sonde-interdite");
    const refus = await lancer(["--banc", "--sortie", dansLeDepot], 60_000);
    expect(refus.code).toBe(2);
    expect(refus.sortie).toContain("dépôt git");
    expect(existsSync(dansLeDepot)).toBe(false);
  });
});
