// Commande « preparer-complet » (recette du build 12 au simulateur) : un jeu
// de données RICHE et entièrement inventé sur spotto-dev-2, pour vérifier ce
// que « preparer » ne permettait pas (une seule recherche, un Fil vide,
// aucune conversation). Ce qui est créé est décrit, sans réseau, par
// donnees-completes.ts (testé par tests/parcoursIphoneDonnees.test.ts) :
// - Louise (test) et Camille (test), qui se suivent l'une l'autre, et Inès
//   (test), que Louise ne suit pas : son message arrive en INVITATION ;
// - une conversation Louise ↔ Camille de plus de 120 messages sur neuf jours
//   (« Aujourd'hui », « Hier », jours de la semaine), espaces avant « ? »,
//   « ! », « : » et « € », un très long message, une réponse citée, la carte
//   d'une publication, un dernier message non lu ;
// - le Fil de Camille : 22 publications datées d'aujourd'hui à il y a deux
//   mois, dont une à quatre photos (carrousel), avec commentaires et réponses ;
// - 64 recherches abouties dans l'historique de Louise ; la plus récente a une
//   galerie de quatre photos sur sa grande carte (retour 64, page de boutique
//   simulée par galerie-simulee.ts) et « Le moins cher » sur une case au nom
//   de boutique long (retour 68) ; la deuxième, « Le moins cher » sur la
//   grande carte (retours 45 et 57) ;
// - une collection de Camille montrée à ses amis (collection-ami), deux pièces
//   qu'elle envoie à Louise, deux envies et deux pièces de « Mes achats » pour
//   Louise, et son activité (abonnements, « j'aime », commentaires).
// Comme les autres commandes : comptes « (test) » sans mot de passe, AUCUN
// appel payant (IA et SerpApi simulées dans le serveur local, clé SerpApi
// invalide), tout supprimé à la fin avec les comptes (Ctrl+C ou erreur
// comprise : lancerParcours). Les recherches, leurs propositions et les
// messages anciens sont rangés directement dans spotto-dev-2 par
// l'administration, avec leurs dates (comme la recherche de « preparer ») ;
// tout le reste passe par le serveur local, comme dans l'app.
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { assertDevSupabaseUrl } from "../lib/dev-database.js";
import { image, log, ok, type Compte, type Outils } from "./boite-a-outils.js";
import {
  CATALOGUE,
  COLONNES_0044,
  COLLECTION_AMIE,
  ENVIES_CAMILLE,
  MOINS_CHER_GALERIE,
  PHOTOS_GALERIE,
  PIECES_ENVOYEES,
  PUBLICATION_CARROUSEL,
  agesActivite,
  colonnesAbsentes,
  fichierPhotoGalerie,
  historiqueRecherches,
  memesColonnes,
  messagesConversation,
  messagesSpeciaux,
  photosGalerie,
  publicationsFil,
  type Amie,
  type Membre,
  type PropositionPrevue,
  type RecherchePrevue,
} from "./donnees-completes.js";

const MINUTE = 60_000;
const ID = z.object({ id: z.guid() });
const ENVOI = z.object({ conversationId: z.guid(), message: z.object({ id: z.guid() }) });

export interface DonneesCompletes {
  louise: Compte;
  camille: Compte;
  ines: Compte;
  conversationId: string;
  rechercheGalerieId: string;
  publicationCarrouselId: string;
  collectionId: string;
}

interface Membres {
  louise: Compte;
  camille: Compte;
  ines: Compte;
}

// ---------- Petits outils ----------

/** Appel au serveur local au nom du compte ; la réponse est relue avec `schema`. */
async function appel<T>(o: Outils, compte: Compte, methode: string, chemin: string, corps: unknown, quoi: string, schema: z.ZodType<T>): Promise<T> {
  const reponse = await ok(await o.api(compte, methode, chemin, corps), quoi);
  const lu = schema.safeParse(await reponse.json().catch(() => null));
  if (!lu.success) throw new Error(`${quoi} : réponse illisible du serveur local`);
  return lu.data;
}

/** Comme `appel`, quand la réponse n'a pas à être lue. */
async function demande(o: Outils, compte: Compte, methode: string, chemin: string, corps: unknown, quoi: string): Promise<void> {
  await ok(await o.api(compte, methode, chemin, corps), quoi);
}

