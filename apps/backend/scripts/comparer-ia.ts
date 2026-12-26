// Comparaison de l'IA en ligne (Claude Sonnet 5.5) et de la nouvelle (Claude
// Sonnet 5.6), avec EXACTEMENT les demandes du serveur (lot « Sonnet 5.6 »,
// 26 décembre 2026) :
// - « Précisez laquelle » : une photo et des mots, l'IA encadre la pièce
//   (services/videoMoments.ts, 8 s au plus pour toute l'étape) ;
// - la requête Google Shopping écrite à partir de titres (services/
//   shoppingQueryAi.ts, 3 s au plus), sur des titres inventés.
//
//   pnpm --filter backend exec tsx scripts/comparer-ia.ts <dossier>               estimation seule (aucun appel)
//   pnpm --filter backend exec tsx scripts/comparer-ia.ts <dossier> --confirmer   appels réels, PAYANTS (clé d'ESSAI)
//   option : --fois 3 (passages par photo, 2 par défaut, 5 au plus)
//
// <dossier> : hors du dépôt, avec des photos dont le NOM est ce qu'on cherche
// (« talons roses.jpg », « sac noir 2.png »). Photos sans le visage d'une
// autre personne : elles partent chez Anthropic. Les photos HEIC de l'iPhone
// sont converties sur le Mac (sips). Résultats dans <dossier>/comparaison-ia/ :
// une page à ouvrir dans le navigateur (cadres dessinés sur les photos) et un
// rapport en chiffres. Rien n'est publié ni écrit dans le dépôt ; la clé
// n'est jamais affichée.
//
// Une seule demande à la fois, et l'ordre des variantes tourne : les durées
// restent comparables. Un premier appel par variante et par usage n'est pas
// compté (Anthropic prépare alors le format de la réponse).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { NAMED_PIECE_AI, type CropRect } from "@monapp/shared-types";
import { VOIE_C_BUDGET } from "../src/lib/deadline.js";
import { prepareImageForAnalysis } from "../src/lib/imageProcessing.js";
import { optimizePhotoWithSize } from "../src/lib/photos.js";
import { askShoppingQuery, ShoppingQueryError, type ShoppingQueryResult } from "../src/services/shoppingQueryAi.js";
import { askVideoMoments, VideoAiError, type FrameForAi } from "../src/services/videoMoments.js";
import { lireCleEssai } from "./lib/anthropic-essai.js";
import { bilan, CAS_TEXTE, cout, motsDuFichier, ordre, recouvrement, requeteJuste, VARIANTES, type Bilan, type CasTexte, type Mesure, type Variante } from "./lib/comparaison-ia.js";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const FORMATS = new Set([".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"]);
const PHOTOS_MAX = 20;
/** Bien plus long que le serveur : on mesure la vraie durée, puis on compte les dépassements. */
const DELAI_MESURE_MS = 25_000;
const LIMITE_PHOTO = NAMED_PIECE_AI.timeoutMs / 1000;
const LIMITE_TEXTE = VOIE_C_BUDGET.aiMaxMs / 1000;
const PAYS = { country: "fr", hl: "fr" } as const;

interface Photo {
  nom: string;
  mots: string;
  image: FrameForAi;
}
interface EssaiPhoto {
  variante: Variante;
  mesure: Mesure;
  cadre: CropRect | null;
  confiance: number | null;
}
interface EssaiTexte {
  variante: Variante;
  mesure: Mesure;
  reponse: string;
}

/** Photo de l'iPhone (HEIC) → JPEG, par l'outil du Mac. */
function lirePhoto(chemin: string, travail: string): Buffer {
  if (![".heic", ".heif"].includes(extname(chemin).toLowerCase())) return readFileSync(chemin);
  const sortie = join(travail, "photo.jpg");
  const r = spawnSync("sips", ["-s", "format", "jpeg", chemin, "--out", sortie], { encoding: "utf8" });
  if (r.status !== 0) throw new Error("photo HEIC non convertie : exportez-la en JPEG depuis l'app Photos");
  return readFileSync(sortie);
}

