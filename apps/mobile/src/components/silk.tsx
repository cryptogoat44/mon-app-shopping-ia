import { Image } from "expo-image";
import { useState } from "react";
import { Text, View, type StyleProp, type TextStyle } from "react-native";
import { getActiveScheme, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// La soie : les ondulations du logo, au bout droit des barres longues. La signature de l'app (demande du fondateur,
// 26 décembre 2026 : « notre marque de fabrique sur toutes les barres longues, discret, élégant »). Deux forces, jamais plus :
// - `bronze` : la barre principale, une par écran le plus souvent. Peinte sur sa couleur exacte (`action`) : à refaire si elle change ;
// - `ton` : les autres barres longues. Un voile transparent, qui prend la couleur de la barre : un filigrane.
// Rien ne bouge. Décorative : cachée à VoiceOver, elle ne reçoit jamais le doigt.

/** Largeur des plis, en points, quand la barre a la place. */
export const SILK_WIDTH = 92;
/** Dans un champ : la place qu'il faut après les mots pour que les plis se lisent. */
const FIELD_ROOM = 64;
/** Au bout d'un bouton : la même règle, à côté du libellé. « Suivre » et « Accepter » n'ont pas cette place : ce ne sont pas des barres longues. */
export const EDGE_ROOM = 36;

const SOURCES = {
  bronze: {
    light: require("../../assets/marque/eau/soie-bouton-noir.webp") as number,
    dark: require("../../assets/marque/eau/soie-bouton-ivoire.webp") as number,
  },
  ton: {
    light: require("../../assets/marque/eau/soie-voile-jour.webp") as number,
    dark: require("../../assets/marque/eau/soie-voile-nuit.webp") as number,
  },
} as const;

/** Les plis seuls, collés au bord droit de la place qu'on leur donne ; ils gardent leur bord gauche, qui se fond dans la barre. */
export function Silk({ tone }: { tone: keyof typeof SOURCES }) {
  return (
    <View style={styles.silk} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Image source={SOURCES[tone][getActiveScheme() === "dark" ? "dark" : "light"]} style={styles.image} contentFit="cover" contentPosition="left" transition={0} cachePolicy="memory" accessible={false} />
    </View>
  );
}

/** Les plis au bout d'un bouton, s'il reste assez de place après le libellé. Tout se joue dans la mise en page, sans mesure ni second
 * rendu (rien n'apparaît après coup) : trop à l'étroit, les plis passent à la ligne suivante, sous le bouton, qui les coupe. */
export function EdgeSilk({ tone }: { tone: keyof typeof SOURCES }) {
  return (
    <View style={styles.edge} pointerEvents="none">
      <View style={styles.edgeStart} />
      <View style={styles.edgeFolds}>
        <Silk tone={tone} />
      </View>
    </View>
  );
}

/** Dans un champ de recherche vide : la soie à son bout droit, jamais sous les mots. `text` et `textStyle` : le texte d'attente,
 * recopié invisible à sa place exacte (`left`) ; les plis prennent ce qui reste après lui, et ne viennent pas s'il reste trop peu
 * (un pli coupé au bord se lit comme une tache). Elle s'efface dès qu'on écrit. */
export function FieldSilk({ text, textStyle, left, maxFontSizeMultiplier }: { text: string; textStyle: StyleProp<TextStyle>; left: number; maxFontSizeMultiplier?: number }) {
  const [room, setRoom] = useState(0);
  return (
    <View style={[styles.field, { paddingLeft: left }]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
      <Text style={[textStyle, styles.copy]} numberOfLines={1} maxFontSizeMultiplier={maxFontSizeMultiplier}>
        {text}
      </Text>
      <View style={styles.rest} onLayout={(event) => setRoom(event.nativeEvent.layout.width)}>
        {room >= FIELD_ROOM ? <Silk tone="ton" /> : null}
      </View>
    </View>
  );
}

const styles = themedStyles(() => ({
  silk: { flexGrow: 1, width: "100%", maxWidth: SILK_WIDTH, overflow: "hidden" },
  image: { position: "absolute", top: 0, bottom: 0, left: 0, width: SILK_WIDTH },
  edge: { flexGrow: 1, alignSelf: "stretch", flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", alignContent: "flex-start", overflow: "hidden" },
  edgeStart: { width: 0, height: "100%" },
  edgeFolds: { flexGrow: 1, flexShrink: 0, flexBasis: EDGE_ROOM, maxWidth: SILK_WIDTH, height: "100%" },
  field: { position: "absolute", top: 0, bottom: 0, left: 0, right: 0, flexDirection: "row", alignItems: "center" },
  copy: { flexGrow: 0, flexShrink: 1, flexBasis: "auto", opacity: 0 },
  rest: { flexGrow: 1, flexShrink: 1, flexBasis: 0, alignSelf: "stretch", marginLeft: space.sm, alignItems: "flex-end" },
}));
