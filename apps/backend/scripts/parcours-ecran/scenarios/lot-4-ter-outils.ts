// Lot 4 ter — textes et outils du parcours du Spotter (site), partagés par
// les scénarios suivants (petit-lot, lot-5, démarrage du site…).
import type { Page } from "playwright-core";
import sharp from "sharp";
import { CONSENT_VERSIONS, SEARCH_FAILURE_MESSAGES, type MatchOrigin, type SearchComplement } from "@monapp/shared-types";
import type { Parcours, TestAccount } from "../boite-a-outils.js";
import { rgb, SEGMENTS } from "../../lib/videos-essai.js";
import type { Combo, Locale } from "./lot-3.js";
import { attendreBoutonActif, check, choisirFichier, controlerAffichage, ROUTE_LANCEMENT, visible } from "./spotter-outils.js";

const FR = {
  ajouterVideo: "Ajouter une vidéo",
  ajouterPhoto: "Ajouter une photo",
  question: "Que cherchez-vous ?",
  exemple: "ex. veste en daim marron, sac noir",
  description: "veste en daim marron",
  lancer: "Lancer",
  accord: "Analyse automatique de la vidéo",
  accepter: "Accepter",
  moiMeme: "Choisir l'image moi-même",
  attenteVideo: "Spotto repère la pièce…",
  attenteBoutiques: "Spotto parcourt les boutiques…",
  meilleure: "Meilleure proposition",
  pasLaBonne: "Ce n'est pas la bonne pièce ?",
  recadrer: "Recadrer",
  essayerDeux: "Essayer un autre moment (2 restants)",
  essayerUn: "Essayer un autre moment (1 restant)",
  echec: "La recherche n'a pas abouti",
  reessayer: "Réessayer",
  curseur: "Choisissez l'image",
  utiliser: "Utiliser cette image",
  ciblage: "Entourez la pièce",
  // Nom de l'image à entourer : sur le site, suivi de son état (« Zone analysée, Pièce pas encore entourée »).
  zone: "Zone analysée",
  // Lot entourer la pièce : plus de cadre à poignées ; la pièce s'entoure, ou ce bouton choisit l'image entière.
  touteImage: "Utiliser toute l'image",
  traceRefuse: "Faites un tour complet, un peu plus large que la pièce.",
  // Lot « premier essai » (textes de l'app depuis ce lot).
  rienTrouve: "Notre recherche visuelle n'a rien trouvé sur cette image.",
  rienTrouveConseil:
    "Relancer la même image donnerait le même résultat. Essayez plutôt d'entourer la pièce seule, de choisir un autre moment de la vidéo où elle se voit bien ou, pour une vidéo, de préciser vos mots.",
  // Retiré au petit lot (2026-10-25) : les scénarios vérifient qu'il n'apparaît plus.
  sansTexte: "Réessayer sans le texte",
  motsIA: "Ces mots aident l'IA à retrouver la pièce dans la vidéo.",
  votreVideo: "Votre vidéo",
  prixAVerifier: "Prix à vérifier chez le marchand",
  // Ancien libellé, remplacé le 2026-10-25 : les scénarios vérifient qu'il n'apparaît plus.
  ancienPrixSurSite: "prix affiché sur le site",
  aucunPrix: "Aucune de ces propositions n'affiche de prix.",
  aucunPrixTexte: "Ce sont des pièces qui ressemblent à la vôtre, trouvées par notre recherche visuelle. Elles ne sont pas forcément en vente : ouvrez-les pour vérifier, ou entourez la pièce autrement.",
  nonReperee: "Pièce non repérée",
  modifier: "Modifier la description",
  interrompue: "Analyse automatique interrompue",
  lienQuestion: "Vous avez un lien TikTok, Instagram ou Pinterest ?",
  lienTitre: "Une vidéo ne se lit pas depuis un lien",
  choisirImage: "Choisir l'image",
  desactivee: "Analyse automatique désactivée : vous choisirez l'image vous-même.",
  activer: "Activer l'analyse automatique",
  interrupteur: "Analyse automatique des vidéos par une IA",
  retire: "Désactivée : aucune image de vos vidéos n'est envoyée",
  nouvelleVersion: "Nouvelle version disponible.",
  recharger: "Recharger",
  tropLongue: "Cette vidéo dure 1:05",
  tropLourde: "Cette vidéo pèse 101 Mo",
  illisible: "Ce navigateur ne sait pas lire cette vidéo",
  etape: /Étape \d sur \d/,
  lienAncien: "Collez ou tapez un lien",
  fermer: "Fermer",
  // Petit lot 2 (2026-10-27) : les mots facultatifs d'une photo trient les propositions.
  champPhoto: "Quelle pièce ? (facultatif)",
  exemplePhoto: "ex. la veste en cuir noir",
  // Texte du 2026-11-05 (lot politique exacte, point 4.1 du document pour l'avocat).
  motsTri:
    "Vos mots servent seulement à trier les propositions : ils ne partent pas avec l'image vers la recherche. Ils ne sont envoyés à un moteur de recherche que si vous lancez vous-même une recherche avec vos mots.",
  // Lots « premier essai » et « entourer la pièce » : montré tant que la pièce n'est pas entourée, avec ou sans mots.
  conseilCadre: "Entourez la pièce seule, sans visage ni texte autour : Spotto la retrouvera plus facilement.",
  triees: "Triées selon vos mots",
  motsPhoto: "veste en cuir noir",
  identifier: "Lancer l'identification",
};
export type Textes = typeof FR;

