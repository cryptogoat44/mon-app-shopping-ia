// Options du build (mission « liens vidéo ») : les deux lecteurs officiels,
// TikTok et Instagram, présents ou non dans l'app construite. Allumés par
// défaut ; coupés seulement par la valeur exacte « false » des variables
// EXPO_PUBLIC_FEATURE_TIKTOK_PLAYER et EXPO_PUBLIC_FEATURE_INSTAGRAM_PLAYER
// (fichier .env, ou réglages du build EAS).
//
// Écrit pour Metro : `process.env.EXPO_PUBLIC_…` est lu tel quel (jamais par
// une variable ni une déstructuration), si bien que babel-preset-expo y
// écrit la valeur au moment du build. `"false" !== "false"` devient alors une
// constante `false`, que le minifieur propage : les branches du lecteur
// gardées par `features.…` ne servent plus à rien dans le paquet du build.
//
// Le serveur a ses propres interrupteurs (`players` de /api/video-links/lookup) :
// ils ne peuvent que COUPER un lecteur présent dans le build, jamais en
// allumer un absent (lib/player-decision.ts).
// Les deux coupés : le module natif de l'instantané n'est même pas relié à
// l'app (plugins/lecteur-integre.js, même règle de lecture).
// Imports relatifs : fichier testé par vitest.

export interface BuildFeatures {
  tiktokPlayer: boolean;
  instagramPlayer: boolean;
}

/** Règle de lecture d'une option : allumée sauf valeur exacte « false ». */
export function featureOn(value: string | undefined): boolean {
  return value !== "false";
}

/** Les deux options, d'après des valeurs données (tests, plugin de configuration). */
export function readFeatures(env: { tiktok: string | undefined; instagram: string | undefined }): BuildFeatures {
  return { tiktokPlayer: featureOn(env.tiktok), instagramPlayer: featureOn(env.instagram) };
}

/** Options de CE build. */
export const features: BuildFeatures = {
  tiktokPlayer: process.env.EXPO_PUBLIC_FEATURE_TIKTOK_PLAYER !== "false",
  instagramPlayer: process.env.EXPO_PUBLIC_FEATURE_INSTAGRAM_PLAYER !== "false",
};

/** Au moins un lecteur dans le build : le module natif de l'instantané y est relié. */
export const anyPlayerInBuild: boolean = features.tiktokPlayer || features.instagramPlayer;

// Expérience B (décisions du fondateur du 16 décembre 2026) : deux options du build ÉTEINTES par défaut, au contraire
// des lecteurs — seule la valeur exacte « true » les allume. Rien ne change pour les membres tant que le fondateur ne
// les a pas allumées, chacune après ses réglages chez Supabase (et chez Apple), dans cet ordre :
// - EXPO_PUBLIC_FEATURE_SIGNUP_CODE : après « Créer mon compte », l'écran du code à 6 chiffres (croquis 31) au lieu de
//   « Vérifiez votre boîte mail ». Le modèle d'e-mail « Confirm signup » de Supabase doit d'abord envoyer le code
//   ({{ .Token }}) : allumée avant, l'écran demanderait un code que l'e-mail ne contient pas. Le lien de l'e-mail
//   continue de marcher dans les deux cas ;
// - EXPO_PUBLIC_FEATURE_APPLE_SIGN_IN : « Continuer avec Apple » sur la connexion et l'inscription (app iPhone), une
//   fois le fournisseur Apple réglé chez Apple et dans Supabase (« Sign in with Apple » avant la version 1).

export interface OptInFeatures {
  signupCode: boolean;
  appleSignIn: boolean;
}

/** Règle de lecture d'une option éteinte par défaut : allumée seulement par la valeur exacte « true ». */
export function featureOptIn(value: string | undefined): boolean {
  return value === "true";
}

/** Les deux options, d'après des valeurs données (tests). */
export function readOptInFeatures(env: { signupCode: string | undefined; appleSignIn: string | undefined }): OptInFeatures {
  return { signupCode: featureOptIn(env.signupCode), appleSignIn: featureOptIn(env.appleSignIn) };
}

/** Options éteintes par défaut de CE build (même écriture pour Metro : la valeur est écrite au build). */
export const optInFeatures: OptInFeatures = {
  signupCode: process.env.EXPO_PUBLIC_FEATURE_SIGNUP_CODE === "true",
  appleSignIn: process.env.EXPO_PUBLIC_FEATURE_APPLE_SIGN_IN === "true",
};
