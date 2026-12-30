import { useRouter } from "expo-router";
import { SettingsRow } from "@/components/settings-rows";
import { formulesText } from "@/i18n/formules";
import { formulasShown } from "@/lib/month-searches";
import { storeAvailable } from "@/lib/store-purchase";
import { useMembership } from "@/lib/use-membership";

/** Réglages, « Vos achats » : « Ma formule », ou « Mon abonnement » pour un abonné. Rien tant que le serveur n'a pas les formules,
 * qu'aucune n'est en vente, ou que l'app ne sait pas acheter (le site) : la même règle que le compteur de Spotter. */
export function MyFormulaRow() {
  const router = useRouter();
  const status = useMembership();
  if (!formulasShown(status, storeAvailable())) return null;
  const { mine } = formulesText;
  return <SettingsRow title={status.formula === "gratuit" ? mine.free : mine.subscribed} onPress={() => router.push("/ma-formule")} testID="reglages-ma-formule" />;
}
