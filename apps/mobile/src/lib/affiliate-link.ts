// « Lien affilié » (lot garde-fous, point 20 de la feuille de route V1) : une
// seule règle, sur tous les écrans et dans les messages de partage. Un lien
// n'est affilié que s'il diffère du lien du marchand. Le serveur ne donne un
// autre lien que si l'affiliation est allumée, la boutique dans un programme
// et l'accord du membre donné (lib/affiliation/ côté serveur) : sinon, la
// mention n'apparaît nulle part. Fichier sans dépendance : testé par vitest.

export interface MerchantLinks {
  affiliateUrl: string | null;
  merchantUrl: string | null;
}

/** true quand le lien ouvert ou partagé est un vrai lien affilié (mention obligatoire). */
export function isAffiliateLink(links: MerchantLinks): boolean {
  return links.affiliateUrl !== null && links.affiliateUrl !== links.merchantUrl;
}

/** Le lien qui part hors de l'app (message, copie) : toujours celui de la boutique. Un lien affilié n'est donné qu'au
 * membre qui l'a accepté : l'envoyer à quelqu'un d'autre poserait à cette personne un suivi qu'elle n'a pas choisi, et
 * les réseaux demandent un clic fait dans l'app. `affiliate` : vrai seulement si aucun autre lien n'est connu (réponse
 * d'un ancien serveur) ; la mention l'accompagne alors. */
export function linkToShare(links: MerchantLinks): { url: string | null; affiliate: boolean } {
  return links.merchantUrl !== null ? { url: links.merchantUrl, affiliate: false } : { url: links.affiliateUrl, affiliate: links.affiliateUrl !== null };
}

/** Les formes de la mention visible (components/affiliate-mention.tsx) :
 * "none" (rien à l'écran), "inline" (à la suite d'un libellé), "plain" (le
 * texte seul, là où la place manque), "explain" (touchée, elle déplie ce
 * que signifie « lien affilié »). */
export type AffiliateMentionForm = "none" | "inline" | "plain" | "explain";

/** La mention anglaise est une phrase (« We may earn a commission if you buy ») : elle ne tient pas à la suite du nom de la
 * boutique, elle va sous lui. */
export function mentionBelowShop(mention: string): boolean {
  return mention.length > 20;
}

/** Ce que la mention affiche. Sans lien affilié : rien, quelle que soit la
 * forme demandée — `undefined` compris (réponse d'un ancien serveur). */
export function affiliateMentionForm(isAffiliate: boolean | undefined, options: { explain?: boolean; inline?: boolean } = {}): AffiliateMentionForm {
  if (isAffiliate !== true) return "none";
  if (options.inline) return "inline";
  return options.explain ? "explain" : "plain";
}
