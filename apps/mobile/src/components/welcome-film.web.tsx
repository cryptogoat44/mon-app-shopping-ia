import { StyleSheet } from "react-native";
import { Image } from "expo-image";

/** Le site : l'eau immobile, la même image que sous « Réduire les animations ». Le film n'y est pas chargé. */
export function WelcomeFilm({ still }: { still: number; fromStart: boolean; onStarted: () => void; onFailed: () => void }) {
  return <Image source={still} style={StyleSheet.absoluteFill} contentFit="fill" transition={0} accessible={false} />;
}

/** L'ouverture ne joue jamais sur le site (lib/opening.ts). */
export function WaterFilm(_props: { still: number | null; fromStart: boolean; focused: boolean; onStarted: () => void; onFailed: () => void }) {
  return null;
}
