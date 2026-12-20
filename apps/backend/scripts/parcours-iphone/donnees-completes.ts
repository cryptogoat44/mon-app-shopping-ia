// Données de test RICHES du parcours iPhone (commande « preparer-complet »,
// recette du build 12 au simulateur : une seule recherche, un Fil vide et
// aucune conversation ne permettaient de vérifier ni les séparateurs de
// jours des messages, ni le défilement de l'historique, ni la galerie de
// photos d'une pièce, ni « Le moins cher » sur une case).
//
// Ici, seulement des fonctions PURES : ni réseau, ni base, ni fichier. Elles
// décrivent ce que preparer-complet.ts crée ensuite sur spotto-dev-2 ;
// tests/parcoursIphoneDonnees.test.ts les vérifie sans réseau (nombres,
// ordre des dates, ponctuation, « Le moins cher », galerie).
//
// Tout est inventé : les personnes sont des comptes « (test) », les boutiques
// des noms fictifs (« Maison Rivière », « Atelier Lune »…), et chaque lien
// marchand est une adresse d'example.com, domaine réservé aux exemples (déjà
// celui de l'outil). Les textes gardent des espaces ORDINAIRES avant « ? »,
// « ! », « : » et « € » : c'est l'app qui pose l'espace insécable, à
// l'affichage seulement (lot du 3035ea7), et ce sont ces cas qu'il faut voir.

// ---------- Dates (heure de l'ordinateur : celle du simulateur) ----------

const MINUTE = 60_000;

/** Minuit du jour de `date`. */
export function debutDuJour(date: Date): Date {
  const jour = new Date(date);
  jour.setHours(0, 0, 0, 0);
  return jour;
}

/** Minuit, `n` jours avant le jour de `maintenant` (changements d'heure compris). */
export function jourAvant(maintenant: Date, n: number): Date {
  const jour = debutDuJour(maintenant);
  jour.setDate(jour.getDate() - n);
  return jour;
}

/** `jour` (un minuit) à heures:minutes. */
function aHeure(jour: Date, heures: number, minutes: number): Date {
  const date = new Date(jour);
  date.setHours(heures, minutes, 0, 0);
  return date;
}

/** `n` dates d'aujourd'hui, croissantes, espacées de `ecartMinutes`, la
 * dernière une minute avant `maintenant`. Juste après minuit, elles sont
 * resserrées entre minuit et `maintenant` : toujours aujourd'hui, jamais dans
 * le futur, toujours dans le même ordre. */
export function datesAujourdhui(maintenant: Date, n: number, ecartMinutes: number): Date[] {
  const debut = debutDuJour(maintenant).getTime();
  const fin = maintenant.getTime() - MINUTE;
  const ecart = ecartMinutes * MINUTE;
  if (fin - (n - 1) * ecart > debut) return Array.from({ length: n }, (_, i) => new Date(fin - (n - 1 - i) * ecart));
  const pas = (maintenant.getTime() - debut) / (n + 1);
  return Array.from({ length: n }, (_, i) => new Date(debut + Math.floor((i + 1) * pas)));
}

/** Dates croissantes après `depart` (décalages en minutes), jamais après
 * `maintenant` : si elles le dépasseraient, elles sont resserrées entre les deux. */
function datesApres(depart: Date, maintenant: Date, decalagesMinutes: readonly number[]): Date[] {
  const voulues = decalagesMinutes.map((minutes) => depart.getTime() + minutes * MINUTE);
  if (voulues.every((t) => t < maintenant.getTime())) return voulues.map((t) => new Date(t));
  const pas = (maintenant.getTime() - depart.getTime()) / (decalagesMinutes.length + 1);
  return decalagesMinutes.map((_, i) => new Date(depart.getTime() + Math.floor((i + 1) * pas)));
}

