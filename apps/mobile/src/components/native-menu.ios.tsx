import type { ReactElement } from "react";
import { Button, ContextMenu, Host, Menu, RNHostView, Section, Toggle } from "@expo/ui/swift-ui";
import { accessibilityLabel, menuOrder } from "@expo/ui/swift-ui/modifiers";
import type { NativeMenuAction, NativeMenuChoice } from "@/lib/native-menus";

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
