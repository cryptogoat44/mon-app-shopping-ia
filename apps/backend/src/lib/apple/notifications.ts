// Messages de l'App Store (App Store Server Notifications, version 2) : Apple
// prévient le serveur à chaque renouvellement, résiliation, échec de paiement
// ou remboursement, même quand l'app est fermée. Sans réponse 200, Apple
// renvoie le message plusieurs fois, sur quelques jours :
// - un message n'est noté (apple_notifications) qu'une fois appliqué ; base en
//   panne : erreur, et Apple le renverra ;
// - le même message reçu deux fois ne compte qu'une fois ;
// - l'ordre d'arrivée n'est pas garanti : pour chaque transaction, la base
//   compare les dates de signature et garde le plus récent (subscription_apply) ;
//   un message sur une période n'en touche jamais une autre.
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import { z } from "zod";
import { APPLE_BUNDLE_ID, APPLE_ENVIRONMENT, applyPurchase, formulaOfProduct, readPurchase, type ApplePurchase, type AppleRenewal } from "./purchases.js";
import { APPLE_DATE, AppleDataError, readSignedData } from "./signedData.js";

/** Les messages qui changent un abonnement. Tous se lisent de la même façon :
 * l'achat joint dit l'état du moment. Les autres sont reçus et ignorés. */
const SUBSCRIPTION_EVENTS: ReadonlySet<string> = new Set([
  "SUBSCRIBED",
  "DID_RENEW",
  "DID_CHANGE_RENEWAL_PREF",
  "DID_CHANGE_RENEWAL_STATUS",
  "DID_FAIL_TO_RENEW",
  "EXPIRED",
  "GRACE_PERIOD_EXPIRED",
  "REFUND",
  "REVOKE",
  "REFUND_REVERSED",
  // Offre utilisée, ou durée prolongée par Apple : la période change aussi.
  "OFFER_REDEEMED",
  "RENEWAL_EXTENDED",
]);
const ENDED: ReadonlySet<string> = new Set(["EXPIRED", "GRACE_PERIOD_EXPIRED"]);
const WITHDRAWN: ReadonlySet<string> = new Set(["REFUND", "REVOKE"]);

const NOTIFICATION = z.object({
  notificationType: z.string().min(1).max(80),
  subtype: z.string().max(80).nullish(),
  notificationUUID: z.guid(),
  signedDate: APPLE_DATE,
  data: z
    .object({
      bundleId: z.string(),
      environment: z.string(),
      signedTransactionInfo: z.string().nullish(),
      signedRenewalInfo: z.string().nullish(),
    })
    .nullish(),
});
type Notification = z.infer<typeof NOTIFICATION>;

const RENEWAL = z.object({
  originalTransactionId: z.string(),
  // 1 : se renouvellera ; 0 : résilié, l'abonnement court jusqu'à sa fin.
  autoRenewStatus: z.union([z.literal(0), z.literal(1)]).nullish(),
  // Le produit du prochain renouvellement : un autre après une baisse de formule.
  autoRenewProductId: z.string().nullish(),
  gracePeriodExpiresDate: APPLE_DATE.nullish(),
});

/** L'achat du message, avec ce que le message ajoute : délai de grâce, remboursement. */
function purchaseOf(event: Notification, signedTransaction: string, trustedRoot?: string): { purchase: ApplePurchase; renewal: AppleRenewal | null } {
  const type = event.notificationType;
  const purchase = readPurchase(signedTransaction, trustedRoot);
  let renewal: z.infer<typeof RENEWAL> | null = null;
  if (event.data?.signedRenewalInfo) {
    const parsed = RENEWAL.safeParse(readSignedData(event.data.signedRenewalInfo, trustedRoot));
    if (!parsed.success || parsed.data.originalTransactionId !== purchase.originalTransactionId) throw new AppleDataError("content");
    renewal = parsed.data;
  }
  // Paiement refusé, délai de grâce accordé (réglage d'App Store Connect) :
  // l'accès continue jusqu'à la fin de ce délai, sauf si Apple dit que c'est fini.
  const grace = ENDED.has(type) ? null : renewal?.gracePeriodExpiresDate;
  if (grace && grace > purchase.expiresAt) purchase.expiresAt = grace;
  // Remboursement ou retrait : parfois sans sa date (partage familial), celle du
  // message suffit. Remboursement annulé : une date restée là ne compte plus.
  if (WITHDRAWN.has(type)) purchase.revokedAt ??= event.signedDate;
  if (type === "REFUND_REVERSED") purchase.revokedAt = null;
  if (renewal?.autoRenewStatus == null) return { purchase, renewal: null };
  // Résilié : Apple nomme encore le produit, qui n'ouvrira pourtant rien.
  const willRenew = renewal.autoRenewStatus === 1;
  return { purchase, renewal: { willRenew, formula: willRenew ? formulaOfProduct(renewal.autoRenewProductId) : null } };
}

