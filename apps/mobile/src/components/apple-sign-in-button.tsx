import { useState } from "react";
import { Platform, View, type StyleProp, type ViewStyle } from "react-native";
import { SymbolView } from "expo-symbols";
import { t } from "@/i18n";
import { Button } from "@/components/button";
import { ErrorMessage } from "@/components/error-message";
import { signInWithApple } from "@/lib/apple-sign-in";
import { translateAuthError } from "@/lib/auth-errors";
import { optInFeatures } from "@/lib/features";
import { font, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// « Continuer avec Apple » (décision du fondateur du 16 décembre 2026 : prêt avant la version 1, rien d'allumé sans sa
// phrase) : sous « Se connecter » et « Créer mon compte », app iPhone seulement, et seulement si l'option
// EXPO_PUBLIC_FEATURE_APPLE_SIGN_IN est allumée (lib/features.ts, éteinte par défaut : rien ne s'affiche aujourd'hui).
// Le bouton gris commun (version 6) avec le logo d'Apple : une forme personnalisée que les règles d'Apple permettent pour ce
// bouton, à la même hauteur que les autres. Le logo est le symbole d'Apple (SF Symbols « apple.logo »), le seul
// dessin hors de la famille d'icônes (components/icons.tsx) : Apple l'exige sur ce bouton.
// La place exacte (au-dessus du formulaire, comme Pinterest ? sous le bouton ?) reste à dessiner sur les croquis 9
// et 13 avant d'allumer l'option : liste des croquis à faire.

/** Affiché seulement sur l'app iPhone, option allumée (constante du build). */
export const APPLE_SIGN_IN_SHOWN = optInFeatures.appleSignIn && Platform.OS === "ios";

export function AppleSignInButton({ style }: { style?: StyleProp<ViewStyle> }) {
  const [error, setError] = useState<string | null>(null);
  if (!APPLE_SIGN_IN_SHOWN) return null;

  async function start() {
    setError(null);
    try {
      const outcome = await signInWithApple();
      // Fenêtre fermée par le membre : rien à dire. Session ouverte : le layout racine mène à l'écran suivant.
      if (outcome.kind === "failed") setError(outcome.message ? translateAuthError(outcome.message) : t.auth.appleFailed);
    } catch {
      setError(t.auth.appleFailed);
    }
  }

  return (
    <View style={style}>
      {/* Occupé (la fenêtre d'Apple ouverte, puis l'échange du code) : la roue dans le bouton, jamais deux départs. */}
      <Button
        variant="secondary"
        fullWidth
        label={t.auth.continueWithApple}
        icon={(tint) => <SymbolView name="apple.logo" tintColor={tint} size={font.body} accessibilityElementsHidden importantForAccessibility="no" />}
        onPress={start}
        testID="continuer-avec-apple"
      />
      {error ? <ErrorMessage style={styles.error}>{error}</ErrorMessage> : null}
    </View>
  );
}

const styles = themedStyles(() => ({
  error: { fontSize: font.caption, marginTop: space.sm },
}));