/** Adresse lisible d'un nom (« Maison Rivière » → « maison-riviere »). */
export function enChemin(nom: string): string {
  return nom
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

// ---------- Boutiques et liens (example.com) ----------

/** Hôte de tous les liens marchands du jeu de données (domaine réservé aux exemples). */
export const HOTE_BOUTIQUES = "example.com";

export const BOUTIQUES = {
  riviere: "Maison Rivière",
  lune: "Atelier Lune",
  sauge: "Comptoir Sauge",
  celeste: "Les Ateliers de Céleste",
  opaline: "Boutique Opaline",
  ombelle: "Maison Ombelle",
  // Noms longs : sur deux lignes dans une carte (retours 45 et 57 : « Le moins cher » sous un nom de boutique sur deux lignes).
  riviereLong: "Maison Rivière et Fils, maroquinerie depuis 1952",
  luneLong: "Atelier Lune — Maroquinerie et souliers de Paris",
} as const;

export function adresseBoutique(chemin: string): string {
  return `https://${HOTE_BOUTIQUES}${chemin}`;
}

// ---------- Galerie de la meilleure proposition (retour 64) ----------

/** Photos de la galerie : la grande image, puis trois autres (quatre points sous l'image). */
export const PHOTOS_GALERIE = 4;
const COMPTE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Page (simulée) de la boutique dont la galerie montre les photos du compte `compteId`. */
export function cheminGalerie(compteId: string): string {
  return `/galerie/${compteId}/escarpins-vernis-bride`;
}

/** Fichier de la photo `n` (1 à PHOTOS_GALERIE) dans post-media : le dossier
 * du compte, vidé avec lui à la suppression du compte. */
export function fichierPhotoGalerie(compteId: string, n: number): string {
  return `${compteId}/complet-galerie-${n}.jpg`;
}

/** Adresse publique d'un fichier de post-media (même forme que getPublicUrl de supabase-js, vérifiée par l'outil). */
export function adressePublique(supabaseUrl: string, fichier: string): string {
  const nette = supabaseUrl.trim();
  const base = nette.endsWith("/") ? nette : `${nette}/`;
  return encodeURI(`${new URL("storage/v1", base).href}/object/public/post-media/${fichier}`);
}

/** Les photos de la galerie du compte, dans l'ordre (la première est la grande image de la proposition). */
export function photosGalerie(supabaseUrl: string, compteId: string): string[] {
  return Array.from({ length: PHOTOS_GALERIE }, (_, i) => adressePublique(supabaseUrl, fichierPhotoGalerie(compteId, i + 1)));
}

/** La page HTML d'une boutique d'exemple, telle que la simulation la sert au
 * serveur LOCAL (galerie-simulee.ts) : pour le chemin de la galerie d'un
 * compte, une fiche produit dont les photos sont celles du compte sur notre
 * stockage ; pour tout autre chemin, une page sans aucune photo (ni galerie,
 * ni grande image). Sans `supabaseUrl` : toujours la page sans photo. */
export function pageBoutique(adresse: URL, supabaseUrl: string | undefined): string {
  const morceaux = adresse.pathname.split("/");
  const compteId = morceaux[1] === "galerie" && morceaux.length === 4 && COMPTE.test(morceaux[2] ?? "") ? morceaux[2]! : null;
  if (!compteId || !supabaseUrl) {
    return '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Boutique d\'exemple</title></head><body><p>Page d\'exemple.</p></body></html>';
  }
  const produit = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: "Escarpins vernis à bride",
    image: photosGalerie(supabaseUrl, compteId),
  };
  return [
    '<!doctype html><html lang="fr"><head><meta charset="utf-8">',
    `<title>Escarpins vernis à bride — ${BOUTIQUES.riviere}</title>`,
    '<meta property="og:type" content="product">',
    `<script type="application/ld+json">${JSON.stringify(produit)}</script>`,
    "</head><body><h1>Escarpins vernis à bride</h1></body></html>",
  ].join("");
}

// ---------- Conversation Louise ↔ Camille ----------

export type Amie = "louise" | "camille";

export interface MessagePrevu {
  auteur: Amie;
  /** Texte tel qu'écrit (espaces ordinaires) ; null : la carte d'une publication seule. */
  texte: string | null;
  date: Date;
  /** Message cité (« Répondre ») : indice d'un message ANTÉRIEUR de la même liste. */
  repondA: number | null;
  /** Carte d'une publication du Fil de Camille (envoyée dans la conversation). */
  publication: boolean;
}

interface Ligne {
  a: "l" | "c";
  t: string | null;
  /** Texte exact du message cité (un message antérieur). */
  cite?: string;
  carte?: true;
}

/** Le long message (retours : une bulle très haute, coupée nulle part), moins de 1 000 caractères. */
export const MESSAGE_LONG =
  "Je te raconte ma journée parce qu'elle était complètement folle. Ce matin, je suis partie à 9 h pour trouver les mocassins bordeaux que j'avais spottés sur la vidéo de dimanche. Première boutique : fermée pour inventaire. Deuxième boutique : il ne restait que du 36 et du 41, évidemment. Je suis allée boire un café pour réfléchir, et en relançant Spotto avec la capture de la vidéo, j'ai vu qu'Atelier Lune les avait en stock, à vingt minutes à pied. J'y suis allée sous la pluie, sans parapluie bien sûr, et la vendeuse m'a dit qu'il ne restait qu'une paire en 38, réservée par une autre cliente jusqu'à midi. Il était 11 h 50 ! J'ai attendu dix minutes en regardant les foulards, la cliente n'est jamais venue, et la paire est à moi. Bref, je suis trempée mais très contente. La prochaine fois, je regarde Spotto avant de sortir de chez moi.";

/** La question citée plus tard par « Répondre ». */
export const QUESTION_CITEE = "Elle existe en 38 ?";

