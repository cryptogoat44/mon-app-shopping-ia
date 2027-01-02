// La tranche d'âge qu'Apple donne à l'app (lot « États-Unis », 30 décembre 2026 ; module expo-age-range). Certains États
// l'exigent à chaque ouverture (Texas, puis Californie) : c'est Apple qui dit si la loi s'applique au compte Apple du membre.
// Règles :
//  - rien n'est demandé là où l'âge minimum n'est pas relevé, ni là où la loi ne l'exige pas ;
//  - sans réponse d'Apple (iPhone trop ancien, refus, panne), rien ne bloque : la déclaration d'âge de l'inscription reste ;
//  - la réponse vit en mémoire, le temps que l'app est ouverte : ni gardée, ni envoyée au serveur, ni à personne.
// Aucun import de React Native ni du module ici : fichier lu par vitest (use-age-signal.ts le branche).
import { MINIMUM_AGE } from "@monapp/shared-types";

/** « under » : sous l'âge minimum. « unknown » : Apple n'a rien dit, ou n'avait pas à le dire. */
export type AgeSignal = "under" | "old-enough" | "unknown";

/** Ce que l'app utilise du module (expo-age-range 57). */
export type AgeRangeModule = {
  getRequiredRegulatoryFeaturesAsync(): Promise<string[] | null>;
  isEligibleForAgeFeaturesAsync(): Promise<boolean | null>;
  requestAgeRangeAsync(options: { threshold1: number }): Promise<{ lowerBound: number | null }>;
  showSignificantUpdateAcknowledgmentAsync(description: string): Promise<void>;
};

/** Un changement important de l'app, à faire reconnaître là où la loi l'exige. `id` : nouveau à chaque changement. */
export type SignificantChange = { id: string; description: string };
export type SeenChanges = { get(): Promise<string | null>; set(id: string): Promise<void> };

/** Avant iOS 26.2, Apple ne dit pas si la loi s'applique : on ne demande rien. */
export function supportsAgeSignal(os: string, version: string | number): boolean {
  if (os !== "ios") return false;
  const [major = Number.NaN, minor = 0] = String(version).split(".").map((part) => Number.parseInt(part, 10));
  return major > 26 || (major === 26 && minor >= 2);
}

/** Les obligations du compte Apple : la liste d'iOS 26.4, sinon le oui ou non d'iOS 26.2. */
async function obligations(module: AgeRangeModule): Promise<{ age: boolean; change: boolean }> {
  const features = await module.getRequiredRegulatoryFeaturesAsync().catch(() => null);
  if (features !== null) return { age: features.includes("declaredAgeRangeRequired"), change: features.includes("significantAppChangeRequiresAdultNotification") };
  return { age: (await module.isEligibleForAgeFeaturesAsync()) === true, change: false };
}

/** Ne rejette jamais. `load` : le module, chargé seulement quand l'âge minimum du pays est relevé. */
export async function readAgeSignal(input: {
  load: () => Promise<AgeRangeModule>;
  minimumAge: number;
  change: SignificantChange | null;
  seen: SeenChanges;
}): Promise<AgeSignal> {
  if (input.minimumAge <= MINIMUM_AGE) return "unknown";
  try {
    const module = await input.load();
    const required = await obligations(module);
    let signal: AgeSignal = "unknown";
    if (required.age) {
      const { lowerBound } = await module.requestAgeRangeAsync({ threshold1: input.minimumAge });
      // La règle d'Apple : sans limite basse, la personne est sous le plus petit âge demandé.
      signal = lowerBound === null || lowerBound < input.minimumAge ? "under" : "old-enough";
    }
    if (required.change && signal !== "under" && input.change && (await input.seen.get()) !== input.change.id) {
      await module.showSignificantUpdateAcknowledgmentAsync(input.change.description).then(() => input.seen.set(input.change!.id)).catch(() => {});
    }
    return signal;
  } catch {
    // Refus de la personne, compte Apple absent, module absent d'un ancien build, panne d'Apple.
    return "unknown";
  }
}
