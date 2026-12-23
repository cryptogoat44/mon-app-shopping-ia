import { createContext, useRef } from "react";
import { ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useRouter } from "expo-router";
import { color, font, lineHeight, size, space, weight } from "@/theme/tokens";
import { getActiveLocale, t } from "@/i18n";
import { formatReadAt } from "@/lib/format";
import { useDayStart } from "@/lib/use-clock";
import { aboutSections, type AboutFacts, type AboutSection } from "@/lib/about-results";
import { contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { Button } from "@/components/button";
import { Sheet, type SheetHandle } from "@/components/sheet";
import { themedStyles } from "@/theme/themed-styles";

// Croquis 47 « Une seule explication » (validé par le fondateur le 16 décembre 2026, analyse « expérience » n° 15) :
// « Aujourd'hui, environ sept ⓘ éparpillés ouvrent chacun un paragraphe. Demain : un seul « À propos », court ;
// « Lien affilié » reste écrit à côté de chaque lien concerné. » Version 6 : la dernière ligne du menu du titre
// (« 9 propositions ⌄ », toujours en haut) ouvre la feuille commune (components/sheet.tsx) titrée « À propos de
// ces résultats », aux sections courtes, seulement celles qui s'appliquent à ce résultat (lib/about-results.ts) :
// Ressemblance, Mentions des boutiques, Prix et stock, Liens affiliés, Seconde main. Rien n'est perdu : chaque
// explication d'une ancienne feuille ⓘ y est, raccourcie (liste pour l'avocat dans le rapport du croquis 47), et le
// détail complet reste dans les conditions d'utilisation, à un toucher en bas de la feuille. Pas de bouton « OK » : la
// feuille se ferme en la tirant vers le bas, en touchant le fond, par « Retour » ou Échap (croquis 47).

/** Vrai sur l'écran Résultat : les mentions courtes (boutique, stock, prix lu) n'y ouvrent plus leur propre feuille,
 * leur explication est dans « À propos » (components/offer-mark.tsx). Ailleurs (page look, pièce d'une vidéo) : faux. */
export const AboutResultsContext = createContext(false);

/** Montée seulement ouverte ; elle se ferme par sa référence pour garder son mouvement. */
export function AboutResultsSheet({ facts, noPrice = false, onClose }: { facts: AboutFacts; /** Aucune proposition n'affiche de prix : l'avis de l'écran, en entier. */ noPrice?: boolean; onClose: () => void }) {
  const sheet = useRef<SheetHandle>(null);
  const router = useRouter();
  const texts = t.result.about;
  // Point 74 des retours du build 12 : « aujourd'hui à 14 h 32 » suit le jour, feuille ouverte (lib/use-clock.ts).
  const today = new Date(useDayStart());
  // À la plus grande taille du texte, chaque mot reste entier (lib/text-fit.ts).
  const room = contentWidth(useWindowDimensions().width);
  return (
    <Sheet ref={sheet} visible onClose={onClose} style={styles.sheet} title={texts.title} testID="a-propos-feuille">
      {/* Grand texte sur un petit écran : tout défile. */}
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
        {aboutSections(facts).map((section) => (
          <View key={section} style={styles.section} testID={`a-propos-${section}`}>
            <Text style={styles.sectionTitle} accessibilityRole="header" maxFontSizeMultiplier={wordSafeMaxScale(sectionTitle(section), font.secondary, room)}>
              {sectionTitle(section)}
            </Text>
            {sectionParagraphs(section, facts, today, noPrice).map((paragraph) => (
              <Text key={paragraph} style={styles.body} maxFontSizeMultiplier={wordSafeMaxScale(paragraph, font.secondary, room)}>
                {paragraph}
              </Text>
            ))}
          </View>
        ))}
        {/* Le détail complet (ordre « Pertinence », boutiques officielles, verdict, seconde main) : les conditions. La
            feuille redescend d'abord, se dit fermée (sinon elle remonterait), puis les conditions s'ouvrent. */}
        <Button
          variant="tertiary"
          label={t.settings.terms}
          onPress={() =>
            sheet.current?.close(() => {
              onClose();
              router.push("/conditions");
            })
          }
          style={styles.terms}
          testID="a-propos-conditions"
        />
      </ScrollView>
    </Sheet>
  );
}

function sectionTitle(section: AboutSection): string {
  const texts = t.result.about;
  switch (section) {
    case "likeness":
      return texts.likenessTitle;
    case "marks":
      return texts.marksTitle;
    case "prices":
      return texts.pricesTitle;
    case "affiliate":
      return texts.affiliateTitle;
    case "resale":
      return texts.resaleTitle;
  }
}

/** Les phrases d'une section : la règle générale, puis ce qui ne vaut que si le résultat le montre. */
function sectionParagraphs(section: AboutSection, facts: AboutFacts, today: Date, noPrice: boolean): string[] {
  const texts = t.result.about;
  switch (section) {
    case "likeness":
      return facts.verdict ? [texts.likeness, texts.verdict] : [texts.likeness];
    case "marks":
      return [texts.marks, facts.brandFirst ? texts.marksBrandFirst : texts.marksOfficial, texts.marksCheck];
    case "prices": {
      const when = facts.readSince ? formatReadAt(facts.readSince, getActiveLocale(), today) : null;
      return [
        ...(noPrice ? [`${t.result.noPriceTitle} ${t.result.noPriceText}`] : []),
        texts.prices,
        ...(facts.stock ? [texts.stock] : []),
        ...(when ? [texts.readPrice(when)] : []),
        texts.filter(t.result.withPriceOnly, t.result.withPriceOnlyHint),
        ...(facts.stock ? [texts.filter(t.result.inStockOnly, t.result.inStockOnlyHint)] : []),
      ];
    }
    case "affiliate":
      return [texts.affiliate];
    case "resale":
      return [texts.resale];
  }
}

const styles = themedStyles(() => ({
  // Croquis 47 : à droite de la rangée des pastilles, petit et gris ; la zone touchable garde ses 44 points.
  // Sur un grand écran (site), la feuille garde la largeur du contenu ; 20 pt de marge (croquis 27).
  sheet: { width: "100%", maxWidth: size.contentMaxWidth, maxHeight: "85%", alignSelf: "center" },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { paddingHorizontal: space.page, paddingBottom: space.md, gap: space.md },
  section: { gap: space.xs },
  sectionTitle: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  body: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  terms: { alignSelf: "flex-start" },
}));