/** Jours passés : [jours avant aujourd'hui, heure du matin, lignes du matin, heure du soir, lignes du soir]. */
const JOURNEES: readonly [number, [number, number], readonly Ligne[], [number, number], readonly Ligne[]][] = [
  [8, [10, 2], [
    { a: "c", t: "Coucou ! Tu es réveillée ?" },
    { a: "c", t: "J'ai trouvé un truc pour toi." },
    { a: "l", t: "À moitié, mais dis-moi tout !" },
    { a: "c", t: "Un trench beige ceinturé chez Maison Rivière, exactement celui de la vidéo dont on parlait." },
    { a: "l", t: "Celui avec les gros boutons ?" },
    { a: "c", t: "Oui, celui-là !" },
    { a: "l", t: "Il coûte combien ?" },
  ], [19, 12], [
    { a: "c", t: "289 € avec la ceinture." },
    { a: "l", t: "Aïe." },
    { a: "l", t: "Bon, je le mets dans mes envies et j'attends une alerte de prix." },
    { a: "c", t: "Sage décision." },
    { a: "c", t: "Moi je craque pour les bottines à côté." },
    { a: "l", t: "Montre !" },
    { a: "c", t: "Je te les envoie demain, il est tard." },
  ]],
  [7, [9, 41], [
    { a: "l", t: "Tu m'avais promis les bottines !" },
    { a: "c", t: "Oups, j'avais oublié." },
    { a: "c", t: "Elles sont chez Atelier Lune, cuir noir, petit talon." },
    { a: "l", t: "Petit comment ?" },
    { a: "c", t: "Cinq centimètres, ça se porte toute la journée." },
    { a: "l", t: "Parfait pour moi." },
  ], [21, 5], [
    { a: "l", t: "J'ai regardé les avis : tout le monde dit qu'elles taillent grand." },
    { a: "c", t: "Ah bon ? Alors je prendrai une demi-pointure en dessous." },
    { a: "l", t: "Tu fais du combien déjà ?" },
    { a: "c", t: "Du 38, parfois du 38,5." },
    { a: "l", t: "Comme moi !" },
    { a: "c", t: "On pourra se les prêter 😄" },
    { a: "l", t: "Marché conclu." },
    { a: "l", t: "Bonne nuit !" },
  ]],
  [6, [11, 20], [
    { a: "c", t: "Question sérieuse : sac seau ou cabas ?" },
    { a: "l", t: "Pour tous les jours ?" },
    { a: "c", t: "Oui, pour le bureau." },
    { a: "l", t: "Cabas, sans hésiter. Tu y mets ton ordinateur." },
    { a: "c", t: "Mais le sac seau est tellement plus joli…" },
    { a: "l", t: "Alors les deux !" },
    { a: "c", t: "Très mauvaise influence 😂" },
  ], [18, 47], [
    { a: "c", t: "J'ai essayé le sac seau en boutique." },
    { a: "c", t: "Il est encore plus beau en vrai." },
    { a: "l", t: "Couleur ?" },
    { a: "c", t: "Camel, avec une bandoulière tressée." },
    { a: "l", t: "Prends-le !" },
    { a: "c", t: "210 €… je réfléchis encore." },
    { a: "l", t: "Je te connais, tu l'auras dans une semaine." },
  ]],
  [5, [10, 15], [
    { a: "l", t: "Regarde ce que Spotto m'a trouvé ce matin." },
    { a: "l", t: "La veste en daim de la série, à 189 € au lieu de 320 €." },
    { a: "c", t: "Quoi ?!" },
    { a: "c", t: "Où ça ?" },
    { a: "l", t: "Chez Comptoir Sauge, en ligne seulement." },
    { a: "c", t: "Il te la faut." },
    { a: "l", t: "Je sais…" },
  ], [20, 30], [
    { a: "l", t: "Commandée !" },
    { a: "c", t: "Bravo 👏" },
    { a: "c", t: "Tu me la prêteras ?" },
    { a: "l", t: "Seulement si tu me prêtes ton sac seau." },
    { a: "c", t: "Tu es dure en affaires." },
    { a: "l", t: "Toujours." },
    { a: "l", t: "Livraison prévue jeudi." },
  ]],
  [4, [9, 55], [
    { a: "c", t: "Tu as un moment pour une question de taille ?" },
    { a: "l", t: "Vas-y." },
    { a: "c", t: "Le jean droit brut, tu l'as pris en 27 ou en 28 ?" },
    { a: "l", t: "En 27, il se détend beaucoup." },
    { a: "c", t: "Merci !" },
  ], [19, 40], [
    { a: "c", t: "Il est arrivé, il me va parfaitement." },
    { a: "l", t: "Je te l'avais dit !" },
    { a: "c", t: "Par contre il est très long." },
    { a: "l", t: "Fais-le reprendre chez la retoucheuse de la rue d'à côté." },
    { a: "c", t: "Combien ça coûte en général ?" },
    { a: "l", t: "Environ 15 € pour un ourlet simple." },
    { a: "c", t: "Ça va, c'est raisonnable." },
    { a: "l", t: "Et demande-lui de garder l'ourlet d'origine." },
    { a: "c", t: "Bonne idée, merci !" },
  ]],
  [3, [12, 10], [
    { a: "l", t: MESSAGE_LONG },
    { a: "c", t: "Wouah, quelle journée !" },
    { a: "c", t: "Tu as quand même trouvé les mocassins ?" },
    { a: "l", t: "Oui, en bordeaux, à 129 € chez Atelier Lune." },
    { a: "c", t: "Ils sont superbes." },
  ], [22, 5], [
    { a: "c", t: "Je viens de voir la photo, ils sont encore plus beaux portés." },
    { a: "l", t: "Merci ! J'ai hésité avec le noir." },
    { a: "c", t: "Le bordeaux, c'est plus original." },
    { a: "l", t: "C'est aussi ce que la vendeuse a dit." },
    { a: "c", t: "Elle a bon goût." },
    { a: "l", t: "Tu viens les voir samedi ?" },
    { a: "c", t: "Avec plaisir !" },
    { a: "c", t: "Je passe vers 15 h." },
    { a: "l", t: "Parfait, je fais du thé." },
  ]],
  [2, [10, 30], [
    { a: "c", t: "Petit rappel : les soldes privées de Maison Rivière commencent demain." },
    { a: "l", t: "Merci, je n'aurais jamais vu passer l'e-mail." },
    { a: "c", t: "Il paraît que les escarpins vernis seront à -30 %." },
    { a: "l", t: "Ceux à bride ?" },
    { a: "c", t: "Oui !" },
    { a: "l", t: "Je mets un réveil." },
  ], [23, 15], [
    { a: "l", t: "Tu crois qu'il y aura encore des tailles à 9 h ?" },
    { a: "c", t: "Sûrement, c'est réservé aux clientes." },
    { a: "l", t: "J'ai peur de rater ma chance." },
    { a: "c", t: "Ajoute-les dans tes envies, tu auras une alerte." },
    { a: "l", t: "Déjà fait 😌" },
    { a: "c", t: "Tu progresses !" },
    { a: "l", t: "Grâce à toi." },
    { a: "c", t: "Dors bien !" },
  ]],
  [1, [9, 5], [
    { a: "l", t: "Je suis aux Ateliers de Céleste, les soldes ont commencé !" },
    { a: "l", t: "Il y a la robe midi plissée que tu voulais." },
    { a: "c", t: "Non ?!" },
    { a: "c", t: "Elle est à combien ?" },
    { a: "l", t: "149 € au lieu de 210 €." },
    { a: "c", t: QUESTION_CITEE },
    { a: "l", t: "Je demande à la vendeuse." },
  ], [18, 20], [
    { a: "l", t: "Désolée, la vendeuse était débordée." },
    { a: "l", t: "Elle vérifie demain matin dans la réserve." },
    { a: "c", t: "Pas de souci, merci d'avoir demandé !" },
    { a: "c", t: "Croise les doigts pour moi 🤞" },
    { a: "l", t: "Promis." },
    { a: "l", t: "Et j'ai craqué sur un foulard en soie : 69 €." },
    { a: "c", t: "Tu as bien fait." },
  ]],
];

