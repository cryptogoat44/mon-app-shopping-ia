// Tous les textes de l'interface. Aucun texte en dur dans les composants.
// Vouvoiement, phrases courtes, verbes d'action. Voir la section 6 du brief
// pour les règles complètes.

import { APP_FILE_SLUG, APP_NAME_DISPLAY as BRAND } from "../constants/brand";

// Les deux cases facultatives sur les statistiques (point 13 de l'avocat, 30 décembre 2026) : MOT POUR MOT son texte, le
// même partout où l'accord se donne (inscription, message discret, Réglages). Changer un mot ici demande une nouvelle
// version dans CONSENT_VERSIONS (paquet partagé).
const USAGE_STATS_CONSENT = `Facultatif : partager des statistiques d'usage pour améliorer ${BRAND}. Notre prestataire PostHog les reçoit. Vous pouvez retirer votre accord à tout moment dans Réglages.`;
const PIECE_TRENDS_CONSENT = `Facultatif : nous aider à savoir quelles pièces plaisent. Quand vous cherchez une pièce, ouvrez une boutique, ajoutez ou retirez une Envie, ou signalez un achat, ${BRAND} note le jour, l'action, la pièce, sa marque, sa catégorie, son prix et le pays réglé sur votre téléphone. Pour une recherche, c'est la première pièce proposée. Ces informations sont rattachées à votre compte. Jamais vos photos, vos mots, la boutique ni l'heure. Le détail est effacé après 3 mois, ou dès que vous retirez votre accord dans Réglages. Les tendances par mois, sans lien avec un compte, sont conservées.`;