function verifier(quoi: string, erreur: { message: string } | null): void {
  if (erreur) throw new Error(`${quoi} impossible : ${erreur.message}`);
}

/** Formulaire d'envoi d'une photo (publication, Mes achats, photo de profil). */
function formulaire(champs: Record<string, string>, photo: Buffer): FormData {
  const corps = new FormData();
  for (const [cle, valeur] of Object.entries(champs)) corps.append(cle, valeur);
  corps.append("file", new Blob([new Uint8Array(photo)], { type: "image/jpeg" }), "photo.jpg");
  return corps;
}

/** Image déposée dans le dossier du compte sur post-media (vidé à la suppression du compte) ; son adresse publique. */
async function deposer(o: Outils, fichier: string, contenu: Buffer): Promise<string> {
  const stockage = o.admin.storage.from("post-media");
  const { error } = await stockage.upload(fichier, contenu, { contentType: "image/jpeg", upsert: true });
  verifier(`Dépôt de l'image ${fichier.split("/").pop() ?? ""}`, error);
  return stockage.getPublicUrl(fichier).data.publicUrl;
}

/** Range un lot de lignes d'un coup, toutes avec les mêmes colonnes (point 78 : sinon supabase-js met null dans celles
 * qui manquent à une ligne ; donnees-completes.ts, memesColonnes). */
async function insererLot(o: Outils, table: string, lignes: object[], quoi: string): Promise<void> {
  memesColonnes(lignes, quoi);
  verifier(quoi, (await o.admin.from(table).insert(lignes)).error);
}

/** Insère des lignes ; une colonne facultative absente de la base de test
 * (migration pas encore appliquée) est retirée, avec un avertissement. Seule
 * une erreur « colonne inconnue » la dit absente (point 78 : une valeur
 * refusée qui nomme la colonne est une vraie erreur, jamais tue). */
async function insererAvecRepli(o: Outils, table: string, lignes: Record<string, unknown>[], facultatives: readonly string[], quoi: string): Promise<void> {
  memesColonnes(lignes, quoi);
  const { error } = await o.admin.from(table).insert(lignes);
  if (!error) return;
  const absentes = colonnesAbsentes(error, facultatives);
  if (absentes.length === 0) throw new Error(`${quoi} impossible : ${error.message}`);
  log(`  ⚠ ${quoi} : colonne(s) ${absentes.join(", ")} absente(s) de la base de test, rangées sans elles`);
  const sans = lignes.map((ligne) => Object.fromEntries(Object.entries(ligne).filter(([colonne]) => !absentes.includes(colonne))));
  verifier(quoi, (await o.admin.from(table).insert(sans)).error);
}

/** Change la date d'une ligne (publication, commentaire…) : rangée « dans le passé ». */
async function dater(o: Outils, table: string, id: string, date: Date, quoi: string): Promise<void> {
  verifier(quoi, (await o.admin.from(table).update({ created_at: date.toISOString() }).eq("id", id)).error);
}

// ---------- Profils et abonnements ----------

async function profils(o: Outils, m: Membres): Promise<void> {
  const bios: [Compte, string, string][] = [
    [m.louise, "Chasseuse de bonnes affaires, toujours en baskets.", "#7A8B6F"],
    [m.camille, "Paris. Cuir, daim et belles matières. Je partage mes trouvailles du week-end ✦", "#8A5A3C"],
    [m.ines, "Vintage et seconde main, surtout le dimanche.", "#3E5C6B"],
  ];
  for (const [compte, bio, fond] of bios) {
    await demande(o, compte, "POST", "/api/me/avatar", formulaire({}, await image(compte.displayName.charAt(0), fond, 600, 600)), `Photo de profil de ${compte.displayName}`);
    await demande(o, compte, "PATCH", "/api/me", { username: compte.username, displayName: compte.displayName, bio }, `Bio de ${compte.displayName}`);
  }
  // Louise et Camille se suivent (amies : conversation directe, collection montrée aux amis) ; Inès suit Louise, qui ne la suit pas.
  for (const [qui, suit] of [[m.louise, m.camille], [m.camille, m.louise], [m.ines, m.louise]] as const) {
    await demande(o, qui, "POST", `/api/follows/${suit.id}`, undefined, `Abonnement de ${qui.displayName}`);
  }
}

// ---------- Historique des recherches de Louise ----------

