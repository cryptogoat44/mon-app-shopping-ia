// Interrupteur de l'app (lot « fidélité aux maquettes », partie B) : sur
// iPhone, le `Switch` de React Native (il a déjà l'aspect de la maquette
// « Écrin » 7), centré sur sa ligne : React Native lui donne d'office
// « alignSelf: flex-start », qui le collait en haut de sa carte (recette au
// simulateur du 17 décembre 2026). Le site a sa propre version (switch.web.tsx) : celle
// de react-native-web donnait une piste fine et un curseur qui débordait.
// Toujours avec `couleursInterrupteur` (theme/accent.ts).
import { Switch as NativeSwitch, type SwitchProps } from "react-native";

export function Switch({ style, ...props }: SwitchProps) {
  return <NativeSwitch {...props} style={[{ alignSelf: "center" }, style]} />;
}