export const TEXTES: Record<Locale, Textes> = {
  fr: FR,
  en: {
    ajouterVideo: "Add a video",
    ajouterPhoto: "Add a photo",
    question: "What are you looking for?",
    exemple: "e.g. brown suede jacket, black bag",
    description: "brown suede jacket",
    lancer: "Search",
    accord: "Automatic video analysis",
    accepter: "Accept",
    moiMeme: "Choose the frame myself",
    attenteVideo: "Spotto is finding the piece…",
    attenteBoutiques: "Spotto is browsing the boutiques…",
    meilleure: "Best suggestion",
    pasLaBonne: "Not the right piece?",
    recadrer: "Reframe",
    essayerDeux: "Try another moment (2 left)",
    essayerUn: "Try another moment (1 left)",
    echec: "The search didn't go through",
    reessayer: "Try again",
    curseur: "Choose the frame",
    utiliser: "Use this frame",
    ciblage: "Circle the piece",
    zone: "Area to analyze",
    touteImage: "Use the whole image",
    traceRefuse: "Draw a full loop, a little wider than the piece.",
    rienTrouve: "Our visual search didn't find anything in this image.",
    rienTrouveConseil:
      "Searching the same image again would give the same result. Instead, try circling the piece alone, picking another moment in the video where it's clearly visible or, for a video, describing it more precisely.",
    sansTexte: "Try again without the text",
    motsIA: "These words help the AI find the piece in the video.",
    votreVideo: "Your video",
    prixAVerifier: "Check the price with the retailer",
    ancienPrixSurSite: "price shown on the site",
    aucunPrix: "None of these suggestions show a price.",
    aucunPrixTexte: "These are pieces that look like yours, found by our visual search. They are not necessarily for sale: open them to check, or circle the piece differently.",
    nonReperee: "Piece not spotted",
    modifier: "Edit the description",
    interrompue: "Automatic analysis interrupted",
    lienQuestion: "Have a TikTok, Instagram or Pinterest link?",
    lienTitre: "A video can't be read from a link",
    choisirImage: "Choose the frame",
    desactivee: "Automatic analysis is off: you'll choose the frame yourself.",
    activer: "Turn on automatic analysis",
    interrupteur: "Automatic video analysis by an AI",
    retire: "Off: no frame from your videos is sent",
    nouvelleVersion: "A new version is available.",
    recharger: "Reload",
    tropLongue: "This video lasts 1:05",
    tropLourde: "This video is 101 MB",
    illisible: "This browser cannot read this video",
    etape: /Step \d of \d/,
    lienAncien: "Paste or type a link",
    fermer: "Close",
    champPhoto: "Which piece? (optional)",
    exemplePhoto: "e.g. the black leather jacket",
    motsTri:
      "Your words are only used to sort the suggestions: they aren't sent with the image to the search. They only go to a search engine if you start a search with your words yourself.",
    conseilCadre: "Circle the piece alone, with no faces or text around it: Spotto will find it more easily.",
    triees: "Sorted by your words",
    motsPhoto: "black leather jacket",
    identifier: "Identify the piece",
  },
};

