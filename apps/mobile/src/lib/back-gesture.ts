// Build 11, troisième vague (essai du fondateur du 15 décembre 2026 : « slider vers la droite pour retourner, avec une
// transition fluide », « inspire-toi de Instagram ») : sur les écrans du parcours de Spotter où « ‹ Retour » revient
// simplement en arrière (le moment d'une vidéo, le cadre à entourer, le lancement, le lecteur, une recherche restée
// sans issue), le geste de l'iPhone revient en arrière en suivant le doigt, DEPUIS LE BORD GAUCHE. Coupé tant qu'une
// recherche part ou attend sa réponse : revenir l'abandonnerait (une recherche peut-être payée, sans son résultat) ;
// retour par « Annuler » ou « Fermer ».
//
// Build 12, lot 6 (point 66, fondateur, 18 décembre 2026 : « que ça fonctionne mieux » ; charte, « Geste de retour et
// fluidité ») : comme Instagram, les écrans de LECTURE reviennent en arrière en glissant N'IMPORTE OÙ (profil d'un
// ami, publication, envie, pièce de Mes achats, listes de membres, Enregistrements, collection, Réglages et leurs
// pages, pages légales…). Chaque écran a UN classement, ici, et nulle part ailleurs (ROUTE_BACK_GESTURES ; un test
// échoue si un écran de src/app n'y est pas) :
// - « full » : n'importe où, mais seulement à partir d'iOS 26, où react-native-screens 4.26 branche le VRAI geste de
//   l'iPhone (interactiveContentPopGestureRecognizer de UIKit, celui d'Instagram). Avant iOS 26, le plein écran passe
//   par un geste imité, avec une autre animation (« simple_push ») : jamais livré, ces versions gardent le bord.
//   Le geste natif d'iOS 26 laisse la main aux listes qui défilent sur le côté (carrousel de photos, rangée de puces
//   ou de collections : RNSScreenStack.mm, shouldRequireFailureOfGestureRecognizer, dès que leur contenu dépasse) ;
//   il prendrait en revanche un glissé dessiné en JavaScript (PanResponder) : un écran qui en a un n'est jamais
//   « full » (tests/charte-navigation.test.ts le vérifie dans tout ce que l'écran importe) ;
// - « edge » : depuis le bord gauche seulement, là où glisser sur le côté sert déjà (le lecteur et sa barre, la frise
//   du moment, le tracé de la zone, une bulle de conversation glissée pour répondre, la barre du bas des résultats
//   qu'on parcourt du doigt), les formulaires sans garde de saisie et les premiers écrans d'une pile. Le bord n'est
//   pas élargi : `gestureResponseDistance` ne règle que le geste plein écran (le geste du bord d'iOS garde sa zone),
//   et l'élargir par le plein écran reprendrait la barre du lecteur à 0:00, un tracé commencé près du bord, une bulle
//   reçue (à gauche) ;
// - « none » : aucun geste de retour de pile : les feuilles présentées par-dessus (« Nouvelle publication », ajout à
//   Mes achats), dont la fermeture vers le bas reste réglée par l'écran lui-même (SHEET_OPEN / SHEET_LOCKED).
// Et, sur n'importe quel écran, aucun geste pendant une recherche (NO_BACK_GESTURE par backGestureOptions) : la
// recherche de Spotter qui part ou attend (searchUnderway), et les recherches qui montent en haut de l'écran (R5),
// dont on sort par « Annuler ». Ces options ne valent que pour l'iPhone : le bouton retour d'Android et le site ne
// changent pas. Logique pure, testée ; aucun import de React Native : fichier lu par vitest (la version d'iOS est
// lue par lib/use-back-gesture.ts).

/** Le geste depuis le bord gauche de l'écran ; jamais depuis le milieu (tracé, frise, barre du lecteur). */
export const EDGE_BACK_GESTURE = { gestureEnabled: true, fullScreenGestureEnabled: false } as const;
/** Le geste n'importe où sur l'écran (le geste natif d'iOS 26), le bord compris. */
export const FULL_BACK_GESTURE = { gestureEnabled: true, fullScreenGestureEnabled: true } as const;
/** Aucun geste de retour (une recherche en cours) : « Annuler » ou « Fermer ». */
export const NO_BACK_GESTURE = { gestureEnabled: false, fullScreenGestureEnabled: false } as const;

export type BackGestureOptions = typeof EDGE_BACK_GESTURE | typeof FULL_BACK_GESTURE | typeof NO_BACK_GESTURE;
export type BackGestureKind = "full" | "edge" | "none";

/** La première version d'iOS dont le geste plein écran est celui de l'iPhone (et non une imitation). */
export const NATIVE_FULL_SCREEN_IOS = 26;

