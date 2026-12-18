import { useLayoutEffect } from "react";
import { Platform } from "react-native";
import { useLocalSearchParams, useNavigation, useRoute } from "expo-router";
import { backGestureFor, nativeFullScreenBack, routeBackGestureKind, screenBackGesture, type BackGestureOptions } from "@/lib/back-gesture";
import { SHARED_LINK_ENTRY } from "@/lib/use-link-entry";

/** Build 12, lot 6 (point 66) : le vrai geste plein écran de l'iPhone est-il là (iOS 26 et plus) ? Lu une fois : la
 * version d'iOS ne change pas l'app ouverte. Android et le site : non (rien ne change pour eux). */
const NATIVE_FULL_SCREEN = nativeFullScreenBack(Platform.OS, Platform.Version);

/** Les options de geste qu'une pile donne à un écran, d'après son nom dans la pile et son classement
 * (lib/back-gesture.ts, ROUTE_BACK_GESTURES) : `screenOptions` de app/_layout.tsx et de app/(app)/_layout.tsx. */
export function routeBackGesture(name: string): BackGestureOptions {
  return backGestureFor(routeBackGestureKind(name), NATIVE_FULL_SCREEN);
}

/** Build 11, troisième vague (lib/back-gesture.ts) : l'écran ouvre son geste de retour quand revenir ne perd rien
 * (`allowed`), et le coupe pendant une recherche ou une saisie. Build 12, lot 6 (point 66) : le geste ouvert est celui
 * du classement de l'écran (n'importe où sur un écran de lecture sous iOS 26, sinon depuis le bord gauche). Posé avant
 * l'affichage (useLayoutEffect) : la navigation (app/(app)/_layout.tsx) donne la valeur de départ, l'écran la suit
 * ensuite. Le lecteur ouvert par un partage arrive en fondu et repartirait en fondu (notre animation, qui ne suit pas
 * le doigt) : son geste reste coupé, comme avant ; « ‹ Retour » y ramène. Relecture finale du lot 6 : coupé, le geste
 * ne part pas non plus s'il était déjà commencé (la zone de départ fermée, lib/back-gesture.ts, screenBackGesture). */
export function useBackGesture(allowed: boolean): void {
  const navigation = useNavigation();
  const kind = routeBackGestureKind(useRoute().name);
  const { entree } = useLocalSearchParams<{ entree?: string }>();
  const open = allowed && entree !== SHARED_LINK_ENTRY;
  useLayoutEffect(() => {
    navigation.setOptions(screenBackGesture(open, kind, NATIVE_FULL_SCREEN));
  }, [navigation, open, kind]);
}
