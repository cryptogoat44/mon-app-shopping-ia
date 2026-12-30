// Ajouts à la politique de confidentialité : l'essayage virtuel photo. Écrits
// pour le site seul le 15 novembre 2026, ils valent pour l'app iPhone aussi
// depuis le 30 décembre 2026 (l'essayage y est, déclaré à Apple :
// app-store/NOTES-VALIDATION.md) : un seul texte pour les deux, et ce que
// l'app fait de plus (la photo gardée sur l'iPhone). Adapté des brouillons du
// 13 novembre 2026, sans les notes pour l'avocat ; les points restés ouverts
// sont dans le rapport du lot, pas dans le texte publié. Faits relus dans le
// code : migrations 0042, 0064 (l'image envoyée à un ami, 30 jours) et 0067 (l'image publiée dans le Fil et les réponses),
// lib/tryon (images, fournisseur FASHN, purge),
// lib/tryon-own-photo.ts, catalogue tryon-fr.ts. Même plan et mêmes faits en
// anglais. LEGAL_DOCUMENT_VERSIONS ne change pas ici : la relecture de
// l'avocat décidera (décision du fondateur : à la fin).
// Jamais l'adresse du site de FASHN ici (tests/tryon-app.test.ts) : la liste
// de ses sous-traitants est désignée sans lien.
import { APP_NAME_DISPLAY as BRAND } from "../constants/brand";
import { PUBLISHER, PUBLISHER_EN } from "../legal/publisher";
import type { PrivacyExtra } from "../legal/types";

const TRYON_TITLE_FR = "Essayage virtuel photo";
const TRYON_TITLE_EN = "Virtual photo try-on";
// La vidéo et le miroir (30 décembre 2026, prestataire Decart, éteints tant que le serveur ne les propose pas). Faits relus
// dans le code : migration 0063, routes/tryonLive.ts, lib/tryon/clip.ts côté serveur ; lib/tryon-clip.ts et
// lib/tryon-live-engine.ts côté app. Le même jour, l'avocat a donné ce que Decart peut faire des images (les garder, entraîner son
// IA, sans limite de durée) : c'est dit partout où Decart est nommé, et jamais le contraire. La garantie du transfert vers les
// États-Unis reste à établir avec lui avant d'allumer (rapport du lot).
const LIVE_TITLE_FR = "Essayage en vidéo et miroir";
const LIVE_TITLE_EN = "Video try-on and mirror";

/** Aucun ajout (les tests comparent la politique avec et sans eux). */
export const NO_PRIVACY_EXTRA: PrivacyExtra = {
  summary: [],
  sections: [],
  bases: [],
  providers: [],
  transfers: [],
  retention: [],
  rights: [],
  age: [],
};

