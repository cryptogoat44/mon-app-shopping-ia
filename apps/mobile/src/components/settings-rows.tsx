import { Children, Fragment, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { ActionMenu } from "@/components/action-menu";
import { ChevronIcon } from "@/components/icons";
import { Switch } from "@/components/switch";
import { settingsGroupValues, useGroupLabelCap } from "@/components/settings-group";
import type { MenuAction } from "@/lib/native-menus";
import { SETTINGS_SWITCH_WIDTH, SETTINGS_VALUE_ROW, settingsRowTitleMaxScale, stackedValueMaxScale, settingsValueStacked, withBreakHints } from "@/lib/text-fit";
import { couleursInterrupteur } from "@/theme/accent";
import { listRowPress, pressedStyle } from "@/theme/pressed";
import { color, font, getActiveScheme, lineHeight, radius, size, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Les lignes des Réglages (charte d'homogénéité ; croquis 28 « Les lignes des réglages », validé par le fondateur le
// 16 décembre 2026 : « Comme les Réglages d'iOS : groupes arrondis, lignes de 48 pt avec ›, choix affiché à droite
// (menu d'iOS). Se déconnecter → alerte au centre. »).
// - SettingsGroup : le surtitre en capitales (facultatif), puis la carte arrondie (`radius.card`) sur la surface ; un
//   filet fin entre les lignes ; en thème clair, un filet autour (la surface blanche sur le fond presque blanc).
// - SettingsRow : 48 pt au moins, le libellé en 16 pt, à droite la valeur choisie (acier) et « › » ; ou un
//   interrupteur (`switchValue`), les couleurs communes (theme/accent.ts, R14). Une phrase d'aide facultative, visible,
//   sous la ligne, dans la carte (choix éclairé : jamais un simple indice VoiceOver).
// - SettingsDestructiveRow : « Se déconnecter », centré, en rouge, seul dans sa carte ; l'écran demande ensuite
//   l'alerte au centre (lib/confirm.ts, R3).
// components/settings-group.tsx (lignes de 44 pt) reste pour les réglages pas encore passés à ces lignes.
// Ajouts compatibles du groupe « compte » (16 décembre 2026), pour l'écran Réglages :
// - `menu` : un choix parmi plusieurs (Langue, Apparence, le format d'un export ; R2, croquis 28 « choix affiché à
//   droite (menu d'iOS) ») : la valeur choisie à droite, et toucher la ligne ouvre le menu d'iOS accroché à elle (coche
//   sur le choix en cours) ; ailleurs, la feuille commune des menus (components/action-menu.tsx) ;
// - une valeur seule (`value` sans `onPress`) : une ligne à lire (« Nom d'utilisateur  @nora »), sans « › » ni rôle.

/** Un groupe de Réglages : son surtitre, puis ses lignes dans une carte. Les enfants vides ne laissent ni ligne ni
 * filet. */
export function SettingsGroup({ label, children }: { label?: string; children: ReactNode }) {
  const rows = Children.toArray(children);
  // Le surtitre : plafonné pour qu'aucun mot ne se coupe, en capitales espacées (components/settings-group.tsx).
  const labelCap = useGroupLabelCap(label ?? "");
  return (
    <View style={styles.group}>
      {label ? (
        <Text style={styles.groupLabel} accessibilityRole="header" maxFontSizeMultiplier={labelCap}>
          {label}
        </Text>
      ) : null}
      <View style={styles.card}>
        {rows.map((row, index) => (
          <Fragment key={index}>
            {index > 0 ? <View style={styles.divider} /> : null}
            {row}
          </Fragment>
        ))}
      </View>
    </View>
  );
}

type SettingsRowProps = {
  title: string;
  /** Une phrase d'aide sous la ligne, visible (13 pt acier). */
  footnote?: string;
  testID?: string;
} & (
  | {
      /** Ouvre un écran ou un menu : « › » à droite, et la valeur choisie avant lui (« Système »). */
      onPress: () => void;
      value?: string;
      accessibilityHint?: string;
      switchValue?: undefined;
      menu?: undefined;
    }
  | {
      /** Un interrupteur : sa valeur et ce qu'il fait quand on le bascule. */
      switchValue: boolean;
      onSwitchChange: (value: boolean) => void;
      /** Un envoi en cours : l'interrupteur attend (il le dit à VoiceOver). */
      switchDisabled?: boolean;
      onPress?: undefined;
      menu?: undefined;
    }
  | {
      /** Un choix parmi plusieurs : le menu (iPhone : celui d'iOS, accroché à la ligne). `value` : le choix en cours. */
      menu: SettingsRowMenu;
      value?: string;
      onPress?: undefined;
      switchValue?: undefined;
    }
  | {
      /** Une valeur à lire seulement : ni « › », ni rôle de bouton. */
      value: string;
      onPress?: undefined;
      switchValue?: undefined;
      menu?: undefined;
    }
);

/** Le menu d'une ligne de choix : son nom pour VoiceOver (« Apparence »), son en-tête (facultatif), ses choix. */
export interface SettingsRowMenu {
  label: string;
  title?: string;
  actions: readonly MenuAction[];
}

/** Une ligne de Réglages (croquis 28). */
export function SettingsRow(props: SettingsRowProps) {
  const { width } = useWindowDimensions();
  const footnote = props.footnote ? <Text style={styles.footnote}>{props.footnote}</Text> : null;
  if (props.switchValue !== undefined) {
    const on = props.switchValue;
    return (
      <View>
        <View style={styles.row}>
          {/* VoiceOver s'arrête une fois, sur l'interrupteur, qui porte le libellé. Plus grande taille du texte : le titre ne
              grandit que tant que chacun de ses mots tient à côté de l'interrupteur (lib/text-fit.ts). */}
          <Text style={styles.title} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" maxFontSizeMultiplier={settingsRowTitleMaxScale(width, props.title, SETTINGS_SWITCH_WIDTH + space.sm)}>
            {props.title}
          </Text>
          <Switch accessibilityLabel={props.title} value={on} disabled={props.switchDisabled} onValueChange={props.onSwitchChange} testID={props.testID} {...couleursInterrupteur(on)} />
        </View>
        {footnote}
      </View>
    );
  }
  if (props.menu !== undefined) return <MenuRow title={props.title} value={props.value} menu={props.menu} footnote={footnote} testID={props.testID} />;
  if (props.onPress === undefined) {
    return (
      <View>
        <View style={styles.row} testID={props.testID}>
          <TitleAndValue title={props.title} value={props.value} chevron={false} valueLines={1} />
        </View>
        {footnote}
      </View>
    );
  }
  return (
    <View>
      <Pressable
        {...listRowPress}
        onPress={props.onPress}
        accessibilityRole="button"
        accessibilityLabel={props.title}
        accessibilityValue={props.value ? { text: props.value } : undefined}
        accessibilityHint={props.accessibilityHint}
        testID={props.testID}
        style={({ pressed }) => [styles.row, pressed ? pressedStyle : null]}
      >
        <TitleAndValue title={props.title} value={props.value} chevron />
        <ChevronIcon direction="right" size={16} tint={color.acier} strokeWidth={2} />
      </Pressable>
      {footnote}
    </View>
  );
}

/** Le titre d'une ligne et sa valeur. Recette du build 12 dans le simulateur (point 51, 17 décembre 2026) : au très
 * grand texte, « Nom d'utilisateur » s'écrivait une lettre par ligne (la valeur, sur une ligne, prenait toute la place
 * et le titre, qui partait de zéro, n'en gardait plus). Charte R20 : la valeur passe SOUS le titre (comme les Réglages
 * d'iOS aux tailles d'accessibilité) dès que les deux ne tiennent plus côte à côte, décidé avant de dessiner d'après la
 * largeur de l'écran et la taille du texte (lib/text-fit.ts, settingsValueStacked) ; empilée, la valeur passe à la
 * ligne plutôt que d'être coupée. `valueLines` : côte à côte, la valeur seule sur une ligne (une valeur à lire). */
function TitleAndValue({ title, value, chevron, valueLines }: { title: string; value?: string; chevron: boolean; valueLines?: number }) {
  const { width, fontScale } = useWindowDimensions();
  if (!settingsValueStacked(width, fontScale, title, value, chevron)) {
    return (
      <>
        <Text style={styles.title} maxFontSizeMultiplier={settingsRowTitleMaxScale(width, title, chevron ? SETTINGS_VALUE_ROW.chevron + SETTINGS_VALUE_ROW.gap : 0)}>{title}</Text>
        {value ? (
          <Text style={styles.value} numberOfLines={valueLines}>
            {value}
          </Text>
        ) : null}
      </>
    );
  }
  // Recette du build 12 dans le simulateur (point 63, 18 décembre 2026) : aux deux plus grandes tailles, l'identifiant
  // était coupé au milieu d'une suite de lettres (« @iphone_l_ec9 / 31e »). Empilée, la valeur peut passer à la ligne
  // après un « _ » ou un « . » (indices invisibles, lib/text-fit.ts, withBreakHints) ; et si un morceau ne tient toujours
  // pas sur la ligne, la valeur grandit moins (stackedValueMaxScale) : jamais un morceau coupé. VoiceOver lit la valeur
  // telle quelle.
  const hinted = withBreakHints(value ?? "");
  return (
    <View style={styles.stack}>
      {/* Recette AX5 (375 points) : le titre empilé ne grandit que tant que chacun de ses mots tient sur la ligne. */}
      <Text style={styles.stackTitle} maxFontSizeMultiplier={settingsRowTitleMaxScale(width, title, chevron ? SETTINGS_VALUE_ROW.chevron + SETTINGS_VALUE_ROW.gap : 0)}>{title}</Text>
      <Text style={styles.stackValue} accessibilityLabel={value} maxFontSizeMultiplier={stackedValueMaxScale(width, hinted, chevron)}>
        {hinted}
      </Text>
    </View>
  );
}

/** Une ligne de choix (croquis 28 : « Apparence   Système › ») : toute la ligne ouvre le menu. Sur l'iPhone, le menu
 * d'iOS prend la taille de ce qu'il entoure : la largeur de la ligne, mesurée, lui est donnée. VoiceOver lit le nom
 * de la ligne et le choix en cours, puis le menu d'iOS. */
function MenuRow({ title, value, menu, footnote, testID }: { title: string; value?: string; menu: SettingsRowMenu; footnote: ReactNode; testID?: string }) {
  const [width, setWidth] = useState<number | null>(null);
  return (
    <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      <ActionMenu
        label={value ? `${menu.label}, ${value}` : menu.label}
        title={menu.title}
        actions={menu.actions}
        testID={testID}
        style={[styles.menuTrigger, width !== null ? { width } : null]}
      >
        <View style={styles.row}>
          <TitleAndValue title={title} value={value} chevron />
          <ChevronIcon direction="right" size={16} tint={color.acier} strokeWidth={2} />
        </View>
      </ActionMenu>
      {footnote}
    </View>
  );
}

/** « Se déconnecter » (croquis 28) : seul dans sa carte, centré, en rouge. */
export function SettingsDestructiveRow({ title, onPress, testID }: { title: string; onPress: () => void; testID?: string }) {
  const { width } = useWindowDimensions();
  return (
    <View style={[styles.group, styles.card]}>
      <Pressable onPress={onPress} accessibilityRole="button" testID={testID} style={({ pressed }) => [styles.row, styles.rowCentered, pressed ? pressedStyle : null]}>
        <Text style={styles.destructive} maxFontSizeMultiplier={settingsRowTitleMaxScale(width, title)}>{title}</Text>
      </Pressable>
    </View>
  );
}

const styles = themedStyles(() => ({
  group: { marginTop: space.md + space.sm },
  // Croquis 28 : 13 pt en capitales, acier, un peu espacé, aligné sur le texte des lignes. Point 35 (simulateur) : LE
  // style de tous les titres des Réglages, défini une fois (components/settings-group.tsx).
  groupLabel: settingsGroupValues().label,
  card: {
    backgroundColor: color.surface,
    borderRadius: radius.card,
    borderCurve: "continuous",
    overflow: "hidden",
    borderWidth: getActiveScheme() === "light" ? StyleSheet.hairlineWidth : 0,
    borderColor: color.filet,
  },
  // Croquis 28 : le filet va d'un bord à l'autre de la carte.
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: color.filet },
  row: { minHeight: size.settingsRow, paddingHorizontal: 14, paddingVertical: space.xs, flexDirection: "row", alignItems: "center", gap: space.sm },
  rowCentered: { justifyContent: "center" },
  // Le déclencheur du menu : toute la ligne (la zone de 44 pt du menu, étirée sur la largeur).
  menuTrigger: { alignItems: "stretch", justifyContent: "center" },
  title: { flex: 1, fontSize: font.button, lineHeight: lineHeight.button, color: color.encre },
  value: { flexShrink: 1, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier, textAlign: "right" },
  // Point 51 : le titre puis, dessous, sa valeur (alignée à gauche, comme les Réglages d'iOS au très grand texte).
  stack: { flex: 1, paddingVertical: space.xs },
  stackTitle: { fontSize: font.button, lineHeight: lineHeight.button, color: color.encre },
  stackValue: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  footnote: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, paddingHorizontal: 14, paddingBottom: 12, marginTop: -space.xs },
  destructive: { fontSize: font.button, lineHeight: lineHeight.button, color: color.danger, textAlign: "center" },
}));
