import type { ColorScheme } from "@/theme/tokens";
import { EXAMPLE_IMAGE } from "@/lib/example-guide";
import type { PieceOutline } from "@/lib/piece-outline-types";

// La lumière sur le sac de l'exemple guidé (app/(app)/exemple.tsx) : le dessin est à nous (components/example-art.tsx),
// donc sa lumière est déjà prête, rangée dans l'app. Images calculées par lib/piece-light-layers.ts à partir du seul sac
// (anse et corps), pour 300 points de large ; à refaire si le dessin ou les couleurs du thème changent.

const WIDE = require("../../assets/images/trace/exemple-grand.png") as number;
const FLASH = require("../../assets/images/trace/exemple-eclat.png") as number;
/** Le milieu du corps du sac, dans le repère du dessin. */
const center = { x: 210 / EXAMPLE_IMAGE.width, y: 200 / EXAMPLE_IMAGE.height };

/** Par thème : sur un fond clair, le halo est de bronze ; sur un fond sombre, de champagne. */
export const EXAMPLE_LIGHT: Record<ColorScheme, PieceOutline> = {
  light: {
    level: "piece",
    center,
    day: 1,
    layers: { wide: WIDE, near: require("../../assets/images/trace/exemple-halo-jour.png") as number, edge: require("../../assets/images/trace/exemple-fil-jour.png") as number, flash: FLASH },
  },
  dark: {
    level: "piece",
    center,
    day: 0,
    layers: { wide: WIDE, near: require("../../assets/images/trace/exemple-halo-nuit.png") as number, edge: require("../../assets/images/trace/exemple-fil-nuit.png") as number, flash: FLASH },
  },
};
