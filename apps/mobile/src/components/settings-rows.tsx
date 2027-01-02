import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { t } from "@/i18n";
import { ActionMenu } from "@/components/action-menu";
import { ErrorMessage } from "@/components/error-message";
import { ChevronIcon, iconEdge } from "@/components/icons";
import { keepDatesTogether } from "@/lib/format";
import { Switch } from "@/components/switch";
import { settingsGroupValues, useGroupLabelCap } from "@/components/settings-group";
import { TextSheet, type TextSheetSection } from "@/components/text-sheet";
import type { MenuAction } from "@/lib/native-menus";
import { ACCESSIBILITY_TEXT_SCALE_FROM, SETTINGS_SWITCH_WIDTH, SETTINGS_VALUE_ROW, asOneWord, contentWidth, settingsNoteMaxScale, settingsRowTitleMaxScale, stackedValueMaxScale, settingsValueStacked, withBreakHints } from "@/lib/text-fit";
import { couleursInterrupteur } from "@/theme/accent";
import { listRowPress, pressedStyle } from "@/theme/pressed";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Les lignes des Réglages (charte d'homogénéité ; croquis 28 « Les lignes des réglages », validé par le fondateur le
// 16 décembre 2026 : « Comme les Réglages d'iOS : groupes arrondis, lignes de 48 pt avec ›, choix affiché à droite
// (menu d'iOS). Se déconnecter → alerte au centre. » ; version 6 : blocs blancs arrondis de 18, sans filet autour).
// - SettingsGroup : le titre (facultatif, 15 demi-gras à l'encre), le bloc, puis UNE note grise (`note`) et « En savoir
//   plus » (`more`), qui ouvre une feuille avec les textes complets, mot pour mot (components/text-sheet.tsx).
// - SettingsRow : 48 pt au moins, le libellé en 16 pt ; à droite la valeur choisie (acier) et « › » pour ce qui ouvre un
//   écran, « ⌄ » pour un menu ; ou un interrupteur (`switchValue`), les couleurs communes (theme/accent.ts, R14). Une
//   phrase d'aide facultative, visible, sous la ligne, dans le bloc (choix éclairé : jamais un simple indice VoiceOver). Ce
//   qui se fait tout de suite (`sign: "none"`, `action`, l'aide du bloc) est en 16 demi-gras, sans signe.
// - SettingsAccountRow : la ligne du compte, en tête des Réglages (photo de 48, nom, @nom, « Modifier le profil »).
// - SettingsLine : la place d'une ligne, avec son filet au-dessus. Une ligne faite ailleurs s'y pose (« Nous
//   contacter ») ; le filet de la première ligne visible est caché par le haut du bloc : un réglage qui ne montre rien
//   (serveur d'avant) ne laisse ni ligne ni filet, et chaque réglage peut vivre dans son propre composant.
// - SettingsDestructiveRow : « Se déconnecter », en rouge, seul dans son bloc ; l'écran demande ensuite
//   l'alerte au centre (lib/confirm.ts, R3).
// - `menu` : un choix parmi plusieurs (Langue, Apparence, « Qui peut… » ; R2, croquis 28 « choix affiché à droite (menu
//   d'iOS) ») : la valeur choisie à droite, et toucher la ligne ouvre le menu d'iOS accroché à elle (coche sur le choix
//   en cours) ; ailleurs, la feuille commune des menus (components/action-menu.tsx) ;
// - ce qu'une ligne confie à son groupe : son texte complet (`detail`), rangé dans la feuille « En savoir plus » du groupe
//   dans l'ordre donné par `more.order` ; une aide avec son geste (SettingsHelp : « Ouvrir les Réglages de l'iPhone »),
//   écrite une seule fois en bas du bloc même si deux réglages la demandent (`shared` : la phrase vraie des deux) ;
// - une valeur seule (`value` sans `onPress`) : une ligne à lire (« Nom d'utilisateur  @nora »), sans « › » ni rôle.

/** « En savoir plus » d'un groupe : la feuille et ses textes complets. */
export interface SettingsMore {
  /** Le titre de la feuille (par défaut, celui du groupe). */
  title?: string;
  /** Des textes donnés par l'écran, avant ceux des lignes. */
  sections?: readonly TextSheetSection[];
  /** Les titres des réglages dont le texte vient de la ligne elle-même (`detail`), dans l'ordre. Une ligne cachée (ou
   * pas encore arrivée) n'y laisse rien. */
  order?: readonly string[];
}

/** Une aide avec son geste (« Ouvrir les Réglages de l'iPhone »). */
interface GroupHelp {
  text: string | null;
  /** La phrase écrite à la place quand tous les réglages qui la demandent donnent la même. */
  shared: string | null;
  label: string;
  role: "link" | "button";
  press: () => void;
}

/** Ce que les lignes montrées confient à leur groupe : leur texte complet, par titre, et les aides, par nom. */
interface GroupContents {
  rows: Readonly<Record<string, string>>;
  helps: Readonly<Record<string, readonly GroupHelp[]>>;
}
const EMPTY_GROUP: GroupContents = { rows: {}, helps: {} };
const PARAGRAPH = "\n\n";
const GroupContext = createContext<Dispatch<SetStateAction<GroupContents>> | null>(null);

function without<T>(all: Readonly<Record<string, T>>, key: string): Record<string, T> {
  const rest = { ...all };
  delete rest[key];
  return rest;
}

/** Un réglage à l'écran donne son texte complet à « En savoir plus » de son groupe, et le reprend en partant. */
function useGroupText(title: string, detail?: string | readonly string[]) {
  const fill = useContext(GroupContext);
  const text = detail === undefined ? "" : typeof detail === "string" ? detail : detail.join(PARAGRAPH);
  useLayoutEffect(() => {
    fill?.((all) => ({ ...all, rows: { ...all.rows, [title]: text } }));
    return () => fill?.((all) => ({ ...all, rows: without(all.rows, title) }));
  }, [fill, title, text]);
}

/** Un texte complet sans ligne à lui (« Notifications d'activité » : une phrase pour quatre interrupteurs). */
export function SettingsDetail({ title, text }: { title: string; text: string | readonly string[] }) {
  useGroupText(title, text);
  return null;
}

/** Une aide avec son geste, demandée par un réglage et écrite UNE fois en bas du bloc : deux réglages qui la demandent
 * sous le même nom (`id`) n'en montrent qu'une. `shared` : la phrase vraie seulement quand les deux la demandent
 * (« Spotto a encore accès à vos photos, sans s'en servir »), écrite à la place de celle de chacun. Ne dessine rien à
 * sa place. */
export function SettingsHelp({ id, text, shared, label, role = "link", onPress }: { id: string; text?: string; shared?: string; label: string; role?: "link" | "button"; onPress: () => void }) {
  const fill = useContext(GroupContext);
  // Le geste du dernier rendu, sans redonner l'aide au groupe à chaque rendu.
  const latest = useRef(onPress);
  useEffect(() => {
    latest.current = onPress;
  });
  useLayoutEffect(() => {
    const help: GroupHelp = { text: text ?? null, shared: shared ?? null, label, role, press: () => latest.current() };
    fill?.((all) => ({ ...all, helps: { ...all.helps, [id]: [...(all.helps[id] ?? []), help] } }));
    return () => fill?.((all) => ({ ...all, helps: { ...all.helps, [id]: (all.helps[id] ?? []).filter((other) => other !== help) } }));
  }, [fill, id, text, shared, label, role]);
  return null;
}

/** Un groupe de Réglages : son titre, ses lignes dans un bloc, puis sa note.
 * `close` : la suite du groupe au-dessus (« Vos données » en plusieurs blocs), plus près de lui.
 * `optional` : rien du tout (ni titre, ni bloc) tant qu'aucune de ses lignes ne se montre. */
export function SettingsGroup({ label, note, more, first = false, close = false, optional = false, children }: { label?: string; note?: string; more?: SettingsMore; first?: boolean; close?: boolean; optional?: boolean; children: ReactNode }) {
  // Le titre : plafonné pour qu'aucun mot ne se coupe (components/settings-group.tsx).
  const labelCap = useGroupLabelCap(label ?? "");
  const [contents, setContents] = useState<GroupContents>(EMPTY_GROUP);
  const sections: TextSheetSection[] = [...(more?.sections ?? [])];
  for (const title of more?.order ?? []) {
    const text = contents.rows[title];
    if (text) sections.push({ title, text: text.split(PARAGRAPH) });
  }
  const helps = Object.entries(contents.helps).filter(([, asked]) => asked.length > 0);
  const hidden = optional && Object.keys(contents.rows).length === 0;
  return (
    <GroupContext.Provider value={setContents}>
      <View style={[styles.group, first ? styles.groupFirst : close ? styles.groupClose : null, hidden ? styles.groupHidden : null]}>
        {label ? (
          <Text style={styles.groupLabel} accessibilityRole="header" maxFontSizeMultiplier={labelCap}>
            {label}
          </Text>
        ) : null}
        <View style={styles.card}>
          <View style={styles.lines}>
            {children}
            {helps.map(([id, asked]) => (
              <HelpLine key={id} asked={asked} />
            ))}
          </View>
        </View>
        {note || sections.length > 0 ? <GroupNote note={note} title={more?.title ?? label} sections={sections} /> : null}
      </View>
    </GroupContext.Provider>
  );
}

/** L'aide du bloc : sa phrase (celle des deux réglages quand ils disent la même, sinon la première), puis son geste, sans
 * signe (il se fait tout de suite). */
function HelpLine({ asked }: { asked: readonly GroupHelp[] }) {
  const { width } = useWindowDimensions();
  const tidy = useTidy();
  const help = asked.find((other) => other.text) ?? asked[0]!;
  const shared = asked.length > 1 && asked.every((other) => other.shared === asked[0]!.shared) ? asked[0]!.shared : null;
  const text = shared ?? help.text;
  return (
    <SettingsLine>
      {text ? (
        <Text style={styles.helpText} maxFontSizeMultiplier={settingsNoteMaxScale(width, text)}>
          {tidy(text)}
        </Text>
      ) : null}
      <Pressable onPress={help.press} accessibilityRole={help.role} style={({ pressed }) => [styles.row, pressed ? pressedStyle : null]}>
        <Text style={[styles.title, styles.titleAction]} maxFontSizeMultiplier={settingsRowTitleMaxScale(width, help.label)}>
          {tidy(help.label)}
        </Text>
      </Pressable>
    </SettingsLine>
  );
}

/** L'échec d'un réglage, juste sous sa ligne, dans le bloc (annoncé). */
export function SettingsError({ children }: { children: string }) {
  return <ErrorMessage style={styles.footnote}>{children}</ErrorMessage>;
}

/** La note d'un groupe. Avec « En savoir plus » : tout le texte se touche (jamais un mot de 13 pt à viser). */
function GroupNote({ note, title, sections }: { note?: string; title?: string; sections: readonly TextSheetSection[] }) {
  const [open, setOpen] = useState(false);
  const { width, fontScale } = useWindowDimensions();
  const tidy = useTidy();
  const cap = settingsNoteMaxScale(width, `${note ?? ""} ${t.common.learnMore}`);
  // D'un seul tenant (jamais « En » seul au bout d'une ligne), sauf en très grand texte, où il ne tiendrait plus.
  const moreLabel = fontScale < ACCESSIBILITY_TEXT_SCALE_FROM ? asOneWord(t.common.learnMore) : t.common.learnMore;
  if (sections.length === 0) return (
      <Text style={[styles.note, styles.noteAlone]} maxFontSizeMultiplier={cap}>
        {tidy(note ?? "")}
      </Text>
    );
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
        <Text style={styles.note} maxFontSizeMultiplier={cap}>
          {note ? `${tidy(note)} ` : null}
          <Text style={styles.noteMore}>{moreLabel}</Text>
        </Text>
      </Pressable>
      <TextSheet visible={open} onClose={() => setOpen(false)} title={title ?? t.common.learnMore} sections={sections} />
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
export const ACCOUNT_AVATAR = 48;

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
        <RowSign direction="right" gap={space.cell} />
      </Pressable>
    </SettingsLine>
  );
}

