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

/** Les symboles d'iOS (SF Symbols) servis dans les menus de l'app. Charte d'homogénéité (R2, R4) : ceux des menus
 * « ••• » et d'appui long (enregistrer, partager, modifier, signaler, bloquer, retirer, copier un lien). */
export type NativeMenuSymbol =
  | "magnifyingglass"
  | "trash"
  | "bookmark"
  | "square.and.arrow.up"
  | "pencil"
  | "flag"
  | "hand.raised"
  | "minus.circle"
  | "link"
  | "paperplane"
  | "person.crop.circle"
  // Ajout compatible du groupe « compte » (16 décembre 2026) : le menu de la photo de profil (galerie, appareil photo).
  | "photo.on.rectangle"
  | "camera"
  // Ajout compatible (16 décembre 2026) : « Ajouter à Mes achats », dans le menu du « + » de la barre du bas (menu
  // retiré le même jour, croquis 53 ; le symbole reste permis). Point 46 (retours du build 12, 17 décembre 2026) :
  // « Je l'ai achetée » du menu « Plus » d'un résultat (« bag.badge.checkmark » n'existe pas dans SF Symbols).
  | "bag"
  // Ajout compatible (retours du fondateur sur le build 11, 16 décembre 2026) : « Masquer cette capture », « Ne plus
  // afficher » et « Réafficher les captures masquées » (Spotter, « Vos dernières captures »).
  | "eye.slash"
  | "eye";

/** Une action d'un menu d'appui long. `destructive` : en rouge, comme partout dans iOS. */
export interface NativeMenuAction<T extends string> {
  id: T;
  label: string;
  systemImage?: NativeMenuSymbol;
  destructive?: boolean;
}

export type RecentSearchMenuAction = "open" | "keep" | "unkeep" | "send" | "erase";

/** L'appui long sur une recherche récente (croquis 18, puis croquis 44 « Un historique qui raconte », validé par le
 * fondateur le 16 décembre 2026 : « Appui long : Rouvrir · Garder · Envoyer · Supprimer ») : « Rouvrir », « Garder »
 * (seulement quand on le donne : la pièce n'est ni gardée ni achetée, et l'écran sait garder), « Envoyer » (la feuille du
 * croquis 39), puis « Supprimer » en rouge, en dernier, comme dans Photos ou Messages (sans le feu vert du serveur pour
 * l'effacement : absent). Rien n'est effacé ici : « Supprimer » ouvre l'alerte de confirmation (R3). La même liste sert
 * au menu d'iOS, à la feuille de repli et à VoiceOver (components/action-menu.tsx, ActionContextMenu). */
export function recentSearchMenuActions(handlers: { open: () => void } & Partial<Record<Exclude<RecentSearchMenuAction, "open">, () => void>>): MenuAction[] {
  const actions: MenuAction[] = [{ key: "open", label: t.retrouverPieces.tileMenuOpen, systemImage: "magnifyingglass", onPress: handlers.open }];
  if (handlers.keep) actions.push({ key: "keep", label: t.result.keep, systemImage: "bookmark", onPress: handlers.keep });
  // Retours du fondateur sur le build 11 (16 décembre 2026, point 7) : une case « Gardée » se retire des Envies d'ici
  // aussi (avec « Annuler », lib/use-unkeep-piece.ts) ; jamais en rouge : rien n'est détruit pour de bon d'un toucher.
  if (handlers.unkeep) actions.push({ key: "unkeep", label: t.wishlistItem.remove, systemImage: "minus.circle", onPress: handlers.unkeep });
  if (handlers.send) actions.push({ key: "send", label: t.sendSheet.title, systemImage: "paperplane", onPress: handlers.send });
  if (handlers.erase) actions.push({ key: "erase", label: t.retrouverPieces.eraseOneConfirm, systemImage: "trash", destructive: true, onPress: handlers.erase });
  return actions;
}

/** iPhone, case ou ligne posée dans un menu d'appui long : l'appui long appartient au menu d'iOS. Ce « rien »
 * (le `onLongPress` du Pressable) empêche seulement qu'un doigt resté posé rouvre aussi la recherche en se levant :
 * après un appui long, Pressable ne déclenche plus le toucher simple. */
