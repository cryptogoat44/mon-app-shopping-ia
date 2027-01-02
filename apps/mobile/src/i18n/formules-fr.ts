// Les formules et l'abonnement (« Ma formule », « Essayez avant d'acheter », croquis validés le 30 décembre 2026) : catalogue à
// part de fr.ts, mêmes règles (vouvoiement, phrases courtes). L'anglais (formules-en.ts) a les mêmes clés :
// tests/formules-textes.test.ts le vérifie. Aucun nombre ni aucun prix ici : le serveur donne les nombres, l'App Store les prix.
import { APP_NAME_DISPLAY as BRAND } from "../constants/brand";
import type { Widen } from "./types";

const count = (n: number) => n.toLocaleString("fr-FR");
// « écrivez‑nous », « Résiliez‑le » : un trait d'union insécable (U+2011), jamais coupé en fin de ligne.
/** « 1 essai photo », « 5 essais photo ». */
const times = (n: number, one: string, many: string) => `${count(n)} ${n === 1 ? one : many}`;
const searches = (n: number) => times(n, "recherche", "recherches");
const photos = (n: number) => times(n, "essai photo", "essais photo");
const videos = (n: number) => times(n, "vidéo", "vidéos");

/** Une baisse déjà choisie : dite après l'achat, puis sur « Mon abonnement ». */
const nextPlan = (now: string, day: string, next: string) => `Votre formule ${now} dure jusqu'au ${day}, puis la formule ${next} commence.`;

