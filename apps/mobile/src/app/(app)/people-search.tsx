import { useState } from "react";
import { View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { color, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";
import { HEADER_HEIGHT } from "@/components/screen-header";
import { ProfileSearchCancel, ProfileSearchInput, ProfileSearchPanel, useProfileSearch } from "@/components/profile-search";

// L'écran « Rechercher un profil » (liens, Fil vide, Activité vide, listes de membres vides).
// Charte d'homogénéité (16 décembre 2026, règle R5 ; croquis 15 « Rechercher un profil, sur place », validé par le
// fondateur le 14 décembre 2026) : la même recherche que celle du Fil (components/profile-search.tsx), ouverte
// d'emblée : le champ arrondi en haut de l'écran, « Annuler » à sa droite (qui revient en arrière), puis les résultats,
// « Récents » et les comptes à découvrir. Un seul moteur (lib/use-people-search.ts), les mêmes lignes, le même menu
// « ••• » (Signaler, Bloquer), le même bouton d'abonnement. Le clavier s'ouvre à l'arrivée : on vient ici pour écrire.
export default function PeopleSearchScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const search = useProfileSearch({ openAtStart: true });
  // Le haut de la liste : le bas de la ligne du champ.
  const [panelTop, setPanelTop] = useState(0);
  // Comptes bloqués depuis cet écran : retirés aussi des comptes à découvrir et des récents.
  const [blockedIds, setBlockedIds] = useState<string[]>([]);

  function goBack() {
    if (router.canGoBack()) router.back();
    else router.replace("/feed");
  }

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      <View style={styles.header}>
        <ProfileSearchInput search={search} />
        <ProfileSearchCancel search={search} onCancel={goBack} />
      </View>
      <View onLayout={(event) => setPanelTop(event.nativeEvent.layout.y)} />
      <ProfileSearchPanel
        search={search}
        top={panelTop}
        bottomSpace={insets.bottom + space.xl}
        hiddenIds={blockedIds}
        onBlocked={(blockedId) => setBlockedIds((prev) => [...prev, blockedId])}
        onCancel={goBack}
      />
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  // Croquis 15 : la ligne du champ, 20 pt de marge, « Annuler » à droite. Version 6 : la même hauteur que la recherche du
  // Fil ; la liste ne passe plus sur le contour du champ.
  header: { flexDirection: "row", alignItems: "center", gap: space.cell, paddingHorizontal: space.page, paddingTop: space.sm, minHeight: HEADER_HEIGHT + space.sm },
}));
