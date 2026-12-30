// Essayage virtuel, modes « Vidéo » et « Miroir » de la cabine (croquis validés par le fondateur le 30 décembre 2026) :
// ce que les deux partagent, soit la rangée des façons d'essayer, l'accord propre à Decart, l'invitation, les compteurs, les
// refus et les Réglages. Les textes propres à chaque mode ont leur fichier : tryon-video-fr.ts et tryon-mirror-fr.ts.
// Catalogue à part de tryon-fr.ts, qui part aussi sur le site. Mêmes règles : vouvoiement, phrases courtes, le nom du
// produit tiré de BRAND ; l'anglais (tryon-live-en.ts) a les mêmes clés (tests/tryon-live-catalog.test.ts).
import type { TryonLiveErrorCode } from "@monapp/shared-types";
import { APP_NAME_DISPLAY as BRAND } from "../constants/brand";
import type { Widen } from "./types";
import { tryonMirrorFr } from "./tryon-mirror-fr";
import { tryonVideoFr } from "./tryon-video-fr";

/** Version des textes d'accord affichés ici (`consent`, dans les deux langues) : c'est elle qui part avec « Accepter ».
 * Un de ces textes change : elle change avec lui, en même temps que TRYON_LIVE_CONSENT_VERSION du serveur
 * (apps/backend/src/lib/tryon/liveConfig.ts). */
export const TRYON_LIVE_CONSENT_TEXT_VERSION = "2026-12-v1";

/** Refus propres à ces modes, ou qui se disent autrement qu'avec une photo. Les autres : tryonText.errors. */
export type LiveOwnCode = TryonLiveErrorCode | "tryon_moderation_blocked" | "tryon_provider_unavailable";

