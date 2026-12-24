import { useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View, useWindowDimensions, type AccessibilityRole, type StyleProp, type ViewStyle } from "react-native";
import { Link, type Href } from "expo-router";
import { ActionMenu } from "@/components/action-menu";
import { ChevronIcon, ExternalLinkIcon, iconEdge } from "@/components/icons";
import { LinkPressable } from "@/components/link-pressable";
import type { MenuAction } from "@/lib/native-menus";
import { asOneWord, contentWidth, lineValueStacked, sideBySideMaxScale, widestWord, wordSafeMaxScale } from "@/lib/text-fit";
import { listRowPress, pressedStyle } from "@/theme/pressed";
import { color, font, lineHeight, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// LA ligne d'action (version 6) : « Plus disponible ? », « Une autre pièce de cette vidéo », « Publication de Camille »…
// Du texte de 15 sur 48 pt de haut, posé sur la page, sans fond ni cadre ; un filet fin entre deux lignes seulement
// (ActionLines). Le signe du bout dit ce qui va se passer, toujours le même :
// - « next » (›) : on avance dans l'app ; - « leave » (carré fléché) : on quitte l'app pour la boutique ;
// - « ⌄ » : un menu s'ouvre (donner `menu` au lieu de `onPress`) ; - « none » : l'action se fait tout de suite.

export interface ActionLineProps {
  label: string;
  onPress?: () => void;
  /** Le menu ouvert par la ligne (iPhone : celui d'iOS, accroché à elle). */
  menu?: { label?: string; title?: string; actions: readonly MenuAction[] };
  sign?: "next" | "leave" | "none";
  /** Une précision sous le mot, en 13 gris. */
  detail?: string;
  /** La valeur en cours, à droite, en gris (« Récentes »). */
  value?: string;
  /** La valeur a été choisie par la personne : à l'encre. Sans elle : une valeur par défaut, ou « Choisir », en gris. */
  valueChosen?: boolean;
  /** La valeur est un prix : à l'encre, demi-gras, chiffres de même largeur. */
  valueIsPrice?: boolean;
  /** Devant le mot : une icône de 24, ou une vignette de 40. Muette pour VoiceOver. */
  leading?: ReactNode;
  destructive?: boolean;
  disabled?: boolean;
  /** L'action est en cours : une roue au bout de la ligne, dite « occupé » par VoiceOver, et la ligne ne se touche plus. */
  busy?: boolean;
  /** Une ligne qui déplie ce qui la suit : « ⌄ », retourné une fois dépliée ; VoiceOver dit l'état. */
  expanded?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  accessibilityRole?: AccessibilityRole;
  /** Un écran de l'app ouvert par un VRAI lien (sur le site : nouvel onglet, adresse au survol), à la place d'`onPress`. */
  href?: Href;
  testID?: string;
}

/** La place du signe et de la vignette, avec leur écart. */
const LEAVE_SIZE = 18;
const SIGN_ROOM = LEAVE_SIZE + space.cell;
const LEADING_ROOM = 40 + space.cell;

/** Des lignes l'une sous l'autre : le filet du haut de la première est coupé, une ligne qui ne montre rien ne laisse
 * aucun filet. */
export function ActionLines({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.lines, style]}>
      <View style={styles.stack}>{children}</View>
    </View>
  );
}

