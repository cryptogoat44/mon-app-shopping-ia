// Chargé par « tsx --import » dans le serveur LOCAL de l'outil parcours-iphone
// (commande « preparer-complet » seulement), JAMAIS en production : met en
// place la galerie simulée (galerie-simulee.ts), puis l'annonce. L'outil
// attend cette annonce avant de continuer ; sans elle, il s'arrête.
import { installerGalerieSimulee, MARQUE_GALERIE_SIMULEE } from "./galerie-simulee.js";

installerGalerieSimulee();
process.stdout.write(`${MARQUE_GALERIE_SIMULEE}\n`);