/** Aujourd'hui : la réponse citée, la carte d'une publication, et le dernier message de Camille (non lu pour Louise). */
const AUJOURDHUI: readonly Ligne[] = [
  { a: "l", t: "Bonne nouvelle !" },
  { a: "l", t: "Oui, en 38 et en 39 ! Elle t'en a mis une de côté jusqu'à ce soir.", cite: QUESTION_CITEE },
  { a: "c", t: "Tu es la meilleure !!!" },
  { a: "c", t: "J'y passe après le travail." },
  { a: "l", t: "Elle ferme à 19 h, attention." },
  { a: "c", t: "Noté." },
  { a: "c", t: "Au fait, tu as vu ma dernière publication ?" },
  { a: "c", t: null, carte: true },
  { a: "l", t: "Le manteau ? Il te va tellement bien." },
  { a: "c", t: "Merci 🥰" },
  { a: "c", t: "Je l'ai trouvé grâce à Spotto, en partant d'une vidéo." },
  { a: "l", t: "Évidemment 😄" },
  { a: "l", t: "Envoie-moi le lien quand tu peux." },
  { a: "c", t: "Info : il est à 129 € ce week-end seulement." },
  { a: "c", t: "Je te l'envoie ce soir !" },
];

/** Dates d'un bloc de lignes : deux messages de suite de la même personne à 1 minute (bulles groupées), sinon 2 à 4 minutes. */
function datesDuBloc(depart: Date, lignes: readonly Ligne[]): Date[] {
  let instant = depart.getTime();
  return lignes.map((ligne, i) => {
    if (i > 0) instant += (ligne.a === lignes[i - 1]!.a ? 1 : 2 + (i % 3)) * MINUTE;
    return new Date(instant);
  });
}

/** La conversation, du plus ancien au plus récent : neuf jours (séparateurs
 * « Aujourd'hui », « Hier », jours de la semaine, puis dates), un bloc le
 * matin et un le soir (heures dans la journée), plus de 120 messages. */
export function messagesConversation(maintenant: Date): MessagePrevu[] {
  const lignes: { ligne: Ligne; date: Date }[] = [];
  for (const [jours, [hMatin, mMatin], matin, [hSoir, mSoir], soir] of JOURNEES) {
    const jour = jourAvant(maintenant, jours);
    const blocs = [
      [aHeure(jour, hMatin, mMatin), matin],
      [aHeure(jour, hSoir, mSoir), soir],
    ] as const;
    for (const [depart, bloc] of blocs) {
      const dates = datesDuBloc(depart, bloc);
      bloc.forEach((ligne, i) => lignes.push({ ligne, date: dates[i]! }));
    }
  }
  const dates = datesAujourdhui(maintenant, AUJOURDHUI.length, 3);
  AUJOURDHUI.forEach((ligne, i) => lignes.push({ ligne, date: dates[i]! }));
  return lignes.map(({ ligne, date }, index): MessagePrevu => {
    const repondA = ligne.cite === undefined ? -1 : lignes.findIndex(({ ligne: autre }, i) => i < index && autre.t === ligne.cite);
    if (ligne.cite !== undefined && repondA < 0) throw new Error(`Message cité introuvable : ${ligne.cite}`);
    return { auteur: ligne.a === "l" ? "louise" : "camille", texte: ligne.t, date, repondA: repondA < 0 ? null : repondA, publication: ligne.carte === true };
  });
}

/** Une ligne de la table messages rangée par l'outil (sans la migration 0044). */
export interface LigneMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string | null;
  created_at: string;
}

/** Une réponse citée ou la carte d'une publication : avec les colonnes de la migration 0044. */
export interface LigneMessageSpecial extends LigneMessage {
  reply_to_id: string | null;
  post_id: string | null;
  shared_post: boolean;
}

/** Les colonnes de la migration 0044 : sans elles (base de test pas encore migrée), ces messages manquent seulement. */
export const COLONNES_0044 = ["reply_to_id", "post_id", "shared_post"] as const;

/** Les messages SPÉCIAUX de la conversation (réponse citée, carte d'une publication), rangés ensemble.
 * Recette du lot 8 (point 78 : « null value in column shared_post », ni la réponse citée ni la carte n'étaient jamais
 * créées) : supabase-js range un lot sous l'UNION des colonnes de ses lignes et met null dans celles qu'une ligne n'a
 * pas (postgrest-js, insert : `columns`, defaultToNull), jamais la valeur par défaut de la base. La réponse, sans
 * `shared_post`, recevait null dans cette colonne non nulle, et le lot entier était refusé. Ici, CHAQUE ligne porte
 * les trois colonnes, avec sa vraie valeur. `ligne` : les colonnes communes du message `i` ; `ids` : l'identifiant de
 * chaque message du plan (celui d'un message cité). */
