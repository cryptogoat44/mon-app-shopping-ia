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
  | "eye"
  // Version 6 : « Nouvelle collection », au bas du menu des collections.
  | "plus";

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
  /** Un second choix (« Signaler », puis ses motifs) : jamais un menu par-dessus le menu ; le premier se referme, puis la
   * feuille commune monte avec ces lignes (flatMenuActions, components/action-menu.tsx). */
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

/** Les actions telles que les montre le menu d'iOS : un seul niveau. Une action qui ouvre un second choix (`submenu`) y est
 * une ligne comme les autres ; touchée, elle le demande (`open`, sa clé). Retour du fondateur sur le build 13 (26 décembre
 * 2026) : « Signaler un résultat incohérent » ouvrait ses motifs PAR-DESSUS le premier menu, encore visible dessous ; le
 * défaut de « Je l'ai achetée » (build 11, point 5), réparé de la même manière, cette fois pour tous les menus. */
export function flatMenuActions(actions: readonly MenuAction[], open: (key: string) => void): MenuAction[] {
  return actions.map((action) => {
    if (!action.submenu) return action;
    const { submenu: _submenu, ...line } = action;
    return { ...line, onPress: () => open(action.key) };
  });
}

/** Le niveau affiché par la feuille de repli (site, Android) : la liste du haut, ou le sous-menu ouvert (son titre :
 * le libellé de l'action qui l'ouvre). Un sous-menu introuvable ramène au haut. */
export function menuLevel(actions: readonly MenuAction[], submenuKey: string | null): { title: string | null; actions: readonly MenuAction[] } {
  if (submenuKey === null) return { title: null, actions };
  const parent = actions.find((action) => action.key === submenuKey && action.submenu);
  return parent?.submenu ? { title: parent.label, actions: parent.submenu } : { title: null, actions };
}

// ——— Point 72 des retours du build 12 (recette du lot 8) : sur iOS 18.6 seulement, dès la première
// taille d'accessibilité du texte (AX1), le libellé dessiné par l'app DANS un menu d'iOS disparaît (la pastille de tri
// « Pertinence », les lignes « Langue » et « Apparence » des Réglages) ; la pastille répond encore au toucher. Normal
// jusqu'à la plus grande taille ordinaire (XXXL), et sur iOS 26 à toutes les tailles.
// La cause n'est pas prouvable depuis les sources : le bouton de l'app est posé dans la vue de SwiftUI par @expo/ui
// (RNHostView ; expo-modules-core, UIViewHost, le déplace dans chaque nouveau conteneur que SwiftUI demande), et ce que
// le menu d'iOS 18 fait de son libellé aux tailles d'accessibilité est dans SwiftUI, fermé. Plutôt qu'un correctif
// deviné, le repli déjà écrit pour le site et Android (la feuille commune de l'app) sert sur iOS 18 à ces tailles-là :
// le libellé est dessiné par React Native seul, visible à coup sûr. iOS 26, et iOS 18 jusqu'à XXXL : rien ne change. ———

/** Première version d'iOS où le menu d'iOS garde le libellé de l'app à toutes les tailles du texte (recette du lot 8). */
export const SYSTEM_MENUS_ANY_SIZE_IOS = 26;

/** Entre la plus grande taille ordinaire du texte d'iOS (React Native : 1,353, XXXL) et la première taille
 * d'accessibilité (1,786, AX1 ; RCTAccessibilityManager.mm) : à partir de là, iOS 18 perd le libellé du menu. */
export const SYSTEM_MENUS_MAX_SCALE_BEFORE_IOS_26 = 1.5;

/** Le menu d'iOS (@expo/ui) peut-il porter le bouton dessiné par l'app ? iPhone seulement ; iOS 26 et plus, toujours ;
 * avant (ou version illisible, prise pour une version d'avant), seulement sous les tailles d'accessibilité. Sinon : la
 * feuille de repli de l'app (celle du site et d'Android). */
export function systemMenusUsable(os: string, version: string | number, fontScale: number): boolean {
  if (os !== "ios") return false;
  const major = typeof version === "number" ? Math.trunc(version) : Number.parseInt(version, 10);
  if (Number.isFinite(major) && major >= SYSTEM_MENUS_ANY_SIZE_IOS) return true;
  return !(fontScale >= SYSTEM_MENUS_MAX_SCALE_BEFORE_IOS_26);
}