interface Historique {
  rechercheIds: string[];
  /** Identifiants des propositions, recherche par recherche, dans l'ordre « Pertinence ». */
  propositionIds: string[][];
}

/** Recherches abouties rangées avec leurs propositions et leurs liens « direct » (comme « preparer ») : aucun appel à SerpApi. */
async function rangerRecherches(o: Outils, compte: Compte, plan: readonly RecherchePrevue[], adresseImage: (p: PropositionPrevue) => string, quoi: string): Promise<Historique> {
  const recherches = plan.map((r) => ({ id: randomUUID(), user_id: compte.id, source_platform: "photo", method: "manual_screenshot", status: "completed", outcome: "found", created_at: r.date.toISOString() }));
  await insererLot(o, "product_searches", recherches, `${quoi} (recherches)`);
  const propositionIds = plan.map((r) => r.propositions.map(() => randomUUID()));
  const lignes = plan.flatMap((r, i) =>
    r.propositions.map((p, rang) => ({
      id: propositionIds[i]![rang]!,
      search_id: recherches[i]!.id,
      rank: rang + 1,
      product_name: p.nom,
      image_url: adresseImage(p),
      image_hd_url: adresseImage(p),
      price_min: p.prix,
      price_max: p.prix,
      currency: p.devise,
      merchant_name: p.boutique,
      merchant_url: p.lien,
      in_stock: p.enStock,
    }))
  );
  // « En stock » / « Épuisée » (0056) : facultatif.
  await insererAvecRepli(o, "product_matches", lignes, ["in_stock"], `${quoi} (propositions)`);
  await insererLot(o, "affiliate_links", lignes.map((l) => ({ product_match_id: l.id, network: "direct", affiliate_url: l.merchant_url })), `${quoi} (liens marchands)`);
  return { rechercheIds: recherches.map((r) => r.id), propositionIds };
}

interface HistoriqueDeLouise {
  plan: RecherchePrevue[];
  historique: Historique;
  /** Adresse de l'image rangée pour une proposition (catalogue ou première photo de la galerie). */
  imageDe: (p: PropositionPrevue) => string;
}

async function historiqueDeLouise(o: Outils, louise: Compte, maintenant: Date, supabaseUrl: string): Promise<HistoriqueDeLouise> {
  const images = await Promise.all(CATALOGUE.map(async (piece, i) => deposer(o, `${louise.id}/complet-piece-${i + 1}.jpg`, await image(piece.texte, piece.fond))));
  // Galerie (retour 64) : quatre photos dans le dossier de Louise ; la première est la grande image de la proposition.
  const teintes = ["#1F1F24", "#5B1F28", "#2F3E4E", "#5A4632"];
  const galerie: string[] = [];
  for (let n = 1; n <= PHOTOS_GALERIE; n += 1) {
    galerie.push(await deposer(o, fichierPhotoGalerie(louise.id, n), await image(`Escarpins · ${n}`, teintes[(n - 1) % teintes.length]!)));
  }
  if (galerie.join("\n") !== photosGalerie(supabaseUrl, louise.id).join("\n")) {
    log("  ⚠ galerie : adresses des photos inattendues, la page simulée pourrait ne pas les montrer");
  }
  const plan = historiqueRecherches(maintenant, louise.id);
  const imageDe = (p: PropositionPrevue) => (p.image === -1 ? galerie[0]! : images[p.image]!);
  const historique = await rangerRecherches(o, louise, plan, imageDe, "Historique de Louise");
  return { plan, historique, imageDe };
}

// ---------- Fil de Camille et publication de Louise ----------

