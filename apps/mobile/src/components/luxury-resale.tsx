import { useRef, useState } from "react";
import { Pressable, ScrollView, Text, View, type StyleProp, type ViewStyle, StyleSheet } from "react-native";
import type { LuxuryResale } from "@monapp/shared-types";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { t } from "@/i18n";
import { track } from "@/lib/analytics";
import { openResaleSite, resaleHost } from "@/lib/luxury-resale";
import { openExternalLink } from "@/components/external-link-sheet";
import { Button } from "@/components/button";
import { ChevronIcon } from "@/components/icons";
import { Sheet, type SheetHandle } from "@/components/sheet";
import { pressedStyle } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

// Seconde main de luxe (lot « seconde main de luxe », lib/luxury-resale.ts) :
// un lien discret, du même style que « Envoyer à un ami », sous la grande
// carte (ou sous « Ce n'est pas la bonne pièce ? » sans grande carte), sur
// iPhone et sur le site. Il vaut pour la recherche, comme le verdict : il ne
// change ni la grande carte, ni l'ordre de quoi que ce soit. Touché, une
// courte feuille (même forme que celle du verdict et que
// external-link-sheet.tsx) : le titre, la maison, les mots déjà remplis,
// un bouton par site avec son nom en clair dessous (jamais un bouton qu'on
// touche sans voir où il mène), les limites, « Vous allez quitter … »
// (aucun lien affilié). Un bouton ouvre l'adresse par
// openExternalLink (https seulement, relue là ; noopener sur le site) :
// jamais openMerchantLink, aucun clic enregistré sur le serveur. Si un jour
// un lien de cette liste devient affilié, la phrase « leave » devient
// fausse : la changer, ajouter la mention « Lien affilié »
// (components/affiliate-mention.tsx) et la phrase des conditions.
// Charte d'homogénéité (croquis 27 « La feuille type » et R9 ; décision du fondateur du 16 décembre 2026) : le titre
// centré de la feuille commune ; un bouton commun par site, son hôte écrit juste dessous ; plus de bouton « Fermer »
// (la feuille se ferme en la tirant vers le bas ou en touchant le fond ; « Fermer » reste le nom de sa poignée).
// Décision du fondateur du 16 décembre 2026 (au soir) : la seconde main de luxe reste, mais chaque site dit clairement
// ce qu'il est : « Site de revente en seconde main », sur la petite ligne sous son bouton (avant son adresse), et dans
// ce que VoiceOver lit du bouton. Mêmes jetons, même rôle typographique que l'adresse (légende, acier).

export function LuxuryResaleEntry({ resale, style }: { resale: LuxuryResale | undefined; style?: StyleProp<ViewStyle> }) {
  const [open, setOpen] = useState(false);
  if (!resale) return null;
  const sitesCount = resale.sites.length;
  return (
    <>
      <Pressable
        onPress={() => {
          track("luxury_resale_opened", { sites_count: sitesCount });
          setOpen(true);
        }}
        style={({ pressed }) => [styles.link, style, pressed ? pressedStyle : null]}
        accessibilityRole="button"
        accessibilityLabel={t.result.luxuryResale.entryLabel(resale.house)}
        accessibilityHint={t.result.luxuryResale.entryHint}
        testID="seconde-main-luxe"
      >
        <Text style={styles.linkLabel}>{t.result.luxuryResale.entry}</Text>
        <ChevronIcon direction="right" size={16} tint={color.acier} strokeWidth={1.6} />
      </Pressable>
      {open ? <LuxuryResaleSheet resale={resale} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

// Build 11 (troisième vague, 15 décembre 2026) : la feuille partagée (components/sheet.tsx) ; montée seulement
// ouverte, elle se ferme par sa référence pour garder son mouvement.
function LuxuryResaleSheet({ resale, onClose }: { resale: LuxuryResale; onClose: () => void }) {
  const sheet = useRef<SheetHandle>(null);
  const texts = t.result.luxuryResale;
  const sitesCount = resale.sites.length;

  function openSite(url: string, position: number) {
    // L'adresse est relue par openExternalLink (https seulement) ; refusée : rien ne s'ouvre, rien n'est compté.
    if (openResaleSite(url, position, sitesCount, { open: openExternalLink, track })) sheet.current?.close();
  }

  return (
    <Sheet ref={sheet} visible onClose={onClose} closeLabel={texts.close} style={styles.sheet} title={texts.sheetTitle}>
      {/* Tout défile : grand texte, petit écran ou fenêtre basse, les boutons restent atteignables. */}
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} bounces={false} testID="seconde-main-luxe-feuille" showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
        <Text style={styles.body}>{texts.intro(resale.house)}</Text>
        <Text style={styles.words} selectable testID="seconde-main-luxe-mots">
          {texts.words(resale.words)}
        </Text>
        {resale.sites.map((site, index) => {
          const host = resaleHost(site.url);
          if (host === null) return null;
          // Le bouton commun ; VoiceOver entend le site, que c'est un site de revente, son hôte et qu'il s'ouvre hors de l'app ;
          // l'œil lit dessous « Site de revente en seconde main · » puis l'hôte.
          return (
            <View key={site.url} style={styles.site}>
              <Button label={texts.site(site.name)} onPress={() => openSite(site.url, index + 1)} accessibilityLabel={texts.siteLabel(site.name, host)} fullWidth testID="seconde-main-luxe-site" />
              <Text style={styles.siteHost} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="seconde-main-luxe-revente">{texts.siteKind} · {host}</Text>
            </View>
          );
        })}
        <Text style={styles.body}>{texts.limits}</Text>
        <Text style={styles.body}>{texts.leave}</Text>
      </ScrollView>
    </Sheet>
  );
}

// Mêmes mesures et mêmes couleurs que « Envoyer à un ami », la feuille du verdict et external-link-sheet.tsx
// (contrastes déjà vérifiés). Aucune hauteur imposée ni nombre de lignes : tout passe à la ligne (320 points, grand texte).
const styles = themedStyles(() => ({
  link: { minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between", alignSelf: "stretch", borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: color.filet },
  linkLabel: { fontSize: font.secondary, color: color.encre, lineHeight: lineHeight.secondary },
  // Sur un grand écran (site), la feuille garde la largeur du contenu ; 16 pt de marge (croquis 27).
  sheet: { maxHeight: "80%", width: "100%", maxWidth: size.contentMaxWidth, alignSelf: "center" },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { paddingHorizontal: space.md, paddingBottom: space.xl },
  body: { fontSize: font.secondary, color: color.acier, lineHeight: lineHeight.secondary, marginTop: space.sm },
  // L'encadré des mots (R27 : le rayon des encadrés), sur la plinthe : l'encre y garde son contraste.
  words: { fontSize: font.secondary, color: color.encre, lineHeight: lineHeight.secondary, marginTop: space.md, padding: space.md, borderRadius: radius.card, borderCurve: "continuous", backgroundColor: color.plinthe },
  site: { marginTop: space.md },
  siteHost: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: space.xs, textAlign: "center" },
}));
