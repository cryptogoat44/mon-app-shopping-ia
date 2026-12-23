import type { ReactNode } from "react";
import { Pressable, Text, View, useWindowDimensions, type StyleProp, type ViewStyle } from "react-native";
import { ActionMenu } from "@/components/action-menu";
import { ChevronIcon } from "@/components/icons";
import type { MenuAction } from "@/lib/native-menus";
import { headingLevel } from "@/lib/site-layout";
import { sectionTitleMaxScale } from "@/lib/text-fit";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, serifFont, serifLineHeight, size, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// LE titre d'une partie (version 6) : « Récemment spottées », « Mes collections », « Autres propositions ». En police
// éditoriale de 20 ; 28 pt au-dessus, 12 au-dessous. Sur la même ligne, à droite, une seule chose :
// - `action` : un mot en 15 (« Tout voir ») qui agit ou ouvre un écran ;
// - `menu` : la valeur choisie et « ⌄ » (« Récentes ⌄ ») : le menu d'iOS accroché au mot (components/action-menu.tsx) ;
// - `right` : une ou deux icônes nues (HeaderButton, components/screen-header.tsx), leur dessin sur la marge.
// Le mot et les icônes gardent 44 pt sous le doigt sans grandir la ligne. Texte agrandi : aucun mot du titre n'est coupé
// (lib/text-fit.ts) ; la droite passe dessous si elle ne tient plus à côté.

export interface SectionTitleProps {
  title: string;
  /** Un nombre ou deux mots après le titre, en 13 gris. */
  detail?: string;
  action?: { label: string; onPress: () => void; accessibilityLabel?: string; testID?: string };
  menu?: { label: string; value: string; title?: string; actions: readonly MenuAction[]; testID?: string };
  right?: ReactNode;
  /** Le titre ouvre un écran : il est touchable et suivi de « › » (« Enregistrements › »). */
  open?: { onPress: () => void; accessibilityHint?: string; testID?: string };
  /** La première partie d'un écran, ou une ligne qui reste collée en haut : pas de vide au-dessus. */
  first?: boolean;
  testID?: string;
  /** Placement seulement (marges). */
  style?: StyleProp<ViewStyle>;
}

export function SectionTitle({ title, detail, action, menu, right, open, first = false, testID, style }: SectionTitleProps) {
  const { width } = useWindowDimensions();
  const beside = action?.label ?? menu?.value ?? detail;
  const heading = (
    <Text style={styles.title} accessibilityRole={open ? undefined : "header"} {...(open ? null : headingLevel(2))} maxFontSizeMultiplier={sectionTitleMaxScale(width, title, beside ? { text: beside, size: font.secondary, gap: space.md } : undefined, 0, font.part)}>
      {title}
    </Text>
  );
  return (
    <View style={[styles.row, first ? styles.first : null, style]} testID={testID}>
      {/* Le titre et son détail, plus petit, sur la même ligne d'écriture. */}
      {open ? (
        <Pressable onPress={open.onPress} style={withPressed([styles.words, styles.open])} accessibilityRole="button" accessibilityLabel={title} accessibilityHint={open.accessibilityHint} testID={open.testID}>
          {heading}
          <ChevronIcon direction="right" size={16} tint={color.acier} />
        </Pressable>
      ) : (
        <View style={styles.words}>
          {heading}
          {detail ? <Text style={styles.detail}>{detail}</Text> : null}
        </View>
      )}
      {action ? (
        <Pressable onPress={action.onPress} style={withPressed([styles.side, styles.zone])} accessibilityRole="button" accessibilityLabel={action.accessibilityLabel ?? action.label} testID={action.testID}>
          <Text style={styles.word}>{action.label}</Text>
        </Pressable>
      ) : menu ? (
        <View style={styles.side}>
          {/* VoiceOver lit aussi la valeur en cours : le menu d'iOS cache le mot dessiné. */}
          <ActionMenu label={`${menu.label}, ${menu.value}`} title={menu.title} actions={menu.actions} testID={menu.testID}>
            <View style={styles.menu}>
              <Text style={styles.word}>{menu.value}</Text>
              <ChevronIcon direction="down" size={14} tint={color.encre} />
            </View>
          </ActionMenu>
        </View>
      ) : right ? (
        <View style={[styles.side, styles.icons]}>{right}</View>
      ) : null}
    </View>
  );
}

/** Une zone de 44 pt posée sur une ligne de 30 : elle dépasse de 7 au-dessus et au-dessous. */
const OVERHANG = -(size.touchTarget - serifLineHeight.part) / 2;
/** Une icône de 24 au milieu de sa zone de 44 : son dessin tombe sur la marge. */
const ICON_OVERHANG = -space.cell;

const styles = themedStyles(() => ({
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: space.sm, marginTop: space.section, marginBottom: space.cell },
  first: { marginTop: 0 },
  title: { flexShrink: 1, fontFamily: serifFont, fontWeight: "500", fontSize: font.part, lineHeight: serifLineHeight.part, color: color.encre },
  words: { flexShrink: 1, flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: space.sm },
  open: { flexWrap: "nowrap", alignItems: "center", columnGap: space.xs, minHeight: size.touchTarget, marginVertical: OVERHANG },
  detail: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  side: { marginLeft: "auto", marginVertical: OVERHANG },
  zone: { minHeight: size.touchTarget, justifyContent: "center" },
  icons: { flexDirection: "row", marginRight: ICON_OVERHANG },
  // (le « ⌄ », au milieu de son carré de 14, vient sur la marge)
  menu: { flexDirection: "row", alignItems: "center", gap: space.xs, marginRight: -3 },
  word: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
}));
