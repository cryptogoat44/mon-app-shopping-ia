import { useCallback, useReducer, useRef, type ReactElement } from "react";
import { Text, View } from "react-native";
import { getActiveLocale, t } from "@/i18n";
import { color, font, lineHeight, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";
import { Button } from "@/components/button";
import { ErrorMessage } from "@/components/error-message";
import { RobotCheckFrame } from "@/components/robot-check-frame";
import { useAnnounce } from "@/lib/accessibility";
import { INITIAL_ROBOT_CHECK, robotCheckReducer, turnstileSiteKey, type RobotCheckStatus, type RobotMessage } from "@/lib/robot-check";

// Protection anti-robots (point 17) : voir src/lib/robot-check.ts et
// apps/mobile/ANTI-ROBOTS.md. Clé publique lue au build (EXPO_PUBLIC_*).
const SITE_KEY = turnstileSiteKey(process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY);

export interface RobotCheck {
  /** Vrai sans protection (clé absente), ou quand un jeton attend. */
  ready: boolean;
  /** Pour UN appel : { token } (token null sans protection), puis un nouveau
   * jeton est aussitôt redemandé ; null si aucun jeton n'attend (ne rien envoyer). */
  take: () => { token: string | null } | null;
  /** Le widget à afficher au-dessus du bouton d'envoi ; null sans protection. */
  widget: ReactElement | null;
}

/** Une vérification anti-robots par écran ; le jeton est à usage unique. */
export function useRobotCheck(): RobotCheck {
  const [state, dispatch] = useReducer(robotCheckReducer, INITIAL_ROBOT_CHECK);
  // Jeton lu au moment de l'appel, même si l'écran n'a pas encore été redessiné.
  const tokenRef = useRef<string | null>(null);
  tokenRef.current = state.token;
  const generation = state.generation;

  const onMessage = useCallback((message: RobotMessage) => dispatch({ ...message, generation }), [generation]);
  const take = useCallback(() => {
    if (SITE_KEY === null) return { token: null };
    const token = tokenRef.current;
    // Deux appuis rapprochés : le second ne trouve plus de jeton et n'envoie rien.
    if (token === null) return null;
    tokenRef.current = null;
    dispatch({ type: "used" });
    return { token };
  }, []);

  if (SITE_KEY === null) return { ready: true, take, widget: null };
  return {
    ready: state.token !== null,
    take,
    widget: (
      <RobotCheckBox status={state.status} onRetry={() => dispatch({ type: "retry" })}>
        <RobotCheckFrame key={generation} siteKey={SITE_KEY} locale={getActiveLocale()} title={t.robotCheck.frameTitle} onMessage={onMessage} />
      </RobotCheckBox>
    ),
  };
}

// Charte d'homogénéité (R16 et R9 ; décision du fondateur du 16 décembre 2026) : l'échec se dit comme toutes les
// erreurs (components/error-message.tsx : couleur d'erreur, annoncé), « Réessayer » est le bouton secondaire commun.
function RobotCheckBox({ status, onRetry, children }: { status: RobotCheckStatus; onRetry: () => void; children: ReactElement }) {
  // « Vérification… » dite aussi sur l'iPhone (la zone annoncée ne parle que sur Android et le site) ; l'échec, lui,
  // passe par ErrorMessage, déjà annoncé (analyse VoiceOver du 16 décembre 2026).
  useAnnounce(status === "loading" ? t.robotCheck.checking : null);
  return (
    <View style={styles.box}>
      {children}
      {status === "loading" ? (
        <Text style={styles.status} accessibilityLiveRegion="polite">
          {t.robotCheck.checking}
        </Text>
      ) : null}
      {status === "error" ? (
        <>
          <ErrorMessage style={styles.status}>{t.robotCheck.failed}</ErrorMessage>
          <Button variant="secondary" label={t.robotCheck.retry} onPress={onRetry} />
        </>
      ) : null}
    </View>
  );
}

const styles = themedStyles(() => ({
  box: { alignItems: "center", marginTop: space.lg, gap: space.xs },
  status: { fontSize: font.caption, color: color.acier, textAlign: "center", lineHeight: lineHeight.caption },
}));
