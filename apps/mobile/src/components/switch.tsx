import { Switch as NativeSwitch, type SwitchProps } from "react-native";

// Interrupteur de l'app (lot « fidélité aux maquettes », partie B) : sur
// iPhone, le `Switch` de React Native (il a déjà l'aspect de la maquette
// « Écrin » 7). Le site a sa propre version (switch.web.tsx) : celle de
// react-native-web donnait une piste fine et un curseur qui débordait.
// Toujours avec `couleursInterrupteur` (theme/accent.ts).
//
// Recette dans le simulateur iPhone (retours du fondateur sur le build 11, point 30, 17 décembre 2026) : les
// interrupteurs étaient collés en haut de leur carte au lieu d'être centrés avec leur titre. Le `Switch` de React Native
// pose de lui-même `alignSelf: "flex-start"` sur iOS, ce qui l'emporte sur le `alignItems: "center"` de la ligne qui le
// porte. L'interrupteur commun se centre donc lui-même sur la hauteur de sa ligne, partout dans l'app (Réglages, feuille
// des alertes…) ; un `style` donné par l'écran passe après (placement seulement).
const CENTRE = { alignSelf: "center" } as const;

export function Switch({ style, ...props }: SwitchProps) {
  return <NativeSwitch {...props} style={[CENTRE, style]} />;
}
