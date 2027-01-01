// Conditions d'utilisation — PROJET rédigé par Claude Code d'après le
// fonctionnement réel de l'app (Lot Q, bloc 5, décision 3). À faire valider
// par un professionnel. Aucune information sur l'éditeur n'est inventée : les
// champs « [À compléter : …] » sont à remplir par le fondateur. Toute
// modification du texte ⇒ changer la version dans LEGAL_DOCUMENT_VERSIONS
// (packages/shared-types).
// Build 6 (2026-12-03, lot « textes juridiques du build 6 »), SANS changer
// LEGAL_DOCUMENT_VERSIONS (consigne du fondateur, comme la politique) :
// l'ordre « Pertinence » et la boutique de la marque de la pièce
// (BRAND_SHOP_FIRST_ENABLED, éteint par défaut : écrit « peut »).
// Build 10 (2026-12-14), toujours SANS changer LEGAL_DOCUMENT_VERSIONS : « Mes vidéos » devient « Mes vidéos et
// photos » (accord du fondateur du 14 décembre) ; seul le nom change.
// Build 7 (2026-12-05, lot « textes juridiques du build 7 »), SANS changer
// LEGAL_DOCUMENT_VERSIONS : les vidéos et photos de TikTok ou d'Instagram
// affichées et gardées sur le téléphone (« Mes vidéos et photos ») restent à leurs
// auteurs et ne servent qu'à chercher une pièce (« Propriété intellectuelle »).
// Build 9 (2026-12-09, lot « textes juridiques du build 9 »), SANS changer
// LEGAL_DOCUMENT_VERSIONS : les publications s'affichent dans le lecteur officiel de
// la plateforme, plus rien n'est téléchargé ; seule la copie du moment spotté reste
// jusqu'à 30 jours sur le téléphone (« Propriété intellectuelle »).
// 30 décembre 2026 (lot « formules »), toujours SANS changer LEGAL_DOCUMENT_VERSIONS : les limites de recherche sans
// nombre (ils se règlent sur le serveur, et l'app les dit), le mois propre à chaque compte, et les « Formules payantes »
// (écrit « peuvent » : vrai aussi tant qu'aucune n'est en vente).
// 30 décembre 2026 (relecture juridique, lot « résultats »), toujours SANS changer LEGAL_DOCUMENT_VERSIONS : « Classement
// des résultats » (du plus proche au moins proche, prix et stock sans effet), la même règle que « Comment nous classons
// les résultats » dans l'app (i18n, result.ranking).
// 30 décembre 2026, avis de l'avocat (points 4 et 27), toujours SANS changer LEGAL_DOCUMENT_VERSIONS : ce que l'app fait déjà
// d'un signalement, d'un retrait et d'une suspension (routes/reports.ts, routes/moderation.ts, écran Activité), et où la
// recherche d'une formule s'arrête.
// 1er janvier 2027 (demande du fondateur : « toutes les autorisations qu'on peut mettre dans les conditions générales, on les
// met dans les conditions générales »), toujours SANS changer LEGAL_DOCUMENT_VERSIONS : « Ce que vous autorisez », et l'âge
// certifié en créant le compte, sans case à cocher. Ce que la loi ou Apple imposent de demander à part y est annoncé.
import { APP_NAME_DISPLAY as BRAND, BRAND_EMAILS } from "../constants/brand";
import { HOSTS, PUBLISHER } from "./publisher";
import type { LegalDocument } from "./types";

