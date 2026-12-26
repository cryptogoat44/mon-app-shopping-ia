import { View, type ViewProps } from "react-native";
import { useSafeAreaInsets, type Edge } from "react-native-safe-area-context";

// La page, entre l'heure et la barre d'accueil. Simulateur du fondateur sur 5e8f1b9 (26 décembre 2026) : « la page d'attente
// arrive trop haut puis redescend d'un coup », et la page des résultats aussi. La vue du même nom de la bibliothèque
// (react-native-safe-area-context) ne connaît ses marges qu'une fois posée à l'écran : chaque nouvelle page était dessinée une
// première fois sans elles. Ici, elles sont lues avant de dessiner : la page est à sa place dès la première image.
// Le style donné ne porte pas de marge intérieure (tests/marges-de-page.test.ts).
// Seul l'écran du lecteur garde la vue de la bibliothèque : ses réglages sont validés, rien n'y change.

const EVERY_EDGE: readonly Edge[] = ["top", "right", "bottom", "left"];

export function SafeAreaView({ edges = EVERY_EDGE, style, ...view }: ViewProps & { edges?: readonly Edge[] }) {
  const insets = useSafeAreaInsets();
  const margin = (edge: Edge) => (edges.includes(edge) ? insets[edge] : 0);
  return <View {...view} style={[style, { paddingTop: margin("top"), paddingRight: margin("right"), paddingBottom: margin("bottom"), paddingLeft: margin("left") }]} />;
}