export const fr = {
  common: {
    back: "Retour",
    cancel: "Annuler",
    close: "Fermer",
    retry: "Réessayer",
    moreOptions: "Plus d'options",
    /** Au bout d'une note courte : ouvre la feuille du texte complet (components/text-sheet.tsx, version 6). */
    learnMore: "En savoir plus",
    /** Une action d'un sous-menu, lue par VoiceOver (« Signaler : Spam ») : charte d'homogénéité, R4. */
    menuPath: (menu: string, action: string) => `${menu} : ${action}`,
    viewProfile: (name: string) => `Voir le profil de ${name}`,
    // Glossaire (R30, charte du 16 décembre 2026) : « …. Réessayez. », jamais « , réessayez » ni « Erreur inconnue ».
    genericError: "Une erreur est survenue. Réessayez.",
    unknownServerError: "Le serveur n'a pas répondu comme prévu. Réessayez.",
    /** Texte cité (ex. ce que la personne cherche), avec les guillemets de la langue. */
    quoted: (text: string) => `« ${text} »`,
    photoUnavailable: "Cette photo n'a pas pu être récupérée. Si elle est stockée sur iCloud, vérifiez votre connexion, puis réessayez.",
    offline: "Vous semblez hors ligne. Vérifiez votre connexion internet, puis réessayez.",
    // Build 11 (croquis 35, erreurs : « dire, garder, proposer ») : une seule façon de dire un serveur lent, en panne, ou
    // une session finie (lib/load-error.ts, errorMessage) ; jamais « Jeton… » ni « Requête invalide. ».
    slow: `${BRAND} met du temps à répondre. Réessayez.`,
    serverDown: `${BRAND} ne répond pas pour le moment. Réessayez dans un instant.`,
    sessionEnded: "Votre session a pris fin. Reconnectez-vous.",
    // La suite d'une liste qui n'a pas pu venir (build 11, erreurs, point 9) : jamais une liste qui s'arrête sans un mot.
    loadMoreError: "La suite n'a pas pu être chargée. Réessayez.",
    // Analyse VoiceOver du 16 décembre 2026 : ce que VoiceOver dit des silhouettes grises d'un chargement (components/skeleton.tsx).
    loading: "Chargement…",
    /** Lot 5, partie B : image copiée retirée par la modération. */
    imageUnavailable: "Image indisponible",
    // Image d'une pièce en plein écran (retours du build 2) : envie, Vault, grande carte d'un résultat.
    imageViewer: {
      // Indice lu par VoiceOver sur l'image d'une fiche (iPhone et site).
      openHint: "Ouvre l'image en grand",
      viewerLabel: "Image de la pièce en grand. Balayez vers le haut ou le bas pour zoomer.",
      viewerLabelWeb: "Image de la pièce en grand. Utilisez les boutons pour zoomer.",
      zoomValue: (percent: number) => `Zoom ${percent} %`,
      zoomIn: "Zoomer",
      zoomOut: "Dézoomer",
    },
    // Zoom à deux doigts sur place (retours du build 3) : pastille montrée la toute première fois seulement, sur iPhone.
    zoomHint: "Pincez pour zoomer",
    // Croquis 41 « Annuler plutôt que confirmer » (validé par le fondateur le 16 décembre 2026) : le bouton du message
    // court après un retrait qui se défait (lib/undo-removal.ts).
    undo: "Annuler",
    undoHint: "Remet ce qui vient d'être retiré.",
  },
  // La bande de rechargement (26 décembre 2026, components/refresh-band.tsx) : ce qu'elle dit pendant qu'on tire, pendant le travail, à la fin.
  refresh: {
    pull: "Tirez pour actualiser",
    busy: "Actualisation…",
    upToDate: "Vous êtes à jour",
    fresh: (count: number) => (count === 1 ? "1 nouvelle publication" : `${count} nouvelles publications`),
  },
  tabs: {
    feed: "Fil",
    profile: "Profil",
    unread: (label: string, n: number) => `${label}, ${n} non lue${n > 1 ? "s" : ""}`,
  },
  preferences: {
    language: "Langue",
    languageNames: { fr: "Français", en: "English" },
    appearance: "Apparence",
    themeNames: { system: "Système", light: "Clair", dark: "Sombre" },
    appearanceHint: "« Système » suit le réglage de votre appareil.",
  },
  welcome: {
    explain: `Ajoutez une vidéo ou une photo. ${BRAND} retrouve la pièce et vous dit où l'acheter.`,
    // Build 11 (croquis 16 « Premier écran », validé par le fondateur le 14 décembre 2026) : les deux entrées en
    // toutes lettres, et « Aide » (l'adresse de contact n'est plus écrite sur cet écran).
    cta: "Créer un compte",
    login: "J'ai déjà un compte",
    help: "Aide",
    // Version 6 : un mot au pied de l'écran ; VoiceOver lit « Conditions d'utilisation ».
    terms: "Conditions",
    privacy: "Confidentialité",
  },
  vaultLabels: {
    categories: {
      clothing: "Vêtements",
      watches: "Montres",
      accessories: "Accessoires",
      shoes: "Chaussures",
      bags: "Sacs",
      home: "Maison",
      other: "Autre",
    },
    privacy: { public: "Public", followers: "Abonnés", private: "Privé" },
  },
  post: {
    photoBy: (name: string) => `Photo publiée par ${name}`,
    like: "Aimer",
    unlike: "Je n'aime plus",
    share: "Partager",
    viewPieceAt: (piece: string, merchant: string) => `Voir ${piece} chez ${merchant}`,
    shareMessage: (name: string, caption: string | null) => `${name} sur ${BRAND}${caption ? ` : « ${caption} »` : ""}`,
    // Lot 5 : publication « envie » (jamais un achat).
    wishLabel: "Envie",
    wishBy: (name: string) => `Envie de ${name}`,
  },
  crop: {
    label: "Zone analysée",
    // Lot entourer la pièce : sans tracer (VoiceOver, motricité), le bouton choisit l'image entière.
    hint: (instruction: string, button: string) => `${instruction}, ou touchez « ${button} ».`,
    value: (width: number, height: number) => `${width} % de la largeur, ${height} % de la hauteur`,
    none: "Pièce pas encore entourée",
    whole: "Toute l'image",
  },
  peopleSearch: {
    label: "Rechercher un profil",
    empty: "Aucun profil trouvé",
    error: "La recherche a échoué. Réessayez.",
    following: "Suivi",
    // Build 11 (croquis « Rechercher un profil, sur place », validé le 14 décembre 2026) : la pastille du Fil s'ouvre
    // sur place ; « Récents » : les profils ouverts depuis la recherche, gardés sur ce téléphone seulement.
    recentTitle: "Récents",
    recentClearAll: "Tout effacer",
    recentClearAllLabel: "Effacer tous les profils récents",
    recentClearConfirm: "Effacer les profils récents ?",
    recentClearCta: "Effacer",
    recentRemove: (name: string) => `Retirer ${name} des récents`,
    recentRemoveAction: "Retirer des récents",
  },
  completeProfile: {
    title: "Dernière étape",
    subtitle: "Choisissez comment on vous reconnaît sur l'app.",
    // Croquis 31 (validé par le fondateur le 16 décembre 2026) : le nom d'utilisateur est proposé à partir de l'e-mail.
    suggested: "On vous propose un nom d'utilisateur ; vous pouvez le changer.",
    continue: "Continuer",
    // La règle dès le départ, sous le champ, plutôt qu'après un échec (analyse « premier lancement » du 16 décembre 2026).
    usernameHint: "3 à 20 caractères : lettres minuscules, chiffres et tiret bas (_). Visible par tous.",
    // Un partage (vidéo, photo, lien) attend l'inscription : on le rappelle ici (analyse « premier lancement »).
    sharedWaiting: "Ce que vous avez partagé vous attend : il s'ouvrira juste après.",
  },
  merchant: {
    viewAt: (merchant: string | null) => (merchant ? `Voir chez ${merchant}` : "Voir la boutique"),
  },
  spotter: {
    title: "Spotter",
    close: "Fermer",
    lead: "Retrouvez une pièce vue dans une vidéo ou une photo.",
    paste: "Coller",
    pasteEmpty: "Le presse-papiers ne contient pas de lien.",
    pasteDenied: "Collez le lien directement dans le champ.",
    clearLink: "Effacer le lien",
    preparing: "Préparation…",
    addVideo: "Ajouter une vidéo",
    addPhoto: "Ajouter une photo",
    otherVideo: "Choisir une autre vidéo",
    latestVideo: "Votre dernière vidéo",
    latestVideoAsk: "Proposer automatiquement ma dernière vidéo ?",
    latestVideoAskBody:
      `${BRAND} peut afficher ici la dernière vidéo de votre galerie, pour y choisir le moment de la pièce. iOS vous demandera alors l'accès à vos photos. La vidéo reste sur votre iPhone : seule l'image que vous choisissez en part, quand vous touchez « Spotter cette pièce ».`,
    latestVideoYes: "Oui, me la proposer",
    latestVideoNo: "Non merci",
    latestVideoAskNote: "Votre réponse ne change rien d'autre : « Vidéo » reste disponible. Modifiable à tout moment dans Réglages.",
    latestVideoNoAccess:
      `Sans l'accès complet à vos photos, ${BRAND} ne peut pas repérer votre dernière vidéo : choisissez-la avec « Vidéo ». L'accès se modifie dans les Réglages de l'iPhone.`,
    latestVideoEmpty: "Aucune vidéo dans votre galerie pour l'instant : la plus récente apparaîtra ici.",
    latestVideoChoiceFailed: "Votre réponse n'a pas pu être enregistrée. Réessayez.",
    // Croquis 32 « Vos dernières captures » (validé par le fondateur le 16 décembre 2026) : app iPhone, sur accord.
    screenshotsAsk: "Vos dernières captures, ici ?",
    screenshotsAskBody: `${BRAND} affiche vos 10 dernières captures d'écran. Elles restent sur votre iPhone tant que vous n'en choisissez pas une.`,
    screenshotsShow: "Afficher",
    screenshotsLater: "Plus tard",
    screenshotsTitle: "Vos dernières captures",
    // Lu par VoiceOver sur chaque vignette : « Capture d'écran 1 sur 10, à l'instant ».
    screenshotLabel: (position: number, total: number, justNow: boolean) => `Capture d'écran ${position} sur ${total}${justNow ? ", à l'instant" : ""}`,
    screenshotHint: "Ouvre l'écran pour entourer la pièce.",
    screenshotJustNow: "À l'instant",
    screenshotsNoAccess:
      `Sans l'accès complet à vos photos, ${BRAND} ne peut pas afficher vos captures : choisissez-les avec « Photo ». L'accès se modifie dans les Réglages de l'iPhone.`,
    screenshotsEmpty: "Aucune capture d'écran récente sur cet iPhone : la prochaine apparaîtra ici.",
    screenshotUnavailable: "Cette capture n'a pas pu être ouverte. Réessayez, ou choisissez-la avec « Photo ».",
    // Retours du fondateur sur le build 11 (16 décembre 2026, point 1) : retirer une capture de la rangée (appui long),
    // ou la rangée entière (« ••• »). Rien n'est supprimé de la photothèque.
    screenshotsOptions: "Options de vos dernières captures",
    screenshotsMenuNote: "Rien n'est supprimé de vos photos. Pour réafficher la rangée : Réglages, puis Votre galerie.",
    screenshotsShowHidden: "Réafficher les captures masquées",
    screenshotsHideRow: "Ne plus afficher",
    screenshotHide: "Masquer cette capture",
    screenshotHideNote: "Masquée sur cet iPhone seulement : elle reste dans vos photos.",
    // Croquis 52 « Les plus spottées cette semaine » (validé par le fondateur le 16 décembre 2026) : les pièces
    // confirmées par la communauté, sans aucun nom de membre ; « 128 fois » = 128 membres.
    mostSpottedTitle: "Les plus spottées cette semaine",
    mostSpottedTimes: (count: number) => `${count.toLocaleString("fr-FR")} fois`,
    // Lu par VoiceOver sur chaque pièce : « Mini sac noir, 375 €, spottée 128 fois cette semaine ».
    mostSpottedLabel: (name: string, price: string | null, count: number) => [name, price, `spottée ${count.toLocaleString("fr-FR")} fois cette semaine`].filter(Boolean).join(", "),
    mostSpottedHint: "Ouvre la pièce et ses boutiques, sans nouvelle recherche.",
    recentlySpotted: "Récemment spottées",
    detected: {
      tiktok: "Vidéo TikTok reconnue",
      instagram: "Publication Instagram reconnue",
      pinterest: "Épingle Pinterest reconnue",
    },
    platformName: { tiktok: "TikTok", instagram: "Instagram", pinterest: "Pinterest" },
    notALink: "Ce texte n'est pas un lien. Dans TikTok, Instagram ou Pinterest, touchez « Partager » puis « Copier le lien », et collez-le ici.",
    notAVideo: {
      tiktok: "Ce lien mène à un profil ou à une page TikTok, pas à une vidéo. Ouvrez la vidéo, touchez « Partager » puis « Copier le lien ».",
      instagram: "Ce lien mène à un profil ou à une page Instagram, pas à une publication. Ouvrez la publication ou le reel, touchez « Partager » puis « Copier le lien ».",
      pinterest: "Ce lien mène à un tableau ou à une page Pinterest, pas à une épingle. Ouvrez l'épingle, touchez « Partager » puis « Copier le lien ».",
    },
    unsupportedLink:
      `Ce lien n'est pas pris en charge. ${BRAND} reconnaît les liens TikTok, Instagram et Pinterest ; pour tout autre site, importez une capture d'écran.`,
    prepareError: "La préparation a échoué. Vérifiez votre connexion, puis réessayez.",
    networkError: "Connexion impossible. Vérifiez votre connexion internet, puis réessayez.",
    serverError: `${BRAND} ne répond pas pour le moment. Réessayez dans une minute.`,
    // Retours du build 2 : la carte « Votre dernière vidéo » repliée sur une ligne.
    latestVideoExpand: "Rechercher dans cette vidéo",
    // Retours du build 3, point 3 : la carte se réduit en une ligne fine au lieu de disparaître
    // (plus de croix ; seul Réglages éteint la proposition).
    latestVideoReduce: "Réduire la carte « Votre dernière vidéo »",
    latestVideoReveal: "Affiche la carte en entier",
    latestVideoShow: "Rouvrir",
    // Lot « fidélité aux maquettes » : libellés visibles courts des tuiles (la phrase entière reste lue par VoiceOver).
    tileVideo: "Vidéo",
    tilePhoto: "Photo",
    tileCamera: "Appareil photo",
    // Lot « simplicité » : « Coller » a rendu un texte vide sur iPhone (« Autoriser » n'a pas été touché).
    pasteRefused: "Touchez Coller puis Autoriser, ou collez le lien dans le champ.",
  },
  // Lot 4 : choix d'une image dans une vidéo importée (la vidéo reste sur l'appareil).
  video: {
    title: "Choisissez l'image",
    caption: "Faites glisser le curseur jusqu'au moment où la pièce est bien visible.",
    privacy: "La vidéo reste sur votre appareil : seule l'image choisie est envoyée.",
    scrubber: "Moment de la vidéo",
    position: (current: string, total: string) => `${current} sur ${total}`,
    frameLabel: (time: string) => `Image de la vidéo à ${time}`,
    stepBack: "Reculer d'un dixième de seconde",
    stepForward: "Avancer d'un dixième de seconde",
    stepBackShort: "− 0,1 s",
    stepForwardShort: "+ 0,1 s",
    /** Séparateur des dixièmes de seconde (« 0:06,2 »). */
    decimalSeparator: ",",
    use: "Utiliser cette image",
    using: "Préparation de l'image…",
    another: "Choisir une autre vidéo",
    frameError: "Cette image n'a pas pu être extraite. Réessayez, ou choisissez un autre moment.",
    loadError: "La vidéo n'a pas pu être préparée. Réessayez, ou choisissez une autre vidéo.",
    tooLong: (duration: string) => `Cette vidéo dure ${duration} : choisissez une vidéo de 60 secondes au plus, ou raccourcissez-la d'abord.`,
    tooLarge: (megabytes: number) => `Cette vidéo pèse ${megabytes} Mo : 100 Mo au plus. Raccourcissez-la, ou ajoutez plutôt une capture d'écran du bon moment.`,
    unreadable: "Cette vidéo n'a pas pu être lue. Essayez une autre vidéo, ou ajoutez plutôt une capture d'écran du bon moment.",
    unavailable: "Cette vidéo n'a pas pu être récupérée. Si elle est stockée sur iCloud, vérifiez votre connexion, puis réessayez.",
    unreadableWeb:
      "Ce navigateur ne sait pas lire cette vidéo (les vidéos HEVC des iPhone, par exemple, ne s'ouvrent pas partout). Essayez avec Safari, ou ajoutez plutôt une capture d'écran du bon moment.",
  },
  // Analyse automatique d'une vidéo (lot 4, temps 1 bis) : RETIRÉE de l'app par décision du fondateur du 16 décembre
  // 2026, au soir (le membre choisit toujours le moment lui-même, puis entoure la pièce). Plus rien n'est affiché d'ici :
  // le titre et le texte de l'accord restent mot pour mot, comme trace de ce que les membres ont accepté sous la version
  // « analyse-video-ia-2026-11-15 » (accords déjà enregistrés, export des données, relecture de l'avocat).
  videoAuto: {
    consentTitle: "Analyse automatique de la vidéo",
    // Texte commun aux deux écrans d'accord (vidéo du téléphone, lien TikTok
    // ou Instagram), version « analyse-video-ia-2026-11-15 » : à changer avec
    // CONSENT_VERSIONS.analyse_video_ia (shared-types), jamais seul.
    consentBody: [
      `Pour trouver la pièce à votre place, ${BRAND} envoie quelques images réduites de la vidéo et votre description à un prestataire d'intelligence artificielle, Anthropic, situé aux États-Unis.`,
      "Vidéo de votre téléphone : 12 images au plus, extraites sur votre appareil. La vidéo entière ne quitte jamais votre appareil.",
      `Lien TikTok ou Instagram : le service vidéo de ${BRAND} récupère la vidéo publique de ce lien le temps de l'analyse, sans la conserver, et en tire 16 images au plus.`,
      `Ces images servent uniquement à repérer la pièce. ${BRAND} ne les conserve pas ; Anthropic ne peut pas s'en servir pour entraîner ses modèles et les supprime automatiquement, sous 30 jours au plus (exceptions décrites dans la politique de confidentialité).`,
      "Vous pouvez retirer votre accord à tout moment dans Réglages.",
    ],
  },
  // Parcours unique (lot 4 ter) : après le choix d'une vidéo ou d'une photo.
  launch: {
    title: "Que cherchez-vous ?",
    placeholder: "ex. veste en daim marron, sac noir",
    // La carte « Votre dernière vidéo » (décision du fondateur du 16 décembre 2026, au soir) : ouvre le choix du moment.
    chooseImage: "Choisir l'image",
    // Photo (petit lot 2, décision du fondateur du 2026-10-27).
    photoLabel: "Quelle pièce ? (facultatif)",
    photoPlaceholder: "ex. la veste en cuir noir",
    // Texte du document pour l'avocat (2026-11-05, point 4.1), vrai interrupteurs coupés comme allumés.
    photoWordsNote:
      "Vos mots servent seulement à trier les propositions : ils ne partent pas avec l'image vers la recherche. Ils ne sont envoyés à un moteur de recherche que si vous lancez vous-même une recherche avec vos mots.",
    // Moment d'un lien vidéo analysé : la description (décision du fondateur
    // du 17 novembre 2026, recherche automatique quand rien n'a de prix).
    linkWordsNote:
      "Votre description trie les propositions : elle ne part pas avec l'image vers la recherche. Si aucune proposition n'affiche de prix, elle est envoyée à Google Shopping par notre prestataire SerpApi pour trouver des boutiques, sans votre nom ni votre e-mail.",
    // Montré tant que la pièce n'est pas entourée (rien de tracé, ou toute
    // l'image), avec ou sans mots (lots « premier essai » et « entourer la pièce »).
    frameHint: `Entourez la pièce seule, sans visage ni texte autour : ${BRAND} la retrouvera plus facilement.`,
    // Croquis 48 « Un seul écran, un seul verbe » (validé par le fondateur le 16 décembre 2026) : LE bouton principal
    // de toute recherche de pièce — photo, capture, vidéo de la galerie (analysée ou non), lecteur, « Entourer à nouveau ».
    // Remplace « Chercher cette pièce », « Lancer » et « Lancer l'identification » (glossaire R30 : le verbe de marque).
    searchPiece: "Spotter cette pièce",
    // Retours du build 4 (29 novembre 2026) : zone manifestement large (deux pièces peut-être) — un conseil sous l'image, jamais un blocage.
    wideZoneHint: "Zone large : entourez seulement la pièce, le résultat sera plus juste.",
    // Retours du build 4, lot 7A (préciser la pièce par écrit) : zone large, la question au-dessus du champ ;
    // sinon un petit lien qui ouvre le champ. La note quand les mots peuvent partir vers les boutiques (interrupteur du serveur).
    wordsWideQuestion: "Plusieurs pièces dans la zone ? Précisez laquelle.",
    photoWordsExample: "ex. le pantalon rose",
    photoWordsShopNote:
      "Vos mots trient les propositions : ils ne partent pas avec l'image vers la recherche. Si aucune proposition ne nomme la pièce, ils peuvent être envoyés à Google Shopping par notre prestataire SerpApi pour chercher la pièce, sans votre nom ni votre e-mail.",
    // Retours du build 4, lot 7B (précision par écrit avec l'IA, deux interrupteurs du serveur) : la note sous le champ,
    // et l'accord demandé une fois sous le champ quand des mots sont écrits. TEXTES PROVISOIRES, à faire valider par la juriste.
    photoWordsAiNote:
      "Vos mots et la zone entourée sont analysés par une IA (Anthropic) pour isoler la pièce, si vous l'avez accepté ; sinon, ils servent seulement à trier les propositions.",
    namedPieceConsent:
      `Pour isoler la pièce que vous nommez, l'image entourée et vos mots sont analysés par une IA (Anthropic, États-Unis). Rien n'est conservé par ${BRAND}.`,
    namedPieceAccept: "Accepter",
    namedPieceDecline: "Non merci",
    // Lot 7B, corrections : la note quand le serveur annonce les deux (IA et boutiques). TEXTE PROVISOIRE, à faire valider.
    photoWordsAiShopNote:
      "Vos mots et la zone entourée sont analysés par une IA (Anthropic) pour isoler la pièce, si vous l'avez accepté. Si aucune proposition ne nomme la pièce, vos mots peuvent être envoyés à Google Shopping par notre prestataire SerpApi pour chercher la pièce, sans votre nom ni votre e-mail.",
    // Retours du build 5 (« préciser » toujours visible) : sous la question, ce qui arrive sans précision ; le texte gris du champ.
    wordsRisk: "Sans précision, la recherche peut se tromper de pièce.",
    // La pièce écrite, montrée avant la recherche (30 décembre 2026) : à la place de la ligne ci-dessus, une ligne au plus.
    namedPieceStatus: {
      searching: "On cherche la pièce dans l'image…",
      found: "C'est cette pièce qui sera recherchée.",
      missing: "Pièce non repérée : on cherche dans toute la zone.",
    },
    photoWordsOptional: "Facultatif · ex. le pantalon rose",
  },
  // Site (lot 4 ter) : un onglet resté ouvert propose la version en ligne.
  siteVersion: {
    available: "Nouvelle version disponible.",
    reload: "Recharger",
  },
  // Lien collé (lot 4 ter) : une vidéo ne se lit pas depuis un lien, et son
  // image de couverture n'est jamais demandée.
  linkNotice: {
    title: "Une vidéo ne se lit pas depuis un lien",
    body: (how: string) =>
      `${BRAND} ne peut pas lire la vidéo à partir de son lien. Enregistrez votre écran pendant qu'elle passe (${how}), puis ajoutez cet enregistrement.`,
    how: {
      ios: "sur iPhone, depuis le Centre de contrôle",
      android: "sur Android, depuis les Réglages rapides",
      computer: "sur Mac : Cmd + Maj + 5 ; sur PC : Outil Capture d'écran",
    },
    addVideo: "Ajouter une vidéo",
  },
  // Lot « partager vers Spotto » : ce que la feuille de partage d'iOS remet à
  // Spotto. Textes à valider par le fondateur.
  share: {
    // Analyse « premier lancement » (16 décembre 2026) : dit aussi à qui n'a pas encore de compte.
    signInFirst: "Créez un compte ou connectez-vous : ce que vous avez partagé s'ouvrira ensuite dans Spotter.",
    // Partage reçu pendant une recherche, une saisie ou une page à part : on
    // ne quitte pas l'écran, et rien ne s'ouvre tout seul ensuite ; l'onglet
    // Spotter porte une pastille en attendant (à valider).
    waiting: "Votre partage vous attend dans Spotter.",
    // VoiceOver : onglet Spotter marqué de cette pastille (à valider).
    tabWaiting: (label: string) => `${label}, un partage vous attend`,
    several: `${BRAND} ouvre un seul élément à la fois : partagez une seule photo ou une seule vidéo.`,
    unsupported: `${BRAND} ne peut pas ouvrir ce contenu. Partagez un lien TikTok, Instagram ou Pinterest, une capture d'écran, une photo ou une vidéo.`,
    unreadable: "Ce que vous avez partagé n'a pas pu être ouvert. Réessayez, ou ajoutez la photo ou la vidéo ci-dessous.",
    imageUnreadable: (button: string) => `Cette image n'a pas pu être ouverte. Réessayez, ou ajoutez-la avec « ${button} ».`,
    // Build 9 (lot 7a) : la capture de la recherche d'image d'iOS est introuvable (effacée entre-temps).
    captureGone: "Cette capture n'est plus disponible. Refaites la recherche d'image.",
    // Dit par VoiceOver pendant que Spotter, invisible, laisse s'ouvrir ce qui a été partagé (analyse VoiceOver du
    // 16 décembre 2026).
    opening: "Ouverture de votre partage…",
  },
  // Lot « premier essai » : le bon geste (la capture d'écran d'abord),
  // « Comment ça marche », les Envies après « Garder », la boutique à
  // l'étranger et l'inscription. Textes à valider par le fondateur. Espaces
  // insécables avant « : » et « ? », dans « … » et avant « s » : jamais de
  // ponctuation seule en début de ligne.
  firstTry: {
    linkHelp: {
      title: "Le plus simple : une capture d'écran",
      lead: `${BRAND} ne peut pas lire une vidéo à partir de son lien. Montrez-lui plutôt la pièce :`,
      // Dernière étape, après les trois premières de preview.captureSteps.
      lastStep: (button: string) => `Revenez ici et touchez « ${button} ».`,
      addScreenshot: "Ajouter une capture d'écran",
      recording: (how: string) => `Vous préférez la vidéo ? Enregistrez votre écran pendant qu'elle passe (${how}), puis ajoutez l'enregistrement.`,
    },
    howItWorks: {
      title: "Comment ça marche",
      steps: (addPhoto: string) => [
        "Mettez la vidéo en pause quand la pièce est bien visible, et faites une capture d'écran",
        `Ajoutez-la avec « ${addPhoto} », puis entourez la pièce`,
        `${BRAND} vous montre où l'acheter, en 10 à 20 secondes`,
      ],
    },
    kept: "Ajoutée à vos Envies",
    viewWishlist: "Voir mes Envies",
    foreignShop: "Boutique à l'étranger",
    signUp: {
      passwordHint: "Au moins 8 caractères",
      missing: (items: string) => `Pour continuer, il reste à ${items}.`,
      missingItem: {
        email: "indiquer votre e-mail",
        password: "choisir un mot de passe",
        age: "certifier votre âge",
        consent: "accepter les conditions",
        // « Dernière étape » (complete-profile) : ce qui manque se dit aussi sous « Continuer » (R28).
        username: "choisir un nom d'utilisateur",
        displayName: "indiquer un nom affiché",
      },
      // Fin d'une liste : « a, b et c ».
      lastItem: (items: string, last: string) => `${items} et ${last}`,
      readTerms: "Lire les conditions",
      readPrivacy: "Lire la politique",
      notReceived: "Rien reçu après quelques minutes ? Vérifiez les courriers indésirables, puis renvoyez l'e-mail.",
      resend: "Renvoyer l'e-mail",
      resending: "Envoi…",
      resendIn: (seconds: number) => `Renvoyer l'e-mail dans ${seconds} s`,
      resent: "E-mail renvoyé. Pensez à regarder aussi dans les courriers indésirables.",
    },
    // Parcours 3 (décision A1 du fondateur) : « Garder » allume l'alerte de
    // baisse de prix de la pièce ; la baisse se voit dans les Envies, même
    // interrupteur « Alertes prix et stock » coupé.
    keptWithAlert: "Ajoutée à vos Envies. Si son prix baisse, vous le verrez dans vos Envies.",
    // Retour du fondateur sur le build 13 (26 décembre 2026) : l'alerte se règle depuis les résultats ; une fois un prix à
    // soi choisi, la ligne le dit.
    keptWithAlertBelow: (price: string) => `Ajoutée à vos Envies. Alerte si le prix passe sous ${price}.`,
    editAlert: "Régler l'alerte",
    turnOffAlert: "Désactiver l'alerte",
    alertTurnedOff: "Alerte désactivée",
  },
  // Mission « liens vidéo » : la vidéo TikTok ou Instagram, partagée ou
  // collée, s'ouvre dans son lecteur officiel (app iPhone) ; « Spotter ce
  // moment » prend l'instantané de ce que la vue montre. Sur le site, ou
  // lecteur coupé : l'écran « Spottez cette vidéo ». TEXTES À VALIDER PAR LE
  // FONDATEUR. Espaces insécables avant « : » et « ? », et dans « … ».
  player: {
    linkLabel: "Lien TikTok ou Instagram",
    linkHintWeb: "Les pièces déjà repérées dans cette vidéo s'affichent ici, avec la marche à suivre.",
    open: "Ouvrir la vidéo",
    // Build 10 (textes FR + EN) : une publication de photos, ou une publication Instagram.
    openPost: "Ouvrir la publication",
    frameTitle: (platform: string) => `Vidéo ${platform}`,
    videoBy: (platform: string, handle: string) => `Vidéo ${platform} de @${handle}`,
    spot: "Spotter ce moment",
    privacy: (platform: string) => `Vidéo lue par ${platform}, sans téléchargement. Seule l'image de ce moment est envoyée, puis effacée de votre iPhone.`,
    tapToPlay: "Touchez la vidéo pour la lancer.",
    leaveLink: (platform: string) => `Ce lien s'ouvre dans ${platform}.`,
    openIn: (platform: string) => `Ouvrir dans ${platform}`,
    reloaded: "Le lecteur a redémarré : retrouvez le bon moment.",
    gate: {
      body: (platform: string) => `Cette vidéo est lue par ${platform}, qui peut utiliser ses propres traceurs.`,
      play: "Lire la vidéo ici",
      refuse: "Non merci",
    },
    howItWorksSteps: (spot: string) => [
      `Partagez la vidéo TikTok ou Instagram vers ${BRAND}, ou collez son lien.`,
      `Mettez-la en pause sur la pièce, puis entourez la pièce (touchez d'abord « ${spot} » si l'app vous le propose ; si la vidéo ne peut pas être lue ici, ${BRAND} vous propose un autre moyen).`,
      `${BRAND} vous montre où l'acheter, en 10 à 20 secondes.`,
    ],
    linkNotice: {
      title: `Ce lien peut s'ouvrir dans ${BRAND}`,
      body: `Ouvrez-le ici : ${BRAND} vous aide à trouver la pièce de la vidéo.`,
      bodyWeb: "Ouvrez-le ici : vous verrez les pièces déjà repérées dans la vidéo, et comment la spotter.",
    },
    settings: {
      title: `Vidéos lues dans ${BRAND}`,
      on: "Vous avez accepté que votre téléphone charge les vidéos TikTok ou Instagram chez la plateforme, pour les lire ici.",
      withdraw: "Retirer mon accord",
      withdrawn: "Accord retiré : la question vous sera reposée à la prochaine vidéo.",
      // Retours du build 3 : le bouton Lecture vaut accord (spot-flags.ts PLAYER_CONSENT_BY_PLAY_BUTTON).
      withdrawnPlay: "Accord retiré : votre téléphone ne chargera la prochaine vidéo chez TikTok ou Instagram que si vous touchez Lecture.",
      // Aucun accord encore (première vidéo, ou après un retrait) : rien à retirer, la règle seulement.
      none: "Votre téléphone ne charge aucune vidéo chez TikTok ou Instagram tant que vous n'avez pas touché Lecture.",
      given: "Accepté",
      gone: "Retiré",
      notYet: "Non accepté",
    },
    // Retours du build 3 : notre barre de lecture sous la vidéo (TikTok), le bouton Lecture qui vaut accord,
    // et la phrase affichée quand l'image du moment vient de notre serveur.
    controls: {
      play: "Lire",
      pause: "Mettre en pause",
      unmute: "Activer le son",
      mute: "Couper le son",
      sound: "Son",
      position: "Position dans la vidéo",
    },
    firstPlay: {
      play: (platform: string) => `Lire la vidéo ${platform}`,
      hint: "La vidéo est alors chargée et votre choix est retenu.",
      // Une phrase, « Réglages » en demi-gras (lien vers les Réglages ; plus de soulignement depuis le 16 décembre 2026).
      lineLead: (platform: string) => `En touchant Lecture, la vidéo est chargée chez ${platform}, qui reçoit votre adresse IP et peut utiliser ses propres traceurs. Modifiable dans `,
      lineLink: "Réglages",
      lineEnd: ".",
    },
    privacyFrame: (platform: string) => `Vidéo lue par ${platform}. Pour l'image de ce moment, notre serveur demande la vidéo publique à ${platform}, sans votre identité, et ne la garde pas. À défaut, seule l'image prise sur votre iPhone est envoyée, puis effacée de votre iPhone.`,
    // Lot « finitions de l'œil » : texte d'attente court quand le champ est étroit ou le texte agrandi (jamais coupé au milieu d'une lettre).
    linkPlaceholderShort: "Lien de la vidéo",
    // Très grand texte, quand même le court ne tient pas (lib/text-fit.ts, shortestPlaceholderFor).
    linkPlaceholderShortest: "Lien",
    // Lot 4b (retours du build 4) : la vidéo s'ouvre en pause, la grande barre au dixième, le moment figé au toucher.
    preparingVideo: "Préparation de la vidéo…",
    scrub: {
      hint: "Glissez jusqu'au bon moment",
      back: "Reculer d'un dixième de seconde",
      forward: "Avancer d'un dixième de seconde",
      value: (current: string, total: string) => `${current} sur ${total}`,
      // Retours du fondateur sur le build 11 (16 décembre 2026, point 16) : « ‹ » et « › » au pas de 0,05 s sous une vidéo
      // du lecteur officiel (components/player-controls.tsx, `fineSteps`), à la place des capsules « −1 s » « +1 s ».
      fineBack: "Reculer de 5 centièmes de seconde",
      fineForward: "Avancer de 5 centièmes de seconde",
    },
    moment: {
      title: (time: string) => `Moment ${time}`,
      titleNoTime: "Moment pris",
      slow: "Encore un instant…",
      useScreen: "Continuer avec l'image de l'écran",
      cancel: "Annuler",
      button: "Préparation de l'image…",
      announce: (time: string) => `Moment ${time} choisi.`,
      announceNoTime: "Moment choisi.",
      blurry: "Image floue à ce moment. Essayez un peu avant ou après.",
    },
    instagramHelp: "Mettez la vidéo en pause au bon moment, puis touchez « Spotter ce moment ».",
    // Retours du build 5 (lot « lecteur Instagram ») : image du moment ratée, on reste sur le lecteur.
    frameFailed: "L'image de ce moment n'a pas pu être prise. Choisissez un autre moment.",
    // Build 7 (lot 4) : un lien Instagram « /p/ » peut être une photo, un carrousel ou une vidéo : textes neutres.
    postTitle: (platform: string) => `Publication ${platform}`,
    postBy: (platform: string, handle: string) => `Publication ${platform} de @${handle}`,
    postHelp: "Affichez la pièce, puis touchez « Spotter ce moment ».",
    postPrivacy: (platform: string) => `Publication affichée par ${platform}, sans téléchargement. Seule l'image de l'écran est envoyée, puis effacée de votre iPhone.`,
    postPlay: (platform: string) => `Afficher la publication ${platform}`,
    postLineLead: (platform: string) => `En touchant Lecture, la publication est chargée chez ${platform}, qui reçoit votre adresse IP et peut utiliser ses propres traceurs. Modifiable dans `,
    postOpening: "Ouverture de la publication…",
    postHint: "La publication est alors chargée et votre choix est retenu.",
    // Build 7, lot « lecteur » : le lecteur de Spotto (la vidéo lue par l'app, entourée directement en pause).
    native: {
      preparingPhotos: "Préparation des photos…",
      resume: "Reprendre la vidéo",
      frameFailed: "L'image n'a pas pu être prise. Réessayez.",
      videoPlaying: "Vidéo en lecture",
      pauseHint: "Touchez deux fois pour la mettre en pause.",
      zoneChosen: "Zone choisie.",
      pausedAt: (time: string) => `Vidéo, en pause à ${time}`,
      playHint: "Touchez deux fois pour la lire.",
      resumeClearsHint: "Touchez deux fois pour relancer la vidéo. La zone choisie sera effacée.",
      // Build 11 (croquis 23, décision du fondateur du 15 décembre 2026) : la zone s'efface SANS relancer la vidéo ; notre
      // barre revient, on la glisse jusqu'à un autre moment, puis on entoure la pièce.
      otherMoment: "Autre moment",
      otherMomentHint: "Touchez deux fois pour effacer la zone sans relancer la vidéo, puis choisir un autre moment avec la barre.",
      slideThenCircle: "Glissez la barre, puis entourez la pièce",
    },
    // Build 7, lot « photos » : la même page pour une photo, plusieurs photos, et une publication mêlée.
    photos: {
      // Build 11 (croquis 22, décision du fondateur du 15 décembre 2026 : « Changer de photo… je retourne exactement au
      // même endroit ») : « ‹ Photo 3/8 › » change VRAIMENT de photo ; « Effacer » efface la zone et garde la photo
      // (l'ancien « Changer de photo », sous un nom honnête).
      counter: (i: number, n: number) => `Photo ${i}/${n}`,
      previousPhoto: "Photo précédente",
      nextPhoto: "Photo suivante",
      clearZone: "Effacer",
      clearZoneLabel: "Effacer la zone entourée",
      photosBy: (platform: string, handle: string) => `Photos ${platform} de @${handle}`,
      photosTitle: (platform: string) => `Photos ${platform}`,
      // Position inconnue (la carte d'Instagram telle quelle) : null, rien n'est écrit.
      attachedPhotos: (platform: string, position: string | null) => `Associée aux photos ${platform}${position === null ? "" : ` · ${position}`}`,
      previous: "Élément précédent",
      next: "Élément suivant",
      sharedAnonymously: "Les pièces trouvées seront ajoutées, sans votre nom, aux pièces repérées de cette publication.",
    },
    // Build 9, lot « TikTok officiel » : le lecteur officiel de TikTok, piloté par notre écran (zoom ×2, erreurs).
    official: {
      wholeImageShort: "Toute l'image",
      zoomPill: "×2 · touchez deux fois pour revenir",
      photoPosition: (i: number, n: number) => `Photo ${i} sur ${n}`,
      photoPositionUnknown: (i: number) => `Photo ${i}`,
      gone: "Cette publication TikTok n'est plus disponible ici.",
      tapPlay: "Touchez Lecture pour lancer la vidéo.",
      screenshotInstead: "Faire une capture à la place",
    },
    // Build 9, lot « ig-pilotage » : le lecteur officiel d'Instagram piloté par nos commandes (lib/use-instagram-player.ts).
    // Lecture refusée à l'ouverture (mode Économie d'énergie) : le toucher dans la vidéo la prépare ; saut pas encore suivi.
    igPilot: {
      tapToPrepare: "Touchez la vidéo pour la préparer.",
      frameLoading: "Image en chargement…",
    },
    // Build 9, lot « branchement » : la carte d'Instagram telle quelle (script coupé par notre serveur ou en échec) :
    // on fige son image pour entourer la pièce dessus (components/official-spot.tsx).
    officialCard: {
      freeze: "Figer cette image",
      freezeHint: "Prend l'image de la carte sur votre téléphone, pour y entourer la pièce.",
      unfreeze: (platform: string) => `Revenir à la carte ${platform}`,
    },
  },
  // Mission « liens vidéo » : écran de secours, pièces déjà repérées par
  // d'autres membres (jamais qui), lien en attente. TEXTES À VALIDER.
  videoLink: {
    fallbackTitle: "Spottez cette vidéo",
    fallbackTitlePost: "Spottez cette publication",
    fallbackLead: {
      notHere: "Cette vidéo ne peut pas être lue ici. Trois gestes suffisent :",
      refused: "La vidéo ne sera pas lue ici. Trois gestes suffisent :",
      snapshot: `${BRAND} n'a pas pu prendre l'image de ce moment. Trois gestes suffisent :`,
      unchecked: "Cette vidéo n'a pas pu être vérifiée pour le moment. Trois gestes suffisent :",
      // Relecture du build 10 : des photos ou une publication Instagram (« /p/ ») — « cette publication ».
      notHerePost: "Cette publication ne peut pas être affichée ici. Trois gestes suffisent :",
      refusedPost: "La publication ne sera pas affichée ici. Trois gestes suffisent :",
      uncheckedPost: "Cette publication n'a pas pu être vérifiée pour le moment. Trois gestes suffisent :",
    },
    // Build 9 (lot 7a) : l'ordre réel de la recherche d'image d'iOS (capture, entourer, choisir l'app).
    steps: [
      "Faites une capture d'écran quand la pièce est bien visible.",
      "Entourez la pièce du doigt.",
      `Choisissez ${BRAND} (iPhone compatibles, iOS 26 et suivants), ou partagez la capture vers ${BRAND}.`,
    ],
    held: "Pendant 10 minutes, votre prochaine recherche sera associée à cette vidéo.",
    heldPost: "Pendant 10 minutes, votre prochaine recherche sera associée à cette publication.",
    productsTitle: "Pièces déjà repérées dans cette vidéo",
    productsTitlePost: "Pièces déjà repérées dans cette publication",
    // Build 11, croquis 46 « Déjà trouvée » (validé par le fondateur le 16 décembre 2026) : l'aperçu juste sous le
    // lecteur, qui ouvre la feuille des pièces déjà repérées (« Garder » sur chacune), sans nouvelle recherche.
    peekTitle: (count: number) => (count === 1 ? "Déjà trouvée · 1 pièce" : `Déjà trouvée · ${count} pièces`),
    peekLead: "par la communauté, sans nouvelle recherche",
    // Retour du build 13 : ses propres pièces (gardées sur ce téléphone), seules ou avec celles de la communauté.
    peekLeadOwn: "par vous, sans nouvelle recherche",
    peekLeadBoth: "par vous et la communauté, sans nouvelle recherche",
    ownTitle: "Par vous",
    communityTitle: "Par la communauté",
    ownLabel: (day: string) => `Pièce spottée par vous, ${day}`,
    ownHint: "Rouvre ses résultats.",
    // Lu par VoiceOver : des virgules, jamais « · » (analyse VoiceOver du 16 décembre 2026).
    peekLabel: (count: number, lead = "par la communauté, sans nouvelle recherche") => `Déjà trouvée, ${count === 1 ? "1 pièce" : `${count} pièces`}, ${lead}`,
    peekHint: "Affiche les pièces et leurs boutiques.",
    // 26 décembre 2026 (idée validée : « Garde les 4 ») : l'onglet sous le lecteur, la page d'en dessous, et le retour en haut.
    tabHint: "Descend jusqu'aux pièces.",
    // Retour du build 14 (27 décembre 2026) : l'onglet se comprend tout seul, « 9 pièces » sur « déjà trouvées », et la page
    // d'en dessous reprend ses mots.
    tabCount: (count: number) => (count === 1 ? "1 pièce" : `${count} pièces`),
    tabFound: (count: number) => (count === 1 ? "déjà trouvée" : "déjà trouvées"),
    hereTitle: (count: number) => (count === 1 ? "Déjà trouvée ici" : "Déjà trouvées ici"),
    backUp: "Remonter",
    backUpHint: "Revient au lecteur.",
    confirm: "C'est bien cette pièce",
    thanks: "Merci",
    confirmFailed: "Votre confirmation n'a pas pu être envoyée. Réessayez dans un instant.",
    firstToSpot: "Pas encore de pièce à montrer pour cette vidéo : à vous de spotter.",
    firstToSpotPost: "Pas encore de pièce à montrer pour cette publication : à vous de spotter.",
    attached: (handle: string) => `Associée à la vidéo de @${handle}`,
    attachedPlatform: (platform: string) => `Associée à la vidéo ${platform}`,
    detach: "Ne plus associer cette recherche à la vidéo",
    sharedAnonymously: "Les pièces trouvées seront ajoutées, sans votre nom, aux pièces repérées de cette vidéo.",
    webInstruction: "Faites une capture de la vidéo au bon moment, puis glissez-déposez ou collez l'image ici.",
    dropHint: "Sur ordinateur, vous pouvez aussi glisser-déposer une image sur cette page, ou la coller (Ctrl+V ou ⌘V).",
    notAnImage: "Ce fichier n'est pas une image. Déposez ou collez une capture d'écran.",
    // Retours du build 5 (lot « lecteur Instagram ») : la vraie raison, et « Réessayer » quand c'est passager.
    leadNotPlayable: "Instagram ne permet pas de lire cette vidéo en dehors de son app. Trois gestes suffisent :",
    leadNotPlayablePost: "Instagram ne permet pas d'afficher cette publication en dehors de son app. Trois gestes suffisent :",
    leadRefused: "Instagram ne permet pas d'afficher cette vidéo ici (compte privé, vidéo retirée ou partage désactivé). Trois gestes suffisent :",
    leadRefusedPost: "Instagram ne permet pas d'afficher cette publication ici (compte privé, publication retirée ou partage désactivé). Trois gestes suffisent :",
    // Demande du fondateur du 30 décembre 2026 (« on réessaye tout seul, sans que l'utilisateur le voit ») : la capture est
    // proposée pendant que les essais continuent ; la vidéo s'ouvre d'elle-même (components/official-gate.tsx).
    leadWaiting: "Cette vidéo met plus de temps que d'habitude à arriver. Elle s'ouvrira ici toute seule. En attendant, trois gestes suffisent :",
    leadWaitingPost: "Cette publication met plus de temps que d'habitude à arriver. Elle s'ouvrira ici toute seule. En attendant, trois gestes suffisent :",
    leadWaitingLimited: (minutes: number | null) =>
      minutes ? `Beaucoup de vidéos d'un coup. Celle-ci s'ouvrira ici toute seule dans ${minutes} min. En attendant, trois gestes suffisent :` : "Beaucoup de vidéos d'un coup. Celle-ci s'ouvrira ici toute seule dans quelques minutes. En attendant, trois gestes suffisent :",
    leadWaitingLimitedPost: (minutes: number | null) =>
      minutes ? `Beaucoup de publications d'un coup. Celle-ci s'ouvrira ici toute seule dans ${minutes} min. En attendant, trois gestes suffisent :` : "Beaucoup de publications d'un coup. Celle-ci s'ouvrira ici toute seule dans quelques minutes. En attendant, trois gestes suffisent :",
    leadBusy: (platform: string) => `${platform} ne répond pas pour le moment. Vous pouvez réessayer, ou suivre ces trois gestes :`,
    // Build 11 (essai du fondateur du 15 décembre 2026) : nos limites par membre (429), avec le délai lu sur le serveur.
    leadLimited: (minutes: number | null) =>
      minutes ? `Beaucoup de vidéos d'un coup. Réessayez dans ${minutes} min, ou suivez ces trois gestes :` : "Beaucoup de vidéos d'un coup. Réessayez dans quelques minutes, ou suivez ces trois gestes :",
    leadLimitedPost: (minutes: number | null) =>
      minutes
        ? `Beaucoup de publications d'un coup. Réessayez dans ${minutes} min, ou suivez ces trois gestes :`
        : "Beaucoup de publications d'un coup. Réessayez dans quelques minutes, ou suivez ces trois gestes :",
    retry: "Réessayer",
    // Build 9, lot « Instagram prévisible » : la carte « À voir dans Instagram » (vidéo qu'Instagram ne laisse lire
    // que dans son application), les pièces déjà trouvées depuis la vidéo, la page d'une pièce, et « C'est bien cette
    // pièce » sur ses propres résultats. Branchés par le lot « branchement » du build 9.
    elsewhere: {
      title: "À voir dans Instagram",
      reasonMusic: "Sa musique ne se lit que dans l'app Instagram.",
      reasonAppOnly: "Instagram ne la laisse lire que dans son app.",
      reasonRefused: "Instagram ne permet pas de l'afficher ici (compte privé, publication retirée ou partage désactivé).",
      piecesTitle: "Pièces déjà trouvées depuis cette vidéo",
      foundBy: (n: number) => (n === 1 ? "Trouvée par 1 personne depuis cette vidéo" : `Trouvée par ${n} personnes depuis cette vidéo`),
      piecesEmpty: "Pas encore de pièce à montrer pour cette vidéo.",
      piecesFailed: "Les pièces de cette vidéo n'ont pas pu être chargées.",
      notThereLead: "Votre pièce n'y est pas ?",
      notThereLink: "Ouvrir dans Instagram ›",
      screenshotFold: "Ou revenir avec une capture d'écran, en 3 gestes",
      heldCapture: "Votre prochaine capture d'écran (dans les 10 minutes) sera associée à cette vidéo. Vous pourrez retirer ce lien.",
      notStartingLead: "La vidéo ne démarre pas ?",
      notStartingLink: "Ouvrir dans Instagram ›",
      mutedLine: "Le son de cette vidéo ne se lit que sur Instagram.",
      pieceTop: (date: string) => `Trouvée par la communauté ${BRAND} · prix relevés le ${date}`,
      pieceSurtitle: "La pièce trouvée depuis cette vidéo",
      pieceGone: "Cette pièce n'est plus disponible.",
      attestQuestion: "La pièce entourée vient bien de cette vidéo ?",
      attestThanks: "Merci : elle pourra être montrée, sans votre nom, aux personnes qui ouvrent cette vidéo.",
    },
  },
  // Lot « vidéo auto » (décision du fondateur, 14 et 15 novembre 2026) : un
  // lien TikTok ou Instagram et ce que vous cherchez. La vidéo publique est
  // récupérée sans être gardée, l'IA trouve le moment ; la capture reste le repli.
  // Aucun écran ne lance plus cette analyse : restent la capture, et la phrase de confidentialité (tests/auto-text-search).
  videoLinkAuto: {
    // Lien vidéo sans prix (17 novembre 2026) : la description peut aussi partir vers Google Shopping.
    // Lot « propositions » (21 novembre 2026) : la description devient facultative, et le nom de la pièce choisie suit le même chemin.
    privacy: `${BRAND} récupère la vidéo publique le temps de l'analyse, sans la conserver. Avec votre accord, quelques images, et votre description si vous en écrivez une, sont analysées par une IA. Si les résultats n'affichent aucun prix, votre description (ou le nom de la pièce choisie) est aussi envoyée à Google Shopping par notre prestataire SerpApi pour trouver des boutiques.`,
    capture: "Faire une capture à la place",
    captureLead: "Trois gestes suffisent :",
  },
  // Recherche d'image d'iOS (iOS 26 et suivants) : carte montrée une fois.
  // Croquis 50 (validé par le fondateur le 16 décembre 2026, « même chose pour capture → entourer → Spotto ») : la carte
  // est dessinée et animée comme celle du partage (components/gesture-lesson.tsx), sous un vrai titre.
  visualSearchTip: {
    title: `${BRAND} en un geste, depuis une capture`,
    // Build 9 (lot 7a) : le geste qui limite la recherche à la pièce (entourer), plus aucun bouton à toucher.
    body: `Dans n'importe quelle app, faites une capture, entourez la pièce du doigt, puis choisissez ${BRAND}.`,
    // Croquis 50 : les cartes qui apprennent un geste finissent toutes sur « Compris », comme le guide (croquis 36).
    dismiss: "Compris",
  },
  // Croquis 50 « Apprendre à mettre Spotto en favori du partage » (validé par le fondateur le 16 décembre 2026) : une
  // carte dessinée et animée, montrée une fois après la première pièce trouvée (app iPhone, lib/share-gesture.ts).
  shareGesture: {
    title: `${BRAND} en un geste depuis TikTok`,
    body: `Dans TikTok ou Instagram, touchez Partager, puis « Plus » et ajoutez ${BRAND} à vos favoris : il sera toujours en premier.`,
    // Les mots du dessin de la feuille de partage d'iOS (décoratif : VoiceOver lit le texte au-dessus).
    shareTo: "Partager vers",
    more: "Plus",
    favorites: "Favoris",
    done: "Compris",
    doneHint: "Ferme la carte. Elle ne reviendra pas.",
  },
  // Guide de la première recherche (lot « recherche confiance ») : trois étapes, une seule fois par appareil.
  // Croquis 36 « Spotter le premier jour » (validé par le fondateur le 16 décembre 2026) : sous les outils, comme l'écran
  // vide de Spotter, les trois étapes d'un coup et « Compris » ; les trois façons de commencer restent celles
  // d'aujourd'hui (décision du fondateur du 16 décembre 2026).
  firstRunGuide: {
    title: "Votre première pièce, en 3 gestes",
    steps: ["Partagez la vidéo depuis TikTok ou Instagram, ou collez son lien", "Entourez la pièce", "Comparez les boutiques et les prix, créez une alerte"],
    done: "Compris",
    doneHint: "Ferme le guide. Le champ du lien et les boutons Vidéo, Photo et Appareil photo sont juste au-dessus.",
  },
  // Croquis 49 « Un exemple guidé au premier lancement » (validé par le fondateur le 16 décembre 2026) : le guide finit
  // sur « Essayez sur cet exemple » : une photo, l'écharpe à entourer, puis un résultat préparé, rangé dans l'app
  // (lib/example-guide.ts) : aucune recherche comptée, aucun lien ; boutiques et prix fictifs, et l'écran le dit.
  // « À vous » ramène aux trois façons d'entrer de Spotter (décision du fondateur du 16 décembre 2026).
  exampleGuide: {
    surtitle: "Exemple",
    title: "Essayez sur cet exemple",
    openHint: "Ouvre un exemple : entourez un sac et voyez un résultat, sans utiliser de recherche.",
    body: "Entourez le sac avec votre doigt. Cet essai ne compte pas dans vos recherches.",
    bodyMouse: "Entourez le sac avec la souris. Cet essai ne compte pas dans vos recherches.",
    imageLabel: "Exemple : une silhouette en manteau, un sac à la main",
    imageHint: "Entourez le sac du doigt, ou touchez « Voir le résultat ».",
    miss: "Pour cet essai, entourez le sac, au plus près.",
    seeResult: "Voir le résultat",
    seeResultHint: "Montre le résultat préparé pour ce sac.",
    skip: "Passer",
    skipHint: "Revient à Spotter, sans l'exemple.",
    resultTop: "Exemple · résultat préparé",
    best: "Meilleure proposition",
    pieceName: "Sac seau en cuir",
    otherShops: "Autres boutiques",
    shops: ["Boutique exemple A", "Boutique exemple B", "Boutique exemple C"],
    resultNote: `Exemple préparé par ${BRAND} : boutiques et prix fictifs, sans lien. Il ne compte pas dans vos recherches.`,
    yourTurn: "À vous",
    yourTurnHint: "Revient à Spotter : collez un lien, ou ajoutez une vidéo ou une photo.",
  },
  // Étapes de la capture d'écran (aide d'un lien collé ou partagé, lecteur) et
  // messages d'un parcours qui n'existe plus (page rechargée).
  preview: {
    captureSteps: (platform: string, shortcut: string) => [
      `Ouvrez la vidéo dans ${platform}.`,
      "Mettez-la en pause quand la pièce est bien visible.",
      `Faites une capture d'écran (${shortcut}).`,
    ],
    screenshotShortcut: {
      ios: "bouton latéral + bouton volume haut",
      android: "bouton marche + bouton volume bas",
      web: "Cmd + Maj + 4 sur Mac, Windows + Maj + S sur PC",
    },
    theApp: "l'app",
    // Charte d'homogénéité (R16, croquis 26, 16 décembre 2026) : l'état commun, un titre court, une phrase, une action.
    missing: "Ce parcours n'est plus disponible",
    missingTip: "Recommencez depuis Spotter.",
    back: "Retour à Spotter",
  },
  // Lot entourer la pièce (décision du fondateur : entourer seulement) : la
  // pièce s'entoure au doigt, ou à la souris sur un ordinateur. Textes à valider.
  targeting: {
    title: "Entourez la pièce",
    caption: "La recherche porte sur la zone que vous entourez.",
    // Version 8 : la pièce entourée, l'image s'est réduite ; un toucher la remet en grand.
    circledCaption: "Touchez l'image pour l'entourer à nouveau.",
    // Consigne avant le premier tracé.
    instruction: {
      finger: "Entourez la pièce avec votre doigt",
      mouse: "Entourez la pièce avec la souris ou le doigt",
    },
    // Le tracé n'est pas retenu : un toucher, un trait, un balayage, ou une
    // boucle trop petite ou pas refermée. À valider.
    tooSmall: "Faites un tour complet, un peu plus large que la pièce.",
    wholeImage: "Utiliser toute l'image",
    // Retours du build 5 : capture large reçue de la recherche d'image d'iOS, montrée avant de chercher.
    captureCaption: `${BRAND} cherchera toute cette image. Pour une seule pièce, entourez-la.`,
    // Build 9 (lot 7a) : iOS a envoyé tout l'écran (l'image a ses proportions exactes : personne n'a entouré) ; toute
    // l'image est déjà choisie, « Chercher cette pièce » actif.
    captureFullScreen: `iOS a envoyé tout l'écran à ${BRAND}. Entourez la pièce pour une recherche exacte, ou touchez « Spotter cette pièce » pour toute l'image.`,
    // Build 11 (croquis 22 et 23, décision du fondateur du 15 décembre 2026) : sous une photo de la galerie, rouvrir la
    // photothèque ; sous l'image d'une vidéo de la galerie, revenir au choix du moment.
    anotherPhoto: "Choisir une autre photo",
    anotherMoment: "Choisir un autre moment",
  },
  analysis: {
    title: `${BRAND} parcourt les boutiques…`,
    usual: "Cela prend en général 10 à 20 secondes.",
    slow: "C'est plus long que d'habitude : le service redémarre peut-être. Merci de patienter.",
    cancel: "Annuler",
    // Build 8 (l'attente, 1 bis) : les étapes vraies de l'envoi de la photo, sous la ligne de durée (lib/upload-steps.ts).
    uploadSending: "Envoi de la photo…",
    uploadSent: "Photo envoyée",
    uploadComparing: "Comparaison avec les sites en ligne…",
    // Croquis 45 « Ne plus attendre sans rien faire » (validé par le fondateur le 16 décembre 2026) : sous l'attente, une
    // fois la photo envoyée, le bouton secondaire qui rend l'app sans abandonner la recherche.
    leave: "Continuer à naviguer",
    leaveHint: "La recherche continue : une bannière vous prévient quand elle est prête.",
  },
  // Recherche coupée (réseau perdu, retour sur une autre app, « Annuler ») :
  // le serveur va au bout, l'app relit la recherche au lieu de la repayer.
  searchRecovery: {
    notStartedTitle: "Votre recherche n'est pas partie",
    notStartedText: "Elle a été interrompue avant l'analyse de l'image et n'a pas été comptée. Relancez-la quand vous voulez.",
    unreachableTitle: "Votre recherche continue peut-être",
    unreachableText:
      `${BRAND} ne répond pas pour l'instant. Si votre recherche est partie, elle continue de notre côté : vérifiez à nouveau dans un instant pour voir son résultat, sans rien relancer.`,
    runningTitle: "Votre recherche continue…",
    stillRunningText: "Elle prend plus de temps que d'habitude. Vérifiez à nouveau dans un instant pour voir son résultat, sans rien relancer.",
    runningTip: "Si elle aboutit, son résultat apparaîtra dans « Récemment spottées », sur l'accueil de Spotter.",
    relaunch: "Relancer",
    checkAgain: "Vérifier à nouveau",
    cancelled:
      "Recherche annulée. Elle a pu continuer de notre côté : relancez-la sans changer la zone ni les mots, et son résultat s'affichera s'il existe déjà.",
  },
  // Croquis 45 « Ne plus attendre sans rien faire » (validé par le fondateur le 16 décembre 2026) : la bannière (et, app en
  // arrière-plan, la notification locale) quand une recherche laissée en cours aboutit, où que vous soyez dans l'app.
  searchReady: {
    found: "Votre pièce est trouvée",
    from: (price: string) => `dès ${price}`,
    empty: "Votre recherche est terminée",
    failed: "Votre recherche n'a pas abouti",
    runningDetail: "Son résultat apparaîtra dans « Récemment spottées ».",
    view: "Voir",
    viewHint: "Ouvre le résultat de votre recherche",
    spotterHint: "Ouvre Spotter",
    dismiss: "Masquer",
  },
  result: {
    title: "Résultats",
    reframe: "Entourer une autre pièce",
    count: (n: number, query: string | null | undefined) =>
      `${n} proposition${n > 1 ? "s" : ""}${query ? ` pour « ${query} »` : ""}`,
    sortedByWords: "Triées selon vos mots",
    bestProposal: "Meilleure proposition",
    otherProposal: "Autre proposition",
    otherProposals: "Autres propositions",
    showMore: (n: number) => `Voir plus (${n})`,
    // Lot résultats lisibles : textes à valider par le fondateur.
    yourPiece: "Votre pièce",
    // Charte d'homogénéité (R13, 16 décembre 2026) : l'appui long sur « Votre pièce » (la ligne d'une capture d'iOS),
    // aussi une action de VoiceOver.
    yourPieceDetailsShow: "Afficher les détails de la capture",
    yourPieceDetailsHide: "Masquer les détails de la capture",
    // Analyse « expérience » du 16 décembre 2026 (n° 14) : une recherche rouverte un autre jour dit quand ses prix ont été vus.
    pricesSeenOn: (day: string) => `Prix vus le ${day}`,
    showLargeHint: "Affiche cette proposition en grand, en haut de l'écran.",
    shownAbove: (name: string) => `Proposition affichée en grand en haut de l'écran : ${name}`,
    // Texte du fondateur (2026-10-25) : ne promet pas un prix que le site n'affiche peut-être pas.
    priceOnSite: "Prix à vérifier sur le site de la boutique",
    viewAt: (merchant: string) => (merchant ? `Voir chez ${merchant}` : "Voir la pièce"),
    // La pastille du haut des résultats, quand le nom de la boutique n'y tient pas.
    viewShort: "Voir",
    // Sur chaque lien affilié, aussi après l'accord (texte de l'avocat, 30 décembre 2026).
    affiliateDisclosure: `Lien affilié : ${BRAND} peut toucher une commission`,
    // Aligné sur les conditions d'utilisation (projet, bloc 5 du Lot Q) —
    // vrai que l'affiliation soit allumée ou non (30 décembre 2026).
    affiliateExplanation:
      `Si vous achetez en passant par ce lien, la boutique peut verser une commission à ${BRAND}, sans surcoût pour vous. Cela ne change ni les pièces proposées, ni leur ordre.`,
    affiliateHint: "Affiche ce que signifie « lien affilié ».",
    keep: "Garder",
    kept: "Gardée",
    keepError: "La pièce n'a pas pu être ajoutée à vos Envies. Réessayez.",
    // Retours du fondateur sur le build 11 (16 décembre 2026, point 7) : « Gardée » se touche pour retirer la pièce.
    keptRemoveHint: "Touchez deux fois pour la retirer de vos Envies.",
    markAsBought: "Je l'ai achetée",
    bought: "Ajoutée à Mes achats",
    boughtToast: "Ajoutée à Mes achats",
    boughtError: "La pièce n'a pas pu être ajoutée à Mes achats. Réessayez.",
    share: "Partager",
    // La mention seulement pour un vrai lien affilié (lot garde-fous, lib/affiliate-link.ts).
    shareMessage: (name: string, url: string, affiliate: boolean) => `${name}\n${url}${affiliate ? " (lien affilié)" : ""}\n\nRepérée avec ${BRAND}.`,
    linkCopied: "Message copié, avec le lien",
    merchantLinkBlocked: "Votre navigateur a bloqué l'ouverture. Touchez ici pour continuer vers la boutique.",
    loading: "Chargement du résultat",
    // La grande photo de la pièce, lue par VoiceOver : son nom est dit juste après, par le titre (analyse VoiceOver du
    // 16 décembre 2026 : il était lu deux fois).
    heroPhotoLabel: "Photo de la pièce",
    loadErrorTitle: "Impossible d'afficher ce résultat.",
    loadErrorTip: "Vérifiez votre connexion, puis réessayez. Aucune nouvelle recherche ne sera lancée.",
    missingTitle: "Ce résultat n'est plus disponible.",
    missingTip: "Lancez une nouvelle recherche depuis Spotter.",
    retry: "Réessayer",
    backToSpotter: "Retour à Spotter",
    notRight: "Ce n'est pas la bonne pièce ?",
    // Croquis 42 « Mauvais résultat : un seul endroit » (validé par le fondateur le 16 décembre 2026) : les solutions de
    // la feuille, de la moins chère à la plus chère, chacune avec ce qu'elle coûte.
    notRightDescribe: "Décrire avec des mots",
    notRightDescribeDetail: "ex. « talons noirs vernis »",
    notRightCircleAgainDetail: "Votre cercle est gardé, ajustez-le",
    notRightFree: "Gratuit",
    notRightOneSearch: "1 recherche",
    // Sans nom de fournisseur (décision du fondateur, 2026-10-21). Lot « premier
    // essai » : ne pousse plus à relancer la même image (même résultat, une
    // recherche de plus).
    noMatchTitle: "Notre recherche visuelle n'a rien trouvé sur cette image.",
    noMatchTip:
      "Relancer la même image donnerait le même résultat. Essayez plutôt d'entourer la pièce seule, de choisir un autre moment de la vidéo où elle se voit bien ou, pour une vidéo, de préciser vos mots.",
    // Aucune proposition gardée n'a de prix (textes validés le 2026-10-21 ; la
    // fin de noPriceText parle d'entourer, plus de cadre : à valider).
    noPriceTitle: "Aucune de ces propositions n'affiche de prix.",
    noPriceText:
      "Ce sont des pièces qui ressemblent à la vôtre, trouvées par notre recherche visuelle. Elles ne sont pas forcément en vente : ouvrez-les pour vérifier, ou entourez la pièce autrement.",
    // Tri par prix : titre des propositions sans prix, en fin de liste (components/price-sorted-list.tsx).
    withoutPriceTitle: "Sans prix affiché",
    technicalTitle: "La recherche n'a pas abouti",
    // Panne du service, pas de la connexion de la personne (lot recherche coupée).
    technicalTip: "Le service de recherche n'a pas répondu. Réessayez dans un instant.",
    // Build 11 (erreurs) : pas de réseau au lancement (jamais « le service n'a pas répondu »).
    offlineTitle: "Pas de connexion internet",
    offlineTip: "Votre photo est gardée. Réessayez quand la connexion sera revenue.",
    rateLimitedTitle: "Trop de recherches d'un coup",
    rateLimitedTip: "Vous avez atteint la limite de 10 recherches par heure. Réessayez un peu plus tard.",
    // Plafond des recherches (lot 4 quater, textes du fondateur, 2026-10-08 et
    // 2026-10-11) : jour et mois pour tout le service — pour le mois, la date
    // du prochain renouvellement de SerpApi —, part de la personne.
    capacityDayTitle: "Le service de recherche est très sollicité aujourd'hui.",
    capacityDayTip: "Réessayez demain.",
    capacityMonthTitle: "Le service de recherche a atteint sa limite mensuelle.",
    capacityMonthTip: (date: string) => `Réessayez à partir du ${date}.`,
    capacityMonthLater: "Réessayez dans quelques jours.",
    capacityUserTitle: "Vous avez atteint votre limite de recherches pour aujourd'hui.",
    capacityUserTip: "Réessayez demain.",
    previewUnavailableTitle: "L'image de la vidéo n'est plus disponible",
    previewUnavailableTip: "Importez une capture d'écran de la pièce pour continuer.",
    // Lot garde-fous : recherche en pause, notre fournisseur est en panne (disjoncteur). À relire.
    pausedTitle: "La recherche est momentanément en pause",
    pausedTip: "Notre fournisseur de recherche rencontre une panne et nous sommes prévenus. Cette tentative n'a pas été comptée. Réessayez dans quelques minutes.",
    // Compte suspendu par la modération (403 du serveur) : rien n'est parti. À relire.
    suspendedTitle: "Votre compte est suspendu",
    suspendedTip: "Vous ne pouvez plus lancer de recherche. Vos recherches passées et vos pièces restent là, et vous pouvez toujours exporter vos données ou supprimer votre compte.",
    // Bouton « Résultat incohérent » (fiabilité des résultats, motifs validés
    // par le fondateur le 2026-10-15).
    reportMenuLabel: "Signaler un résultat incohérent",
    feedbackReasons: {
      image_title_mismatch: "L'image et le titre ne correspondent pas",
      wrong_item: "Ce n'est pas la pièce cherchée (autre type, autre couleur, autre modèle)",
      not_for_sale: "Impossible à acheter (la page ne vend rien)",
      wrong_price: "Prix faux ou absent",
      duplicate: "Doublon d'une autre proposition",
    },
    reportWithdraw: "Retirer mon signalement",
    reportThanks: "Merci, c'est noté.",
    reportWithdrawn: "Signalement retiré.",
    reportedLine: (reason: string) => `Signalé : ${reason}`,
    reportedHint: "Modifier ou retirer votre signalement",
    reportError: "Le signalement n'a pas pu être envoyé. Vérifiez votre connexion, puis réessayez.",
    reportWithdrawError: "Le signalement n'a pas pu être retiré. Vérifiez votre connexion, puis réessayez.",
    // Voie C (lot c) : sections sous les propositions de la recherche
    // visuelle, puis la recherche par les mots (« Que cherchez-vous ? »).
    // Textes à valider par le fondateur ; sans nom de fournisseur. La requête
    // des boutiques dit qu'elle est écrite par une IA (document pour l'avocat
    // du 2026-11-05, point 4.3).
    complementTitleAi: "Cette pièce dans d'autres boutiques",
    complementTitleWords: "Résultats pour vos mots",
    complementQuery: (query: string) => `Recherche écrite par une IA : « ${query} »`,
    // Boutiques ensuite (2026-11-08) : les résultats s'affichent tout de suite ;
    // cette ligne discrète attend « Cette pièce dans d'autres boutiques », puis
    // disparaît (sans message si rien n'est trouvé). Retours du fondateur sur le build 11 (16 décembre 2026, point 23 :
    // « on ne sait pas pourquoi on attend ») : la ligne dit que la suite arrive, les premières propositions étant déjà là.
    shopsPending: "D'autres boutiques arrivent…",
    // Tri des résultats (2026-11-08, lib/result-sort.ts). Textes à valider.
    sortLabel: "Trier les résultats",
    sortRelevance: "Pertinence",
    sortPriceAsc: "Prix croissant",
    sortPriceDesc: "Prix décroissant",
    withPriceOnly: "Avec prix seulement",
    withPriceOnlyHint: "Masque les propositions sans prix.",
    // Offres avec un prix dans la devise la plus fréquente ; le prix le plus bas, sans conversion.
    offersSummary: (n: number, price: string) => (n > 1 ? `${n} offres · à partir de ${price}` : `1 offre · ${price}`),
    cheapestBadge: "Le moins cher",
    // Boutiques douteuses (lot « recherche confiance ») : mentions neutres et factuelles,
    // jamais une accusation ; touchées, une explication courte. Ordre des boutiques
    // (décision du fondateur, 21 novembre 2026) : aucune marque mise en avant ; seule la
    // section « Cette pièce dans d'autres boutiques » est rangée par les mentions, et la
    // feuille le dit (elle s'ouvre aussi depuis les autres sections) : seule la boutique de
    // la marque de la pièce y passe en premier, seulement quand le serveur a vérifié qu'elle
    // est celle de la marque de cette pièce (jamais sans la migration 0054) : la mention seule
    // ne suffit pas, et la phrase le dit.
    offerMark: {
      official_shop: "Boutique officielle de la marque",
      known_shop: "Boutique connue",
      unusual_price: "Prix inhabituellement bas",
      hint: "Explique cette mention.",
      explanation: `${BRAND} signale les boutiques officielles des marques, les boutiques connues et les prix inhabituellement bas. Dans « Cette pièce dans d'autres boutiques », les offres dont le titre nomme la même marque et le même modèle passent d'abord ; à ressemblance égale, la boutique officielle de la marque de la pièce passe en premier seulement quand ${BRAND} a pu vérifier qu'elle est bien celle de la marque de cette pièce, ce qui n'est pas toujours le cas, même quand elle porte la mention ; les autres boutiques officielles et les boutiques connues remontent un peu, et les prix inhabituellement bas passent en dernier. Vérifiez toujours la boutique avant de payer.`,
      close: "OK",
    },
    // « Avec prix seulement » et aucune proposition avec prix : retirer le filtre.
    showAllProposals: "Afficher aussi les propositions sans prix",
    // Proposition sans lien direct vers le marchand : le lien ouvre la page produit de Google.
    viewOffer: "Voir l'offre",
    textSearchIntro: "Pas tout à fait ça ?",
    textSearchButton: "Chercher",
    // Option A du document pour l'avocat (2026-11-05, point 4.2), comme la politique « projet-2026-11-05 ».
    textSearchNote:
      `Vos mots seront envoyés à Google Shopping par notre prestataire SerpApi, sans votre nom ni votre e-mail. ${BRAND} ne les garde pas ; il garde les pièces trouvées avec votre recherche.`,
    textSearchRunning: "Recherche en cours…",
    textSearchAlreadyUsed: "La recherche avec vos mots a déjà été lancée pour cette photo.",
    textSearchEmpty: "Aucune proposition pour vos mots.",
    textSearchFailed: "La recherche avec vos mots n'a pas abouti.",
    textSearchError: "La recherche n'a pas abouti. Vérifiez votre connexion, puis réessayez.",
    // Mots refusés par le serveur : rien ne reste une fois retirés les opérateurs et la ponctuation.
    textSearchInvalidWords: "Décrivez la pièce en quelques mots.",
    // Parcours 3 (décision B1 du fondateur) : « Vous l'avez achetée ? » au
    // retour de la boutique, après au moins 30 s ; une seule feuille, dont le
    // contenu change d'étape (components/purchase-question-sheet.tsx).
    purchaseQuestion: {
      title: "Vous l'avez achetée ?",
      // Annoncé par VoiceOver à l'ouverture de la feuille (iPhone).
      announcement: (name: string) => `Vous l'avez achetée ? ${name}`,
      yes: "Oui, je l'ai achetée",
      no: "Non, pas encore",
      later: "Plus tard",
      shareTitle: "La partager dans votre fil ?",
      // Le fondateur, 30 décembre 2026 : « que la personne puisse le publier si elle le souhaite ».
      publish: "Publier",
      keepAndFollow: "Garder la pièce et suivre son prix ?",
      // Sans alerte possible : sans parler de prix.
      keepOnly: "Garder la pièce ?",
      noThanks: "Non merci",
      follow: "Suivre son prix ? Une baisse s'affichera dans vos Envies.",
      turnOnAlert: "Activer l'alerte",
    },
    // Stock affiché (lot « stock visible ») : ce que Google disait au moment de
    // la recherche, sur les cartes (components/stock-note.tsx) ; rien quand
    // c'est inconnu. Le filtre « En stock seulement » garde les offres au stock
    // inconnu (components/result-sort-bar.tsx).
    stock: {
      inStock: "En stock",
      soldOut: "Épuisée",
      // Lu par VoiceOver après « En stock » ou « Épuisée ».
      source: "d'après Google, au moment de la recherche",
    },
    inStockOnly: "En stock seulement",
    inStockOnlyHint: "Masque les offres annoncées épuisées, par Google ou sur la page de la boutique. Celles dont le stock est inconnu restent.",
    // « En stock seulement » choisi et plus rien à montrer : retirer les filtres.
    filtersEmpty: "Aucune proposition ne correspond à ces filtres pour l'instant.",
    // Build 11 (point 7a, après la revue) : la grande carte reste juste dessous ; « aucune » la contredisait.
    filtersEmptyOthers: "Aucune autre proposition ne correspond à ces filtres pour l'instant.",
    showAllWithoutFilters: "Afficher toutes les propositions",
    // Build 11 (point 7a) : la grande carte que le filtre choisi ne retient pas reste à sa place ;
    // à la suite de son surtitre, ce qui lui manque (« Meilleure proposition · Sans prix affiché »).
    bigCardOutside: { price: "Sans prix affiché", stock: "Épuisée" },
    // Le verdict (lot « verdict », serveur lib/verdict.ts) : une phrase en tête
    // de l'écran Résultat (components/verdict-line.tsx ; croquis 47 : son explication est dans « À propos »). Toujours
    // « d'après les titres des boutiques » quand elle affirme quelque chose ;
    // une fourchette de prix dit d'où (les boutiques) et de quand (au moment
    // de la recherche) elle vient. Rien quand le serveur ne sait pas.
    verdict: {
      identified: (shops: number) => `Pièce identifiée, d'après les titres des boutiques : ${shops} boutiques.`,
      identifiedWithPrices: (shops: number, low: string, high: string) =>
        `Pièce identifiée, d'après les titres des boutiques : ${shops} boutiques, de ${low} à ${high} au moment de la recherche.`,
      // Le même prix partout.
      identifiedOnePrice: (shops: number, price: string) => `Pièce identifiée, d'après les titres des boutiques : ${shops} boutiques, toutes à ${price} au moment de la recherche.`,
      close: "Pièce probablement trouvée, d'après les titres des boutiques : vérifiez le modèle avant d'acheter.",
      lookalikes: "Pas de pièce exacte trouvée : voici les plus proches.",
    },
    // Seconde main de luxe (lot « seconde main de luxe », components/luxury-resale.tsx).
    // Si un jour un lien de cette liste devient affilié, la phrase `leave` devient fausse : la changer,
    // ajouter la mention « Lien affilié » (components/affiliate-mention.tsx) et la phrase des conditions.
    luxuryResale: {
      entry: "Seconde main de luxe",
      entryLabel: (house: string) => `Seconde main de luxe : chercher cette pièce ${house} sur des sites de revente`,
      entryHint: "Ouvre la liste des sites de revente.",
      sheetTitle: "Seconde main de luxe",
      intro: (house: string) =>
        `D'après les boutiques trouvées, cette pièce semble venir de la maison ${house}. Vous pouvez la chercher d'occasion sur ces sites de revente, choisis par ${BRAND} et rangés par ordre alphabétique.`,
      words: (words: string) => `Recherche déjà remplie : « ${words} »`,
      site: (name: string) => `Chercher sur ${name}`,
      // Décision du fondateur du 16 décembre 2026 (au soir) : chaque site dit clairement qu'il est un site de revente
      // (une petite ligne sous son bouton, avec son adresse ; lue aussi par VoiceOver).
      siteLabel: (name: string, host: string) => `Chercher sur ${name}, site de revente en seconde main, ${host}, s'ouvre hors de ${BRAND}`,
      siteKind: "Site de revente en seconde main",
      limits: `${BRAND} ne voit pas les pièces de ces sites, ni leur prix, ni leur état : c'est le site de revente qui les présente et en répond, selon ses propres conditions. Vérifiez avant d'acheter.`,
      leave: `Vous allez quitter ${BRAND} : le site s'ouvre dans votre navigateur. Aucun de ces liens n'est affilié : ${BRAND} ne touche rien sur ces achats.`,
      close: "Fermer",
    },
    // Croquis 47 « Une seule explication » (validé par le fondateur le 16 décembre 2026, analyse « expérience » n° 15) :
    // UN « À propos ⓘ » sur la rangée des pastilles ouvre une feuille aux sections courtes, seulement celles qui
    // s'appliquent (components/about-results.tsx, lib/about-results.ts). Elles reprennent, raccourcies, les explications
    // des anciennes feuilles ⓘ (verdict, mentions des boutiques, stock, prix lu sur le site, lien affilié, seconde main de
    // luxe) ; les mentions courtes restent écrites à côté de chaque lien (« Lien affilié », « Prix à vérifier… »).
    // Le détail complet reste dans les conditions d'utilisation (lien en bas de la feuille). TEXTES À RELIRE PAR L'AVOCAT.
    // 30 décembre 2026 (relecture juridique) : comment la liste affichée est rangée. `notes` : un simple texte à droite du
    // surtitre de la grande carte (lib/ranking-note.ts), vrai pour la liste affichée. Le reste : les premières sections de
    // « À propos ⓘ », la seule explication de l'écran (croquis 47 ; components/about-results.tsx). TEXTES À RELIRE PAR
    // L'AVOCAT, comme les conditions (« Ce que fait … »), qui disent la même règle.
    ranking: {
      notes: {
        likeness: "Classés par ressemblance",
        words: "Vos mots, puis la ressemblance",
        brand: "La marque, puis la ressemblance",
        price_asc: "Classés par prix croissant",
        price_desc: "Classés par prix décroissant",
      },
      title: "Comment nous classons les résultats",
      // Seulement quand le membre a choisi un tri par prix ; sinon `otherSorts`, à la suite du critère.
      chosenPrice: "Vous avez choisi un tri par prix : d'abord les prix dans une même devise, puis les autres devises, puis les pièces sans prix affiché.",
      criterion: "Dans « Pertinence », les pièces vont de la plus proche à la moins proche de votre recherche, dans l'ordre de la recherche visuelle de Google. Leur prix et leur stock n'y changent rien.",
      otherSorts: "Les autres tris rangent par prix.",
      words: "Si vous avez écrit des mots, les pièces qui y correspondent passent d'abord. Une page reconnue comme une liste ou un mauvais lien passe en dernier.",
      // Seulement avec une pièce chez sa marque dans le résultat (lib/price-first.ts).
      brandFirst: `Quand ${BRAND} a pu vérifier qu'une offre vient de la boutique officielle de la marque de la pièce et que son titre nomme la même marque et le même modèle, elle passe en premier (après les pièces qui correspondent à vos mots) : la même règle pour toutes les marques.`,
      // Seulement quand cette section est dans le résultat.
      shops: `Dans « Cette pièce dans d'autres boutiques », les offres dont le titre nomme la même marque et le même modèle passent d'abord. À ressemblance égale, la boutique officielle de la marque passe en premier si ${BRAND} a pu la vérifier, et les autres boutiques officielles ou connues remontent un peu. Les prix inhabituellement bas passent en dernier.`,
      removedTitle: "Les boutiques écartées",
      removed: "Quand nous les reconnaissons, nous retirons les pages où l'on ne peut pas acheter, les sites de vente en gros ou réservés aux professionnels, et les offres trop douteuses.",
      commissionTitle: "Aucune commission ne change l'ordre",
      noPaidPlace: "Aucune marque ni boutique ne paie pour être mieux placée.",
    },
    about: {
      link: "À propos",
      linkLabel: "À propos de ces résultats",
      hint: "Explique comment les propositions sont rangées, d'où viennent les prix et ce que disent les mentions.",
      title: "À propos de ces résultats",
      verdict: `« Pièce identifiée » : au moins deux boutiques connues ou sites officiels de marques, différents (ni places de marché, ni sites de revente), nomment dans leurs titres la même marque et le même modèle ; « probablement trouvée » : un seul. Cette phrase ne change pas l'ordre, et ${BRAND} ne vérifie ni qu'une pièce est d'origine, ni son état.`,
      marksTitle: "Mentions des boutiques",
      marks: `${BRAND} signale les boutiques officielles des marques, les boutiques connues et les prix inhabituellement bas.`,
      // Leur effet sur l'ordre est dit une seule fois, dans « Comment nous classons les résultats » (ranking.shops).
      marksOfficial: `${BRAND} ne peut pas toujours vérifier qu'une boutique officielle est bien celle de la marque de la pièce, même quand elle porte la mention.`,
      marksCheck: "Vérifiez toujours la boutique avant de payer.",
      pricesTitle: "Prix et stock",
      prices: `Relevés au moment de la recherche ; ils ont pu changer depuis. Vérifiez-les chez la boutique avant d'acheter.`,
      stock: `« En stock » et « Épuisée » : d'après Google au moment de la recherche, ou d'après la page de la boutique lue par ${BRAND}. Toutes les tailles ne sont pas forcément disponibles. Quand ${BRAND} a pu les lire sur la page de la boutique, elles sont écrites sous le prix ; elles ont pu changer depuis.`,
      // `when` : la plus ancienne lecture d'un prix sur le site parmi les propositions (« aujourd'hui à 14 h 32 »).
      readPrice: (when: string) =>
        `« Prix lu sur le site » : le prix que ${BRAND} a lu sur la page de la boutique, au plus tôt ${when}. Il peut dépendre de la taille, de la couleur ou du pays de livraison.`,
      // Dans « Aucune commission ne change l'ordre », avec ranking.noPaidPlace.
      // Aligné sur affiliateExplanation et les conditions d'utilisation (vrai que l'affiliation soit allumée ou non).
      affiliate: `Si vous achetez par un lien marqué « Lien affilié », la boutique peut verser une commission à ${BRAND}, sans surcoût pour vous. Cela ne change ni les pièces proposées, ni leur ordre.`,
      resaleTitle: "Seconde main",
      resale: `« Seconde main de luxe » ouvre des sites de revente choisis par ${BRAND}, rangés par ordre alphabétique ; aucun ne rémunère ${BRAND}. ${BRAND} ne voit ni leurs pièces, ni leur prix, ni leur état : c'est le site de revente qui en répond.`,
    },
    // Lot « fidélité aux maquettes » : la pastille du tri, les libellés courts des filtres (contenus dans leur nom lu), la case « Plus ».
    sortMenuLabel: (choice: string) => `Trier les résultats : ${choice}`,
    withPriceShort: "Avec prix",
    inStockShort: "En stock",
    moreShort: "Plus",
    // Retours du build 4 (lot « résultats ») : indication VoiceOver de la loupe de la barre du bas sur les résultats, page descendue (elle ramène en haut).
    backToTop: "Revenir en haut",
    // Retours du build 4, lot 7A (préciser la pièce par écrit) : ce que les mots ont donné, au-dessus de la grande carte.
    wordsUnmatched: (words: string) => `Aucune proposition ne correspond à « ${words} » dans ce que l'image a donné.`,
    wordsShopsPending: (words: string) => `Recherche de « ${words} » dans les boutiques…`,
    wordsFoundTitle: (words: string) => `Trouvé avec vos mots : « ${words} »`,
    wordsShopsEmpty: (words: string) => `Rien trouvé non plus dans les boutiques pour « ${words} ».`,
    matchesYourWords: "Correspond à vos mots",
    // Retours du build 4, lot 7B : l'IA a resserré la recherche sur la pièce écrite.
    pieceFoundByAi: (words: string) => `L'IA a repéré « ${words} » dans votre zone.`,
    // Build 11 (décision du fondateur du 15 décembre 2026, « talons ») : les mots n'ont rien changé — une ligne, jamais le silence.
    wordsIgnored: (words: string) => `« ${words} » n'a rien changé : entourez seulement la pièce, ou essayez un autre mot.`,
    // Retours du build 5 (lot « résultats ») : surtitre de la grande carte en « Prix décroissant », seulement quand c'est vrai.
    mostExpensive: "Le plus cher",
    // Retours du build 5 (lot « résultats-données ») : le prix et le stock lus par notre serveur sur la page de la boutique
    // (components/shop-price-note.tsx, lib/shop-offer.ts), et la boutique de la marque de la pièce en premier (lib/price-first.ts).
    shopPrice: {
      label: "Prix lu sur le site",
      from: (price: string) => `à partir de ${price}`,
      stockSource: "d'après la page de la boutique",
    },
    brandStore: "Chez la marque",
    // Tailles lues sur la page de la boutique (components/shop-sizes.tsx ; présentation « B » validée le 30 décembre 2026).
    sizes: {
      title: "Tailles",
      titleOne: "Taille",
      more: (count: number) => `+ ${count} ${count > 1 ? "autres" : "autre"}`,
      // Lue d'un seul tenant par VoiceOver ; chaque liste est déjà écrite (« 36, 37 »), vide sans taille de cette sorte.
      spoken: (available: string, soldOut: string, unknown: string) =>
        [
          available ? `Tailles disponibles : ${available}.` : unknown ? null : "Aucune taille disponible.",
          soldOut ? `Épuisées : ${soldOut}.` : null,
          unknown ? `Sans précision : ${unknown}.` : null,
        ]
          .filter(Boolean)
          .join(" "),
    },
    // Relecture du lot : titre des cartes « sans prix » quand un prix lu sur le site s'y est écrit pendant la visite.
    morePiecesTitle: "Plus de propositions",
    // Build 7 : « Votre pièce » touchable (components/your-piece.tsx) : ouvre l'écran où l'on entoure, sur la même image.
    circleAgain: "Entourer à nouveau",
    circleAgainLabel: "Votre pièce, entourer à nouveau sur cette image",
    // Build 9 (lot 7a) : appui long sur « Votre pièce » venue de la recherche d'image d'iOS : une ligne locale, rien
    // n'est envoyé (tailles en pixels déjà mises en forme ; rang de l'appel d'iOS et nombre d'appels : inconnus sans le
    // petit fichier du Swift).
    captureReceived: (size: string, screen: string, call: number | null, calls: number | null) =>
      `Reçu d'iOS : ${size} px · écran ${screen}${call === null || calls === null ? "" : calls > 1 ? ` · appel ${call} sur ${calls}` : " · 1 appel"}`,
    captureReceivedUnknown: (screen: string) => `Reçu d'iOS : taille d'origine inconnue · écran ${screen}`,
    // Deuxième ligne (même appui long) : les mots qu'iOS associe à la sélection, gardés sur le téléphone seulement.
    captureWords: (words: string) => `Mots d'iOS : ${words}`,
    captureWordsNone: "Mots d'iOS : aucun",
  },
  // Une annonce gardée que la boutique a retirée (retour du fondateur, 30 décembre 2026) : components/gone-listing.tsx.
  goneListing: {
    note: "Cette annonce n'est plus en ligne.",
    findAgain: "Retrouver cette pièce",
    photoFailed: "La photo n'a pas pu être récupérée. Vérifiez votre connexion, puis réessayez.",
  },

  wishlistItem: {
    // Version 6 : à la suite du prix ; le prix du jour où elle a été gardée (barré), lu par VoiceOver.
    atShop: (shop: string) => `chez ${shop}`,
    keptPrice: (price: string) => `gardée à ${price}`,
    backLabel: "Retour aux Envies",
    remove: "Retirer de mes Envies",
    removeConfirm: "Retirer cette pièce de vos Envies ?",
    removed: "Retirée de vos Envies",
    removeError: "Le retrait a échoué. Réessayez.",
    notFound: "Cette envie n'est plus disponible",
    confirm: "Retirer",
    // Charte (R3) : la ligne sous la question, quand l'envie a une publication sur le profil.
    removeConfirmWithPost: "Sa publication sera aussi supprimée.",
    // Lot 5 : partager une envie, toujours par un geste volontaire.
    shareHint: "Vos Envies restent privées : rien n'est partagé sans votre accord.",
    // Charte (R30) : « Publier sur mon profil », le verbe de toute l'app.
    republishVisibility: "Publier sur mon profil, visible par :",
    republish: "Publier sur mon profil",
    republished: "Envie publiée sur votre profil",
    republishError: "La publication a échoué. Réessayez.",
    sharedState: (privacy: string) => `Sur votre profil, ${privacy}`,
    viewPost: "Voir la publication",
    shareAgainHint:
      "Pour changer qui la voit, modifiez la visibilité depuis la publication. Pour obtenir une nouvelle image, supprimez la publication puis republiez l'envie.",
    collectionsCell: "Collections",
    linkCopied: "Lien copié",
    shareMessage: (title: string, merchant: string | null) => `Une pièce repérée sur ${BRAND} : ${title}${merchant ? ` chez ${merchant}` : ""}`,
    affiliateMention: "(lien affilié)",
  },
  // Lot « Retrouver ses pièces » : toutes les recherches récentes (« Tout
  // voir ») et « Je l'ai achetée » depuis la fiche d'une envie.
  retrouverPieces: {
    recentLead: "Rouvrir ne compte pas dans vos recherches du jour.",
    recentLoadError: "Impossible d'afficher vos recherches récentes. Vérifiez votre connexion, puis réessayez.",
    today: "Aujourd'hui",
    yesterday: "Hier",
    alreadyInVault: "Déjà dans Mes achats",
    historySearchPlaceholder: "Une pièce, une marque, une boutique",
    historySearchLabel: "Rechercher dans vos recherches passées",
    historySearchClear: "Effacer la recherche",
    historyNoMatch: (q: string) => `Aucune recherche ne correspond à « ${q} ».`,
    historyEnd: "Fin de votre historique.",
    historyMoreFailed: "La suite de votre historique n'a pas pu être chargée.",
    historyLoading: "Chargement de votre historique",
    historyUnavailable: "La recherche dans votre historique n'est pas encore disponible. Réessayez un peu plus tard.",
    historyResultsShown: "Résultats de votre recherche affichés.",
    // Lot « finitions de l'œil » : texte d'attente court (champ étroit, texte agrandi).
    historySearchPlaceholderShort: "Rechercher",
    // Build 11 (croquis « Taper dans une recherche », validé le 14 décembre 2026) : toucher le champ de l'accueil
    // ouvre la recherche en haut de l'écran, avec « Annuler », la liste filtrée au-dessus du clavier.
    historySearchOpenHint: "Ouvre la recherche dans vos pièces spottées",
    historySearchCount: (n: number) => `Récemment spottées · ${n}`,
    historySearchCountLabel: (n: number) => `Récemment spottées, ${n} résultat${n > 1 ? "s" : ""}`,
    // Effacer l'historique de ses recherches (lot « effacer l'historique ») :
    // une recherche (appui long sur sa case), tout l'historique (lien « Effacer »
    // sur l'accueil, ligne dans Réglages), avec la même feuille de confirmation.
    eraseAllLink: "Effacer",
    // Lu par VoiceOver sur le lien « Effacer », à côté du titre de l'historique.
    eraseAllLinkLabel: "Effacer tout l'historique des recherches",
    eraseOneTitle: "Supprimer cette recherche ?",
    eraseAllTitle: "Effacer tout l'historique ?",
    // Ajouté quand des mots sont tapés dans le champ de l'historique.
    eraseAllWhileSearching: "Tout l'historique est effacé, pas seulement les recherches affichées.",
    eraseConfirm: "Effacer",
    eraseDoneOne: "Recherche supprimée",
    eraseDoneAll: "Historique effacé",
    eraseFailed: "L'effacement n'a pas abouti. Vérifiez votre connexion, puis réessayez.",
    eraseRunning: "Cette recherche est en cours : réessayez dans un instant.",
    eraseSettingsEntry: "Effacer l'historique des recherches",
    // Écran du résultat (posé par l'assemblage, dans le fichier d'un autre lot).
    eraseResultEntry: "Supprimer cette recherche",
    // Build 11, troisième vague (croquis 18 « Supprimer, alerte au centre », validé le 15 décembre 2026) : sur
    // l'iPhone, l'appui long sur une recherche ouvre le menu d'iOS (« Rouvrir », « Supprimer » en rouge), puis
    // l'alerte centrée d'iOS, courte ; la même alerte sur le site et Android (charte, R3).
    tileMenuOpen: "Rouvrir",
    eraseOneConfirm: "Supprimer",
    eraseOneAlertBody: "Elle disparaît de « Récemment spottées » et de votre historique.",
    eraseAllAlertBody: "Vos Envies et vos achats restent.",
    // Croquis 44 « Un historique qui raconte » (validé par le fondateur le 16 décembre 2026) : la mention de chaque case
    // (« Gardée » est result.kept) ; « −20 % » : l'écart avec votre seuil, comme dans Activité.
    tileNew: "Nouveau",
    tileBought: "Achetée",
    tileDrop: (percent: number) => `−${percent} %`,
    tileDropSpoken: (percent: number) => `Baisse de prix de ${percent} %`,
    // « Mes vidéos et photos » (build 7, lot « garder », app iPhone seulement) : les
    // vidéos et photos importées de TikTok ou d'Instagram, gardées sur le
    // téléphone jusqu'à 30 jours (jamais sur nos serveurs, jamais dans la
    // sauvegarde iCloud). La rangée de l'accueil, la feuille de l'appui long,
    // la ligne de Réglages, le lien des résultats (posé par le lot
    // « branchement ») et la phrase ajoutée aux feuilles d'effacement quand
    // quelque chose est gardé. Rien de tout cela ne s'affiche tant que rien n'est gardé.
    library: {
      title: "Mes vidéos et photos",
      // Sous chaque affiche, après le nom de la plateforme : combien de pièces y ont été cherchées.
      pieces: (count: number) => (count === 1 ? "1 pièce" : `${count} pièces`),
      // Lu par VoiceOver sur une affiche.
      posterLabel: (kind: "video" | "photo" | "photos", platform: string, handle: string | null, count: number) =>
        `${kind === "video" ? "Vidéo" : kind === "photo" ? "Photo" : "Photos"} ${platform}${handle ? ` de @${handle}` : ""}${count > 0 ? `, ${count === 1 ? "1 pièce cherchée" : `${count} pièces cherchées`}` : ""}`,
      removeAction: "Retirer de « Mes vidéos et photos »",
      removeTitle: (kind: "video" | "photo" | "photos") => (kind === "video" ? "Retirer cette vidéo ?" : kind === "photo" ? "Retirer cette photo ?" : "Retirer ces photos ?"),
      removedOne: "Retirée de « Mes vidéos et photos »",
      // Résultats, sous « Votre pièce » : rouvre la même publication, au même moment.
      another: (kind: "video" | "photo" | "photos") =>
        kind === "video" ? "Une autre pièce de cette vidéo\u00a0›" : kind === "photo" ? "Une autre pièce de cette photo\u00a0›" : "Une autre pièce de ces photos\u00a0›",
      anotherLabel: (kind: "video" | "photo" | "photos") =>
        kind === "video" ? "Une autre pièce de cette vidéo" : kind === "photo" ? "Une autre pièce de cette photo" : "Une autre pièce de ces photos",
      // Build 9 (lot « traces », branché) : plus aucun fichier de la plateforme n'est gardé ; « Mes vidéos et photos » garde
      // le lien de la publication, le moment spotté (instant, élément) et la copie de ce moment, sur ce téléphone.
      traces: {
        reopenHint: "Rouvre la publication au moment spotté.",
        // Charte d'homogénéité (R3, 16 décembre 2026) : l'alerte au centre, au plus une ligne courte, et son verbe.
        removeBody: (_kind: "video" | "photo" | "photos", _date: string) => "Vos recherches restent dans votre historique.",
        removeConfirm: "Retirer",
        settingsEntry: "Effacer « Mes vidéos et photos »",
        settingsHint: (count: number) => (count === 1 ? "1 publication, sur cet iPhone seulement, jusqu'à 30 jours." : `${count} publications, sur cet iPhone seulement, jusqu'à 30 jours.`),
        removeAllTitle: "Effacer « Mes vidéos et photos » ?",
        removeAllBody: "Votre historique ne change pas.",
        removeAllConfirm: "Tout effacer",
        removedAll: "« Mes vidéos et photos » est vide",
        eraseAllKept: "« Mes vidéos et photos » est aussi effacé.",
        eraseOneKept: "Son moment est aussi retiré de « Mes vidéos et photos ».",
      },
    },
  },
  // Lot 5 : envoyer une envie à une personne sur Spotto.
  sendPiece: {
    title: "Envoyer à…",
    back: "Retour",
    searchLabel: "Rechercher un profil",
    // Croquis 40 (16 décembre 2026) : les pièces reçues sont la puce « Reçues » d'Enregistrements.
    hint: "La personne retrouvera la pièce dans Enregistrements, sous « Reçues ». Certaines personnes n'acceptent que les pièces des comptes qu'elles suivent.",
    empty: "Aucun profil trouvé",
    searchError: "La recherche a échoué. Réessayez.",
    send: "Envoyer",
    sending: "Envoi…",
    sendTo: (name: string) => `Envoyer à ${name}`,
    sent: (name: string) => `Envoyée à ${name}`,
    sendError: "L'envoi a échoué. Réessayez.",
  },
  // Croquis 39 « Un seul Envoyer » (validé par le fondateur le 16 décembre 2026) : la feuille « Envoyer » d'une pièce,
  // la même partout (components/send-sheet.tsx). Glossaire (R30) : « Envoyer » à un membre, « Partager » hors de l'app.
  sendSheet: {
    title: "Envoyer",
    sendTo: (name: string) => `Envoyer à ${name}`,
    chooseFirst: "Choisissez d'abord une personne",
    peopleEmpty: "Cherchez un profil pour lui envoyer cette pièce.",
    peopleError: "Impossible de charger vos conversations. Cherchez un profil.",
    // « Publier sur mon profil », en un mot sous son icône (VoiceOver et le menu gardent la phrase).
    publish: "Publier",
    copyLink: "Copier le lien",
    shareTo: "Partager vers…",
    postSent: (name: string) => `Publication envoyée à ${name}`,
    postSentInvitation: (name: string) => `Invitation envoyée à ${name}, avec la publication`,
    // Croquis 59 : « Transférer » un message, à une ou plusieurs personnes.
    sendToMany: (n: number) => `Envoyer à ${n} personnes`,
    forwardPeopleEmpty: "Cherchez un profil pour lui transférer ce message.",
    forwarded: (name: string) => `Message transféré à ${name}`,
    forwardedInvitation: (name: string) => `Invitation envoyée à ${name}, avec le message`,
    forwardedMany: (n: number) => `Message transféré à ${n} personnes`,
    failedFor: (name: string, reason: string) => `${name} : ${reason}`,
  },
  // Lot messages : messages privés entre membres (l'onglet Messages, au milieu
  // de la barre du bas, croquis 53 du 16 décembre 2026 ; bouton « Message »
  // des profils, envie jointe).
  messages: {
    entryLabel: (n: number) => (n === 0 ? "Messages" : `Messages, ${n} non lu${n > 1 ? "s" : ""}`),
    title: "Messages",
    back: "Retour",
    // Croquis 58 « Messages : Principal et Demandes » (validé par le fondateur le 16 décembre 2026) : les invitations
    // reçues sont les « Demandes », à part ; la phrase du croquis, exacte : une demande vient d'un membre qui n'est pas
    // de vos amis (il peut vous suivre sans que vous le suiviez), et ne voit pas votre lecture avant votre accord.
    invitations: "Demandes",
    invitationsHint: "Ces personnes ne font pas partie de vos amis. Elles ne savent pas que vous avez lu leur message tant que vous ne l'acceptez pas.",
    conversations: "Conversations",
    // Croquis 58 : les deux pastilles sous la recherche ; « Demandes » porte leur nombre (cachées quand il n'y en a aucune).
    boxesLabel: "Conversations ou demandes",
    main: "Principal",
    requests: "Demandes",
    requestsLabel: (n: number) => `Demandes, ${n} en attente`,
    // Charte d'homogénéité (R16, croquis 26) : l'écran vide commun, un titre court, une phrase, une action.
    // Analyse « expérience », n° 21 (16 décembre 2026) : la phrase dit ce qui arrivera ici ; l'action est « Nouveau
    // message » (croquis 43), plus besoin de passer par un profil.
    emptyTitle: "Aucune conversation",
    emptyBody: "Écrivez à un membre ou envoyez-lui une pièce.",
    loadError: "Impossible de charger vos messages.",
    loadMore: "Afficher les conversations plus anciennes",
    rowLabel: (name: string, preview: string, unread: boolean) => `${name}${unread ? ", non lu" : ""}. ${preview}`,
    previewMine: (text: string) => `Vous : ${text}`,
    previewWish: "Envie partagée",
    previewInvitationSent: "Invitation envoyée, en attente de réponse",
    // Le même aperçu, écrit dans la liste : court, jamais coupé (VoiceOver lit la phrase entière).
    previewInvitationShort: "Invitation en attente",
    hiddenMessage: "Message indisponible",
    messageButton: "Message",
    messageButtonLabel: (name: string) => `Écrire à ${name}`,
    placeholder: "Écrire un message…",
    send: "Envoyer",
    sendError: "L'envoi a échoué. Réessayez.",
    attachWish: "Joindre une envie",
    removeWish: "Retirer l'envie jointe",
    attachedWish: (title: string) => `Envie jointe : ${title}`,
    attachedWishKind: "Envie jointe",
    invitationNotice: (name: string) =>
      `Ce premier message est une invitation : ${name} pourra l'accepter ou la refuser. Vous ne pourrez plus écrire avant sa réponse.`,
    waitingNotice: (name: string) => `Invitation envoyée. Vous pourrez écrire de nouveau quand ${name} l'aura acceptée.`,
    notAllowedNotice: (name: string) => `${name} ne reçoit pas de messages de votre part pour le moment.`,
    answerNotice: (name: string) => `${name} vous invite à discuter. Acceptez pour lui répondre.`,
    accept: "Accepter",
    decline: "Refuser",
    block: "Bloquer",
    accepted: "Invitation acceptée",
    declined: "Invitation refusée",
    // Charte d'homogénéité (R3) : l'alerte au centre, la question, une ligne, le verbe en rouge.
    declineConfirm: "Refuser cette invitation ?",
    declineConfirmLine: "Cette personne n'en sera pas prévenue.",
    declineConfirmCta: "Refuser",
    actionError: "Votre réponse n'a pas pu être envoyée. Réessayez.",
    loadConversationError: "Impossible de charger cette conversation.",
    loadingConversation: "Chargement de la conversation",
    notFound: "Cette conversation n'est pas disponible",
    loadOlder: "Afficher les messages précédents",
    emptyThread: "Aucun message pour l'instant.",
    // Lot « messages vus » : sous votre dernier message d'une conversation
    // ouverte. « Vu » : l'autre membre a ouvert la conversation depuis.
    receiptSeen: "Vu",
    receiptSent: "Envoyé",
    // Lus par VoiceOver à la place de « Vu » et « Envoyé ».
    receiptSeenLabel: (name: string) => `Votre dernier message a été vu par ${name}`,
    receiptSentLabel: "Votre dernier message est envoyé",
    messageOptions: "Options pour ce message",
    // Lu par VoiceOver après le nom du bouton « ••• » d'un message reçu.
    messageOptionsHint: "Répondre à ce message, le copier, le transférer ou le signaler",
    reportMessage: "Signaler ce message",
    more: "Signaler ou bloquer",
    // L'appui long sur une conversation de la liste (R4) : voir le profil de l'autre membre.
    viewProfile: "Voir le profil",
    wishLabel: (title: string) => `Envie : ${title}`,
    chooseTitle: "Envoyer dans…",
    chooseHint: "Vous pourrez ajouter un mot avant d'envoyer l'envie.",
    chooseEmpty: "Aucune conversation pour l'instant. Cherchez une personne ci-dessus pour lui écrire.",
    chooseLabel: (name: string) => `Envoyer à ${name}`,
    pickerTitle: "Joindre une envie",
    pickerEmptyTitle: "Aucune envie pour l'instant",
    pickerEmpty: "Gardez une pièce depuis un résultat pour pouvoir la partager.",
    pickerError: "Impossible de charger vos Envies.",
    pickerClose: "Fermer",
    pickWish: (title: string) => `Joindre ${title}`,
    pickerLoadMore: "Afficher la suite",
    // « Envoyer à un ami » depuis l'écran Résultat : une proposition d'une de
    // vos recherches part dans une conversation, sans être gardée dans vos Envies.
    chooseHintPiece: "Vous pourrez ajouter un mot avant d'envoyer la pièce.",
    chooseSomeoneElse: "Écrire à une autre personne",
    // Glossaire (R30, charte du 16 décembre 2026) : toujours « Rechercher un profil ».
    chooseSearchLabel: "Rechercher un profil",
    chooseSearchEmpty: "Aucun profil trouvé",
    chooseSearchError: "La recherche a échoué. Réessayez.",
    attachedPiece: (title: string) => `Pièce jointe : ${title}`,
    attachedPieceKind: "Pièce jointe",
    attachedPieceFallback: "Pièce de votre recherche",
    removePiece: "Retirer la pièce jointe",
    pieceSent: (name: string) => `Pièce envoyée à ${name}`,
    pieceSentInvitation: (name: string) => `Invitation envoyée à ${name}, avec la pièce`,
    // Croquis 53 (validé par le fondateur le 16 décembre 2026) : le champ « Rechercher » au-dessus des conversations de
    // l'onglet Messages ; il filtre, sur le téléphone, celles déjà chargées, par nom ou nom d'utilisateur.
    search: "Rechercher",
    searchLabel: "Rechercher une conversation",
    searchEmpty: "Aucune conversation trouvée",
    // Croquis 43 (validé par le fondateur le 16 décembre 2026) : le crayon en haut à droite de la liste, et le titre du
    // choix de la personne à qui écrire.
    newMessage: "Nouveau message",
  },
  // Lot notifications : être prévenu des nouveaux messages sur l'iPhone
  // (feuille d'explication avant l'autorisation d'iOS, interrupteur des Réglages).
  push: {
    offerTitle: "Activer les notifications des messages ?",
    offerBody:
      `${BRAND} peut vous envoyer une notification quand quelqu'un vous écrit ou vous invite à discuter. Elle dit seulement qui vous écrit, jamais ce qu'il vous écrit.`,
    offerSettingsHint: "Vous pourrez les arrêter à tout moment dans Réglages.",
    offerAccept: "Activer les notifications",
    offerLater: "Plus tard",
    offerClose: "Fermer",
    enabling: "Activation…",
    enabled: "Notifications activées",
    deniedHint:
      `Les notifications de ${BRAND} sont désactivées dans les Réglages de l'iPhone. Pour les recevoir, ouvrez Réglages, puis ${BRAND}, puis Notifications.`,
    openSettings: "Ouvrir les Réglages de l'iPhone",
    openSettingsFailed: `Les Réglages de l'iPhone n'ont pas pu s'ouvrir : passez par l'app Réglages, puis ${BRAND}.`,
    failed: "Les notifications n'ont pas pu être activées. Vérifiez votre connexion, puis réessayez.",
    settingTitle: "Notifications de messages",
    settingSwitchLabel: "Recevoir une notification pour chaque nouveau message",
    settingOn: "Activées : une notification vous prévient d'un nouveau message ou d'une invitation, avec le nom de la personne, jamais le contenu.",
    settingOff: `Désactivées : vous voyez vos nouveaux messages en ouvrant ${BRAND}.`,
    settingFailed: "Votre choix n'a pas pu être enregistré. Réessayez.",
  },
  // L'alerte écrite dans la page, sur une ligne sous la pièce (retour du fondateur sur le build 15, point 10 ; croquis validé
  // le 28 décembre 2026) : components/price-alert-card.tsx.
  alertCard: {
    title: "Fixez votre prix, on vous prévient",
    closeHint: "Referme sans rien changer.",
    shopPrice: "Le prix d'aujourd'hui",
    below: (share: number, price: string) => `${share} % de moins que ${price} aujourd'hui`,
    priceCta: (price: string) => `Me prévenir sous ${price}`,
    dropCta: "Me prévenir dès qu'il baisse",
    priceOn: (price: string) => `On vous prévient sous ${price}`,
    dropOn: "On vous prévient s'il baisse",
    choose: "Fixer un prix",
    edit: "Modifier",
    editLabel: "Modifier l'alerte",
    stop: "Ne plus me prévenir",
    stopShort: "Arrêter",
    soldOut: "Épuisée pour l'instant",
    restock: "Me prévenir de son retour",
    restockShort: "Me prévenir",
    restockOn: "On vous prévient de son retour",
    rulerLabel: "Votre prix",
  },
  // Lot 2 : alertes prix et stock (cloche des envies, Réglages, « Plus
  // disponible »). « Épuisé » est construit mais caché (SOLD_OUT_ALERTS_VISIBLE).
  wishAlerts: {
    kinds: { price_drop: "Baisse de prix", restock: "Retour en stock", sold_out: "Épuisé" },
    kindsInline: { price_drop: "baisse de prix", restock: "retour en stock", sold_out: "épuisé" },
    kindHints: {
      price_drop: "Quand son prix passe sous le seuil que vous choisissez, dans cette boutique.",
      restock: "Quand elle revient en stock dans cette boutique.",
      sold_out: "Quand elle est épuisée dans cette boutique.",
    },
    lastJoin: (first: string, last: string) => `${first} et ${last}`,
    bellOff: "Créer une alerte",
    bellOn: (kinds: string) => `Alerte : ${kinds}`,
    bellOffLabel: (title: string) => `Créer une alerte pour ${title}`,
    bellOnLabel: (title: string, kinds: string) => `Alerte activée pour ${title} : ${kinds}. Toucher pour la modifier`,
    // Charte (R7) : le libellé court de la cloche dans la rangée d'actions de la fiche d'une envie.
    cellOff: "Alerte",
    cellOn: "Alerte activée",
    // Croquis 56 « Le petit message » (validé par le fondateur le 16 décembre 2026) : la cloche coupée depuis la fiche
    // change de libellé (et se barre), sans message ; VoiceOver l'entend aussi.
    cellCut: "Alerte coupée",
    sheetTitle: "Alerte pour cette pièce",
    sheetIntro:
      `${BRAND} vous prévient quand cette pièce est vue dans la même boutique, sous votre prix ou de nouveau en stock. Personne ne sait qui l'a cherchée, ni qui la suit.`,
    // Version 6 : la phrase qui protège, seule à l'écran ; le texte entier derrière « En savoir plus ».
    sheetPrivacy: "Personne ne sait qui l'a cherchée, ni qui la suit.",
    // Nouvelle version (0041) : « Prévenez-moi si le prix passe sous [ ] € ».
    targetLabel: "Prévenez-moi si le prix passe sous",
    targetFieldLabel: (currency: string) => `Seuil de prix, en ${currency}`,
    // Retour du fondateur sur le build 13 (26 décembre 2026) : « l'alerte est pour un prix égal à celui affiché en
    // boutique » ; l'indication dit ce que ce prix veut dire, et trois choix évitent de taper un montant.
    targetHintLast: "C'est le prix de la boutique : l'alerte part dès qu'il baisse.",
    targetHintNone: "Sans prix indiqué, le premier prix vu servira de seuil.",
    // Revue : chaque indication dit d'où vient le prix affiché.
    targetHintSaved: "Votre seuil enregistré.",
    targetHintSavedWithLast: (price: string) => `Votre seuil enregistré. Dernier prix vu : ${price}.`,
    targetHintEmptyLast: (price: string) => `Sans prix indiqué, le dernier prix vu (${price}) servira de seuil.`,
    targetHintNoCountry:
      "Le premier prix vu en France, au Royaume-Uni, en Suisse ou aux États-Unis servira de seuil ; vous pourrez ensuite le baisser.",
    targetInvalid: "Indiquez un prix, par exemple 89,90.",
    keyboardDone: "OK",
    // La fiche d'une envie dit ce qui a changé (la notification reste générique).
    lastSeenPrice: (price: string) => `Dernier prix vu : ${price}`,
    // Version 6 : sans le montant, quand il est déjà écrit en grand juste au-dessus.
    lastSeenShort: "Dernier prix vu",
    stockAvailable: "Disponible",
    stockSoldOut: "Épuisée",
    // Version 6 : à la suite de « Dernier prix vu », sous le prix (VoiceOver lit « Épuisée »).
    stockNone: "Indisponible",
    switchTurnsOn: "Cela active aussi « Alertes prix et stock » dans Réglages.",
    iphoneOnly: `Les notifications des alertes arrivent sur l'app ${BRAND} pour iPhone.`,
    save: "Enregistrer",
    saved: "Alerte enregistrée",
    saveError: "Votre choix n'a pas pu être enregistré. Vérifiez votre connexion, puis réessayez.",
    notTrackable: "Cette pièce ne peut pas être suivie : sa boutique ou son produit n'est pas reconnu.",
    bought: "Cette pièce est dans vos achats : aucune alerte ne partira pour elle.",
    tooManyChanges: "Vous avez modifié beaucoup d'alertes : réessayez dans un moment.",
    pushOfferTitle: "Recevoir les alertes sur cet iPhone ?",
    pushOfferBody:
      `${BRAND} peut vous envoyer une notification quand une envie que vous suivez passe sous votre prix ou revient en stock. Elle ne dit ni la pièce, ni la boutique, ni le prix : vous voyez le détail en l'ouvrant. Jamais qui l'a cherchée.`,
    // Croquis 30 « Alertes de prix qui préviennent » (validé par le fondateur le 16 décembre 2026) : juste après le premier
    // « Garder » qui allume l'alerte, une phrase, puis la demande d'iOS ; jamais au lancement.
    keepPushOfferTitle: "Gardée. On vous prévient si le prix baisse ?",
    keepPushOfferBody: (price: string | null) => (price ? `Une notification quand son prix passe sous ${price}. Rien d'autre.` : "Une notification quand son prix baisse. Rien d'autre."),
    settingTitle: "Alertes prix et stock",
    settingSwitchLabel: "Recevoir les alertes prix et stock de vos envies",
    settingOn: `Activées : ${BRAND} vous prévient pour les envies dont vous avez activé l'alerte.`,
    settingOnShort: `${BRAND} vous prévient pour les envies dont l'alerte est activée. Pour en régler une, touchez sa cloche dans vos Envies.`,
    settingOff: "Désactivées : aucune alerte ne vous est envoyée. Pour suivre une envie, touchez sa cloche.",
    settingFailed: "Votre choix n'a pas pu être enregistré. Réessayez.",
    // Nouvelle version (0041) : un réglage à part, allumé par défaut.
    helpOthersTitle: "Aider les autres membres",
    helpOthersSwitchLabel: "Aider les alertes des autres membres avec vos recherches et vos signalements",
    helpOthersOn: "Vos recherches et vos signalements « Plus disponible » aident, sans votre nom, les alertes des autres membres.",
    helpOthersOff: "Désactivé : vos recherches et vos signalements ne servent qu'à vos propres envies. Vos alertes continuent de marcher.",
    devicePushOff: "Les notifications des alertes sont désactivées sur cet iPhone.",
    devicePushTurnOn: "Recevoir les notifications sur cet iPhone",
    reportLink: "Plus disponible ?",
    reportLinkLabel: (title: string) => `Signaler que ${title} n'est plus disponible`,
    reportTitle: "Cette pièce n'est plus disponible ?",
    // Nouvelle version (0041) : un signalement seul ne change que vos envies ;
    // celles des autres une fois la pièce signalée par trois membres d'affilée.
    reportBody:
      "Notée épuisée dans vos Envies, puis chez les autres une fois que trois membres l'ont signalée d'affilée. Personne ne saura que c'est vous.",
    reportConfirm: "Oui, plus disponible",
    reportDone: "Merci, c'est noté",
    reportLimit: "Vous avez signalé beaucoup de pièces aujourd'hui. Réessayez demain.",
    reportNotTrackable: "Cette pièce ne peut pas être signalée : sa boutique ou son produit n'est pas reconnu.",
    reportNotFound: "Cette pièce est introuvable.",
    reportError: "Le signalement n'a pas pu être envoyé. Vérifiez votre connexion, puis réessayez.",
    // Parcours 3 : la baisse de prix se voit dans l'app (grille des Envies,
    // fiche d'une Envie), même interrupteur « Alertes prix et stock » coupé.
    priceDrop: "Baisse de prix",
    // La baisse avec son prix, lue par VoiceOver (une virgule plutôt que « · » ; analyse VoiceOver du 16 décembre 2026).
    priceDropAtSpoken: (price: string) => `baisse de prix : ${price}`,
    // Lot « alertes visibles » : les nouveautés en tête de vos Envies. Chaque
    // ligne dit le prix vu, son jour et sa boutique ; l'écart est celui avec
    // votre seuil (jamais « promotion » ni prix barré).
    newsTitle: (count: number) => (count === 1 ? "1 nouveauté" : `${count} nouveautés`),
    newsSource: `Repérées par ${BRAND}.`,
    newsPriceDrop: (title: string, price: string, gap: string, day: string, shop: string | null) =>
      shop ? `${title} : ${price}, ${gap} sous votre seuil, prix vu le ${day} chez ${shop}` : `${title} : ${price}, ${gap} sous votre seuil, prix vu le ${day}`,
    newsRestock: (title: string, day: string, shop: string | null) =>
      shop ? `De nouveau disponible : ${title}, vu le ${day} chez ${shop}` : `De nouveau disponible : ${title}, vu le ${day}`,
    // Version 6 : un retour en stock, sous le nom de la pièce (VoiceOver lit la phrase entière au-dessus).
    newsRestockShort: "De nouveau disponible",
    newsOpenHint: "Ouvre cette envie",
    newsHide: "Masquer",
    newsHideLabel: "Masquer les nouveautés",
    newsTabLabel: (tab: string) => `${tab}, avec des nouveautés`,
    // Croquis 30 « Alertes de prix qui préviennent » (validé par le fondateur le 16 décembre 2026) : les baisses de prix
    // dans Activité, la boutique et le jour ; l'écart est celui avec VOTRE seuil. Version 6 : une phrase, sans flèche.
    activityDropsTitle: "Baisses de prix",
    dropChange: (from: string, to: string, percent: number | null) => (percent ? `${to}, ${percent} % sous votre seuil de ${from}` : `${to}, sous votre seuil de ${from}`),
    dropMeta: (shop: string | null, day: string) => (shop ? `chez ${shop}, ${day}` : day),
    dropLabel: (title: string, price: string, threshold: string, shop: string | null, day: string) =>
      `${title} : ${price}, sous votre seuil de ${threshold}${shop ? `, chez ${shop}` : ""}, ${day}`,
    newsToday: "aujourd'hui",
    newsYesterday: "hier",
  },
  // Lot collections : collections d'envies, privées ou montrées aux amis
  // (puces de l'écran Envies, « Ajouter à une collection », profil d'un ami).
  collections: {
    all: "Toutes",
    chipsLabel: "Afficher une collection",
    chipLabel: (name: string, shared: boolean) => (shared ? `${name}, visible par vos amis` : name),
    sharedBadge: "Amis",
    newCollection: "Nouvelle collection",
    // Croquis 57 « Les Collections dans Envies » (validé par le fondateur le 16 décembre 2026) : la rangée « Mes
    // collections » en haut des Envies (« + Nouvelle », puis une carte par collection), et « Tout voir » vers la liste.
    rowTitle: "Mes collections",
    newShort: "Nouvelle",
    count: (n: number) => `${n} collection${n > 1 ? "s" : ""}`,
    seeAll: "Tout voir",
    seeAllLabel: "Voir toutes vos collections",
    nameLabel: "Nom de la collection",
    nameCounter: (n: number, max: number) => `${n} / ${max} caractères`,
    create: "Créer",
    created: "Collection créée",
    save: "Enregistrer",
    renamed: "Collection renommée",
    cancel: "Annuler",
    close: "Fermer",
    saveError: "L'enregistrement a échoué. Réessayez.",
    actionError: "La collection n'a pas pu être modifiée. Réessayez.",
    loadError: "Impossible de charger vos collections.",
    emptyTitle: "Aucune envie ici pour l'instant",
    empty: "Ouvrez une envie et touchez « Ajouter à une collection ».",
    privateState: "Privée : vous seul la voyez.",
    // Version 6 : la même chose en deux mots, sous le nom d'une collection.
    friendsShort: "Visible par vos amis",
    friendsState: "Visible par vos amis (les membres que vous suivez et qui vous suivent).",
    manage: "Gérer",
    manageTitle: "Gérer la collection",
    visibilityTitle: "Qui la voit",
    visibilityPrivate: "Privée",
    visibilityFriends: "Mes amis",
    shareConfirmTitle: "Montrer cette collection à vos amis ?",
    shareConfirm:
      "Vos amis, c'est-à-dire les membres que vous suivez et qui vous suivent, verront le nom de la collection et, pour chaque envie, son titre, son image, son prix et le lien vers la boutique. Jamais vos notes. Vous pourrez la rendre privée à tout moment.",
    shareConfirmCta: "Montrer à mes amis",
    delete: "Supprimer la collection",
    // Charte (R3) : l'alerte au centre, la question en titre et une ligne dessous.
    deleteTitle: "Supprimer cette collection ?",
    deleteLine: "Ses envies restent dans vos Envies.",
    deleteConfirmCta: "Supprimer",
    deleted: "Collection supprimée",
    // Croquis 41 : retirer une envie de la collection affichée (elle reste dans vos Envies), avec « Annuler » 4 s.
    removeFromCollection: "Retirer de cette collection",
    removedFromCollection: (name: string) => `Retirée de « ${name} »`,
    removeFromCollectionError: "L'envie n'a pas pu être retirée de la collection. Réessayez.",
    addToCollection: "Ajouter à une collection",
    sheetTitle: "Ajouter à une collection",
    sheetHint: "Une envie peut être dans plusieurs collections. Celles marquées « Amis » sont visibles par vos amis.",
    sheetEmpty: "Aucune collection pour l'instant : créez la première.",
    sheetDone: "OK",
    saved: "Collections enregistrées",
    friendSection: "Collections",
    friendSectionHint: (name: string) => `Les envies que ${name} montre à ses amis.`,
    itemCount: (n: number) => `${n} envie${n > 1 ? "s" : ""}`,
    // Version 6 : sous la couverture d'une collection sans envie.
    itemCountNone: "Vide",
    openCollection: (name: string, n: number) => `${name}, ${n} envie${n > 1 ? "s" : ""}`,
    back: "Retour",
    by: (name: string) => `Collection de ${name}`,
    notFound: "Cette collection n'est pas disponible",
    friendEmpty: "Aucune envie dans cette collection pour l'instant",
    loadMore: "Afficher la suite",
    loadMoreError: "La suite n'a pas pu être chargée. Réessayez.",
    keep: "Garder",
    keepLabel: (title: string) => `Garder ${title} dans mes Envies`,
    kept: "Ajoutée à vos Envies",
    alreadyKept: "Déjà dans vos Envies",
    keepError: "La pièce n'a pas pu être ajoutée à vos Envies. Réessayez.",
    talk: "En parler",
    talkLabel: (title: string, name: string) => `Parler de ${title} avec ${name}`,
    // Lot modération des collections : signaler la collection d'un ami ; la sienne, masquée par la modération.
    report: "Signaler cette collection",
    options: "Options de la collection",
    optionsLabel: (name: string) => `Options de la collection ${name} : la signaler, bloquer ce compte`,
    hiddenBadge: "Masquée",
    hiddenChipLabel: (name: string) => `${name}, masquée par la modération`,
    hiddenState: "Masquée par la modération : vos amis ne la voient plus.",
    hiddenCannotShare: "Cette collection a été masquée par la modération : vous ne pouvez pas la montrer à vos amis.",
    // Retours du build 2 (Envies compactes) : le bouton « … » au bout des puces, pour la collection choisie.
    ownOptionsLabel: (name: string) => `Options de la collection ${name}`,
    ownOptionsPosts: "Publications rangées ici",
    // Étagères des amis (refonte) : là où vous rangez une envie, quand « Montrer mes Envies à mes amis » est allumé.
    privateNotOnShelf: "Une envie rangée dans une collection « Privée » n'apparaît pas dans les Envies que voient vos amis, sauf si elle est aussi dans une collection « Mes amis ».",
  },
  // Lot 5 : pièces reçues (croquis 40, 16 décembre 2026 : la puce « Reçues » d'Enregistrements).
  received: {
    // Charte (R16, croquis 26) : l'écran vide commun, un titre court puis une phrase.
    emptyTitle: "Aucune pièce reçue pour l'instant",
    empty: "Quand une personne vous enverra une pièce, elle apparaîtra ici.",
    loadError: "Impossible de charger les pièces reçues.",
    loadMore: "Afficher la suite",
    loadMoreError: "La suite n'a pas pu être chargée. Réessayez.",
    from: (name: string) => `De ${name}`,
    options: (title: string) => `Options pour ${title}`,
    report: "Signaler cette pièce",
    // Charte (R3, R30) : la copie de l'image est effacée, donc « Supprimer » ; la question tient en un titre.
    remove: "Supprimer cette pièce",
    removeConfirm: "Supprimer cette pièce ?",
    removeConfirmCta: "Supprimer",
    removed: "Pièce supprimée",
    removeError: "La pièce n'a pas pu être supprimée. Réessayez.",
  },
  // Version 8 (demande du fondateur, 23 décembre 2026) : toutes les pièces envoyées dans une conversation, dans les deux
  // sens, ouvertes depuis la barre de la conversation (app/(app)/pieces-echangees.tsx).
  exchanged: {
    title: "Pièces échangées",
    openHint: "Toutes les pièces envoyées dans cette conversation.",
    tabsLabel: "Pièces à afficher",
    all: "Toutes",
    received: "Reçues",
    sent: "Envoyées",
    emptyTitle: "Aucune pièce échangée",
    empty: (name: string) => `Les pièces que vous vous envoyez, vous et ${name}, se retrouveront ici.`,
    emptyReceived: (name: string) => `${name} ne vous a pas encore envoyé de pièce.`,
    emptySent: (name: string) => `Vous n'avez pas encore envoyé de pièce à ${name}.`,
    loadError: "Impossible de charger les pièces échangées.",
    receivedDay: (day: string) => `Reçue ${day}`,
    sentDay: (day: string) => `Envoyée ${day}`,
    // Une date dans la phrase : « Reçue le 9 nov. ».
    onDate: (date: string) => `le ${date}`,
  },
  // Croquis 40 « Un seul endroit pour ce qu'on garde » (validé par le fondateur le 16 décembre 2026) : Enregistrements,
  // ouvert depuis Profil › Envies, comme les « Enregistrements » d'Instagram ; une puce par sorte de chose gardée.
  savedHub: {
    title: "Enregistrements",
    chipsLabel: "Sections d'Enregistrements",
    pieces: "Pièces",
    posts: "Publications",
    collections: "Collections",
    received: "Reçues",
    entryHint: "Vos pièces, publications enregistrées, collections et pièces reçues.",
    // La puce Collections sans aucune collection (croquis 26 : un titre court, une phrase, UNE action). Analyse
    // « expérience », n° 21 : la phrase montre à quoi sert une collection (des exemples, puis le partage aux amis).
    collectionsEmptyTitle: "Aucune collection pour l'instant",
    collectionsEmpty: "Un voyage, un mariage, une saison : réunissez vos envies par projet, et montrez-les à vos amis si vous le souhaitez.",
  },
  feed: {
    emptyTitle: "Votre fil est encore calme",
    emptyBody: "Suivez des profils pour voir leurs publications ici.",
    emptyFind: "Rechercher des profils",
    title: "Fil",
    loadError: "Impossible de charger le fil.",
    // Build 11 (erreurs, R26) : le cœur d'une publication revient en arrière, et le dit.
    likeError: "Votre j'aime n'a pas pu être enregistré. Réessayez.",
    // Retours du build 2 : la pastille en forme de champ de recherche, en haut du Fil (elle remplace « Profils »).
    searchProfiles: "Rechercher un profil",
    searchProfilesHint: "Ouvre la recherche de profils, par nom ou nom d'utilisateur",
  },
  comments: {
    title: "Commentaires",
    countLabel: (n: number) => (n === 0 ? "Commenter" : `${n} commentaire${n > 1 ? "s" : ""}`),
    placeholder: "Ajouter un commentaire…",
    send: "Publier",
    empty: "Aucun commentaire pour l'instant.",
    delete: "Supprimer",
    deleteConfirm: "Supprimer ce commentaire ?",
    deleted: "Commentaire supprimé",
    error: "L'envoi a échoué. Réessayez.",
    loadError: "Impossible de charger les commentaires.",
    more: "Plus d'options sur ce commentaire",
    linkCopied: "Lien de la publication copié",
    showMore: "Voir les commentaires suivants",
  },
  postDetail: {
    title: "Publication",
    visibilityMenu: "Visibilité",
    visibilityChanged: (label: string) => `Visibilité : ${label}`,
    visibilityError: "La modification a échoué. Réessayez.",
    delete: "Supprimer la publication",
    deleteTitle: "Supprimer cette publication ?",
    deleteConfirm: "Ses j'aime seront aussi supprimés.",
    deleteConfirmPurchase: "La pièce reste dans vos achats.",
    deleteConfirmWish: "La pièce reste dans vos Envies.",
    deleted: "Publication supprimée",
    deleteError: "La suppression a échoué. Réessayez.",
    notFound: "Cette publication n'est pas disponible",
    confirm: "Supprimer",
  },
  userProfile: {
    followers: (n: number) => `${n.toLocaleString("fr-FR")} abonné${n > 1 ? "s" : ""}`,
    following: (n: number) => `${n.toLocaleString("fr-FR")} abonnement${n > 1 ? "s" : ""}`,
    follow: "Suivre",
    // Le bouton d'abonnement d'une liste, lu par VoiceOver avec le nom (« Suivre : Marie ») : sans lui, « Suivre,
    // bouton » revenait à chaque ligne (analyse VoiceOver du 16 décembre 2026). Le mot visible reste au début.
    followButtonFor: (action: string, name: string) => `${action} : ${name}`,
    unfollowHint: "Touchez pour ne plus suivre",
    followError: "L'abonnement n'a pas pu être changé. Réessayez.",
    posts: "Publications",
    notFound: "Ce profil n'est pas disponible",
    loadError: "Impossible de charger ce profil.",
    more: "Signaler ou bloquer",
    // Lot « étagères des amis » : l'état vide nomme la personne (vrai aussi quand ses publications sont privées).
    noPostsNamed: (name: string) => `${name} n'a encore rien publié`,
  },
  wishlist: {
    title: "Envies",
    // Croquis 51 « Envies vides : donner envie de garder » (validé par le fondateur le 16 décembre 2026) : le titre dit
    // ce qu'on y gagne, la phrase comment ; une seule action, « Spotter une pièce ».
    emptyTitle: "Gardez une pièce, on surveille son prix",
    empty: `Touchez « Garder » sous un résultat : si son prix baisse, ${BRAND} vous prévient.`,
    emptyCta: "Spotter une pièce",
    loadError: "Impossible de charger vos Envies.",
    privateNote: "Vos Envies sont privées : rien n'est partagé sans votre accord.",
    // Lot collections : quand les collections sont disponibles.
    privateNoteCollections: "Vos Envies sont privées, sauf celles que vous rangez dans une collection montrée à vos amis.",
    // Charte (R4) : l'appui long sur une envie de la grille.
    openWish: "Ouvrir",
    // Recherche, tri et total (2026-11-09, lib/wishlist-view.ts). Textes à valider.
    searchPlaceholder: "Rechercher par nom ou boutique",
    searchLabel: "Rechercher dans vos Envies, par nom ou par boutique",
    searchInCollection: "Rechercher dans la collection",
    clearSearch: "Effacer la recherche",
    searchEmptyTitle: "Aucun résultat",
    searchEmpty: (query: string, inCollection: boolean) =>
      inCollection ? `Aucune envie de cette collection ne correspond à « ${query} ».` : `Aucune envie ne correspond à « ${query} ».`,
    sortLabel: "Trier vos Envies",
    sortRecent: "Récentes",
    sortPriceAsc: "Prix croissant",
    sortPriceDesc: "Prix décroissant",
    // Total des envies affichées, dans la devise la plus fréquente, sans conversion.
    totalLine: (n: number, total: string, scope: "all" | "collection" | "search") =>
      `${n} ${n > 1 ? "envies" : "envie"}${scope === "search" ? (n > 1 ? " trouvées" : " trouvée") : scope === "collection" ? " dans cette collection" : ""}, total ${total}`,
    noPriceLine: (n: number, scope: "all" | "collection" | "search") =>
      `${n} ${n > 1 ? "envies" : "envie"}${scope === "search" ? (n > 1 ? " trouvées" : " trouvée") : scope === "collection" ? " dans cette collection" : ""}, aucun prix indiqué`,
    totalOtherCurrency: (n: number) => (n > 1 ? `+ ${n} dans d'autres devises` : "+ 1 dans une autre devise"),
    totalWithoutPrice: (n: number) => `+ ${n} sans prix`,
    totalLoading: "Calcul du total…",
    // Au-delà de 500 envies, ou si une page n'a pas pu être lue.
    partialNote: (n: number) => `Calculé sur les ${n} envies chargées : faites défiler pour voir les suivantes.`,
    // Retours du build 2 (Envies compactes) : la phrase de confidentialité derrière un cadenas, la recherche
    // derrière une loupe, le tri dans un bouton. Titre neutre : il restera vrai le jour où vos amis pourront voir vos Envies.
    privacyTitle: "Qui voit vos Envies",
    sortShort: { recent: "Récentes", price_asc: "Prix croissant", price_desc: "Prix décroissant" },
    sortButtonLabel: (current: string) => `Trier, actuellement : ${current}`,
    // Lot « étagères des amis » : la phrase quand « Montrer mes Envies à mes amis » est allumé.
    privateNoteFriends: "Vos amis voient vos Envies, sauf celles rangées seulement dans des collections « Privée ». Vous pouvez désactiver ce partage dans Réglages.",
    // Refonte : « Montrer mes Envies à mes amis » éteint.
    privateNoteOff: "Vous avez désactivé « Montrer mes Envies à mes amis » : vos Envies sont privées, sauf celles que vous rangez dans une collection « Mes amis ».",
  },
  profile: {
    // Décision du fondateur (16 décembre 2026) : « Vault » devient « Mes achats » partout où on le lit (le nom des routes
    // et du code reste). Sur son profil, la section s'appelle « Mes achats » ; sous un compteur et sur le profil d'un ami,
    // « Achats » (« Mes » y serait faux).
    vault: "Mes achats",
    purchases: "Achats",
    lifestyle: "Lifestyle",
    // Charte (R14) : le nom du choix Mes achats · Lifestyle · Envies pour VoiceOver.
    tabsLabel: "Sections du profil",
    posts: "Publications",
    // Les deux compteurs du profil, chacun lu d'un seul arrêt par VoiceOver (« 12 achats ») : le nombre et son nom se
    // lisaient séparément (analyse VoiceOver du 16 décembre 2026).
    purchasesCount: (n: number) => `${n.toLocaleString("fr-FR")} achat${n > 1 ? "s" : ""}`,
    postsCount: (n: number) => `${n.toLocaleString("fr-FR")} publication${n > 1 ? "s" : ""}`,
    verified: "Achat vérifié",
    // Tant que la boutique peut encore refuser la vente (consigne du fondateur, 30 décembre 2026) : jamais « vérifié » ni
    // « confirmé », et jamais de coche. La phrase entière sur la fiche, les deux mots là où la place manque.
    reported: "Achat signalé par la boutique",
    reportedShort: "Achat signalé",
    followers: "Abonnés",
    followingCount: "Abonnements",
    // Charte (R16, croquis 26) : l'écran vide commun, un titre court, une phrase et UNE action (« Ajouter une pièce »).
    emptyVaultTitle: "Aucun achat pour l'instant",
    // Analyse « expérience », n° 21 : la phrase dit ce qu'on y gagne ; l'action (« Ajouter une pièce ») dit comment.
    emptyVault: "Vos pièces achetées, réunies ici avec leur photo, prêtes à montrer à vos amis ou à publier.",
    addPiece: "Ajouter une pièce",
    avatarUpdated: "Photo de profil mise à jour",
    emptyLifestyle: "Aucune publication",
    emptyLifestyleBody: "Montrez une pièce que vous avez trouvée.",
    lifestylePhoto: "Photo publiée",
    emptyLifestyleCta: "Publier une photo",
    loadError: "Impossible de charger cette section.",
    changeAvatar: "Changer la photo de profil",
    // Croquis 34 « Profil : onglets et premier jour » (validé par le fondateur le 16 décembre 2026) : pour un nouveau
    // membre, une ligne discrète au-dessus des onglets (sa photo, puis sa bio), que sa croix range pour de bon.
    completeTitle: "Compléter votre profil",
    completeStep: (step: number, total: number) => `${step} sur ${total}`,
    completePhoto: "Ajoutez une photo",
    completeBio: "Ajoutez une bio",
    completeDismiss: "Ne plus proposer de compléter le profil",
  },
  vaultItem: {
    backLabel: "Retour à Mes achats",
    changePhoto: "Changer la photo",
    // Version 6 : le mot court de la case ; VoiceOver lit la phrase entière.
    changePhotoCell: "Photo",
    photoChanged: "Photo mise à jour",
    changePhotoError: "La photo n'a pas pu être changée. Réessayez.",
    // Charte (R30) : « Publier sur mon profil », le verbe de toute l'app pour montrer une pièce sur son profil.
    privateNote: "Vos achats sont privés : personne d'autre que vous ne les voit. Pour montrer cette pièce, publiez-la sur votre profil.",
    shareVisibility: "Publier sur mon profil, visible par",
    share: "Publier sur mon profil",
    // Version 6 : le mot court de la case ; VoiceOver lit la phrase entière.
    publishCell: "Publier",
    shared: "Publiée sur votre profil",
    sharedState: (visibility: string) => `Publiée sur votre profil, ${visibility}`,
    viewPost: "Voir la publication",
    shareAgainHint: "Pour changer qui la voit, modifiez la visibilité depuis la publication.",
    // Charte (R3, R30) : la pièce est détruite, donc « Supprimer » ; l'alerte au centre pose la question, la ligne dessous
    // dit ce qui part avec elle (décision 1 du fondateur, 23 septembre 2026 : toujours avant, jamais après).
    remove: "Supprimer la pièce",
    removeConfirm: "Supprimer cette pièce ?",
    removeConfirmWithPost: "Sa publication sera aussi supprimée.",
    removeConfirmWithPosts: (count: number) => `Ses ${count} publications seront aussi supprimées.`,
    removedToast: "Pièce supprimée",
    confirm: "Supprimer",
    cancel: "Annuler",
    loadError: "Impossible de charger cette pièce.",
    updateError: "La pièce n'a pas pu être modifiée. Réessayez.",
    shareError: "La publication a échoué. Réessayez.",
    removeError: "La pièce n'a pas pu être supprimée. Réessayez.",
    // Lot 2 (Vault) : « Modifier » le titre et la catégorie.
    edit: "Modifier",
    editLabel: "Modifier le titre et la catégorie",
    save: "Enregistrer",
    saved: "Modifications enregistrées",
  },
  // Lot 2 (Vault) : ajout d'une pièce à la main (photo, titre, catégorie).
  // Libellés et messages repris par « Modifier », sur l'écran de la pièce.
  vaultForm: {
    title: "Ajouter une pièce",
    cancel: "Annuler",
    privateNote: "Vos achats sont privés : personne d'autre que vous ne verra cette pièce.",
    addPhoto: "Ajouter une photo",
    changePhoto: "Changer la photo",
    photoLabel: "Photo de la pièce",
    titleLabel: "Titre",
    categoryLabel: "Catégorie",
    categoryNone: "Choisir",
    submit: "Ajouter",
    submitting: "Ajout en cours…",
    added: "Pièce ajoutée à Mes achats",
    addError: "L'ajout a échoué. Réessayez.",
    photoRequired: "Ajoutez une photo de la pièce.",
    titleRequired: "Indiquez un titre.",
    titleTooLong: (max: number) => `Le titre est trop long (${max} caractères maximum).`,
    categoryRequired: "Choisissez une catégorie.",
    photoTooLarge: "Cette photo est trop lourde (10 Mo maximum). Choisissez-en une autre.",
    // Charte (R3, R6) : « Annuler » après une saisie demande d'abord, au centre.
    discardTitle: "Abandonner cette pièce ?",
    discardLine: "La photo et le titre ne seront pas gardés.",
    discard: "Abandonner",
  },
  publish: {
    title: "Nouvelle publication",
    cancel: "Annuler",
    publish: "Publier",
    addPhoto: "Ajouter une photo",
    selectedPhoto: "Photo sélectionnée",
    captionPlaceholder: "Écrivez une légende…",
    addPiece: "Identifier une pièce",
    published: "Publié",
    visibility: "Qui peut voir cette publication",
    noRecentPieces: "Aucune pièce récente. Spottez-en une d'abord depuis l'onglet Spotter.",
    piecesLoadError: "Vos pièces récentes n'ont pas pu être chargées.",
    modeLabel: "Que publier",
    modePhoto: "Une photo",
    modeVault: "Une pièce de mes achats",
    vaultHint: "Choisissez la pièce à montrer : elle apparaîtra comme un achat, avec sa photo.",
    vaultEmpty: "Aucun achat pour l'instant. Ajoutez une pièce depuis un résultat de Spotter (« Je l'ai achetée »).",
    vaultLoadError: "Impossible de charger vos achats.",
    choosePiece: "Choisissez une pièce de vos achats.",
    photoRequired: "Ajoutez une photo.",
    error: "La publication a échoué. Réessayez.",
    changePhoto: "Changer la photo",
    removePiece: (name: string) => `Retirer ${name}`,
    // Charte (R3, R6) : « Annuler » après une saisie demande d'abord, au centre.
    discardTitle: "Abandonner cette publication ?",
    discardLine: "Les photos et le texte ne seront pas gardés.",
    discard: "Abandonner",
  },
  settings: {
    title: "Réglages",
    account: "Compte",
    // Charte d'homogénéité (croquis 28) : la carte « Préférences » de l'iPhone (Langue, Apparence, chacune avec son menu).
    preferences: "Préférences",
    editProfile: "Modifier le profil",
    exportData: "Exporter mes données",
    deleteAccount: "Supprimer mon compte",
    deleteConfirm: "Cette action est définitive. Toutes vos données seront supprimées sans possibilité de récupération.",
    terms: "Conditions d'utilisation",
    privacyPolicy: "Politique de confidentialité",
    // Titre de l'explication dépliée sous « Lien affilié » (components/affiliate-mention.tsx).
    howWeEarn: `Comment ${BRAND} se rémunère`,
    signOut: "Se déconnecter",
    // Charte d'homogénéité (R3) : la question de l'alerte au centre, avant de se déconnecter.
    signOutConfirm: "Se déconnecter ?",
    documents: "Documents",
    analyticsTitle: "Statistiques d'usage",
    analyticsOn: "Vous partagez des statistiques d'usage (jamais vos contenus, votre nom ni votre e-mail). Merci !",
    analyticsOff: "Vous ne partagez pas de statistiques d'usage.",
    analyticsLoading: "Chargement de votre choix…",
    analyticsFailed: "Votre choix n'a pas pu être enregistré. Réessayez.",
    analyticsSwitchLabel: "Partager des statistiques d'usage",
    pieceTrendsTitle: "Pièces qui plaisent",
    pieceTrendsSwitchLabel: "Aider à savoir quelles pièces plaisent",
    // L'échec d'enregistrement d'un accord de l'IA : gardé pour la ligne « préciser la pièce avec l'IA » (named-piece-setting).
    videoAiFailed: "Votre choix n'a pas pu être enregistré. Réessayez.",
    latestVideoTitle: "Proposer ma dernière vidéo",
    latestVideoSwitchLabel: "Proposer automatiquement ma dernière vidéo dans Spotter",
    latestVideoOn: "Activé : Spotter vous propose la dernière vidéo de votre galerie, pour y choisir le moment de la pièce.",
    latestVideoOnNoAccess:
      `Activé, mais ${BRAND} n'a pas l'accès complet à vos photos : la dernière vidéo ne peut pas être repérée. Vous la choisissez avec « Vidéo » sur Spotter.`,
    latestVideoOff: `Désactivé : vous choisissez la vidéo avec « Vidéo » sur Spotter, sans que ${BRAND} lise votre galerie.`,
    latestVideoAccessLeft: `${BRAND} a encore accès à vos photos, sans s'en servir : vous pouvez le lui retirer dans les Réglages de l'iPhone.`,
    latestVideoOpenSettings: "Ouvrir les Réglages de l'iPhone",
    latestVideoFailed: "Votre choix n'a pas pu être enregistré. Réessayez.",
    latestVideoUnavailable: "Réglage indisponible pour le moment.",
    latestVideoOpenFailed: `Les Réglages de l'iPhone n'ont pas pu s'ouvrir : passez par l'app Réglages, puis ${BRAND}.`,
    // Croquis 32 : « Afficher mes dernières captures » (app iPhone), sur le modèle de « Proposer ma dernière vidéo ».
    screenshotsTitle: "Afficher mes dernières captures",
    screenshotsSwitchLabel: "Afficher mes dernières captures d'écran dans Spotter",
    screenshotsOn: "Activé : Spotter affiche vos 10 dernières captures d'écran ; elles restent sur votre iPhone tant que vous n'en choisissez pas une.",
    screenshotsOnNoAccess:
      `Activé, mais ${BRAND} n'a pas l'accès complet à vos photos : vos captures ne peuvent pas être affichées. Vous les choisissez avec « Photo » sur Spotter.`,
    screenshotsOff: `Désactivé : vous choisissez une capture avec « Photo » sur Spotter, sans que ${BRAND} lise votre galerie.`,
    consentLoading: "Statut de votre acceptation en cours de chargement…",
    consentFailed: "Statut de votre acceptation indisponible pour le moment.",
    acceptedOn: (date: string) => `Version en vigueur acceptée le ${date}.`,
    acceptedEarlier: (date: string) => `Acceptée le ${date} ; la dernière mise à jour ne demande pas de nouvelle acceptation.`,
    notAccepted: "Version en vigueur pas encore acceptée : ouvrez le document pour la lire et l'accepter.",
    dataSection: "Vos données",
    // Version 6 : une note courte par groupe ; les textes complets s'ouvrent par « En savoir plus ».
    privacyNote: "Vos amis sont les membres que vous suivez et qui vous suivent.",
    whoCanTitle: "Qui peut…",
    whoCanMention: "Me mentionner",
    whoCanSend: "M'envoyer des pièces",
    whoCanWrite: "M'écrire",
    whoCanNote: "Un compte bloqué ne peut ni vous écrire, ni vous envoyer de pièce.",
    notificationsTitle: "Vos notifications",
    notificationsNote: "Messages et activité : le nom de la personne, jamais le contenu.",
    // Dans « En savoir plus », après la phrase de l'état en cours : ce que fait l'autre.
    analyticsWhenOn: "Activé : vous partagez des statistiques d'usage (jamais vos contenus, votre nom ni votre e-mail). Merci !",
    analyticsWhenOff: "Désactivé : aucune statistique d'usage n'est partagée.",
    dataNote: "Les statistiques d'usage ne contiennent jamais vos contenus, votre nom ni votre e-mail.",
    galleryTitle: "Votre galerie",
    galleryNoAccess: `Ces deux réglages sont activés, mais ${BRAND} n'a pas l'accès complet à vos photos.`,
    galleryNote: `Sans ces deux réglages, ${BRAND} ne lit pas votre galerie.`,
    exportNote: "Gardez la copie de vos données en lieu sûr : elle est personnelle.",
    bothAcceptedOn: (date: string) => `Versions en vigueur acceptées le ${date}.`,
    // Lot 5 : « Qui peut m'envoyer des pièces ».
    pieceSendsTitle: "Qui peut m'envoyer des pièces",
    pieceSendsFollowing: "Comptes que je suis",
    pieceSendsEveryone: "Tout le monde",
    pieceSendsNobody: "Personne",
    pieceSendsHint: "Un compte que vous avez bloqué ne peut jamais vous en envoyer.",
    pieceSendsError: "Ce réglage n'a pas pu être enregistré. Réessayez.",
    // Lot messages : « Qui peut m'écrire » (invitations des autres membres).
    messagesFromTitle: "Qui peut m'écrire",
    messagesFromEveryone: "Tout le monde",
    messagesFromFollowing: "Comptes que je suis",
    messagesFromNobody: "Mes amis seulement",
    messagesFromHint:
      "Vos amis (vous vous suivez l'un l'autre) peuvent toujours vous écrire. Les autres vous envoient une seule invitation, que vous acceptez ou refusez. Un compte bloqué ne peut jamais vous écrire.",
    messagesFromError: "Ce réglage n'a pas pu être enregistré. Réessayez.",
    // Lot « messages vus » : « Confirmations de lecture » (réciproque).
    readReceiptsTitle: "Confirmations de lecture",
    readReceiptsSwitchLabel: "Montrer quand j'ai lu un message, et voir quand les miens sont lus",
    readReceiptsHint:
      "Dans une conversation, « Vu » s'affiche sous le dernier message envoyé quand l'autre membre l'a lu. Si vous désactivez ce réglage, l'autre membre ne voit plus « Vu » pour vos lectures, et vous ne voyez plus les siennes. Ce que vous lisez pendant qu'il est désactivé n'est jamais montré ensuite, même si vous le réactivez.",
    readReceiptsError: "Ce réglage n'a pas pu être enregistré. Réessayez.",
    exporting: "Préparation de l'export…",
    exportError: "L'export n'a pas pu être fait. Réessayez.",
    // Lot 5 : le format se choisit à chaque export (fichier lisible ou JSON).
    exportChoiceIntro: "Une copie de toutes les données de votre compte, dans le format de votre choix. Ce fichier est personnel : gardez-le en lieu sûr.",
    exportReadable: "Fichier lisible",
    exportReadableHint: "S'ouvre dans votre navigateur, tout y est expliqué simplement. La version technique est incluse à la fin.",
    exportJson: "Format technique (JSON)",
    exportJsonHint: "Pour transférer vos données vers un autre service.",
    exportFileBase: `${APP_FILE_SLUG}-mes-donnees`,
    exportDone: "Fichier téléchargé : ouvrez-le depuis vos téléchargements.",
    deleting: "Suppression…",
    // Glossaire (R30) : le bouton rouge dit le verbe, jamais « Confirmer ».
    confirmDelete: "Supprimer définitivement",
    deleteError: "La suppression a échoué. Vérifiez votre connexion, puis réessayez.",
    deleteTypeWord: (word: string) => `Pour confirmer, tapez ${word} ci-dessous.`,
    deleteWordLabel: (word: string) => `Mot de confirmation : ${word}`,
    // Lot 7B, corrections : l'accord « préciser la pièce avec l'IA », retirable ici comme les autres. TEXTES PROVISOIRES, à faire valider.
    namedPieceTitle: "Préciser la pièce avec l'IA",
    namedPieceSwitchLabel: "Préciser la pièce avec une IA",
    namedPieceOn:
      `Activée : quand vous écrivez quelle pièce vous cherchez, la zone entourée (réduite) et vos mots sont envoyés à Anthropic (États-Unis) pour isoler la pièce, sans être conservés par ${BRAND}.`,
    namedPieceOff: "Désactivée : quand vous précisez la pièce, ni l'image ni vos mots ne sont envoyés à l'IA.",
  },
  // « Nous contacter » (Réglages, page « Aide et contact ») : adresse de
  // l'éditeur, lue à la construction (lib/contact.ts). Sans adresse réelle,
  // rien ne s'affiche. Retour du fondateur du 15 décembre 2026 : l'adresse
  // n'est plus écrite sous le lien ; si la messagerie ne s'ouvre pas, elle est
  // copiée.
  contact: {
    settingsSection: "Aide",
    link: "Nous contacter",
    linkHint: "Ouvre votre messagerie pour nous écrire.",
    openFailed: "Votre messagerie n'a pas pu s'ouvrir. Réessayez plus tard.",
    openFailedCopied: "Votre messagerie n'a pas pu s'ouvrir. Notre adresse est copiée, collez-la dans l'app de messagerie de votre choix.",
    // En bas de l'e-mail, sous les lignes vides où écrire (lib/contact-details.ts).
    detailsIntro: "Pour nous aider à comprendre (vous pouvez effacer ces lignes) :",
    detailsVersion: "Version de l'app :",
    detailsSite: "site web",
    detailsDevice: "Appareil :",
    detailsScreens: "Derniers écrans :",
    detailsError: "Dernière erreur :",
  },
  // « Nous écrire » (croquis validé par le fondateur le 31 décembre 2026) : ouvert seulement quand le serveur le dit
  // (lib/support.ts) ; sinon, l'e-mail de « Nous contacter ». Aucun délai de réponse annoncé.
  support: {
    title: "Nous écrire",
    question: "De quoi s'agit-il ?",
    answerHere: "Notre réponse arrive ici, dans l'app.",
    topics: {
      problem: { label: "Un problème", detail: "Quelque chose ne marche pas." },
      wrong_result: { label: "Un résultat faux", detail: "Mauvaise pièce, mauvais prix, lien mort." },
      subscription: { label: "Mon abonnement", detail: "Formule, compteurs, renouvellement." },
      decision: { label: "Une décision sur mon compte", detail: "Compte suspendu, contenu masqué." },
      data: { label: "Mes données", detail: "Les recevoir, les corriger, les effacer." },
      idea: { label: "Une idée", detail: "Ce qui vous manque dans l'app." },
    },
    threads: "Vos messages",
    newMessage: "Un nouveau message",
    newReply: "Nouvelle réponse",
    excerptMine: (text: string) => `Vous : ${text}`,
    messageLabel: "Votre message",
    attached: "Joint à votre message",
    notAttached: "Détails non joints",
    detach: "Retirer",
    detachLabel: "Retirer les détails joints",
    attach: "Joindre",
    attachLabel: "Joindre les détails",
    version: "Version",
    device: "iPhone",
    lastScreens: "Écrans",
    lastError: "Erreur",
    then: (first: string, last: string) => `${first}, puis ${last}`,
    withDetails: "Votre nom d'utilisateur est joint aussi. Jamais vos photos, ni vos recherches.",
    withoutDetails: "Votre nom d'utilisateur est joint. Jamais vos photos, ni vos recherches.",
    send: "Envoyer",
    sent: "Message envoyé",
    tooShort: "Écrivez au moins 10 caractères.",
    sendError: "Votre message n'est pas parti. Réessayez.",
    reply: "Répondre",
    sendReply: "Envoyer la réponse",
    neverPassword: `${BRAND} ne demande jamais votre mot de passe.`,
    loadError: "Impossible de charger vos messages.",
    closed: "Ce formulaire est fermé pour le moment. Vous pouvez nous écrire par e-mail.",
    closedNoEmail: "Ce formulaire est fermé pour le moment.",
    // Les écrans joints, avec les noms que le membre connaît (lib/support.ts, screenWord).
    screens: {
      spotter: "Spotter",
      spot: "Recherche",
      "spot/lecteur": "Lecteur vidéo",
      "spot/result": "Résultats",
      feed: "Fil",
      messages: "Messages",
      conversation: "Conversation",
      activite: "Activité",
      profile: "Profil",
      profil: "Profil d'un membre",
      "edit-profile": "Modifier le profil",
      publication: "Publication",
      "post-item": "Nouvelle publication",
      "vault-item": "Une pièce de Mes achats",
      envie: "Une envie",
      enregistrements: "Enregistrements",
      formules: "Formules",
      "ma-formule": "Ma formule",
      "blocked-users": "Comptes bloqués",
      conditions: "Conditions d'utilisation",
      confidentialite: "Politique de confidentialité",
    },
    otherScreen: "Un autre écran",
  },
  // Chantier 3 (comptes et modération) : page « Aide et contact » (/aide),
  // publique, connecté ou non. Elle sert aussi d'adresse d'assistance
  // (« Support URL ») de la fiche App Store.
  help: {
    title: "Aide et contact",
    entry: "Aide et contact",
    intro: "Les réponses aux questions les plus fréquentes, et le moyen de nous écrire.",
    faqTitle: "Questions fréquentes",
    faq: [
      {
        q: "Comment retrouver une pièce ?",
        a: `Dans Spotter, importez une photo, une capture d'écran ou une vidéo, puis entourez la pièce si besoin. ${BRAND} cherche la même pièce, ou les plus proches, et vous indique où l'acheter quand il trouve une boutique et un prix.`,
      },
      {
        q: "Combien de recherches puis-je lancer ?",
        a: "Le nombre de recherches est limité chaque jour, pour chaque personne et pour l'ensemble du service. Le compteur repart chaque jour.",
      },
      {
        q: "J'ai oublié mon mot de passe",
        a: "Sur l'écran de connexion, touchez « Mot de passe oublié ? » et indiquez votre adresse e-mail. Vous recevrez un lien valable une heure : ouvrez-le sur l'appareil où vous avez fait la demande (le même téléphone, ou le même navigateur).",
      },
      {
        q: "Je n'ai pas reçu l'e-mail de confirmation",
        a: "Regardez dans vos courriers indésirables. Sur l'écran d'inscription, vous pouvez renvoyer l'e-mail au bout d'une minute.",
      },
      {
        q: "Signaler un contenu, bloquer un compte",
        a: `Ouvrez le menu d'une publication, d'un commentaire, d'un profil ou d'une pièce reçue, puis choisissez « Signaler » ou « Bloquer ce compte ». Ce que vous signalez disparaît aussitôt de votre fil. Chaque signalement est examiné par l'équipe de ${BRAND} ; un contenu signalé par plusieurs personnes est masqué en attendant cet examen. Vos comptes bloqués se gèrent dans Réglages.`,
      },
      {
        q: "Quels contenus sont interdits ?",
        a: "Les insultes, les propos haineux, le harcèlement et les contenus sexuels ou violents, comme le détaillent les conditions d'utilisation. Un texte qui contient un mot interdit ne peut pas être publié.",
      },
      {
        q: "Mes données et mon compte",
        a: "Dans Réglages, vous pouvez télécharger toutes vos données et supprimer votre compte. La suppression est définitive.",
      },
    ],
    contactTitle: "Nous écrire",
    contactBody: "Une question, un problème, un contenu à nous signaler : écrivez-nous.",
    documentsTitle: "Documents",
  },
  // Le site (revue « site web » du 16 décembre 2026) : la page introuvable (croquis 38, validé par le fondateur le
  // 16 décembre 2026), le mot-symbole du haut des pages publiques (croquis 37), et la ligne lue par un navigateur
  // sans JavaScript.
  site: {
    notFoundTitle: "Cette page n'existe pas",
    notFoundBody: "Le lien est peut-être expiré ou mal recopié.",
    notFoundHome: "Aller à l'accueil",
    notFoundTab: "Page introuvable",
    home: `Accueil de ${BRAND}`,
    noscript: `Pour afficher ${BRAND}, activez JavaScript dans votre navigateur.`,
  },
  legal: {
    draftBanner: "Projet, à faire valider par un professionnel.",
    version: (label: string) => `Version : ${label}`,
    draftVersion: (date: string) => `projet du ${date}`,
    accept: "J'accepte cette version",
    ageDeclaration: (age: number) => `Je certifie avoir au moins ${age} ans.`,
    accepting: "Enregistrement…",
    accepted: (date: string) => `Vous avez accepté cette version le ${date}.`,
    acceptedEarlier: (date: string) =>
      `Vous avez accepté ce document le ${date}. Sa dernière mise à jour est une simple information : elle ne demande pas de nouvelle acceptation.`,
    acceptedToast: "Votre acceptation est enregistrée.",
    acceptFailed: "Votre acceptation n'a pas pu être enregistrée. Réessayez.",
    statusFailed: "Impossible de vérifier votre acceptation de ce document.",
    analyticsPrompt: USAGE_STATS_CONSENT,
    pieceTrendsConsent: PIECE_TRENDS_CONSENT,
    analyticsPromptYes: "Oui, volontiers",
    analyticsPromptNo: "Non merci",
    // Point 8 de l'avocat : les textes à jour, acceptés une fois à la première ouverture de la version publique (éteint d'ici là).
    acceptNotice: "Nos conditions d'utilisation et notre politique de confidentialité ont été mises à jour. Merci de les lire et de les accepter.",
    acceptNoticeTerms: "Conditions",
    acceptNoticePrivacy: "Confidentialité",
    acceptNoticeYes: "J'accepte",
    // Information de la version « projet-2026-11-05 » (POLICY_UPDATE_NOTICE, shared-types).
    updateNotice:
      "Notre politique de confidentialité a été mise à jour : elle décrit les nouvelles recherches dans d'autres boutiques et avec vos mots. Une IA lit les titres des résultats, jamais votre photo.",
    updateNoticeRead: "Lire la politique",
    updateNoticeDismiss: "OK",
    updateNoticeDismissLabel: "Fermer cette information",
    readTerms: "Lire les conditions d'utilisation",
    readPrivacy: "Lire la politique de confidentialité",
  },
  editProfile: {
    title: "Modifier le profil",
    username: "Nom d'utilisateur",
    displayName: "Nom affiché",
    bio: "Bio",
    save: "Enregistrer",
    saving: "Enregistrement…",
    saved: "Profil mis à jour",
    usernameError: "Le nom d'utilisateur doit faire 3 à 20 caractères : lettres minuscules, chiffres et tiret bas (_).",
    usernameTaken: "Ce nom d'utilisateur est déjà pris.",
    displayNameError: "Le nom affiché est obligatoire.",
    saveError: "Le profil n'a pas pu être enregistré. Réessayez.",
    // Lot « profil et icône des réglages ».
    bioHint: (max: number, lines: number) => `${max} caractères et ${lines} lignes au plus.`,
    bioCounterLabel: (count: number, max: number) => `${count} caractères sur ${max}`,
    bioTooLong: (max: number) => `Votre bio dépasse ${max} caractères : raccourcissez-la pour enregistrer.`,
    bioTooManyLines: (lines: number) => `Votre bio dépasse ${lines} lignes : raccourcissez-la pour enregistrer.`,
    changePhoto: "Changer la photo",
    addPhoto: "Ajouter une photo",
    // Charte d'homogénéité (R3, R6) : revenir sans enregistrer demande d'abord.
    discardTitle: "Abandonner les modifications ?",
    discardLine: "Ce que vous avez changé ne sera pas enregistré.",
    discard: "Abandonner",
  },
  // Photo de profil : choix, recadrage, suppression (lot « profil et icône des réglages »).
  avatarPhoto: {
    menuTitle: "Photo de profil",
    chooseFromLibrary: "Choisir dans la galerie",
    chooseFile: "Choisir un fichier",
    takePhoto: "Prendre une photo",
    remove: "Supprimer ma photo",
    // Charte d'homogénéité (R3) : l'alerte au centre, la question, une ligne, « Supprimer » en rouge.
    removeTitle: "Supprimer votre photo de profil ?",
    removeConfirm: "Vos initiales s'afficheront à la place.",
    removeConfirmCta: "Supprimer",
    cancel: "Annuler",
    cropTitle: "Cadrez votre photo",
    cropHint: "Faites glisser la photo pour la placer dans le cercle. Pincez pour zoomer.",
    cropHintWeb: "Faites glisser la photo pour la placer dans le cercle.",
    cropArea: "Zone de recadrage de la photo",
    zoomIn: "Zoomer",
    zoomOut: "Dézoomer",
    preview: "Aperçu",
    // Glossaire (R30) : confirmer un recadrage se dit « Choisir », comme dans Photos.
    validate: "Choisir",
    sending: "Envoi…",
    removed: "Photo de profil supprimée",
    sendError: "La photo n'a pas pu être envoyée. Réessayez.",
    removeError: "La photo n'a pas pu être supprimée. Réessayez.",
    refusedFormat: "Format non accepté : choisissez une photo JPEG, PNG ou HEIC.",
    refusedHeicBrowser: `Ce navigateur ne sait pas ouvrir les photos HEIC. Choisissez une photo JPEG ou PNG, ou utilisez Safari ou l'app ${BRAND} sur iPhone.`,
    refusedTooLarge: (max: number) => `Cette photo est trop lourde (${max} Mo maximum). Choisissez-en une autre.`,
    refusedUnreadable: "Cette photo n'a pas pu être ouverte. Choisissez-en une autre.",
  },
  notifications: {
    title: "Activité",
    emptyTitle: "Rien de nouveau",
    // Analyse « expérience », n° 21 : tout ce qui arrivera ici, les baisses de prix des Envies comprises (croquis 30).
    emptyBody: "Les j'aime, les abonnements, les commentaires et les baisses de prix de vos Envies apparaîtront ici.",
    follow: "a commencé à vous suivre.",
    like: "a aimé votre publication.",
    comment: "a commenté votre publication.",
    pieceReceived: "vous a envoyé une pièce.",
    loadError: "Impossible de charger votre activité.",
    loadMore: "Afficher l'activité plus ancienne",
    loadMoreError: "La suite n'a pas pu être chargée. Réessayez.",
    unread: "Non lu",
    // Lot 5 : décisions de la modération (jamais le nom d'un administrateur).
    reportHandled: "Votre signalement a été traité. Merci.",
    reportHandledAbout: { post: "Votre signalement d'une publication a été traité. Merci.", comment: "Votre signalement d'un commentaire a été traité. Merci.", user: "Votre signalement d'un profil a été traité. Merci.", piece: "Votre signalement d'une pièce reçue a été traité. Merci.", message: "Votre signalement d'un message a été traité. Merci.", collection: "Votre signalement d'une collection a été traité. Merci." },
    moderationHiddenPost: "Votre publication a été masquée par la modération.",
    moderationHiddenComment: "Votre commentaire a été masqué par la modération.",
    moderationHiddenPiece: "Une pièce que vous avez envoyée a été masquée par la modération.",
    // Lot messages : un message envoyé.
    moderationHiddenMessage: "Un message que vous avez envoyé a été masqué par la modération.",
    moderationRestoredMessage: "Un message que vous avez envoyé a été rétabli.",
    moderationSuspended:
      "Votre compte a été suspendu : vous ne pouvez plus chercher, publier, commenter, suivre, réagir ni modifier votre profil. Votre bio et votre photo de profil ne sont plus montrées aux autres membres.",
    moderationRestoredPost: "Votre publication a été rétablie.",
    moderationRestoredComment: "Votre commentaire a été rétabli.",
    moderationRestoredPiece: "Une pièce que vous avez envoyée a été rétablie.",
    moderationUnsuspended: "La suspension de votre compte a été levée.",
    moderationImageRemovedPost: "L'image de votre publication « envie » a été retirée par la modération. La publication reste visible, sans son image.",
    moderationImageRemovedPiece: "L'image d'une pièce que vous avez envoyée a été retirée par la modération. La pièce reste visible, sans son image.",
    // Lot modération des collections : une de vos collections montrées aux amis.
    moderationHiddenCollection: "Une de vos collections a été masquée par la modération : vos amis ne la voient plus.",
    moderationRestoredCollection: "Une de vos collections n'est plus masquée par la modération.",
    moderationImageRemovedCollection: "L'image d'une envie de votre collection a été retirée par la modération. Vos amis voient l'envie sans son image.",
    // Lot « conformité Apple » (migration 0037) : la bio ou la photo du profil.
    moderationBioRemoved: "Votre bio a été retirée par la modération, avec le lien de votre profil s'il y en avait un.",
    moderationAvatarRemoved: "Votre photo de profil a été retirée par la modération : elle n'est plus visible.",
    // Point 4 de l'avocat (30 décembre 2026) : la page web d'un look, une décision automatique, et où contester.
    moderationStoppedLook: "La page web d'un de vos looks a été arrêtée par la modération : son lien ne s'ouvre plus.",
    moderationAutomatic: "Décision automatique après plusieurs signalements, avant notre vérification.",
    moderationContest: "Pour contester cette décision : Réglages, puis « Nous contacter ».",
    moderationOther: "Une décision de la modération vous concerne.",
    moderationReason: (reason: string) => `Motif : ${reason}`,
    moderationNote: (note: string) => `Précision : ${note}`,
  },
  // Lot limites annoncées (2026-11-03) : les limites dites AVANT l'effort
  // (accueil du Spotter, écran de cadrage), et le chiffre et l'heure de
  // reprise dans les messages de limite. Heures et dates à l'heure de
  // l'appareil (la reprise est à minuit, heure de Paris).
  searchLimits: {
    pausedTitle: (until: string) => `Spotter fait une pause ${until}.`,
    usedUpTitle: (limit: number) => (limit === 1 ? "Vous avez utilisé votre recherche du jour." : `Vous avez utilisé vos ${limit} recherches du jour.`),
    retryFrom: (from: string) => `Réessayez ${from}.`,
    remaining: (n: number) => (n === 1 ? "Il vous reste 1 recherche aujourd'hui." : `Il vous reste ${n} recherches aujourd'hui.`),
    until: {
      midnight: "jusqu'à minuit",
      time: (time: string) => `jusqu'à ${time}`,
      tomorrow: (time: string) => `jusqu'à demain, ${time}`,
      date: (date: string) => `jusqu'au ${date}`,
      dateTime: (date: string, time: string) => `jusqu'au ${date}, ${time}`,
    },
    from: {
      midnight: "à partir de minuit",
      time: (time: string) => `à partir de ${time}`,
      tomorrow: (time: string) => `demain à partir de ${time}`,
      date: (date: string) => `à partir du ${date}`,
      dateTime: (date: string, time: string) => `à partir du ${date}, ${time}`,
    },
    // Formules (croquis « spotter » et « limite » validés par le fondateur le 30 décembre 2026) : le compteur du mois d'un
    // compte gratuit, et la feuille quand il est à zéro. Tous les nombres viennent du serveur.
    month: {
      // Un nombre ne se sépare pas de son mot en fin de ligne.
      counter: (n: number) => (n < 2 ? `${n} recherche restante` : `${n} recherches restantes`),
      counterHint: "Ouvre Ma formule",
      usedUp: (limit: number) => (limit < 2 ? "Votre recherche est utilisée" : `Vos ${limit} recherches sont utilisées`),
      usedUpUnknown: "Vos recherches sont utilisées",
      also: "Vous pouvez aussi :",
      buy: "Acheter une pièce gardée",
      // « en boutique partenaire » : un achat ailleurs n'ajoute rien.
      buyDetail: (searches: number, photos: number) =>
        photos > 0 ? `+ ${searches} recherches et + ${photos} essais photo, en boutique partenaire` : `+ ${searches} recherches, en boutique partenaire`,
      formula: "Prendre une formule",
      formulaDetail: (searches: number) => `${searches} recherches par mois`,
      formulaFrom: (searches: number, price: string) => `${searches} recherches, à partir de ${price} par mois`,
      waitUntil: (day: string) => `Attendre le ${day}`,
      wait: "Attendre",
      // Un abonné qui a utilisé les recherches de sa formule : rien à payer, rien à faire.
      cappedUntil: (day: string) => `Vos recherches reviennent le ${day}`,
      capped: "Vos recherches font une pause",
      pause: "Une pause s'applique après un grand nombre de recherches. Vous n'avez rien à faire.",
      pauseBeyond: (limit: number) => `Vos ${limit} recherches du mois sont utilisées. Vous n'avez rien à faire.`,
      // Un abonné arrêté pour la journée (son nombre est celui du mois) : une pause, sans nombre. La suite est `pause`.
      pausedToday: (until: string) => `Vos recherches font une pause ${until}.`,
      understood: "OK",
    },
  },
  // « Ouvrir avec un lien affilié » (texte de l'avocat, 30 décembre 2026 ; il remplace « Vos achats vous rapportent »). Le nom du
  // réseau vient du serveur. La récompense a son interrupteur à part, éteint : `reward`, `gain` et `perPurchase` ne se
  // montrent que si le serveur en annonce une, avec ses nombres à lui.
  rewards: {
    title: "Ouvrir avec un lien affilié",
    link: (network: string) =>
      `Avec votre accord, le lien passe par ${network}. Il reçoit votre adresse IP, des informations sur votre navigateur, la page ouverte et une référence propre à votre compte, renouvelée chaque mois. Il dépose un cookie.`,
    commission: `${BRAND} peut toucher une commission. Vous payez le même prix.`,
    purchase: "Si la boutique nous signale votre achat, la pièce s'ajoute à « Mes achats ». Vous seul la voyez, sauf si vous choisissez de la montrer. Ces informations sont gardées 13 mois.",
    reward: (gain: string) => `Quand une boutique partenaire nous signale votre achat : ${gain}.`,
    gain: {
      both: (searches: number, photos: number) => `${searches} recherches et ${photos} essais photo de plus`,
      searches: (n: number) => (n === 1 ? "1 recherche de plus" : `${n} recherches de plus`),
      photos: (n: number) => (n === 1 ? "1 essai photo de plus" : `${n} essais photo de plus`),
    },
    without: "Refuser et ouvrir",
    activate: "Accepter et ouvrir",
    reversible: "Vous pouvez retirer votre accord à tout moment dans Réglages. La référence est alors effacée et les achats signalés ensuite sont ignorés.",
    settingsGroup: "Vos achats",
    settingTitle: "Liens affiliés",
    eitherNetwork: (before: string, last: string) => `${before} ou ${last}`,
    perPurchase: {
      both: (searches: number, photos: number) => `+ ${searches} recherches et + ${photos} essais par achat signalé`,
      searches: (n: number) => `+ ${n} ${n === 1 ? "recherche" : "recherches"} par achat signalé`,
      photos: (n: number) => `+ ${n} ${n === 1 ? "essai photo" : "essais photo"} par achat signalé`,
    },
    withdrawing: "Retirer votre accord efface la référence. Les achats signalés ensuite sont ignorés.",
    whenOff: "Vos liens ouvrent la boutique directement.",
  },
  // L'achat confirmé (croquis B « la soie se retire », choisi par le fondateur le 30 décembre 2026) : la fête d'une pièce entrée
  // dans Mes achats, et la question quand la boutique signale un achat sans dire lequel. Jamais « Achat vérifié » ni une
  // récompense que le serveur n'a pas dites.
  purchaseParty: {
    title: "Elle est à vous.",
    verified: "Achat vérifié, ajoutée à Mes achats",
    reported: "Achat signalé, ajoutée à Mes achats",
    gain: {
      both: (searches: number, photos: number) => `+ ${searches} recherches et + ${photos} essais photo`,
      searches: (n: number) => `+ ${n} ${n === 1 ? "recherche" : "recherches"}`,
      photos: (n: number) => `+ ${n} ${n === 1 ? "essai photo" : "essais photo"}`,
    },
    // Une pièce que le membre a dite lui-même : elle suit son réglage, comme avant.
    friends: "Vos amis la verront dans vos achats (Réglages).",
    // Une pièce ajoutée toute seule : lui seul la voit, tant qu'il ne l'a pas montrée.
    onlyYou: "Vous seul la voyez.",
    showFriends: "Montrer à mes amis",
    friendsSee: "Vos amis la voient.",
    keepToMyself: "Garder pour moi",
    undone: "Retirée de Mes achats",
    doubtTitle: "C'est bien cette pièce ?",
    doubtAnnouncement: (name: string) => `C'est bien cette pièce ? ${name}`,
    doubtBody: "La boutique nous signale un achat, sans dire lequel.",
    doubtYes: "Oui, c'est elle",
    doubtNo: "Non, autre chose",
  },
  moderation: {
    reportUser: "Signaler ce profil",
    reportPost: "Signaler cette publication",
    block: "Bloquer ce compte",
    blockNamed: (name: string) => `Bloquer ${name}`,
    blockConfirm: "Bloquer ce compte ?",
    blockConfirmNamed: (name: string) => `Bloquer ${name} ?`,
    blockConfirmLine: "Il ne pourra plus vous suivre ni vous écrire.",
    blockConfirmCta: "Bloquer",
    blockSuccess: "Compte bloqué",
    blockError: "Le compte n'a pas pu être bloqué. Réessayez.",
    reportSuccess: "Signalement envoyé. Merci.",
    reportError: "Le signalement n'a pas pu être envoyé. Réessayez.",
    cancel: "Annuler",
    reasonSpam: "Spam",
    reasonInappropriate: "Contenu inapproprié",
    reasonHarassment: "Harcèlement",
    reasonOther: "Autre",
    /** Motif neutre du retrait d'une image copiée (lot 5, partie B) : jamais proposé dans « Signaler ». */
    reasonImageRights: "Droits sur l'image",
  },
  // Lot 5 : écran réservé aux administrateurs (entrée discrète des Réglages).
  moderationQueue: {
    settingsEntry: "Modération",
    title: "Modération",
    tabs: "Signalements",
    open: "À traiter",
    handled: "Traités",
    emptyOpen: "Aucun signalement à traiter",
    emptyHandled: "Aucun signalement traité pour l'instant",
    refresh: "Actualiser",
    loadError: "Impossible de charger les signalements.",
    loadMore: "Afficher la suite",
    target: { post: "Publication", comment: "Commentaire", user: "Profil", piece: "Pièce envoyée", message: "Message privé", collection: "Collection d'envies" },
    // Version 6 : combien, et quand, sur une seule ligne.
    reports: (n: number, ago: string) => (n > 1 ? `${n} signalements, le dernier ${ago}` : `${n} signalement, ${ago}`),
    reasons: "Motifs signalés",
    notes: "Précisions des signalements",
    missing: "Ce contenu n'existe plus : il a été supprimé depuis.",
    hidden: "Masqué",
    suspended: "Compte suspendu",
    dismiss: "Classer sans suite",
    hidePost: "Masquer la publication",
    hideComment: "Masquer le commentaire",
    hidePiece: "Masquer la pièce",
    hideMessage: "Masquer le message",
    suspend: "Suspendre le compte",
    restorePost: "Rétablir la publication",
    restoreComment: "Rétablir le commentaire",
    restorePiece: "Rétablir la pièce",
    restoreMessage: "Rétablir le message",
    // Lot modération des collections : le nom, l'auteur et les dernières envies (titre et copie de l'image).
    hideCollection: "Masquer la collection",
    restoreCollection: "Rétablir la collection",
    collectionVisibility: { private: "Privée : son auteur seul la voit", friends: "Montrée à ses amis" },
    collectionItems: (shown: number, total: number) => `Dernières envies ajoutées (${shown} sur ${total})`,
    collectionEmpty: "Aucune envie dans cette collection.",
    removeItemImageLabel: (title: string) => `Retirer l'image de ${title}`,
    removeItemImageWarning:
      "Retirer l'image de cette envie ? Son fichier quitte l'app et sera effacé définitivement, au plus tard dans 30 jours : cette décision ne s'annule pas. Les amis verront l'envie avec « Image indisponible », son titre et le lien de la boutique. La personne sera prévenue, avec le motif « droits sur l'image ».",
    // Lot messages : seulement le message signalé et quelques messages autour.
    messageContext: "Extrait de la conversation",
    messageReported: "Message signalé",
    messageWish: (title: string) => `Envie jointe : ${title}`,
    unsuspend: "Lever la suspension",
    reason: "Motif de la décision",
    reasonRow: "Motif",
    noteLabel: "Précision pour la personne concernée (facultatif)",
    noteHint: "Elle lui sera montrée avec le motif. Ne mentionnez jamais l'auteur d'un signalement.",
    confirmHide: "Confirmer le masquage",
    suspendWarning:
      "Suspendre ce compte ? Il ne pourra plus chercher, publier, commenter, suivre, réagir ni modifier son profil, et n'apparaîtra plus en recherche. Sa bio et sa photo de profil ne seront plus montrées aux autres membres. Vous pourrez lever la suspension.",
    confirmSuspend: "Confirmer la suspension",
    saved: "Décision enregistrée.",
    undone: "Décision annulée.",
    // La décision est prise, mais le stockage n'a pas encore déplacé la photo (il recommence seul).
    photoStillPublic: "C'est fait. La photo quittera son adresse publique dans quelques minutes.",
    photoComingBack: "C'est fait. La photo reviendra dans quelques minutes.",
    saveError: "La décision n'a pas pu être enregistrée.",
    // Retirer l'image copiée d'une envie partagée (lot 5, partie B).
    removeImage: "Retirer l'image",
    removeImageWarning:
      "Retirer l'image ? Son fichier quitte l'app et sera effacé définitivement, au plus tard dans 30 jours : cette décision ne s'annule pas. Le contenu restera visible avec « Image indisponible », son titre et le lien de la boutique. La personne sera prévenue, avec le motif « droits sur l'image ».",
    confirmRemoveImage: "Confirmer le retrait",
    question: (action: string) => `${action} ?`,
    suspendLine: "Vous pourrez lever la suspension.",
    suspendCta: "Suspendre",
    removeLine: "Cette décision ne s'annule pas.",
    removeCta: "Retirer",
    imageRemoved: "Image retirée",
    imageRemovedSaved: "Image retirée.",
    // Lot « conformité Apple » (migration 0037) : retirer la bio ou la photo d'un profil signalé.
    removeBio: "Retirer la bio",
    removeAvatar: "Retirer la photo de profil",
    removeBioWarning:
      "Retirer la bio de ce profil ? Elle sera effacée : cette décision ne s'annule pas. La personne sera prévenue, avec le motif choisi. Elle pourra en écrire une autre, sauf si son compte est suspendu.",
    removeAvatarWarning:
      "Retirer la photo de ce profil ? Son fichier quitte l'app et sera effacé définitivement, au plus tard dans 30 jours : cette décision ne s'annule pas. La personne sera prévenue, avec le motif choisi. Elle pourra en choisir une autre, sauf si son compte est suspendu.",
    bioRemovedSaved: "Bio retirée.",
    avatarRemovedSaved: "Photo de profil retirée.",
    history: "Décisions",
    actions: {
      dismiss: "Classé sans suite",
      hide: "Masqué",
      suspend: "Compte suspendu",
      restore: "Rétabli",
      unsuspend: "Suspension levée",
      remove_image: "Image retirée",
      remove_bio: "Bio retirée",
      remove_avatar: "Photo de profil retirée",
    },
    by: (username: string) => `par @${username}`,
  },
  blockedUsers: {
    title: "Comptes bloqués",
    empty: "Aucun compte bloqué",
    emptyBody: "Un compte bloqué ne peut plus vous suivre ni vous écrire.",
    unblock: "Débloquer",
    unblockLabel: (name: string) => `Débloquer ${name}`,
    unblockError: "Le compte n'a pas pu être débloqué. Réessayez.",
    loadError: "Impossible de charger les comptes bloqués.",
  },
  // Chantier 3 (comptes et modération) : lien « mot de passe oublié » ouvert
  // sur un autre appareil (échange PKCE), contenu signalé retiré du fil,
  // masquage automatique vu par un administrateur.
  accountSafety: {
    resetOtherDeviceTitle: "Ouvrez ce lien sur le bon appareil",
    resetOtherDeviceBody:
      "Pour votre sécurité, ce lien ne fonctionne que sur l'appareil où vous avez demandé un nouveau mot de passe (le même téléphone, ou le même navigateur). Ouvrez-le là-bas, ou refaites la demande ici.",
    emailConfirmed: "Votre adresse e-mail est confirmée. Connectez-vous pour continuer.",
    reportedHidden: "Signalement envoyé. Ce contenu ne vous sera plus montré.",
    autoHidden: "Masqué automatiquement",
    autoHiddenHint:
      "En attente de votre décision : confirmez le masquage, ou classez sans suite pour le rétablir.",
    automatic: "automatique (après signalement)",
    confirmAutoHide: "Confirmer le masquage",
    dismissAndRestore: "Classer sans suite et rétablir",
  },
  connection: {
    connectingTitle: `Connexion à ${BRAND}…`,
    // Après quelques secondes d'attente (demande du fondateur, 2026-10-16) :
    // le serveur gratuit se met en veille ; réveils mesurés de 37 à 60 s.
    wakingTitle: `${BRAND} se réveille…`,
    wakingBody: "Après un moment sans visite, le serveur se met en veille. Il lui faut jusqu'à une minute pour redémarrer.",
    failedTitle: `${BRAND} est momentanément injoignable`,
    failedBody: "Vérifiez votre connexion internet, puis réessayez. Vos données sont intactes.",
    // Build 11 (erreurs, point 12) : en mode avion au lancement, plus « le serveur se réveille » pendant une minute ;
    // tout de suite ce qui se passe, et l'app réessaie seule quand le réseau revient.
    offlineTitle: "Pas de connexion internet",
    offlineBody: `Vos données sont intactes. ${BRAND} réessaiera dès que la connexion reviendra.`,
    retry: "Réessayer",
    signOut: "Se déconnecter",
  },
  // Croquis 35 « Hors ligne, un seul message » (validé par le fondateur le 16 décembre 2026) : une seule capsule, en
  // haut, sous la barre, dans toute l'app (components/connection-capsule.tsx).
  connectivity: {
    offline: "Pas de connexion",
    retry: "Réessayer",
    waking: `${BRAND} se réveille…`,
    // VoiceOver : la capsule entière est le bouton ; l'annonce quand la connexion part, puis revient.
    offlineLabel: "Pas de connexion internet",
    retryHint: "Vérifie de nouveau la connexion.",
    backOnline: "De nouveau en ligne.",
  },
  auth: {
    errors: {
      invalidCredentials: "E-mail ou mot de passe incorrect.",
      emailNotConfirmed: "Confirmez votre e-mail avant de vous connecter (vérifiez votre boîte de réception, y compris les courriers indésirables).",
      alreadyRegistered: "Un compte existe déjà avec cet e-mail.",
      passwordTooShort: "Le mot de passe est trop court.",
      samePassword: "Choisissez un mot de passe différent de l'ancien.",
      linkExpired: "Ce lien n'est plus valable. Demandez un nouveau lien.",
      invalidEmail: "Adresse e-mail invalide.",
      rateLimited: "Trop de tentatives. Réessayez dans quelques minutes.",
      network: "Connexion impossible. Vérifiez votre connexion, puis réessayez.",
      signupsClosed: "Les inscriptions ne sont pas ouvertes pour le moment.",
    },
    continueWithApple: "Continuer avec Apple",
    // « Continuer avec Apple » (décision du fondateur du 16 décembre 2026 ; derrière une option éteinte par défaut).
    appleFailed: "La connexion avec Apple n'a pas abouti. Réessayez.",
    email: "E-mail",
    password: "Mot de passe",
    // Build 11 (croquis 9 et 13 « Connexion ») : l'œil des champs de mot de passe, lu par VoiceOver dans ses deux états.
    showPassword: "Afficher le mot de passe",
    hidePassword: "Masquer le mot de passe",
    signIn: {
      title: "Bon retour",
      subtitle: "Connectez-vous pour retrouver vos achats.",
      cta: "Se connecter",
      ctaLoading: "Connexion…",
      // Build 11 (croquis 13) : la question, puis un bouton encadré, en bas de l'écran.
      noAccount: "Pas encore de compte ?",
      createAccount: "Créer un compte",
      forgot: "Mot de passe oublié ?",
      // Adresse pas encore confirmée : le refus, puis où chercher l'e-mail (« Renvoyer l'e-mail » dessous).
      unconfirmed: "Confirmez votre e-mail avant de vous connecter.",
      unconfirmedHint: "Cherchez-le dans votre boîte de réception, y compris les courriers indésirables.",
    },
    forgot: {
      title: "Mot de passe oublié",
      subtitle: "Indiquez l'adresse e-mail de votre compte : nous vous enverrons un lien pour choisir un nouveau mot de passe.",
      cta: "Envoyer le lien",
      ctaLoading: "Envoi…",
      sentTitle: "Vérifiez votre boîte mail",
      sentBody: (email: string) =>
        `Si un compte existe pour ${email}, un e‑mail vient de partir.`,
      sentHint: "Ouvrez le lien sur cet appareil de préférence ; il est valable une heure. Pensez aux courriers indésirables.",
      back: "Retour à la connexion",
    },
    reset: {
      title: "Nouveau mot de passe",
      subtitle: "Choisissez un mot de passe d'au moins 8 caractères.",
      password: "Nouveau mot de passe",
      confirm: "Confirmation du mot de passe",
      cta: "Enregistrer",
      ctaLoading: "Enregistrement…",
      tooShort: "Le mot de passe doit contenir au moins 8 caractères.",
      mismatch: "Les deux mots de passe ne sont pas identiques.",
      done: "Mot de passe modifié",
      checking: "Vérification du lien…",
      expiredTitle: "Ce lien n'est plus valable",
      expiredBody: "Il a expiré (au bout d'une heure) ou a déjà servi. Demandez un nouveau lien.",
      invalidTitle: "Lien incomplet",
      invalidBody: "Ouvrez directement le lien reçu par e-mail, sans le modifier, ou demandez-en un nouveau.",
      newLink: "Demander un nouveau lien",
    },
    signUp: {
      title: "Créer un compte",
      // La promesse plutôt qu'un « vault » encore inconnu (lot « premier essai »).
      subtitle: "Retrouvez où acheter ce que vous repérez.",
      consent: "J'accepte les conditions d'utilisation et la politique de confidentialité.",
      ageDeclaration: (age: number) => `Je certifie avoir au moins ${age} ans.`,
      consentRequired: "Merci d'accepter les conditions d'utilisation et la politique de confidentialité pour continuer.",
      analyticsConsent: USAGE_STATS_CONSENT,
      ageRequired: (age: number) => `${BRAND} est réservé aux personnes âgées d'au moins ${age} ans : merci de le certifier pour continuer.`,
      cta: "Créer mon compte",
      ctaLoading: "Création…",
      // Build 11 : la question, puis le bouton encadré « Se connecter », en bas de l'écran (comme à la connexion).
      hasAccount: "Déjà un compte ?",
      confirmTitle: "Vérifiez votre boîte mail",
      confirmBody: (email: string) =>
        `Nous avons envoyé un lien de confirmation à ${email}. Ouvrez-le pour activer votre compte, puis revenez vous connecter.`,
      backToSignIn: "Retour à la connexion",
    },
    // Croquis 31 « Inscription sans quitter l'app » (validé par le fondateur le 16 décembre 2026) : le code à 6 chiffres
    // de l'e-mail, derrière une option éteinte tant que l'e-mail ne l'envoie pas.
    signUpCode: {
      title: "Entrez le code",
      body: (email: string) => `Nous l'avons envoyé à ${email}.`,
      autofill: "L'iPhone le propose au-dessus du clavier.",
      field: "Code à 6 chiffres reçu par e-mail",
      verifying: "Vérification du code…",
      invalid: "Ce code ne correspond pas ou n'est plus valable. Vérifiez-le, ou demandez-en un nouveau.",
      linkUsed: "Vous avez déjà touché le lien de l'e-mail ? Votre adresse est confirmée : connectez-vous.",
      resend: "Renvoyer le code",
      // Le décompte du croquis : « Renvoyer le code dans 0:42 ».
      resendIn: (wait: string) => `Renvoyer le code dans ${wait}`,
      resent: "Code renvoyé. Pensez à regarder aussi dans les courriers indésirables.",
    },
  },
  // Lot « app iPhone prête » (chantier 4) : mise à jour obligatoire (point 11)
  // et bouton appareil photo du Spotter (point 14).
  appUpdate: {
    title: `Mettez à jour ${BRAND}`,
    body: `Cette version de ${BRAND} n'est plus prise en charge. Installez la dernière version depuis l'App Store pour continuer.`,
    openStore: "Ouvrir l'App Store",
    searchStore: `Ouvrez l'App Store, cherchez « ${BRAND} », puis touchez « Mettre à jour ».`,
  },
  underAge: {
    title: (age: string) => `Aux États-Unis, ${BRAND} est réservé aux ${age} ans et plus`,
    body: "L'âge indiqué par votre compte Apple est en dessous. Cette information reste sur votre iPhone : nous ne la gardons pas et nous ne l'envoyons à personne.",
    wrongAge: "Si cet âge est faux, corrigez-le dans les Réglages de l'iPhone, puis rouvrez l'app.",
    account: "Si vous avez déjà un compte, écrivez-nous : nous le supprimerons.",
  },
  cameraCapture: {
    takePhoto: "Prendre une photo",
    denied: `${BRAND} n'a pas accès à l'appareil photo. Pour prendre une photo, autorisez-le dans les Réglages de l'iPhone, puis ${BRAND}.`,
    unavailable: (addPhoto: string) => `L'appareil photo n'a pas pu s'ouvrir. Réessayez, ou choisissez une photo avec « ${addPhoto} ».`,
  },
  // Lot « anti-robots » (point 17) : vérification Cloudflare Turnstile avant
  // connexion, inscription, « mot de passe oublié » et renvoi de l'e-mail.
  robotCheck: {
    checking: "Vérification anti-robots en cours…",
    failed: "Vérification impossible : réessayez.",
    retry: "Réessayer",
    rejected: "La vérification anti-robots a échoué : réessayez.",
    frameTitle: "Vérification anti-robots",
  },
  // Lot « messages, plus de confort » (migration 0044) : aimer un message, y
  // répondre, le supprimer, envoyer une publication dans une conversation.
  messageActions: {
    like: "Aimer",
    unlike: "Ne plus aimer",
    reply: "Répondre",
    // Croquis 59 « Réactions comme Instagram » (validé par le fondateur le 18 décembre 2026) : copier le texte d'un
    // message, le transférer à une ou plusieurs personnes. « Bloquer » a quitté ce menu (il reste dans le « ••• » de la
    // conversation).
    copy: "Copier",
    forward: "Transférer",
    delete: "Supprimer",
    report: "Signaler",
    deleteConfirm: "Supprimer ce message pour vous deux ?",
    deleted: "Message supprimé",
    replyingTo: (name: string) => `Réponse à ${name}`,
    replyingToSelf: "Réponse à votre message",
    cancelReply: "Annuler la réponse",
    quoteUnavailable: "Message indisponible",
    postUnavailable: "Publication indisponible",
    sendPost: "Envoyer dans un message",
    previewPost: "Publication partagée",
    // Ce que VoiceOver lit, et le reste de l'écran.
    optionsHint: "Répondre à ce message, le copier, le transférer ou le supprimer",
    quoteFromYou: "Vous",
    likedByYou: "Aimé par vous",
    likedBy: (name: string) => `Aimé par ${name}`,
    likedByBoth: (name: string) => `Aimé par vous et ${name}`,
    likeError: "Votre j'aime n'a pas pu être enregistré. Réessayez.",
    deleteError: "Ce message n'a pas pu être supprimé. Réessayez.",
    // Croquis 59 : le message court commun, une fois le texte copié.
    copied: "Message copié",
    copyError: "Le message n'a pas pu être copié. Réessayez.",
    attachedPost: "Publication jointe",
    attachedPostBy: (name: string) => `Publication de ${name}`,
    removePost: "Retirer la publication",
    openPost: (name: string) => `Voir la publication de ${name}`,
    chooseHintPost: "La publication sera jointe à votre message, vous pourrez ajouter un mot. La personne ne la verra que si elle a le droit de la voir.",
    // File de modération : un message supprimé par son auteur.
    deletedByAuthorOn: (date: string) => `Supprimé par son auteur le ${date}`,
    // Accessibilité (analyse VoiceOver du 16 décembre 2026) : ce que VoiceOver lit pour une bulle, qui l'a écrite, ce
    // qu'elle contient et l'heure ; à l'écran, seuls le côté, la couleur et la ligne de date le disaient.
    spokenMessage: (who: string, content: string, time: string) => `${who} : ${content}. ${time}`,
    spokenReplyTo: (name: string, excerpt: string) => `En réponse à ${name} : ${excerpt}`,
    spokenReplyToYou: (excerpt: string) => `En réponse à votre message : ${excerpt}`,
    spokenReplyUnavailable: "En réponse à un message indisponible",
    // Feuille des actions : ouvrir la publication reçue (VoiceOver).
    viewPost: "Voir la publication",
    // Build 11 (croquis 12 « Réactions », validé par le fondateur le 14 décembre 2026 ; une personne qui teste l'app :
    // « on ne peut pas react aux msg ») : six réactions, comme sur Instagram. Leur nom (boutons de la capsule, actions
    // de VoiceOver, pastille au coin de la bulle) ; le cœur de la capsule remplace « Aimer » dans le menu.
    reactionHeart: "Cœur",
    reactionLaugh: "Rire",
    reactionWow: "Surprise",
    reactionSad: "Tristesse",
    reactionAngry: "Colère",
    reactionThumbs: "Pouce levé",
    reactWith: (reaction: string) => `Réagir : ${reaction}`,
    removeReaction: (reaction: string) => `Retirer votre réaction : ${reaction}`,
    reactionByYou: (reaction: string) => `Vous avez réagi : ${reaction}`,
    reactionBy: (name: string, reaction: string) => `${name} a réagi : ${reaction}`,
    reactionError: "Votre réaction n'a pas pu être enregistrée. Réessayez.",
    // Le petit « + » de la capsule (build 15, croquis validé par le fondateur le 28 décembre 2026) : la grille des autres
    // émojis, par thème ; VoiceOver lit leur nom, donné par le téléphone.
    moreReactions: "Autres émojis",
    pickTitle: "Réagir",
    pickGroups: { faces: "Visages", hands: "Gestes", hearts: "Cœurs", style: "Mode", party: "Fête et nature" },
  },
  // Lot quotas (migration 0053) : la part du mois d'un compte gratuit,
  // annoncée quand il en reste 20 ou moins, et à 0 avec la date du retour.
  monthlyQuota: {
    remaining: (n: number) => (n === 1 ? "Il vous reste 1 recherche ce mois-ci." : `Il vous reste ${n} recherches ce mois-ci.`),
    // « de novembre », « d'avril », « d'août », « d'octobre ».
    usedUp: (limit: number, month: string) => {
      const ofMonth = `${/^[aeiouâéè]/i.test(month) ? "d'" : "de "}${month}`;
      return limit === 1 ? `Vous avez utilisé votre recherche ${ofMonth}.` : `Vous avez utilisé vos ${limit} recherches ${ofMonth}.`;
    },
    // La part repart à la date de chaque membre (30 décembre 2026) : le nom du mois, « ce mois-ci » et « le mois prochain »
    // ne se disent que si cette date est un 1er (lib/spot-capacity.ts, startsMonth).
    remainingUntil: (n: number, day: string) => (n === 1 ? `Il vous reste 1 recherche jusqu'au ${day}.` : `Il vous reste ${n} recherches jusqu'au ${day}.`),
    usedUpPlain: (limit: number) => (limit === 1 ? "Vous avez utilisé votre recherche." : `Vous avez utilisé vos ${limit} recherches.`),
    usedUpUnknown: "Vous avez utilisé toutes vos recherches de ce mois-ci.",
    usedUpAll: "Vous avez utilisé toutes vos recherches.",
    backOn: (day: string) => `Elles reviennent le ${day}.`,
    backSoon: "Elles reviennent au début du mois prochain.",
    backMonthly: "Elles reviennent chaque mois.",
  },
  // Compte privé et demandes d'abonnement (lot « vie sociale », migration 0045).
  privateAccount: {
    sectionTitle: "Confidentialité du compte",
    settingTitle: "Compte privé",
    settingHelp: "Seuls les abonnés que vous acceptez voient vos publications, vos listes et vos j'aime. Vos abonnés actuels restent abonnés.",
    settingError: "Le réglage n'a pas pu être enregistré. Réessayez.",
    // Charte d'homogénéité (R3) : l'alerte au centre, la question et une ligne ; « Annuler » ramène l'interrupteur.
    goPublicConfirm: "Passer en compte public ?",
    goPublicConfirmLine: "Les demandes en attente seront effacées.",
    goPublicYes: "Passer en public",
    shellNotice: "Ce compte est privé. Abonnez-vous pour voir ses publications.",
    lockLabel: "Compte privé",
    requested: "Demandé",
    requestedHint: "Touchez pour annuler",
    requestsTitle: "Demandes d'abonnement",
    requestsEntry: (n: number) => `Demandes d'abonnement (${n})`,
    accept: "Accepter",
    acceptLabel: (name: string) => `Accepter la demande de ${name}`,
    decline: "Refuser",
    declineLabel: (name: string) => `Refuser la demande de ${name}`,
    requestsEmpty: "Aucune demande en attente",
    requestsLoadError: "Impossible de charger les demandes.",
    requestsMore: "Afficher la suite",
    requestActionError: "Votre réponse à cette demande n'a pas pu être envoyée. Réessayez.",
    notifRequest: "demande à vous suivre.",
    notifAccepted: "a accepté votre demande.",
    postNote: "Compte privé : seuls vos abonnés voient vos publications.",
  },
  // Listes des abonnés et des abonnements (lot « vie sociale », sans migration).
  memberLists: {
    followersTitle: "Abonnés",
    followingTitle: "Abonnements",
    followersEmpty: "Personne ne vous suit pour l'instant",
    followersEmptyOther: "Ce compte n'a pas encore d'abonnés",
    followingEmpty: "Vous ne suivez encore personne",
    followingEmptyOther: "Ce compte ne suit encore personne",
    findPeople: "Rechercher des profils",
    loadError: "Impossible de charger cette liste.",
    remove: "Retirer",
    removeLabel: (name: string) => `Retirer ${name} de vos abonnés`,
    removeConfirm: (name: string) => `Retirer ${name} de vos abonnés ?`,
    removeConfirmLine: "Cette personne ne sera pas prévenue.",
    removed: "Abonné retiré",
    removeError: "Le retrait a échoué. Réessayez.",
    openFollowers: (n: number) => `${n.toLocaleString("fr-FR")} abonné${n > 1 ? "s" : ""}, ouvrir la liste`,
    openFollowing: (n: number) => `${n.toLocaleString("fr-FR")} abonnement${n > 1 ? "s" : ""}, ouvrir la liste`,
    loadMore: "Afficher la suite",
    // Retours du build 11 (point 12) : le champ « Rechercher » des listes Abonnés et Abonnements (glossaire : « Rechercher
    // un profil », « Aucun profil trouvé »).
    search: "Rechercher",
    searchLabel: "Rechercher un profil",
    searchEmpty: "Aucun profil trouvé",
    // Liste « Aimé par » (lot « vie sociale »).
    likesTitle: "Aimé par",
    likesEmpty: "Personne n'a encore aimé cette publication",
    openLikes: (n: number) => `${n.toLocaleString("fr-FR")} j'aime, voir qui a aimé`,
    likesPartial: "Certains comptes n'apparaissent pas dans cette liste.",
    // La même phrase, titre de la liste vide (version 6 : pas de point dans un titre).
    likesPartialTitle: "Certains comptes n'apparaissent pas dans cette liste",
  },
  // Commentaires : réponses, j'aime, mentions (lot « vie sociale », migration 0046).
  commentThreads: {
    reply: "Répondre",
    // Lu par VoiceOver sur « Répondre » (analyse VoiceOver du 16 décembre 2026).
    replyLabel: (name: string) => `Répondre à ${name}`,
    replyingTo: (name: string) => `Réponse à ${name}`,
    cancelReply: "Annuler la réponse",
    showReplies: (n: number) => (n === 1 ? "Voir la réponse" : `Voir les ${n} réponses`),
    hideReplies: "Masquer les réponses",
    moreReplies: "Voir les réponses suivantes",
    repliesLoadError: "Impossible de charger les réponses.",
    like: "Aimer ce commentaire",
    unlike: "Ne plus aimer",
    likes: (n: number) => `${n} j'aime`,
    likeError: "Votre j'aime n'a pas pu être enregistré. Réessayez.",
    mentionHint: "Tapez @ pour mentionner un membre",
    suggestionsLabel: "Membres à mentionner",
    suggestionLabel: (name: string) => `Mentionner ${name}`,
    settingTitle: "Qui peut me mentionner",
    settingHelp: "Dans un commentaire ou sur une photo.",
    settingError: "Le réglage n'a pas pu être enregistré. Réessayez.",
    everyone: "Tout le monde",
    following: "Comptes que je suis",
    nobody: "Personne",
    notifReply: "a répondu à votre commentaire.",
    notifMention: "vous a mentionné dans un commentaire.",
    removeMyMention: "Retirer ma mention",
    mentionRemoved: "Mention retirée",
    mentionRemoveError: "La mention n'a pas pu être retirée. Réessayez.",
  },
  // Plusieurs photos, identifier des personnes (lot « vie sociale », migration 0047).
  carousel: {
    addPhotos: "Ajouter jusqu'à 5 photos",
    addMorePhotos: "Ajouter des photos",
    removePhoto: (i: number) => `Retirer la photo ${i}`,
    uploading: (i: number, n: number) => `Envoi de la photo ${i} sur ${n}…`,
    photoFailed: "Cette photo n'a pas pu être envoyée.",
    photoRefused: "Cette photo ne peut plus être ajoutée à la publication.",
    publishWithout: "Continuer sans cette photo",
    position: (i: number, n: number) => `Photo ${i} sur ${n}`,
    next: "Photo suivante",
    previous: "Photo précédente",
    morePhotos: "Plusieurs photos",
    tagPeople: "Identifier des personnes",
    // Glossaire (R30, charte du 16 décembre 2026) : toujours « Rechercher un profil ».
    searchPeople: "Rechercher un profil",
    noPeopleFound: "Aucun profil trouvé.",
    addPerson: (name: string) => `Identifier ${name}`,
    removePerson: (name: string) => `Retirer ${name}`,
    peopleTitle: "Personnes identifiées",
    showPeople: (n: number) => (n === 1 ? "Une personne identifiée, voir la liste" : `${n} personnes identifiées, voir la liste`),
    removeMyTag: "Retirer mon identification",
    removeMyTagConfirm: "Retirer votre identification ?",
    removeMyTagLine: "Vous n'apparaîtrez plus sur cette publication.",
    removeMyTagCta: "Retirer",
    tagRemoved: "Identification retirée",
    tagRemoveError: "L'identification n'a pas pu être retirée. Réessayez.",
    peopleNote: "Une personne n'apparaît que si elle accepte d'être identifiée. 5 personnes au plus.",
    notifTag: "vous a identifié dans une publication.",
    uploadStopped: "Votre publication est publiée, mais certaines photos n'ont pas pu être envoyées.",
  },
  // Publications enregistrées (lot « vie sociale », migration 0048).
  savedPosts: {
    save: "Enregistrer",
    unsave: "Retirer des enregistrées",
    saved: "Enregistrée",
    removed: "Retirée des enregistrées",
    file: "Ajouter à une collection",
    filed: (name: string) => `Ajoutée à « ${name} »`,
    unfiled: "Enregistrée sans collection",
    sheetTitle: "Ajouter à une collection",
    noCollection: "Sans collection",
    collectionsLoadError: "Vos collections n'ont pas pu être chargées.",
    listTitle: "Publications enregistrées",
    // Charte (R16, croquis 26) : l'écran vide commun, un titre court puis une phrase.
    listEmpty: "Aucune publication enregistrée",
    listEmptyHint: "Touchez le signet sous une publication pour la retrouver ici.",
    listLoadError: "Vos publications enregistrées n'ont pas pu être chargées.",
    loadMore: "Afficher la suite",
    collectionTabLabel: (name: string) => `Rangées dans « ${name} ».`,
    collectionEmpty: "Aucune publication rangée dans cette collection",
    privateNote: "Vous seul voyez vos publications enregistrées.",
    savedLabel: "Publication enregistrée",
    notSavedLabel: "Enregistrer la publication",
    savedHint: "Ouvre les choix : l'ajouter à une collection, ou la retirer.",
    saveError: "La publication n'a pas pu être enregistrée. Réessayez.",
    unsaveError: "La publication n'a pas pu être retirée. Réessayez.",
  },
  // Épingles et lien en bio (lot « vie sociale », migration 0049).
  profilePins: {
    pin: "Épingler sur mon profil",
    unpin: "Retirer l'épingle",
    pinned: "Publication épinglée",
    unpinned: "Épingle retirée",
    pinError: "L'épingle n'a pas pu être changée. Réessayez.",
    pinnedMark: "Épinglée",
    linkLabel: "Lien",
    linkHelp: "Une adresse qui commence par https://. Elle est visible sur votre profil.",
    linkInvalid: "Ce lien n'est pas valide. Il doit commencer par https://.",
    linkTooLong: "Ce lien est trop long (200 caractères au plus).",
    leaveTitle: `Vous allez quitter ${BRAND}`,
    leaveBody:
      `Ce lien a été ajouté par un membre. ${BRAND} ne contrôle pas ce site et ne peut pas vérifier où il mène. Ne saisissez jamais votre mot de passe ${BRAND} ailleurs que dans l'app.`,
    leaveAddress: "Adresse complète",
    open: "Ouvrir le lien",
    cancel: "Annuler",
    linkA11y: (host: string) => `Lien vers ${host}, s'ouvre hors de ${BRAND}`,
    moderationLink: "Lien du profil",
    removeBioAlsoLink: "Le lien du profil sera retiré avec elle.",
    // Profil signalé sans bio, avec un lien : le même retrait, nommé d'après ce qu'il retire.
    removeLinkOnly: "Retirer le lien",
    removeLinkOnlyWarning:
      "Retirer le lien de ce profil ? Il sera effacé : cette décision ne s'annule pas. La personne sera prévenue, avec le motif choisi. Elle pourra en mettre un autre, sauf si son compte est suspendu.",
    linkRemovedSaved: "Lien retiré.",
  },
  // Fil « Pour vous » et suggestions de comptes (lot « découverte », migration 0050).
  forYou: {
    tabFollowing: "Abonnements",
    tabForYou: "Pour vous",
    tabsLabel: "Fil à afficher",
    how: "Publications publiques récentes de comptes que vous ne suivez pas, classées par date, j'aime et commentaires. Même ordre pour tous.",
    emptyTitle: "Rien de nouveau pour l'instant",
    empty: "Revenez un peu plus tard.",
    end: "Vous avez tout vu.",
    loadError: "« Pour vous » n'a pas pu être chargé.",
    suggestionsTitle: "Comptes à découvrir",
    suggestionsHow: "Suivis par vos abonnements, puis les plus actifs.",
    suggestionsEmpty: "Pas de suggestion pour l'instant.",
    settingTitle: "Proposer mon compte aux autres membres",
    settingHelp:
      "Vos publications publiques peuvent apparaître dans « Pour vous » et votre compte dans les suggestions. Désactivé : seuls vos abonnés et les visiteurs de votre profil les voient.",
    settingError: "Le réglage n'a pas pu être enregistré. Réessayez.",
  },
  // Notifications d'activité sur le téléphone (lot « découverte », migration 0051).
  activityPush: {
    title: "Notifications d'activité",
    help: "Sur cet iPhone. Elles disent seulement qui a fait quoi, jamais le contenu.",
    likes: "J'aime",
    comments: "Commentaires et réponses",
    follows: "Abonnés et demandes d'abonnement",
    mentions: "Mentions et identifications",
    offerTitle: "Activer les notifications d'activité ?",
    offerBody: "Recevez une notification quand quelqu'un aime, commente, s'abonne ou vous mentionne. Vous pourrez choisir dans Réglages.",
    enable: "Activer",
    later: "Plus tard",
    denied: `Les notifications sont refusées pour ${BRAND} dans les Réglages de l'iPhone.`,
  },
  // La page look (lot « page look », migration 0057, décisions du fondateur du
  // 23 novembre 2026) : « Partager le look » crée un lien vers une page en
  // lecture seule, visible sans compte (app/look.tsx). Jamais le nom du membre.
  look: {
    share: "Partager le look",
    creating: "Création du lien…",
    sheetTitle: "Créer un lien vers cette pièce ?",
    sheetBody: (date: string) =>
      `Toute personne qui a le lien verra la pièce, les boutiques et les prix vus le ${date}, sans compte. Jamais votre photo, ni votre nom, ni vos recherches. Le lien disparaît au plus tard 30 jours après sa création ; vous pouvez l'arrêter avant dans Réglages, puis Vos données.`,
    confirm: "Créer le lien",
    cancel: "Annuler",
    shareMessage: (piece: string) => `Regardez ce que j'ai trouvé avec ${BRAND} : ${piece}`,
    linkCopied: "Lien copié",
    createError: "Le lien n'a pas pu être créé. Réessayez.",
    shopsPending: "Les boutiques arrivent encore : réessayez dans un instant.",
    limitReached: "Vous avez déjà 30 pages partagées : arrêtez-en une dans Réglages, puis Vos données.",
    pageTitle: `Une pièce trouvée avec ${BRAND}`,
    priceSeen: (price: string, date: string) => `${price}, vu le ${date}`,
    // Version 6 : le prix seul en grand, sa boutique à sa suite, sa date dessous.
    atShop: (shop: string) => `chez ${shop}`,
    seenOn: (date: string) => `Prix vu le ${date}`,
    priceAndStockSeenOn: (date: string) => `Prix et stock vus le ${date}`,
    stockSeenOn: (date: string) => `Stock vu le ${date}`,
    // La date est écrite une seule fois (ci-dessus, et sous le titre des autres boutiques) ; VoiceOver la lit à chaque ligne.
    inStockShort: "En stock d'après Google",
    soldOutShort: "Épuisée d'après Google",
    allInStock: "Toutes en stock d'après Google.",
    identifiedWithPrices: (shops: number, low: string, high: string) => `Identifiée d'après les titres de ${shops} boutiques, de ${low} à ${high}`,
    identifiedOnePrice: (shops: number, price: string) => `Identifiée d'après les titres de ${shops} boutiques, toutes à ${price}`,
    identified: (shops: number) => `Identifiée d'après les titres de ${shops} boutiques`,
    dateNote: (date: string) => `Prix et stock vus dans les boutiques le ${date}. Ils ont pu changer depuis : vérifiez sur le site de la boutique.`,
    // Une seule boutique : la date est déjà sous son prix, la note garde l'avertissement.
    changedNote: "Le prix et le stock ont pu changer depuis.",
    inStock: (date: string) => `En stock, d'après Google le ${date}`,
    soldOut: (date: string) => `Épuisée, d'après Google le ${date}`,
    // Le verdict avec la date à la place de « au moment de la recherche » ; les autres phrases restent celles du résultat.
    verdictIdentifiedWithPrices: (shops: number, low: string, high: string, date: string) =>
      `Pièce identifiée, d'après les titres des boutiques : ${shops} boutiques, de ${low} à ${high} le ${date}.`,
    verdictIdentifiedOnePrice: (shops: number, price: string, date: string) => `Pièce identifiée, d'après les titres des boutiques : ${shops} boutiques, toutes à ${price} le ${date}.`,
    // Lu par VoiceOver sur chaque lien de boutique.
    shopLinkLabel: (shop: string, price: string, date: string) => `Voir chez ${shop}, ${price}, vu le ${date}`,
    shopLinkLabelNoPrice: (shop: string) => `Voir chez ${shop}, prix à vérifier sur le site de la boutique`,
    findMine: "Trouver la mienne",
    findMineHint: `Créez un compte ${BRAND} pour retrouver une pièce vue en vidéo ou en photo.`,
    findMineExplain: `${BRAND} retrouve une pièce vue dans une vidéo ou sur une photo, et les boutiques qui la vendent.`,
    footer: (date: string) => `Page partagée par un membre de ${BRAND}. Elle disparaît au plus tard le ${date}.`,
    report: "Signaler cette page",
    // Objet de l'e-mail du signalement (« Signaler cette page »).
    reportSubject: "Signalement d'une page look",
    goneTitle: "Cette page n'est plus disponible",
    goneBody: "Le lien a expiré ou son auteur a arrêté le partage.",
    discover: `Découvrir ${BRAND}`,
    loading: "Chargement de la page…",
    loadErrorTitle: "La page n'a pas pu être chargée",
    loadErrorBody: "Vérifiez votre connexion internet, ou réessayez dans un instant.",
    settingsEntry: "Pages look partagées",
    createdExpires: (created: string, expires: string) => `Créée le ${created}, disparaît le ${expires}`,
    copyLink: "Copier le lien",
    stop: "Arrêter le partage",
    stopConfirm: "Arrêter ce partage ?",
    stopConfirmLine: "Le lien ne fonctionnera plus.",
    stopConfirmCta: "Arrêter",
    empty: "Aucune page look partagée",
    moderationField: "Lien de la page look à arrêter",
    moderationStopped: "Page arrêtée.",
    // Site : le navigateur a refusé le partage après l'attente de la création du lien.
    tapToShare: "Le lien est créé : touchez « Partager le look » pour l'envoyer.",
  },
  // Lot « étagères des amis » (migration 0058) : montrer ses Envies et son
  // Vault à ses amis, si on le décide ; onglets en lecture seule sur le profil d'un ami.
  friendShelves: {
    settingWishesTitle: "Montrer mes Envies à mes amis",
    settingWishesHelp: `Activé : vos amis (les membres que vous suivez et qui vous suivent) voient vos Envies, sauf celles rangées seulement dans des collections « Privée » : titre, image (une copie faite par ${BRAND}), prix, lien vers la boutique, votre alerte de prix et le nom de vos collections « Mes amis ». Ils ne peuvent rien modifier. Jamais les pièces reçues ni vos publications enregistrées.`,
    settingVaultTitle: "Montrer mes achats à mes amis",
    settingVaultHelp: "Activé : vos amis voient vos achats, avec leur nom, leur catégorie, leur photo (y compris les photos que vous avez prises vous-même), leur date d'ajout et la mention « Achat vérifié ». Ils ne peuvent rien modifier.",
    wishesShown: "Vos amis voient maintenant vos Envies.",
    vaultShown: "Vos amis voient maintenant vos achats.",
    wishesPrivateAgain: "Vos Envies sont de nouveau privées.",
    // Avec les collections : celles montrées aux amis le restent.
    wishesPrivateAgainCollections: "Vos amis ne voient plus que les Envies rangées dans une collection montrée à vos amis.",
    vaultPrivateAgain: "Vos achats sont de nouveau privés.",
    settingError: "Le réglage n'a pas pu être enregistré. Réessayez.",
    // Profil d'un ami : les onglets, en lecture seule.
    tabsLabel: "Ce que vous pouvez voir",
    shownBecauseFriends: "Visible parce que vous êtes amis.",
    emptyWishes: "Aucune envie pour l'instant",
    emptyVault: "Aucun achat pour l'instant",
    loadError: "Impossible de charger ces pièces.",
    loadMoreError: "Impossible de charger la suite.",
    close: "Fermer",
    // Charte (R4) : l'appui long sur une case d'une étagère.
    open: "Ouvrir",
    // Notes « privé » quand le réglage est allumé (fiche d'une pièce du Vault, ajout d'une pièce, fiche d'une envie).
    vaultItemNote: "Vos amis voient vos achats, avec la date d'ajout et la mention « Achat vérifié » (Réglages) ; personne d'autre ne les voit. Pour montrer cette pièce à d'autres, publiez-la sur votre profil.",
    // Une pièce ajoutée toute seule (achat signalé par la boutique), pas encore montrée.
    vaultItemOnlyYou: "Vous seul voyez cette pièce dans vos achats. Pour la montrer à d'autres, publiez-la sur votre profil.",
    // Dans Réglages, seulement quand des boutiques peuvent signaler les achats.
    vaultAddedAlone: "Une pièce ajoutée toute seule reste pour vous, tant que vous ne la montrez pas.",
    whoSees: "Qui la voit",
    onlyYou: "Vous seul",
    yourFriends: "Vos amis",
    vaultFormNote: "Vos amis verront cette pièce dans vos achats (Réglages, puis « Montrer mes achats à mes amis »).",
    wishShareHint: "Vos amis voient vos Envies, sauf celles rangées seulement dans des collections « Privée ». Vous pouvez désactiver ce partage dans Réglages.",
    // Refonte (réglages allumés par défaut) : l'information montrée avant que rien ne soit vu, sur votre profil et dans Réglages.
    noticeTitle: "Ce que vos amis peuvent voir",
    noticeIntro: "Vos amis (les membres que vous suivez et qui vous suivent) pourront voir sur votre profil, sans rien pouvoir modifier :",
    noticeWishes: "Vos Envies, avec leur prix, votre alerte de prix et le nom de vos collections « Mes amis ». Une envie rangée dans une collection « Privée » n'y apparaît pas, sauf si elle est aussi dans une collection « Mes amis ».",
    noticeVault: "Vos achats, avec leur photo (y compris celles que vous avez prises vous-même), leur date d'ajout et la mention « Achat vérifié ».",
    noticeOutro: "Vos Envies et vos achats ne s'ouvrent à vos amis qu'après votre réponse (vos collections « Mes amis » restent montrées comme avant). Personne n'est prévenu quand vos amis regardent. Vous pourrez changer d'avis à tout moment dans Réglages.",
    // Recette dans le simulateur (retours du fondateur sur le build 11, point 37, 17 décembre 2026) : la carte occupait
    // tout l'écran du profil. Elle dit l'essentiel en une phrase (selon ce qui est allumé) ; le texte complet ci-dessus
    // s'ouvre sur place avec « En savoir plus », avant de répondre (rien n'est montré aux amis avant la réponse).
    noticeShortBoth: "Vos amis pourront voir vos Envies et vos achats sur votre profil, sans rien pouvoir modifier.",
    noticeShortWishes: "Vos amis pourront voir vos Envies sur votre profil, sans rien pouvoir modifier.",
    noticeShortVault: "Vos amis pourront voir vos achats sur votre profil, sans rien pouvoir modifier.",
    noticeMore: "En savoir plus",
    noticeLess: "Voir moins",
    // Glossaire (R30, 16 décembre 2026) : « OK » accuse réception, « Désactiver » pour l'interrupteur ; la politique de
    // confidentialité nomme ces deux boutons (mise à jour en même temps, à relire par l'avocat).
    noticeOk: "OK",
    noticeOff: "Désactiver",
    noticeOkDone: "C'est noté. Vous pouvez désactiver ce partage à tout moment dans Réglages.",
    noticeOffDone: "Désactivé. Vous pouvez le réactiver dans Réglages.",
    // Réglage allumé avant d'avoir lu l'information : rien n'est encore montré.
    wishesOnPending: "Activé. Vos amis verront vos Envies quand vous aurez lu « Ce que vos amis peuvent voir ».",
    vaultOnPending: "Activé. Vos amis verront vos achats quand vous aurez lu « Ce que vos amis peuvent voir ».",
    // Profil d'un ami : ce qu'il voit en plus sur la petite feuille d'une pièce.
    priceAlertOn: "Alerte de prix activée",
    priceAlertBelow: (price: string) => `Alerte de prix : sous ${price}`,
    inCollections: (names: string) => `Dans ses collections : ${names}`,
    addedOn: (date: string) => `Ajoutée le ${date}`,
  },
} as const;
