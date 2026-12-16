import { useState } from "react";
import { View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { color, radius, space } from "@/theme/tokens";
import { SearchIcon } from "@/components/icons";
import { themedStyles } from "@/theme/themed-styles";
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
        <View style={styles.field}>
          <SearchIcon size={18} tint={color.acierSurPlinthe} strokeWidth={1.6} />
          <ProfileSearchInput search={search} />
        </View>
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
  // Croquis 15 : la ligne du champ, 16 pt de marge, « Annuler » à droite.
  header: { flexDirection: "row", alignItems: "center", gap: space.xs, paddingHorizontal: space.md, paddingTop: space.sm, paddingBottom: space.sm },
  // Le champ arrondi (12) de 40 pt sur la plinthe, comme celui du Fil.
  field: {
    flex: 1,
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    backgroundColor: color.plinthe,
    borderRadius: radius.field,
    borderCurve: "continuous",
    paddingLeft: 12,
    paddingRight: space.sm,
  },
}));