export function messagesSpeciaux(plan: readonly MessagePrevu[], ligne: (i: number) => LigneMessage, ids: readonly string[], publicationId: string): LigneMessageSpecial[] {
  return plan.flatMap((message, i) => {
    if (message.repondA === null && !message.publication) return [];
    const cite = message.repondA === null ? null : ids[message.repondA];
    if (cite === undefined) throw new Error(`Message cité introuvable pour le message ${i + 1}.`);
    return [{ ...ligne(i), reply_to_id: cite, post_id: message.publication ? publicationId : null, shared_post: message.publication }];
  });
}

// ---------- Lignes rangées d'un coup dans la base ----------

/** Garde de CHAQUE lot rangé d'un coup par l'outil (point 78) : toutes les lignes ont exactement les mêmes colonnes.
 * Sinon supabase-js met null dans celles qui manquent à une ligne (jamais la valeur par défaut de la base) : une
 * colonne non nulle refuse alors le lot entier, une autre reçoit null en silence. */
export function memesColonnes(lignes: readonly object[], quoi: string): void {
  const attendues = Object.keys(lignes[0] ?? {}).sort().join(", ");
  lignes.forEach((ligne, i) => {
    const colonnes = Object.keys(ligne).sort().join(", ");
    if (colonnes !== attendues) throw new Error(`${quoi} : la ligne ${i + 1} n'a pas les colonnes de la première (${colonnes} au lieu de ${attendues}).`);
  });
}

/** Les colonnes facultatives qu'une erreur de la base dit ABSENTES (migration pas encore appliquée) : seulement pour
 * une colonne inconnue (PostgREST : PGRST204 ; Postgres : 42703). Refusé : prendre pour une colonne absente une autre
 * erreur qui la nomme (« null value in column "shared_post" » : une valeur refusée, à signaler, jamais à taire). */
export function colonnesAbsentes(erreur: { code?: string; message: string }, facultatives: readonly string[]): string[] {
  if (erreur.code !== "PGRST204" && erreur.code !== "42703") return [];
  return facultatives.filter((colonne) => erreur.message.includes(colonne));
}

// ---------- Fil de Camille ----------

export type Membre = "louise" | "camille" | "ines";

export interface CommentairePrevu {
  auteur: Membre;
  texte: string;
  date: Date;
  /** Réponse à un commentaire ANTÉRIEUR de la même publication (indice), ou null. */
  repondA: number | null;
}

export interface PhotoPrevue {
  texte: string;
  fond: string;
}

export interface PublicationPrevue {
  legende: string | null;
  /** 1 à 4 photos (la première, celle de la publication ; les suivantes, son carrousel). */
  photos: PhotoPrevue[];
  date: Date;
  commentaires: CommentairePrevu[];
}

interface PublicationModele {
  /** Jours avant aujourd'hui (0 : aujourd'hui) et heure. */
  quand: [number, number, number];
  legende: string | null;
  photos: PhotoPrevue[];
  commentaires?: { a: Membre; t: string; repondA?: number }[];
}

