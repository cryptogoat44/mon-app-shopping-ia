import { memo, useId } from "react";
import { Platform, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { FLOATING_BAR, barFade } from "@/lib/tab-bar-metrics";
import { color } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Version 6 : la page s'éteint dans la couleur du fond derrière la barre du bas. Aucun mot ni bout de photo ne se lit
// sous la barre ni autour d'elle. Un dégradé FIXE : dessiné une fois, jamais recalculé pendant le défilement. Il ne
// reçoit aucun toucher et VoiceOver ne le voit pas. Posé une seule fois, dans la pilule commune
// (components/tab-bar.tsx, FloatingBarShell) : tous les onglets et les écrans du Résultat l'ont.

/** Le fondu derrière la barre du bas. `insetBottom` : la zone sûre du bas ; `tint` : la couleur de la page. */
export const BarFade = memo(function BarFade({ insetBottom, tint = color.porcelaine }: { insetBottom: number; tint?: string }) {
  // Un identifiant par dessin : sur le site, la barre des onglets et celle du Résultat sont dans la même page.
  const id = `fondu${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const { height, stops } = barFade(insetBottom, Platform.OS === "web" ? FLOATING_BAR.webHeight : FLOATING_BAR.height);
  return (
    <View pointerEvents="none" style={[styles.fade, { height }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width="100%" height={height}>
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            {stops.map((stop) => (
              <Stop key={stop.offset} offset={stop.offset} stopColor={tint} stopOpacity={stop.opacity} />
            ))}
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height={height} fill={`url(#${id})`} />
      </Svg>
    </View>
  );
});

const styles = themedStyles(() => ({
  fade: { position: "absolute", left: 0, right: 0, bottom: 0 },
}));
