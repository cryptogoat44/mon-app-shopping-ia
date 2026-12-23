import { Platform, StyleSheet, View, useWindowDimensions } from "react-native";
import { Link } from "expo-router";
import { LinkPressable } from "@/components/link-pressable";
import { t } from "@/i18n";
import { HeaderHairline, type ScrolledUnder } from "@/components/screen-header";
import { Wordmark } from "@/components/wordmark";
import { APP_WORDMARK } from "@/constants/brand";
import { siteLayout, type SiteLayout } from "@/lib/site-layout";
import { wordmarkMetrics } from "@/lib/wordmark";
import { color, size, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Le haut des pages publiques qu'un visiteur ouvre sans écran d'avant (revue « site web » du 16 décembre 2026 ;
// croquis 37 « Le site sur ordinateur » et 38 « Page introuvable », validés par le fondateur le 16 décembre 2026) :
// le mot-symbole, qui ramène à l'accueil. Avant, rien sur la page look ne disait « Spotto », sauf une ligne grise de
// 13 pt.
// - Téléphone, fenêtre étroite : le mot-symbole seul, à 20 pt du bord (croquis 38, version 6), 44 pt sous le doigt (R13).
// - Fenêtre d'ordinateur assez large pour les deux colonnes de la page look (lib/site-layout.ts) : une barre fine de
//   64 px, 48 px de marge, un filet dessous (croquis 37).
// Un vrai lien (<a href="/"> sur le site : nouvel onglet, adresse au survol) ; « replace » : l'accueil remplace la
// page, comme « Découvrir » de la page look. Le bouton « Télécharger l'app » du croquis 37 attend l'adresse de l'app
// sur l'App Store (pas encore publiée) : rien n'est inventé ici.

/** La mise en page du site pour la fenêtre en cours (« phone » sur l'iPhone). */
export function useSiteLayout(): SiteLayout {
  const { width } = useWindowDimensions();
  return siteLayout(Platform.OS, width);
}

/** Le mot-symbole a un blanc devant sa première lettre (il se centre ainsi à l'œil) : rendu ici, son S est sur la marge. */
const LEADING_BLANK = wordmarkMetrics("small", APP_WORDMARK.length).paddingLeft;

/** `scrolled` : la page a glissé dessous (useScrolledUnder) ; le filet commun paraît. */
export function SiteHeader({ scrolled = false }: { scrolled?: ScrolledUnder }) {
  const wide = useSiteLayout() === "two-columns";
  return (
    <View style={[styles.bar, wide ? styles.barWide : null]}>
      <Link href="/" replace asChild>
        <LinkPressable accessibilityRole="link" accessibilityLabel={t.site.home} style={styles.home}>
          <Wordmark size="small" />
        </LinkPressable>
      </Link>
      {wide ? null : <HeaderHairline scrolled={scrolled} />}
    </View>
  );
}

const styles = themedStyles(() => ({
  bar: { flexDirection: "row", alignItems: "center", paddingHorizontal: space.page, minHeight: size.touchTarget, backgroundColor: color.porcelaine },
  // Croquis 37 : 64 px de haut, 48 px de marge, le filet du bas.
  barWide: { minHeight: space.xxl + space.md, paddingHorizontal: space.xxl, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.filet },
  home: { minHeight: size.touchTarget, justifyContent: "center", marginLeft: -LEADING_BLANK },
}));