/** Les photos du dossier, réduites comme par le serveur. */
async function lirePhotos(dossier: string): Promise<Photo[]> {
  const noms = readdirSync(dossier)
    .filter((nom) => !nom.startsWith(".") && FORMATS.has(extname(nom).toLowerCase()))
    .sort((a, b) => a.localeCompare(b, "fr"));
  if (noms.length > PHOTOS_MAX) throw new Error(`${noms.length} photos : ${PHOTOS_MAX} au plus, pour tenir la dépense.`);
  const travail = mkdtempSync(join(tmpdir(), "comparaison-ia-"));
  try {
    const photos: Photo[] = [];
    for (const nom of noms) {
      const mots = motsDuFichier(nom);
      if (mots.length < 2) throw new Error(`« ${nom} » : le nom du fichier doit dire la pièce cherchée (« talons roses.jpg »).`);
      const entiere = await prepareImageForAnalysis(lirePhoto(join(dossier, nom), travail), null);
      photos.push({ nom, mots, image: await optimizePhotoWithSize(entiere, NAMED_PIECE_AI.imageEdge) });
    }
    return photos;
  } finally {
    rmSync(travail, { recursive: true, force: true });
  }
}

function raison(error: unknown): string {
  if (error instanceof VideoAiError || error instanceof ShoppingQueryError) {
    const status = "status" in error && error.status ? ` (${String(error.status)})` : "";
    return `${error.kind}${status}`;
  }
  return "erreur inattendue";
}

async function essayerPhoto(variante: Variante, photo: Photo, apiKey: string): Promise<EssaiPhoto> {
  const debut = performance.now();
  const secondes = () => (performance.now() - debut) / 1000;
  try {
    const r = await askVideoMoments([photo.image], photo.mots, {
      apiKey,
      model: variante.model,
      lowEffort: true,
      singleImage: true,
      quickAnswer: variante.quickAnswer,
      timeoutMs: DELAI_MESURE_MS,
    });
    const jetons = { lus: r.usage.inputTokens, ecrits: r.usage.outputTokens };
    return { variante, mesure: { secondes: secondes(), jetons, juste: null, erreur: null }, cadre: r.moments[0]?.box ?? null, confiance: r.candidates[0]?.confidence ?? null };
  } catch (error) {
    return { variante, mesure: { secondes: secondes(), jetons: null, juste: null, erreur: raison(error) }, cadre: null, confiance: null };
  }
}

function lisible(r: ShoppingQueryResult): string {
  return r.kind === "query" ? `« ${r.value.query} »` : `aucune requête (${r.reason})`;
}

async function essayerTexte(variante: Variante, cas: CasTexte, apiKey: string): Promise<EssaiTexte> {
  const debut = performance.now();
  const secondes = () => (performance.now() - debut) / 1000;
  try {
    const r = await askShoppingQuery(cas.titres, PAYS, { apiKey, signal: AbortSignal.timeout(DELAI_MESURE_MS), settings: { model: variante.model, quickAnswer: variante.quickAnswer } });
    const jetons = { lus: r.usage.inputTokens, ecrits: r.usage.outputTokens };
    return { variante, mesure: { secondes: secondes(), jetons, juste: requeteJuste(cas, r), erreur: null }, reponse: lisible(r) };
  } catch (error) {
    return { variante, mesure: { secondes: secondes(), jetons: null, juste: null, erreur: raison(error) }, reponse: "échec" };
  }
}

const s1 = (n: number | null) => (n === null ? "—" : `${n.toFixed(1)} s`);

function ligneBilan(nom: string, b: Bilan, note: string): string {
  return `| ${nom} | ${note} | ${s1(b.mediane)} | ${s1(b.pire)} | ${b.horsDelai}/${b.essais} | ${b.echecs} | ${(b.coutMoyen * 1000).toFixed(2)} $ |`;
}

function tableau(titre: string, limite: number, colonne: string, lignes: readonly string[]): string[] {
  return [`## ${titre}`, "", `| IA | ${colonne} | Durée habituelle | Pire durée | Au-delà de ${limite} s | Échecs | Coût pour 1 000 appels |`, "| --- | --- | --- | --- | --- | --- | --- |", ...lignes, ""];
}

