import { useRef, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import type { LuxuryResale } from "@monapp/shared-types";
import { color, font, lineHeight, size, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { track } from "@/lib/analytics";
import { openResaleSite, resaleHost } from "@/lib/luxury-resale";
import { openExternalLink } from "@/components/external-link-sheet";
import { ActionLine } from "@/components/action-line";
import { ExternalLinkIcon } from "@/components/icons";
import { Sheet, SheetRow, SheetRows, type SheetHandle } from "@/components/sheet";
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
// centré de la feuille commune ; une ligne commune par site (version 6), ce qu'il est et son hôte écrits dessous ; plus de bouton « Fermer »
// (la feuille se ferme en la tirant vers le bas ou en touchant le fond ; « Fermer » reste le nom de sa poignée).
// Décision du fondateur du 16 décembre 2026 (au soir) : la seconde main de luxe reste, mais chaque site dit clairement
// ce qu'il est : « Site de revente en seconde main », sur la petite ligne sous son bouton (avant son adresse), et dans
// ce que VoiceOver lit du bouton. Mêmes jetons, même rôle typographique que l'adresse (légende, acier).

/** La ligne d'action commune (version 6), à poser dans <ActionLines>. */
export function LuxuryResaleEntry({ resale }: { resale: LuxuryResale | undefined }) {
  const [open, setOpen] = useState(false);
  if (!resale) return null;
  const sitesCount = resale.sites.length;
  return (
    <>
      <ActionLine
        label={t.result.luxuryResale.entry}
        onPress={() => {
          track("luxury_resale_opened", { sites_count: sitesCount });
          setOpen(true);
        }}
        accessibilityLabel={t.result.luxuryResale.entryLabel(resale.house)}
        accessibilityHint={t.result.luxuryResale.entryHint}
        testID="seconde-main-luxe"
      />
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
        <View style={styles.sites}>
          <SheetRows>
            {resale.sites.map((site, index) => {
              const host = resaleHost(site.url);
              if (host === null) return null;
              // Une ligne par site : ce qu'il est et son adresse dessous, le carré fléché « hors de l'app » à droite ; VoiceOver
              // entend le site, que c'est un site de revente, son hôte et qu'il s'ouvre hors de l'app.
              return (
                <SheetRow
                  key={site.url}
                  label={texts.site(site.name)}
                  detail={`${texts.siteKind}, ${host}`}
                  onPress={() => openSite(site.url, index + 1)}
                  trailing={<ExternalLinkIcon size={18} tint={color.acier} />}
                  accessibilityLabel={texts.siteLabel(site.name, host)}
                  testID="seconde-main-luxe-site"
                />
              );
            })}
          </SheetRows>
        </View>
        <Text style={styles.body}>{texts.limits}</Text>
        <Text style={styles.body}>{texts.leave}</Text>
      </ScrollView>
    </Sheet>
  );
}

// Mêmes mesures et mêmes couleurs que « Envoyer à un ami », la feuille du verdict et external-link-sheet.tsx
// (contrastes déjà vérifiés). Aucune hauteur imposée ni nombre de lignes : tout passe à la ligne (320 points, grand texte).
const styles = themedStyles(() => ({
  // Sur un grand écran (site), la feuille garde la largeur du contenu ; 20 pt de marge (croquis 27).
  sheet: { maxHeight: "80%", width: "100%", maxWidth: size.contentMaxWidth, alignSelf: "center" },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { paddingHorizontal: space.page, paddingBottom: space.xl },
  body: { fontSize: font.secondary, color: color.acier, lineHeight: lineHeight.secondary, marginTop: space.sm },
  words: { fontSize: font.secondary, color: color.encre, lineHeight: lineHeight.secondary, marginTop: space.cell },
  // Les lignes portent leurs 20 points de marge (SheetRow).
  sites: { marginHorizontal: -space.page, marginTop: space.sm },
}));
