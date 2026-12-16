import { useState, type ReactElement, type ReactNode } from "react";
import { View, type LayoutChangeEvent } from "react-native";
import { Button, ContextMenu, Host, Menu, RNHostView, Section, Toggle } from "@expo/ui/swift-ui";
import { accessibilityLabel, disabled, menuOrder } from "@expo/ui/swift-ui/modifiers";
import type { MenuAction, NativeMenuAction, NativeMenuChoice } from "@/lib/native-menus";

// Menus d'iOS (build 11, troisième vague, croquis 17 et 18 validés par le
// fondateur le 15 décembre 2026 : « des menus natifs d'iOS »). @expo/ui (déjà
// dans l'app, aucune dépendance ajoutée) pose les vrais menus de SwiftUI :
// le verre, l'ouverture accrochée au bouton, la coche, le rouge des actions
// destructrices, le thème de l'app (imposé à iOS, lib/preferences-context.tsx)
// et VoiceOver sont ceux d'iOS. Le bouton ou la case restent dessinés par
// l'app (RNHostView). iPhone seulement : le site et Android gardent leurs
// feuilles (native-menu.tsx), et chaque écran vérifie Platform.OS === "ios".
// ignoreSafeArea="all" : comme le MenuView d'@expo/ui, aucune marge de zone
// sûre ajoutée autour du bouton, quelle que soit sa place à l'écran.

/** Le menu déroulant d'iOS, accroché à son bouton (croquis 17 : « Pertinence ⌄ »).
 * Un toucher l'ouvre ; le choix en cours porte la coche ; toucher un choix ferme
 * le menu. `children` : le bouton tel que l'app le dessine, caché à VoiceOver —
 * le menu est annoncé par SwiftUI, avec `label`. Ordre fixe : le menu garde ses
 * lignes dans l'ordre, même ouvert vers le haut. */
export function NativeMenuButton<T extends string>({
  title,
  label,
  choices,
  onSelect,
  children,
  testID,
}: {
  title: string;
  label: string;
  choices: NativeMenuChoice<T>[];
  onSelect: (value: T) => void;
  children: ReactElement;
  testID?: string;
}) {
  return (
    <Host matchContents ignoreSafeArea="all" testID={testID}>
      <Menu label={<RNHostView matchContents>{children}</RNHostView>} modifiers={[accessibilityLabel(label), menuOrder("fixed")]}>
        <Section title={title}>
          {choices.map((choice) => (
            <Toggle key={choice.value} label={choice.label} isOn={choice.checked} onIsOnChange={() => onSelect(choice.value)} />
          ))}
        </Section>
      </Menu>
    </Host>
  );
}

/** Le menu de l'appui long d'iOS (croquis 18) : la case se soulève, le menu
 * s'ouvre dessous ; un toucher simple reste celui de la case (son Pressable).
 * Largeur donnée par l'écran (la colonne de la grille, la ligne de la liste),
 * hauteur par la case : matchContents vertical seulement, de bout en bout. */
export function NativeContextMenu<T extends string>({ actions, onAction, children }: { actions: NativeMenuAction<T>[]; onAction: (id: T) => void; children: ReactElement }) {
  return (
    <Host matchContents={{ vertical: true }} ignoreSafeArea="all">
      <ContextMenu>
        <ContextMenu.Trigger>
          <RNHostView matchContents={{ vertical: true }}>{children}</RNHostView>
        </ContextMenu.Trigger>
        <ContextMenu.Items>
          {actions.map((action) => (
            <Button
              key={action.id}
              label={action.label}
              systemImage={action.systemImage}
              role={action.destructive ? "destructive" : undefined}
              onPress={() => onAction(action.id)}
            />
          ))}
        </ContextMenu.Items>
      </ContextMenu>
    </Host>
  );
}

// ——— Charte d'homogénéité (16 décembre 2026, règles R2 et R4 ; croquis 24 « Publication », validé par le fondateur le
// même jour) : les menus d'actions de toute l'app, sur la même liste (lib/native-menus.ts, MenuAction). Le chemin
// commun des écrans est components/action-menu.tsx (ActionMenu, ActionContextMenu), qui choisit iPhone ou repli. ———

/** Les lignes d'un menu d'actions : un bouton par action (rouge si destructrice, grisé si désactivé), la coche d'iOS
 * pour un choix (`checked`), et un menu imbriqué pour un sous-menu (« Signaler › », puis ses motifs). */
