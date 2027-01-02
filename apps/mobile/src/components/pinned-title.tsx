import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { Animated, FlatList, Platform, ScrollView, View, type StyleProp, type ViewStyle } from "react-native";
import type { HeaderScrollProps } from "@/components/screen-header";
import { pause } from "@/lib/refresh-band";
import type { ScrollTopTarget } from "@/lib/use-tab-scroll-to-top";
import { refreshBand } from "@/theme/motion";
import { color } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Le titre d'une racine d'onglet est en tête de sa liste et défile avec elle (retours du build 11, point 9). Quand on TIRE la liste
// vers le bas, il reste en haut de l'écran et la bande de rechargement s'ouvre entre lui et le contenu (idée validée par le
// fondateur le 26 décembre 2026, components/refresh-band.tsx) : il remonte d'autant que la liste descend, sur le fil de
// l'affichage, et son fond plein cache la bande au repos. Le reste du temps, rien ne change.
//   const title = usePinnedTitle(() => list.current);
//   <Pinned.FlatList ref={list} {...title.scrollProps} refreshControl={<AppRefreshControl pinned={title} … />}
//     ListHeaderComponent={<PinnedTitle pinned={title}>…</PinnedTitle>} />
// Le site n'a pas ce geste : listes et titre y sont ceux de toujours.

const WEB = Platform.OS === "web";
const useNativeDriver = !WEB;

/** Les listes dont le défilement est suivi sur le fil de l'affichage. */
export const Pinned = {
  FlatList: (WEB ? FlatList : Animated.FlatList) as typeof FlatList,
  ScrollView: (WEB ? ScrollView : Animated.ScrollView) as typeof ScrollView,
};

type ScrollListener = HeaderScrollProps["onScroll"];

function createPin() {
  const y = new Animated.Value(0);
  let offset = 0;
  let list: () => ScrollTopTarget | null | undefined = () => null;
  let listener: ScrollListener | undefined;
  let landed: (() => void) | undefined;
  const note: ScrollListener = (event) => {
    offset = event.nativeEvent.contentOffset.y;
    if (offset > -1) landed?.();
    listener?.(event);
  };
  return {
    /** De combien le titre remonte : autant que la liste est tirée, jamais quand elle défile. */
    shift: y.interpolate({ inputRange: [-1, 0], outputRange: [-1, 0], extrapolateLeft: "extend", extrapolateRight: "clamp" }),
    scrollProps: {
      onScroll: WEB ? note : (Animated.event([{ nativeEvent: { contentOffset: { y } } }], { useNativeDriver, listener: note }) as ScrollListener),
      // iOS ne prévient pas plus souvent que ce nombre de millisecondes : à 16, le titre tremblerait sur un écran à 120 images/s.
      scrollEventThrottle: WEB ? 16 : 1,
    },
    follow(nextList: typeof list, nextListener: ScrollListener | undefined) {
      list = nextList;
      listener = nextListener;
    },
    /** La liste est tout en haut (ou tirée) : rien de ce que le membre lit n'est au-dessous (components/capsule-room.tsx). */
    atTop: () => offset < 1,
    /** Une liste vient d'être posée, tout en haut. */
    reset() {
      offset = 0;
      y.setValue(0);
    },
    /** Referme la bande en ramenant la liste en haut, image par image : iOS, lui, pose d'un coup la place finale et n'anime que ce
     * qu'il connaît, le titre pourrait sauter. Rien si le membre est déjà descendu dans la liste. */
    async close() {
      if (offset > -1) return;
      const home = new Promise<void>((resolve) => {
        landed = resolve;
      });
      const target = list();
      if (target?.scrollToOffset) target.scrollToOffset({ offset: 0, animated: true });
      else target?.scrollTo?.({ y: 0, animated: true });
      await Promise.race([home, pause(refreshBand.close)]);
      landed = undefined;
    },
    /** Tout est au repos : React apprend la place finale du titre. Le fil de l'affichage ne la lui dit qu'à la fin d'un geste du
     * doigt, jamais après un retour en haut demandé par l'app ; sans cela, les boutons du titre se croiraient encore plus haut. */
    settle() {
      if (offset > -1) Animated.timing(y, { toValue: 0, duration: refreshBand.settle, useNativeDriver }).start();
    },
  };
}

export type PinnedTitleState = { pin: ReturnType<typeof createPin>; height: number; setHeight: (height: number) => void; scrollProps: HeaderScrollProps };

/** `list` : la liste affichée, relue au moment de refermer la bande ; `onScroll` : ce que l'écran suivait déjà en défilant. */
export function usePinnedTitle(list: () => ScrollTopTarget | null | undefined, onScroll?: ScrollListener): PinnedTitleState {
  const [pin] = useState(createPin);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    pin.follow(list, onScroll);
  });
  return { pin, height, setHeight, scrollProps: pin.scrollProps };
}

/** Le titre lui-même, tout en haut du contenu et sur toute la largeur. */
export function PinnedTitle({ pinned, style, children }: { pinned: PinnedTitleState; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const { pin, setHeight } = pinned;
  useEffect(() => {
    pin.reset();
  }, [pin]);
  // Oubliée au moment même où le titre s'en va : le Profil passe d'une liste à l'autre, et la hauteur du suivant ne doit pas être effacée.
  useLayoutEffect(() => () => setHeight(0), [setHeight]);
  if (WEB) return <View style={style}>{children}</View>;
  return (
    <Animated.View onLayout={(event) => setHeight(event.nativeEvent.layout.height)} style={[styles.title, style, { transform: [{ translateY: pin.shift }] }]}>
      {children}
    </Animated.View>
  );
}

const styles = themedStyles(() => ({
  title: { backgroundColor: color.porcelaine, zIndex: 1 },
}));