export function holdForNativeMenu(): void {}

// ——— Menus d'actions (charte d'homogénéité du 16 décembre 2026, règles R2 et R4 ; croquis 24 « Publication » validé
// par le fondateur le même jour : « « ••• » ou appui long sur la publication → ce menu d'iOS (le même partout :
// profils, commentaires, pièces reçues). Bloquer → alerte au centre. ») ———
// Une seule liste d'actions sert au menu « ••• » (components/action-menu.tsx, ActionMenu), à l'appui long
// (ActionContextMenu) et à VoiceOver (ses actions d'accessibilité) : jamais trois listes qui divergent.

/** Une action d'un menu « ••• » ou d'appui long. */
export interface MenuAction {
  /** Unique dans son menu (et dans son sous-menu). */
  key: string;
  label: string;
  /** Le symbole d'iOS devant le libellé (iPhone seulement). */
  systemImage?: NativeMenuSymbol;
  /** En rouge, comme partout dans iOS. Une action qui détruit ou retire passe ensuite par l'alerte au centre
   * (lib/confirm.ts, R3) : le menu ne détruit rien lui-même. */
  destructive?: boolean;
  /** Visible mais grisée (iPhone), absente des actions de VoiceOver. */
  disabled?: boolean;
  /** Un choix parmi plusieurs (tri, filtre) : la coche d'iOS sur le choix en cours (R2). */
  checked?: boolean;
  /** Ce que fait l'action, une fois le menu refermé. */
  onPress?: () => void;
  /** Un sous-menu (« Signaler › » et ses motifs) : il s'ouvre à la place de l'action. */
  submenu?: MenuAction[];
}

/** Le préfixe des noms d'actions d'accessibilité : jamais confondues avec celles de React Native (« activate »,
 * « longpress », « escape »…). */
const ACCESSIBILITY_PREFIX = "menu:";

/** Une action d'accessibilité (VoiceOver : balayer vers le haut ou le bas) pour chaque action du menu qu'on peut
 * choisir, sous-menus compris (« Signaler : Spam ») ; les actions grisées n'y sont pas. */
export function menuAccessibilityActions(actions: readonly MenuAction[]): { name: string; label: string }[] {
  return actions.flatMap((action) => {
    if (action.disabled) return [];
    if (action.submenu) {
      return action.submenu
        .filter((child) => !child.disabled && !child.submenu && child.onPress)
        .map((child) => ({ name: `${ACCESSIBILITY_PREFIX}${action.key}/${child.key}`, label: t.common.menuPath(action.label, child.label) }));
    }
    return action.onPress ? [{ name: `${ACCESSIBILITY_PREFIX}${action.key}`, label: action.label }] : [];
  });
}

/** L'action choisie par VoiceOver (`event.nativeEvent.actionName`), ou rien (une action de React Native). */
export function menuActionByName(actions: readonly MenuAction[], name: string): MenuAction | undefined {
  if (!name.startsWith(ACCESSIBILITY_PREFIX)) return undefined;
  const [key, childKey] = name.slice(ACCESSIBILITY_PREFIX.length).split("/");
  const action = actions.find((candidate) => candidate.key === key);
  if (!action || action.disabled) return undefined;
  if (childKey === undefined) return action.submenu ? undefined : action;
  const child = action.submenu?.find((candidate) => candidate.key === childKey);
  return child && !child.disabled ? child : undefined;
}

/** Le niveau affiché par la feuille de repli (site, Android) : la liste du haut, ou le sous-menu ouvert (son titre :
 * le libellé de l'action qui l'ouvre). Un sous-menu introuvable ramène au haut. */
export function menuLevel(actions: readonly MenuAction[], submenuKey: string | null): { title: string | null; actions: readonly MenuAction[] } {
  if (submenuKey === null) return { title: null, actions };
  const parent = actions.find((action) => action.key === submenuKey && action.submenu);
  return parent?.submenu ? { title: parent.label, actions: parent.submenu } : { title: null, actions };
}