/** Entre un mot et le DESSIN du signe qui le suit. */
const SIGN_GAP = 6;

/** Le signe au bout d'une ligne : « › » ouvre un écran, « ⌄ » un menu. Son dessin finit au bord du texte des autres lignes,
 * à 6 de la valeur qu'il suit (`gap` : l'écart de la ligne). */
function RowSign({ direction, gap = space.sm }: { direction: "right" | "down"; gap?: number }) {
  const icon = direction === "down" ? "down" : "next";
  return (
    <View style={{ marginLeft: SIGN_GAP - gap - iconEdge(icon, SETTINGS_VALUE_ROW.chevron, "left"), marginRight: -iconEdge(icon, SETTINGS_VALUE_ROW.chevron) }}>
      <ChevronIcon direction={direction} size={SETTINGS_VALUE_ROW.chevron} tint={color.acier} />
    </View>
  );
}

type SettingsRowProps = {
  title: string;
  /** Une phrase d'aide sous la ligne, visible (13 pt acier). */
  footnote?: string;
  /** La phrase dit ce qui vient d'arriver : annoncée quand elle paraît (Android et le site). */
  footnoteLive?: boolean;
  /** Le texte complet du réglage, pour « En savoir plus » de son groupe (`more.order`) ; plusieurs paragraphes au besoin. */
  detail?: string | readonly string[];
  /** L'action du réglage, juste sous lui, sans filet entre les deux (« Retirer mon accord ») : elle se fait tout de suite. */
  action?: SettingsRowAction;
  testID?: string;
} & (
  | {
      /** Ouvre un écran : « › » à droite, et la valeur choisie avant lui (« Système »). */
      onPress: () => void;
      value?: string;
      accessibilityHint?: string;
      /** `none` : l'action se fait tout de suite (« Effacer l'historique des recherches »), sans « › ». */
      sign?: "next" | "none";
      /** En rouge : ce qui efface (avec `sign: "none"`). */
      destructive?: boolean;
      /** Une action en cours : la ligne attend (elle le dit à VoiceOver). */
      busy?: boolean;
      switchValue?: undefined;
      menu?: undefined;
    }
  | {
      /** Un interrupteur : sa valeur et ce qu'il fait quand on le bascule. */
      switchValue: boolean;
      onSwitchChange: (value: boolean) => void;
      /** Un envoi en cours : l'interrupteur attend (il le dit à VoiceOver). */
      switchDisabled?: boolean;
      /** Le nom de l'interrupteur pour VoiceOver, quand il en dit plus que le titre. */
      switchLabel?: string;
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

/** L'action d'un réglage, sous sa ligne. */
export interface SettingsRowAction {
  label: string;
  /** Le nom complet, quand le libellé seul ne dit pas de quoi il s'agit (« Retirer mon accord »). */
  accessibilityLabel?: string;
  onPress: () => void;
  /** En cours : elle attend (et le dit à VoiceOver). */
  busy?: boolean;
}

/** Le menu d'une ligne de choix : son nom pour VoiceOver (« Apparence »), son en-tête (facultatif), ses choix. */
export interface SettingsRowMenu {
  label: string;
  title?: string;
  actions: readonly MenuAction[];
}

/** Les choix d'un menu, un seul coché ; toucher celui qui l'est déjà ne refait rien. */
export function choiceActions<V extends string>(options: readonly { value: V; label: string }[], value: V | null, onChange: (value: V) => void): MenuAction[] {
  return options.map((option) => ({
    key: option.value,
    label: option.label,
    checked: option.value === value,
    onPress: () => {
      if (option.value !== value) onChange(option.value);
    },
  }));
}

/** Une ligne de Réglages (croquis 28). */
export function SettingsRow(props: SettingsRowProps) {
  const { width } = useWindowDimensions();
  const tidy = useTidy();
  useGroupText(props.title, props.detail);
  const footnote = (
    <>
      {props.footnote ? (
        <Text style={styles.footnote} accessibilityLiveRegion={props.footnoteLive ? "polite" : undefined} maxFontSizeMultiplier={settingsNoteMaxScale(width, props.footnote)}>
          {tidy(props.footnote)}
        </Text>
      ) : null}
      {props.action ? <RowAction {...props.action} /> : null}
    </>
  );
  if (props.switchValue !== undefined) {
    const on = props.switchValue;
    return (
      <SettingsLine>
        <View style={styles.row}>
          {/* VoiceOver s'arrête une fois, sur l'interrupteur, qui porte le libellé. Plus grande taille du texte : le titre ne
              grandit que tant que chacun de ses mots tient à côté de l'interrupteur (lib/text-fit.ts). */}
          <Text style={styles.title} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" maxFontSizeMultiplier={settingsRowTitleMaxScale(width, props.title, SETTINGS_SWITCH_WIDTH + space.sm)}>
            {tidy(props.title)}
          </Text>
          <Switch accessibilityLabel={props.switchLabel ?? props.title} value={on} disabled={props.switchDisabled} onValueChange={props.onSwitchChange} testID={props.testID} {...couleursInterrupteur(on)} />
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
  const next = props.sign !== "none";
  return (
    <SettingsLine>
      <Pressable
        {...listRowPress}
        onPress={props.onPress}
        disabled={props.busy}
        accessibilityRole="button"
        accessibilityLabel={props.title}
        accessibilityState={props.busy === undefined ? undefined : { disabled: props.busy, busy: props.busy }}
        accessibilityValue={props.value ? { text: props.value } : undefined}
        accessibilityHint={props.accessibilityHint}
        testID={props.testID}
        style={({ pressed }) => [styles.row, pressed || props.busy ? pressedStyle : null]}
      >
        {next ? (
          <TitleAndValue title={props.title} value={props.value} chevron />
        ) : props.value ? (
          // Une chose et ce qu'on peut en faire tout de suite (« Ma photo d'essayage », « Supprimer »).
          <TitleAndValue title={props.title} value={props.value} chevron={false} />
        ) : (
          <TitleAndValue title={props.title} chevron={false} action destructive={props.destructive} />
        )}
        {next ? <RowSign direction="right" /> : null}
      </Pressable>
      {footnote}
    </SettingsLine>
  );
}

/** L'action d'un réglage : 16 demi-gras, sans signe. */
function RowAction({ label, accessibilityLabel, onPress, busy }: SettingsRowAction) {
  const { width } = useWindowDimensions();
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={busy === undefined ? undefined : { disabled: busy, busy }}
      style={({ pressed }) => [styles.rowAction, pressed || busy ? pressedStyle : null]}
    >
      <Text style={[styles.stackTitle, styles.titleAction]} maxFontSizeMultiplier={settingsRowTitleMaxScale(width, label)}>
        {label}
      </Text>
    </Pressable>
  );
}

/** En fin de ligne, un petit groupe de mots reste entier (« à mes amis », « en lieu sûr », « jusqu'à 30 jours »), une date
 * aussi : jamais un mot seul sur la dernière ligne. À l'affichage seulement ; aux tailles d'accessibilité, rien : le groupe
 * n'y tiendrait plus. */
const LAST_WORDS = / (?:à|au|aux|en|sur|avec|jusqu'à|to|with|on|in)[ \u00a0]\S+(?:[ \u00a0]\S+)?$/;
function useTidy(): (text: string) => string {
  const { fontScale } = useWindowDimensions();
  return (text) => (fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM ? text : keepDatesTogether(text, fontScale).replace(LAST_WORDS, (words) => ` ${words.slice(1).replace(/ /g, "\u00a0")}`));
}

/** Le titre d'une ligne et sa valeur. Recette du build 12 dans le simulateur (point 51, 17 décembre 2026) : au très
 * grand texte, « Nom d'utilisateur » s'écrivait une lettre par ligne (la valeur, sur une ligne, prenait toute la place
 * et le titre, qui partait de zéro, n'en gardait plus). Charte R20 : la valeur passe SOUS le titre (comme les Réglages
 * d'iOS aux tailles d'accessibilité) dès que les deux ne tiennent plus côte à côte, décidé avant de dessiner d'après la
 * largeur de l'écran et la taille du texte (lib/text-fit.ts, settingsValueStacked) ; empilée, la valeur passe à la
 * ligne plutôt que d'être coupée. `valueLines` : côte à côte, la valeur seule sur une ligne (une valeur à lire). */
function TitleAndValue({ title, value, chevron, valueLines, action = false, destructive = false }: { title: string; value?: string; chevron: boolean; valueLines?: number; action?: boolean; destructive?: boolean }) {
  const { width, fontScale } = useWindowDimensions();
  const tidy = useTidy();
  if (!settingsValueStacked(width, fontScale, title, value, chevron)) {
    return (
      <>
        <Text style={[styles.title, action ? styles.titleAction : null, destructive ? styles.titleDestructive : null]} maxFontSizeMultiplier={settingsRowTitleMaxScale(width, title, chevron ? SETTINGS_VALUE_ROW.chevron + SETTINGS_VALUE_ROW.gap : 0)}>{tidy(title)}</Text>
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
 * d'iOS prend la taille de ce qu'il entoure : la largeur de la ligne lui est donnée, CALCULÉE dès le premier rendu (la
 * page moins ses marges ; lib/cell-width.ts dit pourquoi : « Exporter mes données » tranché au très grand texte), puis
 * mesurée. VoiceOver lit le nom de la ligne et le choix en cours, puis le menu d'iOS. */
function MenuRow({ title, value, menu, footnote, testID }: { title: string; value?: string; menu: SettingsRowMenu; footnote: ReactNode; testID?: string }) {
  const { width: windowWidth } = useWindowDimensions();
  const [measured, setMeasured] = useState<number | null>(null);
  const width = measured ?? Math.floor(contentWidth(windowWidth));
  return (
    <SettingsLine>
      <View onLayout={(event) => setMeasured(event.nativeEvent.layout.width)} />
      <ActionMenu
        label={value ? `${menu.label}, ${value}` : menu.label}
        title={menu.title}
        actions={menu.actions}
        testID={testID}
        style={[styles.menuTrigger, { width }]}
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

/** « Se déconnecter » (croquis 28) : seul dans son bloc, en rouge, calé sur le texte des autres lignes. `close` : la suite
 * du bloc au-dessus (« Supprimer mon compte »). */
export function SettingsDestructiveRow({ title, onPress, close = false, testID }: { title: string; onPress: () => void; close?: boolean; testID?: string }) {
  const { width } = useWindowDimensions();
  return (
    <View style={[styles.group, close ? styles.groupClose : null, styles.card]}>
      <Pressable onPress={onPress} accessibilityRole="button" testID={testID} style={({ pressed }) => [styles.row, pressed ? pressedStyle : null]}>
        <Text style={[styles.title, styles.titleAction, styles.titleDestructive]} maxFontSizeMultiplier={settingsRowTitleMaxScale(width, title)}>{title}</Text>
      </Pressable>
    </View>
  );
}

const styles = themedStyles(() => ({
  group: { marginTop: space.section },
  // Le premier, sous l'en-tête.
  groupFirst: { marginTop: space.cell },
  groupClose: { marginTop: space.md },
  // Ses lignes restent montées (elles diront quand elles ont quelque chose à montrer), sans prendre de place.
  groupHidden: { display: "none" },
  // Point 35 (simulateur) : LE style de tous les titres des Réglages, défini une fois (components/settings-group.tsx).
  groupLabel: settingsGroupValues().label,
  card: { backgroundColor: color.surface, borderRadius: radius.photo, borderCurve: "continuous", overflow: "hidden" },
  // Remontées d'un filet : celui de la première ligne visible passe sous le bord du bloc, qui le coupe.
  lines: { marginTop: -StyleSheet.hairlineWidth },
  // Du texte de la ligne jusqu'au bord droit du bloc.
  divider: { position: "absolute", top: 0, left: space.md, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: color.filet },
  row: { minHeight: size.settingsRow, paddingHorizontal: space.md, flexDirection: "row", alignItems: "center", gap: space.sm },
  // L'action d'un réglage, remontée vers lui : ils se lisent ensemble. 44 sous le doigt.
  rowAction: { minHeight: size.touchTarget, marginTop: -space.sm, paddingHorizontal: space.md, justifyContent: "center" },
  // Le déclencheur du menu : toute la ligne (la zone de 44 pt du menu, étirée sur la largeur).
  menuTrigger: { alignItems: "stretch", justifyContent: "center" },
  title: { flex: 1, paddingVertical: space.sm, fontSize: font.button, lineHeight: lineHeight.button, color: color.encre },
  // Ce qui se fait tout de suite se distingue d'un nom de réglage par son poids.
  titleAction: { fontWeight: weight.semibold },
  titleDestructive: { color: color.danger },
  value: { flexShrink: 1, fontSize: font.button, lineHeight: lineHeight.button, color: color.acier, textAlign: "right" },
  // Point 51 : le titre puis, dessous, sa valeur (alignée à gauche, comme les Réglages d'iOS au très grand texte).
  stack: { flex: 1, paddingVertical: space.xs },
  stackTitle: { fontSize: font.button, lineHeight: lineHeight.button, color: color.encre },
  stackValue: { fontSize: font.button, lineHeight: lineHeight.button, color: color.acier },
  footnote: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, paddingHorizontal: space.md, paddingBottom: space.cell, marginTop: -space.sm },
  // L'aide du bloc : sa phrase au-dessus de son geste.
  helpText: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, paddingHorizontal: space.md, paddingTop: space.cell },
  // La note du groupe, sous le bloc, alignée sur le texte des lignes.
  note: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  noteAlone: { paddingHorizontal: space.md, paddingTop: space.sm },
  noteZone: { paddingHorizontal: space.md, paddingTop: space.sm },
  noteMore: { fontWeight: weight.semibold, color: color.encre },
  accountRow: { minHeight: ACCOUNT_AVATAR + 2 * space.cell, paddingVertical: space.cell, gap: space.cell },
  accountText: { flex: 1, minWidth: 0 },
  accountName: { fontSize: font.button, lineHeight: lineHeight.button, fontWeight: weight.semibold, color: color.encre },
  accountHandle: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  accountDetail: { flexShrink: 0, fontSize: font.button, lineHeight: lineHeight.button, color: color.acier },
}));
