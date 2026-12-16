import { View } from "react-native";
import { useRouter } from "expo-router";
import { t } from "@/i18n";
import { ActionMenu } from "@/components/action-menu";
import { PublishDisk } from "@/components/tab-bar";
import { requestSpotterEntryFocus } from "@/lib/spotter-entry-focus";
import type { MenuAction } from "@/lib/native-menus";
import { themedStyles } from "@/theme/themed-styles";

// Le « + » de la barre du bas (décision du fondateur du 16 décembre 2026, analyse « premier lancement » : le plus gros
// bouton de l'app publiait une photo, là où un nouveau membre cherchait à spotter) : un toucher ouvre un menu natif de
// l'iPhone, accroché au « + » (components/action-menu.tsx : le menu de SwiftUI sur l'iPhone ; ailleurs, site compris,
// la feuille commune avec les mêmes lignes) :
// - « Spotter une pièce » : l'onglet Spotter, son champ du lien prêt à recevoir un lien (lib/spotter-entry-focus.ts) ;
// - « Publier une photo » : la publication d'aujourd'hui, par-dessus (post-item/new) ;
// - « Ajouter à Mes achats » : l'ajout d'une pièce achetée (vault-item/new ; « Vault » devient « Mes achats »).
// Le même « + » sur la barre des onglets et sur celle des résultats (components/result-tab-bar.tsx) ; le disque reste
// celui du logo (PublishDisk). Il prend la place d'un bouton d'onglet : même part de la barre, centré.

/** `onSpot` : ouvrir l'onglet Spotter (depuis les onglets : y aller ; depuis les résultats : les fermer d'abord). */
export function PlusMenuButton({ onSpot, testID }: { onSpot: () => void; testID?: string }) {
  const router = useRouter();
  const actions: MenuAction[] = [
    {
      key: "spot",
      label: t.tabs.plusMenu.spot,
      systemImage: "magnifyingglass",
      onPress: () => {
        requestSpotterEntryFocus();
        onSpot();
      },
    },
    { key: "publish", label: t.tabs.plusMenu.publishPhoto, systemImage: "photo.on.rectangle", onPress: () => router.push("/post-item/new") },
    { key: "purchase", label: t.tabs.plusMenu.addPurchase, systemImage: "bag", onPress: () => router.push("/vault-item/new") },
  ];
  return (
    <View style={styles.slot}>
      <ActionMenu label={t.tabs.plusMenu.label} actions={actions} testID={testID}>
        <PublishDisk />
      </ActionMenu>
    </View>
  );
}

const styles = themedStyles(() => ({
  // La part d'un bouton d'onglet (components/tab-bar.tsx, `item`) : toute la hauteur de la pilule, centré.
  slot: { flex: 1, alignItems: "center", justifyContent: "center" },
}));