export const privacyExtraFr: PrivacyExtra = {
  summary: [
    `Si vous utilisez l'essayage virtuel photo (18 ans et plus, avec votre consentement), votre photo est envoyée à notre prestataire FASHN pour créer l'image ; ${BRAND} ne la conserve pas. L'image produite n'est gardée que si vous l'envoyez à un ami, 30 jours au plus, ou si vous la publiez dans votre Fil, tant que la publication existe.`,
    `Si vous vous filmez pour l'essayage en vidéo, ou allumez le miroir (avec un consentement à part), votre image est envoyée à notre prestataire Decart, aux États-Unis ; ${BRAND} ne la conserve pas. Decart, lui, peut la garder sans limite de durée et s'en servir pour entraîner son intelligence artificielle.`,
  ],
  sections: [
    {
      title: TRYON_TITLE_FR,
      blocks: [
        `Si vous avez 18 ans ou plus, vous pouvez envoyer une photo de vous, choisir une pièce trouvée par ${BRAND} et recevoir une image de vous portant cette pièce, créée par l'intelligence artificielle de notre prestataire FASHN. Cette fonction est facultative : elle ne démarre qu'avec votre consentement.`,
        "À quoi elle sert : votre photo sert uniquement à créer, à votre demande, l'image de vous portant la pièce choisie. Nous n'autorisons pas FASHN à se servir de votre photo ni de l'image produite pour entraîner une IA. Les autres données décrites ci-dessous servent à faire fonctionner et à protéger la fonction : la réserver aux membres majeurs, compter les essais et leur coût, corriger les erreurs, prévenir les abus, traiter les signalements, gérer les essais offerts et garder la preuve de votre consentement.",
        "Sur quelle base : votre consentement, demandé avant votre premier essai, puis de nouveau à chaque nouvelle version du texte de consentement. Sans lui, aucun essai n'est possible. Vous pouvez le retirer à tout moment, dans Réglages, à « Essayage virtuel » ; le retrait vaut pour l'avenir et ne remet pas en cause les essais déjà réalisés.",
        "Les données traitées :",
        [
          `Votre photo : convertie en JPEG sur votre appareil, puis réduite par notre serveur (1 296 pixels au plus sur le grand côté), sans aucune métadonnée (dont la position GPS), et transmise à FASHN pour créer l'image. Nos serveurs ne la conservent jamais.`,
          "Dans l'app iPhone, cette photo reste aussi sur votre iPhone, dans le dossier temporaire de l'app, pour vos prochains essais : hors de toute sauvegarde, et jamais envoyée sans un nouvel essai de votre part. Elle s'efface quand vous la supprimez (Réglages, à « Essayage virtuel »), quand vous en choisissez une autre, quand vous vous déconnectez ou supprimez votre compte ; votre iPhone peut aussi l'effacer pour faire de la place. Sur le site, elle n'est gardée nulle part.",
          `L'image produite : renvoyée sur votre appareil. ${BRAND} ne la conserve pas, sauf si vous l'envoyez vous-même à un ami, dans vos Messages, ou si vous la publiez dans votre Fil, pour avoir un avis.`,
          "Une image envoyée à un ami : l'image, sa taille, la ou les pièces essayées, la personne à qui vous l'envoyez et la date. Seuls vous et cette personne la voyez, dans votre conversation ; si l'un de vous signale le message, notre équipe de modération peut la voir. Nos serveurs n'acceptent que l'image exacte d'un de vos essais des dernières 24 heures.",
          "Une image publiée dans votre Fil : l'image, la ou les pièces essayées, votre texte, la question posée et la date. Comme pour toute publication, vous choisissez qui la voit : tout le monde, vos abonnés ou vous seul ; si elle est signalée, notre équipe de modération peut la voir. Nos serveurs n'acceptent, là aussi, que l'image exacte d'un de vos essais des dernières 24 heures.",
          "Les réponses à l'avis demandé avec une publication : le choix de chaque personne (« Oui », « Non », ou l'une des pièces) et la date. L'auteur, et les personnes qui ont répondu, voient seulement combien de réponses chaque choix a reçues ; qui a répondu n'est montré à personne.",
          "Pour le vérifier, une empreinte de chaque image produite : un code calculé à partir de l'image, qui ne permet pas de la reconstituer.",
          `La pièce choisie : sa référence dans ${BRAND}. FASHN reçoit l'adresse publique de son image, ou l'image elle-même si FASHN n'a pas pu la charger.`,
          "Des informations d'usage, sans aucune image : la date de chaque essai, la pièce essayée, son résultat (réussi ou échoué), le code d'erreur éventuel, les crédits consommés, le coût et la durée.",
          "Votre statut d'âge : majeur ou mineur, et la date de cette déclaration. Votre date de naissance sert seulement au calcul : elle n'est jamais conservée.",
          "Votre consentement : la version acceptée, sa date et, le cas échéant, la date de son retrait.",
          "Vos signalements, sans aucune image : la pièce concernée, le motif choisi (« Image choquante ou inappropriée », « Ce n'est pas la bonne pièce », « Résultat de mauvaise qualité » ou « Autre chose »), un commentaire facultatif de 500 caractères au plus et la date. Vous ne pouvez signaler qu'une pièce que vous avez essayée.",
          "Les essais offerts qui vous ont été attribués : pour chaque attribution, la référence de la commande, le nombre d'essais offerts (5), le nombre restant, la date d'attribution et la date d'expiration (365 jours plus tard). Aujourd'hui, seule notre équipe peut en attribuer. Ils sont à part des récompenses d'achat, qui ont leurs propres règles.",
        ],
        "Combien d'essais : un compte gratuit a 5 essais par mois ; la date à laquelle ils reviennent est écrite dans l'essayage. Viennent ensuite ses essais offerts, ceux qui expirent le plus tôt d'abord. Un essai n'est décompté que s'il réussit : un essai refusé ou échoué ne vous coûte rien. Le décompte se fait à partir des informations d'usage ci-dessus, sans aucune donnée de plus.",
        `Comme pour le reste de ${BRAND}, notre serveur reçoit les données techniques habituelles d'une requête (adresse IP, informations techniques), qui figurent dans ses journaux. Votre photo et l'image produite n'y figurent jamais, ni dans les rapports d'erreur. Aucune donnée de l'essayage n'est envoyée aux statistiques d'usage.`,
        "Qui les reçoit :",
        [
          "FASHN, au Royaume-Uni : reçoit votre photo et l'image de la pièce, crée l'image avec son modèle d'essayage virtuel et la renvoie à notre serveur. FASHN agit pour notre compte, comme sous-traitant. Ni votre nom, ni votre adresse e-mail, ni aucun identifiant de votre compte ne lui sont transmis.",
          "Les sous-traitants de FASHN, dont certains sont situés aux États-Unis et en Asie. FASHN en publie la liste sur son site.",
          "Render, qui héberge notre serveur dans l'Union européenne (Francfort) : votre photo et l'image produite y transitent, en mémoire seulement.",
          "Supabase, qui héberge notre base de données : uniquement les informations décrites ci-dessus, jamais votre photo. Une image que vous envoyez à un ami est rangée dans son espace de stockage privé, sans adresse publique ; une image que vous publiez, avec les photos de vos autres publications.",
        ],
        "Hors de l'Union européenne : le transfert vers le Royaume-Uni, où FASHN est établi, repose sur la décision de la Commission européenne reconnaissant à ce pays un niveau de protection adéquat. Les transferts vers les États-Unis et l'Asie, où se trouvent certains sous-traitants de FASHN, reposent sur les garanties prévues par l'accord de traitement des données de FASHN, comme les clauses contractuelles types de la Commission européenne. Pour Render et Supabase, voir « Transferts hors de l'Union européenne ».",
        `Combien de temps, chez ${BRAND} :`,
        [
          "Votre photo et l'image produite : aucune conservation sur nos serveurs. Elles restent en mémoire pendant le traitement seulement, et ne sont jamais écrites dans une base de données, un espace de stockage, sur un disque, dans les journaux ni dans les rapports d'erreur. Seules exceptions : l'image que vous envoyez à un ami et celle que vous publiez dans votre Fil.",
          "Une image envoyée à un ami : 30 jours au plus. Elle est effacée plus tôt si vous supprimez le message, ou si l'un de vous deux supprime son compte ; un message signalé garde la sienne pour la modération, dans la même limite de 30 jours. Ensuite, le message reste, avec la pièce, sans l'image.",
          "Une image publiée dans votre Fil, et les réponses reçues : tant que la publication existe. Quand vous supprimez la publication, l'image, les pièces et toutes les réponses sont effacées. Votre réponse à la publication d'un autre membre est gardée aussi longtemps que cette publication, ou jusqu'à la suppression de votre compte ; vous pouvez la changer.",
          "L'empreinte de l'image : 24 heures.",
          "Les informations d'usage et vos signalements : 12 mois, puis suppression automatique. Le nombre d'essais de chaque mois est gardé 13 mois avec votre compte.",
          "Les essais offerts : supprimés 12 mois après leur expiration.",
          "Le numéro de chaque essai chez FASHN (un code, sans aucune image) : jusqu'à ce que nous ayons demandé à FASHN d'effacer sa trace de l'essai. Nous le demandons une fois par mois.",
          "Votre statut d'âge et votre consentement : tant que votre compte existe.",
          "Quand vous supprimez votre compte, tout ce qui précède est supprimé avec lui. Seuls subsistent, sans lien avec aucun membre, des compteurs mensuels (crédits consommés et nombre d'essais réussis par mois) et, le temps de demander leur effacement, les numéros de vos essais chez FASHN.",
        ],
        "Combien de temps, chez FASHN, selon sa documentation publique :",
        [
          "la copie temporaire de votre photo est supprimée à la fin de la demande, et au plus tard sous un jour par un nettoyage automatique ;",
          `l'image produite reste récupérable pendant 60 minutes après la fin du traitement, uniquement avec la clé d'accès de ${BRAND}, puis elle expire ;`,
          `une trace de la demande, sans votre photo (date, modèle, réglages, adresse publique de l'image de la pièce, résultat et erreur éventuelle), est gardée tant que ${BRAND} n'en demande pas la suppression, ce que nous faisons une fois par mois ;`,
          "FASHN écrit ne pas utiliser les contenus de ses clients pour entraîner ses modèles d'IA sans un accord distinct de leur part : nous ne lui donnons pas cet accord.",
        ],
        `Vos droits : vos données d'essayage figurent dans l'export de vos données (Réglages → Exporter mes données). Si votre statut d'âge est erroné, écrivez-nous : ${PUBLISHER.email}. La suppression de votre compte efface toutes vos données d'essayage. Vous pouvez aussi vous opposer à un traitement, en demander la limitation ou la portabilité, lorsque ces droits s'appliquent (voir « Vos droits »).`,
        "Une image signalée comme générée par IA : chaque image produite porte un bandeau visible « Image générée par IA » et une métadonnée intégrée au fichier (« DigitalSourceType = trainedAlgorithmicMedia », vocabulaire de l'IPTC), qui permet à des logiciels de reconnaître une image générée par IA. Ne retirez pas ce bandeau, et ne présentez jamais l'image comme une vraie photo.",
      ],
    },
    {
      title: LIVE_TITLE_FR,
      blocks: [
        `Dans l'app iPhone, quand ces deux modes sont proposés et compris dans votre formule, vous pouvez aussi vous filmer 10 secondes et recevoir cette vidéo avec la pièce choisie sur vous (« Vidéo »), ou voir la pièce sur vous en direct, par la caméra (« Miroir »). Votre image est modifiée par l'intelligence artificielle de notre prestataire Decart, aux États-Unis. Ces modes sont facultatifs, réservés aux personnes de 18 ans et plus et ouverts en France seulement ; ils ne démarrent qu'avec un consentement à part.`,
        `À quoi servent vos images : à créer, à votre demande, la vidéo ou l'image du miroir. ${BRAND} n'en fait aucun autre usage. Decart, de son côté, peut les garder et s'en servir pour entraîner son intelligence artificielle, sans limite de durée. Ni vous ni ${BRAND} ne pourrez annuler cette utilisation. L'essayage photo ne passe pas par Decart.`,
        "Sur quelle base : votre consentement, demandé la première fois que vous lancez chacun des deux modes, puis de nouveau à chaque nouvelle version du texte de consentement. Chaque mode a le sien : accepter pour la vidéo ne vaut ni pour le miroir, ni pour l'essayage photo. Vous pouvez retirer l'un ou l'autre à tout moment, dans Réglages, à « Essayage virtuel » ; le retrait vaut pour l'avenir : il n'efface pas ce que Decart a déjà reçu.",
        "Les données traitées :",
        [
          "La vidéo que vous filmez : 10 secondes environ, sans aucun son. Votre iPhone l'envoie à notre serveur, qui en retire le lieu, la date et l'appareil, la transmet à Decart avec l'image de la pièce, puis l'efface aussitôt de sa mémoire.",
          `La vidéo créée : notre serveur la relaie de Decart à votre iPhone, sans la garder.`,
          "L'image du miroir : elle va directement de votre iPhone à Decart, et revient de même. Nos serveurs ne la reçoivent pas. Decart voit alors l'adresse IP de votre connexion, comme tout service auquel votre iPhone se connecte.",
          "La ou les pièces choisies : leur référence dans l'app et leur image, envoyée à Decart.",
          "Des informations d'usage, sans aucune image : la date de chaque essai, son mode (vidéo ou miroir), la pièce essayée, sa durée, son résultat, le code d'erreur éventuel et son coût.",
          "Votre consentement : la version acceptée, sa date et, le cas échéant, la date de son retrait.",
        ],
        "Sur votre iPhone : la vidéo que vous filmez est effacée quand vous quittez le résultat, ou que vous abandonnez. Le résultat et les photos prises dans le miroir restent dans le dossier temporaire de l'app jusqu'à la fin de l'essai ; ils ne vont dans vos Photos que si vous touchez « Enregistrer ». L'app n'utilise pas votre micro.",
        "Qui les reçoit :",
        [
          "Decart, aux États-Unis : reçoit les images décrites ci-dessus et l'image de la pièce, renvoie le résultat, et peut garder ces images pour entraîner son intelligence artificielle. Ni votre nom, ni votre adresse e-mail, ni aucun identifiant de votre compte ne lui sont transmis.",
          "Render, qui héberge notre serveur dans l'Union européenne (Francfort) : la vidéo filmée et la vidéo créée y transitent, en mémoire seulement ; l'image du miroir n'y passe pas.",
          "Supabase, qui héberge notre base de données : uniquement les informations d'usage et votre consentement, jamais une image.",
        ],
        `Combien de temps, chez ${BRAND} :`,
        [
          "La vidéo filmée, la vidéo créée et l'image du miroir : aucune conservation sur nos serveurs.",
          "Les informations d'usage : 12 mois, puis suppression automatique.",
          "Votre consentement : tant que votre compte existe.",
          "Quand vous supprimez votre compte, tout ce qui précède est supprimé avec lui.",
        ],
        "Combien de temps, chez Decart : sans limite de durée. Decart peut garder vos images et continuer de s'en servir pour entraîner son intelligence artificielle, même si vous retirez votre consentement ou supprimez votre compte.",
        "Une image signalée comme modifiée par IA : une mention reste visible sur le miroir, la vidéo créée et les photos du miroir. Ne présentez jamais le résultat comme une vraie vidéo ou une vraie photo, et ne filmez que vous-même.",
      ],
    },
  ],
  bases: [
    `Créer un essayage virtuel photo : votre consentement, que vous pouvez retirer à tout moment (voir « ${TRYON_TITLE_FR} »).`,
    `Créer un essayage en vidéo ou allumer le miroir : votre consentement, à part de celui de la photo, que vous pouvez retirer à tout moment (voir « ${LIVE_TITLE_FR} »).`,
  ],
  providers: [
    `FASHN (Royaume-Uni) : création de l'essayage virtuel photo, avec ses propres sous-traitants, dont certains aux États-Unis et en Asie ; seulement si vous l'utilisez (voir « ${TRYON_TITLE_FR} »).`,
    `Decart (États-Unis) : création de la vidéo et de l'image du miroir ; seulement si vous les utilisez. Decart peut garder ces images et s'en servir pour entraîner son intelligence artificielle (voir « ${LIVE_TITLE_FR} »).`,
  ],
  transfers: [
    `si vous utilisez l'essayage virtuel photo : votre photo et l'image de la pièce, envoyées à FASHN, au Royaume-Uni, et à certains de ses sous-traitants, aux États-Unis et en Asie (voir « ${TRYON_TITLE_FR} ») ;`,
    `si vous utilisez l'essayage en vidéo ou le miroir : votre image et celle de la pièce, envoyées à Decart, aux États-Unis (voir « ${LIVE_TITLE_FR} ») ;`,
  ],
  retention: [
    `Les données de l'essayage virtuel photo : voir « ${TRYON_TITLE_FR} ». Votre photo n'est jamais conservée sur nos serveurs ; l'image produite non plus, sauf si vous l'envoyez à un ami (30 jours au plus) ou la publiez dans votre Fil (tant que la publication existe).`,
    `Les données de l'essayage en vidéo et du miroir : voir « ${LIVE_TITLE_FR} ». Ni la vidéo filmée, ni la vidéo créée, ni l'image du miroir ne sont conservées sur nos serveurs. Decart peut garder ces images sans limite de durée.`,
  ],
  rights: [
    "Retirer votre consentement à l'essayage virtuel photo : Réglages, à « Essayage virtuel ».",
    "Retirer votre consentement à l'essayage en vidéo et au miroir : Réglages, à « Essayage virtuel ».",
  ],
  age: [`L'essayage virtuel photo est réservé aux personnes de 18 ans et plus. Votre date de naissance vous est demandée une fois : seul votre statut « majeur » ou « mineur » est conservé (voir « ${TRYON_TITLE_FR} »). L'essayage en vidéo et le miroir sont réservés aux mêmes personnes.`],
};