export interface NotificationOptions {
  /** Les achats d'essai d'Apple comptent-ils (SUBSCRIPTIONS_SANDBOX_ENABLED) ? */
  sandbox: boolean;
  /** Tests seulement : la racine admise à la place de celle d'Apple. */
  trustedRoot?: string;
}

/** Traite un message de l'App Store. Refusé : AppleDataError. Base en panne :
 * toute autre erreur, et rien n'est noté. */
export async function handleAppleNotification(
  fastify: Pick<FastifyInstance, "supabaseAdmin" | "log">,
  log: Pick<FastifyBaseLogger, "info" | "warn">,
  signedPayload: string,
  options: NotificationOptions
): Promise<"applied" | "ignored"> {
  const parsed = NOTIFICATION.safeParse(readSignedData(signedPayload, options.trustedRoot));
  if (!parsed.success) throw new AppleDataError("content");
  const event = parsed.data;
  const type = event.notificationType;
  if (event.data && event.data.bundleId !== APPLE_BUNDLE_ID) throw new AppleDataError("other_app");
  const ignored = (why: string): "ignored" => {
    log.info({ kind: type, why }, "Message de l'App Store reçu, sans effet");
    return "ignored";
  };
  if (type === "TEST") return ignored("test");
  if (!SUBSCRIPTION_EVENTS.has(type) || !event.data?.signedTransactionInfo) return ignored("other_kind");
  const environment = APPLE_ENVIRONMENT.safeParse(event.data.environment);
  if (!environment.success || (environment.data === "Sandbox" && !options.sandbox)) return ignored("environment");

  const id = event.notificationUUID.toLowerCase();
  const notifications = () => fastify.supabaseAdmin.from("apple_notifications");
  const known = await notifications().select("notification_id").eq("notification_id", id).maybeSingle();
  if (known.error) throw new Error("Messages de l'App Store illisibles");
  if (known.data !== null) return ignored("already_applied");

  let read: ReturnType<typeof purchaseOf>;
  try {
    read = purchaseOf(event, event.data.signedTransactionInfo, options.trustedRoot);
  } catch (error) {
    if (!(error instanceof AppleDataError) || error.reason !== "product") throw error;
    // Produit absent de listes/abonnements.ts : le renvoyer n'y changerait rien.
    log.warn({ kind: type }, "Message de l'App Store sur un produit inconnu (listes/abonnements.ts)");
    return "ignored";
  }
  const { purchase, renewal } = read;
  if (purchase.environment !== environment.data) throw new AppleDataError("environment");
  if (purchase.upgraded) return ignored("upgraded");

  // D'abord le compte écrit dans l'achat : il est servi même si l'app n'a
  // jamais pu présenter l'achat. L'abonnement déjà présenté par un autre
  // compte reste à ce compte, sauf repris après une vraie interruption. Compte
  // supprimé depuis : la base le voit, et le message va à qui a repris
  // l'abonnement ; personne : ignoré, le nouveau compte présentera l'achat.
  let result = await applyPurchase(fastify, purchase.ownerId, purchase, renewal);
  if (result === "other_member") result = await applyPurchase(fastify, null, purchase, renewal);
  if (result === "unknown") return ignored("unknown_subscription");

  const kind = [type, event.subtype].filter(Boolean).join(".").slice(0, 80);
  const noted = await notifications().upsert({ notification_id: id, kind, signed_at: event.signedDate.toISOString() }, { onConflict: "notification_id" });
  if (noted.error) throw new Error("Message de l'App Store non noté");
  return "applied";
}
