import type { ReactNode } from "react";
import { Pressable, View, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import { hoveredStyle, pressedStyle, type PressableWebState } from "@/theme/pressed";

// La zone touchable d'un lien vers un écran de l'app : l'enfant de `<Link href=… asChild>` d'Expo Router (sur le site,
// un vrai <a href> : nouvel onglet, adresse au survol). Revue « site web » du 16 décembre 2026 : `<Link asChild>`
// fusionne le style de son enfant comme un OBJET ; un style en fonction (`withPressed`, l'appui et le survol communs)
// y était perdu en entier, sur le site comme sur l'iPhone : « Mot de passe oublié ? » tombait à gauche, sans ses 44 pt
// (croquis 9 : à droite, sous le mot de passe), et rien ne pâlissait au toucher. Ici, la zone garde son style (un
// objet) ; l'appui (et le survol, sur le site) pâlit son contenu, comme `withPressed` (theme/pressed.ts).
// Usage : <Link href="/conditions" asChild><LinkPressable accessibilityRole="link" style={styles.zone}>…</LinkPressable></Link>
export function LinkPressable({ style, children, ...rest }: Omit<PressableProps, "style" | "children"> & { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  return (
    <Pressable {...rest} style={style}>
      {({ pressed, hovered }: PressableWebState) => <View style={pressed ? pressedStyle : hovered ? hoveredStyle : null}>{children}</View>}
    </Pressable>
  );
}
