import { useLayoutEffect } from "react";
import { useLocalSearchParams, useNavigation } from "expo-router";
import { backGestureOptions } from "@/lib/back-gesture";
import { SHARED_LINK_ENTRY } from "@/lib/use-link-entry";

/** Build 11, troisième vague (lib/back-gesture.ts) : l'écran ouvre le geste de retour depuis le bord gauche quand
 * revenir ne perd rien (`allowed`), et le coupe pendant une recherche. Posé avant l'affichage (useLayoutEffect) : la
 * navigation (app/(app)/_layout.tsx) donne la valeur de départ, l'écran la suit ensuite. Le lecteur ouvert par un
 * partage arrive en fondu et repartirait en fondu (notre animation, qui ne suit pas le doigt) : son geste reste coupé,
 * comme avant ; « ‹ Retour » y ramène. */
export function useBackGesture(allowed: boolean): void {
  const navigation = useNavigation();
  const { entree } = useLocalSearchParams<{ entree?: string }>();
  const open = allowed && entree !== SHARED_LINK_ENTRY;
  useLayoutEffect(() => {
    navigation.setOptions(backGestureOptions(open));
  }, [navigation, open]);
}