/** Le vrai geste plein écran est-il là ? Seulement sur iPhone (`os` « ios »), à partir d'iOS 26 (`version` : la
 * Platform.Version de React Native, « 26.0 », « 18.6 »…). Toute version illisible : non (le bord, comme avant). */
export function nativeFullScreenBack(os: string, version: string | number): boolean {
  if (os !== "ios") return false;
  const major = typeof version === "number" ? Math.trunc(version) : Number.parseInt(version, 10);
  return Number.isFinite(major) && major >= NATIVE_FULL_SCREEN_IOS;
}

/** Les options d'un classement : « full » n'est le plein écran que là où il est natif (`nativeFull`), sinon le bord. */
export function backGestureFor(kind: BackGestureKind, nativeFull: boolean): BackGestureOptions {
  if (kind === "none") return NO_BACK_GESTURE;
  return kind === "full" && nativeFull ? FULL_BACK_GESTURE : EDGE_BACK_GESTURE;
}

/** Les options de l'écran : celles de son classement quand revenir ne perd rien (`allowed`), sinon aucun geste. Sans
 * classement donné : le bord (les écrans du parcours de Spotter). */
export function backGestureOptions(allowed: boolean, kind: BackGestureKind = "edge", nativeFull = false): BackGestureOptions {
  return allowed ? backGestureFor(kind, nativeFull) : NO_BACK_GESTURE;
}

/** Relecture finale du lot 6 : la zone de départ du plein écran quand l'écran coupe son geste, un départ à un million
 * de points du bord, jamais atteint. react-native-screens 4.26 ne relit « gestureEnabled » et le plein écran qu'au
 * premier contact de chaque doigt (RNSScreenStack.mm, shouldReceiveTouch) : un doigt posé AVANT la coupure resterait
 * suivi par le geste plein écran d'iOS 26, qui ramènerait l'écran en arrière. C'est le pincement d'une image sur place
 * (components/image-viewer.tsx : le second doigt coupe le geste, mais le premier était déjà posé, et le doigt resté
 * posé déplace ensuite l'image agrandie, de côté aussi). La zone de départ, elle, est relue au moment où le geste
 * partirait (gestureRecognizerShouldBegin, isInGestureResponseDistance : « x < start » refusé) : coupé, il ne part
 * plus. Seul le plein écran la lit : le geste du bord n'en dépend pas (et ne reçoit plus aucun doigt nouveau). */
export const CLOSED_GESTURE_ZONE = { start: 1_000_000 } as const;

/** Les options que pose un écran qui suit ce qu'il fait (lib/use-back-gesture.ts) : celles de backGestureOptions, plus la
 * zone de départ fermée tant que le geste est coupé ; rouvert, la zone par défaut (laissée vide, react-native-screens la
 * remet à -1 : aucune limite). Toujours écrite : l'écran remplace la valeur qu'il avait posée avant. */
export function screenBackGesture(
  allowed: boolean,
  kind: BackGestureKind,
  nativeFull: boolean
): BackGestureOptions & { gestureResponseDistance: typeof CLOSED_GESTURE_ZONE | undefined } {
  return { ...backGestureOptions(allowed, kind, nativeFull), gestureResponseDistance: allowed ? undefined : CLOSED_GESTURE_ZONE };
}

/** Une recherche part ou attend sa réponse (l'attente plein écran), ou l'accord pour l'analyse automatique
 * s'enregistre juste avant de la lancer : revenir en arrière par le geste l'abandonnerait. */
export function searchUnderway(flow: { phase: { kind: string }; saving?: boolean }): boolean {
  return flow.phase.kind === "working" || flow.saving === true;
}

/** Le classement de CHAQUE écran, sous le nom qu'il a dans sa pile (app/_layout.tsx, puis app/(app)/_layout.tsx ; les
 * deux piles n'ont aucun nom en commun, le test le vérifie). Un nouvel écran s'ajoute ici, avec sa raison. */