/** Fonds des plans de la vidéo d'essai (de 4 à 8 s : « Veste » ; de 8 à 12 s : « Chaussures »). */
export const VESTE = rgb(SEGMENTS[1].fond);
export const CHAUSSURES = rgb(SEGMENTS[2].fond);

/** Une capture, avec contrôle de la langue et du thème (« nuit » : écran d'attente, sombre partout). */
export function capteur(p: Parcours, page: Page, combo: Combo, problemes: string[]) {
  return async (nom: string, fond: "theme" | "nuit" = "theme") => {
    await p.capture(page, `${combo.id}-${nom}`);
    await controlerAffichage(page, combo, nom, problemes, fond);
  };
}

/** Compte neuf (premier usage), statistiques acceptées pour les intercepter. */
export async function nouveauCompte(p: Parcours, libelle: string): Promise<TestAccount> {
  const compte = await p.createAccount(libelle.slice(0, 9), "Louise (test)", { settled: true });
  const ok = await p.api(compte, "POST", "/api/consents", { consents: [{ type: "analytics", version: CONSENT_VERSIONS.analytics, granted: true }] });
  check(ok.ok, "consentement « statistiques » du compte de test");
  return compte;
}

/** Ralentit une réponse du serveur local de 3 s, le temps de photographier une attente. */
export async function ralentir(page: Page, motif: string): Promise<void> {
  await page.route(motif, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await route.continue();
  });
}

// Noms neutres (anglais sans mot-clé de l'interface) : le contrôle de la langue
// de l'écran ne doit pas s'arrêter sur un nom de produit, qui vient du marchand.
const PIECES = [
  { nom: "Camel suede jacket", marchand: "Atelier Example", prix: 189, fond: "#8A5A3C" },
  { nom: "Suede bomber", marchand: "Maison Example", prix: 245, fond: "#6E4B32" },
  { nom: "Cropped suede jacket", marchand: "Example Store", prix: 159, fond: "#9C6B48" },
];

async function imagePiece(fond: string): Promise<string> {
  const jpeg = await sharp({ create: { width: 400, height: 500, channels: 3, background: fond } }).jpeg({ quality: 80 }).toBuffer();
  return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
}

/** Options de l'identification fabriquée. Voie C (lot c) : `origines` donne
 * l'origine de chaque proposition, dans l'ordre (« lens » par défaut, jamais
 * écrite, comme le serveur ; « shopping » : « Cette pièce dans d'autres
 * boutiques » ; « words » : « Résultats pour vos mots ») ; `complement` : le
 * complément renvoyé avec la recherche (issue, requête, invitation « Que
 * cherchez-vous ? »), pour que l'écran montre ses sections. */
export interface OptionsSimulation {
  videsAuDebut?: number;
  sansPrix?: boolean;
  triees?: boolean;
  origines?: readonly MatchOrigin[];
  complement?: SearchComplement;
}

/** Identification fabriquée dans le navigateur : la requête ne part jamais
 * vers le serveur, donc aucun crédit SerpApi. `videsAuDebut` : nombre de
 * premières recherches « rien trouvé » (Google Lens sans proposition) ;
 * `sansPrix` : propositions sans aucun prix (petit lot) ; `triees` : propositions
 * remontées par les mots d'une photo (petit lot 2). Comme le serveur, la réponse
 * ne renvoie jamais les mots (`_description` : ceux de l'essai). */
