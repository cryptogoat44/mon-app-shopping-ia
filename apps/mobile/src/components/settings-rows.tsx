import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { t } from "@/i18n";
import { ActionMenu } from "@/components/action-menu";
import { ChevronIcon, iconEdge } from "@/components/icons";
import { Switch } from "@/components/switch";
import { settingsGroupValues, useGroupLabelCap } from "@/components/settings-group";
import { TextSheet, type TextSheetSection } from "@/components/text-sheet";
import type { MenuAction } from "@/lib/native-menus";
import { ACCESSIBILITY_TEXT_SCALE_FROM, SETTINGS_SWITCH_WIDTH, SETTINGS_VALUE_ROW, asOneWord, settingsRowTitleMaxScale, stackedValueMaxScale, settingsValueStacked, withBreakHints } from "@/lib/text-fit";
import { couleursInterrupteur } from "@/theme/accent";
import { listRowPress, pressedStyle } from "@/theme/pressed";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Les lignes des Réglages (charte d'homogénéité ; croquis 28 « Les lignes des réglages », validé par le fondateur le
// 16 décembre 2026 : « Comme les Réglages d'iOS : groupes arrondis, lignes de 48 pt avec ›, choix affiché à droite
// (menu d'iOS). Se déconnecter → alerte au centre. » ; version 6 : blocs blancs arrondis de 18, sans filet autour).
// - SettingsGroup : le petit titre gris (facultatif), le bloc, puis UNE note (`note`) et « En savoir plus » (`more`), qui
//   ouvre une feuille avec les textes complets, mot pour mot (components/text-sheet.tsx).
// - SettingsRow : 48 pt au moins, le libellé en 16 pt ; à droite la valeur choisie (acier) et « › » pour ce qui ouvre un
//   écran, « ⌄ » pour un menu ; ou un interrupteur (`switchValue`), les couleurs communes (theme/accent.ts, R14). Une
//   phrase d'aide facultative, visible, sous la ligne, dans le bloc (choix éclairé : jamais un simple indice VoiceOver).
// - SettingsAccountRow : la ligne du compte, en tête des Réglages (photo de 48, nom, @nom, « Modifier le profil »).
// - SettingsLine : la place d'une ligne, avec son filet au-dessus. Une ligne faite ailleurs s'y pose (« Nous
//   contacter ») ; le filet de la première ligne visible est caché par le haut du bloc : un réglage qui ne montre rien
//   (serveur d'avant) ne laisse ni ligne ni filet, et chaque réglage peut vivre dans son propre composant.
// - SettingsDestructiveRow : « Se déconnecter », centré, en rouge, seul dans son bloc ; l'écran demande ensuite
//   l'alerte au centre (lib/confirm.ts, R3).
// - `menu` : un choix parmi plusieurs (Langue, Apparence, « Qui peut… » ; R2, croquis 28 « choix affiché à droite (menu
//   d'iOS) ») : la valeur choisie à droite, et toucher la ligne ouvre le menu d'iOS accroché à elle (coche sur le choix
//   en cours) ; ailleurs, la feuille commune des menus (components/action-menu.tsx) ;
// - une valeur seule (`value` sans `onPress`) : une ligne à lire (« Nom d'utilisateur  @nora »), sans « › » ni rôle.

/** « En savoir plus » d'un groupe : la feuille et ses textes complets. */
export interface SettingsMore {
  /** Le titre de la feuille (par défaut, celui du groupe). */
  title?: string;
  sections: readonly TextSheetSection[];
}

/** Un groupe de Réglages : son titre, ses lignes dans un bloc, puis sa note. */
export function SettingsGroup({ label, note, more, first = false, children }: { label?: string; note?: string; more?: SettingsMore; first?: boolean; children: ReactNode }) {
  // Le titre : plafonné pour qu'aucun mot ne se coupe (components/settings-group.tsx).
  const labelCap = useGroupLabelCap(label ?? "");
  return (
    <View style={[styles.group, first ? styles.groupFirst : null]}>
      {label ? (
        <Text style={styles.groupLabel} accessibilityRole="header" maxFontSizeMultiplier={labelCap}>
          {label}
        </Text>
      ) : null}
      <View style={styles.card}>
        <View style={styles.lines}>{children}</View>
      </View>
      {note || more ? <GroupNote note={note} more={more} label={label} /> : null}
    </View>
  );
}

/** La note d'un groupe. Avec « En savoir plus » : tout le texte se touche (jamais un mot de 13 pt à viser). */
function GroupNote({ note, more, label }: { note?: string; more?: SettingsMore; label?: string }) {
  const [open, setOpen] = useState(false);
  const { fontScale } = useWindowDimensions();
  // D'un seul tenant (jamais « En » seul au bout d'une ligne), sauf en très grand texte, où il ne tiendrait plus.
  const moreLabel = fontScale < ACCESSIBILITY_TEXT_SCALE_FROM ? asOneWord(t.common.learnMore) : t.common.learnMore;
  if (!more) return <Text style={[styles.note, styles.noteAlone]}>{note}</Text>;
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={note ? `${note} ${t.common.learnMore}` : t.common.learnMore}
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        hitSlop={NOTE_HIT_SLOP}
        style={({ pressed }) => [styles.noteZone, pressed ? pressedStyle : null]}
      >
        <Text style={styles.note}>
          {note ? `${note} ` : null}
          <Text style={styles.noteMore}>{moreLabel}</Text>
        </Text>
      </Pressable>
      <TextSheet visible={open} onClose={() => setOpen(false)} title={more.title ?? label ?? t.common.learnMore} sections={more.sections} />
    </>
  );
}

