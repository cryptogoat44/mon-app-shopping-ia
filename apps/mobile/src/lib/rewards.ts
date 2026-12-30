// Les liens affiliés : la question « Ouvrir avec un lien affilié » (texte de
// l'avocat, 30 décembre 2026), et la récompense d'un achat signalé par une
// boutique partenaire, qui a son interrupteur à part sur le serveur, éteint.
// Ici, tout sauf l'écran (components/reward-question.tsx) :
// - ce que dit le serveur, demandé une fois par compte et jamais attendu par
//   une boutique : sans réponse, sans affiliation (404) ou sans boutique
//   partenaire, rien ne change ;
// - quand poser la question : devant une boutique de `askFor` (le serveur dit
//   aussi son réseau, que la question nomme), au plus une fois
//   par session. Quand la reposer après un refus est l'affaire du serveur ;
// - où la poser : dans la fenêtre du dessus (une par feuille ou cabine d'où
//   une boutique s'ouvre), la seule d'où l'iPhone peut en montrer une autre ;
// - le lien à ouvrir après « Accepter et ouvrir », en 1,5 s au plus, sinon le lien direct.
// Testé par tests/recompenses.test.ts.
import type { AffiliationStatus, MembershipStatus } from "@monapp/shared-types";
import { memberSees } from "./formulas";
import { membership } from "./membership";
import { isNetworkError } from "./network-error";
import { withTimeout } from "./retry";
import { fetchRewardLink, fetchRewardsStatus, recordRewardChoice } from "./rewards-api";
import { createStatusLoader } from "./status-loading";
import { tryonStatus } from "./tryon-status";

/** L'accord et le lien, ensemble : au-delà, la boutique s'ouvre par son lien direct. */
export const REWARD_LINK_TIMEOUT_MS = 1_500;
/** iPhone : la fenêtre de la question n'est pas arrivée (une autre se fermait) : la boutique s'ouvre sans elle. */
export const QUESTION_SHOWN_TIMEOUT_MS = 1_500;

