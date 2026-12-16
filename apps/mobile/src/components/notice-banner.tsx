import { useEffect, useState, type Ref } from "react";
import { AccessibilityInfo, Platform, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { color, font, lineHeight, radius, size, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";
import { FLOATING_BAR } from "@/lib/tab-bar-metrics";
import { toastBottom } from "@/lib/toast-placement";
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
  const { height: windowHeight } = useWindowDimensions();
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

  return (
    <View style={[styles.wrapper, { bottom }]} pointerEvents="box-none">
      <View
        ref={cardRef}
        collapsable={false}
        style={styles.banner}
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
      >
        <Text style={styles.text}>{message}</Text>
        {error ? (
          <Text style={styles.error} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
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
            />
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = themedStyles(() => ({
  wrapper: { position: "absolute", left: space.md, right: space.md, alignItems: "center", zIndex: 10 },
  banner: {
    width: "100%",
    maxWidth: size.contentMaxWidth,
    backgroundColor: color.surface,
    borderColor: color.filet,
    borderWidth: 1,
    borderRadius: radius.card,
    borderCurve: "continuous",
    padding: space.md,
    shadowColor: color.ombre,
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  text: { fontSize: font.secondary, color: color.encre, lineHeight: lineHeight.secondary },
  error: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.erreur, marginTop: space.xs },
  actions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", alignItems: "center", gap: space.sm, marginTop: space.sm },
}));
