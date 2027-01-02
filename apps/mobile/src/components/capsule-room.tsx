import { useEffect, useState, useSyncExternalStore } from "react";
import { Animated } from "react-native";
import { capsuleRoom } from "@/lib/capsule-room";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { duration, easing } from "@/theme/motion";

const none = () => 0;
const anywhere = () => true;

/** La place à laisser à la capsule « Pas de connexion », en points (0 : elle n'est pas là). */
export function useCapsuleRoom(): number {
  return useSyncExternalStore(capsuleRoom.subscribe, capsuleRoom.get, none);
}

/** Cette place, en tête d'un contenu qui défile : il descend pendant que la capsule paraît, et remonte quand elle part (d'un
 * coup avec « Réduire les animations »). Une hauteur, donc hors du pilote natif : un seul mouvement court, et rare. Pas de mise
 * en page animée du système (LayoutAnimation) : elle toucherait les photos de la liste (tests/touchers-et-photos-perdus.test.ts).
 * `atTop` : la liste est-elle tout en haut ? Plus bas, rien ne s'ajoute au-dessus de ce que le membre est en train de lire. */
export function CapsuleRoom({ atTop = anywhere }: { atTop?: () => boolean }) {
  const room = useCapsuleRoom();
  const reduceMotion = useReduceMotion();
  const [height] = useState(() => new Animated.Value(room));
  useEffect(() => {
    if (room > 0 && !atTop()) return;
    const move = Animated.timing(height, { toValue: room, duration: reduceMotion ? 0 : duration.quick, easing: easing.standard, isInteraction: false, useNativeDriver: false });
    move.start();
    return () => move.stop();
  }, [room, reduceMotion, height, atTop]);
  return <Animated.View style={{ height }} />;
}