export const formulesFr = {
  names: { video: "Vidéo", miroir: "Miroir" },
  fullNames: { gratuit: "Formule gratuite", video: "Formule Vidéo", miroir: "Formule Miroir" },
  /** « Essayez avant d'acheter ». */
  offers: {
    title: "Essayez avant d'acheter",
    close: "Fermer",
    restore: "Restaurer",
    restoreLabel: "Restaurer mes achats",
    choice: "Choisir une formule",
    perMonth: "/ mois",
    priceSpoken: (price: string) => `${price} par mois`,
    videosOfYou: (n: number) => `${videos(n)} de vous avec la pièce`,
    photos,
    live: (n: number) => `${times(n, "minute", "minutes")} de miroir en direct`,
    videosAndPhotos: (videoCount: number, photoCount: number) => `${videos(videoCount)}, ${photos(photoCount)}`,
    /** Le nombre vient du serveur. Dessous, si les récompenses sont ouvertes : ce qu'un achat ajoute (phrase du fondateur, citée dans le document de l'avocat). */
    searches: (n: number) => `${searches(n)} par mois`,
    /** Point 27 de l'avocat (30 décembre 2026), mot pour mot ; le nombre vient du serveur. */
    searchesStop: (n: number) => `À ${searches(n)}, la recherche s'arrête jusqu'au renouvellement. Des limites par heure ou par jour, et des plafonds communs à tous les membres, peuvent l'arrêter plus tôt.`,
    searchesMore: (n: number) => `Si vous activez les récompenses, un achat signalé par une boutique partenaire en ajoute ${count(n)}, valables jusqu'au renouvellement.`,
    /** Dites avant l'achat (avocat, 30 décembre 2026) ; `time` vient du serveur. « quatrième » et non « deuxième » : le serveur est
     * indulgent trois fois, puis compte la durée entière (tryon_unreported_seconds, migration 0063). */
    mirrorSession: (time: string) => `Miroir : une séance dure ${time} au plus.`,
    mirrorCount: "Le temps de miroir est compté à la seconde, même si la séance s'arrête sur une panne. Si la fin d'une séance ne nous est pas signalée, à partir de la quatrième fois du mois, elle est comptée comme si elle avait duré jusqu'au bout.",
    current: "Votre formule",
    /** `day` : « 14 janvier ». Les compteurs repartent à la date du membre, pas le 1er. */
    freeNow: (searchCount: number, photoCount: number, day: string) => `Votre formule gratuite : ${searches(searchCount)} et ${photos(photoCount)}, jusqu'au ${day}.`,
    subscribe: (price: string) => `S'abonner · ${price}`,
    subscribeSpoken: (name: string, price: string) => `S'abonner à la formule ${name}, ${price} par mois`,
    terms: (price: string) => `${price} par mois, sur votre compte Apple. L'abonnement se renouvelle chaque mois, sauf résiliation au moins 24 heures avant l'échéance, dans les réglages de votre compte App Store.`,
    conditions: "Conditions",
    privacy: "Confidentialité",
    pricesFailed: "Les prix de l'App Store n'ont pas pu être chargés.",
    retry: "Réessayer",
    unavailable: "Les formules ne sont pas disponibles pour le moment.",
  },
  /** Ce qu'a donné un achat, ou « Restaurer ». */
  // La date de naissance avant un premier abonnement ; le reste des mots est celui du premier essayage (i18n/tryon-fr.ts).
  age: {
    body: (age: number) => `Les abonnements sont réservés aux personnes de ${age} ans et plus.`,
    note: "Votre date n'est pas conservée.",
    submit: "Continuer",
  },
  outcome: {
    active: (name: string) => `Votre formule ${name} est ouverte.`,
    later: (now: string, day: string, next: string) => `C'est noté. ${nextPlan(now, day, next)}`,
    ended: "Cet abonnement est terminé.",
    approval: "Demande envoyée. Votre formule s'ouvrira quand l'achat sera accepté.",
    kept: "Votre achat est fait, mais il n'est pas encore enregistré. Votre formule s'ouvrira toute seule, sans rien repayer.",
    otherMember: `Cet abonnement est déjà lié à un autre compte ${BRAND}. Connectez-vous avec ce compte.`,
    otherApple: "Vous avez déjà un abonnement, payé avec un autre compte Apple. Pour ne pas payer deux fois, changez de formule avec ce compte.",
    unverified: "Votre achat est fait, mais nous n'avons pas pu le vérifier. Il reste enregistré chez Apple. Touchez « Restaurer mes achats » plus tard, ou écrivez‑nous.",
    nothing: "Aucun abonnement à restaurer avec ce compte Apple.",
    blocked: "Les achats sont bloqués sur cet iPhone. Vérifiez « Temps d'écran » dans ses réglages.",
    failed: "L'achat n'a pas abouti. Réessayez.",
    restoreFailed: "Vos achats n'ont pas pu être retrouvés. Réessayez.",
  },
  /** « Ma formule », « Mon abonnement ». */
  mine: {
    free: "Ma formule",
    subscribed: "Mon abonnement",
    resets: (day: string) => `Les compteurs repartent le ${day}.`,
    renews: (day: string) => `Renouvelée le ${day}. Les compteurs repartent ce jour-là.`,
    ends: (day: string) => `Elle se termine le ${day}. Vous retrouverez alors la formule gratuite.`,
    nextPlan,
    /** Un quota qui baisse au renouvellement, annoncé avant. `list` : les phrases de `instead`. */
    drops: (day: string, list: string) => `À partir du ${day}, votre formule comprendra chaque mois : ${list}. Rien ne change avant, et vous pouvez résilier d'ici là.`,
    instead: {
      searches: (to: number, from: number) => `${searches(to)} au lieu de ${count(from)}`,
      photos: (to: number, from: number) => `${photos(to)} au lieu de ${count(from)}`,
      videos: (to: number, from: number) => `${videos(to)} au lieu de ${count(from)}`,
      live: (to: number, from: number) => `${times(to, "minute", "minutes")} de miroir au lieu de ${count(from)}`,
    },
    left: "Il vous reste",
    searches: "Recherches",
    photos: "Essais photo",
    videos: "Vidéos",
    live: "Miroir",
    /** Un serveur qui ne compte pas encore les recherches d'un abonné : son nombre, sans ce qu'il en reste. */
    monthly: (n: string) => `${n} par mois`,
    of: (left: string, limit: string) => `${left} sur ${limit}`,
    liveSpoken: (minutes: number, seconds: number) => [minutes > 0 ? times(minutes, "minute", "minutes") : null, seconds > 0 || minutes === 0 ? times(seconds, "seconde", "secondes") : null].filter(Boolean).join(" "),
    bonus: (searchCount: number, photoCount: number) =>
      `Chaque achat signalé par une boutique partenaire ajoute ${[searchCount > 0 ? searches(searchCount) : null, photoCount > 0 ? photos(photoCount) : null].filter(Boolean).join(" et ")}.`,
    see: "Voir les formules",
    change: "Changer de formule",
    manage: "Gérer ou résilier",
    manageHint: "Ouvre les abonnements de votre compte Apple",
    /** Point 29 de l'avocat, mot pour mot. Déjà résilié : « Gérer ou résilier » reste. */
    cancelContract: "Résilier votre contrat",
    withdraw: "Renoncer au contrat (14 jours)",
    withdrawHint: "Ouvre la page d'Apple où demander un remboursement",
    withdrawNote: "Pour un premier abonnement, vous pouvez aussi demander l'annulation à Apple dans les 14 jours suivant votre reçu.",
    kept: "Un achat attend d'être enregistré. Votre formule s'ouvrira toute seule, sans rien repayer.",
    unread: "Impossible de charger votre formule.",
    /** « Supprimer mon compte », pour un abonné. */
    deletion: "Un abonnement pris chez Apple continue après la suppression du compte. Résiliez‑le d'abord.",
  },
} as const;

/** Forme commune aux deux langues : tests et TypeScript refusent une clé en trop ou en moins. */
export type FormulesCatalog = Widen<typeof formulesFr>;
