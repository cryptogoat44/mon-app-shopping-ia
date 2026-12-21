import { ActivityIndicator, Platform, RefreshControl, View, type RefreshControlProps, type StyleProp, type ViewStyle } from "react-native";
import { color, size } from "@/theme/tokens";
import { t } from "@/i18n";
import { loadingAccessibility } from "@/components/skeleton";
import { themedStyles } from "@/theme/themed-styles";

// Tirer pour rafraîchir (charte d'homogénéité, règle R24 ; décision du fondateur du 16 décembre 2026) : chaque liste
// chargée depuis le serveur a le geste d'iOS, et sa roue a la couleur du thème (l'encre, ivoire en sombre), jamais le
// gris d'iOS qui disparaît sur le fond sombre. Les couleurs ne se passent pas : elles viennent d'ici.
// `<ScrollView refreshControl={<AppRefreshControl refreshing={refreshing} onRefresh={refresh} />}>`.
//
// UN SEUL indicateur de chargement (retours du fondateur sur le build 11, point 9, 16 décembre 2026 au soir : celui de
// Spotter, « au-dessus des textes, qui finit en spirale, très stylé », voulu PARTOUT à l'identique ; avant, le Fil
// avait une roue différente au milieu du contenu) :
// - le premier chargement d'un écran (Fil, Activité, Messages, une conversation, le Profil, le profil d'un ami, les
//   listes de membres, les publications enregistrées) : la liste est déjà posée, vide, et SA roue de « tirer pour rafraîchir » tourne en haut,
//   au-dessus des textes (`loading`) ; quand le contenu arrive, iOS la referme et le contenu remonte, comme après un
//   geste. Dans la liste, `FirstLoadPlaceholder` : rien à voir sur l'iPhone (la roue est au-dessus), « Chargement… »
//   pour VoiceOver ; sur le site (pas de geste, pas de roue native), la même petite roue, en haut ;
// - la suite d'une liste qui arrive en bas, ou une partie d'écran qui se charge sous un contenu déjà là (les Envies sous
//   le profil, l'étagère d'un ami, la suite de l'historique) : `LoadingIndicator`, la même roue (celle d'iOS, à l'encre,
//   de la taille de celle du geste), en haut de cette partie ; tirer la roue native ici pousserait tout le profil ;
// - plus de silhouettes grises ni d'autre roue (autre taille, autre couleur) dans ces écrans (tests/charte-chargement).

/** La roue du geste, et celle du premier chargement : la liste tourne déjà (`loading`) avant qu'on la tire. */
export function AppRefreshControl({
  loading = false,
  refreshing,
  ...props
}: Omit<RefreshControlProps, "tintColor" | "colors" | "progressBackgroundColor" | "titleColor"> & {
  /** Premier chargement : la roue tourne en haut de la liste, au-dessus des textes, sans qu'on la tire. */
  loading?: boolean;
}) {
  return <RefreshControl {...props} refreshing={refreshing || loading} tintColor={color.encre} titleColor={color.acier} colors={[color.encre]} progressBackgroundColor={color.surface} />;
}

/** La même roue, posée à sa place : la suite d'une liste (en bas), une partie d'écran qui se charge sous un contenu déjà
 * là (en haut de cette partie, au-dessus de ce qui va venir). Celle d'iOS, à l'encre du thème, de la taille de celle du
 * geste ; jamais une autre taille ni une autre couleur. VoiceOver : un seul élément « Chargement… », occupé. */
export function LoadingIndicator({ style, label }: { style?: StyleProp<ViewStyle>; label?: string }) {
  return (
    <View style={style} {...loadingAccessibility(label ?? t.common.loading)}>
      <ActivityIndicator color={color.encre} />
    </View>
  );
}

/** Dans une liste qui se charge pour la première fois (sa roue tourne en haut, `AppRefreshControl loading`) : un seul
 * élément « Chargement… », occupé, pour VoiceOver, rien à voir sur l'iPhone ; sur le site, où la liste n'a pas de roue
 * native, la même petite roue, en haut de la liste. `label` : un chargement plus précis. */
export function FirstLoadPlaceholder({ label, style }: { label?: string; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.placeholder, style]} {...loadingAccessibility(label)} testID="premier-chargement">
      {Platform.OS === "web" ? <ActivityIndicator color={color.encre} /> : null}
    </View>
  );
}

const styles = themedStyles(() => ({
  // La place d'un élément que VoiceOver peut atteindre (44 pt), sans rien dessiner sur l'iPhone.
  placeholder: { minHeight: size.touchTarget, alignItems: "center", justifyContent: "center" },
}));
