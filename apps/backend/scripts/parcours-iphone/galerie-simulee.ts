// Galerie simulée (commande « preparer-complet », retour 64 : les points du
// carrousel de photos sous la grande image du résultat). La galerie d'une
// pièce n'est rangée dans AUCUNE colonne : quand l'app ouvre un résultat,
// GET /api/product-matches/:id/photos fait lire au serveur la page publique
// de la boutique (lib/merchantGallery.ts, interrupteur
// MERCHANT_GALLERY_ENABLED). Les boutiques du jeu de données étant fictives,
// cette simulation, chargée SEULEMENT dans le serveur LOCAL de l'outil
// (« tsx --import galerie-simulee-serveur.ts », comme la simulation de
// SerpApi), sert elle-même les pages d'example.com (pageBoutique,
// donnees-completes.ts) : aucune page réelle n'est lue, aucun appel payant.
// Tout le reste (garde-fous d'adresse, lecture de la page, choix des
// photos, garde-fou d'hôte) reste le code du serveur, inchangé : la page de
// la galerie liste des photos déposées sur notre stockage (spotto-dev-2),
// acceptées parce que la grande image du résultat est sur le même hôte.
//
// Ce fichier ne remplace rien quand on l'importe (le test le vérifie sans
// réseau) : installerGalerieSimulee() le fait, appelée par
// galerie-simulee-serveur.ts dans le serveur local.
import https from "node:https";
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import type { ClientRequest, IncomingMessage } from "node:http";
import { HOTE_BOUTIQUES, pageBoutique } from "./donnees-completes.js";

/** Ligne écrite par le serveur local quand la simulation est en place : l'outil l'attend, sinon il s'arrête. */
export const MARQUE_GALERIE_SIMULEE = "[simulation galerie] active — pages d'example.com servies sur place, aucune page réelle lue";
/** Module à charger dans le serveur local (« tsx --import »). */
export const FICHIER_GALERIE_SIMULEE = fileURLToPath(new URL("./galerie-simulee-serveur.ts", import.meta.url));

/** Une adresse d'example.com (avec ou sans « www. ») : servie par la simulation. */
export function estBoutiqueSimulee(adresse: URL): boolean {
  const hote = adresse.hostname.toLowerCase();
  return hote === HOTE_BOUTIQUES || hote === `www.${HOTE_BOUTIQUES}`;
}

/** L'adresse demandée à https.request : une adresse (URL ou texte), ou des options. */
function adresseDemandee(premier: unknown): URL | null {
  if (premier instanceof URL) return premier;
  if (typeof premier === "string") {
    try {
      return new URL(premier);
    } catch {
      return null;
    }
  }
  if (premier && typeof premier === "object") {
    const options = premier as { hostname?: unknown; host?: unknown; path?: unknown };
    const hote = typeof options.hostname === "string" ? options.hostname : typeof options.host === "string" ? options.host : null;
    if (!hote) return null;
    try {
      return new URL(`https://${hote}${typeof options.path === "string" ? options.path : "/"}`);
    } catch {
      return null;
    }
  }
  return null;
}

/** La réponse servie : la page HTML (200), comme une boutique qui répond. */
function reponseSimulee(adresse: URL, supabaseUrl: string | undefined): IncomingMessage {
  const page = Buffer.from(pageBoutique(adresse, supabaseUrl), "utf8");
  const flux = Readable.from([page], { objectMode: false });
  return Object.assign(flux, {
    statusCode: 200,
    headers: { "content-type": "text/html; charset=utf-8", "content-length": String(page.length) },
  }) as unknown as IncomingMessage;
}

/** Une requête qui ne part nulle part : « end » rend la page simulée. */
function requeteSimulee(adresse: URL, supabaseUrl: string | undefined, rappel: ((reponse: IncomingMessage) => void) | undefined): ClientRequest {
  const requete = new EventEmitter() as EventEmitter & { end: () => void; destroy: () => void; setTimeout: () => void };
  requete.end = () => {
    setImmediate(() => {
      const reponse = reponseSimulee(adresse, supabaseUrl);
      requete.emit("response", reponse);
      rappel?.(reponse);
    });
  };
  requete.destroy = () => {};
  requete.setTimeout = () => {};
  return requete as unknown as ClientRequest;
}

type Requete = typeof https.request;

/** Remplace https.request pour example.com seulement (toute autre adresse part
 * comme avant) ; rend la fonction qui remet l'original. `supabaseUrl` est lu
 * à chaque page (le serveur charge son .env après ce module). */
export function installerGalerieSimulee(supabaseUrl: () => string | undefined = () => process.env.SUPABASE_URL): () => void {
  const module = https as unknown as { request: Requete };
  const originale = module.request;
  const simulee = ((...args: unknown[]) => {
    const adresse = adresseDemandee(args[0]);
    if (!adresse || !estBoutiqueSimulee(adresse)) return (originale as (...a: unknown[]) => ClientRequest)(...args);
    const rappel = args.find((arg): arg is (reponse: IncomingMessage) => void => typeof arg === "function");
    return requeteSimulee(adresse, supabaseUrl(), rappel);
  }) as Requete;
  module.request = simulee;
  return () => {
    if (module.request === simulee) module.request = originale;
  };
}
