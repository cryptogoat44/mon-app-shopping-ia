import { useEffect, useState, type Ref } from "react";
import { AccessibilityInfo, Platform, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { color, font, lineHeight, radius, size, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";
import { FLOATING_BAR } from "@/lib/tab-bar-metrics";
import { toastBottom } from "@/lib/toast-placement";
import { ACCESSIBILITY_TEXT_SCALE_FROM, buttonLabelMaxScale, wordSafeMaxScale } from "@/lib/text-fit";
import { useKeyboardHeight, useToastKeepClear } from "@/lib/toast-context";
import { Button } from "@/components/button";

// Bandeau discret en bas de l'écran, au-dessus de la barre d'onglets (en
// haut, il masquerait le bouton « Retour »). Conteneur pleine largeur +
// carte centrée : un élément positionné ignore « alignSelf » (calage à
// gauche sur écran large, corrigé au lot 2).
// Charte d'homogénéité (R10, 16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… Je ne
// veux que tu rates aucun endroit ») : la place des messages courts (lib/toast-placement.ts), une seule pour toute
// l'app : 16 pt au-dessus de la pilule (comme avant : tabBarSpace), au-dessus du clavier s'il est ouvert. Le message
// court ne s'empile jamais sur lui : le bandeau se déclare comme une zone à ne pas couvrir (useToastKeepClear), le
// message passe au-dessus. Ses actions : les boutons communs (R9), en rangée (compacts), le texte seul pour la plus
// discrète.

export interface NoticeAction {
  label: string;
  /** Libellé lu par les lecteurs d'écran, si différent du texte affiché. */
  accessibilityLabel?: string;
  role: "button" | "link";
  emphasis?: boolean;
  disabled?: boolean;
  onPress: () => void;
}

/** `overNavigation` : le bandeau est posé hors des écrans (le site, « Nouvelle version disponible », par-dessus la
 * navigation) ; il ne se déclare pas aux messages courts, qui n'ont pas d'écran où le compter. */
export function NoticeBanner({ message, actions, error, overNavigation = false }: { message: string; actions: NoticeAction[]; error?: string | null; overNavigation?: boolean }) {
  if (overNavigation) return <BannerBody message={message} actions={actions} error={error} />;
  return <KeptClearBanner message={message} actions={actions} error={error} />;
}

/** Dans un écran : le message court passe au-dessus du bandeau, jamais dessus. */
function KeptClearBanner(props: { message: string; actions: NoticeAction[]; error?: string | null }) {
  const keepClear = useToastKeepClear();
  return <BannerBody {...props} cardRef={keepClear} />;
}

function BannerBody({ message, actions, error, cardRef }: { message: string; actions: NoticeAction[]; error?: string | null; cardRef?: Ref<View> }) {
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const { height: windowHeight, width: windowWidth, fontScale } = useWindowDimensions();
  const [height, setHeight] = useState<number | undefined>(undefined);

  useEffect(() => {
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(message);
  }, [message]);

  // La place des messages courts (retours du build 3, point 5 : 16 points au-dessus de la barre flottante, quelle que
  // soit la zone du bas ; avant, 72 fixes, qui touchaient la pilule sur iPhone SE et le site) ; au-dessus du clavier.
  const bottom = toastBottom({
    insetBottom: insets.bottom,
    insetTop: insets.top,
    barHeight: Platform.OS === "web" ? FLOATING_BAR.webHeight : FLOATING_BAR.height,
    keyboardHeight,
    windowHeight,
    toastHeight: height,
  });

  // Recette à la plus grande taille du texte (point 69 : la phrase rognée en hauteur, « Lire la politique » hors de
  // l'écran). Les actions ne grandissent que tant que chacun de leurs mots tient dans la carte (lib/text-fit.ts) et ne
  // dépassent jamais sa largeur (elles passent à la ligne entre leurs mots) ; la phrase aussi, aucun de ses mots n'est coupé
  // (« confidentialité » sur 375 points). Aux tailles d'accessibilité seulement, la
  // carte s'arrête sous le haut de l'écran et sa phrase défile ; à la taille normale, rien ne change.
  const inner = Math.min(windowWidth - 2 * space.page, size.contentMaxWidth) - 2 * space.md - 2;
  const tall = fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM;
  const body = (
    <>
      <Text style={styles.text} maxFontSizeMultiplier={wordSafeMaxScale(message, font.secondary, inner)}>
        {message}
      </Text>
      {error ? (
        <Text style={styles.error} accessibilityRole="alert" maxFontSizeMultiplier={wordSafeMaxScale(error, font.caption, inner)}>
          {error}
        </Text>
      ) : null}
    </>
  );

  return (
    <View style={[styles.wrapper, { bottom }]} pointerEvents="box-none">
      <View
        ref={cardRef}
        collapsable={false}
        style={[styles.banner, tall ? { maxHeight: Math.max(0, windowHeight - bottom - insets.top - space.md) } : null]}
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
      >
        {tall ? (
          <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
            {body}
          </ScrollView>
        ) : (
          body
        )}
        <View style={styles.actions}>
          {actions.map((action) => (
            <Button
              key={action.label}
              variant={action.emphasis ? "secondary" : "tertiary"}
              size={action.emphasis ? "compact" : "regular"}
              label={action.label}
              accessibilityLabel={action.accessibilityLabel}
              disabled={action.disabled}
              onPress={action.onPress}
              maxFontSizeMultiplier={buttonLabelMaxScale(action.label, inner, action.emphasis ? "compact" : "text")}
              style={styles.action}
            />
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = themedStyles(() => ({
  wrapper: { position: "absolute", left: space.page, right: space.page, alignItems: "center", zIndex: 10 },
  banner: {
    width: "100%",
    maxWidth: size.contentMaxWidth,
    backgroundColor: color.surface,
    borderColor: color.filet,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.photo,
    borderCurve: "continuous",
    padding: space.md,
    shadowColor: color.ombre,
    shadowOpacity: 0.08,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  text: { fontSize: font.secondary, color: color.encre, lineHeight: lineHeight.secondary },
  error: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.erreur, marginTop: space.xs },
  actions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", alignItems: "center", gap: space.sm, marginTop: space.sm },
  // Jamais plus large que la carte : le libellé passe à la ligne entre ses mots (ses mots tiennent : plafond ci-dessus).
  action: { maxWidth: "100%" },
  // Aux tailles d'accessibilité : la phrase cède sa hauteur aux actions, qui restent toujours visibles.
  scroll: { flexShrink: 1, flexGrow: 0 },
}));
