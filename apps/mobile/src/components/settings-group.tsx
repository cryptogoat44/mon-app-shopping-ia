import { StyleSheet, useWindowDimensions, type TextStyle, type ViewStyle } from "react-native";
import { settingsGroupLabelMaxScale, switchRowTitleMaxScale } from "@/lib/text-fit";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Blocs groupés de Réglages, à la façon d'iOS (version 6) : un titre court à l'encre (15 demi-gras) au-dessus, puis un bloc blanc, arrondi
// de 18, sans filet autour (la page dessous est à peine plus grise : `fondGroupes`), des lignes de 48 pt en 16 séparées
// par un filet qui part du texte. Les explications en 13 pt acier restent visibles (jamais de simples indices
// VoiceOver : choix éclairé, information RGPD) : une note par groupe, le texte complet derrière « En savoir plus »
// (components/settings-rows.tsx, SettingsGroup).
//
// `settingsGroupValues()` donne les valeurs brutes (calculées pour le thème
// en cours) : un composant de Réglages les reprend dans sa propre feuille
// (`label: g.label`), ce qui garde ses noms de styles ; `settingsGroup` est la
// feuille toute faite.
interface SettingsGroupValues {
  section: ViewStyle;
  label: TextStyle;
  card: ViewStyle;
  row: ViewStyle;
  rowTitle: TextStyle;
  hint: TextStyle;
  divider: ViewStyle;
  link: TextStyle;
  linkRow: ViewStyle;
  choice: ViewStyle;
}

export function settingsGroupValues(): SettingsGroupValues {
  return {
    // Recette dans le simulateur (retours du fondateur sur le build 11, point 35, 17 décembre 2026) : les titres de
    // section n'avaient ni la même taille ni le même alignement. Un seul style pour TOUS les titres des Réglages (ces
    // blocs et components/settings-rows.tsx, qui le reprend d'ici), aligné sur le texte des lignes ; 28 pt entre deux
    // groupes.
    section: { marginTop: space.section },
    // (taille et marges : repris par l'estimation de lib/text-fit.ts, SETTINGS_GROUP_LABEL ;
    // tests/mots-entiers-ax5.test.ts vérifie qu'ils restent les mêmes)
    label: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre, paddingHorizontal: space.md, paddingBottom: space.sm },
    card: {
      backgroundColor: color.surface,
      borderRadius: radius.photo,
      borderCurve: "continuous",
      overflow: "hidden",
      paddingHorizontal: space.md,
    },
    row: { minHeight: size.settingsRow, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md },
    // L'air autour du titre (deux lignes, texte agrandi), jamais autour de l'interrupteur : une ligne reste à 48.
    rowTitle: { flex: 1, flexShrink: 1, paddingVertical: space.sm, fontSize: font.button, lineHeight: lineHeight.button, color: color.encre, fontWeight: "400" },
    hint: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: -space.xs, paddingBottom: space.cell },
    // Du texte jusqu'au bord droit du bloc (sa marge de droite est annulée).
    divider: { height: StyleSheet.hairlineWidth, marginRight: -space.md, backgroundColor: color.filet },
    // Une ligne qui agit tout de suite (« Effacer l'historique ») : la même écriture que les autres lignes.
    link: { fontSize: font.button, lineHeight: lineHeight.button, color: color.encre, alignSelf: "flex-start" },
    linkRow: { minHeight: size.settingsRow, paddingVertical: space.xs, justifyContent: "center" },
    // Un choix posé dans un bloc : un peu d'air autour.
    choice: { paddingVertical: space.cell },
  };
}

export const settingsGroup = themedStyles(settingsGroupValues);

/** Le plafond du texte agrandi d'un titre de groupe (`label`), pour TOUS les titres de section des Réglages : il ne
 * grandit que tant que chacun de ses mots tient sur la largeur du bloc (lib/text-fit.ts).
 * Simulateur du fondateur sur 1e300bf (18 décembre 2026, iPhone de 440 points, plus grande taille : « CONFIDENTIALIT /
 * É ») ; recette AX5 : « MENTIONNER » coupé sur 375 points. Aucun effet à la taille normale. */
export function useGroupLabelCap(label: string): number {
  const { width } = useWindowDimensions();
  return settingsGroupLabelMaxScale(width, label);
}

/** Recette du lot 8 au simulateur (point 75 : « Statistiques d'usage », « Afficher mes dernières captures » coupés en
 * deux au très grand texte) : le plafond du titre d'une ligne à interrupteur faite avec ces valeurs (`row`, `rowTitle`),
 * pour TOUTES ces lignes : il ne grandit que tant que chacun de ses mots tient à côté de l'interrupteur
 * (lib/text-fit.ts, switchRowTitleMaxScale). Jamais sous 1,4 : aucun effet à la taille normale. */
export function useSwitchRowTitleCap(): (title: string) => number {
  const { width } = useWindowDimensions();
  return (title) => switchRowTitleMaxScale(width, title);
}