async function filDeCamille(o: Outils, m: Membres, maintenant: Date): Promise<string[]> {
  const plan = publicationsFil(maintenant);
  const compteDe = (membre: Membre) => m[membre];
  const ids: string[] = new Array<string>(plan.length);
  // De la plus ancienne à la plus récente ; chacune datée aussitôt ses photos ajoutées (10 minutes au plus après la publication).
  for (let index = plan.length - 1; index >= 0; index -= 1) {
    const publication = plan[index]!;
    const [premiere, ...suivantes] = publication.photos;
    const champs: Record<string, string> = { type: "lifestyle", privacy: "public", ...(publication.legende ? { caption: publication.legende } : {}) };
    const { id } = await appel(o, m.camille, "POST", "/api/posts", formulaire(champs, await image(premiere!.texte, premiere!.fond)), `Publication ${plan.length - index} de Camille`, ID);
    for (const photo of suivantes) {
      await demande(o, m.camille, "POST", `/api/posts/${id}/media`, formulaire({}, await image(photo.texte, photo.fond)), "Photo du carrousel");
    }
    const commentaires: string[] = [];
    for (const commentaire of publication.commentaires) {
      const parent = commentaire.repondA === null ? {} : { parentId: commentaires[commentaire.repondA]! };
      const cree = await appel(o, compteDe(commentaire.auteur), "POST", `/api/posts/${id}/comments`, { body: commentaire.texte, ...parent }, "Commentaire", ID);
      commentaires.push(cree.id);
    }
    await dater(o, "posts", id, publication.date, "Date d'une publication");
    for (const [i, commentaire] of publication.commentaires.entries()) await dater(o, "comments", commentaires[i]!, commentaire.date, "Date d'un commentaire");
    ids[index] = id;
  }
  return ids;
}

/** Une publication de Louise, aimée et commentée par Camille et Inès (Activité de Louise). */
async function publicationDeLouise(o: Outils, m: Membres, maintenant: Date): Promise<void> {
  const { id } = await appel(o, m.louise, "POST", "/api/posts", formulaire({ type: "lifestyle", privacy: "public", caption: "Mes mocassins bordeaux ✦" }, await image("Mocassins", "#6B2A33")), "Publication de Louise", ID);
  await dater(o, "posts", id, new Date(maintenant.getTime() - 3 * 24 * 60 * MINUTE), "Date de la publication de Louise");
  for (const [qui, texte] of [[m.camille, "Ils sont parfaits !"], [m.ines, "Très jolis !"]] as const) {
    await demande(o, qui, "POST", `/api/posts/${id}/react`, undefined, `« J'aime » de ${qui.displayName}`);
    await demande(o, qui, "POST", `/api/posts/${id}/comments`, { body: texte }, `Commentaire de ${qui.displayName}`);
  }
}

// ---------- Envies, collection montrée aux amis, pièces envoyées, Mes achats ----------

async function enviesDeCamille(o: Outils, m: Membres, maintenant: Date): Promise<string> {
  const images = await Promise.all(ENVIES_CAMILLE.map(async (p, i) => deposer(o, `${m.camille.id}/complet-envie-${i + 1}.jpg`, await image(CATALOGUE[p.image]!.texte, CATALOGUE[p.image]!.fond))));
  const plan: RecherchePrevue[] = [{ date: new Date(maintenant.getTime() - 5 * 24 * 60 * MINUTE), propositions: [...ENVIES_CAMILLE], galerie: false }];
  const { propositionIds } = await rangerRecherches(o, m.camille, plan, (p) => images[ENVIES_CAMILLE.indexOf(p)]!, "Recherche de Camille");
  const envies: string[] = [];
  for (const [i, p] of ENVIES_CAMILLE.entries()) {
    const corps = { title: p.nom, imageUrl: images[i]!, productMatchId: propositionIds[0]![i]!, ...(p.prix === null ? {} : { priceMin: p.prix, currency: p.devise }) };
    envies.push((await appel(o, m.camille, "POST", "/api/wishlist", corps, `Envie « ${p.nom} » de Camille`, ID)).id);
  }
  const { id: collectionId } = await appel(o, m.camille, "POST", "/api/collections", { name: COLLECTION_AMIE.nom }, "Collection de Camille", ID);
  for (const index of COLLECTION_AMIE.envies) {
    await demande(o, m.camille, "PUT", `/api/wishlist/${envies[index]!}/collections`, { collectionIds: [collectionId] }, "Envie rangée dans la collection");
  }
  await demande(o, m.camille, "PATCH", `/api/collections/${collectionId}`, { visibility: "friends" }, "Collection montrée aux amis");
  // Pièces reçues par Louise : la première il y a deux jours, la seconde tout juste (« il y a 1 min » doit avancer, retour 70).
  const envois: string[] = [];
  for (const index of PIECES_ENVOYEES) {
    envois.push((await appel(o, m.camille, "POST", `/api/wishlist/${envies[index]!}/send`, { recipientId: m.louise.id }, "Pièce envoyée à Louise", ID)).id);
  }
  await dater(o, "piece_sends", envois[0]!, new Date(maintenant.getTime() - (2 * 24 + 3) * 60 * MINUTE), "Date d'une pièce reçue");
  return collectionId;
}

