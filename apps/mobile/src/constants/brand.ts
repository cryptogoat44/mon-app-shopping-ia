// Nom du produit et identifiants qui en dépendent. Nom de travail — pas encore
// sécurisé juridiquement (marque, .com, App Store) : il CHANGERA.
// Tout est écrit à UN seul endroit, packages/shared-types/marque.json (chaque
// ligne est expliquée dans MARQUE.md, à la racine du dépôt). Ce fichier ne
// fait que le lire pour l'app ; la configuration Expo (app.config.js) et le
// serveur (apps/backend/src/lib/brand.ts) lisent le même fichier. Aucun nom
// n'est écrit en dur ailleurs : un test le vérifie (tests/marque.test.ts).
import { brandFileSlug } from "@monapp/shared-types";
import marque from "@monapp/shared-types/marque.json";

/** Nom du produit, tel qu'il est montré aux personnes (« Spotto »). */
export const APP_NAME_DISPLAY: string = marque.nom;
/** Le même en capitales : le texte du mot-symbole (« SPOTTO »), affiché par
 * components/wordmark.tsx — jamais écrit en dur. */
export const APP_WORDMARK: string = marque.nom.toUpperCase();
/** Début des noms des fichiers remis à la personne (« spotto-mes-donnees-… »). */
export const APP_FILE_SLUG: string = brandFileSlug(marque.nom);
/** Schéma des liens qui ouvrent l'app (« spotto:// »). */
export const APP_SCHEME: string = marque.schemaLiens;
/** Groupe d'apps partagé entre l'app et son extension de partage (iOS). */
export const APP_GROUP: string = marque.groupeApple;

/** Les cinq adresses e-mail de Spotto (décision du fondateur, 31 décembre 2026), sur le domaine de marque.json. Ce ne sont
 * pas des coordonnées personnelles : elles sont faites pour être montrées. Aucune adresse personnelle n'est écrite ici. */
const mailbox = (name: string): string => `${name}@${marque.domaineCourriel}`;
export const BRAND_EMAILS = {
  /** Une question, la presse, les créateurs ; l'adresse de l'éditeur dans les documents. */
  contact: mailbox("contact"),
  /** Un problème dans l'app, un compte, un abonnement : « Nous contacter ». */
  support: mailbox("support"),
  /** Les données personnelles : les voir, les corriger, les effacer. */
  privacy: mailbox("privacy"),
  /** Signaler un contenu, demander un retrait, contester une décision de modération. */
  report: mailbox("report"),
  /** Droits d'auteur, autorités, courriers officiels. */
  legal: mailbox("legal"),
} as const;

// Adresse publique du site : sert aux liens partagés vers une publication
// (Lot F). Sur le web, l'adresse du site en cours est utilisée à la place.
export const PUBLIC_WEB_URL = process.env.EXPO_PUBLIC_WEB_URL ?? marque.adresseSite;
