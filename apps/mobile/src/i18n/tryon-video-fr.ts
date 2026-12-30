// Essayage virtuel, mode « Vidéo » : ses propres textes (croquis du 30 décembre 2026, écrans « vcompte », « vfilme »,
// « vprise », « vattente », « clip »). Lus par tryonLiveText.video. L'anglais : tryon-video-en.ts, mêmes clés.
export const tryonVideoFr = {
  acceptAndFilm: "Accepter et filmer",
  acceptAndSend: "Accepter et envoyer",
  film: "Me filmer",
  /** La caméra allumée, avant le minuteur. */
  ready: {
    shoot: "Filmer 10 secondes",
    guidance: "Posez l'iPhone debout, à hauteur de taille, puis reculez : on doit vous voir en entier.",
    toBack: "Caméra arrière",
    toFront: "Caméra avant",
    review: "Revoir la vidéo",
    busy: (piece: string) => `Une autre vidéo se prépare : ${piece}. Vous pourrez filmer dès qu'elle sera prête.`,
  },
  /** Le minuteur et la prise. */
  shoot: {
    stepBack: "Posez l'iPhone et reculez",
    turn: "Tournez-vous",
    finish: "Terminer",
    /** Lus par VoiceOver. */
    spokenStart: "Vous avez 5 secondes pour vous placer.",
    spokenRolling: "Ça filme, 10 secondes. Tournez-vous.",
    spokenHalf: "Encore 5 secondes.",
    spokenTaken: "Votre prise est prête à revoir.",
  },
  take: {
    use: "Essayer sur cette vidéo",
    again: "Refaire",
    label: "Votre prise, en boucle",
    leaveTitle: "Quitter sans essayer ?",
    leaveBody: "Votre prise s'efface de l'iPhone.",
  },
  /** Pourquoi la prise n'a pas eu lieu. */
  missed: {
    interrupted: "La prise s'est arrêtée quand vous avez quitté l'app. Rien n'a été envoyé.",
    /** Écrits dans la glace, à la place de l'image. */
    cameraTitle: "L'appareil photo ne répond pas",
    camera: "Fermez les autres apps qui s'en servent, puis réessayez.",
    failed: "La prise n'a pas pu se faire. Rien n'a été envoyé : filmez-vous à nouveau.",
    storage: "L'iPhone n'a plus assez de place pour filmer. Libérez de l'espace, puis réessayez.",
    gone: "Votre prise n'est plus sur l'iPhone. Filmez-vous à nouveau.",
  },
  sending: "Votre vidéo part. Gardez l'app ouverte un instant.",
  /** Déjà faite, redemandée au prestataire à la réouverture de la cabine. */
  coming: "Votre vidéo arrive.",
  waiting: "Votre vidéo se prépare. Vous pouvez continuer dans l'app, elle vous attendra ici.",
  /** Toujours visible sur la vidéo produite. */
  madeByAi: "Vidéo générée par IA",
  result: {
    label: "Votre vidéo d'essayage, générée par IA",
    before: "Votre prise, avant l'essayage",
    seeBefore: "Voir la prise d'avant",
    again: "Nouvelle vidéo",
    /** Avant une nouvelle, quand celle-ci n'est pas enregistrée. */
    replaceTitle: "Remplacer cette vidéo ?",
    replaceBody: "Elle n'est pas dans vos Photos : la nouvelle prendra sa place.",
    replace: "Remplacer",
    removeTitle: "Supprimer cette vidéo ?",
  },
  /** Message court, quand la vidéo finit pendant qu'on est ailleurs. */
  news: {
    ready: (piece: string) => `Vidéo prête. Pour la voir, touchez « Essayer » sur cette pièce : ${piece}`,
    failed: (piece: string) => `La vidéo n'a pas abouti : ${piece}`,
  },
  failed: {
    notCounted: "Cette vidéo n'a pas été comptée.",
    cut: "L'envoi s'est interrompu. Cet essai peut tout de même être compté : regardez ce qu'il vous reste avant de recommencer.",
    storageTitle: "Plus de place sur l'iPhone",
    storage: "Votre vidéo est prête et n'est pas perdue. Libérez de la place, puis réessayez.",
    resendTitle: "Renvoyer la vidéo ?",
    resendBody: "Le premier envoi est peut-être arrivé. Si c'est le cas, il compte, et celui-ci utilisera une autre vidéo.",
    resend: "Renvoyer",
  },
} as const;
