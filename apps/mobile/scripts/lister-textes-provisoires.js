// Liste des textes provisoires qu'une version de l'app ou du site montrerait
// aujourd'hui (revue « site web » du 16 décembre 2026) : chaque passage entre
// crochets laissé au fondateur ou à son avocat (« [À compléter : …] »,
// « [À vérifier : …] », « [To be completed: …] »…) dans le code de l'app,
// avec son fichier et sa ligne, et les réglages de l'identité de l'éditeur
// (EXPO_PUBLIC_PUBLISHER_*) absents de l'environnement où il est lancé : sans
// eux, les pages légales et la page d'aide ne disent pas qui édite l'app (un
// membre ne voit jamais de crochets : memberText, src/lib/legal.ts). Il dit aussi quels documents
// juridiques sont encore en « projet » (le bandeau « Projet — à faire valider
// par un professionnel. » s'affiche alors en tête de la page).
//
// N'ARRÊTE RIEN : il ne fait que lister, et sort toujours avec le code 0. Le
// build « production » d'EAS, lui, s'arrête déjà sur les mêmes constats
// (scripts/verifier-build.js, mêmes règles : commentaires ignorés, textes de
// repli de publisher.ts comptés à part, par leurs réglages). Ce script sert
// avant : pour savoir ce qui reste à remplir, et sur le site (Render), que ce
// contrôle ne couvre pas.
//
// Lancement, depuis apps/mobile, avec les variables du build à vérifier :
//   node scripts/lister-textes-provisoires.js
// Aucune valeur de réglage n'est jamais affichée : seulement leur NOM.
// Sans dépendance (modules de Node seulement) ; testé par vitest
// (tests/textes-provisoires.test.ts).
const fs = require("node:fs");
const path = require("node:path");
const { lignesProvisoires, REGLAGES_EDITEUR, CROCHETS } = require("./verifier-build.js");

/** Les dossiers dont le contenu part avec l'app ou le site. */
const DOSSIERS = [path.join(__dirname, "..", "src"), path.join(__dirname, "..", "public")];
const EXTENSIONS = /\.(ts|tsx|js|jsx|json|html)$/;
/** Longueur d'un extrait dans la liste (le passage, coupé au-delà). */
const EXTRAIT_MAX = 110;
/** Les versions des documents juridiques (LEGAL_DOCUMENT_VERSIONS), dans les types partagés. */
const TYPES_PARTAGES = path.join(__dirname, "..", "..", "..", "packages", "shared-types", "src", "index.ts");

/** Les passages entre crochets d'une ligne, chacun jusqu'à son « ] » (ou la fin de la ligne), raccourcis. */
function extraits(ligne) {
  const trouves = [];
  for (const crochet of CROCHETS) {
    let depart = ligne.indexOf(crochet);
    while (depart !== -1) {
      const fin = ligne.indexOf("]", depart);
      const passage = fin === -1 ? ligne.slice(depart) : ligne.slice(depart, fin + 1);
      trouves.push({ depart, texte: passage.length > EXTRAIT_MAX ? `${passage.slice(0, EXTRAIT_MAX - 1)}…` : passage });
      depart = ligne.indexOf(crochet, depart + crochet.length);
    }
  }
  return trouves.sort((a, b) => a.depart - b.depart).map((trouve) => trouve.texte);
}

/** Chaque passage provisoire des fichiers de `dossiers`, dans l'ordre des chemins : chemin affiché (relatif à
 * `racine`), ligne, extrait. Un dossier absent est ignoré. */
function passagesProvisoiresDe(dossiers, racine) {
  const passages = [];
  function parcourir(courant) {
    let entrees;
    try {
      entrees = fs.readdirSync(courant, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entree of entrees.sort((a, b) => a.name.localeCompare(b.name))) {
      const chemin = path.join(courant, entree.name);
      if (entree.isDirectory()) parcourir(chemin);
      else if (EXTENSIONS.test(entree.name)) {
        for (const ligne of lignesProvisoires(fs.readFileSync(chemin, "utf8"), entree.name)) {
          for (const texte of extraits(ligne.texte)) {
            passages.push({ fichier: path.relative(racine, chemin).split(path.sep).join("/"), ligne: ligne.numero, texte });
          }
        }
      }
    }
  }
  for (const dossier of dossiers) parcourir(dossier);
  return passages;
}

/** Les documents dont la version en vigueur est encore un projet (« projet-AAAA-MM-JJ… ») : leur clé et leur version,
 * lues dans le bloc LEGAL_DOCUMENT_VERSIONS du texte des types partagés. Texte illisible ou bloc absent : rien. */
function documentsEnProjet(source) {
  const debut = source.indexOf("export const LEGAL_DOCUMENT_VERSIONS");
  if (debut === -1) return [];
  const bloc = source.slice(debut, source.indexOf("};", debut));
  const documents = [];
  for (const [, document, version] of bloc.matchAll(/^\s*(\w+): "(projet-[^"]*)"/gm)) documents.push({ document, version });
  return documents;
}

/** Les réglages de l'éditeur vides, absents ou encore entre crochets dans `env` : leur NOM seulement. */
function reglagesEditeurAbsents(env) {
  return REGLAGES_EDITEUR.filter((nom) => {
    const valeur = typeof env[nom] === "string" ? env[nom].trim() : "";
    return valeur === "" || CROCHETS.some((crochet) => valeur.includes(crochet));
  });
}

/** Le rapport, en texte : ce qui partirait avec cette version. */
function rapport(passages, absents, projets = []) {
  const lignes = ["Textes provisoires qui partiraient avec cette version (liste seulement, rien n'est arrêté)", ""];
  if (projets.length > 0) {
    lignes.push("Documents juridiques encore en projet (bandeau « Projet — à faire valider par un professionnel. ») :");
    for (const { document, version } of projets) lignes.push(`  • ${document} : ${version}`);
    lignes.push("");
  }
  if (absents.length > 0) {
    lignes.push("Réglages de l'éditeur absents (les pages légales et l'aide afficheraient « [À compléter : …] ») :");
    for (const nom of absents) lignes.push(`  • ${nom}`);
  } else {
    lignes.push("Réglages de l'éditeur : les quatre sont remplis.");
  }
  lignes.push("");
  if (passages.length > 0) {
    lignes.push("Passages entre crochets dans les textes de l'app et du site :");
    for (const passage of passages) lignes.push(`  • ${passage.fichier}:${passage.ligne} — ${passage.texte}`);
  } else {
    lignes.push("Aucun passage entre crochets dans les textes de l'app et du site.");
  }
  const fichiers = new Set(passages.map((passage) => passage.fichier)).size;
  lignes.push("");
  lignes.push(
    `Total : ${passages.length} passage${passages.length > 1 ? "s" : ""} dans ${fichiers} fichier${fichiers > 1 ? "s" : ""} ; ${absents.length} réglage${absents.length > 1 ? "s" : ""} de l'éditeur absent${absents.length > 1 ? "s" : ""}.`
  );
  return lignes.join("\n");
}

module.exports = { passagesProvisoiresDe, reglagesEditeurAbsents, documentsEnProjet, rapport, extraits, DOSSIERS, TYPES_PARTAGES };

if (require.main === module) {
  const racine = path.join(__dirname, "..");
  let types = "";
  try {
    types = fs.readFileSync(TYPES_PARTAGES, "utf8");
  } catch {
    // Types partagés illisibles : la liste des documents en projet reste vide, le reste est listé.
  }
  console.log(rapport(passagesProvisoiresDe(DOSSIERS, racine), reglagesEditeurAbsents(process.env), documentsEnProjet(types)));
}
