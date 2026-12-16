// Menus d'iOS (build 11, troisième vague : croquis 17 « Trier, menu d'iOS » et
// 18 « Supprimer, alerte au centre », validés par le fondateur le 15 décembre
// 2026 : « des menus natifs d'iOS et des alertes au centre »). Ce que les deux
// composants de components/native-menu(.ios).tsx reçoivent, et les actions de
// l'appui long sur une recherche récente. Logique pure, testée ; imports
// relatifs : fichier lu par vitest.
import { t } from "../i18n";

/** Un choix d'un menu déroulant (le tri des résultats) : coché quand c'est le choix en cours. */
export interface NativeMenuChoice<T extends string> {
  value: T;
  label: string;
  checked: boolean;
}

/** Les symboles d'iOS (SF Symbols) servis dans les menus de l'app. */
export type NativeMenuSymbol = "magnifyingglass" | "trash";

/** Une action d'un menu d'appui long. `destructive` : en rouge, comme partout dans iOS. */
export interface NativeMenuAction<T extends string> {
  id: T;
  label: string;
  systemImage?: NativeMenuSymbol;
  destructive?: boolean;
}

export type RecentSearchMenuAction = "open" | "erase";

/** L'appui long sur une recherche récente (croquis 18) : « Rouvrir », puis
 * « Supprimer » en rouge, en dernier, comme dans Photos ou Messages. Rien n'est
 * effacé ici : « Supprimer » ouvre l'alerte de confirmation. */
export function recentSearchMenuActions(): NativeMenuAction<RecentSearchMenuAction>[] {
  return [
    { id: "open", label: t.retrouverPieces.tileMenuOpen, systemImage: "magnifyingglass" },
    { id: "erase", label: t.retrouverPieces.eraseOneConfirm, systemImage: "trash", destructive: true },
  ];
}

/** iPhone, case ou ligne posée dans un menu d'appui long : l'appui long appartient au menu d'iOS. Ce « rien »
 * (le `onLongPress` du Pressable) empêche seulement qu'un doigt resté posé rouvre aussi la recherche en se levant :
 * après un appui long, Pressable ne déclenche plus le toucher simple. */
export function holdForNativeMenu(): void {}