function rapport(photos: readonly Photo[], essaisPhotos: readonly EssaiPhoto[][], essaisTextes: readonly EssaiTexte[][]): string {
  const lignesPhotos = VARIANTES.map((v) => {
    const siens = essaisPhotos.flat().filter((e) => e.variante === v);
    return ligneBilan(v.nom, bilan(siens.map((e) => e.mesure), LIMITE_PHOTO), `${siens.filter((e) => e.cadre).length}/${siens.length}`);
  });
  const lignesTextes = VARIANTES.map((v) => {
    const b = bilan(essaisTextes.flat().filter((e) => e.variante === v).map((e) => e.mesure), LIMITE_TEXTE);
    return ligneBilan(v.nom, b, `${b.justes}/${b.notes}`);
  });
  // Même pièce encadrée que l'IA en ligne ? (au premier passage de chaque photo)
  const accords = photos.map((photo, i) => {
    const premier = (cle: Variante["cle"]) => essaisPhotos[i]?.find((e) => e.variante.cle === cle)?.cadre ?? null;
    const avant = premier("avant");
    const cellule = (cle: Variante["cle"]) => {
      const cadre = premier(cle);
      if (!avant && !cadre) return "aucun cadre, comme avant";
      if (!avant || !cadre) return cadre ? "cadre nouveau" : "cadre perdu";
      return `${Math.round(recouvrement(avant, cadre) * 100)} % en commun`;
    };
    return `| ${i + 1} | ${cellule("nouveau")} | ${cellule("immediat")} |`;
  });
  const total = [...essaisPhotos.flat(), ...essaisTextes.flat()].reduce((somme, e) => somme + (e.mesure.jetons ? cout(e.mesure.jetons.lus, e.mesure.jetons.ecrits) : 0), 0);
  return [
    "# Comparaison des IA de Spotto",
    "",
    `Date : ${new Date().toISOString().slice(0, 10)}. ${photos.length} photo(s), ${CAS_TEXTE.length} listes de titres. Dépense comptée : ${total.toFixed(2)} $ (hors premiers appels).`,
    "",
    ...tableau("« Précisez laquelle » (photo et mots)", LIMITE_PHOTO, "Pièce encadrée", lignesPhotos),
    ...tableau("Recherche dans les boutiques (texte seul)", LIMITE_TEXTE, "Réponses justes", lignesTextes),
    "## Cadres, comparés à ceux de l'IA en ligne",
    "",
    "| Photo | Sonnet 5.6 | Sonnet 5.6, réponse immédiate |",
    "| --- | --- | --- |",
    ...accords,
    "",
  ].join("\n");
}

const echapper = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

/** La photo et, posés dessus par la page, les cadres de chaque IA (premier
 * passage). Pas de dessin par sharp : le serveur lui interdit de lire un SVG
 * (lib/imageSafety.ts). */
function photoCadree(photo: Photo, essais: readonly EssaiPhoto[]): string {
  const { width, height, data } = photo.image;
  const cadres = VARIANTES.map((v, i) => {
    const cadre = essais.find((e) => e.variante === v)?.cadre;
    if (!cadre) return "";
    const retrait = i * 3;
    return `<rect x="${cadre.x * width + retrait}" y="${cadre.y * height + retrait}" width="${Math.max(1, cadre.width * width - 2 * retrait)}" height="${Math.max(1, cadre.height * height - 2 * retrait)}" fill="none" stroke="${v.couleur}" stroke-width="3"/>`;
  }).join("");
  return `<div class="p"><img alt="" src="data:image/jpeg;base64,${data.toString("base64")}"><svg viewBox="0 0 ${width} ${height}">${cadres}</svg></div>`;
}

function page(photos: readonly Photo[], essaisPhotos: readonly EssaiPhoto[][], essaisTextes: readonly EssaiTexte[][], texteRapport: string): string {
  const legende = VARIANTES.map((v) => `<span><i style="background:${v.couleur}"></i>${echapper(v.nom)}</span>`).join("");
  const cartes = photos.map((photo, i) => {
    const essais = essaisPhotos[i] ?? [];
    const lignes = essais
      .map((e) => `<li><i style="background:${e.variante.couleur}"></i>${e.mesure.erreur ? `échec : ${echapper(e.mesure.erreur)}` : `${e.cadre ? "trouvée" : "pas trouvée"}${e.confiance === null ? "" : `, sûre à ${Math.round(e.confiance * 100)} %`}`}, ${s1(e.mesure.secondes)}</li>`)
      .join("");
    return `<section><h2>${i + 1}. ${echapper(photo.mots)}</h2>${photoCadree(photo, essais)}<ul>${lignes}</ul></section>`;
  });
  const textes = CAS_TEXTE.map((cas, i) => {
    const lignes = (essaisTextes[i] ?? [])
      .map((e) => `<li><i style="background:${e.variante.couleur}"></i>${e.mesure.juste === false ? "✗ " : e.mesure.juste ? "✓ " : ""}${echapper(e.mesure.erreur ?? e.reponse)}, ${s1(e.mesure.secondes)}</li>`)
      .join("");
    return `<section><h2>${echapper(cas.nom)}</h2><p>Attendu : ${cas.attendu ? echapper(cas.attendu.join(" + ")) : "aucune requête"}</p><ul>${lignes}</ul></section>`;
  }).join("");
  const style =
    "body{font:15px/1.5 -apple-system,sans-serif;max-width:1200px;margin:2rem auto;padding:0 1rem;color:#111;background:#fff}.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:24px}.p{position:relative}.p img{display:block;width:100%;border-radius:8px}.p svg{position:absolute;inset:0;width:100%;height:100%}h2{font-size:16px;margin:0 0 8px}ul{list-style:none;padding:0}i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:6px}span{margin-right:18px}pre{white-space:pre-wrap;background:#f5f5f3;padding:16px;border-radius:8px}";
  return `<!doctype html><html lang="fr"><meta charset="utf-8"><title>Comparaison des IA de Spotto</title><style>${style}</style><h1>Comparaison des IA de Spotto</h1><p>${legende}</p><div class="g">${cartes.join("")}</div><h1>Recherche dans les boutiques</h1><div class="g">${textes}</div><h1>Chiffres</h1><pre>${echapper(texteRapport)}</pre></html>`;
}

