import { Children, createContext, useContext, type ReactNode } from "react";
import { ActivityIndicator, Pressable, Text, View, useWindowDimensions, type StyleProp, type ViewStyle } from "react-native";
import { ActionMenu } from "@/components/action-menu";
import { FadeSwap } from "@/components/fade-swap";
import type { MenuAction } from "@/lib/native-menus";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { ACTION_CELL_PADDING, ACTION_ICON_SIZE, actionLabelsMaxScale, actionsInTwoRows } from "@/lib/text-fit";
import { duration, REDUCED_FADE_MS } from "@/theme/motion";
import { pressedStyle } from "@/theme/pressed";
import { color, font, lineHeight, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// La rangée d'actions sous un contenu (charte d'homogénéité, règle R7 ; croquis 10 « Résultats », validé par le
// fondateur le 14 décembre 2026, rappelé le 16 : « une application homogène, élégante… ») : des pictogrammes nus
// (24 pt) au-dessus de leur mot (13 pt), sans cadre ni fond, à parts égales, de deux à quatre actions (version 6 : LE
// groupe d'actions de l'app : entrées de Spotter, Résultat, fiche d'une envie, achat) ; 58 pt de haut, la case pâlit
// quand on la touche, et se dit désactivée à VoiceOver.
// Mêmes mesures que la rangée du Résultat (app/(app)/spot/result.tsx, lib/text-fit.ts) : dès qu'un MOT ne tient plus
// dans sa case (petit écran, texte agrandi), deux cases par rangée ; « Je l'ai achetée » passe à la ligne dans la sienne.
// - ActionCell : une case qui agit d'un toucher ;
// - ActionCellMenu : une case qui ouvre un menu (le menu déroulant d'iOS accroché à la case, la feuille commune
//   ailleurs : components/action-menu.tsx), pour un choix parmi plusieurs (R2).

export type ActionIcon = (tint: string) => ReactNode;

/** Le pictogramme d'une case : à cette taille. */
export const ACTION_ROW_ICON_SIZE = ACTION_ICON_SIZE;

/** 6 + 24 + 4 + 18 + 6 : la hauteur d'une case à la taille normale du texte. */
const CELL_HEIGHT = 58;

/** La disposition de la rangée, donnée à ses cases : deux par rangée ou non, et le plafond commun de leurs libellés. */
const Layout = createContext<{ twoPerRow: boolean; labelCap: number | undefined }>({ twoPerRow: false, labelCap: undefined });

/** La rangée. `labels` : les libellés de départ des cases (pour savoir s'il faut deux cases par rangée). */
export function ActionRow({ labels, children, style }: { labels: readonly string[]; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { width, fontScale } = useWindowDimensions();
  const cells = Children.toArray(children).length;
  const twoPerRow = cells > 1 && actionsInTwoRows(width, fontScale, labels, cells);
  // Recette du lot 9 : le plafond commun des libellés, chaque mot entier dans sa case (lib/text-fit.ts).
  const labelCap = actionLabelsMaxScale(width, labels, cells, twoPerRow);
  return (
    <Layout.Provider value={{ twoPerRow, labelCap }}>
      <View style={[styles.row, twoPerRow ? styles.rowWrap : null, style]}>{children}</View>
    </Layout.Provider>
  );
}

function CellContent({ icon, label, about, disabled, busy }: { icon: ActionIcon; label: string; about?: string; disabled: boolean; busy: boolean }) {
  const { labelCap } = useContext(Layout);
  const reduceMotion = useReduceMotion();
  const tint = disabled ? color.acier : color.encre;
  return (
    <>
      {/* Occupée : la roue à la place du pictogramme, même place (la rangée ne bouge pas). */}
      <View style={styles.icon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {busy ? <ActivityIndicator color={color.encre} /> : icon(tint)}
      </View>
      {/* L'action change d'état (« Garder », « Gardée ») : son mot passe en fondu ; autre pièce (`about`) : il change tout de suite. */}
      <FadeSwap key={about} swapKey={label} durationMs={reduceMotion ? REDUCED_FADE_MS : duration.large}>
        <Text style={[styles.label, disabled ? styles.labelDisabled : null]} maxFontSizeMultiplier={labelCap}>
          {label}
        </Text>
      </FadeSwap>
    </>
  );
}

/** Une case qui agit d'un toucher. `selected` : un état allumé (la cloche), dit à VoiceOver ; `about` : ce dont elle parle,
 * quand l'écran passe d'une pièce à une autre. */
export function ActionCell({
  icon,
  label,
  about,
  onPress,
  disabled = false,
  busy = false,
  selected,
  accessibilityLabel,
  accessibilityHint,
  testID,
}: {
  icon: ActionIcon;
  label: string;
  about?: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  selected?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  testID?: string;
}) {
  const { twoPerRow } = useContext(Layout);
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: disabled || busy, busy, selected }}
      aria-busy={busy}
      testID={testID}
      style={({ pressed }) => [twoPerRow ? styles.half : styles.cell, pressed ? pressedStyle : null]}
    >
      {/* La marge intérieure est sur une vue à part : posée sur la case elle-même, elle fausserait les parts égales. */}
      <View style={styles.inner}>
        <CellContent icon={icon} label={label} about={about} disabled={disabled} busy={busy} />
      </View>
    </Pressable>
  );
}