const PUBLICATIONS: readonly PublicationModele[] = [
  { quand: [0, 0, 0], legende: "Nouvelle trouvaille du jour ✦", photos: [{ texte: "Bottines", fond: "#2B2B2E" }] },
  {
    quand: [0, 0, 0],
    legende: "Le manteau camel de la vidéo, enfin trouvé ! Quatre façons de le porter cette semaine : avec un jean brut, une robe plissée, un pantalon large et des bottines.",
    photos: [
      { texte: "Lundi", fond: "#8A6A4A" },
      { texte: "Mardi", fond: "#5C4033" },
      { texte: "Mercredi", fond: "#6E4B32" },
      { texte: "Jeudi", fond: "#3A4A5A" },
    ],
    commentaires: [
      { a: "louise", t: "Il te va tellement bien !" },
      { a: "ines", t: "Superbe ! Il vient d'où ?" },
      { a: "camille", t: "Merci ! De chez Maison Rivière, trouvé avec Spotto.", repondA: 1 },
      { a: "louise", t: "Je veux le même 😍" },
    ],
  },
  {
    quand: [1, 18, 40],
    legende: "Robe midi plissée : la couleur est encore plus belle en vrai.",
    photos: [{ texte: "Robe", fond: "#5B1F28" }],
    commentaires: [
      { a: "louise", t: "Sublime !" },
      { a: "ines", t: "La couleur ❤️" },
    ],
  },
  {
    quand: [2, 12, 15],
    legende: "Mocassins bordeaux : le meilleur achat de l'automne.",
    photos: [{ texte: "Mocassins", fond: "#6B2A33" }],
    commentaires: [
      { a: "louise", t: "Les mêmes que les miens !" },
      { a: "camille", t: "Jumelles 👯", repondA: 0 },
    ],
  },
  { quand: [3, 9, 30], legende: null, photos: [{ texte: "✦", fond: "#7A8B6F" }] },
  {
    quand: [4, 17, 50],
    legende:
      "Petit guide pour reconnaître un beau cuir : regardez les tranches, sentez l'odeur, pliez doucement la tige pour voir si elle marque, et méfiez-vous des prix trop bas. Une belle pièce se garde dix ans, une mauvaise une saison.",
    photos: [{ texte: "Cuir", fond: "#5A4632" }],
  },
  { quand: [6, 11, 5], legende: "Week-end à la mer, foulard en soie obligatoire.", photos: [{ texte: "Foulard", fond: "#3E5C6B" }], commentaires: [{ a: "ines", t: "Quelle lumière !" }] },
  { quand: [8, 19, 25], legende: "Sac seau camel : finalement, je l'ai pris.", photos: [{ texte: "Sac seau", fond: "#8A5A3C" }], commentaires: [{ a: "louise", t: "Je le savais !" }] },
  { quand: [10, 10, 0], legende: "Trench du dimanche.", photos: [{ texte: "Trench", fond: "#7D6A4F" }] },
  { quand: [12, 16, 35], legende: "Cardigan en laine côtelée, parfait pour l'automne.", photos: [{ texte: "Cardigan", fond: "#4A5A3A" }] },
  { quand: [15, 13, 10], legende: "Jean droit brut, ourlet fait chez la retoucheuse du quartier.", photos: [{ texte: "Jean", fond: "#2F3E4E" }] },
  {
    quand: [18, 20, 45],
    legende: "Escarpins vernis pour le mariage de ma cousine.",
    photos: [{ texte: "Escarpins", fond: "#1F1F24" }],
    commentaires: [
      { a: "louise", t: "Magnifiques !" },
      { a: "ines", t: "Ils sont confortables ?" },
      { a: "camille", t: "Étonnamment oui !", repondA: 1 },
    ],
  },
  { quand: [21, 9, 15], legende: "Lunettes écaille, mon nouveau porte-bonheur.", photos: [{ texte: "Lunettes", fond: "#6A4B2E" }] },
  { quand: [24, 18, 0], legende: null, photos: [{ texte: "Dimanche", fond: "#4E3B5A" }] },
  { quand: [27, 12, 40], legende: "Chemise en lin blanc, la base de tout.", photos: [{ texte: "Chemise", fond: "#55606E" }] },
  { quand: [30, 21, 10], legende: "Ma pile de lecture et mon pull préféré.", photos: [{ texte: "Pull", fond: "#6E5A48" }] },
  { quand: [34, 15, 20], legende: "Sandales tressées, dernière sortie avant l'hiver.", photos: [{ texte: "Sandales", fond: "#8A6F4E" }] },
  { quand: [38, 11, 55], legende: "Blouson en cuir vieilli : il a vingt ans et il n'a jamais été aussi beau.", photos: [{ texte: "Blouson", fond: "#3B2A22" }] },
  { quand: [42, 19, 30], legende: "Montre acier, cadran crème.", photos: [{ texte: "Montre", fond: "#3A4A5A" }] },
  { quand: [47, 10, 20], legende: "Premier essai de vidéo… en photo.", photos: [{ texte: "Essai", fond: "#5E4A6B" }] },
  { quand: [52, 17, 5], legende: "Vide-dressing entre amies : trois pièces adoptées !", photos: [{ texte: "Trio", fond: "#6B4A3A" }] },
  { quand: [60, 12, 0], legende: "Bonjour Spotto !", photos: [{ texte: "Bonjour", fond: "#7A8B6F" }] },
];

/** Indice, dans publicationsFil, de la publication à quatre photos (carrousel), aussi envoyée dans la conversation. */
export const PUBLICATION_CARROUSEL = 1;

/** Le Fil de Camille, de la plus récente à la plus ancienne : 22 publications
 * (deux pages du Fil), dont une à quatre photos, des commentaires et des
 * réponses, des dates d'aujourd'hui à il y a deux mois. */
export function publicationsFil(maintenant: Date): PublicationPrevue[] {
  // Aujourd'hui : il y a 2 h 21 et il y a 1 minute (dans cet ordre de date).
  const [carrousel, nouvelle] = datesAujourdhui(maintenant, 2, 140);
  return PUBLICATIONS.map((modele, index): PublicationPrevue => {
    const [jours, heures, minutes] = modele.quand;
    const date = jours === 0 ? (index === 0 ? nouvelle! : carrousel!) : aHeure(jourAvant(maintenant, jours), heures, minutes);
    const lignes = modele.commentaires ?? [];
    const dates = datesApres(date, maintenant, lignes.map((_, i) => 18 + i * 23));
    return {
      legende: modele.legende,
      photos: modele.photos,
      date,
      commentaires: lignes.map((ligne, i) => ({ auteur: ligne.a, texte: ligne.t, date: dates[i]!, repondA: ligne.repondA ?? null })),
    };
  });
}

// ---------- Historique des recherches de Louise ----------

export interface PiecePrevue {
  nom: string;
  /** Mot écrit sur l'image fabriquée. */
  texte: string;
  fond: string;
  /** Prix de référence (euros). */
  prix: number;
}

/** Les pièces de l'historique (une image chacune, déposée une fois). Des
 * mots longs (« Escarpins ») et un titre très long (retours 41 et 69 : titres
 * des cases, mots coupés aux tailles d'accessibilité). */
