// PAYS OÙ CERTAINES FONCTIONS SONT FERMÉES — liste que le fondateur peut faire
// modifier, sans nouvelle version de l'app : l'app demande au serveur ce qui
// est ouvert, et le serveur refuse de toute façon.
//
// Règles :
// 1. Un pays s'écrit en deux lettres majuscules (États-Unis : "US").
// 2. Un seul signe « ce membre est dans ce pays » suffit : pays de son App
//    Store, région réglée sur son téléphone ou son navigateur, langue anglaise
//    sans aucun pays (le site y cherche déjà aux États-Unis), ou dernier pays
//    connu du compte. Voir lib/memberCountry.ts.
// 3. Rouvrir une fonction aux États-Unis se décide avec l'avocat : au Texas,
//    c'est un « changement important » à annoncer aux parents.
// L'âge minimum par pays est ailleurs, car l'app l'écrit aussi dans ses
// textes : MINIMUM_AGE_BY_COUNTRY, packages/shared-types.

/** Essayage virtuel (photo, vidéo, miroir), quel que soit l'interrupteur
 * général : lois sur les données du visage (Illinois, Texas). */
export const PAYS_SANS_ESSAYAGE: readonly string[] = ["US"];

/** Vidéo et miroir de l'essayage (Decart) : l'inverse, SEULS ces pays sont
 * ouverts, et il faut qu'aucun signe n'en dise un autre ; pays inconnu, fermé
 * (avocat, 30 décembre 2026 : Decart peut garder les images et entraîner son IA
 * avec). Un téléphone réglé sur un département d'outre-mer a son propre code
 * (La Réunion : "RE", Guadeloupe : "GP") : à ajouter avec l'avocat. */
export const PAYS_VIDEO_ET_MIROIR: readonly string[] = ["FR"];

/** Statistiques d'usage : rien n'est noté et l'accord n'est pas demandé. */
export const PAYS_SANS_STATISTIQUES: readonly string[] = ["US"];
