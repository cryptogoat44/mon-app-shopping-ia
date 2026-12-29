import { useRef, useState, type ReactElement, type ReactNode } from "react";
import { Pressable, View, type AccessibilityActionEvent, type StyleProp, type ViewStyle } from "react-native";
import { t } from "@/i18n";
import { ChevronIcon } from "@/components/icons";
import { NativeActionContextMenu, NativeActionMenu } from "@/components/native-menu";
import { Sheet, SheetRow, SheetRows, SheetScroll, type SheetHandle } from "@/components/sheet";
import { afterMenuCloses } from "@/components/category-sheet";
import { flatMenuActions, holdForNativeMenu, menuAccessibilityActions, menuActionByName, menuLevel, type MenuAction } from "@/lib/native-menus";
import { useSystemMenus } from "@/lib/use-system-menus";
import { pressedStyle } from "@/theme/pressed";
import { color, size } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Les menus d'actions de toute l'app (charte d'homogénéité du 16 décembre 2026, règles R2 et R4 ; croquis 24
// « Publication » validé par le fondateur le même jour : « « ••• » ou appui long sur la publication → ce menu d'iOS
// (le même partout : profils, commentaires, pièces reçues). Bloquer → alerte au centre. »).
// - ActionMenu : le bouton « ••• » (ou tout autre bouton qui ouvre des actions) et son menu. Sur l'iPhone, le menu
//   déroulant d'iOS accroché au bouton (components/native-menu.ios.tsx) : actions en rouge si elles détruisent,
//   coche pour un choix. Un second choix (« Signaler », puis ses motifs) : le menu se referme, puis la feuille commune
//   monte ; jamais un menu par-dessus l'autre (retour du fondateur sur le build 13). Ailleurs (site, Android), la feuille
//   commune avec ses lignes.
// - ActionContextMenu : l'appui long sur une case ou une ligne, avec LA MÊME liste ; elle donne aussi ses actions à
//   VoiceOver (balayer vers le haut ou le bas), sous-menus compris.
// Une action qui détruit ne détruit rien ici : elle demande l'alerte au centre (lib/confirm.ts, R3).
// Le menu de la messagerie (menu en verre, components/message-glass.tsx) reste à part (R15).
// Point 72 des retours du build 12 : sur iOS 18, aux tailles d'accessibilité du texte, le menu d'iOS perdait le bouton
// dessiné par l'app (« Langue », « Apparence ») ; là, la feuille de repli sert aussi sur l'iPhone (lib/native-menus.ts,
// systemMenusUsable). iOS 26, et iOS 18 jusqu'à la plus grande taille ordinaire : le menu d'iOS, comme avant.

/** Le bouton qui ouvre le menu : 44 pt sous le doigt (R13). */
export interface ActionMenuProps {
  /** Le nom du bouton pour VoiceOver (« Plus d'options », t.common.moreOptions). */
  label: string;
  /** L'en-tête du menu (iPhone) et le titre de la feuille (ailleurs) ; facultatif. */
  title?: string;
  actions: readonly MenuAction[];
  /** Ce qu'on voit du bouton (l'icône « ••• », MoreIcon) ; il est posé dans une zone de 44 pt. */
  children: ReactNode;
  /** Placement de la zone de 44 pt (marges) seulement. */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function ActionMenu({ label, title, actions, children, style, testID }: ActionMenuProps) {
  const [open, setOpen] = useState(false);
  const native = useSystemMenus();
  const second = useSecondChoice(actions);
  // Relecture finale du lot 9 : feuille de repli ouverte (iOS 18, taille d'accessibilité) quand la taille du texte
  // redescend et que le menu d'iOS reprend la place : elle est fermée pour de bon, jamais rouverte seule au retour de la
  // grande taille.
  if (native && open) setOpen(false);
  if (actions.length === 0) return null;
  if (native) {
    return (
      <>
        <NativeActionMenu label={label} title={title} actions={flatMenuActions(actions, second.open)} testID={testID}>
          {/* La zone de 44 pt ouvre le menu ; VoiceOver lit le menu d'iOS (son nom : `label`), pas le dessin. */}
          <View style={[styles.zone, style]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {children}
          </View>
        </NativeActionMenu>
        {second.sheet}
      </>
    );
  }
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        testID={testID}
        style={({ pressed }) => [styles.zone, style, pressed ? pressedStyle : null]}
      >
        {children}
      </Pressable>
      <ActionSheet visible={open} onClose={() => setOpen(false)} title={title} actions={actions} />
    </>
  );
}

/** Ce que la case ou la ligne reçoit de ActionContextMenu : à poser sur son Pressable (`{...menu}`). */
export interface ContextMenuTriggerProps {
  onLongPress: () => void;
  accessibilityActions: { name: string; label: string }[];
  onAccessibilityAction: (event: AccessibilityActionEvent) => void;
}

/** La largeur de la case sur l'iPhone : `width`, en points, calculée par l'écran dès le premier rendu (lib/cell-width.ts :
 * la fenêtre, les marges, les écarts et les colonnes, jamais une mesure après coup), ou `hug` (celle de son contenu).
 * Obligatoire : retours du build 12 dans le simulateur (point 41, 17 décembre 2026), sans largeur certaine, un texte long
 * débordait de la case pour de bon (components/native-menu.ios.tsx). */
export type ContextMenuWidth = { hug: true; width?: undefined } | { hug?: false; width: number };

/** L'appui long (R4). `children` reçoit les propriétés à poser sur le Pressable de la case :
 * `{(menu) => <Pressable onPress={ouvrir} {...menu}>…</Pressable>}`. Sur l'iPhone, la case se soulève et le menu
 * d'iOS s'ouvre, à la largeur `width` (la colonne de la grille, la ligne de la liste, calculée par l'écran) ; ailleurs,
 * l'appui long ouvre la feuille commune (la largeur n'y sert pas : la mise en page ordinaire). VoiceOver : une action
 * par entrée.
 * `hug` (ajout compatible du 16 décembre 2026) : sur l'iPhone, la case prend la largeur de son contenu (une pastille
 * dans une rangée qui défile sur le côté, sans largeur donnée par l'écran).
 * `title` : le titre de la feuille de repli et, depuis les retours du build 11 (16 décembre 2026), une ligne grise en
 * tête du menu d'iOS (ajout compatible : aucun écran ne le donnait jusque-là). */
export function ActionContextMenu({
  actions,
  title,
  hug = false,
  width,
  children,
}: { actions: readonly MenuAction[]; title?: string; children: (menu: ContextMenuTriggerProps) => ReactElement } & ContextMenuWidth) {
  const [open, setOpen] = useState(false);
  const native = useSystemMenus() && actions.length > 0;
  const second = useSecondChoice(actions);
  // Relecture finale du lot 9 : comme ActionMenu, la feuille de repli ne se rouvre jamais seule après le menu d'iOS.
  if (native && open) setOpen(false);
  const trigger = children({
    // iPhone : l'appui long appartient au menu d'iOS ; ce « rien » empêche seulement le toucher simple de partir
    // quand le doigt se lève (lib/native-menus.ts, holdForNativeMenu).
    onLongPress: native ? holdForNativeMenu : () => setOpen(actions.length > 0),
    accessibilityActions: menuAccessibilityActions(actions),
    onAccessibilityAction: (event) => menuActionByName(actions, event.nativeEvent.actionName)?.onPress?.(),
  });
  if (native) {
    return (
      <>
        <NativeActionContextMenu actions={flatMenuActions(actions, second.open)} title={title} hug={hug} width={width}>
          {trigger}
        </NativeActionContextMenu>
        {second.sheet}
      </>
    );
  }
  return (
    <>
      {trigger}
      <ActionSheet visible={open} onClose={() => setOpen(false)} title={title} actions={actions} />
    </>
  );
}

/** Le second choix d'un menu d'iOS (« Signaler », puis ses motifs) : le menu se referme, puis la feuille commune monte, avec
 * le libellé touché pour titre (comme « Je l'ai achetée », components/category-sheet.tsx). */
function useSecondChoice(actions: readonly MenuAction[]): { open: (key: string) => void; sheet: ReactElement | null } {
  const [visible, setVisible] = useState(false);
  const [key, setKey] = useState<string | null>(null);
  const level = menuLevel(actions, key);
  return {
    open: (chosen) =>
      afterMenuCloses(() => {
        setKey(chosen);
        setVisible(true);
      }),
    // La clé reste après la fermeture : les lignes ne changent pas pendant que la feuille redescend.
    sheet: key === null ? null : <ActionSheet visible={visible && level.title !== null} onClose={() => setVisible(false)} title={level.title ?? undefined} actions={level.actions} />,
  };
}

/** La feuille de repli (site, Android ; croquis 27) : une ligne par action, rouge si elle détruit, la coche pour un
 * choix, « › » pour un sous-menu, qui s'ouvre dans la même feuille avec « Retour » en tête. L'action part une fois la
 * feuille redescendue (son mouvement d'abord, comme les autres feuilles). */
export function ActionSheet({ visible, onClose, title, actions }: { visible: boolean; onClose: () => void; title?: string; actions: readonly MenuAction[] }) {
  const sheet = useRef<SheetHandle>(null);
  const [submenu, setSubmenu] = useState<string | null>(null);
  // Rouverte : toujours sur la liste du haut (jamais sur le sous-menu laissé ouvert la fois d'avant).
  const [shownFor, setShownFor] = useState(visible);
  if (visible !== shownFor) {
    setShownFor(visible);
    if (visible) setSubmenu(null);
  }
  const level = menuLevel(actions, submenu);

  function choose(action: MenuAction) {
    if (action.submenu) {
      setSubmenu(action.key);
      return;
    }
    sheet.current?.close(() => {
      onClose();
      action.onPress?.();
    });
  }

  return (
    <Sheet
      ref={sheet}
      visible={visible}
      onClose={onClose}
      title={level.title ?? title}
      style={styles.sheet}
    >
      <SheetScroll>
        <SheetRows>
          {submenu !== null ? (
            <SheetRow label={t.common.back} onPress={() => setSubmenu(null)} leading={<ChevronIcon direction="left" size={20} tint={color.encre} />} />
          ) : null}
          {level.actions.map((action) => (
            <SheetRow
              key={action.key}
              label={action.label}
              destructive={action.destructive}
              disabled={action.disabled}
              checked={action.checked}
              onPress={() => choose(action)}
              trailing={action.submenu ? <ChevronIcon direction="right" size={18} tint={color.acier} /> : undefined}
            />
          ))}
        </SheetRows>
      </SheetScroll>
    </Sheet>
  );
}

const styles = themedStyles(() => ({
  zone: { minWidth: size.touchTarget, minHeight: size.touchTarget, alignItems: "center", justifyContent: "center" },
  // Sur un grand écran (site), la feuille garde la largeur du contenu.
  sheet: { width: "100%", maxWidth: size.contentMaxWidth, alignSelf: "center" },
}));