/** Deux envies de Louise gardées depuis ses résultats (noms de boutique longs, retour 55), et deux pièces de « Mes achats ». */
async function enviesEtAchatsDeLouise(o: Outils, louise: Compte, { plan, historique, imageDe }: HistoriqueDeLouise): Promise<void> {
  const gardees: [number, number][] = [[0, MOINS_CHER_GALERIE], [1, 0]];
  for (const [recherche, rang] of gardees) {
    const p = plan[recherche]!.propositions[rang]!;
    // Comme l'app : les liens du résultat (le serveur les relit dans la base).
    const corps = {
      title: p.nom,
      imageUrl: imageDe(p),
      productMatchId: historique.propositionIds[recherche]![rang]!,
      ...(p.prix === null ? {} : { priceMin: p.prix, currency: p.devise }),
    };
    await demande(o, louise, "POST", "/api/wishlist", corps, `Envie « ${p.nom} » de Louise`);
  }
  for (const [titre, categorie, texte, fond] of [
    ["Mocassins bordeaux", "shoes", "Mocassins", "#6B2A33"],
    ["Foulard en soie imprimé", "accessories", "Foulard", "#3E5C6B"],
  ] as const) {
    await demande(o, louise, "POST", "/api/vault", formulaire({ title: titre, category: categorie }, await image(texte, fond)), `« ${titre} » dans Mes achats`);
  }
}

// ---------- Conversation et invitation ----------

/** La conversation : le premier message par le serveur local (conversation
 * directe entre amies, comme dans l'app), daté au premier jour ; les autres
 * rangés avec leurs dates. La réponse citée et la carte de la publication à
 * part : sans la migration 0044, elles manquent seulement (avertissement) ;
 * toute autre erreur arrête l'outil (point 78 : « null value in column
 * shared_post » n'était qu'un avertissement, et ces deux messages n'étaient
 * jamais créés). */
async function conversation(o: Outils, m: Membres, publicationId: string, maintenant: Date): Promise<string> {
  const plan = messagesConversation(maintenant);
  const compteDe = (amie: Amie) => (amie === "louise" ? m.louise : m.camille);
  const autreQue = (amie: Amie) => (amie === "louise" ? m.camille : m.louise);
  const premier = plan[0]!;
  if (premier.texte === null || premier.repondA !== null || premier.publication) throw new Error("Le premier message doit être un simple texte.");
  const envoi = await appel(o, compteDe(premier.auteur), "POST", "/api/messages", { recipientId: autreQue(premier.auteur).id, text: premier.texte }, "Premier message", ENVOI);
  const conversationId = envoi.conversationId;
  const debut = premier.date.toISOString();
  verifier("Date du premier message", (await o.admin.from("messages").update({ created_at: debut }).eq("id", envoi.message.id)).error);
  verifier("Date de la conversation", (await o.admin.from("conversations").update({ last_message_at: debut }).eq("id", conversationId)).error);
  verifier("Date de la conversation", (await o.admin.from("conversation_participants").update({ last_message_at: debut }).eq("conversation_id", conversationId)).error);

  const ids = plan.map((_, i) => (i === 0 ? envoi.message.id : randomUUID()));
  const ligne = (i: number) => ({ id: ids[i]!, conversation_id: conversationId, sender_id: compteDe(plan[i]!.auteur).id, body: plan[i]!.texte, created_at: plan[i]!.date.toISOString() });
  const simples = plan.map((_, i) => i).filter((i) => i > 0 && plan[i]!.repondA === null && !plan[i]!.publication);
  // Du plus ancien au plus récent : la base tient l'aperçu et l'ordre de la liste à chaque message (messages_after_insert).
  for (let debutLot = 0; debutLot < simples.length; debutLot += 50) {
    await insererLot(o, "messages", simples.slice(debutLot, debutLot + 50).map(ligne), "Messages de la conversation");
  }
  // Chaque ligne porte les trois colonnes de 0044, avec sa vraie valeur (donnees-completes.ts, messagesSpeciaux).
  const speciaux = messagesSpeciaux(plan, ligne, ids, publicationId);
  memesColonnes(speciaux, "Réponse citée et carte de publication");
  const { error } = await o.admin.from("messages").insert(speciaux);
  if (error) {
    const absentes = colonnesAbsentes(error, COLONNES_0044);
    if (absentes.length === 0) throw new Error(`Réponse citée et carte de publication impossibles : ${error.message}`);
    log(`  ⚠ réponse citée et carte de publication non rangées (migration 0044 absente : ${absentes.join(", ")})`);
  }

  // Camille a tout lu (« Vu » sous le dernier message de Louise) ; Louise a un message non lu (le dernier, de Camille).
  const dernierDeLouise = [...plan].reverse().find((message) => message.auteur === "louise")!;
  const lu = new Date().toISOString();
  verifier(
    "Lecture de Camille",
    (await o.admin.from("conversation_participants").update({ unread: false, last_read_at: lu }).eq("conversation_id", conversationId).eq("user_id", m.camille.id)).error
  );
  verifier(
    "Lecture de Louise",
    (await o.admin
      .from("conversation_participants")
      .update({ unread: plan.at(-1)!.auteur === "camille", last_read_at: dernierDeLouise.date.toISOString() })
      .eq("conversation_id", conversationId)
      .eq("user_id", m.louise.id)).error
  );
  return conversationId;
}

