import { Platform } from "react-native";
import * as Linking from "expo-linking";

// L'ouverture de l'app (version 9) : le « S » sort de l'eau, son sillage à côté, puis l'app paraît
// (components/opening.tsx). Elle ne joue qu'au vrai démarrage de l'app iPhone, touchée depuis l'écran d'accueil :
// - ouverte par un partage ou un lien, la personne vient FAIRE quelque chose : elle y va tout droit ; par une
//   notification, qu'iOS ne dit qu'un instant plus tard, l'ouverture s'efface dès qu'on le sait (`skipOpening`) ;
// - au retour dans l'app (encore en mémoire), rien ne rejoue ; ni quand l'app entière est redessinée parce que l'apparence,
//   la langue ou la taille du texte change (lib/preferences-context.tsx) : une fois par lancement, décidé au départ
//   (recette au simulateur du 24 décembre 2026 : le « S » couvrait l'écran deux secondes en pleine utilisation) ;
// - « Réduire les animations » et VoiceOver : jamais.
// Ce qui monte au premier écran (les photos, SPOTTO) attend la fin de l'ouverture pour ne pas se jouer derrière elle.

const PLAYS_HERE = Platform.OS === "ios";

/** La décision du départ, prise une seule fois (null : pas encore demandée). */
let allowed: boolean | null = null;
let played = false;
let playing = false;
let leave: (() => void) | null = null;
const waiting = new Set<() => void>();

/** Vrai si l'ouverture peut jouer : à ce démarrage, et pas encore jouée. */
export function openingAllowed(): boolean {
  allowed ??= startsFromHome();
  return allowed && !played;
}

function startsFromHome(): boolean {
  if (!PLAYS_HERE) return false;
  try {
    return Linking.getLinkingURL() === null;
  } catch {
    // Adresse illisible : l'app s'ouvre tout droit.
    return false;
  }
}

/** `skip` : comment l'ouverture s'efface avant la fin. */
export function openingStarted(skip: () => void): void {
  played = true;
  playing = true;
  leave = skip;
}

/** La personne est attendue ailleurs (une notification touchée) : l'ouverture s'efface ; sans effet si elle est finie. */
export function skipOpening(): void {
  leave?.();
}

/** L'app paraît : ce qui attendait commence. */
export function openingEnded(): void {
  if (!playing) return;
  playing = false;
  leave = null;
  const ready = [...waiting];
  waiting.clear();
  for (const start of ready) start();
}

/** Appelle `start` tout de suite, ou à la fin de l'ouverture si elle joue. Rend de quoi l'annuler. */
export function afterOpening(start: () => void): () => void {
  if (!playing) {
    start();
    return () => {};
  }
  waiting.add(start);
  return () => {
    waiting.delete(start);
  };
}
