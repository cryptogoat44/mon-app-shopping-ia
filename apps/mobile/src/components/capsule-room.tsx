import { useEffect, useState, useSyncExternalStore } from "react";
import { Animated } from "react-native";
import { capsuleRoom } from "@/lib/capsule-room";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { duration, easing } from "@/theme/motion";

const none = () => 0;

/** La place à laisser à la capsule « Pas de connexion », en points (0 : elle n'est pas là). */
export function useCapsuleRoom(): number {
  return useSyncExternalStore(capsuleRoom.subscribe, capsuleRoom.get, none);
}

/** Cette place, en tête d'un contenu qui défile : il descend pendant que la capsule paraît, et remonte quand elle part (d'un
 * coup avec « Réduire les animations »). Une hauteur, donc hors du pilote natif : un seul mouvement court, et rare. Pas de mise
 * en page animée du système (LayoutAnimation) : elle toucherait les photos de la liste (tests/touchers-et-photos-perdus.test.ts). */
export function CapsuleRoom() {
  const room = useCapsuleRoom();
  const reduceMotion = useReduceMotion();
  const [height] = useState(() => new Animated.Value(room));
  useEffect(() => {
    const move = Animated.timing(height, { toValue: room, duration: reduceMotion ? 0 : duration.quick, easing: easing.standard, isInteraction: false, useNativeDriver: false });
    move.start();
    return () => move.stop();
  }, [room, reduceMotion, height]);
  return <Animated.View style={{ height }} />;
}
