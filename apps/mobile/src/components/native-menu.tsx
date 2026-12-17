import type { ReactElement } from "react";
import type { MenuAction, NativeMenuAction, NativeMenuChoice } from "@/lib/native-menus";

// Menus d'iOS (build 11, croquis 17 et 18) : la version iPhone est dans
// native-menu.ios.tsx (les menus de SwiftUI, par @expo/ui). Ici, le site et
// Android : jamais montés (chaque écran vérifie Platform.OS === "ios" et garde
// sa feuille ailleurs) ; s'ils l'étaient, le bouton ou la case seuls, sans
// menu — rien d'@expo/ui/swift-ui n'est chargé hors de l'iPhone.

export function NativeMenuButton<T extends string>({ children }: { title: string; label: string; choices: NativeMenuChoice<T>[]; onSelect: (value: T) => void; children: ReactElement; testID?: string }) {
  return children;
}

export function NativeContextMenu<T extends string>({ children }: { actions: NativeMenuAction<T>[]; onAction: (id: T) => void; children: ReactElement }) {
  return children;
}

// Charte d'homogénéité (R2, R4) : les menus d'actions. Hors de l'iPhone, components/action-menu.tsx ouvre la feuille
// de repli et ne monte jamais ceux-ci ; s'ils l'étaient, le bouton ou la case seuls.
export function NativeActionMenu({ children }: { label: string; title?: string; actions: readonly MenuAction[]; children: ReactElement; testID?: string }) {
  return children;
}

export function NativeActionContextMenu({ children }: { actions: readonly MenuAction[]; title?: string; children: ReactElement; hug?: boolean; width?: number }) {
  return children;
}
