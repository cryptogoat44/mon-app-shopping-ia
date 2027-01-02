// Essayage virtuel, mode « Photo » : les textes, communs à l'app iPhone et au
// site (30 décembre 2026 : l'essayage arrive dans l'app, déclaré à Apple dans
// app-store/NOTES-VALIDATION.md ; avant, le site seulement). Catalogue à part
// de fr.ts. Mêmes règles que lui : vouvoiement, phrases courtes, ton sobre ;
// le nom du produit vient toujours de BRAND. L'anglais (tryon-en.ts) a
// exactement les mêmes clés : tests/tryon-catalog.test.ts le vérifie.
// `cabin` et `own` : l'app seulement (croquis validés le 30 décembre 2026).
import type { TryonErrorCode } from "@monapp/shared-types";
import { APP_FILE_SLUG, APP_NAME_DISPLAY as BRAND } from "../constants/brand";
import type { Widen } from "./types";

/** Codes d'erreur qui ont leur message fixe (le quota a le sien, daté). */
export type TryonServerCode = Exclude<TryonErrorCode, "tryon_quota_exhausted"> | "file_too_large";

/** Version des textes de consentement affichés par l'app et par le site (consent.body et
 * ses détails, en français et en anglais) : c'est elle que « J'accepte »
 * envoie, jamais celle que le serveur annonce. Un de ces textes change :
 * cette version change avec lui, en même temps que TRYON_CONSENT_VERSION du
 * serveur (apps/backend/src/lib/tryon/config.ts). Jamais dans le contrat
 * partagé. 30 décembre 2026 : texte plus court, le même dans l'app et sur le
 * site (la fonction n'a jamais été ouverte aux membres). Le même jour, « v2 » :
 * une image envoyée à un ami est gardée 30 jours ; puis « v3 » : une image
 * publiée dans son Fil est gardée tant que la publication existe ; puis « v4 »
 * (avocat) : ce que nous n'autorisons pas à FASHN, et ce que chacun garde. */
export const TRYON_CONSENT_TEXT_VERSION = "2026-12-v4";