/** Un magasin de valeur minimal : lire, écrire, prévenir. */
function box<T>(first: T) {
  let value = first;
  const listeners = new Set<() => void>();
  return {
    get: (): T => value,
    set(next: T): void {
      if (value === next) return;
      value = next;
      for (const listener of listeners) listener();
    },
    on(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

// ——— Ce que dit le serveur ———

const status = box<AffiliationStatus | null>(null);
export const rewards = status.get;
export const onRewards = status.on;

/** La question a été posée, ou un choix fait, depuis l'ouverture de l'app : plus de question avant la prochaine. */
let settled = false;
/** Augmente au changement de compte : un choix parti pour le compte d'avant ne s'affiche pas au suivant. */
let account = 0;

async function load(): Promise<AffiliationStatus | null> {
  let next: AffiliationStatus | null = null;
  try {
    next = await fetchRewardsStatus();
  } catch (e) {
    // Hors ligne : l'état connu reste, redemandé plus tard.
    if (isNetworkError(e)) throw e;
  }
  status.set(next);
  return next;
}

const loader = createStatusLoader({ rewards: load }, () => {
  account += 1;
  settled = false;
  status.set(null);
  rewarded.set(new Set());
});

/** Demandé une fois par compte, quel que soit l'écran ouvert en premier. */
export function ensureRewards(userId: string | null | undefined): Promise<void> {
  return loader.ensure(userId);
}

/** Enregistre un choix (la question, ou l'interrupteur de Réglages). Rejette si le serveur ne l'a pas pris : l'état
 * affiché ne change alors pas, et la question attend la prochaine ouverture de l'app. */
export async function chooseRewards(granted: boolean): Promise<void> {
  settled = true;
  const from = account;
  await recordRewardChoice(granted);
  // Refusé : plus de boutique à demander, comme le dirait le serveur ; rien n'est alors promis ailleurs (rewardPromise).
  if (from === account) status.set({ askFor: granted ? (rewards()?.askFor ?? []) : [], networks: rewards()?.networks ?? [], granted });
}

// ——— Ce que gagne le membre ———

export interface RewardGain {
  searches: number;
  photos: number;
}

/** null : aucune récompense annoncée (affiliation ou récompense éteinte, serveur sans formules) ; rien n'en parle alors. Les essais
 * photo ne comptent que si l'essayage est allumé (`photos` non null). */
export function rewardGain(from: MembershipStatus | null): RewardGain | null {
  if (!from?.purchaseBonus) return null;
  const { searches } = from.purchaseBonus;
  const photos = from.photos ? from.purchaseBonus.photos : 0;
  return searches > 0 || photos > 0 ? { searches, photos } : null;
}

/** Ce qu'un achat rapportera vraiment à ce membre, pour l'annoncer (la limite, « Ma formule », la cabine) : il a accepté, ou une
 * boutique partenaire peut encore le lui demander. Refusé, aucune boutique partenaire, pas encore lu : null, rien n'est promis. */
export function rewardPromise(from: MembershipStatus | null, affiliation: AffiliationStatus | null): RewardGain | null {
  return affiliation && (affiliation.granted || affiliation.askFor.length > 0) ? rewardGain(from) : null;
}

/** Une récompense vraiment donnée (la réponse du serveur à un achat signalé), telle que ce membre la voit. null : rien à annoncer. */
export function givenGain(from: MembershipStatus | null, bonus: { searches: number; photos: number } | null): RewardGain | null {
  return from && bonus ? rewardGain({ ...from, purchaseBonus: bonus }) : null;
}

/** Les achats peuvent-ils être signalés par les boutiques ? Le membre a accepté, ou une boutique partenaire peut encore le lui
 * demander. Affiliation éteinte ou pas encore lue : non, tout reste comme avant. */
export function purchasesCanBeReported(): boolean {
  const known = rewards();
  return known !== null && (known.granted || known.askFor.length > 0);
}

/** Les mots d'une récompense (i18n `rewards`) : jamais un essai photo quand il n'y en a pas. */
export interface RewardWords {
  both: (searches: number, photos: number) => string;
  searches: (count: number) => string;
  photos: (count: number) => string;
}
export function rewardText({ searches, photos }: RewardGain, words: RewardWords): string {
  if (searches > 0 && photos > 0) return words.both(searches, photos);
  if (photos > 0) return words.photos(photos);
  return words.searches(searches);
}

// ——— Un lien devenu affilié après « Activer » ———

/** Les boutiques ouvertes par le lien du membre juste après « Activer » : la pièce affichée porte encore son lien direct,
 * la mention doit pourtant s'écrire à côté tout de suite (components/affiliate-mention.tsx), sans attendre une relecture. */
const rewarded = box<ReadonlySet<string>>(new Set());
export const rewardedShops = rewarded.get;
export const onRewardedShops = rewarded.on;
export function affiliateNow(shops: ReadonlySet<string>, isAffiliate: boolean | undefined, url: string | null | undefined): boolean {
  return isAffiliate === true || (url != null && shops.has(url));
}

// ——— La question ———

/** Le réseau de cette boutique, ou null : pas une boutique partenaire. `site` : sans « www. », sous-domaines compris
 * (« exemple.fr » vaut pour « www.exemple.fr » et « m.exemple.fr ») ; le plus précis l'emporte, comme sur le serveur. */
export function partnerNetwork(url: string, shops: AffiliationStatus["askFor"]): string | null {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return null;
  }
  const mine = shops.filter(({ site }) => host === site || host.endsWith(`.${site}`));
  return mine.sort((a, b) => b.site.length - a.site.length)[0]?.network ?? null;
}

/** L'ouverture d'une boutique, retenue le temps de la question. */
export interface ShopOpening {
  /** Le lien direct, celui que le membre a touché. */
  url: string;
  /** La pièce ouverte (sa proposition) ; null quand elle n'est pas connue. */
  matchId: string | null;
  /** Ouvre la boutique par ce lien. Site : à appeler dans le geste même, sinon le navigateur bloque la fenêtre. */
  open: (url: string) => void;
  /** L'écran a été quitté avant la réponse : rien ne s'ouvre. */
  cancel: () => void;
}
export interface RewardQuestion extends ShopOpening {
  /** Le réseau par lequel passera le lien, écrit dans la question. */
  network: string;
  /** La récompense, si le serveur en annonce une ; la question se pose aussi sans. */
  gain: RewardGain | null;
  /** La place où elle s'affiche. */
  host: object;
}

const question = box<RewardQuestion | null>(null);
export const rewardQuestion = question.get;
export const onRewardQuestion = question.on;

/** Les places où la question peut s'afficher ; la dernière montée est celle du dessus. */
const hosts: object[] = [];
export function mountRewardHost(host: object): () => void {
  hosts.push(host);
  return () => {
    hosts.splice(hosts.indexOf(host), 1);
  };
}

/** Pose la question devant cette boutique et rend true ; false : à ouvrir tout de suite, comme toujours. */
export function askBeforeShop(opening: ShopOpening): boolean {
  const host = hosts[hosts.length - 1];
  const known = rewards();
  const network = known && !known.granted ? partnerNetwork(opening.url, known.askFor) : null;
  if (settled || !host || !network) return false;
  settled = true;
  question.set({ ...opening, network, gain: rewardGain(memberSees(membership(), tryonStatus())), host });
  return true;
}

/** La question est retirée de l'écran (répondue, ou jamais montrée). */
export function endRewardQuestion(asked: RewardQuestion): void {
  if (question.get() === asked) question.set(null);
}

/** iPhone, après « Accepter et ouvrir » : l'accord d'abord, puis le lien de ce membre. L'accord n'est jamais abandonné en route : il
 * vaut pour les achats suivants même si cette boutique s'ouvre par son lien direct. */
export async function rewardedLink(url: string, matchId: string | null): Promise<string> {
  try {
    const link = await withTimeout(REWARD_LINK_TIMEOUT_MS, async (signal) => {
      await chooseRewards(true);
      return signal.aborted ? null : fetchRewardLink(url, matchId, signal);
    });
    if (link && link !== url) rewarded.set(new Set(rewarded.get()).add(url));
    return link ?? url;
  } catch {
    return url;
  }
}