export const privacyExtraEn: PrivacyExtra = {
  summary: [
    `If you use the virtual photo try-on (18 and over, with your consent), your photo is sent to our provider FASHN to create the image; ${BRAND} does not keep it. The resulting image is kept only if you send it to a friend, for 30 days at most, or if you post it on your Feed, for as long as the post exists.`,
    `If you film yourself for the video try-on, or turn on the mirror (with a separate consent), your image is sent to our provider Decart, in the United States; ${BRAND} does not keep it. Decart, however, may keep it with no time limit and use it to train its artificial intelligence.`,
  ],
  sections: [
    {
      title: TRYON_TITLE_EN,
      blocks: [
        `If you are 18 or over, you can send a photo of yourself, choose a piece found by ${BRAND} and receive an image of yourself wearing that piece, created by the artificial intelligence of our provider FASHN. This feature is optional: it only starts with your consent.`,
        "What it is for: your photo is used only to create, at your request, the image of you wearing the chosen piece. We do not allow FASHN to use your photo or the resulting image to train an AI. The other data described below are used to run and protect the feature: reserving it for adult members, counting try-ons and their cost, fixing errors, preventing abuse, handling reports, managing bonus try-ons and keeping proof of your consent.",
        "On what basis: your consent, asked before your first try-on, then again with each new version of the consent text. Without it, no try-on is possible. You can withdraw it at any time, in Settings, under “Virtual try-on”; withdrawal applies to the future and does not affect try-ons already carried out.",
        "The data processed:",
        [
          `Your photo: converted to JPEG on your device, then reduced by our server (at most 1,296 pixels on its longest side), without any metadata (including GPS location), and sent to FASHN to create the image. Our servers never keep it.`,
          "In the iPhone app, this photo also stays on your iPhone, in the app's temporary folder, for your next try-ons: outside any backup, and never sent without a new try-on on your part. It is erased when you delete it (Settings, under “Virtual try-on”), when you choose another one, when you sign out or delete your account; your iPhone may also erase it to free up space. On the website, it is not kept anywhere.",
          `The resulting image: returned to your device. ${BRAND} does not keep it, unless you send it yourself to a friend, in your Messages, or post it on your Feed, to ask for an opinion.`,
          "An image sent to a friend: the image, its size, the piece or pieces tried on, the person you send it to and the date. Only you and that person see it, in your conversation; if one of you reports the message, our moderation team can see it. Our servers only accept the exact image of one of your try-ons from the last 24 hours.",
          "An image posted on your Feed: the image, the piece or pieces tried on, your text, the question asked and the date. As with any post, you choose who sees it: everyone, your followers, or only you; if it is reported, our moderation team can see it. Here too, our servers only accept the exact image of one of your try-ons from the last 24 hours.",
          "The answers to the opinion asked with a post: each person's choice (“Yes”, “No”, or one of the pieces) and the date. The author, and the people who answered, only see how many answers each choice received; who answered is shown to no one.",
          "To check this, a fingerprint of each resulting image: a code calculated from the image, which cannot be used to rebuild it.",
          `The chosen piece: its reference in ${BRAND}. FASHN receives the public address of its image, or the image itself if FASHN could not load it.`,
          "Usage information, without any image: the date of each try-on, the piece tried on, its outcome (succeeded or failed), the error code if any, the credits consumed, the cost and the duration.",
          "Your age status: adult or minor, and the date of that declaration. Your date of birth is used only for the calculation: it is never kept.",
          "Your consent: the version accepted, its date and, where applicable, the date it was withdrawn.",
          "Your reports, without any image: the piece concerned, the reason chosen (“Offensive or inappropriate image”, “Not the right piece”, “Poor-quality result” or “Something else”), an optional comment of at most 500 characters and the date. You can only report a piece you have tried on.",
          "Bonus try-ons granted to you: for each grant, the order reference, the number of bonus try-ons (5), the number remaining, the grant date and the expiry date (365 days later). Today, only our team can grant them. They are separate from purchase rewards, which have their own rules.",
        ],
        "How many try-ons: a free account has 5 try-ons per month; the date they come back is shown in the try-on. Then come its bonus try-ons, those expiring soonest first. A try-on is only counted if it succeeds: a refused or failed try-on costs you nothing. The count uses the usage information above, with no additional data.",
        `As for the rest of ${BRAND}, our server receives the usual technical data of a request (IP address, technical information), which appear in its logs. Your photo and the resulting image never appear in them, nor in error reports. No try-on data is sent to usage statistics.`,
        "Who receives them:",
        [
          "FASHN, in the United Kingdom: receives your photo and the piece's image, creates the image with its virtual try-on model and returns it to our server. FASHN acts on our behalf, as a processor. Neither your name, nor your email address, nor any identifier of your account is sent to it.",
          "FASHN's sub-processors, some of them located in the United States and in Asia. FASHN publishes their list on its website.",
          "Render, which hosts our server in the European Union (Frankfurt): your photo and the resulting image pass through it, in memory only.",
          "Supabase, which hosts our database: only the information described above, never your photo. An image you send to a friend is stored in its private storage space, with no public address; an image you post, with the photos of your other posts.",
        ],
        "Outside the European Union: the transfer to the United Kingdom, where FASHN is established, relies on the European Commission's decision recognizing that country as providing an adequate level of protection. Transfers to the United States and Asia, where some of FASHN's sub-processors are located, rely on the safeguards provided for in FASHN's data processing agreement, such as the European Commission's standard contractual clauses. For Render and Supabase, see “Transfers outside the European Union”.",
        `How long, at ${BRAND}:`,
        [
          "Your photo and the resulting image: no retention on our servers. They stay in memory only during processing, and are never written to a database, a storage service, a disk, logs or error reports. The only exceptions: the image you send to a friend and the one you post on your Feed.",
          "An image sent to a friend: 30 days at most. It is erased earlier if you delete the message, or if one of you deletes their account; a reported message keeps its image for moderation, within the same 30-day limit. After that, the message remains, with the piece, without the image.",
          "An image posted on your Feed, and the answers received: for as long as the post exists. When you delete the post, the image, the pieces and all the answers are erased. Your answer to another member's post is kept for as long as that post, or until you delete your account; you can change it.",
          "The fingerprint of the image: 24 hours.",
          "Usage information and your reports: 12 months, then automatic deletion. The number of try-ons for each month is kept for 13 months with your account.",
          "Bonus try-ons: deleted 12 months after they expire.",
          "The number of each try-on at FASHN (a code, with no image): until we have asked FASHN to erase its record of the try-on. We ask once a month.",
          "Your age status and your consent: as long as your account exists.",
          "When you delete your account, all of the above is deleted with it. Only two things remain, not linked to any member: monthly counters (credits consumed and number of successful try-ons per month) and, until we have asked for their deletion, the numbers of your try-ons at FASHN.",
        ],
        "How long, at FASHN, according to its public documentation:",
        [
          "the temporary copy of your photo is deleted when the request ends, and within one day at the latest by an automatic clean-up;",
          `the resulting image remains retrievable for 60 minutes after processing ends, only with ${BRAND}'s access key, then it expires;`,
          `a record of the request, without your photo (date, model, settings, public address of the piece's image, outcome and error if any), is kept until ${BRAND} asks for its deletion, which we do once a month;`,
          "FASHN writes that it does not use its customers' content to train its AI models without a separate agreement from them: we do not give it that agreement.",
        ],
        `Your rights: your try-on data is included in your data export (Settings → Export my data). If your age status is wrong, write to us: ${PUBLISHER_EN.email}. Deleting your account erases all your try-on data. You can also object to processing, or ask for its restriction or portability, where these rights apply (see “Your rights”).`,
        "An image flagged as AI-generated: every resulting image carries a visible band reading “AI-generated image” (in the language of the app) and metadata embedded in the file (“DigitalSourceType = trainedAlgorithmicMedia”, IPTC vocabulary), which allows software to recognize an AI-generated image. Do not remove this band, and never present the image as a real photo.",
      ],
    },
    {
      title: LIVE_TITLE_EN,
      blocks: [
        `In the iPhone app, when these two modes are offered and included in your plan, you can also film yourself for 10 seconds and receive that video with the chosen piece on you (“Video”), or see the piece on you live, through the camera (“Mirror”). Your image is modified by the artificial intelligence of our provider Decart, in the United States. These modes are optional, reserved for people aged 18 and over and open in France only; they only start with a separate consent.`,
        `What your images are used for: to create, at your request, the video or the mirror image. ${BRAND} makes no other use of them. Decart, for its part, may keep them and use them to train its artificial intelligence, with no time limit. Neither you nor ${BRAND} will be able to undo this use. The photo try-on does not go through Decart.`,
        "On what basis: your consent, asked the first time you start each of the two modes, then again with each new version of the consent text. Each mode has its own: agreeing to the video covers neither the mirror nor the photo try-on. You can withdraw either of them at any time, in Settings, under “Virtual try-on”; withdrawal applies to the future: it does not erase what Decart has already received.",
        "The data processed:",
        [
          "The video you film: about 10 seconds, without any sound. Your iPhone sends it to our server, which removes the location, the date and the device, passes it on to Decart with the piece's image, then erases it from its memory at once.",
          `The resulting video: our server relays it from Decart to your iPhone, without keeping it.`,
          "The mirror image: it goes straight from your iPhone to Decart, and comes back the same way. Our servers do not receive it. Decart then sees the IP address of your connection, like any service your iPhone connects to.",
          "The chosen piece or pieces: their reference in the app and their image, sent to Decart.",
          "Usage information, without any image: the date of each try-on, its mode (video or mirror), the piece tried on, its duration, its outcome, the error code if any and its cost.",
          "Your consent: the version accepted, its date and, where applicable, the date it was withdrawn.",
        ],
        "On your iPhone: the video you film is erased when you leave the result, or when you give up. The result and the photos taken in the mirror stay in the app's temporary folder until the try-on ends; they only go to your Photos if you tap “Save”. The app does not use your microphone.",
        "Who receives them:",
        [
          "Decart, in the United States: receives the images described above and the piece's image, returns the result, and may keep these images to train its artificial intelligence. Neither your name, nor your email address, nor any identifier of your account is sent to it.",
          "Render, which hosts our server in the European Union (Frankfurt): the video you film and the resulting video pass through it, in memory only; the mirror image does not.",
          "Supabase, which hosts our database: only the usage information and your consent, never an image.",
        ],
        `How long, at ${BRAND}:`,
        [
          "The video you film, the resulting video and the mirror image: no retention on our servers.",
          "Usage information: 12 months, then automatic deletion.",
          "Your consent: as long as your account exists.",
          "When you delete your account, all of the above is deleted with it.",
        ],
        "How long, at Decart: with no time limit. Decart may keep your images and go on using them to train its artificial intelligence, even if you withdraw your consent or delete your account.",
        "An image flagged as modified by AI: a notice stays visible on the mirror, the resulting video and the photos taken in the mirror. Never present the result as a real video or a real photo, and film only yourself.",
      ],
    },
  ],
  bases: [
    `Creating a virtual photo try-on: your consent, which you can withdraw at any time (see “${TRYON_TITLE_EN}”).`,
    `Creating a video try-on or turning on the mirror: your consent, separate from the photo one, which you can withdraw at any time (see “${LIVE_TITLE_EN}”).`,
  ],
  providers: [
    `FASHN (United Kingdom): creation of the virtual photo try-on, with its own sub-processors, some of them in the United States and in Asia; only if you use it (see “${TRYON_TITLE_EN}”).`,
    `Decart (United States): creation of the video and of the mirror image; only if you use them. Decart may keep these images and use them to train its artificial intelligence (see “${LIVE_TITLE_EN}”).`,
  ],
  transfers: [
    `if you use the virtual photo try-on: your photo and the piece's image, sent to FASHN, in the United Kingdom, and to some of its sub-processors, in the United States and in Asia (see “${TRYON_TITLE_EN}”);`,
    `if you use the video try-on or the mirror: your image and the piece's image, sent to Decart, in the United States (see “${LIVE_TITLE_EN}”);`,
  ],
  retention: [
    `Virtual photo try-on data: see “${TRYON_TITLE_EN}”. Your photo is never kept on our servers; neither is the resulting image, unless you send it to a friend (30 days at most) or post it on your Feed (for as long as the post exists).`,
    `Video try-on and mirror data: see “${LIVE_TITLE_EN}”. Neither the video you film, nor the resulting video, nor the mirror image is kept on our servers. Decart may keep these images with no time limit.`,
  ],
  rights: [
    "Withdraw your consent to the virtual photo try-on: Settings, under “Virtual try-on”.",
    "Withdraw your consent to the video try-on and the mirror: Settings, under “Virtual try-on”.",
  ],
  age: [`The virtual photo try-on is reserved for people aged 18 and over. You are asked for your date of birth once: only your “adult” or “minor” status is kept (see “${TRYON_TITLE_EN}”). The video try-on and the mirror are reserved for the same people.`],
};