export const tryonLiveFr = {
  modes: {
    label: "Façon d'essayer",
    photo: "Photo",
    video: "Vidéo",
    miroir: "Miroir",
  },
  /** Ce que fait chaque mode : le premier écran, et l'invitation. */
  intro: {
    video: {
      title: "Filmez-vous, la pièce vous suit",
      body: "5 secondes pour vous placer, puis 10 secondes filmées. Tournez-vous comme vous voulez.",
    },
    miroir: {
      title: "Votre iPhone devient un miroir",
      body: "Préparez jusqu'à 5 pièces, puis passez de l'une à l'autre. Éteignez quand vous voulez.",
    },
    /** Écrit dans le cadre tant que l'accord n'est pas donné. */
    sentTo: `Votre image est envoyée à Decart, aux États-Unis, le temps de l'essai. ${BRAND} n'enregistre rien.`,
  },
  consent: {
    title: "Avant de vous filmer",
    body: "Votre image est envoyée à Decart, aux États-Unis, qui pose la pièce sur vous le temps de l'essai : la vidéo que vous filmez, ou l'image de la caméra pendant le miroir.",
    promise: `${BRAND} ne garde aucune image, et ne prend aucun son. Le rendu donne une idée de la pièce sur vous, pas de la taille à prendre.`,
    choice: "Filmez uniquement vous-même : en acceptant, vous confirmez que cette personne, c'est vous. Vous pouvez retirer votre accord à tout moment dans Réglages.",
    sentTitle: "Ce qui est envoyé",
    sentVideo: "Pour la vidéo : votre clip de 10 secondes et l'image de la pièce. Notre serveur retire du clip le lieu, la date, l'appareil et le son, l'envoie à Decart, puis l'efface aussitôt.",
    sentMirror: "Pour le miroir : l'image de la caméra va directement de votre iPhone à Decart, avec l'image de la pièce. Decart voit alors votre adresse IP, comme tout service auquel votre iPhone se connecte.",
    sentNever: "Ni votre nom ni votre adresse e-mail ne sont envoyés.",
    keptTitle: "Combien de temps",
    kept: `${BRAND} ne garde ni ce que vous filmez, ni la vidéo créée, ni l'image du miroir. La vidéo filmée s'efface de votre iPhone quand vous quittez le résultat, ou que vous abandonnez. Seul ce que vous enregistrez vous-même va dans vos Photos.`,
    usage: `Pendant 12 mois, ${BRAND} garde seulement des informations d'usage, sans aucune image : la date de chaque essai, la pièce essayée, sa durée et son résultat.`,
    withdraw: "Vous pouvez retirer votre accord à tout moment dans Réglages, à « Essayage virtuel ».",
    rulesTitle: "Règles d'usage",
    rules: [
      "Filmez uniquement vous-même : jamais une autre personne, ni un mineur.",
      "Les maillots de bain et la lingerie ne peuvent pas être essayés.",
      "Ne présentez jamais le résultat comme une vraie vidéo ou une vraie photo.",
      "En cas de manquement, votre compte peut être suspendu, puis fermé.",
    ],
  },
  /** Pas dans la formule du membre : ce que fait le mode, puis où le trouver. */
  invite: {
    video: "Compris dans la formule Vidéo.",
    miroir: "Compris dans la formule Miroir.",
    see: "Voir les formules",
  },
  none: {
    videosOn: (limit: number, day: string) => `Vos ${limit} vidéos reviennent le ${day}.`,
    videos: "Vous avez utilisé toutes vos vidéos.",
    timeOn: (limit: string, day: string) => `Vos ${limit} de miroir reviennent le ${day}.`,
    time: "Vous avez utilisé tout votre temps de miroir.",
  },
  left: {
    videos: (count: number) => `${count} restante${count > 1 ? "s" : ""}`,
    /** `time` : « 21 min 40 s » ; `seconds` : le même temps, pour l'accord. */
    time: (time: string, seconds: number) => `${time} restante${seconds === 60 || seconds <= 1 ? "" : "s"}`,
    videosOf: (count: number, limit: number) => `${count} vidéo${count > 1 ? "s" : ""} sur ${limit}`,
    timeOf: (time: string, limit: string) => `${time} sur ${limit}`,
    /** Lu par VoiceOver. */
    spoken: (minutes: number, seconds: number) =>
      [minutes > 0 ? `${minutes} minute${minutes > 1 ? "s" : ""}` : "", seconds > 0 || !(minutes > 0) ? `${seconds} seconde${seconds > 1 ? "s" : ""}` : ""].filter(Boolean).join(" et "),
  },
  /** Le résultat enregistré par le membre dans ses Photos. */
  save: {
    video: "Vidéo enregistrée dans Photos",
    photo: "Photo enregistrée dans Photos",
    deniedTitle: "Accès à Photos refusé",
    deniedBody: `Pour enregistrer, autorisez ${BRAND} à ajouter des photos dans les réglages de l'iPhone.`,
    openSettings: "Ouvrir les réglages",
    failed: "L'enregistrement n'a pas abouti. Vérifiez la place libre sur l'iPhone, puis réessayez.",
  },
  camera: {
    deniedTitle: "Accès à l'appareil photo refusé",
    deniedBody: `Pour vous filmer, autorisez l'appareil photo de ${BRAND} dans les réglages de l'iPhone.`,
    openSettings: "Ouvrir les réglages",
  },
  errors: {
    tryon_not_found: "Cet essai est introuvable. Recommencez.",
    tryon_not_included: "Cet essai n'est pas compris dans votre formule.",
    tryon_video_invalid: "Cette vidéo n'a pas pu être lue. Filmez-vous à nouveau.",
    tryon_video_duration: "Cette vidéo est trop courte ou trop longue. Filmez-vous à nouveau, 10 secondes au plus.",
    tryon_video_failed: "La vidéo n'a pas pu être créée. Cet essai n'a pas été compté.",
    tryon_live_ended: "Ce miroir est terminé. Rallumez-le pour continuer.",
    tryon_live_unreported: "Plusieurs fois de suite, le miroir n'a pas pu démarrer. Réessayez demain.",
    tryon_moderation_blocked: "Les maillots de bain et la lingerie ne peuvent pas être essayés. Choisissez une autre pièce.",
    tryon_provider_unavailable: "Le service d'essayage ne répond pas pour le moment. Réessayez plus tard : cet essai n'a pas été compté.",
  } satisfies Record<LiveOwnCode, string>,
  /** Refus où la vidéo et le miroir ne disent pas la même chose. */
  videoErrors: {
    tooLarge: "Cette vidéo est trop lourde (25 Mo maximum). Filmez-vous à nouveau.",
    attest: "Confirmez que cette vidéo est la vôtre.",
    unreadable: "Votre vidéo ou l'image de la pièce n'a pas pu être utilisée. Filmez-vous à nouveau, ou choisissez une autre pièce.",
    noAnswer: "Le serveur n'a pas répondu à temps. Cet essai peut tout de même être compté : regardez ce qu'il vous reste avant de recommencer.",
    generic: "La vidéo n'a pas abouti. Réessayez.",
  },
  mirrorErrors: {
    attest: "Confirmez que c'est bien vous devant la caméra.",
    unreadable: "L'image de cette pièce n'a pas pu être lue. Choisissez-en une autre.",
    noAnswer: "Le miroir ne répond pas. Vérifiez votre connexion internet, puis réessayez.",
    generic: "Le miroir n'a pas pu s'allumer. Réessayez.",
  },
  failed: {
    video: "La vidéo n'a pas abouti",
    miroir: "Le miroir s'est arrêté",
    retry: "Réessayer",
    restart: "Recommencer",
  },
  settings: {
    title: "Vidéo et miroir",
    detail: "Votre image part chez Decart",
    switchLabel: "Vidéo et miroir : envoyer mon image à Decart",
  },
  video: tryonVideoFr,
  mirror: tryonMirrorFr,
} as const;

/** Forme du catalogue : celle du français, avec des textes libres. */
export type TryonLiveCatalog = Widen<typeof tryonLiveFr>;
