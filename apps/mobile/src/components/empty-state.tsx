import type { ReactNode } from "react";
import { Text, useWindowDimensions, View, type StyleProp, type ViewStyle } from "react-native";
import { t } from "@/i18n";
import { Button } from "@/components/button";
import { ErrorMessage } from "@/components/error-message";
import { LARGE_TITLE_MAX_SCALE } from "@/components/screen-header";
import { emptyStateCaps } from "@/lib/text-fit";
import { color, font, lineHeight, serifFont, serifLineHeight, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// L'écran vide, et l'écran en échec, de toute l'app (charte d'homogénéité, règle R16 ; croquis 26 « Un écran vide »,
// validé par le fondateur le 16 décembre 2026 : « Partout (Activité, Envies, Vault, Fil, collections, résultats sans
// correspondance) : une icône fine, un titre court, une phrase, UNE action. Plus jamais trois boutons empilés. »).
// - Vide : l'icône fine (44 pt, trait fin, acier, muette pour VoiceOver), le titre en police éditoriale, une phrase en
//   acier, puis au plus UNE action (bouton gris plein, ou le texte seul). Centré, mêmes écarts partout.
// - Erreur (`variant="error"`) : « même modèle pour une erreur » (croquis 26) : la phrase dit l'échec (annoncée par
//   VoiceOver, components/error-message.tsx), puis « Réessayer », le texte seul. components/load-failure.tsx l'utilise.
// - Très grand texte (recette du build 12 dans le simulateur, point 61, 18 décembre 2026 : « Aucune conversation pour
//   l'instant » coupé en plein mot, « conversatio / n », « Aucun / e ») : le titre, la phrase et l'action passent à la
//   ligne ENTRE leurs mots ; chacun grandit au plus jusqu'à ce que son mot le plus large tienne encore sur une ligne de
//   la boîte (lib/text-fit.ts, emptyStateCaps), et le titre pas au-delà du grand titre d'iOS (LARGE_TITLE_MAX_SCALE).
//   Décidé avant de dessiner, d'après la largeur de l'écran et le texte lui-même (titres variables compris, « Nora n'a
//   encore rien publié »).

/** La taille de l'icône fine d'un écran vide (croquis 26) : l'écran la dessine à cette taille, en `color.acier`. */
export const EMPTY_ICON_SIZE = 44;
/** Le trait de cette icône (croquis 26 : 1,2 dans une boîte de 24). */
export const EMPTY_ICON_STROKE = 1.2;

export interface EmptyStateAction {
  label: string;
  onPress: () => unknown;
  /** « secondary » (gris plein, par défaut) ou « tertiary » (le texte seul). Jamais un bouton plein ici. */
  variant?: "secondary" | "tertiary";
  testID?: string;
}

type EmptyStateProps =
  | {
      variant?: "empty";
      /** L'icône fine, dessinée par l'écran (EMPTY_ICON_SIZE, color.acier, EMPTY_ICON_STROKE) ; ou, aux Envies vides,
       * l'envie fantôme du croquis 51 (components/wish-ghost-card.tsx). Muette pour VoiceOver dans les deux cas. */
      icon?: ReactNode;
      title: string;
      /** `system` : la police du téléphone (Réglages et leurs pages, où la police éditoriale ne sert jamais). */
      titleFont?: "serif" | "system";
      /** UNE phrase. */
      message?: string;
      action?: EmptyStateAction;
      style?: StyleProp<ViewStyle>;
      testID?: string;
    }
  | {
      variant: "error";
      icon?: ReactNode;
      title?: string;
      /** Ce qui a échoué, en une phrase (lib/load-error.ts : hors ligne, ou le message du serveur). */
      message: string;
      /** « Réessayer ». */
      onRetry: () => unknown;
      style?: StyleProp<ViewStyle>;
      testID?: string;
    };

export function EmptyState(props: EmptyStateProps) {
  const error = props.variant === "error";
  const action: EmptyStateAction | undefined = error
    ? { label: t.common.retry, onPress: props.onRetry, variant: "tertiary" }
    : props.action;
  // Point 61 : les plafonds qui gardent chaque mot entier, d'après la largeur de l'écran (suivie en direct).
  const { width } = useWindowDimensions();
  const caps = emptyStateCaps(width, { title: props.title, message: props.message, action: action?.label, actionTextOnly: action?.variant === "tertiary" }, LARGE_TITLE_MAX_SCALE);
  return (
    <View style={[styles.box, props.style]} testID={props.testID}>
      {props.icon ? (
        <View style={styles.icon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {props.icon}
        </View>
      ) : null}
      {props.title ? (
        <Text style={!error && props.titleFont === "system" ? styles.titleSystem : styles.title} accessibilityRole="header" maxFontSizeMultiplier={caps.title}>
          {props.title}
        </Text>
      ) : null}
      {error ? (
        <ErrorMessage tone="plain" style={styles.message} maxFontSizeMultiplier={caps.message}>
          {props.message}
        </ErrorMessage>
      ) : props.message ? (
        <Text style={[styles.message, styles.messageQuiet]} maxFontSizeMultiplier={caps.message}>
          {props.message}
        </Text>
      ) : null}
      {action ? (
        <Button
          variant={action.variant ?? "secondary"}
          label={action.label}
          onPress={action.onPress}
          testID={action.testID}
          maxFontSizeMultiplier={caps.action}
          style={styles.action}
        />
      ) : null}
    </View>
  );
}

const styles = themedStyles(() => ({
  // Croquis 26 : centré, 40 pt de marge de chaque côté (EMPTY_STATE_BOX.padding, lib/text-fit.ts) ; version 6 : 8 pt
  // entre le titre et la phrase, 20 avant l'action.
  box: { alignItems: "center", paddingHorizontal: space.xl + space.sm, paddingVertical: space.xl, gap: space.sm },
  icon: { marginBottom: space.sm },
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre, textAlign: "center" },
  titleSystem: { fontWeight: weight.semibold, fontSize: font.body, lineHeight: lineHeight.body, color: color.encre, textAlign: "center" },
  message: { fontSize: font.secondary, lineHeight: lineHeight.secondary, textAlign: "center" },
  messageQuiet: { color: color.acier },
  action: { marginTop: space.cell },
}));
