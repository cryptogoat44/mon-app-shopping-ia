import { requireOptionalNativeModule } from "expo";

// iPhone : la page d'une boutique, dans l'écran Safari d'iOS, par notre module natif (modules/shop-browser). Le même écran
// que celui d'expo-web-browser ; en plus, l'adresse où la boutique a renvoyé la première page, donnée par Apple. Module
// absent (build d'avant, Expo Go) : null, et lib/merchant-links.ts ouvre la boutique par expo-web-browser, comme avant.

interface NativeShopBrowser {
  /** Se résout à la fermeture. `loaded` : la première page a fini de charger ; `redirectedTo` : où la boutique l'a renvoyée. */
  open: (url: string) => Promise<{ type: string; loaded?: boolean; redirectedTo?: string }>;
}

export const shopBrowser = requireOptionalNativeModule<NativeShopBrowser>("ShopBrowser");