export const ROUTE_BACK_GESTURES = {
  // ——— Pile racine (app/_layout.tsx) ———
  // L'app connectée : le premier écran de la pile (rien dessous), en fondu ; inchangé.
  "(app)": "edge",
  // Compléter son profil, Spotto indisponible, l'accueil : seuls dans leur garde (rien dessous), en fondu ; inchangés.
  "complete-profile": "edge",
  connexion: "edge",
  bienvenue: "edge",
  // Connexion, inscription, mot de passe oublié, nouveau mot de passe : des formulaires sans garde de saisie (un
  // glissé de travers perdrait l'e-mail ou le mot de passe tapé) ; le bord, comme aujourd'hui.
  "sign-in": "edge",
  "sign-up": "edge",
  "mot-de-passe-oublie": "edge",
  "nouveau-mot-de-passe": "edge",
  // Pages légales et Aide (ouvertes aussi depuis Réglages) : de la lecture, aucun geste de côté.
  conditions: "full",
  confidentialite: "full",
  aide: "full",
  // La page look publique : de la lecture (cases de pièces ; le pincement à deux doigts reste à l'image).
  look: "full",
  // La page introuvable commune (une adresse inconnue, /_sitemap) : un texte et un bouton.
  "+not-found": "full",
  _sitemap: "full",

  // ——— Pile de l'app (app/(app)/_layout.tsx) ———
  // Les onglets : le premier écran de la pile (rien dessous) ; inchangé.
  "(tabs)": "edge",
  // Réglages et leurs pages : des lignes, des interrupteurs (contrôles d'iOS, qui gardent leur glissé) ; la
  // modification du profil coupe le geste dès qu'une saisie la distingue du profil enregistré (lib/use-back-gesture.ts).
  settings: "full",
  "edit-profile": "full",
  "blocked-users": "full",
  "looks-partages": "full",
  // « Ma formule » et les formules : de la lecture et des boutons ; la feuille d'achat est celle d'Apple, par-dessus.
  "ma-formule": "full",
  formules: "full",
  // Les pièces échangées avec une personne (version 8) : de la lecture ; ses onglets défilent sur le côté.
  "pieces-echangees": "full",
  // « Nous écrire » : la liste se lit ; écrire et répondre, depuis le bord, comme une conversation (ce qui est commencé est
  // gardé : lib/support.ts).
  "nous-ecrire/index": "full",
  "nous-ecrire/nouveau": "edge",
  "nous-ecrire/[id]": "edge",
  moderation: "full",
  // Le profil d'un ami : sa rangée d'onglets et ses collections défilent sur le côté (le geste natif leur laisse la
  // main), le reste de la page revient en arrière.
  profil: "full",
  // Une publication : son carrousel de photos défile (idem) ; le commentaire commencé est gardé (comments-section).
  publication: "full",
  // Une envie, une pièce de Mes achats (coupé pendant sa modification), la collection d'un ami : de la lecture.
  envie: "full",
  "vault-item/[id]": "full",
  "collection-ami": "full",
  // Listes de membres (abonnés, abonnements, demandes, « aimé par ») et Enregistrements : coupé pendant leur recherche
  // (R5 : la recherche monte en haut, « Annuler » pour en sortir), comme « Envoyer à… » et « Envoyer dans… ».
  membres: "full",
  enregistrements: "full",
  "envoyer-envie": "full",
  "choisir-conversation": "full",
  // Anciennes adresses : elles mènent ailleurs aussitôt (l'écran d'arrivée a son classement) ; inchangées.
  enregistrees: "edge",
  "pieces-recues": "edge",
  publish: "edge",
  recentes: "edge",
  // Rechercher un profil : l'écran entier est une recherche en cours (le clavier ouvert, « Annuler » revient en
  // arrière) ; le bord, comme aujourd'hui, jamais le plein écran.
  "people-search": "edge",
  // Une conversation : glisser une bulle vers la droite, c'est y répondre (components/swipe-to-reply.tsx).
  conversation: "edge",
  // L'exemple du guide : on y entoure la pièce du doigt (components/trace-layer.tsx).
  exemple: "edge",
  // Le parcours de Spotter : la frise du moment (spot/video), le tracé (spot/ciblage, spot/lancer), le lecteur et sa
  // barre (spot/lecteur), la barre du bas qu'on parcourt du doigt (spot/result, spot/piece-video ; plus le carrousel
  // et la rangée de tri des résultats). Sans geste pendant une recherche (searchUnderway) ; l'attente et le lancement
  // partent sans geste (NO_BACK_GESTURE dans la navigation), le lecteur ouvert par un partage aussi.
  "spot/analysis": "edge",
  "spot/video": "edge",
  "spot/ciblage": "edge",
  "spot/lancer": "edge",
  "spot/lecteur": "edge",
  "spot/result": "edge",
  "spot/piece-video": "edge",
  // Les écrans d'essai de développement (le dossier dev/ de la pile de l'app, jamais dans un build publié) ne sont
  // volontairement PAS nommés ici : aucun code ne doit citer leur adresse (tests/player-capture.test.ts, « aucun lien
  // n'y mène »). Sans classement, ils gardent le bord (routeBackGestureKind), comme avant ; le test le vérifie.
  // Feuilles présentées par-dessus : jamais de retour de pile ; leur fermeture vers le bas, réglée par l'écran.
  "post-item/new": "none",
  "vault-item/new": "none",
} as const satisfies Record<string, BackGestureKind>;

/** Le classement d'un écran d'après son nom dans sa pile ; un nom inconnu : le bord (la valeur d'avant le lot 6). */
export function routeBackGestureKind(name: string): BackGestureKind {
  return (ROUTE_BACK_GESTURES as Record<string, BackGestureKind>)[name] ?? "edge";
}
