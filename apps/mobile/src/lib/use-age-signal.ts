// La tranche d'âge d'Apple, demandée une fois à chaque ouverture (lib/age-signal.ts), quand l'écran est prêt : une fenêtre
// d'iOS peut paraître. Vrai : la personne est sous l'âge minimum de son pays, l'app s'arrête à l'explication.
import { useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { MINIMUM_AGE } from "@monapp/shared-types";
import { getActiveLocale } from "@/i18n";
import { readAgeSignal, supportsAgeSignal, type SignificantChange } from "@/lib/age-signal";
import { SIGNIFICANT_CHANGE } from "@/lib/significant-change";
import { useCountryRules } from "@/lib/use-app-country";

const SEEN_KEY = "spotto.changement-important";
const seen = { get: () => AsyncStorage.getItem(SEEN_KEY), set: (id: string) => AsyncStorage.setItem(SEEN_KEY, id) };

function announcedChange(): SignificantChange | null {
  return SIGNIFICANT_CHANGE ? { id: SIGNIFICANT_CHANGE.id, description: SIGNIFICANT_CHANGE[getActiveLocale()] } : null;
}

export function useUnderMinimumAge(ready: boolean): boolean {
  const { minimumAge } = useCountryRules();
  const raised = minimumAge > MINIMUM_AGE;
  const asked = useRef(false);
  const [under, setUnder] = useState(false);
  useEffect(() => {
    if (!ready || !raised || asked.current || !supportsAgeSignal(Platform.OS, Platform.Version)) return;
    asked.current = true;
    void readAgeSignal({ load: () => import("expo-age-range"), minimumAge, change: announcedChange(), seen }).then((signal) => setUnder(signal === "under"));
  }, [ready, raised, minimumAge]);
  return under && raised;
}
