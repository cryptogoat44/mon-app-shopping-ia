// Chronomètre des recherches (build 9, lot « vitesse de la recherche ») : à
// partir de lignes du journal de Render collées dans un fichier, la médiane et
// le 90ᵉ centile de chaque étape d'une recherche (préparation, photo, image,
// cache, dépôt, Lens, enregistrement, puis les boutiques : IA, Google
// Shopping, enregistrement), au total puis selon l'endroit où les boutiques
// ont été cherchées (« app » : à la demande de l'app ; « early » : lancées tôt
// par le serveur, EARLY_COMPLEMENT_ENABLED ; « launch » : dans le lancement).
//
//   pnpm --filter backend chrono-recherche <fichier.txt>
//
// <fichier.txt> : hors de Git, des lignes copiées du journal de spotto-api
// (filtre « Chrono recherche ») ; le reste du fichier est ignoré. Rien n'est
// envoyé nulle part, rien n'est écrit : le rapport s'affiche seulement. Les
// lignes ne contiennent que des durées, des issues et 8 caractères de
// l'identifiant de chaque recherche (src/lib/searchChrono.ts).
import { readFileSync } from "node:fs";
import { chronoEntries, chronoReport } from "./lib/chrono-recherche.js";

function main(): number {
  const file = process.argv[2];
  if (!file) {
    console.error("Usage : pnpm --filter backend chrono-recherche <fichier.txt>");
    return 1;
  }
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    console.error(`Fichier illisible : ${file}`);
    return 1;
  }
  console.log(chronoReport(chronoEntries(text)));
  return 0;
}

process.exitCode = main();
