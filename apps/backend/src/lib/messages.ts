import type { Locale } from "./locale.js";
import { BRAND } from "./brand.js";
import { COLLECTION_ITEMS_MAX, COLLECTION_NAME_MAX_LENGTH, COLLECTIONS_MAX, COMMENT_MAX_LENGTH, GENERIC_CLIENT_ERROR_MESSAGES, MESSAGE_MAX_LENGTH, WISHLIST_ITEMS_MAX } from "@monapp/shared-types";
import { RATE_LIMITED_MESSAGE } from "../plugins/rateLimit.js";
import { SEARCH_CAPACITY_MESSAGES } from "./searchCapacity.js";
import { UPDATE_REQUIRED_MESSAGE } from "./appVersion.js";

// Messages d'erreur renvoyés à l'app, dans la langue de l'utilisateur (lot 3).
// Les routes écrivent leurs messages en français ; juste avant l'envoi, un
// crochet (app.ts) les remplace par leur version anglaise si l'app a demandé
// l'anglais. L'app envoie, dans l'en-tête Accept-Language, la langue choisie
// dans l'app sur cet appareil (pas la langue enregistrée dans le profil).
// Un test vérifie que chaque message français du serveur a sa traduction.

// La phrase générique vient du paquet partagé : l'app la reconnaît (et ne la montre jamais telle quelle, build 11).
export const GENERIC_CLIENT_ERROR = GENERIC_CLIENT_ERROR_MESSAGES.fr;
export const GENERIC_SERVER_ERROR = "Une erreur est survenue.";

