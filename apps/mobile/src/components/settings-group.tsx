import { StyleSheet, useWindowDimensions, type TextStyle, type ViewStyle } from "react-native";
import { settingsGroupLabelMaxScale, switchRowTitleMaxScale } from "@/lib/text-fit";
import { color, font, getActiveScheme, lineHeight, radius, space } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { themedStyles } from "@/theme/themed-styles";

// Blocs groupés de Réglages, à la façon d'iOS (lot « fidélité aux maquettes »,
// maquette « Écrin » 7) : un surtitre en capitales, puis une carte
// `color.surface` aux coins doux (filet très fin en thème clair seulement),
// des lignes de 44 pt séparées par un filet, les explications en 13 pt acier
// sous leur ligne, DANS la carte (ce sont des textes visibles, jamais de
// simples indices VoiceOver : choix éclairé, information RGPD). Mêmes
// composants, mêmes textes : seule la présentation change.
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
    // section n'avaient ni la même taille ni le même alignement (« COMPTE » / « CONFIDENTIALITÉ DU COMPTE »). Un seul
    // style, celui du croquis 28 (validé le 16 décembre 2026), pour TOUS les titres des Réglages (ces cartes et
    // components/settings-rows.tsx, qui le reprend d'ici) : 13 pt en capitales, acier, un peu espacé, aligné sur le texte
    // des lignes (14 pt du bord de la carte, comme les lignes ci-dessous) ; le même écart au-dessus de chaque section, et
    // les coins des cartes (radius.card).
    section: { marginTop: space.md + space.sm },
    // (taille, capitales, espacement et marges : repris par l'estimation de lib/text-fit.ts, SETTINGS_GROUP_LABEL ;
    // tests/mots-entiers-ax5.test.ts vérifie qu'ils restent les mêmes)
    label: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, textTransform: "uppercase", letterSpacing: 0.5, paddingHorizontal: 14, paddingBottom: space.sm },
    card: {
      backgroundColor: color.surface,
      borderRadius: radius.card,
      borderCurve: "continuous",
      overflow: "hidden",
      paddingHorizontal: 14,
      borderWidth: getActiveScheme() === "light" ? StyleSheet.hairlineWidth : 0,
      borderColor: color.filet,
    },
    row: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md },
    rowTitle: { flex: 1, flexShrink: 1, fontSize: font.secondary, color: color.encre, fontWeight: "400" },
    hint: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, paddingBottom: 12 },
    divider: { height: StyleSheet.hairlineWidth, backgroundColor: color.filet },
    link: { ...lienSouligne, fontSize: font.secondary, color: color.vert, alignSelf: "flex-start" },
    linkRow: { minHeight: 44, justifyContent: "center" },
    // Pastilles (« Qui peut… », Langue, Apparence) posées dans une carte : un peu d'air autour.
    choice: { paddingVertical: 12 },
  };
}

export const settingsGroup = themedStyles(settingsGroupValues);

/** Le plafond du texte agrandi d'un surtitre de groupe (`label`), pour TOUS les titres de section des Réglages : il ne
 * grandit que tant que chacun de ses mots, en capitales espacées, tient sur la largeur de la carte (lib/text-fit.ts).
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
