import { ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { t } from "@/i18n";
import { APP_NAME_DISPLAY } from "@/constants/brand";
import { EMPTY_ICON_SIZE, EMPTY_ICON_STROKE, EmptyState } from "@/components/empty-state";
import { SearchIcon } from "@/components/icons";
import { SiteHeader } from "@/components/site-header";
import { WebTitle } from "@/components/web-title";
import { color, size, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// La page introuvable (revue « site web » du 16 décembre 2026 ; croquis 38 « Page introuvable », validé par le
// fondateur le 16 décembre 2026 : « Aujourd'hui : une page de développeur noire, en anglais. Demain : le modèle d'écran
// vide (croquis 26), clair ou sombre, en français. »). Une adresse mal recopiée ou expirée, sur le site comme dans
// l'app (un lien qui ne mène nulle part) : le mot-symbole en haut, puis l'écran vide commun (R16) : l'icône fine de la
// recherche, le titre, une phrase, UNE action, encadrée, vers l'accueil. Le titre de l'onglet le dit aussi.
// Sert aussi pour /_sitemap (app/_sitemap.tsx) : la liste de tous les écrans de l'app (dont ceux de développement et
// de modération) n'est plus publique.
export function NotFoundScreen() {
  const router = useRouter();
  return (
    <SafeAreaView style={styles.screen}>
      <WebTitle title={`${t.site.notFoundTab} — ${APP_NAME_DISPLAY}`} />
      <SiteHeader />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
        <EmptyState
          icon={<SearchIcon size={EMPTY_ICON_SIZE} tint={color.acier} strokeWidth={EMPTY_ICON_STROKE} />}
          title={t.site.notFoundTitle}
          message={t.site.notFoundBody}
          action={{ label: t.site.notFoundHome, onPress: () => router.replace("/") }}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  // Croquis 38 : l'écran vide au milieu de la page (un peu au-dessus), dans la colonne du site.
  content: { flexGrow: 1, justifyContent: "center", paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
}));