export const EN_MESSAGES: Readonly<Record<string, string>> = {
  "Action impossible entre ces deux comptes.": "This action isn't possible between these two accounts.",
  "Ce document a été mis à jour. Relisez-le, puis acceptez-le à nouveau.":
    "This document has been updated. Please read it again, then accept it.",
  "Ce nom d'utilisateur est déjà pris.": "This username is already taken.",
  // Chantier 3 (comptes et modération) : filtre des mots interdits.
  [`Ce texte contient un mot interdit sur ${BRAND} (insulte, propos haineux ou contenu sexuel). Modifiez-le pour continuer.`]:
    `This text contains a word that isn't allowed on ${BRAND} (insult, hateful or sexual content). Please change it to continue.`,
  "Cette image n'a pas pu être lue, ou la zone choisie est trop petite.":
    "This image couldn't be read, or the selected area is too small.",
  "Cette image n'est pas autorisée.": "This image isn't allowed.",
  "Cette photo n'a pas pu être lue.": "This photo couldn't be read.",
  "Cette pièce a déjà été partagée, et sa publication a été masquée par la modération.":
    "This piece has already been shared, and its post was hidden by moderation.",
  "Cette pièce est déjà partagée dans votre fil. Pour changer qui la voit, modifiez la visibilité de cette publication (depuis la publication).":
    "This piece is already shared in your feed. To change who can see it, edit that post's visibility (from the post itself).",
  "Cette recherche a déjà été lancée.": "This search has already been started.",
  // Lot 5, partage d'une envie.
  "Cette envie a déjà été republiée, et sa publication a été masquée par la modération.":
    "This wish has already been posted to your profile, and that post was hidden by moderation.",
  "Cette envie est déjà sur votre profil. Pour changer qui la voit, modifiez la visibilité de cette publication (depuis la publication).":
    "This wish is already on your profile. To change who can see it, edit that post's visibility (from the post itself).",
  "Cette personne ne reçoit pas de pièces de votre part.": "This person doesn't accept pieces from you.",
  "Destinataire invalide.": "Invalid recipient.",
  "L'image de cette envie n'a pas pu être récupérée. Réessayez plus tard.": "This wish's image couldn't be retrieved. Please try again later.",
  "L'image de cette pièce n'a pas pu être récupérée. Réessayez plus tard.": "This piece's image couldn't be retrieved. Please try again later.",
  "Personne introuvable.": "Person not found.",
  "Pièce introuvable.": "Piece not found.",
  "Réglage invalide.": "Invalid setting.",
  "Vous avez envoyé beaucoup de pièces en peu de temps. Réessayez dans une heure.":
    "You've sent a lot of pieces in a short time. Please try again in an hour.",
  "Vous ne pouvez pas vous envoyer une pièce.": "You can't send a piece to yourself.",
  "Ce compte est déjà suspendu.": "This account is already suspended.",
  "Ce contenu est déjà masqué.": "This content is already hidden.",
  "Ces signalements ont déjà été traités.": "These reports have already been handled.",
  "Cette décision a déjà été annulée.": "This decision has already been reversed.",
  // Retrait d'une image copiée (lot 5, partie B).
  "Cette image a été publiée par la personne elle-même : utilisez « Masquer ».": "This image was posted by the person themselves: use “Hide” instead.",
  "L'image a déjà été retirée.": "The image has already been removed.",
  "Cette image sert aussi à un autre contenu : rien n'a été effacé ni changé. Signalez ce cas à l'équipe technique.":
    "This image is also used by other content: nothing was deleted or changed. Please report this case to the technical team.",
  "L'image n'a pas pu être effacée du stockage : rien n'a été changé. Réessayez dans un instant.":
    "The image couldn't be deleted from storage: nothing was changed. Please try again in a moment.",
  "Le retrait d'une image ne s'annule pas.": "Removing an image can't be undone.",
  "Commentaire introuvable.": "Comment not found.",
  "Contenu introuvable.": "Content not found.",
  "Décision invalide.": "Invalid decision.",
  "Commentaire invalide.": "Invalid comment.",
  "Contexte de clic invalide.": "Invalid link context.",
  "Curseur de pagination invalide.": "Invalid pagination cursor.",
  "Données invalides.": "Invalid data.",
  "Envie introuvable.": "Wishlist item not found.",
  "Identifiant invalide.": "Invalid identifier.",
  "Importez une capture de la pièce.": "Please import a screenshot of the piece.",
  "Impossible de se bloquer soi-même.": "You can't block yourself.",
  "Impossible de se suivre soi-même.": "You can't follow yourself.",
  "Jeton d'authentification invalide ou expiré.": "Your session is invalid or has expired.",
  "Jeton d'authentification manquant.": "You are not signed in.",
  [`${BRAND} est momentanément injoignable. Réessayez dans un instant.`]: `${BRAND} is temporarily unreachable. Please try again in a moment.`,
  "L'envoi de l'image a échoué, réessayez.": "The image couldn't be uploaded. Please try again.",
  "L'envoi de la photo a échoué.": "The photo couldn't be uploaded.",
  "L'export a échoué, réessayez.": "The export failed. Please try again.",
  // Limite des exports de données (lib/rateLimits.ts).
  "Vous avez demandé plusieurs exports en peu de temps. Réessayez dans une heure.":
    "You've requested several exports in a short time. Please try again in an hour.",
  "Le résultat n'a pas pu être enregistré, réessayez.": "The result couldn't be saved. Please try again.",
  "La suppression a échoué.": "Deletion failed.",
  // Suppression de son compte (lot 5) : mot de confirmation, compte administrateur.
  "Pour confirmer la suppression, tapez le mot demandé.": "To confirm the deletion, type the requested word.",
  // Bouton « Résultat incohérent » (fiabilité des résultats, 2026-10-15).
  "Proposition introuvable.": "Result not found.",
  "Motif de signalement invalide.": "Invalid report reason.",
  "Vous avez atteint la limite de signalements pour aujourd'hui. Merci de votre aide : vous pourrez en envoyer d'autres demain.":
    "You've reached today's limit of reports. Thank you for your help: you can send more tomorrow.",
  "Le signalement n'a pas pu être enregistré. Réessayez.": "The report couldn't be saved. Please try again.",
  "Le signalement n'a pas pu être retiré. Réessayez.": "The report couldn't be withdrawn. Please try again.",
  "Ce compte est administrateur et ne peut pas être supprimé tant qu'il a ce rôle. Retirez d'abord le rôle d'administrateur, puis recommencez.":
    "This account is an administrator and can't be deleted while it has this role. Remove the administrator role first, then try again.",
  "Le commentaire est vide.": "The comment is empty.",
  [`Le commentaire est trop long (${COMMENT_MAX_LENGTH} caractères maximum).`]: `The comment is too long (${COMMENT_MAX_LENGTH} characters maximum).`,
  "Le fichier doit être une image.": "The file must be an image.",
  "Le fichier est trop volumineux (10 Mo maximum).": "The file is too large (10 MB maximum).",
  "Le texte est trop long (280 caractères maximum).": "The text is too long (280 characters maximum).",
  "Le titre est trop long (120 caractères maximum).": "The title is too long (120 characters maximum).",
  "Lien invalide.": "Invalid link.",
  "Lien marchand introuvable.": "Retailer link not found.",
  "Merci d'envoyer une image.": "Please send an image.",
  // « Vault » devient « Mes achats » / « My purchases » (décision du fondateur du 16 décembre 2026).
  "Cette pièce n'est plus dans vos achats.": "This piece is no longer in your purchases.",
  "Choisissez une pièce de vos achats.": "Choose a piece from your purchases.",
  "Page introuvable.": "Page not found.",
  "Paramètre de liste invalide.": "Invalid list parameter.",
  "Pièces taguées invalides.": "Invalid tagged pieces.",
  "Produit introuvable.": "Product not found.",
  "Profil introuvable.": "Profile not found.",
  "Publication introuvable.": "Post not found.",
  "Recherche introuvable.": "Search not found.",
  "Requête de recherche invalide.": "Invalid search request.",
  [GENERIC_CLIENT_ERROR]: GENERIC_CLIENT_ERROR_MESSAGES.en,
  "Seul un consentement facultatif peut être refusé ou retiré.": "Only an optional consent can be declined or withdrawn.",
  "Signalement invalide.": "Invalid report.",
  "Titre et catégorie sont obligatoires.": "A title and a category are required.",
  "Type de publication invalide.": "Invalid post type.",
  "Une erreur est survenue, réessayez.": "Something went wrong. Please try again.",
  [GENERIC_SERVER_ERROR]: "Something went wrong.",
  "Une photo est obligatoire.": "A photo is required.",
  "Une pièce taguée est introuvable.": "A tagged piece could not be found.",
  "Visibilité invalide.": "Invalid visibility.",
  "Votre compte est suspendu : cette action n'est plus possible.": "Your account is suspended: this action is no longer available.",
  "Zone de recadrage invalide.": "Invalid crop area.",
  "Zone de recadrage ou texte invalide.": "Invalid crop area or text.",
  "3 à 20 caractères : lettres minuscules, chiffres, underscore.": "3 to 20 characters: lowercase letters, numbers, underscore.",
  [RATE_LIMITED_MESSAGE]: "Too many attempts in a short time. Please try again in a moment.",
  // Analyse automatique d'une vidéo (lot 4, temps 1 bis).
  "Acceptez d'abord l'analyse automatique, ou choisissez l'image avec le curseur.":
    "Please accept automatic analysis first, or choose the frame with the slider.",
  "Décrivez la pièce en quelques mots.": "Describe the piece in a few words.",
  "L'analyse automatique est très demandée aujourd'hui et momentanément indisponible. Choisissez l'image avec le curseur.":
    "Automatic analysis is in high demand today and temporarily unavailable. Choose the frame with the slider.",
  "L'analyse automatique n'a pas abouti. Choisissez l'image avec le curseur.":
    "The automatic analysis didn't go through. Choose the frame with the slider.",
  "L'analyse automatique n'est pas disponible. Choisissez l'image avec le curseur.":
    "Automatic analysis isn't available. Choose the frame with the slider.",
  "Les images de la vidéo sont invalides.": "The video frames are invalid.",
  // Plafond global des recherches (lot 4 quater, lib/searchCapacity.ts).
  [SEARCH_CAPACITY_MESSAGES.day]: "The search service is in very high demand today. Please try again tomorrow.",
  [SEARCH_CAPACITY_MESSAGES.month]: "The search service has reached its monthly limit.",
  [SEARCH_CAPACITY_MESSAGES.user]: "You've reached your search limit for today. Please try again tomorrow.",
  // Lot quotas (migration 0053) : la part du mois d'un compte gratuit.
  [SEARCH_CAPACITY_MESSAGES.user_month]: "You've used all your searches for this month.",
  // Lecture du compteur (lot limites annoncées, routes/searchCapacity.ts).
  "Le compteur de recherches est momentanément illisible.": "The search counter can't be read right now.",
  "Une image de la vidéo est trop lourde.": "One of the video frames is too large.",
  "Vous avez atteint la limite quotidienne d'analyses automatiques. Choisissez l'image avec le curseur, ou réessayez demain.":
    "You've reached the daily limit for automatic analyses. Choose the frame with the slider, or try again tomorrow.",
  // Lot garde-fous : disjoncteur de la recherche par image (lib/searchBreaker.ts).
  "La recherche est en pause : notre fournisseur de recherche rencontre une panne. Nous sommes prévenus. Réessayez dans quelques minutes.":
    "Search is paused: our search provider is having an outage. We've been notified. Please try again in a few minutes.",
  // Messages privés (lot messages, migration 0032).
  "La messagerie n'est pas encore disponible.": "Messaging isn't available yet.",
  "Conversation introuvable.": "Conversation not found.",
  "Cette personne ne reçoit pas de messages de votre part.": "This person doesn't accept messages from you.",
  "Votre invitation attend une réponse : vous pourrez écrire de nouveau quand elle sera acceptée.":
    "Your invitation is waiting for a reply: you'll be able to write again once it's accepted.",
  "Cette conversation n'est pas une invitation.": "This conversation isn't an invitation.",
  "Le message est vide.": "The message is empty.",
  [`Le message est trop long (${MESSAGE_MAX_LENGTH} caractères maximum).`]: `The message is too long (${MESSAGE_MAX_LENGTH} characters maximum).`,
  "Message invalide.": "Invalid message.",
  "Vous ne pouvez pas vous écrire.": "You can't write to yourself.",
  "Vous avez envoyé beaucoup de messages en peu de temps. Réessayez dans un moment.":
    "You've sent a lot of messages in a short time. Please try again in a moment.",
  "Vous avez envoyé beaucoup d'invitations en peu de temps. Réessayez dans une heure.":
    "You've sent a lot of invitations in a short time. Please try again in an hour.",
  // Confirmations de lecture (lot « messages vus », migration 0043).
  "Les confirmations de lecture ne sont pas encore disponibles.": "Read receipts aren't available yet.",
  // Collections d'envies (lot collections, migration 0033).
  "Les collections ne sont pas encore disponibles.": "Collections aren't available yet.",
  "Collection introuvable.": "Collection not found.",
  "Collection invalide.": "Invalid collection.",
  "Donnez un nom à la collection.": "Please give the collection a name.",
  [`Le nom est trop long (${COLLECTION_NAME_MAX_LENGTH} caractères maximum).`]: `The name is too long (${COLLECTION_NAME_MAX_LENGTH} characters maximum).`,
  [`Vous avez déjà ${COLLECTIONS_MAX} collections : supprimez-en une pour en créer une autre.`]:
    `You already have ${COLLECTIONS_MAX} collections: delete one to create another.`,
  [`Cette collection contient déjà ${COLLECTION_ITEMS_MAX} envies : retirez-en une pour en ajouter une autre.`]:
    `This collection already holds ${COLLECTION_ITEMS_MAX} wishes: remove one to add another.`,
  // Lot « durcissement des alertes » : plafond d'envies par membre.
  [`Vous avez déjà ${WISHLIST_ITEMS_MAX} envies : retirez-en une pour en garder une autre.`]:
    `You already have ${WISHLIST_ITEMS_MAX} wishes: remove one to keep another.`,
  "Vous avez modifié beaucoup de collections en peu de temps. Réessayez dans un moment.":
    "You've changed a lot of collections in a short time. Please try again in a moment.",
  "Vous avez changé souvent la visibilité de vos collections. Réessayez dans une heure.":
    "You've changed the visibility of your collections many times. Please try again in an hour.",
  "Vous avez gardé beaucoup d'envies en peu de temps. Réessayez dans un moment.":
    "You've saved a lot of wishes in a short time. Please try again in a moment.",
  // Modération des collections (lot modération des collections, migration 0034).
  "Cette collection a été masquée par la modération : vous ne pouvez pas la montrer à vos amis.":
    "This collection was hidden by moderation: you can't show it to your friends.",
  "Le signalement des collections n'est pas encore disponible.": "Reporting collections isn't available yet.",
  // Lot « conformité Apple » (migration 0037) : retirer une bio ou une photo de profil.
  "Le retrait d'une bio ou d'une photo de profil n'est pas encore disponible.": "Removing a bio or a profile photo isn't available yet.",
  "Il n'y a rien à retirer : la bio ou la photo de ce profil a déjà disparu.": "There is nothing to remove: this profile's bio or photo is already gone.",
  [`Cette envie n'a pas d'image copiée par ${BRAND} : il n'y a rien à retirer.`]: `This wish has no image copied by ${BRAND}: there's nothing to remove.`,
  // Notifications sur le téléphone (lot notifications, lib/push.ts).
  "Les notifications ne sont pas disponibles.": "Notifications aren't available.",
  "Jeton de notification invalide.": "Invalid notification token.",
  "Trop de changements des notifications en peu de temps. Réessayez dans une heure.":
    "Too many notification changes in a short time. Please try again in an hour.",
  "Trop de demandes pour les notifications en peu de temps. Réessayez dans une heure.":
    "Too many notification requests in a short time. Please try again in an hour.",
  // Profil (lot « profil et icône des réglages ») : bio et photo de profil.
  "La bio est trop longue (160 caractères maximum).": "Your bio is too long (160 characters maximum).",
  "La bio ne peut pas dépasser 3 lignes.": "Your bio can't be longer than 3 lines.",
  "La photo est trop lourde (5 Mo maximum).": "The photo is too large (5 MB maximum).",
  "Format non accepté : choisissez une photo JPEG, PNG ou HEIC.": "Format not accepted: choose a JPEG, PNG or HEIC photo.",
  "La photo n'a pas pu être effacée : rien n'a été changé. Réessayez dans un instant.":
    "The photo couldn't be deleted: nothing was changed. Please try again in a moment.",
  // Revue de sécurité du 12 novembre 2026 (routes/me.ts, lib/rateLimits.ts).
  "Merci d'envoyer une seule image, sans autre champ.": "Please send a single image, with no other field.",
  "Une photo est déjà en cours d'envoi. Réessayez dans un instant.": "A photo is already being uploaded. Please try again in a moment.",
  "Vous avez changé de photo de profil plusieurs fois en peu de temps. Réessayez dans une heure.":
    "You've changed your profile photo several times in a short time. Please try again in an hour.",
  "Le nom affiché doit compter de 1 à 60 caractères.": "Your display name must be 1 to 60 characters long.",
  "Le service est très demandé en ce moment. Réessayez dans un instant.": "The service is very busy right now. Please try again in a moment.",
  // Liens de vidéos TikTok et Instagram (routes/videoLinks.ts).
  "Ce lien n'est pas celui d'une vidéo TikTok ou Instagram.": "This link isn't a TikTok or Instagram video.",
  "Ce lien n'a pas pu être vérifié pour le moment. Réessayez dans un instant.": "This link couldn't be checked right now. Please try again in a moment.",
  "Les pièces déjà repérées ne sont pas encore disponibles.": "Pieces already spotted aren't available yet.",
  "Cette recherche n'est pas terminée.": "This search isn't finished.",
  "Cette recherche est trop ancienne pour être associée à une vidéo.": "This search is too old to be linked to a video.",
  "Cette recherche n'a donné aucune pièce.": "This search didn't find any piece.",
  "Cette pièce n'a pas été repérée dans cette vidéo.": "This piece hasn't been spotted in this video.",
  "Le lecteur Instagram est désactivé.": "The Instagram player is turned off.",
  "Cette publication ne peut pas être affichée ici.": "This post can't be shown here.",
  "Le lecteur Instagram est momentanément indisponible.": "The Instagram player is temporarily unavailable.",
  // Build 9, lot « Instagram prévisible » : les pièces trouvées depuis une vidéo (routes/videoLinks.ts).
  "Les pièces trouvées depuis une vidéo ne sont pas disponibles.": "Pieces found from a video aren't available.",
  "Cette recherche n'est pas associée à cette vidéo.": "This search isn't linked to this video.",
  // Build 11, croquis 52 « Les plus spottées cette semaine » (routes/videoLinks.ts, lib/mostSpotted.ts).
  "Les pièces les plus spottées ne sont pas disponibles.": "The most spotted pieces aren't available.",
  // Alertes prix et stock (lot 2, routes/wishAlerts.ts, lib/rateLimits.ts).
  "Vous avez signalé beaucoup de pièces aujourd'hui. Réessayez demain.": "You've reported a lot of pieces today. Please try again tomorrow.",
  "Vous avez changé beaucoup d'alertes en peu de temps. Réessayez dans un moment.": "You've changed a lot of alerts in a short time. Please try again in a moment.",
  "Cette pièce est dans vos achats : aucune alerte ne partira pour elle.": "This piece is in your purchases: no alert will be sent for it.",
  // Mise à jour obligatoire de l'app iPhone (lot « app iPhone prête », lib/appVersion.ts).
  [UPDATE_REQUIRED_MESSAGE]: `This version of ${BRAND} is no longer supported. Please update the app from the App Store.`,
  // Analyse automatique d'un lien TikTok ou Instagram (lot « vidéo auto »,
  // routes/videoLinkAnalysis.ts, lib/rateLimits.ts). « Lien invalide » et
  // « Décrivez la pièce… » sont plus haut.
  "L'analyse automatique des liens n'est pas disponible. Faites une capture de la vidéo.":
    "Automatic link analysis isn't available. Take a screenshot of the video instead.",
  "Acceptez d'abord l'analyse automatique, ou faites une capture de la vidéo.":
    "Please accept automatic analysis first, or take a screenshot of the video.",
  "Cette vidéo n'a pas pu être analysée. Faites une capture de la vidéo au bon moment.":
    "This video couldn't be analyzed. Take a screenshot of the video at the right moment instead.",
  "Cette vidéo est privée ou réservée à certains comptes. Faites une capture de la vidéo.":
    "This video is private or restricted to certain accounts. Take a screenshot of the video instead.",
  // Plan B en un geste (lot « recherche confiance ») : vidéo supprimée, ou refus de la plateforme.
  "Cette vidéo est privée ou a été supprimée. Faites une capture de la vidéo si vous la voyez encore.":
    "This video is private or has been removed. Take a screenshot of the video if you can still see it.",
  "TikTok ou Instagram a refusé de nous transmettre cette vidéo. Faites une capture de la vidéo.":
    "TikTok or Instagram refused to send us this video. Take a screenshot of the video instead.",
  "Cette vidéo est trop longue pour l'analyse automatique (90 secondes au plus). Faites une capture de la vidéo.":
    "This video is too long for automatic analysis (90 seconds maximum). Take a screenshot of the video instead.",
  "La pièce décrite n'a pas été repérée dans cette vidéo. Précisez votre description, ou faites une capture de la vidéo.":
    "The piece you described wasn't found in this video. Refine your description, or take a screenshot of the video.",
  "L'analyse des vidéos est très demandée en ce moment. Réessayez dans un instant, ou faites une capture de la vidéo.":
    "Video analysis is in high demand right now. Try again in a moment, or take a screenshot of the video.",
  "L'analyse de la vidéo a pris trop de temps. Réessayez, ou faites une capture de la vidéo.":
    "Analyzing the video took too long. Try again, or take a screenshot of the video.",
  "Vous avez atteint la limite quotidienne d'analyses automatiques. Faites une capture de la vidéo, ou réessayez demain.":
    "You've reached the daily limit for automatic analyses. Take a screenshot of the video, or try again tomorrow.",
  "L'analyse automatique est très demandée aujourd'hui et momentanément indisponible. Faites une capture de la vidéo.":
    "Automatic analysis is in high demand today and temporarily unavailable. Take a screenshot of the video instead.",
  "Vous avez demandé beaucoup d'analyses de liens en peu de temps. Réessayez dans un moment.":
    "You've requested a lot of link analyses in a short time. Please try again in a moment.",
  // Essayage virtuel photo (lot « essayage virtuel », routes/tryon.ts, lib/rateLimits.ts).
  "L'essayage virtuel n'est pas disponible.": "Virtual try-on isn't available.",
  "Cette date de naissance n'est pas valide.": "This date of birth isn't valid.",
  "Votre âge a déjà été vérifié.": "Your age has already been verified.",
  "Indiquez d'abord votre date de naissance.": "Please enter your date of birth first.",
  "L'essayage virtuel est réservé aux personnes majeures.": "Virtual try-on is only available to adults.",
  "Dans votre pays, l'âge minimum pour s'inscrire est plus élevé. Confirmez votre âge pour continuer.": "The minimum age to sign up is higher in your country. Confirm your age to continue.",
  "Trop de demandes en ce moment. Réessayez dans une heure, ou écrivez-nous à l'adresse de nos mentions légales.":
    "Too many requests right now. Try again in an hour, or write to the address in our legal notice.",
  "Ce formulaire n'est pas disponible pour le moment. Écrivez-nous à l'adresse de nos mentions légales.":
    "This form isn't available right now. Please write to the address in our legal notice.",
  "Votre demande est incomplète. Vérifiez chaque champ.": "Your request is incomplete. Please check each field.",
  "Aucune demande ne porte ce numéro. Vérifiez-le.": "No request has this number. Please check it.",
  "Ce formulaire n'est pas disponible pour le moment. Écrivez-nous par e-mail.": "This form isn't available right now. Please email us.",
  "Cette conversation n'existe pas.": "This conversation doesn't exist.",
  "Écrivez entre 10 et 2 000 caractères.": "Write between 10 and 2,000 characters.",
  "Votre message précédent vient de partir. Réessayez dans une minute.": "Your previous message has just been sent. Try again in a minute.",
  "Vous avez envoyé cinq messages en un jour. Réessayez demain.": "You've sent five messages in one day. Try again tomorrow.",
  "Vous ne pouvez pas nous écrire ici pour le moment. Une demande sur vos données passe toujours.": "You can't write to us here right now. A request about your data always gets through.",
  "Cette demande a déjà reçu une réponse.": "This request has already been answered.",
  "Cette demande n'existe pas.": "This request doesn't exist.",
  "L'essayage virtuel est réservé aux personnes de 15 ans et plus.": "Virtual try-on is only available to people aged 15 or over.",
  "Acceptez d'abord les conditions de l'essayage virtuel.": "Please accept the virtual try-on terms first.",
  "Les conditions de l'essayage virtuel ont changé. Relisez-les, puis acceptez-les à nouveau.":
    "The virtual try-on terms have changed. Please read them again, then accept them.",
  "Confirmez que cette photo est la vôtre.": "Please confirm that this photo is of you.",
  "Cette pièce ne peut pas être essayée.": "This piece can't be tried on.",
  "Cette photo n'a pas pu être lue. Choisissez une photo JPEG, PNG ou WebP.": "This photo couldn't be read. Please choose a JPEG, PNG or WebP photo.",
  "Un essai est déjà en cours. Patientez quelques secondes.": "A try-on is already in progress. Please wait a few seconds.",
  "Vous avez utilisé tous vos essais de ce mois-ci.": "You've used all your try-ons for this month.",
  "Les essais sont momentanément indisponibles.": "Try-ons are temporarily unavailable.",
  "Les essais sont très demandés en ce moment. Réessayez dans un instant.": "Try-ons are in high demand right now. Please try again in a moment.",
  "Le service d'essayage est momentanément indisponible. Réessayez plus tard.": "The try-on service is temporarily unavailable. Please try again later.",
  "L'essai a pris trop de temps. Réessayez dans un instant.": "The try-on took too long. Please try again in a moment.",
  "Votre silhouette n'a pas été reconnue sur cette photo. Choisissez une photo en pied ou à mi-corps, avec une seule personne et une bonne lumière.":
    "We couldn't detect your figure in this photo. Please choose a full-length or half-length photo with only one person and good lighting.",
  "Cet essai a été refusé par la modération. Choisissez une autre pièce ou une autre photo.":
    "This try-on was blocked by moderation. Please choose another piece or another photo.",
  "Votre photo ou l'image de la pièce n'a pas pu être utilisée. Essayez une autre photo ou une autre pièce.":
    "Your photo or the piece's image couldn't be used. Please try another photo or another piece.",
  "Trop de demandes en peu de temps. Réessayez dans un instant.": "Too many requests in a short time. Please try again in a moment.",
  "Trop de tentatives en peu de temps. Réessayez dans une heure.": "Too many attempts in a short time. Please try again in an hour.",
  "Vous avez changé votre consentement plusieurs fois en peu de temps. Réessayez dans une heure.":
    "You've changed your consent several times in a short time. Please try again in an hour.",
  "Vous avez lancé beaucoup d'essais en peu de temps. Réessayez dans une heure.": "You've started a lot of try-ons in a short time. Please try again in an hour.",
  "Vous avez lancé beaucoup d'essais aujourd'hui. Réessayez demain.": "You've started a lot of try-ons today. Please try again tomorrow.",
  "Les essais sont très demandés en ce moment. Réessayez dans un moment.": "Try-ons are in high demand right now. Please try again shortly.",
  "Vous avez envoyé beaucoup de signalements en peu de temps. Réessayez dans une heure.": "You've sent a lot of reports in a short time. Please try again in an hour.",
  // Garde-fou de l'essayage (lib/tryon/wornPiece.ts) : pièce qui ne se porte pas sur le corps.
  "L'essayage ne fonctionne que pour les vêtements. Les chaussures, sacs, bijoux et accessoires ne peuvent pas être essayés.":
    "Try-on only works for clothes. Shoes, bags, jewelry and accessories can't be tried on.",
  // Maillots et lingerie, essayage vidéo et direct (lib/tryon/replies.ts, migration 0063).
  "Les maillots de bain et la lingerie ne peuvent pas être essayés.": "Swimwear and lingerie can't be tried on.",
  "Essai introuvable.": "Try-on not found.",
  "Cet essai n'est pas compris dans votre formule.": "This try-on isn't included in your plan.",
  "Confirmez que cette vidéo est la vôtre.": "Please confirm that this video is of you.",
  "Confirmez que c'est bien vous devant la caméra.": "Please confirm that you're the person in front of the camera.",
  "Cette vidéo n'a pas pu être lue. Choisissez une vidéo MP4 ou MOV.": "This video couldn't be read. Please choose an MP4 or MOV video.",
  "Choisissez une vidéo de 1 à 10 secondes.": "Please choose a video between 1 and 10 seconds long.",
  "La vidéo est trop volumineuse (25 Mo maximum).": "The video is too large (25 MB maximum).",
  "La vidéo n'a pas pu être créée. Cet essai n'est pas décompté.": "The video couldn't be created. This try-on doesn't count towards your limit.",
  "Votre vidéo ou l'image de la pièce n'a pas pu être utilisée. Essayez une autre vidéo ou une autre pièce.":
    "Your video or the piece's image couldn't be used. Please try another video or another piece.",
  "L'image de cette pièce n'a pas pu être lue. Essayez une autre pièce.": "This piece's image couldn't be read. Please try another piece.",
  "Cet essai en direct est terminé.": "This live try-on has ended.",
  "L'essai en direct n'a pas pu démarrer plusieurs fois de suite. Réessayez demain.": "The live try-on failed to start several times in a row. Please try again tomorrow.",
  // Lot « messages, plus de confort » (migration 0044).
  "Cette action sur les messages n'est pas encore disponible.": "This action on messages isn't available yet.",
  "Message introuvable.": "Message not found.",
  // « Avis » (0064) : envoyer un essai à un ami.
  "L'envoi d'un essai à un ami n'est pas disponible.": "Sending a try-on to a friend isn't available.",
  "Seule l'image d'un essai fait dans les dernières 24 heures peut être envoyée. Refaites un essai, puis envoyez-le.":
    "Only the image of a try-on made in the last 24 hours can be sent. Try it on again, then send it.",
  "Un essai s'envoie à un ami, ou dans une conversation déjà ouverte.": "You can send a try-on to a friend, or in a conversation that is already open.",
  "Cette image n'est plus disponible.": "This image is no longer available.",
  // « Avis dans le Fil » (0067) : répondre à un essai publié.
  "Vous ne pouvez pas répondre à votre propre publication.": "You can't answer your own post.",
  "Trop de réponses en peu de temps. Réessayez dans un moment.": "Too many answers in a short time. Please try again in a moment.",
  "Cette conversation n'est pas encore ouverte : vous pourrez aimer un message quand elle le sera.":
    "This conversation isn't open yet: you'll be able to like a message once it is.",
  "Vous avez aimé beaucoup de messages en peu de temps. Réessayez dans un moment.": "You've liked a lot of messages in a short time. Please try again in a moment.",
  "Réaction invalide.": "Invalid reaction.",
  // Lot réactions (migration 0060) : sans elle, seul le cœur.
  "Cette réaction n'est pas encore disponible : vous pouvez aimer ce message.": "This reaction isn't available yet: you can like this message.",
  // Compte privé et demandes d'abonnement (lot « vie sociale », migration 0045).
  "Le compte privé n'est pas encore disponible.": "Private accounts aren't available yet.",
  "Ce compte est privé. Mettez à jour l'app pour demander à le suivre.": "This account is private. Update the app to ask to follow it.",
  "Vous avez déjà demandé à suivre ce compte récemment. Réessayez plus tard.": "You've already asked to follow this account recently. Please try again later.",
  "Demande introuvable.": "Request not found.",
  // Listes des abonnés et des abonnements (lot « vie sociale »).
  "Ce compte est privé.": "This account is private.",
  "Trop de listes ouvertes. Réessayez dans un moment.": "Too many lists opened. Please try again in a moment.",
  // « Aimé par » (lot « vie sociale ») : limite des « j'aime ».
  "Trop de j'aime en peu de temps. Réessayez dans un moment.": "Too many likes in a short time. Please try again in a moment.",
  // Commentaires : réponses, « j'aime », mentions (lot « vie sociale », migration 0046).
  "Les réponses et les mentions ne sont pas encore disponibles.": "Replies and mentions aren't available yet.",
  // Plusieurs photos, identifier des personnes (lot « vie sociale », migration 0047).
  "Les photos multiples et les identifications ne sont pas encore disponibles.": "Multiple photos and tags aren't available yet.",
  "Cette publication ne peut plus recevoir de photo.": "This post can no longer receive photos.",
  "Cette publication a déjà ses 5 photos.": "This post already has its 5 photos.",
  "Une autre photo de cette publication arrivait au même moment. Réessayez.": "Another photo of this post was arriving at the same time. Please try again.",
  "Vous avez ajouté beaucoup de photos en peu de temps. Réessayez dans un moment.": "You've added a lot of photos in a short time. Please try again in a moment.",
  "Identifications invalides.": "Invalid tags.",
  "Seule une publication « Une photo » peut identifier des personnes.": "Only a photo post can tag people.",
  "Identification introuvable.": "Tag not found.",
  // Publications enregistrées (lot « vie sociale », migration 0048).
  "Les publications enregistrées ne sont pas encore disponibles.": "Saved posts aren't available yet.",
  "Vous avez atteint la limite de publications enregistrées.": "You've reached the limit of saved posts.",
  "Vous avez enregistré beaucoup de publications en peu de temps. Réessayez dans un moment.": "You've saved a lot of posts in a short time. Please try again in a moment.",
  "Enregistrement invalide.": "Invalid save request.",
  // Épingles et lien en bio (lot « vie sociale », migration 0049).
  "Les publications épinglées ne sont pas encore disponibles.": "Pinned posts aren't available yet.",
  "Le lien du profil n'est pas encore disponible.": "Profile links aren't available yet.",
  "Seules vos photos peuvent être épinglées.": "Only your photos can be pinned.",
  "Vous pouvez épingler 3 publications au plus. Retirez-en une d'abord.": "You can pin up to 3 posts. Unpin one first.",
  "Le lien doit commencer par https:// et mener à un site web.": "The link must start with https:// and lead to a website.",
  "Le lien est trop long (200 caractères maximum).": "The link is too long (200 characters maximum).",
  "Vous avez changé de lien trop souvent. Réessayez demain.": "You've changed your link too often. Please try again tomorrow.",
  "Épinglage invalide.": "Invalid pin request.",
  // Fil « Pour vous » et suggestions de comptes (lot « découverte », migration 0050).
  "Le réglage « Proposer mon compte aux autres membres » n'est pas encore disponible.": "The setting “Suggest my account to other members” isn't available yet.",
  "Trop de pages « Pour vous » en peu de temps. Réessayez dans un moment.": "Too many “For you” pages in a short time. Please try again in a moment.",
  // La page look (lot « page look », migration 0057).
  "Cette page n'est plus disponible.": "This page is no longer available.",
  "La page n'a pas pu être chargée.": "The page couldn't be loaded.",
  "Les pages look ne sont pas disponibles.": "Look pages aren't available.",
  "Ce résultat ne peut pas être partagé pour l'instant.": "This result can't be shared right now.",
  "Cette pièce ne peut pas être partagée.": "This piece can't be shared.",
  "Vous avez déjà 30 pages partagées : arrêtez-en une dans Réglages → Vos données.": "You already have 30 shared pages: stop one in Settings → Your data.",
  "Vous avez créé beaucoup de liens en peu de temps. Réessayez dans une heure.": "You've created a lot of links in a short time. Please try again in an hour.",
  "Les liens de partage sont très demandés aujourd'hui. Réessayez demain.": "Share links are in high demand today. Please try again tomorrow.",
  "Trop de demandes en ce moment. Réessayez dans un instant.": "Too many requests right now. Please try again in a moment.",
  "Lien de page look invalide.": "Invalid look page link.",
  "Le lien n'a pas pu être créé pour l'instant. Réessayez plus tard.": "The link couldn't be created right now. Please try again later.",
  // Image du moment (retours du build 3, routes/videoLinkAnalysis.ts, lib/rateLimits.ts).
  "L'image de ce moment ne peut pas être préparée par nos serveurs en ce moment.": "Our servers can't prepare the image of this moment right now.",
  "Ce moment de la vidéo n'est pas valable.": "This moment of the video isn't valid.",
  "Ce lien n'est pas celui d'une vidéo TikTok.": "This link isn't a TikTok video.",
  "Vous avez demandé beaucoup d'images de vidéos en peu de temps. Réessayez dans un moment.":
    "You've requested a lot of video images in a short time. Please try again in a moment.",
  // Effacer l'historique (lot « effacer l'historique », routes/searchErase.ts, lib/rateLimits.ts).
  "L'effacement de l'historique n'est pas encore disponible.": "Erasing your history isn't available yet.",
  "Cette recherche est en cours : réessayez dans un instant.": "This search is in progress: please try again in a moment.",
  "Vous avez effacé beaucoup de recherches en peu de temps. Réessayez dans une heure.": "You've erased a lot of searches in a short time. Please try again in an hour.",
  // Étagères des amis (migration 0058).
  "Montrer ses Envies ou ses achats à ses amis n'est pas encore disponible.": "Showing your Wishlist or your purchases to your friends isn't available yet.",
  "Trop de pages ouvertes. Réessayez dans un moment.": "Too many pages opened. Please try again in a moment.",
  "Vous avez changé souvent ce réglage. Réessayez dans une heure.": "You've changed this setting often. Please try again in an hour.",
  // La pellicule (retours du build 5, lot « lecteur Instagram », routes/videoLinkFilmstrip.ts).
  "Les images de cette vidéo ne peuvent pas être préparées par nos serveurs en ce moment.": "Our servers can't prepare the images of this video right now.",
  "Ce lien n'est pas celui d'une vidéo admise.": "This link isn't an accepted video.",
  "Cette vidéo n'a pas pu être récupérée. Faites une capture de la vidéo au bon moment.": "This video couldn't be retrieved. Take a screenshot of the video at the right moment.",
  "Les vidéos sont très demandées en ce moment. Réessayez dans un instant, ou faites une capture de la vidéo.": "Videos are in high demand right now. Try again in a moment, or take a screenshot of the video.",
  // Le relais vers le lecteur de l'app (build 7, routes/videoLinkMedia.ts).
  "Vous avez ouvert beaucoup de vidéos en peu de temps. Réessayez dans un moment.": "You've opened a lot of videos in a short time. Please try again in a moment.",
  "Cette publication ne peut pas être ouverte ici en ce moment.": "This post can't be opened here right now.",
  "Ce lien n'est pas celui d'une publication admise.": "This link isn't an accepted post.",
  "Cette publication est privée.": "This post is private.",
  "Cette publication n'existe plus, ou ce fichier n'est plus disponible.": "This post no longer exists, or this file is no longer available.",
  "Cette publication n'a pas pu être récupérée.": "This post couldn't be retrieved.",
  // Abonnement Apple (migration 0063, routes/membership.ts).
  "Cet achat n'a pas pu être vérifié.": "This purchase couldn't be verified.",
  "Cet abonnement est déjà lié à un autre compte. Connectez-vous avec ce compte pour en profiter.":
    "This subscription is already linked to another account. Sign in with that account to use it.",
  "Les publications sont très demandées en ce moment. Réessayez dans un instant.": "Posts are in high demand right now. Please try again in a moment.",
};

/** Message dans la langue voulue. Un message inconnu (par exemple un texte
 * technique d'une bibliothèque, en anglais) n'est jamais montré tel quel :
 * il devient le message générique de sa catégorie. */
export function localizeMessage(message: string, statusCode: number, locale: Locale): string {
  const known = message in EN_MESSAGES ? message : statusCode >= 500 ? GENERIC_SERVER_ERROR : GENERIC_CLIENT_ERROR;
  return locale === "en" ? EN_MESSAGES[known]! : known;
}

export function isErrorBody(payload: unknown): payload is { error: string; message: string } {
  return (
    typeof payload === "object" &&
    payload !== null &&
    "error" in payload &&
    typeof payload.error === "string" &&
    "message" in payload &&
    typeof payload.message === "string"
  );
}
