// Un achat d'abonnement signé par Apple : ce qu'il dit, et son inscription
// dans la base (subscription_apply, migration 0063). Le même achat arrive par
// deux chemins : l'app, juste après le paiement (routes/membership.ts), et les
// messages de l'App Store (notifications.ts).
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import marque from "@monapp/shared-types/marque.json" with { type: "json" };
import { ABONNEMENTS } from "../../listes/abonnements.js";
import { APPLE_DATE, AppleDataError, readSignedData } from "./signedData.js";

/** L'app à qui l'achat appartient : la même ligne que l'app elle-même (app.json). */
export const APPLE_BUNDLE_ID: string = marque.identifiantApple;
const SUBSCRIPTION_TYPE = "Auto-Renewable Subscription";
const APPLE_NUMBER = z.string().regex(/^\d{1,40}$/);

export const APPLE_ENVIRONMENT = z.enum(["Production", "Sandbox"]);

const TRANSACTION = z.object({
  bundleId: z.string(),
  environment: z.string(),
  type: z.string(),
  productId: z.string(),
  transactionId: APPLE_NUMBER,
  originalTransactionId: APPLE_NUMBER,
  purchaseDate: APPLE_DATE,
  expiresDate: APPLE_DATE.nullish(),
  signedDate: APPLE_DATE,
  revocationDate: APPLE_DATE.nullish(),
  isUpgraded: z.boolean().nullish(),
  appAccountToken: z.guid().nullish(),
});

export interface ApplePurchase {
  formula: "video" | "miroir";
  productId: string;
  environment: z.infer<typeof APPLE_ENVIRONMENT>;
  transactionId: string;
  /** Le même du premier achat à la fin : c'est lui qui désigne l'abonnement. */
  originalTransactionId: string;
  purchasedAt: Date;
  expiresAt: Date;
  /** Remboursé, ou retiré par Apple. */
  revokedAt: Date | null;
  signedAt: Date;
  /** Remplacé en cours de mois par une formule plus haute : un autre achat a pris la suite. */
  upgraded: boolean;
  /** Le compte Spotto connecté au moment de l'achat, écrit par l'app dans l'achat (appAccountToken). */
  ownerId: string | null;
}

/** L'achat d'un de nos abonnements, vérifié ; sinon AppleDataError. */
export function readPurchase(signed: string, trustedRoot?: string): ApplePurchase {
  const parsed = TRANSACTION.safeParse(readSignedData(signed, trustedRoot));
  if (!parsed.success) throw new AppleDataError("content");
  const transaction = parsed.data;
  if (transaction.bundleId !== APPLE_BUNDLE_ID) throw new AppleDataError("other_app");
  const environment = APPLE_ENVIRONMENT.safeParse(transaction.environment);
  if (!environment.success) throw new AppleDataError("environment");
  const formula = formulaOfProduct(transaction.productId);
  if (!formula || transaction.type !== SUBSCRIPTION_TYPE) throw new AppleDataError("product");
  if (!transaction.expiresDate || transaction.expiresDate <= transaction.purchaseDate) throw new AppleDataError("content");
  return {
    formula,
    productId: transaction.productId,
    environment: environment.data,
    transactionId: transaction.transactionId,
    originalTransactionId: transaction.originalTransactionId,
    purchasedAt: transaction.purchaseDate,
    expiresAt: transaction.expiresDate,
    revokedAt: transaction.revocationDate ?? null,
    signedAt: transaction.signedDate,
    upgraded: transaction.isUpgraded === true,
    ownerId: transaction.appAccountToken?.toLowerCase() ?? null,
  };
}

/** La formule d'un produit en vente (ou qui l'a été) ; null : pas à nous. */
export function formulaOfProduct(productId: string | null | undefined): "video" | "miroir" | null {
  return ABONNEMENTS.find((product) => product.produit === productId)?.formule ?? null;
}

/** Ce qu'Apple dit du renouvellement, signé à part de l'achat. */
export interface AppleRenewal {
  willRenew: boolean;
  /** La formule qu'il ouvrira : une autre quand le membre en a choisi une plus basse ; null : aucun renouvellement, ou produit inconnu. */
  formula: "video" | "miroir" | null;
}

const APPLY_RESULT = z.enum(["applied", "stale", "other_member", "unknown"]);
export type ApplyResult = z.infer<typeof APPLY_RESULT>;

/** Inscrit l'achat. `userId` null : au membre qui a déjà cet abonnement.
 * `renewal` null : l'achat seul ne le dit pas. Lève une erreur si la base
 * ne répond pas : rien n'est alors tenu pour fait. */
export async function applyPurchase(
  fastify: Pick<FastifyInstance, "supabaseAdmin" | "log">,
  userId: string | null,
  purchase: ApplePurchase,
  renewal: AppleRenewal | null
): Promise<ApplyResult> {
  const { data, error } = await fastify.supabaseAdmin.rpc("subscription_apply", {
    p_user_id: userId,
    p_original_transaction_id: purchase.originalTransactionId,
    p_transaction_id: purchase.transactionId,
    p_product_id: purchase.productId,
    p_entitlement: purchase.formula,
    p_period_started_at: purchase.purchasedAt.toISOString(),
    p_expires_at: purchase.expiresAt.toISOString(),
    p_revoked_at: purchase.revokedAt?.toISOString() ?? null,
    p_will_renew: renewal?.willRenew ?? null,
    p_renews_as: renewal?.formula ?? null,
    p_environment: purchase.environment,
    p_signed_at: purchase.signedAt.toISOString(),
    // Payé par un autre compte : il n'existe plus (la route l'a vérifié). La base
    // ne reprend alors jamais l'abonnement à un compte vivant.
    p_from_deleted: userId !== null && purchase.ownerId !== null && purchase.ownerId !== userId.toLowerCase(),
  });
  const result = APPLY_RESULT.safeParse(data);
  if (error || !result.success) {
    fastify.log.error({ code: error?.code ?? null }, "Abonnement Apple : inscription impossible");
    throw new Error("Abonnement Apple non inscrit");
  }
  return result.data;
}