/** Inès écrit à Louise sans être suivie par elle : une INVITATION (section « Invitations » de Messages). */
async function invitation(o: Outils, m: Membres): Promise<void> {
  await demande(o, m.ines, "POST", "/api/messages", { recipientId: m.louise.id, text: "Bonjour Louise ! J'adore vos trouvailles, on échange nos bonnes adresses ?" }, "Invitation d'Inès");
}

/** Activité de Louise : les deux notifications les plus récentes gardent leur date, les suivantes reculent (agesActivite). */
async function activite(o: Outils, louise: Compte): Promise<number> {
  const { data, error } = await o.admin.from("notifications").select("id").eq("user_id", louise.id).order("created_at", { ascending: false });
  verifier("Lecture de l'activité de Louise", error);
  const lignes = z.array(z.object({ id: z.guid() })).parse(data ?? []);
  const ages = agesActivite(lignes.length);
  const maintenant = Date.now();
  for (const [i, { id }] of lignes.entries()) {
    const age = ages[i];
    if (age === null || age === undefined) continue;
    await dater(o, "notifications", id, new Date(maintenant - age * MINUTE), "Date d'une notification");
  }
  return lignes.length;
}

// ---------- Ensemble ----------

export async function preparerComplet(o: Outils): Promise<DonneesCompletes> {
  // Double garde (lancerParcours l'a déjà faite) : jamais autre chose que spotto-dev-2.
  assertDevSupabaseUrl(process.env.SUPABASE_URL, "apps/backend/.env (SUPABASE_URL)");
  const supabaseUrl = process.env.SUPABASE_URL!;
  const maintenant = new Date();
  log("Jeu de données riche (preparer-complet) :");
  const m: Membres = {
    louise: await o.creerCompte("l", "Louise (test)"),
    camille: await o.creerCompte("c", "Camille (test)"),
    ines: await o.creerCompte("i", "Inès (test)"),
  };
  log("  profils et abonnements…");
  await profils(o, m);
  log("  historique de Louise (recherches, galerie, « Le moins cher »)…");
  const recherches = await historiqueDeLouise(o, m.louise, maintenant, supabaseUrl);
  log("  Fil de Camille (publications, carrousel, commentaires)…");
  const publications = await filDeCamille(o, m, maintenant);
  await publicationDeLouise(o, m, maintenant);
  log("  envies, collection montrée aux amis, pièces envoyées, Mes achats…");
  const collectionId = await enviesDeCamille(o, m, maintenant);
  await enviesEtAchatsDeLouise(o, m.louise, recherches);
  log("  conversation Louise ↔ Camille et invitation d'Inès…");
  const conversationId = await conversation(o, m, publications[PUBLICATION_CARROUSEL]!, maintenant);
  await invitation(o, m);
  const notifications = await activite(o, m.louise);
  const messages = messagesConversation(maintenant).length;
  log(
    `  prêt : ${recherches.plan.length} recherches, ${publications.length} publications de Camille, ${messages} messages, une invitation, ${notifications} notification(s) pour Louise`
  );
  return {
    ...m,
    conversationId,
    rechercheGalerieId: recherches.historique.rechercheIds[0]!,
    publicationCarrouselId: publications[PUBLICATION_CARROUSEL]!,
    collectionId,
  };
}
