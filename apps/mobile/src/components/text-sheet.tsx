import { ScrollView, Text, View } from "react-native";
import { Sheet } from "@/components/sheet";
import { headingLevel } from "@/lib/site-layout";
import { color, font, lineHeight, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// La feuille d'« En savoir plus » (version 6) : une aide courte à l'écran, et ici le texte complet, mot pour mot. Un
// titre en 15 demi-gras et ses paragraphes par sujet ; tout défile sur un petit écran ou en grand texte.

export interface TextSheetSection {
  /** Le nom du réglage ou du sujet (« Confirmations de lecture »). */
  title?: string;
  text: string | readonly string[];
}

export function TextSheet({ visible, onClose, title, sections, testID }: { visible: boolean; onClose: () => void; title: string; sections: readonly TextSheetSection[]; testID?: string }) {
  return (
    <Sheet visible={visible} onClose={onClose} title={title} style={styles.sheet} testID={testID}>
      {/* Un texte court : pas de rebond, et glisser vers le bas ferme la feuille. */}
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} alwaysBounceVertical={false} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
        {sections.map((section, index) => (
          <View key={section.title ?? index} style={styles.section}>
            {section.title ? (
              <Text style={styles.sectionTitle} accessibilityRole="header" {...headingLevel(3)}>
                {section.title}
              </Text>
            ) : null}
            {(typeof section.text === "string" ? [section.text] : section.text).map((paragraph) => (
              <Text key={paragraph} style={styles.text}>
                {paragraph}
              </Text>
            ))}
          </View>
        ))}
      </ScrollView>
    </Sheet>
  );
}

const styles = themedStyles(() => ({
  // Sur un grand écran (site), la feuille garde la largeur du contenu ; jamais plus de 85 % de la hauteur.
  sheet: { width: "100%", maxWidth: size.contentMaxWidth, alignSelf: "center", maxHeight: "85%" },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { paddingHorizontal: space.page, paddingBottom: space.page, gap: space.page },
  section: { gap: space.xs },
  sectionTitle: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  text: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
}));