/** Une note d'une ligne fait 26 pt : 44 sous le doigt, pris dans les 28 de vide avant le groupe suivant, jamais sur la
 * dernière ligne du bloc. */
const NOTE_HIT_SLOP = { top: 0, bottom: 18 };

/** La place d'une ligne dans un groupe, avec son filet au-dessus (celui de la première est caché par le bloc). */
export function SettingsLine({ children }: { children: ReactNode }) {
  return (
    <View>
      {children}
      <View pointerEvents="none" style={styles.divider} />
    </View>
  );
}

/** La photo de la ligne du compte (l'écran la dessine à cette taille). */
const ACCOUNT_AVATAR = 48;

/** La ligne du compte, en tête des Réglages : la photo (48), le nom, le @nom, et « Modifier le profil › ». */
export function SettingsAccountRow({ avatar, name, handle, detail, onPress, testID }: { avatar: ReactNode; name: string; handle?: string; detail: string; onPress: () => void; testID?: string }) {
  const { width, fontScale } = useWindowDimensions();
  // Le texte agrandi : « Modifier le profil » passe sous le nom plutôt que de l'écraser.
  const stacked = settingsValueStacked(width - ACCOUNT_AVATAR - space.cell, fontScale, name.length > (handle ?? "").length ? name : (handle ?? ""), detail, true);
  return (
    <SettingsLine>
      <Pressable
        {...listRowPress}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={[name, handle, detail].filter(Boolean).join(", ")}
        testID={testID}
        style={({ pressed }) => [styles.row, styles.accountRow, pressed ? pressedStyle : null]}
      >
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {avatar}
        </View>
        <View style={styles.accountText}>
          <Text style={styles.accountName} numberOfLines={stacked ? undefined : 1}>
            {name}
          </Text>
          {handle ? (
            <Text style={styles.accountHandle} numberOfLines={stacked ? undefined : 1}>
              {handle}
            </Text>
          ) : null}
          {stacked ? <Text style={styles.stackValue}>{detail}</Text> : null}
        </View>
        {stacked ? null : (
          <Text style={styles.accountDetail} numberOfLines={1}>
            {detail}
          </Text>
        )}
        <RowSign direction="right" />
      </Pressable>
    </SettingsLine>
  );
}

