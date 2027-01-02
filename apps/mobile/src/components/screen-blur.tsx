import { requireNativeView, requireOptionalNativeModule } from "expo";
import { useEffect, useState, type ComponentType } from "react";
import { Animated, Platform, StyleSheet, type ViewProps, type ViewStyle } from "react-native";
import { color, getActiveScheme } from "@/theme/tokens";
import { easing, messageMenu } from "@/theme/motion";
import { useReduceTransparency } from "@/lib/use-reduce-transparency";
import { themedStyles } from "@/theme/themed-styles";

// Tout l'écran se floute derrière le menu d'un message, comme sur Instagram (1er janvier 2027, demande du fondateur). Sur l'iPhone,
// c'est lui qui le dessine (modules/screen-blur) ; sur le site, le navigateur. « Réduire la transparence », Android, ou un iPhone
// sans ce module : le fond de l'app, presque plein, qui paraît en fondu.

interface BlurProps extends ViewProps {
  shown: boolean;
  dark: boolean;
  tint: string;
  openMs: number;
  closeMs: number;
}

const Native: ComponentType<BlurProps> | null =
  Platform.OS === "ios" && requireOptionalNativeModule("ScreenBlur") !== null ? requireNativeView<BlurProps>("ScreenBlur") : null;

/** Le pilote natif ; le site n'en a pas. */
const useNativeDriver = Platform.OS !== "web";

export function ScreenBlur({ shown }: { shown: boolean }) {
  const reduceTransparency = useReduceTransparency();
  if (Native && !reduceTransparency) {
    return (
      <Native
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
        shown={shown}
        dark={getActiveScheme() === "dark"}
        tint={color.flou}
        openMs={messageMenu.blur.open}
        closeMs={messageMenu.blur.close}
      />
    );
  }
  return <Veil shown={shown} />;
}

function Veil({ shown }: { shown: boolean }) {
  const [opacity] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(opacity, { toValue: shown ? 1 : 0, duration: shown ? messageMenu.blur.open : messageMenu.blur.close, easing: easing.standard, useNativeDriver }).start();
  }, [shown, opacity]);
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, Platform.OS === "web" ? [styles.tint, WEB_BLUR] : styles.plain, { opacity }]} />;
}

/** Le flou du navigateur (react-native-web le passe tel quel ; React Native n'en connaît pas le nom). */
const WEB_BLUR = { backdropFilter: "blur(28px) saturate(1.4)" } as ViewStyle;

const styles = themedStyles(() => ({
  tint: { backgroundColor: color.flou },
  plain: { backgroundColor: color.barre },
}));
