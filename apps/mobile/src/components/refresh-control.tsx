import { RefreshControl, type RefreshControlProps } from "react-native";
import { color } from "@/theme/tokens";

// Tirer pour rafraîchir (charte d'homogénéité, règle R24 ; décision du fondateur du 16 décembre 2026) : chaque liste
// chargée depuis le serveur a le geste d'iOS, et sa roue a la couleur du thème (l'encre, ivoire en sombre), jamais le
// gris d'iOS qui disparaît sur le fond sombre. Les couleurs ne se passent pas : elles viennent d'ici.
// `<ScrollView refreshControl={<AppRefreshControl refreshing={refreshing} onRefresh={refresh} />}>`.
export function AppRefreshControl(props: Omit<RefreshControlProps, "tintColor" | "colors" | "progressBackgroundColor" | "titleColor">) {
  return <RefreshControl {...props} tintColor={color.encre} titleColor={color.acier} colors={[color.encre]} progressBackgroundColor={color.surface} />;
}
