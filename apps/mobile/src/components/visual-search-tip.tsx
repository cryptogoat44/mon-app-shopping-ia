// Recherche d'image d'iOS (mission « liens vidéo ») : une carte « Astuce »,
// sur l'app iPhone sous iOS 26 ou suivant seulement, montrée une seule fois
// (marque rangée sur l'appareil dès qu'elle s'affiche ; stockage
// indisponible : elle n'est pas montrée, plutôt que de revenir sans fin).
import { useEffect, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { color, font, lineHeight, radius, space } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import { VISUAL_SEARCH_TIP_KEY, supportsVisualSearch } from "@/lib/visual-search-link";
import { themedStyles } from "@/theme/themed-styles";

async function claimTip(): Promise<boolean> {
  try {
    if (await AsyncStorage.getItem(VISUAL_SEARCH_TIP_KEY)) return false;
    await AsyncStorage.setItem(VISUAL_SEARCH_TIP_KEY, "1");
    return true;
  } catch {
    return false;
  }
}

/** L'astuce se montrera-t-elle à cette visite de Spotter ? (iOS 26 et pas encore vue.) Lue une fois, sans rien
 * marquer : null tant que le téléphone n'a pas répondu. Sert à n'afficher qu'UNE aide par visite
 * (lib/first-run-guide.ts, firstRunHelps) : l'astuce d'abord, la question sur la dernière vidéo à une visite suivante. */
export function useVisualSearchTipDue(): boolean | null {
  const [due, setDue] = useState<boolean | null>(() => (supportsVisualSearch(Platform.OS, Platform.Version) ? null : false));
  useEffect(() => {
    if (!supportsVisualSearch(Platform.OS, Platform.Version)) return;
    let alive = true;
    AsyncStorage.getItem(VISUAL_SEARCH_TIP_KEY)
      .then((seen) => alive && setDue(seen === null))
      .catch(() => alive && setDue(false));
    return () => {
      alive = false;
    };
  }, []);
  return due;
}

export function VisualSearchTip() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!supportsVisualSearch(Platform.OS, Platform.Version)) return;
    let alive = true;
    void claimTip().then((claimed) => alive && setShown(claimed));
    return () => {
      alive = false;
    };
  }, []);
  if (!shown) return null;
  return (
    <View style={styles.card} accessibilityLiveRegion="polite">
      <Text style={styles.title} accessibilityRole="header">
        {t.visualSearchTip.title}
      </Text>
      <Text style={styles.body}>{t.visualSearchTip.body}</Text>
      <Pressable onPress={() => setShown(false)} style={styles.dismiss} accessibilityRole="button">
        <Text style={styles.dismissLabel}>{t.visualSearchTip.dismiss}</Text>
      </Pressable>
    </View>
  );
}

const styles = themedStyles(() => ({
  // Charte (R27) : UN rayon pour les cartes et encadrés (radius.card, 12 ; croquis 28).
  card: { borderWidth: 1, borderColor: color.filet, borderRadius: radius.card, borderCurve: "continuous", padding: space.md, marginTop: space.lg },
  title: { fontSize: font.caption, color: color.acier, fontWeight: "600", textTransform: "uppercase", letterSpacing: 0.6 },
  body: { fontSize: font.secondary, color: color.encre, lineHeight: lineHeight.secondary, marginTop: space.xs },
  dismiss: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  dismissLabel: { ...lienSouligne, fontSize: font.secondary, color: color.vert, fontWeight: "600" },
}));
