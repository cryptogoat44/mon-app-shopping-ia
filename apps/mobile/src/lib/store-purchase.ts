// L'App Store, sur l'iPhone. Le SEUL fichier qui connaît expo-iap : le reste de l'app lit ce qui est écrit ici. Ce qu'on fait d'un
// achat est décidé par lib/purchase-flow.ts. Le site a le sien (store-purchase.web.ts) : il ne vend rien.
// - expo-iap n'est chargé qu'à la première utilisation, et seulement si le build a son module natif : un build qui ne l'a pas (celui
//   d'avant) n'a pas de boutique, et rien d'autre ne change.
// - Un achat part avec le numéro du membre (appAccountToken) : Apple le garde signé dedans, et le serveur le vérifie.
// - Aucun journal : le jeton signé d'un achat ne s'écrit nulle part.
import { Linking, Platform } from "react-native";
import { requireOptionalNativeModule } from "expo";
import type { Purchase, PurchaseIOS } from "expo-iap";
import { APPLE_REFUND_URL, APPLE_SUBSCRIPTIONS_URL } from "./apple-links";
import { afterForeignScreen } from "./foreign-screen";
import { membership, refreshMembership, renewalUnknownAfterPurchase } from "./membership";
import { sendApplePurchase } from "./membership-api";
import { createPurchaseFlow, type StorePort, type StorePurchase } from "./purchase-flow";

type Iap = typeof import("expo-iap");

/** Trois parties : ce qui n'a pas cette forme n'est pas un achat signé (expo-iap met alors le numéro de l'achat à la place). */
const SIGNED = /^[\w-]+\.[\w-]+\.[\w-]+$/;

let available: boolean | null = null;

/** Ce build sait-il acheter ? iPhone, avec le module natif. */
export function storeAvailable(): boolean {
  available ??= Platform.OS === "ios" && requireOptionalNativeModule("ExpoIap") !== null;
  return available;
}

function readPurchase(purchase: Purchase): StorePurchase {
  const ios = purchase as PurchaseIOS;
  const signed = ios.purchaseToken ?? "";
  return {
    id: ios.id,
    productId: ios.productId,
    signed: SIGNED.test(signed) ? signed : null,
    // iOS l'écrit en capitales.
    owner: ios.appAccountToken?.toLowerCase() || null,
    willRenew: ios.renewalInfoIOS?.willAutoRenew ?? null,
    source: purchase,
  };
}

function portOf(iap: Iap): StorePort {
  return {
    async products(ids) {
      const found = (await iap.fetchProducts({ skus: [...ids], type: "subs" })) ?? [];
      return found.map((product) => ({ productId: product.id, price: product.displayPrice }));
    },
    async request(productId, owner) {
      const bought = await afterForeignScreen(iap.requestPurchase({ request: { apple: { sku: productId, appAccountToken: owner } }, type: "subs" }));
      const purchase = Array.isArray(bought) ? bought[0] : bought;
      return purchase ? readPurchase(purchase) : null;
    },
    unfinished: async () => (await iap.getPendingTransactionsIOS()).map(readPurchase),
    owned: async () => (await iap.getAvailablePurchases({ onlyIncludeActiveItemsIOS: true })).map(readPurchase),
    sync: () => afterForeignScreen(iap.restorePurchases()),
    finish: (purchase) => iap.finishTransaction({ purchase: purchase.source as Purchase, isConsumable: false }),
    listen(onPurchase) {
      const subscription = iap.purchaseUpdatedListener((purchase) => onPurchase(readPurchase(purchase)));
      return () => subscription.remove();
    },
  };
}

let connection: Promise<StorePort> | null = null;

/** La boutique, ouverte une fois ; un échec est redemandé la fois d'après. */
function connect(): Promise<StorePort> {
  connection ??= (async () => {
    if (!storeAvailable()) throw new Error("store_unavailable");
    const iap = await import("expo-iap");
    await iap.initConnection();
    return portOf(iap);
  })().catch((error: unknown) => {
    connection = null;
    throw error;
  });
  return connection;
}

const flow = createPurchaseFlow({
  store: connect,
  send: sendApplePurchase,
  refresh: refreshMembership,
  known: membership,
  onBought: renewalUnknownAfterPurchase,
  pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
});

export const loadPrices = flow.prices;
export const buyFormula = flow.buy;
export const restorePurchases = flow.restore;
export const startPurchases = flow.start;
export const retryPurchases = flow.retry;
export const purchaseWaiting = flow.waiting;
export const onPurchaseWaiting = flow.onWaiting;

/** Le pays de l'App Store du membre, sans connexion ni compte Apple demandé ; null : pas de boutique, ou pas de réponse. */
export async function readStoreCountry(): Promise<string | null> {
  if (!storeAvailable()) return null;
  try {
    const iap = await import("expo-iap");
    return await iap.getStorefront();
  } catch {
    return null;
  }
}

/** « Gérer ou résilier » : la feuille d'Apple dans l'app, sinon la page de l'App Store. */
export async function manageSubscription(): Promise<void> {
  if (storeAvailable()) {
    try {
      const iap = await import("expo-iap");
      await connect();
      await afterForeignScreen(iap.deepLinkToSubscriptions());
      return;
    } catch {
      // Feuille refusée : la page de l'App Store.
    }
  }
  await Linking.openURL(APPLE_SUBSCRIPTIONS_URL).catch(() => undefined);
}

/** « Renoncer au contrat (14 jours) » : la page d'Apple qui reçoit la demande de remboursement. */
export async function withdrawFromContract(): Promise<void> {
  await Linking.openURL(APPLE_REFUND_URL).catch(() => undefined);
}
