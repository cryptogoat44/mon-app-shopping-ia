import { requireNativeView, requireOptionalNativeModule } from "expo";
import { useEffect, useRef, useState, type ComponentType, type ReactNode, type RefObject } from "react";
import { Keyboard, Platform, View, type KeyboardEvent, type StyleProp, type ViewProps, type ViewStyle } from "react-native";
import { typingLift } from "@/lib/typing-lift";

// Retour du fondateur du 1er janvier 2027 (Spotto filmé à côté d'Instagram) : la zone d'écriture d'une conversation et ses
// messages suivent le clavier d'un seul bloc, sur la courbe de l'iPhone (modules/typing-dock, où la cause est écrite).
// Avant : `KeyboardAvoidingView`, qui descendait la zone d'écriture à vitesse constante et rétrécissait la conversation d'un coup.
// Le site, Android, ou un iPhone sans ce module : des vues ordinaires ; la zone d'écriture se pose au-dessus du clavier, sans glisser.

interface DockProps extends ViewProps {
  part: "bar" | "thread";
  gap?: number;
  settled?: number;
}

const Native: ComponentType<DockProps> | null =
  Platform.OS === "ios" && requireOptionalNativeModule("TypingDock") !== null ? requireNativeView<DockProps>("TypingDock") : null;

export interface TypingDock {
  /** À combien de points du bas de l'écran la zone d'écriture est posée, clavier arrivé. */
  settled: number;
  gap: number;
  /** De combien la fin de la conversation se défile plus loin que sa taille (le clavier est par-dessus). */
  beyond: RefObject<number>;
  /** La place à ajouter sous la conversation quand elle ne défile pas d'elle-même au-dessus du clavier. */
  room: number;
}

/** `gap` : ce que la zone d'écriture garde de moins sous elle, clavier ouvert (la barre d'accueil de l'iPhone est dessous). */
export function useTypingDock(gap: number): TypingDock {
  // Déjà ouvert quand l'écran arrive : posé tout de suite au-dessus de lui.
  const [settled, setSettled] = useState(() => (Platform.OS === "web" ? 0 : typingLift(Keyboard.metrics()?.height ?? 0, gap)));
  const beyond = useRef(Native ? settled : 0);
  useEffect(() => {
    if (Platform.OS === "web") return;
    // Arrivé, il remet aussi la fin de la conversation à sa place : un écran ouvert pendant que le clavier se ferme n'a pas vu partir
    // son mouvement, et gardait la place d'un clavier absent.
    const place = (event: KeyboardEvent) => {
      const lift = typingLift(event.endCoordinates.height, gap);
      if (Native) beyond.current = lift;
      setSettled(lift);
    };
    const gone = () => {
      beyond.current = 0;
      setSettled(0);
    };
    if (!Native) {
      const shown = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", place);
      const hidden = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide", gone);
      return () => {
        shown.remove();
        hidden.remove();
      };
    }
    const subscriptions = [
      // Le mouvement est celui de l'iPhone ; l'app retient seulement où il finit.
      Keyboard.addListener("keyboardWillShow", (event) => {
        beyond.current = typingLift(event.endCoordinates.height, gap);
      }),
      Keyboard.addListener("keyboardWillHide", () => {
        beyond.current = 0;
      }),
      Keyboard.addListener("keyboardDidShow", place),
      Keyboard.addListener("keyboardDidHide", gone),
    ];
    return () => subscriptions.forEach((subscription) => subscription.remove());
  }, [gap]);
  return { settled, gap, beyond, room: Native ? 0 : settled };
}

/** La conversation : elle garde toute la hauteur, et défile au-dessus du clavier avec la zone d'écriture. */
export function DockedThread({ dock, style, children }: { dock: TypingDock; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  if (!Native) return <View style={style}>{children}</View>;
  return (
    <Native part="thread" gap={dock.gap} style={style}>
      {children}
    </Native>
  );
}

/** La zone d'écriture, posée au bas de l'écran. `style` : sans `bottom`, donné ici. */
export function DockedBar({ dock, style, children, ...rest }: Omit<ViewProps, "style"> & { dock: TypingDock; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const placed = [style, { position: "absolute", left: 0, right: 0, bottom: dock.settled } as const];
  if (!Native) {
    return (
      <View {...rest} style={placed}>
        {children}
      </View>
    );
  }
  return (
    <Native {...rest} part="bar" gap={dock.gap} settled={dock.settled} style={placed}>
      {children}
    </Native>
  );
}