export const tryonFr = {
  entry: {
    button: "Essayer",
    buttonLabel: (title: string) => `Essayer « ${title} » sur votre photo`,
  },
  sheet: {
    title: "Essayage virtuel",
    close: "Fermer",
    loading: "Chargement…",
    unavailable: "L'essayage virtuel n'est pas disponible pour le moment.",
    retry: "Réessayer",
  },
  age: {
    title: "Votre date de naissance",
    intro: "L'essayage virtuel est réservé aux personnes majeures. Seul votre statut « majeur » ou « mineur » est conservé, jamais votre date de naissance.",
    final: "Une fois enregistré, ce statut ne peut plus être modifié.",
    label: "Date de naissance",
    hint: "Format : AAAA-MM-JJ",
    submit: "Valider",
    submitting: "Vérification…",
    incomplete: "Indiquez une date de naissance complète.",
    invalid: "Cette date n'existe pas. Vérifiez-la, puis réessayez.",
    future: "Cette date est dans le futur.",
    tooOld: "Indiquez une date à partir du 1er janvier 1900.",
  },
  minor: {
    title: "Réservé aux personnes majeures",
    body: "L'essayage virtuel est réservé aux personnes de 18 ans et plus.",
  },
  consent: {
    title: "Votre consentement",
    renewedTitle: "Le texte a changé",
    renewedIntro: "Le texte de consentement de l'essayage a été mis à jour. Relisez-le avant votre prochain essai.",
    reloadTitle: "Le texte a été mis à jour",
    reloadBody: "Le texte de consentement de l'essayage a été mis à jour depuis l'ouverture de cette page. Rechargez la page pour lire la nouvelle version avant de l'accepter.",
    reload: "Recharger la page",
    body: "Votre photo est envoyée à FASHN, au Royaume-Uni, qui crée l'image. Certains de ses prestataires sont aux États-Unis et en Asie.",
    promise: `${BRAND} ne garde pas votre photo. L'image non plus, sauf si vous l'envoyez à un ami (30 jours au plus) ou la publiez dans votre Fil (tant que la publication existe). Nous n'autorisons pas FASHN à s'en servir pour entraîner une IA.`,
    /** Ce que gardent FASHN et nos serveurs (texte de l'avocat, 30 décembre 2026) : dit d'emblée, plus dans « En savoir plus ». */
    times: "FASHN efface votre photo à la fin de la demande, au plus tard sous un jour. L'image créée y reste disponible 60 minutes. Une trace technique, sans image, est conservée. Nous gardons 12 mois la date, la pièce, la réussite ou l'échec, la durée et le coût de l'essai, sans image.",
    choice: "Le rendu donne une idée de la pièce sur vous, pas de la taille à prendre. Utilisez uniquement une photo de vous. Vous pouvez retirer votre accord à tout moment dans Réglages.",
    accept: "J'accepte",
    accepting: "Enregistrement…",
    cancel: "Annuler",
    learnMore: "En savoir plus",
    learnLess: "Masquer les détails",
    sentTitle: "Ce qui est envoyé",
    sent: "Seules votre photo et l'image de la pièce sont envoyées à FASHN : ni votre nom, ni votre adresse e-mail. Avant l'envoi, votre photo est convertie en JPEG sur votre appareil, sans ses métadonnées (dont la localisation).",
    keptTitle: "Combien de temps",
    kept: "L'image produite est gardée par nos serveurs dans deux cas seulement. Envoyée à un ami dans vos Messages : elle est gardée 30 jours au plus, et s'efface dès que vous supprimez le message, sauf s'il a été signalé. Publiée dans votre Fil : elle est gardée, avec les réponses reçues, tant que la publication existe, et vous choisissez qui peut voir cette publication.",
    usage: "Pendant 24 heures, nous gardons aussi une empreinte de l'image, un simple code : elle permet de vérifier que l'image envoyée à un ami ou publiée vient bien d'un de vos essais. Votre nombre d'essais de chaque mois est gardé 13 mois.",
    withdraw: "Vous pouvez retirer votre accord à tout moment dans Réglages, à « Essayage virtuel ».",
    rulesTitle: "Règles d'usage",
    rules: [
      "Utilisez uniquement une photo de vous : jamais celle d'une autre personne, ni celle d'un mineur.",
      "Ne présentez jamais l'image produite comme une vraie photo.",
      "En cas de manquement, votre compte peut être suspendu, puis fermé.",
    ],
  },
  // L'app : la feuille du premier essayage (accord et date de naissance ensemble), la cabine, la photo gardée sur l'iPhone.
  first: {
    title: "Avant votre premier essayage",
    birthPlaceholder: "JJ / MM / AAAA",
    birthNote: "Réservé aux personnes majeures. Votre date n'est pas conservée.",
    birthFinal: "Vérifiez-la : elle ne se corrige plus ensuite.",
    accept: "Accepter et continuer",
    later: "Pas maintenant",
    updateTitle: "Une mise à jour est nécessaire",
    updateBody: `Le texte d'accord de l'essayage a changé. Mettez ${BRAND} à jour pour le lire et l'accepter.`,
  },
  cabin: {
    title: "Essayage",
    close: "Fermer l'essayage",
    guidance: "De face, en pied ou à mi-corps, dans une bonne lumière. Une seule personne : vous.",
    takePhoto: "Prendre la photo",
    change: "Changer",
    cancelChange: "Annuler",
    tryOn: "Essayer sur moi",
    waiting: "La pièce s'ajuste sur vous. Environ 10 secondes.",
    left: (count: number) => `${count} restant${count > 1 ? "s" : ""}`,
    hold: "Maintenir : avant",
    before: "Avant",
    seeBefore: "Voir la photo d'avant",
    seeAfter: "Revenir à l'essayage",
    opinion: "Avis",
    opinionLabel: "Demander un avis",
    opinionMessage: (piece: string, shop: string | null) => `Votre avis ? ${piece}${shop ? `, chez ${shop}` : ""}`,
    save: "Enregistrer",
    changePhoto: "Changer de photo",
    remove: "Supprimer",
    removeTitle: "Supprimer cette image ?",
    removeBody: "Vous ne pourrez pas la retrouver ici.",
    removeBodySent: "Vous ne pourrez pas la retrouver ici, sauf si vous l'avez envoyée à un ami ou publiée.",
    photoFailedTitle: "Photo difficile à lire",
    photoFailedBody: "Placez-vous de face, sans personne d'autre sur l'image, dans une bonne lumière.",
    failedTitle: "L'essai n'a pas abouti",
    notCounted: "Cet essai n'a pas été compté.",
    leaveTitle: "Quitter l'essayage ?",
    leaveBody: "L'image se prépare. Cet essai peut tout de même être compté.",
    leave: "Quitter",
    shareError: "Le partage n'a pas pu s'ouvrir. Réessayez.",
    /** Essais utilisés : ce que rapporte un achat (nombre du serveur). */
    partnerBonus: (count: number) => `Un achat signalé par une boutique partenaire en ajoute ${count}.`,
  },
  // « Avis » : à un ami Spotto (l'image, sa pièce et la question, dans vos Messages), dans votre Fil, ou dans une autre app.
  opinion: {
    title: "Demander un avis",
    friend: "À un ami",
    friendDetail: "Dans vos Messages",
    feed: "Dans mon Fil",
    feedDetail: "Ceux que vous choisissez donnent leur avis",
    /** Une fois publié, à la place de « Dans mon Fil ». */
    seePost: "Voir ma publication",
    seePostDetail: "Déjà dans votre Fil",
    otherApp: "Dans une autre app",
    otherAppDetail: "L'image et le lien de la pièce",
    choose: "À qui demander ?",
    /** Les mots qui partent avec l'image ; la feuille les montre avant l'envoi. */
    question: "Je la prends ?",
    /** « Votre ami pourra… » : texte exact de l'avocat (30 décembre 2026). */
    note: (question: string) =>
      `L'image part avec « ${question} ». Votre ami pourra la voir 30 jours au plus, et pourrait en garder une copie. Supprimer le message l'efface. S'il a été signalé, notre modération garde l'image, dans la même limite.`,
    peopleEmpty: "Cherchez un ami pour lui demander son avis.",
    sent: (name: string) => `Envoyé à ${name}`,
  },
  // « Dans mon Fil » : la publication, avant l'envoi. Son titre, « Publier » et la visibilité sont ceux de toute publication
  // (fr.ts, publish).
  publish: {
    piece: (price: string | null) => (price ? `Pièce essayée · ${price}` : "Pièce essayée"),
    ask: "Demander « Oui » ou « Non »",
    askWhich: "Demander laquelle",
    questionWhich: "Laquelle je prends ?",
    kept: (several: boolean) => `${BRAND} garde ${several ? "ces images" : "cette image"} tant que la publication existe.`,
    discardLine: "Votre texte sera effacé. L'image reste dans l'essayage.",
    imageUnknown: "Seule l'image d'un essai fait dans les dernières 24 heures peut être publiée. Refaites un essai, puis publiez-le.",
    /** Un premier envoi, resté sans réponse, était arrivé ; le texte ou la question ont changé depuis. */
    firstVersion: "Votre première version est déjà publiée",
  },
  // L'essai publié : l'image, l'avis demandé et ses réponses.
  post: {
    aiImage: "Image générée par IA",
    aiImages: "Images générées par IA",
    aiShort: "IA",
    sideBySide: (pieces: string) => `Images d'essayage, générées par IA : ${pieces}`,
    question: "Votre avis",
    yes: "Oui",
    no: "Non",
    share: (percent: string) => `${percent} %`,
    noAnswer: "Pas encore de réponse",
    answers: (count: number) => `${count} réponse${count > 1 ? "s" : ""}`,
    voteError: "Votre réponse n'a pas pu être enregistrée. Réessayez.",
  },
  // L'essai reçu ou envoyé, dans une conversation.
  message: {
    imageLabel: "Image d'essayage, générée par IA",
    label: (pieces: string) => `Essayage, image générée par IA : ${pieces}`,
    erased: "Image effacée après 30 jours",
    openPiece: (piece: string, shop: string | null) => `Voir ${piece}${shop ? ` chez ${shop}` : ""}`,
  },
  own: {
    switchTitle: "Photo",
    switchDetail: "Votre photo part chez FASHN",
    switchLabel: "Essayage virtuel : envoyer ma photo à FASHN",
    title: "Ma photo d'essayage",
    detail: "Sur cet iPhone seulement",
    remove: "Supprimer",
    confirmTitle: "Supprimer cette photo ?",
    confirmBody: "Elle quitte cet iPhone. Vous en choisirez une autre à votre prochain essai.",
    removed: "Photo supprimée",
    keptTitle: "Sur votre iPhone",
    kept: "Votre photo reste sur cet iPhone pour vos prochains essais : elle n'entre dans aucune sauvegarde. Vous la supprimez dans Réglages, à « Essayage virtuel » ; elle s'efface aussi quand vous vous déconnectez.",
  },
  photo: {
    title: "Votre photo",
    tipsTitle: "Pour un bon résultat",
    tips: ["Personne d'autre sur la photo", "En pied ou à mi-corps", "Une bonne lumière", "Des vêtements ajustés"],
    formats: "JPEG, PNG, WebP ou HEIC. Votre photo est convertie en JPEG sur votre appareil, sans ses métadonnées (dont la localisation), avant l'envoi.",
    choose: "Choisir une photo",
    chooseAnother: "Choisir une autre photo",
    preparing: "Préparation de la photo…",
    previewLabel: "La photo choisie",
    /** Au-dessus du bouton, dans l'app et sur le site : le toucher vaut confirmation. Les mots de l'avocat (30 décembre 2026),
     * sans la case à cocher depuis le 1er janvier 2027 (demande du fondateur). */
    attest: "En lançant l'essai, vous confirmez être la personne sur cette photo et avoir 18 ans ou plus.",
    launch: "Lancer l'essai",
    refusedFormat: "Format non accepté : choisissez une photo JPEG, PNG, WebP ou HEIC.",
    refusedTooLarge: (megabytes: number) => `Cette photo est trop lourde (${megabytes} Mo maximum). Choisissez-en une autre.`,
    refusedHeicBrowser: "Ce navigateur ne sait pas ouvrir les photos HEIC. Choisissez une photo JPEG ou PNG, ou ouvrez le site dans Safari.",
    refusedUnreadable: "Cette photo n'a pas pu être ouverte. Choisissez-en une autre.",
  },
  running: {
    title: "Création de votre essayage…",
    duration: "Environ 10 secondes.",
    keepOpen: "Gardez cette fenêtre ouverte : un essai interrompu peut tout de même être décompté.",
  },
  result: {
    title: "Votre essayage",
    imageLabel: "Image de votre essayage, générée par IA",
    aiNotice: "Image générée par IA. Ne la présentez jamais comme une vraie photo.",
    save: "Enregistrer l'image",
    report: "Signaler",
    another: "Essayer une autre photo",
    fileBase: `${APP_FILE_SLUG}-essayage`,
    imageError: "L'image n'a pas pu être affichée. Essayez une autre photo.",
  },
  remaining: {
    count: (free: number, bonus: number) => `Il vous reste ${free} essai${free > 1 ? "s" : ""}${bonus > 0 ? ` (+${bonus} offert${bonus > 1 ? "s" : ""})` : ""}`,
    backOn: (day: string) => `Vos essais reviennent le ${day}`,
    noneUndated: "Vous avez utilisé tous vos essais.",
  },
  report: {
    title: "Signaler ce résultat",
    question: "Qu'est-ce qui ne va pas ?",
    reasons: {
      inappropriate: "Image choquante ou inappropriée",
      wrong_piece: "Ce n'est pas la bonne pièce",
      poor_quality: "Résultat de mauvaise qualité",
      other: "Autre chose",
    },
    commentLabel: "Précisez si vous le souhaitez (facultatif)",
    commentCount: (count: number, max: number) => `${count} / ${max} caractères`,
    noImage: "Aucune image n'est envoyée avec votre signalement.",
    send: "Envoyer",
    sending: "Envoi…",
    cancel: "Annuler",
    thanks: "Merci, votre signalement a été envoyé.",
    error: "Le signalement n'a pas pu être envoyé. Réessayez.",
  },
  // Un message par code d'erreur du serveur (type TryonErrorCode, plus
  // « file_too_large », la limite générale des envois) : TypeScript refuse un
  // code oublié ou inconnu. Le quota épuisé a son propre texte, daté
  // (remaining.none).
  errors: {
    feature_disabled: "L'essayage virtuel n'est pas disponible.",
    tryon_age_required: "Indiquez d'abord votre date de naissance.",
    tryon_minor: "L'essayage virtuel est réservé aux personnes de 18 ans et plus.",
    tryon_age_already_set: "Votre statut d'âge est déjà enregistré.",
    tryon_birth_date_invalid: "Cette date n'est pas valide. Vérifiez-la, puis réessayez.",
    tryon_consent_required: "Acceptez d'abord le texte de consentement.",
    tryon_consent_outdated: "Le texte de consentement a changé : relisez-le et acceptez-le pour continuer.",
    tryon_attest_required: "Cet essai n'a pas pu être confirmé. Réessayez.",
    tryon_item_not_found: "Cette pièce est introuvable.",
    tryon_item_not_eligible: "Cette pièce ne peut pas être essayée : il lui faut une image et un lien d'achat.",
    tryon_photo_invalid: "Cette photo n'a pas pu être lue. Choisissez une photo JPEG, PNG ou WebP.",
    file_too_large: "Cette photo est trop lourde (10 Mo maximum). Choisissez-en une autre.",
    tryon_in_progress: "Un essai est déjà en cours. Patientez quelques secondes, puis réessayez.",
    tryon_rate_limited: "Vous avez lancé beaucoup d'essais en peu de temps. Réessayez un peu plus tard.",
    tryon_budget_reached: "Les essais sont momentanément indisponibles.",
    tryon_busy: "Le service d'essayage est très sollicité. Réessayez dans un instant.",
    tryon_provider_unavailable: "Le service d'essayage ne répond pas pour le moment. Réessayez plus tard : cet essai n'a pas été décompté.",
    tryon_timeout: "L'essai a pris trop de temps. Réessayez : il n'a pas été décompté.",
    tryon_pose_not_detected: "Votre silhouette n'a pas été reconnue sur cette photo. Essayez avec une autre, en suivant ces conseils :",
    tryon_moderation_blocked: "Cet essai a été refusé : certaines pièces, comme les maillots de bain ou la lingerie, ne peuvent pas être essayées. Choisissez une autre pièce ou une autre photo : cet essai n'a pas été décompté.",
    tryon_image_unreadable: "Une des images n'a pas pu être lue. Essayez avec une autre photo ou une autre pièce : cet essai n'a pas été décompté.",
    // « Avis » : l'envoi à un ami.
    tryon_share_unavailable: "L'envoi d'un essai à un ami n'est pas disponible.",
    tryon_image_unknown: "Seule l'image d'un essai fait dans les dernières 24 heures peut être envoyée. Refaites un essai, puis envoyez-le.",
    tryon_friends_only: "Un essai s'envoie à un ami, ou dans une conversation déjà ouverte.",
    // Garde-fou de l'essayage : pièce qui ne se porte pas sur le corps, refusée avant toute dépense.
    tryon_item_not_wearable:
      "L'essayage ne fonctionne que pour les vêtements : les chaussures, sacs, bijoux, montres, lunettes, chapeaux, ceintures et autres accessoires ne peuvent pas être essayés. Cet essai n'a pas été décompté.",
  } satisfies Record<TryonServerCode, string>,
  // Sans réponse lisible du serveur.
  fallback: {
    offline: "Vous semblez hors ligne. Vérifiez votre connexion internet, puis réessayez.",
    noAnswer: "Le serveur n'a pas répondu à temps. Un essai interrompu peut tout de même être décompté : vérifiez vos essais restants avant de réessayer.",
    generic: "Une erreur est survenue. Réessayez.",
  },
  settings: {
    title: "Essayage virtuel",
    body: "Vous avez accepté que vos photos soient envoyées à FASHN pour créer vos essayages.",
    withdraw: "Retirer mon accord",
    withdrawLabel: "Essayage virtuel : retirer mon accord",
    confirm: "Retirer votre accord ? Sans lui, aucun essai n'est possible ; il vous sera redemandé avant votre prochain essai.",
    confirmWithdraw: "Retirer",
    cancel: "Annuler",
    withdrawing: "Retrait…",
    withdrawn: "Accord retiré. Il vous sera redemandé avant votre prochain essai.",
    error: "Le retrait n'a pas pu être enregistré. Réessayez.",
    /** Demandé juste après le retrait, s'il reste de ces images (question exacte de l'avocat, 30 décembre 2026). */
    imagesTitle: "Effacer aussi vos images publiées ou envoyées ?",
    imagesBody: "Votre accord est retiré. Les publications et les messages avec ces images seront supprimés.",
    imagesErase: "Effacer",
    imagesErased: "Vos images d'essai sont effacées.",
    imagesError: "Des images n'ont pas pu être effacées.",
  },
} as const;

/** Forme du catalogue : celle du français, avec des textes libres. */
export type TryonCatalog = Widen<typeof tryonFr>;