function actionItems(actions: readonly MenuAction[]): ReactNode[] {
  return actions.map((action) => {
    const modifiers = action.disabled ? [disabled(true)] : undefined;
    if (action.submenu) {
      return (
        <Menu key={action.key} label={action.label} systemImage={action.systemImage} modifiers={modifiers}>
          {actionItems(action.submenu)}
        </Menu>
      );
    }
    if (action.checked !== undefined) {
      return <Toggle key={action.key} label={action.label} systemImage={action.systemImage} isOn={action.checked} onIsOnChange={() => action.onPress?.()} modifiers={modifiers} />;
    }
    return (
      <Button
        key={action.key}
        label={action.label}
        systemImage={action.systemImage}
        role={action.destructive ? "destructive" : undefined}
        onPress={action.onPress}
        modifiers={modifiers}
      />
    );
  });
}

/** Le menu « ••• » d'iOS (R2), accroché à son bouton : un toucher l'ouvre, toucher une action la lance et le ferme.
 * `children` : le bouton tel que l'app le dessine (sa zone de 44 pt), caché à VoiceOver ; le menu est annoncé par
 * SwiftUI, avec `label`. `title` : l'en-tête du menu (facultatif). Ordre fixe, même ouvert vers le haut. */
export function NativeActionMenu({ label, title, actions, children, testID }: { label: string; title?: string; actions: readonly MenuAction[]; children: ReactElement; testID?: string }) {
  return (
    <Host matchContents ignoreSafeArea="all" testID={testID}>
      <Menu label={<RNHostView matchContents>{children}</RNHostView>} modifiers={[accessibilityLabel(label), menuOrder("fixed")]}>
        {title ? <Section title={title}>{actionItems(actions)}</Section> : actionItems(actions)}
      </Menu>
    </Host>
  );
}

/** Le menu de l'appui long d'iOS (R4), sur la même liste : la case ou la ligne se soulève, le menu s'ouvre dessous ;
 * un toucher simple reste le sien. Largeur donnée par l'écran, hauteur par la case (comme NativeContextMenu).
 * `hug` (ajout du groupe « envies », 16 décembre 2026, compatible) : la largeur vient AUSSI du contenu, comme le
 * bouton de NativeMenuButton — pour une pastille dans une rangée qui défile sur le côté, qui n'a pas de largeur donnée
 * par l'écran (les puces des collections).
 * Retours du fondateur sur le build 11 (16 décembre 2026, points 2 et 3) : dans une case ou une ligne posée dans ce
 * menu, les noms longs ne se coupaient plus — ils débordaient sur la case voisine (« Récemment spottées », grand
 * texte ou non) ou poussaient le « › » hors de l'écran (la liste de la recherche dans l'historique). La case est mise
 * en page par React Native À L'INTÉRIEUR de la vue de SwiftUI, qui ne lui donne sa largeur qu'après coup : tant que
 * cette largeur n'est pas arrivée, le contenu se mesure sans limite, à la longueur du texte. Correctif : la largeur
 * est mesurée ici, par la mise en page ordinaire (la vue autour du menu, celle que l'écran dimensionne déjà), puis
 * donnée en points à la case elle-même : le nom se coupe dans la case (points de suspension), à toutes les tailles
 * de texte, quel que soit le moment où SwiftUI répond. `collapsable={false}` : la vue reste une vraie vue (celle
 * que SwiftUI soulève et mesure), jamais aplatie. `hug` garde la largeur de son contenu, comme avant.
 * `title` (ajout compatible du même jour) : une ligne grise en tête du menu, comme NativeActionMenu (« Masquée sur
 * cet iPhone seulement… », components/latest-screenshots.tsx) ; sans titre, le menu ne change pas. */
export function NativeActionContextMenu({ actions, title, children, hug = false }: { actions: readonly MenuAction[]; title?: string; children: ReactElement; hug?: boolean }) {
  const fit = hug ? true : { vertical: true };
  const [width, setWidth] = useState<number | null>(null);
  const items = title ? <Section title={title}>{actionItems(actions)}</Section> : actionItems(actions);
  const menu = (hosted: ReactElement) => (
    <Host matchContents={fit} ignoreSafeArea="all">
      <ContextMenu>
        <ContextMenu.Trigger>
          <RNHostView matchContents={fit}>{hosted}</RNHostView>
        </ContextMenu.Trigger>
        <ContextMenu.Items>{items}</ContextMenu.Items>
      </ContextMenu>
    </Host>
  );
  if (hug) return menu(children);
  function measure(event: LayoutChangeEvent) {
    const next = event.nativeEvent.layout.width;
    // Un demi-point près : pas de rendu de plus pour un arrondi.
    setWidth((current) => (current !== null && Math.abs(current - next) < 0.5 ? current : next));
  }
  return (
    <View onLayout={measure}>
      {menu(
        <View collapsable={false} style={width === null ? undefined : { width }}>
          {children}
        </View>
      )}
    </View>
  );
}
