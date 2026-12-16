import { ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { color } from "@/theme/tokens";
import { t } from "@/i18n";
import { ReceivedPieces, useReceivedPieces } from "@/components/received-pieces";
import { PushedHeader, useScrolledUnder } from "@/components/screen-header";
import { AppRefreshControl } from "@/components/refresh-control";
import { themedStyles } from "@/theme/themed-styles";

// Pièces reçues (lot 5, 5.C), ouvert depuis l'Activité (« … vous a envoyé
// une pièce »). Même liste que l'onglet « Reçues » des Envies.
// Charte d'homogénéité (16 décembre 2026, règles R11, R24, R32) : la barre commune des écrans poussés (« ‹ » de 44 pt,
// le titre en 16 pt demi-gras, le filet seulement quand la liste passe dessous), le geste de retour par le bord gauche
// (la pile), et « tirer pour rafraîchir ».
export default function ReceivedPiecesScreen() {
  const router = useRouter();
  const received = useReceivedPieces();
  const { scrolled, scrollProps } = useScrolledUnder();
  return (
    <SafeAreaView style={styles.screen}>
      <PushedHeader
        onBack={() => (router.canGoBack() ? router.back() : router.replace("/activite"))}
        title={t.received.title}
        backLabel={t.received.back}
        scrolled={scrolled}
      />
      <ScrollView {...scrollProps} refreshControl={<AppRefreshControl refreshing={received.refreshing} onRefresh={() => void received.refresh()} />}>
        <ReceivedPieces list={received} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
}));
