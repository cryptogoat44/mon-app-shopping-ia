// Garde des tests (1er janvier 2027) : aucun test n'ouvre la page d'une vraie
// boutique. Depuis que le contrôle des liens est allumé par défaut
// (RESULT_LINK_CHECK_ENABLED), un essai qui range « https://www.zalando.fr/2 »
// allait vraiment lire cette page sur les machines de GitHub ; elle n'existe
// pas, l'offre ne comptait plus, et le résultat de l'essai dépendait du réseau.
// Toute lecture d'une page ou d'une photo publique passe par la résolution du
// nom (lib/publicImage.ts) : c'est là qu'on refuse, avant tout envoi. Le serveur
// fait alors ce qu'il fait devant une boutique injoignable : rien ne change.
// Chargé avant chaque fichier de tests (vitest.config.ts, setupFiles). Un test
// qui pose son propre faux de node:dns/promises passe devant ; la base de
// développement et la machine elle-même restent joignables.
import type { LookupAddress, LookupAllOptions } from "node:dns";
import { vi } from "vitest";

function allowedHost(hostname: string): boolean {
  if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1") return true;
  try {
    return hostname === new URL(process.env.SUPABASE_URL ?? "").hostname;
  } catch {
    return false;
  }
}

vi.mock("node:dns/promises", async (importOriginal) => {
  const original = await importOriginal<typeof import("node:dns/promises")>();
  const lookup = async (hostname: string, options: LookupAllOptions): Promise<LookupAddress[]> => {
    if (!allowedHost(hostname)) throw new Error(`Visite refusée pendant les tests (${hostname}) : remplacez-la par un faux.`);
    return original.lookup(hostname, options);
  };
  return { ...original, lookup, default: { ...original, lookup } };
});
