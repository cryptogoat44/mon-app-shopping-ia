// Site : rien ne s'achète ici (un abonnement passe par l'App Store, donc par l'app iPhone) et expo-iap n'y est jamais chargé.
// Version app iPhone : store-purchase.ts.
import { Linking } from "react-native";
import { APPLE_REFUND_URL, APPLE_SUBSCRIPTIONS_URL } from "./apple-links";
import type { PurchaseOutcome, StorePrices } from "@/lib/purchase-flow";

export const storeAvailable = (): boolean => false;
export const loadPrices = async (_productIds: readonly string[]): Promise<StorePrices | null> => null;
export const buyFormula = async (_productId: string): Promise<PurchaseOutcome> => ({ kind: "failed" });
export const restorePurchases = async (): Promise<PurchaseOutcome> => ({ kind: "failed" });
export const startPurchases = (_member: string): (() => void) => () => {};
export const retryPurchases = async (): Promise<void> => {};
export const purchaseWaiting = (): boolean => false;
export const onPurchaseWaiting = (_listener: () => void): (() => void) => () => {};
export const readStoreCountry = async (): Promise<string | null> => null;

export async function manageSubscription(): Promise<void> {
  await Linking.openURL(APPLE_SUBSCRIPTIONS_URL).catch(() => undefined);
}

export async function withdrawFromContract(): Promise<void> {
  await Linking.openURL(APPLE_REFUND_URL).catch(() => undefined);
}