export function ActionLine({ label, onPress, menu, sign = "next", detail, value, valueChosen = false, valueIsPrice = false, leading, destructive = false, disabled: unavailable = false, busy = false, expanded, accessibilityLabel, accessibilityHint, accessibilityRole, href, testID }: ActionLineProps) {
  const disabled = unavailable || busy;
  const tint = disabled ? color.acier : destructive ? color.danger : color.encre;
  // Très grand texte : le mot passe à la ligne entre ses mots, jamais au milieu d'un mot.
  const { width, fontScale } = useWindowDimensions();
  const room = contentWidth(width) - SIGN_ROOM - (leading ? LEADING_ROOM : 0);
  // La valeur passe sous le mot quand les deux ne tiennent plus côte à côte ; à droite, elle compte dans la place du mot.
  const stacked = value !== undefined && lineValueStacked(room, fontScale, label, value, space.cell);
  const labelCap =
    value !== undefined && !stacked
      ? sideBySideMaxScale(room, [{ text: widestWord(label), size: font.secondary }, { text: asOneWord(value), size: font.secondary }], space.cell)
      : wordSafeMaxScale(label, font.secondary, room);
  const spoken = accessibilityLabel ?? [label, value, detail].filter(Boolean).join(", ");
  const content = (
    <>
      {leading ? (
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {leading}
        </View>
      ) : null}
      <View style={styles.text}>
        <Text style={[styles.label, { color: tint }]} maxFontSizeMultiplier={labelCap}>
          {label}
        </Text>
        {stacked ? (
          <Text style={[styles.value, valueChosen ? styles.valueChosen : null, valueIsPrice ? styles.price : null, styles.valueBelow]} maxFontSizeMultiplier={wordSafeMaxScale(value, font.secondary, room)}>
            {value}
          </Text>
        ) : null}
        {detail ? <Text style={styles.detail}>{detail}</Text> : null}
      </View>
      {value && !stacked ? (
        <Text style={[styles.value, valueChosen ? styles.valueChosen : null, valueIsPrice ? styles.price : null]} maxFontSizeMultiplier={labelCap}>
          {value}
        </Text>
      ) : null}
      {busy ? (
        <ActivityIndicator color={color.acier} />
      ) : menu || expanded !== undefined ? (
        <View style={styles.down}>
          <ChevronIcon direction={expanded ? "up" : "down"} size={16} tint={color.acier} />
        </View>
      ) : sign === "next" ? (
        <View style={styles.next}>
          <ChevronIcon direction="right" size={16} tint={color.acier} />
        </View>
      ) : sign === "leave" ? (
        <View style={styles.leave}>
          <ExternalLinkIcon size={LEAVE_SIZE} tint={color.acier} />
        </View>
      ) : null}
    </>
  );
  return (
    <View>
      {menu ? (
        // Le menu d'iOS cache les mots dessinés : son nom dit aussi la valeur, la précision et l'indice.
        <LineMenu
          label={[menu.label ? [menu.label, value, detail].filter(Boolean).join(", ") : spoken, accessibilityHint].filter(Boolean).join(". ")}
          title={menu.title}
          actions={menu.actions}
          disabled={disabled}
          testID={testID}
        >
          {content}
        </LineMenu>
      ) : href !== undefined && !disabled ? (
        <Link href={href} asChild>
          <LinkPressable accessibilityRole="link" accessibilityLabel={spoken} accessibilityHint={accessibilityHint} testID={testID}>
            <View style={styles.row}>{content}</View>
          </LinkPressable>
        </Link>
      ) : (
        <Pressable
          {...listRowPress}
          onPress={onPress}
          disabled={disabled}
          accessibilityRole={accessibilityRole ?? (sign === "leave" ? "link" : "button")}
          accessibilityLabel={spoken}
          accessibilityHint={accessibilityHint}
          accessibilityState={{ disabled, expanded, busy }}
          aria-expanded={expanded}
          testID={testID}
          style={({ pressed }) => [styles.row, pressed ? pressedStyle : null]}
        >
          {content}
        </Pressable>
      )}
      <View pointerEvents="none" style={styles.divider} />
    </View>
  );
}

/** Le menu d'iOS prend la taille de ce qu'il entoure : la largeur de la ligne, mesurée, lui est donnée (comme les lignes
 * des Réglages, components/settings-rows.tsx). Au premier rendu, pas encore mesurée : celle du contenu de l'écran
 * (lib/cell-width.ts : sans largeur, le menu d'iOS se dessine trop étroit et y reste). */
function LineMenu({ label, title, actions, disabled, testID, children }: { label: string; title?: string; actions: readonly MenuAction[]; disabled: boolean; testID?: string; children: ReactNode }) {
  const { width: windowWidth } = useWindowDimensions();
  const [measured, setMeasured] = useState<number | null>(null);
  const width = measured ?? Math.floor(contentWidth(windowWidth));
  // Désactivée : la même ligne, sans menu ; VoiceOver la dit estompée.
  if (disabled) {
    return (
      <Pressable disabled accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: true }} testID={testID} style={styles.row}>
        {children}
      </Pressable>
    );
  }
  return (
    <>
      <View onLayout={(event) => setMeasured(event.nativeEvent.layout.width)} />
      <ActionMenu label={label} title={title} actions={actions} testID={testID} style={[styles.menuTrigger, { width }]}>
        <View style={styles.row}>{children}</View>
      </ActionMenu>
    </>
  );
}

const styles = themedStyles(() => ({
  lines: { overflow: "hidden" },
  stack: { marginTop: -StyleSheet.hairlineWidth },
  row: { minHeight: size.settingsRow, paddingVertical: space.sm, flexDirection: "row", alignItems: "center", gap: space.cell },
  text: { flex: 1, minWidth: 0 },
  label: { fontSize: font.secondary, lineHeight: lineHeight.secondary },
  detail: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  value: { flexShrink: 1, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier, textAlign: "right" },
  valueChosen: { color: color.encre },
  price: { fontWeight: weight.semibold, color: color.encre, fontVariant: ["tabular-nums"] },
  valueBelow: { textAlign: "left" },
  // Les signes finissent sur la marge par leur DESSIN, pas par leur boîte (components/icons.tsx, iconEdge).
  next: { marginRight: -iconEdge("next", 16) },
  down: { marginRight: -iconEdge("down", 16) },
  leave: { marginRight: -iconEdge("leave", LEAVE_SIZE) },
  menuTrigger: { alignItems: "stretch", justifyContent: "center" },
  divider: { position: "absolute", top: 0, left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: color.filet },
}));