/** Le signe au bout d'une ligne : « › » ouvre un écran, « ⌄ » un menu. */
function RowSign({ direction }: { direction: "right" | "down" }) {
  return (
    <View style={direction === "down" ? styles.signDown : styles.signNext}>
      <ChevronIcon direction={direction} size={SETTINGS_VALUE_ROW.chevron} tint={color.acier} />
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
      /** Ouvre un écran : « › » à droite, et la valeur choisie avant lui (« Système »). */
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
      <SettingsLine>
        <View style={styles.row}>
          {/* VoiceOver s'arrête une fois, sur l'interrupteur, qui porte le libellé. Plus grande taille du texte : le titre ne
              grandit que tant que chacun de ses mots tient à côté de l'interrupteur (lib/text-fit.ts). */}
          <Text style={styles.title} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" maxFontSizeMultiplier={settingsRowTitleMaxScale(width, props.title, SETTINGS_SWITCH_WIDTH + space.sm)}>
            {props.title}
          </Text>
          <Switch accessibilityLabel={props.title} value={on} disabled={props.switchDisabled} onValueChange={props.onSwitchChange} testID={props.testID} {...couleursInterrupteur(on)} />
        </View>
        {footnote}
      </SettingsLine>
    );
  }
  if (props.menu !== undefined) return <MenuRow title={props.title} value={props.value} menu={props.menu} footnote={footnote} testID={props.testID} />;
  if (props.onPress === undefined) {
    return (
      <SettingsLine>
        <View style={styles.row} testID={props.testID}>
          <TitleAndValue title={props.title} value={props.value} chevron={false} valueLines={1} />
        </View>
        {footnote}
      </SettingsLine>
    );
  }
  return (
    <SettingsLine>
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
        <RowSign direction="right" />
      </Pressable>
      {footnote}
    </SettingsLine>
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

/** Une ligne de choix (croquis 28 : « Apparence   Système ⌄ ») : toute la ligne ouvre le menu. Sur l'iPhone, le menu
 * d'iOS prend la taille de ce qu'il entoure : la largeur de la ligne, mesurée, lui est donnée. VoiceOver lit le nom
 * de la ligne et le choix en cours, puis le menu d'iOS. */
function MenuRow({ title, value, menu, footnote, testID }: { title: string; value?: string; menu: SettingsRowMenu; footnote: ReactNode; testID?: string }) {
  const [width, setWidth] = useState<number | null>(null);
  return (
    <SettingsLine>
      <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} />
      <ActionMenu
        label={value ? `${menu.label}, ${value}` : menu.label}
        title={menu.title}
        actions={menu.actions}
        testID={testID}
        style={[styles.menuTrigger, width !== null ? { width } : null]}
      >
        <View style={styles.row}>
          <TitleAndValue title={title} value={value} chevron />
          <RowSign direction="down" />
        </View>
      </ActionMenu>
      {footnote}
    </SettingsLine>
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
  group: { marginTop: space.section },
  // Le premier, sous l'en-tête.
  groupFirst: { marginTop: space.cell },
  // Point 35 (simulateur) : LE style de tous les titres des Réglages, défini une fois (components/settings-group.tsx).
  groupLabel: settingsGroupValues().label,
  card: { backgroundColor: color.surface, borderRadius: radius.photo, borderCurve: "continuous", overflow: "hidden" },
  // Remontées d'un filet : celui de la première ligne visible passe sous le bord du bloc, qui le coupe.
  lines: { marginTop: -StyleSheet.hairlineWidth },
  // Du texte de la ligne jusqu'au bord droit du bloc.
  divider: { position: "absolute", top: 0, left: space.md, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: color.filet },
  row: { minHeight: size.settingsRow, paddingHorizontal: space.md, flexDirection: "row", alignItems: "center", gap: space.sm },
  rowCentered: { justifyContent: "center" },
  // « › » et « ⌄ » finissent par leur DESSIN (components/icons.tsx, iconEdge) sous la valeur et les interrupteurs des autres lignes.
  signNext: { marginRight: -iconEdge("next", SETTINGS_VALUE_ROW.chevron) },
  signDown: { marginRight: -iconEdge("down", SETTINGS_VALUE_ROW.chevron) },
  // Le déclencheur du menu : toute la ligne (la zone de 44 pt du menu, étirée sur la largeur).
  menuTrigger: { alignItems: "stretch", justifyContent: "center" },
  title: { flex: 1, paddingVertical: space.sm, fontSize: font.button, lineHeight: lineHeight.button, color: color.encre },
  value: { flexShrink: 1, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier, textAlign: "right" },
  // Point 51 : le titre puis, dessous, sa valeur (alignée à gauche, comme les Réglages d'iOS au très grand texte).
  stack: { flex: 1, paddingVertical: space.xs },
  stackTitle: { fontSize: font.button, lineHeight: lineHeight.button, color: color.encre },
  stackValue: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  footnote: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, paddingHorizontal: space.md, paddingBottom: space.cell, marginTop: -space.xs },
  destructive: { fontSize: font.button, lineHeight: lineHeight.button, color: color.danger, textAlign: "center" },
  // La note du groupe, sous le bloc, alignée sur le texte des lignes.
  note: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  noteAlone: { paddingHorizontal: space.md, paddingTop: space.sm },
  noteZone: { paddingHorizontal: space.md, paddingTop: space.sm },
  noteMore: { fontWeight: weight.semibold, color: color.encre },
  accountRow: { minHeight: ACCOUNT_AVATAR + 2 * space.cell, paddingVertical: space.cell, gap: space.cell },
  accountText: { flex: 1, minWidth: 0 },
  accountName: { fontSize: font.button, lineHeight: lineHeight.button, fontWeight: weight.semibold, color: color.encre },
  accountHandle: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  accountDetail: { flexShrink: 0, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier, marginRight: -space.xs },
}));