/** Une case qui ouvre un menu (sur l'iPhone, le menu déroulant d'iOS, accroché à la case). `menuLabel` : le nom lu par
 * VoiceOver ; `title` : l'en-tête du menu. */
export function ActionCellMenu({
  icon,
  label,
  menuLabel,
  title,
  actions,
  busy = false,
  testID,
}: {
  icon: ActionIcon;
  label: string;
  menuLabel: string;
  title?: string;
  actions: readonly MenuAction[];
  busy?: boolean;
  testID?: string;
}) {
  const { twoPerRow } = useContext(Layout);
  return (
    // La part de la rangée : le menu (sa zone de 44 pt au moins, la taille du contenu) y est centré.
    <View style={[twoPerRow ? styles.half : styles.cell, styles.slot]}>
      <ActionMenu label={menuLabel} title={title} actions={busy ? [] : actions} testID={testID}>
        <View style={styles.inner}>
          <CellContent icon={icon} label={label} disabled={false} busy={busy} />
        </View>
      </ActionMenu>
      {/* Occupée (le menu n'a plus d'actions) : la même case, immobile, lue « occupée ». */}
      {busy ? (
        <View style={styles.inner} accessible accessibilityLabel={menuLabel} accessibilityState={{ busy: true, disabled: true }}>
          <CellContent icon={icon} label={label} disabled={false} busy />
        </View>
      ) : null}
    </View>
  );
}

const styles = themedStyles(() => ({
  row: { flexDirection: "row" },
  rowWrap: { flexWrap: "wrap" },
  // Parts égales (flex: 1), l'écart du « space-around » du croquis ; minHeight (jamais height) : un libellé long passe
  // à la ligne et la case grandit.
  cell: { flex: 1, minHeight: CELL_HEIGHT },
  // Deux par rangée ; seule sur la dernière rangée, la case prend toute la largeur.
  half: { flexBasis: "50%", flexGrow: 1, minHeight: CELL_HEIGHT },
  slot: { alignItems: "center" },
  // Contenu calé en haut : pictogrammes sur une même ligne, libellés alignés même quand l'un passe sur deux lignes.
  inner: { alignItems: "center", justifyContent: "flex-start", gap: space.xs, paddingHorizontal: ACTION_CELL_PADDING, paddingVertical: 6, minHeight: CELL_HEIGHT },
  icon: { minHeight: ACTION_ICON_SIZE, minWidth: ACTION_ICON_SIZE, alignItems: "center", justifyContent: "center" },
  // Le mot : 13 pt, graisse normale, à l'encre (lisible dans les deux thèmes), le même que lib/text-fit.ts estime.
  label: { fontSize: font.caption, lineHeight: lineHeight.caption, fontWeight: weight.regular, color: color.encre, textAlign: "center" },
  labelDisabled: { color: color.acier },
}));