export async function simulerResultats(page: Page, _description: string, options: OptionsSimulation = {}): Promise<void> {
  const images = await Promise.all(PIECES.map((piece) => imagePiece(piece.fond)));
  let vides = options.videsAuDebut ?? 0;
  await page.route(ROUTE_LANCEMENT, async (route) => {
    const id = /\/api\/searches\/([^/]+)\/run/.exec(route.request().url())?.[1] ?? "recherche";
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const rien = vides > 0;
    if (rien) vides -= 1;
    const matches = rien ? [] : PIECES.map((piece, index) => ({
      id: `simulation-${index + 1}`,
      rank: index + 1,
      productName: piece.nom,
      brand: null,
      imageUrl: images[index],
      imageHdUrl: null,
      priceMin: options.sansPrix ? null : piece.prix,
      priceMax: options.sansPrix ? null : piece.prix,
      currency: options.sansPrix ? null : "EUR",
      merchantName: piece.marchand,
      merchantUrl: "https://example.com/piece",
      affiliateUrl: "https://example.com/piece",
      ...(options.origines?.[index] && options.origines[index] !== "lens" ? { origin: options.origines[index] } : {}),
    }));
    const recherche = {
      id,
      sourceUrl: null,
      sourcePlatform: "photo",
      method: "manual_screenshot",
      status: rien ? "failed" : "completed",
      errorMessage: rien ? SEARCH_FAILURE_MESSAGES.noMatch : null,
      query: null,
      createdAt: new Date().toISOString(),
      matches,
      ...(options.triees && !rien ? { sortedByWords: true } : {}),
      ...(options.complement ? { complement: options.complement } : {}),
    };
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(recherche) });
  });
}

/** Sous les résultats : aucune correction d'emblée, seulement le lien discret,
 * juste sous la meilleure proposition et visible sans défilement (décision du fondateur). */
export async function controlerResultatsSobres(page: Page, T: Textes): Promise<void> {
  const lien = visible(page, T.pasLaBonne);
  await lien.waitFor({ timeout: 15_000 });
  const [boite, titre] = await Promise.all([lien.boundingBox(), visible(page, T.meilleure).boundingBox()]);
  const hauteur = page.viewportSize()?.height ?? 0;
  const bas = boite ? Math.round(boite.y + boite.height) : -1;
  check(boite !== null && titre !== null && boite.y > titre.y && bas <= hauteur, `« ${T.pasLaBonne} » sous la proposition, visible sans défilement (bas du lien ${bas} px, écran ${hauteur} px)`);
  for (const correction of [T.recadrer, T.moiMeme, T.essayerDeux, T.essayerUn]) {
    check((await visible(page, correction).count()) === 0, `« ${correction} » n'est pas proposé d'emblée`);
  }
}

/** Le champ est prêt à la saisie dès l'ouverture : la personne tape sans le toucher. */
export async function champPret(page: Page, T: Textes): Promise<void> {
  await page.waitForFunction(`document.activeElement?.getAttribute("placeholder") === ${JSON.stringify(T.exemple)}`, undefined, { timeout: 10_000 });
}

/** Ferme la feuille des corrections (fond assombri, dernier « Fermer » de la page) :
 * seul le lien discret reste. */
export async function fermerFeuille(page: Page, T: Textes): Promise<void> {
  await page.getByRole("button", { name: T.fermer, exact: true }).last().click();
  const lien = visible(page, T.pasLaBonne);
  for (let essai = 0; essai < 50 && (await lien.count()) !== 1; essai += 1) await page.waitForTimeout(100);
  check((await lien.count()) === 1, "feuille des corrections refermée");
}

/** Depuis Spotter : photo choisie → « Utiliser toute l'image » (la zone importe peu ici : « Lancer » attend
 * une zone depuis le lot entourer la pièce) → « Lancer », champ de mots facultatif laissé vide. */
export async function lancerPhoto(p: Parcours, page: Page, T: Textes, fichier: string): Promise<void> {
  await page.goto(`${p.siteUrl}/`);
  await choisirFichier(page, T.ajouterPhoto, fichier);
  await page.getByRole("heading", { name: T.ciblage, exact: true }).filter({ visible: true }).waitFor({ timeout: 30_000 });
  await page.getByRole("button", { name: T.touteImage, exact: true }).filter({ visible: true }).click();
  await attendreBoutonActif(page, T.lancer);
  await page.getByRole("button", { name: T.lancer, exact: true }).filter({ visible: true }).click();
}