export const termsOfUse: LegalDocument = {
  type: "terms",
  title: "Conditions d'utilisation",
  sections: [
    {
      title: `Qui édite ${BRAND}`,
      blocks: [
        `${BRAND} est édité par ${PUBLISHER.name}, ${PUBLISHER.status}, ${PUBLISHER.address}.`,
        `Directeur de la publication : ${PUBLISHER.name}.`,
        `Contact : ${PUBLISHER.email} — téléphone : ${PUBLISHER.phone}.`,
        // Une adresse par sujet (décision du fondateur, 31 décembre 2026) ; les mêmes sur le site.
        `Pour nous écrire : une question, ${BRAND_EMAILS.contact} ; un problème dans l'app, un compte ou un abonnement, ${BRAND_EMAILS.support} ; vos données, ${BRAND_EMAILS.privacy} ; signaler un contenu ou demander un retrait, ${BRAND_EMAILS.report} ; droits d'auteur et autorités, ${BRAND_EMAILS.legal}.`,
        `Hébergement du serveur et du site : ${HOSTS.render}.`,
        `Hébergement des données et des photos : ${HOSTS.supabase} ; données stockées en Irlande.`,
      ],
    },
    {
      title: "Objet",
      blocks: [
        `Ces conditions encadrent votre utilisation de ${BRAND}, sur l'application et sur le site. En créant votre compte, vous les acceptez, ainsi que la politique de confidentialité.`,
      ],
    },
    {
      title: "Votre compte",
      blocks: [
        [
          "Vous devez avoir au moins 15 ans pour créer un compte. Aux États-Unis, vous devez avoir au moins 18 ans. Vous le certifiez en créant votre compte. Dans les États américains où la loi l'exige, l'app iPhone tient aussi compte de la tranche d'âge communiquée par votre compte Apple.",
          "Les informations que vous donnez doivent être exactes. Votre mot de passe est personnel : gardez-le confidentiel.",
          "Vous pouvez supprimer votre compte à tout moment : Réglages → Supprimer mon compte. La suppression est immédiate et définitive.",
          "Un compte sans aucune connexion pendant 3 ans est supprimé, après un e-mail d'avertissement.",
        ],
      ],
    },
    {
      title: "Ce que vous autorisez",
      blocks: [
        "En créant votre compte, vous autorisez ce qui suit, une fois pour toutes :",
        [
          "Vos images de recherche : pour trouver une pièce, l'image que vous soumettez, ou la partie que vous entourez, est transmise à notre prestataire de recherche, SerpApi, puis à Google.",
          "Vos mots et les titres trouvés : les mots que vous ajoutez à une recherche peuvent être transmis aux mêmes prestataires. Les titres et les noms de sites des premiers résultats peuvent être lus par l'IA d'Anthropic, pour chercher la même pièce dans d'autres boutiques ; aucune image ne lui est envoyée pour cela.",
          "Les liens TikTok et Instagram : la publication s'affiche dans le lecteur officiel de la plateforme, qui la charge lui-même chez TikTok ou chez Meta. Votre premier appui sur le bouton de lecture vaut accord.",
          "Vos photos de recherche : vous confirmez avoir le droit de les utiliser pour chercher une pièce.",
        ],
        "Quelques choix vous sont demandés à part, quand ils servent, parce que la loi ou Apple l'exige : les statistiques d'usage, l'ouverture d'un lien affilié avec une référence liée à votre compte, et les accès de votre iPhone (photos, appareil photo, notifications). Vous pouvez refuser chacun d'eux, et changer d'avis dans les Réglages.",
        "Le détail de ce qui est transmis, à qui et pourquoi, est dans la politique de confidentialité.",
      ],
    },
    {
      title: `Ce que fait ${BRAND}`,
      blocks: [
        `${BRAND} propose, à partir d'une image ou d'un lien que vous soumettez, des pièces de mode qui y ressemblent. Ces propositions viennent d'une recherche visuelle automatique : elles peuvent être inexactes ou incomplètes, et une pièce proposée n'est pas forcément celle de l'image.`,
        "Les prix, la disponibilité et les caractéristiques affichés viennent des marchands et peuvent avoir changé : seules font foi les informations du site du marchand.",
        `Classement des résultats : par défaut (« Pertinence »), les propositions vont de la plus proche à la moins proche de votre recherche, dans l'ordre donné par la recherche visuelle de Google pour votre image. Leur prix et leur stock ne changent pas cet ordre. Au-delà des trente premières, seules des offres avec un prix peuvent être ajoutées, à la fin. Si vous avez écrit des mots, les propositions qui y correspondent passent d'abord. Une page que ${BRAND} a reconnue comme une liste, ou comme un lien qui ne mène pas à la pièce, passe après les autres. ${BRAND} écarte les pages où l'on ne peut pas acheter et les sites de vente en gros ou réservés aux professionnels ; sa liste n'est pas complète. Vous pouvez aussi choisir un tri par prix ou des filtres, pour la recherche affichée seulement. Une commission ne change ni les pièces proposées, ni leur ordre.`,
        `Pour limiter les boutiques douteuses, ${BRAND} peut ne pas afficher certaines offres, et signale les boutiques officielles des marques, les boutiques connues et les prix inhabituellement bas ; dans « Cette pièce dans d'autres boutiques », les offres dont le titre nomme la même marque et le même modèle passent d'abord ; à ressemblance égale, la boutique officielle de la marque de la pièce passe en premier seulement quand ${BRAND} a pu vérifier qu'elle est bien celle de la marque de cette pièce, ce qui n'est pas toujours le cas, même quand elle porte la mention ; les autres boutiques officielles et les boutiques connues remontent un peu, et les offres à prix inhabituellement bas ou à l'adresse douteuse passent en dernier. Dans l'ordre « Pertinence », quand ${BRAND} a pu vérifier qu'une offre vient de la boutique officielle de la marque de la pièce et que son titre nomme la même marque et le même modèle, elle peut aussi être proposée en premier, en grand ou, sinon, en tête de sa liste, qu'elle vienne de la recherche visuelle ou de « Cette pièce dans d'autres boutiques » : la même règle vaut pour toutes les marques, et aucune marque ni boutique ne paie ${BRAND} pour cela. Ce n'est pas toujours possible : la marque est lue automatiquement dans les titres des résultats, la liste des boutiques officielles tenue par ${BRAND} n'est pas complète, et ${BRAND} ne cherche pas la boutique de la marque quand elle n'est pas dans les résultats. Une proposition qui correspond aux mots que vous avez écrits passe avant elle, une offre annoncée épuisée n'est pas mise en grand pour cette raison, et si vous avez déjà touché une proposition ou un bouton de la grande carte, la grande carte ne change plus d'elle-même. Dans les tris par prix, elle est rangée comme les autres offres. Ce n'est pas une garantie : vérifiez toujours la boutique avant de payer.`,
        `En tête des résultats, une phrase peut dire si la même pièce semble trouvée dans plusieurs boutiques (« Pièce identifiée »), probablement trouvée (« Pièce probablement trouvée »), ou si les propositions sont seulement des pièces qui se ressemblent. Elle est indicative : elle se fonde uniquement sur les titres des offres de « Cette pièce dans d'autres boutiques » (pour « Pièce identifiée », au moins deux boutiques connues ou sites officiels de marques, différents, hors places de marché et sites de revente, qui nomment la même marque et le même modèle), ne garantit ni que la pièce est la bonne, ni qu'elle est d'origine, ni son état, et ne change pas l'ordre des propositions.`,
        `${BRAND} ne vend aucune pièce. Si vous achetez une pièce, vous le faites directement auprès du marchand, selon ses propres conditions ; ${BRAND} n'est pas partie à cet achat.`,
        "Le nombre d'identifications peut être limité dans le temps, pour garantir le service à tous.",
        "Limites de recherche : un compte gratuit peut lancer un nombre limité de recherches par mois et par jour. Ces nombres peuvent changer. Les recherches non utilisées ne sont pas reportées. Une recherche, c'est une photo, une capture de vidéo ou un lien que vous envoyez, quel que soit le nombre de boutiques interrogées ensuite ; une recherche servie par notre mémoire des recherches récentes, ou qui échoue pour une raison technique, n'est pas comptée. Quand le service entier est très sollicité, les recherches peuvent aussi être suspendues pour un temps. Quand il vous en reste peu, l'app vous le dit avant de chercher ; quand elles sont utilisées, elle vous dit quand elles reviennent.",
        "Le fil « Pour vous » propose des publications publiques des 14 derniers jours de comptes que vous ne suivez pas, classées selon leur date et leur nombre de j'aime et de commentaires. Le classement est le même pour tous les membres et ne repose sur aucun profil de vos centres d'intérêt. Les comptes à découvrir sont d'abord des comptes suivis par vos abonnements, puis les comptes publics les plus actifs. Le fil « Abonnements » reste rangé par date. Vous pouvez refuser que votre compte et vos publications soient proposés (réglage « Proposer mon compte aux autres membres »).",
      ],
    },
    {
      title: "Formules payantes",
      blocks: [
        "L'app iPhone peut proposer des formules payantes. Ce que chacune comprend et son prix, celui de l'App Store, sont affichés avant l'achat. Vous n'êtes jamais obligé d'en prendre une : sans elle, votre compte reste gratuit. Les formules sont réservées aux personnes de 18 ans et plus, dans tous les pays : votre date de naissance vous est demandée avant le premier achat.",
        `Une formule est un abonnement d'un mois, pris et payé auprès d'Apple avec votre compte Apple. Il se renouvelle chaque mois, sauf si vous le résiliez au moins 24 heures avant l'échéance, dans les réglages de votre compte App Store. Résilié, il reste ouvert jusqu'à la fin du mois payé. Supprimer l'app ou votre compte ${BRAND} ne le résilie pas. En France, Apple Distribution International Ltd. encaisse le paiement, et le prix affiché comprend la TVA. Dans l'Union européenne, pour un premier abonnement, vous pouvez aussi demander l'annulation à Apple dans les 14 jours suivant votre reçu : « Renoncer au contrat (14 jours) », dans l'app, ouvre la page d'Apple. [À vérifier : rappel avant chaque renouvellement.]`,
        "Ce qui est compris dans une formule repart à chaque renouvellement ; ce qui n'est pas utilisé n'est pas reporté. Une formule comprend un nombre de recherches par mois, écrit dans l'app avant l'achat. Si vous activez les récompenses, un achat signalé par une boutique partenaire y ajoute le nombre annoncé dans l'app, valable jusqu'au renouvellement. Une fois ces recherches utilisées, la recherche s'arrête jusqu'au renouvellement. Des limites par heure ou par jour, et des plafonds communs à tous les membres, peuvent l'arrêter plus tôt.",
        "Un remboursement se demande à Apple. Un abonnement remboursé n'ouvre plus sa formule. [À vérifier : garanties légales de conformité d'un service numérique.]",
      ],
    },
    {
      title: "Liens vers les marchands",
      blocks: [
        `Les liens marqués « Lien affilié », et celui qui s'ouvre quand vous touchez « Accepter et ouvrir », peuvent rapporter une commission à ${BRAND} lorsque vous achetez, sans aucun surcoût pour vous. Un autre lien ne rapporte rien à ${BRAND}. Une commission ne change ni les pièces proposées, ni leur ordre.`,
        `Pour une pièce qui semble venir d'une maison de luxe, ${BRAND} peut proposer « Seconde main de luxe » : des liens qui ouvrent, dans votre navigateur, la page de recherche de sites de revente, déjà remplie avec des mots tirés du titre d'une offre trouvée. La liste de ces sites est un choix de ${BRAND} ; ils sont présentés par ordre alphabétique et, à la date de cette version, aucun ne rémunère ${BRAND}. ${BRAND} ne voit pas les pièces proposées par ces sites, ni leur prix, ni leur état : c'est le site de revente qui les présente et en répond, selon ses propres conditions.`,
        "Une page look montre des prix et des stocks vus dans les boutiques le jour de la recherche ; ils ont pu changer. Les pages look peuvent être signalées et arrêtées par l'équipe de modération.",
      ],
    },
    {
      title: "Vos contenus",
      blocks: [
        `Vous restez propriétaire des photos, textes et commentaires que vous publiez. Pour que ${BRAND} puisse les héberger et les montrer aux personnes que vous avez choisies, vous accordez à l'éditeur, gratuitement et pour le monde entier, le droit de les stocker, de les reproduire (y compris en taille réduite) et de les afficher dans ${BRAND}, selon la visibilité que vous avez choisie. Ce droit prend fin quand vous supprimez le contenu ou votre compte.`,
        "Vous garantissez disposer des droits nécessaires sur ce que vous publiez, notamment l'accord des personnes reconnaissables sur vos photos.",
      ],
    },
    {
      title: "Règles de conduite",
      blocks: [
        "Il est interdit de publier ou d'envoyer :",
        [
          "des contenus illégaux, haineux, violents, discriminatoires ou à caractère sexuel ;",
          "du harcèlement, des menaces ou des insultes ;",
          "des photos d'une personne sans son accord, ou des informations personnelles sur autrui ;",
          "des contenus qui portent atteinte aux droits d'autrui (droit d'auteur, marques, image) ;",
          "du spam, des arnaques ou de la publicité non sollicitée.",
        ],
        "Ces règles valent aussi pour le lien que vous affichez sur votre profil, comme pour votre bio.",
        `Il est également interdit d'utiliser ${BRAND} de façon automatisée (robots, collecte massive de données) ou de tenter d'en contourner les protections.`,
      ],
    },
    {
      title: "Signaler, bloquer, modérer",
      blocks: [
        "Vous pouvez signaler une publication, un commentaire, un compte, une pièce reçue, un message ou une collection montrée par un ami, depuis son menu, et une page look par e-mail. L'app vous confirme l'envoi, puis vous prévient quand votre signalement a été traité.",
        "Vous pouvez aussi bloquer un compte : il ne voit plus vos publications ni votre profil, et vous ne voyez plus les siens.",
        "L'éditeur examine les signalements et peut retirer un contenu contraire à ces conditions ou à la loi, et suspendre ou supprimer le compte concerné. Un contenu signalé par plusieurs personnes peut être masqué automatiquement, en attendant cet examen. [À compléter : délais de traitement.]",
        `Quand une publication, un commentaire, un message, une pièce envoyée, une collection, une image, une bio ou une photo de profil est masquée ou retirée, ou qu'un compte est suspendu, la personne concernée en est prévenue dans l'app, avec le motif, jamais avec le nom de qui a signalé. Pour contester une décision, écrivez-nous : ${BRAND_EMAILS.report}.`,
      ],
    },
    {
      title: "Propriété intellectuelle",
      blocks: [
        `Le nom ${BRAND}, l'application, son design et ses textes appartiennent à l'éditeur. Les images et noms des pièces proposées appartiennent à leurs titulaires (marques, marchands) ; elles sont affichées depuis leurs propres sites.`,
        `Les vidéos et photos de TikTok ou d'Instagram que l'app iPhone affiche dans le lecteur officiel de la plateforme, et la copie du moment spotté que l'app garde jusqu'à 30 jours sur votre téléphone (« Mes vidéos et photos »), appartiennent à leurs auteurs. Elles ne servent qu'à vous laisser chercher une pièce, pour vous seul : ${BRAND} ne les télécharge pas et ne propose ni de les enregistrer dans vos photos, ni de les envoyer, ni de les publier, et le nom du compte qui les a publiées, quand il est connu, ainsi qu'un lien pour les ouvrir sur la plateforme restent affichés pendant que vous regardez la publication.`,
      ],
    },
    {
      title: "Disponibilité et responsabilité",
      blocks: [
        `L'éditeur s'efforce de rendre ${BRAND} disponible et fiable, mais le service peut être interrompu, notamment pour maintenance, et évoluer. [À vérifier : clauses de responsabilité, à faire valider par un professionnel.]`,
        "L'éditeur n'est pas responsable des sites des marchands ni des achats que vous y faites.",
      ],
    },
    {
      title: "Suspension de votre compte",
      blocks: [
        `En cas de manquement grave ou répété à ces conditions, l'éditeur peut suspendre ou supprimer votre compte. Une suspension vous est annoncée dans l'app, avec son motif. Vous pouvez alors toujours télécharger vos données et supprimer votre compte. Pour la contester, écrivez-nous : ${BRAND_EMAILS.report}.`,
      ],
    },
    {
      title: "Modifications",
      blocks: [
        "Ces conditions peuvent évoluer. Chaque version est datée ; l'app enregistre la version que vous avez acceptée et vous signale, dans les Réglages, lorsqu'une nouvelle version est en vigueur.",
      ],
    },
    {
      title: "Droit applicable et litiges",
      blocks: [
        `Ces conditions sont soumises au droit français. En cas de litige, contactez-nous d'abord : ${PUBLISHER.email}. Si vous êtes un consommateur, vous pouvez saisir le tribunal du lieu où vous habitiez quand vous avez accepté ces conditions, ou quand le problème est survenu, ou un autre tribunal désigné par la loi. [À compléter : médiateur de la consommation.]`,
      ],
    },
  ],
};
