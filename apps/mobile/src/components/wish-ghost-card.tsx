import { Text, View } from "react-native";
import { t } from "@/i18n";
import { color, font, lineHeight, radius, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Croquis 51 « Envies vides : donner envie de garder » (validé par le fondateur le 16 décembre 2026 ; analyse
// « expérience », n° 21 : un écran vide qui montre ce qu'on y gagne) : à la place de l'icône fine de l'écran vide commun
// (components/empty-state.tsx, croquis 26), une envie « fantôme » : la case d'une pièce gardée, en pointillés et sans
// photo, avec la pastille « −20 % » d'une baisse de prix, puis deux traits à la place du nom et du prix.
// - La case a la forme des cases de la grille des Envies (4:5, le rayon commun des vignettes, R27) : le membre voit où
//   arrivera sa pièce. Un peu plus petite que sur le croquis (136 pt au lieu de 170) : sous l'en-tête du profil, la phrase
//   et « Spotter une pièce » restent ainsi plus près du pouce.
// - La pastille est celle d'une baisse de prix sur une case de « Récemment spottées » (croquis 44,
//   components/recent-searches.tsx) : l'accent de l'app, son texte au contraste du plein ; le vert du croquis est celui
//   du logo, réservé au « + » (lot « couleurs et logo »). Le pourcentage s'écrit comme partout (« −20 % », « −20% »).
// - Pointillés au filet (comme les places vides d'une photo à ajouter), traits à la couleur des squelettes : un dessin,
//   jamais une vraie envie. Muette pour VoiceOver (l'écran vide cache son illustration) : le titre et la phrase disent tout.

/** La baisse montrée sur l'envie fantôme (croquis 51). */
export const GHOST_DROP_PERCENT = 20;
/** La largeur de l'envie fantôme (la case a la forme 4:5 des cases de la grille). */
const GHOST_WIDTH = 136;
/** Point 68 des retours du build 11 : la pastille d'une case ne se coupe jamais ; son texte grandit jusqu'à 1,4 fois
 * (R20 : la case ne grandit pas avec lui) et passe à la ligne, dans la case, s'il ne tient pas. */
const TILE_BADGE_MAX_SCALE = 1.4;

export function WishGhostCard() {
  return (
    <View style={styles.ghost} testID="envie-fantome">
      <View style={styles.tile}>
        <View style={styles.badge}>
          <Text style={styles.badgeLabel} maxFontSizeMultiplier={TILE_BADGE_MAX_SCALE}>
            {t.retrouverPieces.tileDrop(GHOST_DROP_PERCENT)}
          </Text>
        </View>
      </View>
      <View style={[styles.line, styles.lineName]} />
      <View style={[styles.line, styles.linePrice]} />
    </View>
  );
}

const styles = themedStyles(() => ({
  ghost: { width: GHOST_WIDTH, gap: space.sm },
  // Croquis 51 : la case en pointillés de 1,5 pt, sans fond.
  tile: {
    aspectRatio: 4 / 5,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: color.filet,
    borderRadius: radius.thumb,
    borderCurve: "continuous",
  },
  // La pastille d'une baisse sur une case (croquis 44) : en haut à gauche, 22 pt de haut, en gélule.
  // Point 68 : bornée par la case (8 points de chaque côté), son texte y passe à la ligne au lieu d'en sortir.
  badge: {
    position: "absolute",
    left: space.sm,
    top: space.sm,
    maxWidth: GHOST_WIDTH - 2 * space.sm,
    minHeight: 22,
    justifyContent: "center",
    paddingHorizontal: space.sm,
    borderRadius: radius.full,
    backgroundColor: color.vert,
  },
  badgeLabel: { fontSize: font.label, lineHeight: lineHeight.label, fontWeight: weight.semibold, color: color.blanc },
  // Les deux traits du croquis : le nom (70 % de la case), le prix (35 %), à la couleur des squelettes.
  line: { height: 10, borderRadius: radius.full, backgroundColor: color.plinthe },
  lineName: { width: "70%" },
  linePrice: { width: "35%" },
}));
