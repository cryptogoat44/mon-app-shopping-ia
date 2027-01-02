// Choix du fournisseur de la vidéo et du direct par TRYON_LIVE_PROVIDER
// (lib/tryon/liveConfig.ts). En changer : son fichier ici, son nom dans
// LIVE_PROVIDER_NAMES, sa ligne ci-dessous ; les routes ne changent pas.
import type { LiveTryonProvider } from "../live.js";
import type { LiveConfig, LiveProviderName } from "../liveConfig.js";
import { DecartProvider } from "./decart.js";
import { MockLiveProvider } from "./liveMock.js";

const FACTORIES: Record<LiveProviderName, (config: LiveConfig) => LiveTryonProvider> = {
  mock: () => new MockLiveProvider(),
  decart: (config) => {
    // Garanti par la vérification des réglages (clé obligatoire avec « decart »).
    if (!config.apiKey) throw new Error("Clé Decart absente : réglages non vérifiés");
    return new DecartProvider({ apiKey: config.apiKey });
  },
};

/** Le fournisseur choisi par des réglages vérifiés (état « ready »). */
export function createLiveProvider(config: LiveConfig): LiveTryonProvider {
  return FACTORIES[config.provider](config);
}