export const CATALOGUE: readonly PiecePrevue[] = [
  { nom: "Escarpins vernis à bride", texte: "Escarpins", fond: "#1F1F24", prix: 245 },
  { nom: "Sac seau en cuir grainé", texte: "Sac seau", fond: "#8A5A3C", prix: 210 },
  { nom: "Trench beige ceinturé", texte: "Trench", fond: "#7D6A4F", prix: 289 },
  { nom: "Mocassins bordeaux", texte: "Mocassins", fond: "#6B2A33", prix: 139 },
  { nom: "Veste en daim camel", texte: "Veste", fond: "#8A6A4A", prix: 189 },
  { nom: "Bottines noires à petit talon", texte: "Bottines", fond: "#2B2B2E", prix: 175 },
  { nom: "Foulard en soie imprimé", texte: "Foulard", fond: "#3E5C6B", prix: 89 },
  { nom: "Cardigan en laine côtelée", texte: "Cardigan", fond: "#4A5A3A", prix: 120 },
  { nom: "Jean droit brut", texte: "Jean", fond: "#2F3E4E", prix: 99 },
  { nom: "Robe midi plissée", texte: "Robe", fond: "#5B1F28", prix: 149 },
  { nom: "Blouson en cuir vieilli", texte: "Blouson", fond: "#3B2A22", prix: 320 },
  { nom: "Sandales tressées", texte: "Sandales", fond: "#8A6F4E", prix: 79 },
  { nom: "Chemise en lin blanc", texte: "Chemise", fond: "#55606E", prix: 69 },
  { nom: "Lunettes de soleil écaille", texte: "Lunettes", fond: "#6A4B2E", prix: 115 },
  { nom: "Escarpins en cuir verni noir à bride cheville et talon bobine de sept centimètres", texte: "Escarpins", fond: "#24242A", prix: 265 },
];

export interface PropositionPrevue {
  nom: string;
  boutique: string;
  /** null : proposition sans prix affiché. */
  prix: number | null;
  devise: "EUR" | "USD" | null;
  /** Lien marchand (example.com). */
  lien: string;
  /** Indice de l'image dans CATALOGUE ; -1 : la première photo de la galerie. */
  image: number;
  /** « En stock » (vrai), « Épuisée » (faux), rien (null) — colonne de 0056. */
  enStock: boolean | null;
}

export interface RecherchePrevue {
  date: Date;
  /** Dans l'ordre « Pertinence » (rang 1 d'abord). */
  propositions: PropositionPrevue[];
  /** La meilleure proposition a une galerie de PHOTOS_GALERIE photos (page de boutique simulée). */
  galerie: boolean;
}

/** Dates de l'historique, de la plus récente à la plus ancienne : 3
 * aujourd'hui, 3 hier, puis une par jour pendant un mois, puis une tous les
 * deux jours (« Aujourd'hui », « Hier », puis des dates ; de quoi défiler). */
function datesHistorique(maintenant: Date, total: number): Date[] {
  const dates = [...datesAujourdhui(maintenant, 3, 50)].reverse();
  const hier = jourAvant(maintenant, 1);
  dates.push(aHeure(hier, 21, 10), aHeure(hier, 16, 45), aHeure(hier, 11, 20));
  for (let jours = 2; dates.length < total; jours += jours < 32 ? 1 : 2) {
    dates.push(aHeure(jourAvant(maintenant, jours), 9 + ((jours * 5) % 12), (jours * 17) % 60));
  }
  return dates;
}

/** Variantes des autres boutiques d'une pièce, rang 2 à 6. */
const AUTRES = [
  { suffixe: "", boutique: BOUTIQUES.lune, facteur: 0.92, devise: "EUR", enStock: true },
  { suffixe: " — autre coloris", boutique: BOUTIQUES.sauge, facteur: 1.15, devise: "EUR", enStock: null },
  { suffixe: " — modèle proche", boutique: BOUTIQUES.opaline, facteur: 0.85, devise: "EUR", enStock: false },
  { suffixe: "", boutique: BOUTIQUES.ombelle, facteur: 1.3, devise: "USD", enStock: true },
  { suffixe: " — édition limitée", boutique: BOUTIQUES.celeste, facteur: 0, devise: null, enStock: null },
] as const;

function arrondi(prix: number): number {
  return Math.round(prix * 100) / 100;
}

/** La recherche de la galerie (retour 64) et de « Le moins cher » sur une
 * case (retour 68) : grande carte avec galerie, la moins chère des offres en
 * euros au rang 4, sous un nom de boutique sur deux lignes ; une offre en
 * dollars et une sans prix (jamais comptées). Aucune offre sous le tiers de
 * la médiane (jamais « Prix inhabituellement bas » : lib/shopTrust.ts). */
function rechercheGalerie(date: Date, compteId: string): RecherchePrevue {
  const piece = CATALOGUE[0]!;
  return {
    date,
    galerie: true,
    propositions: [
      { nom: piece.nom, boutique: BOUTIQUES.riviere, prix: 245, devise: "EUR", lien: adresseBoutique(cheminGalerie(compteId)), image: -1, enStock: true },
      { nom: "Escarpins à bride en cuir verni noir", boutique: BOUTIQUES.lune, prix: 219, devise: "EUR", lien: adresseBoutique("/atelier-lune/escarpins-bride-verni-noir"), image: 0, enStock: true },
      { nom: "Escarpins vernis talon bobine", boutique: BOUTIQUES.celeste, prix: 189.9, devise: "EUR", lien: adresseBoutique("/ateliers-de-celeste/escarpins-talon-bobine"), image: 14, enStock: null },
      { nom: "Escarpins à bride", boutique: BOUTIQUES.riviereLong, prix: 129, devise: "EUR", lien: adresseBoutique("/maison-riviere-et-fils/escarpins-bride"), image: 0, enStock: true },
      { nom: "Patent strap pumps", boutique: BOUTIQUES.ombelle, prix: 289, devise: "USD", lien: adresseBoutique("/maison-ombelle/patent-strap-pumps"), image: 14, enStock: false },
      { nom: "Escarpins vernis", boutique: BOUTIQUES.opaline, prix: null, devise: null, lien: adresseBoutique("/boutique-opaline/escarpins-vernis"), image: 0, enStock: null },
    ],
  };
}