function passages(): number {
  const index = process.argv.indexOf("--fois");
  if (index < 0) return 2;
  const n = Number(process.argv[index + 1]);
  if (!Number.isInteger(n) || n < 1 || n > 5) throw new Error("--fois : un nombre entier de 1 à 5.");
  return n;
}

async function main(): Promise<void> {
  const argument = process.argv[2];
  if (!argument || argument.startsWith("--")) throw new Error("Indiquez le dossier des photos.");
  const dossier = resolve(argument);
  if (!existsSync(dossier) || !statSync(dossier).isDirectory()) throw new Error("Dossier des photos introuvable.");
  if (`${dossier}${sep}`.startsWith(ROOT)) throw new Error("Le dossier des photos doit être hors du projet (aucune photo dans Git).");
  const fois = passages();
  const photos = await lirePhotos(dossier);
  if (photos.length === 0) throw new Error("Aucune photo (JPEG, PNG, WebP ou HEIC) dans ce dossier.");
  // Estimation large : 900 jetons lus et 600 écrits par photo, 900 et 400 par liste de titres, premiers appels compris.
  const appelsPhotos = (photos.length * fois + 1) * VARIANTES.length;
  const appelsTextes = (CAS_TEXTE.length * fois + 1) * VARIANTES.length;
  const estimation = appelsPhotos * cout(900, 600) + appelsTextes * cout(900, 400);
  console.log(`${photos.length} photo(s) : ${photos.map((p) => `« ${p.mots} »`).join(", ")}`);
  console.log(`${appelsPhotos + appelsTextes} appels à l'IA, environ ${estimation.toFixed(2)} $.`);
  if (!process.argv.includes("--confirmer")) {
    console.log("Estimation seule : aucun appel envoyé, rien de payé. Ajoutez --confirmer pour lancer (clé d'ESSAI).");
    return;
  }
  const apiKey = lireCleEssai();
  // Premiers appels, non comptés. Une clé refusée ou un réglage refusé s'arrête ici.
  for (const v of VARIANTES) {
    const [photo, texte] = [await essayerPhoto(v, photos[0]!, apiKey), await essayerTexte(v, CAS_TEXTE[0]!, apiKey)];
    const erreur = photo.mesure.erreur ?? texte.mesure.erreur;
    if (erreur) throw new Error(`${v.nom} : premier appel en échec, ${erreur}. Rien d'autre n'est envoyé.`);
  }
  const sortie = join(dossier, "comparaison-ia");
  mkdirSync(sortie, { recursive: true });
  const essaisPhotos: EssaiPhoto[][] = photos.map(() => []);
  const essaisTextes: EssaiTexte[][] = CAS_TEXTE.map(() => []);
  let texteRapport = "";
  for (let passage = 0; passage < fois; passage += 1) {
    for (const [i, photo] of photos.entries()) for (const v of ordre(VARIANTES, i + passage)) essaisPhotos[i]!.push(await essayerPhoto(v, photo, apiKey));
    for (const [i, cas] of CAS_TEXTE.entries()) for (const v of ordre(VARIANTES, i + passage)) essaisTextes[i]!.push(await essayerTexte(v, cas, apiKey));
    // Enregistré après chaque passage : un arrêt ne perd jamais ce qui est payé.
    texteRapport = rapport(photos, essaisPhotos, essaisTextes);
    writeFileSync(join(sortie, "rapport.md"), texteRapport);
    writeFileSync(join(sortie, "page.html"), page(photos, essaisPhotos, essaisTextes, texteRapport));
    console.log(`Passage ${passage + 1} sur ${fois} terminé et enregistré.`);
  }
  console.log(`\n${texteRapport}`);
  console.log(`Page à ouvrir : ${join(sortie, "page.html")}`);
}

main().catch((error: unknown) => {
  console.error(`Erreur : ${error instanceof Error ? error.message : "inattendue"}`);
  process.exitCode = 1;
});