/** Aucun champ de saisie visible (petit lot : « Recadrer », vidéo sans l'IA). */
export async function aucunChamp(page: Page): Promise<boolean> {
  return (await page.getByRole("textbox").filter({ visible: true }).count()) === 0;
}

/** Photo (petit lot 2) : un seul champ, « Quelle pièce ? (facultatif) », vide, avec son exemple. */
export async function champPhotoVide(page: Page, T: Textes): Promise<boolean> {
  if ((await page.getByRole("textbox").filter({ visible: true }).count()) !== 1) return false;
  const champ = page.getByRole("textbox", { name: T.champPhoto, exact: true }).filter({ visible: true });
  return (await champ.count()) === 1 && (await champ.inputValue()) === "" && (await champ.getAttribute("placeholder")) === T.exemplePhoto;
}

/** L'image à entourer (lot entourer la pièce) : ce qui prend la souris, l'image et une petite
 * marge ; son nom commence par « Zone analysée » (suivi de son état sur le site). */
export async function surfaceTrace(page: Page, T: Textes): Promise<{ x: number; y: number; width: number; height: number }> {
  const surface = page.getByRole("img", { name: T.zone }).filter({ visible: true });
  await surface.waitFor({ timeout: 15_000 });
  await surface.scrollIntoViewIfNeeded();
  const boite = await surface.boundingBox();
  check(boite !== null, "image à entourer affichée");
  return boite;
}

/** Entoure le milieu de la photo à la souris, d'un tour fermé (un peu plus d'un tiers de l'image en largeur et en hauteur). */
export async function entourerPiece(page: Page, T: Textes): Promise<void> {
  const boite = await surfaceTrace(page, T);
  const point = (angle: number) => ({ x: boite.x + boite.width * (0.5 + 0.18 * Math.cos(angle)), y: boite.y + boite.height * (0.5 + 0.18 * Math.sin(angle)) });
  await page.mouse.move(point(0).x, point(0).y);
  await page.mouse.down();
  for (let pas = 1; pas <= 36; pas += 1) await page.mouse.move(point((pas / 36) * 2 * Math.PI).x, point((pas / 36) * 2 * Math.PI).y);
  await page.mouse.up();
}

/** Un trait droit à la souris, sur l'image : il n'entoure rien, il n'est pas retenu. */
export async function tracerTrait(page: Page, T: Textes): Promise<void> {
  const boite = await surfaceTrace(page, T);
  await page.mouse.move(boite.x + boite.width * 0.3, boite.y + boite.height * 0.7);
  await page.mouse.down();
  await page.mouse.move(boite.x + boite.width * 0.7, boite.y + boite.height * 0.3, { steps: 12 });
  await page.mouse.up();
}

/** Zone envoyée à l'identification (corps de la requête « run »). */
export function zoneEnvoyee(lancement: string): { x: number; y: number; width: number; height: number } | null {
  const trouve = /\{"x":([\d.]+),"y":([\d.]+),"width":([\d.]+),"height":([\d.]+)\}/.exec(lancement);
  return trouve ? { x: Number(trouve[1]), y: Number(trouve[2]), width: Number(trouve[3]), height: Number(trouve[4]) } : null;
}

/** Vidéo choisie → mots tapés (le champ est déjà prêt) → « Lancer ». */
export async function lancerVideo(page: Page, T: Textes, mots: string, video: string, choisir: (page: Page, texte: string, fichier: string) => Promise<void>): Promise<void> {
  await choisir(page, T.ajouterVideo, video);
  await page.getByRole("heading", { name: T.question, exact: true }).filter({ visible: true }).waitFor({ timeout: 30_000 });
  await champPret(page, T);
  await page.keyboard.type(mots);
  await page.getByRole("button", { name: T.lancer, exact: true }).filter({ visible: true }).click();
}
