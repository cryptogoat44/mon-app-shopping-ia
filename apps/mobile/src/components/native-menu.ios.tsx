import type { ReactElement, ReactNode } from "react";
import { View } from "react-native";
import { Button, ContextMenu, Host, Menu, RNHostView, Section, Toggle } from "@expo/ui/swift-ui";
import { accessibilityLabel, disabled, menuOrder } from "@expo/ui/swift-ui/modifiers";
import type { MenuAction, NativeMenuAction, NativeMenuChoice } from "@/lib/native-menus";
import { useSystemMenus } from "@/lib/use-system-menus";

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
// Point 72 des retours du build 12 : sur iOS 18, aux tailles d'accessibilité
// du texte, le menu d'iOS perd le bouton dessiné par l'app. Les écrans
// choisissent donc par useSystemMenus (lib/use-system-menus.ts), plus par
// Platform.OS seul, et montrent la feuille de l'app à ces tailles. Filet ici,
// dans chaque enveloppe : là où le menu d'iOS ne peut pas porter le bouton,
// le bouton seul, sans SwiftUI autour (jamais invisible).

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
  const usable = useSystemMenus();
  if (!usable) return children;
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
  const usable = useSystemMenus();
  if (!usable) return children;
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
  const usable = useSystemMenus();
  if (!usable) return children;
  return (
    <Host matchContents ignoreSafeArea="all" testID={testID}>
      <Menu label={<RNHostView matchContents>{children}</RNHostView>} modifiers={[accessibilityLabel(label), menuOrder("fixed")]}>
        {title ? <Section title={title}>{actionItems(actions)}</Section> : actionItems(actions)}
      </Menu>
    </Host>
  );
}

/** Le menu de l'appui long d'iOS (R4), sur la même liste : la case ou la ligne se soulève, le menu s'ouvre dessous ;
 * un toucher simple reste le sien. Hauteur donnée par la case (comme NativeContextMenu).
 * `hug` (ajout du groupe « envies », 16 décembre 2026, compatible) : la largeur vient du contenu, comme le bouton de
 * NativeMenuButton — pour une pastille dans une rangée qui défile sur le côté (les puces des collections).
 * `width` : la largeur de la case, en points, CALCULÉE par l'écran (lib/cell-width.ts) et donnée dès le premier rendu.
 * Retours du build 12 dans le simulateur (point 41, 17 décembre 2026) : le correctif du build 11 (largeur mesurée
 * autour du menu, puis donnée à la case) n'avait aucun effet sur l'iPhone. La case est mise en page par React Native À
 * L'INTÉRIEUR de la vue de SwiftUI ; sans largeur au premier passage, le texte y prend toute sa longueur, et le cadre
 * de SwiftUI autour d'elle, jamais plus étroit que ce premier contenu, renvoie cette largeur-là, qui est ensuite
 * imposée à la case (elle passe avant la largeur de son style) : une largeur mesurée arrive après, trop tard. Avec la
 * largeur calculée au premier rendu (au point près, vers le bas), le premier passage tient dans la case, SwiftUI
 * renvoie la largeur de la case, et le nom se coupe dedans (points de suspension), le prix et la flèche restent.
 * `collapsable={false}` : la vue reste une vraie vue (celle que SwiftUI soulève et mesure), jamais aplatie.
 * `title` (ajout compatible du 16 décembre 2026) : une ligne grise en tête du menu, comme NativeActionMenu (« Masquée
 * sur cet iPhone seulement… », components/latest-screenshots.tsx) ; sans titre, le menu ne change pas. */
export function NativeActionContextMenu({ actions, title, children, hug = false, width }: { actions: readonly MenuAction[]; title?: string; children: ReactElement; hug?: boolean; width?: number }) {
  const usable = useSystemMenus();
  if (!usable) return children;
  const fit = hug ? true : { vertical: true };
  const items = title ? <Section title={title}>{actionItems(actions)}</Section> : actionItems(actions);
  const hosted =
    hug || width === undefined ? (
      children
    ) : (
      <View collapsable={false} style={{ width }}>
        {children}
      </View>
    );
  return (
    <Host matchContents={fit} ignoreSafeArea="all">
      <ContextMenu>
        <ContextMenu.Trigger>
          <RNHostView matchContents={fit}>{hosted}</RNHostView>
        </ContextMenu.Trigger>
        <ContextMenu.Items>{items}</ContextMenu.Items>
      </ContextMenu>
    </Host>
  );
}
