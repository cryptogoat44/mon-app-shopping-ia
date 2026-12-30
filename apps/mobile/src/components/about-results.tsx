import { createContext, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { color, font, lineHeight, size, space, weight } from "@/theme/tokens";
import { getActiveLocale, t } from "@/i18n";
import { formatReadAt } from "@/lib/format";
import { useDayStart } from "@/lib/use-clock";
import { aboutSections, type AboutFacts, type AboutSection } from "@/lib/about-results";
import { Button } from "@/components/button";
import { STICKY_ROW_MAX_SCALE } from "@/components/result-sort-bar";
import { Sheet, type SheetHandle } from "@/components/sheet";
import { withPressed } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

// Croquis 47 « Une seule explication » (validé par le fondateur le 16 décembre 2026, analyse « expérience » n° 15) :
// « Aujourd'hui, environ sept ⓘ éparpillés ouvrent chacun un paragraphe. Demain : un seul « À propos », court ;
// « Lien affilié » reste écrit à côté de chaque lien concerné. » Le lien « À propos ⓘ », au bout de la rangée des
// pastilles (collée en haut : toujours à portée), ouvre la feuille commune (components/sheet.tsx) titrée « À propos de
// ces résultats », aux sections courtes, seulement celles qui s'appliquent à ce résultat (lib/about-results.ts) :
// Comment nous classons les résultats, Les boutiques écartées, Aucune commission ne change l'ordre (relecture juridique du
// 30 décembre 2026), Mentions des boutiques, Prix et stock, Seconde main. Rien n'est perdu : chaque
// explication d'une ancienne feuille ⓘ y est, raccourcie (liste pour l'avocat dans le rapport du croquis 47), et le
// détail complet reste dans les conditions d'utilisation, à un toucher en bas de la feuille. Pas de bouton « OK » : la
// feuille se ferme en la tirant vers le bas, en touchant le fond, par « Retour » ou Échap (croquis 47).

/** Vrai sur l'écran Résultat : les mentions courtes (boutique, stock, prix lu) n'y ouvrent plus leur propre feuille,
 * leur explication est dans « À propos » (components/offer-mark.tsx). Ailleurs (page look, pièce d'une vidéo) : faux. */
export const AboutResultsContext = createContext(false);

/** « À propos ⓘ », et sa feuille. */
export function AboutResultsLink({ facts }: { facts: AboutFacts }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        style={withPressed(styles.link)}
        accessibilityRole="button"
        accessibilityLabel={t.result.about.linkLabel}
        accessibilityHint={t.result.about.hint}
        accessibilityState={{ expanded: open }}
        testID="a-propos-resultats"
      >
        {/* Espace insécable : « ⓘ » ne se retrouve jamais seul sur une ligne (grand texte). Point 59 (recette du build 12) :
            dans la rangée collée qui défile, plafonné comme ses pastilles (components/result-sort-bar.tsx). */}
        <Text style={styles.linkLabel} maxFontSizeMultiplier={STICKY_ROW_MAX_SCALE}>
          {t.result.about.link}
          {"\u00A0"}ⓘ
        </Text>
      </Pressable>
      {open ? <AboutResultsSheet facts={facts} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** Montée seulement ouverte ; elle se ferme par sa référence pour garder son mouvement. */
function AboutResultsSheet({ facts, onClose }: { facts: AboutFacts; onClose: () => void }) {
  const sheet = useRef<SheetHandle>(null);
  const router = useRouter();
  const texts = t.result.about;
  // Point 74 des retours du build 12 : « aujourd'hui à 14 h 32 » suit le jour, feuille ouverte (lib/use-clock.ts).
  const today = new Date(useDayStart());
  return (
    <Sheet ref={sheet} visible onClose={onClose} style={styles.sheet} title={texts.title} testID="a-propos-feuille">
      {/* Grand texte sur un petit écran : tout défile. */}
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
        {aboutSections(facts).map((section) => (
          <View key={section} style={styles.section} testID={`a-propos-${section}`}>
            <Text style={styles.sectionTitle} accessibilityRole="header">
              {sectionTitle(section)}
            </Text>
            {sectionParagraphs(section, facts, today).map((paragraph) => (
              <Text key={paragraph} style={styles.body}>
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
    case "ranking":
      return t.result.ranking.title;
    case "removed":
      return t.result.ranking.removedTitle;
    case "commission":
      return t.result.ranking.commissionTitle;
    case "marks":
      return texts.marksTitle;
    case "prices":
      return texts.pricesTitle;
    case "resale":
      return texts.resaleTitle;
  }
}

/** Les phrases d'une section : la règle générale, puis ce qui ne vaut que si le résultat le montre. */
function sectionParagraphs(section: AboutSection, facts: AboutFacts, today: Date): string[] {
  const texts = t.result.about;
  const ranking = t.result.ranking;
  switch (section) {
    case "ranking":
      return [
        ...(facts.priceSort ? [ranking.chosenPrice, ranking.criterion] : [`${ranking.criterion} ${ranking.otherSorts}`]),
        ranking.words,
        ...(facts.brandFirst ? [ranking.brandFirst] : []),
        ...(facts.otherShops ? [ranking.shops] : []),
        ...(facts.verdict ? [texts.verdict] : []),
      ];
    case "removed":
      return [ranking.removed];
    case "commission":
      return [`${texts.affiliate} ${ranking.noPaidPlace}`];
    case "marks":
      return [`${texts.marks} ${texts.marksOfficial} ${texts.marksCheck}`];
    case "prices": {
      const when = facts.readSince ? formatReadAt(facts.readSince, getActiveLocale(), today) : null;
      return [texts.prices, ...(facts.stock ? [texts.stock] : []), ...(when ? [texts.readPrice(when)] : [])];
    }
    case "resale":
      return [texts.resale];
  }
}

const styles = themedStyles(() => ({
  // Croquis 47 : à droite de la rangée des pastilles, petit et gris ; la zone touchable garde ses 44 points.
  link: { minHeight: size.touchTarget, minWidth: size.touchTarget, justifyContent: "center", alignItems: "flex-end" },
  linkLabel: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  // Sur un grand écran (site), la feuille garde la largeur du contenu ; 16 pt de marge (croquis 27).
  sheet: { width: "100%", maxWidth: size.contentMaxWidth, maxHeight: "85%", alignSelf: "center" },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { paddingHorizontal: space.page, paddingBottom: space.md, gap: space.md },
  section: { gap: space.xs },
  sectionTitle: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  body: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  terms: { alignSelf: "flex-start" },
}));