/** Indice, dans rechercheGalerie, de la proposition « Le moins cher » attendue (une case, pas la grande carte). */
export const MOINS_CHER_GALERIE = 3;

/** Deuxième recherche du jour : la grande carte EST la moins chère, sous un
 * nom de boutique sur deux lignes (retours 45 et 57 : la pastille dans la
 * grande carte, sous le nom). */
function rechercheMoinsCherEnGrand(date: Date): RecherchePrevue {
  const piece = CATALOGUE[1]!;
  return {
    date,
    galerie: false,
    propositions: [
      { nom: piece.nom, boutique: BOUTIQUES.luneLong, prix: 159, devise: "EUR", lien: adresseBoutique("/atelier-lune/sac-seau-cuir-graine"), image: 1, enStock: true },
      { nom: "Sac seau cuir camel", boutique: BOUTIQUES.riviere, prix: 210, devise: "EUR", lien: adresseBoutique("/maison-riviere/sac-seau-camel"), image: 1, enStock: true },
      { nom: "Sac seau à bandoulière tressée", boutique: BOUTIQUES.sauge, prix: 189, devise: "EUR", lien: adresseBoutique("/comptoir-sauge/sac-seau-tresse"), image: 1, enStock: null },
    ],
  };
}

/** Une recherche ordinaire : la pièce `piece` dans 3 à 6 boutiques. */
function rechercheOrdinaire(date: Date, piece: PiecePrevue, image: number, rang: number): RecherchePrevue {
  const nombre = 3 + (rang % 4);
  const propositions: PropositionPrevue[] = [
    { nom: piece.nom, boutique: BOUTIQUES.riviere, prix: piece.prix, devise: "EUR", lien: adresseBoutique(`/maison-riviere/${enChemin(piece.nom)}-${rang}`), image, enStock: true },
  ];
  for (const autre of AUTRES.slice(0, nombre - 1)) {
    const nom = `${piece.nom}${autre.suffixe}`;
    propositions.push({
      nom,
      boutique: autre.boutique,
      prix: autre.devise === null ? null : arrondi(piece.prix * autre.facteur),
      devise: autre.devise,
      lien: adresseBoutique(`/${enChemin(autre.boutique)}/${enChemin(nom)}-${rang}`),
      image,
      enStock: autre.enStock,
    });
  }
  return { date, propositions, galerie: false };
}

/** Nombre de recherches abouties de l'historique de Louise. */
export const RECHERCHES_HISTORIQUE = 64;

/** L'historique de Louise, de la plus récente à la plus ancienne : la
 * recherche de la galerie en tête, puis celle dont la grande carte est la
 * moins chère, puis des recherches ordinaires. `compteId` : le compte de
 * Louise (sa galerie est rangée dans son dossier). */
export function historiqueRecherches(maintenant: Date, compteId: string): RecherchePrevue[] {
  const dates = datesHistorique(maintenant, RECHERCHES_HISTORIQUE);
  return dates.map((date, rang) => {
    if (rang === 0) return rechercheGalerie(date, compteId);
    if (rang === 1) return rechercheMoinsCherEnGrand(date);
    const image = (rang + 2) % CATALOGUE.length;
    return rechercheOrdinaire(date, CATALOGUE[image]!, image, rang);
  });
}

// ---------- Envies de Camille (collection montrée aux amis, pièces envoyées) ----------

/** La recherche de Camille d'où viennent ses envies (des noms de boutique, pas « example.com »). */
export const ENVIES_CAMILLE: readonly PropositionPrevue[] = [
  { nom: "Trench beige ceinturé", boutique: BOUTIQUES.riviere, prix: 289, devise: "EUR", lien: adresseBoutique("/maison-riviere/trench-beige-ceinture"), image: 2, enStock: true },
  { nom: "Bottines noires à petit talon", boutique: BOUTIQUES.lune, prix: 175, devise: "EUR", lien: adresseBoutique("/atelier-lune/bottines-noires"), image: 5, enStock: true },
  { nom: "Foulard en soie imprimé", boutique: BOUTIQUES.sauge, prix: 89, devise: "EUR", lien: adresseBoutique("/comptoir-sauge/foulard-soie"), image: 6, enStock: null },
  { nom: "Cardigan en laine côtelée", boutique: BOUTIQUES.opaline, prix: 120, devise: "EUR", lien: adresseBoutique("/boutique-opaline/cardigan-laine"), image: 7, enStock: true },
];
/** Les envies de Camille rangées dans sa collection montrée aux amis. */
export const COLLECTION_AMIE = { nom: "Week-end", envies: [0, 1, 2] } as const;
/** Les envies de Camille envoyées à Louise (onglet « Reçues »), dans l'ordre d'envoi : la première datée d'il y a deux
 * jours, la seconde tout juste (en tête de l'onglet, « il y a 1 min » qui doit avancer, retour 70). */
export const PIECES_ENVOYEES = [2, 3] as const;

// ---------- Activité de Louise ----------

/** Âges (minutes) des notifications de Louise, de la plus récente à la plus
 * ancienne : les deux plus récentes restent telles quelles (« À l'instant »,
 * puis « il y a 1 min » : le temps doit avancer tant que l'écran est
 * affiché, retour 70) ; les suivantes reculent. null : date inchangée. */
export function agesActivite(nombre: number): (number | null)[] {
  const ages = [8, 47, 3 * 60, 26 * 60, 3 * 24 * 60, 6 * 24 * 60, 9 * 24 * 60, 15 * 24 * 60];
  return Array.from({ length: nombre }, (_, i) => (i < 2 ? null : (ages[i - 2] ?? ages.at(-1)! + (i - 1 - ages.length) * 24 * 60)));
}
