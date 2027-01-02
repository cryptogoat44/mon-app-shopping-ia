import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, ActivityIndicator, Platform, RefreshControl, View, type RefreshControlProps, type StyleProp, type ViewStyle } from "react-native";
import type { PinnedTitleState } from "@/components/pinned-title";
import { LoadingBand, RefreshBand, type BandPhase } from "@/components/refresh-band";
import { loadingAccessibility } from "@/components/skeleton";
import { t } from "@/i18n";
import { bandTop, pause, refreshResult, type RefreshOutcome } from "@/lib/refresh-band";
import { refreshBand } from "@/theme/motion";
import { color } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Tirer pour rafraîchir (charte d'homogénéité, règle R24) : chaque liste chargée depuis le serveur a le geste d'iOS, et la même
// bande (idée validée par le fondateur le 26 décembre 2026 ; avant, la roue d'iOS : « on a juste l'impression d'aller au bout et on n'a pas
// l'impression de recharger du tout »).
// `<ScrollView refreshControl={<AppRefreshControl onRefresh={refresh} />}>`, où `refresh` rend ce qu'il a donné (`RefreshOutcome`,
// lib/refresh-band.ts). L'écran ne suit plus rien : la bande sait elle-même quand elle travaille, combien de temps elle reste lisible, et
// quand se refermer. Elle ne dit « Vous êtes à jour » que si la liste a vraiment été relue.
//
// UN SEUL indicateur de chargement, PARTOUT à l'identique (retours du fondateur sur le build 11, point 9) :
// - le geste : iOS garde le sien (la course du doigt, la vibration, la place tenue ouverte) ; sa roue est transparente et la bande est
//   dessinée à sa place. Sous un titre d'onglet (`pinned`, components/pinned-title.tsx), elle s'ouvre entre le titre et le contenu ;
// - le premier chargement d'une liste : `FirstLoadPlaceholder`, la même bande posée en haut du contenu, « Chargement… » ;
// - la suite d'une liste qui arrive en bas, ou une partie d'écran qui se charge sous un contenu déjà là (les Envies sous
//   le profil, l'étagère d'un ami, la suite de l'historique) : `LoadingIndicator`, une petite roue à l'encre, en haut de cette partie ;
// - les Messages (essai du build 16, 1er janvier 2027 : « j'aime pas ce chargement ») sont lus d'avance (lib/prepared-messages.ts) : rien ne
//   s'affiche le plus souvent ; s'il faut attendre, la même petite roue, après un instant (`LateLoading`) ;
// - plus de silhouettes grises ni d'autre roue (autre taille, autre couleur) dans ces écrans (tests/charte-chargement).

/** Une attente plus courte que cela ne se montre pas. */
const LATE_MS = 700;

type AppRefreshControlProps = Omit<RefreshControlProps, "refreshing" | "onRefresh" | "tintColor" | "colors" | "progressBackgroundColor" | "titleColor" | "title"> & {
  /** Relit la liste et dit ce que cela a donné. */
  onRefresh: () => Promise<RefreshOutcome>;
  /** Le titre de l'onglet, en tête de cette liste (components/pinned-title.tsx). */
  pinned?: PinnedTitleState;
};

export function AppRefreshControl({ onRefresh, pinned, ...props }: AppRefreshControlProps) {
  const [refreshing, setRefreshing] = useState(false);
  const [phase, setPhase] = useState<BandPhase>({ name: "pull" });
  // Le rechargement en cours : un écran quitté, ou un nouveau geste, laisse tomber la fin du précédent.
  const run = useRef(0);
  useEffect(
    () => () => {
      run.current += 1;
    },
    []
  );

  const refresh = async () => {
    run.current += 1;
    const mine = run.current;
    setRefreshing(true);
    setPhase({ name: "busy" });
    const [outcome] = await Promise.all([onRefresh().catch((): RefreshOutcome => "failed"), pause(refreshBand.busy)]);
    if (run.current !== mine) return;
    const text = refreshResult(outcome, t.refresh);
    if (text !== null) {
      setPhase({ name: "done", text });
      if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibilityWithOptions(text, { queue: true });
      await pause(refreshBand.result);
    }
    if (run.current !== mine) return;
    await pinned?.pin.close();
    if (run.current !== mine) return;
    setRefreshing(false);
    // Refermée, la bande est prête pour le prochain geste.
    await pause(refreshBand.close);
    if (run.current !== mine) return;
    pinned?.pin.settle();
    setPhase({ name: "pull" });
  };

  // Le site et Android habillent la liste avec ce composant (style et enfants passent par `props`) : le contrôle natif, seul.
  if (Platform.OS !== "ios") return <RefreshControl {...props} refreshing={refreshing} onRefresh={() => void refresh()} colors={[color.encre]} progressBackgroundColor={color.surface} />;
  return (
    <>
      <RefreshControl {...props} refreshing={refreshing} onRefresh={() => void refresh()} tintColor="transparent" />
      {/* Sans hauteur : la bande vit au-dessus du contenu, sans l'agrandir. */}
      <View style={styles.host} pointerEvents="none" collapsable={false}>
        <View style={[styles.band, { top: bandTop(pinned?.height ?? 0) }]}>
          <RefreshBand phase={phase} />
        </View>
      </View>
    </>
  );
}

/** Une petite roue, posée à sa place : la suite d'une liste (en bas), une partie d'écran qui se charge sous un contenu déjà
 * là (en haut de cette partie, au-dessus de ce qui va venir). Celle d'iOS, à l'encre du thème ; jamais une autre taille ni une autre
 * couleur. VoiceOver : un seul élément « Chargement… », occupé. */
export function LoadingIndicator({ style, label }: { style?: StyleProp<ViewStyle>; label?: string }) {
  return (
    <View style={style} {...loadingAccessibility(label ?? t.common.loading)}>
      <ActivityIndicator color={color.encre} />
    </View>
  );
}

/** La petite roue, seulement si l'attente dure : une lecture rapide ne montre rien du tout. */
export function LateLoading({ style, label }: { style?: StyleProp<ViewStyle>; label?: string }) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), LATE_MS);
    return () => clearTimeout(timer);
  }, []);
  return late ? <LoadingIndicator style={style} label={label} /> : <View style={style} {...loadingAccessibility(label ?? t.common.loading)} />;
}

/** En haut d'une liste qui se charge pour la première fois : la bande, « Chargement… », la soie en mouvement ; un seul élément
 * occupé pour VoiceOver. `label` : un chargement plus précis, pour VoiceOver ; `maxWidth` : la colonne de la liste, sur le site. */
export function FirstLoadPlaceholder({ label, style, maxWidth }: { label?: string; style?: StyleProp<ViewStyle>; maxWidth?: number }) {
  return (
    <View style={style} {...loadingAccessibility(label)} testID="premier-chargement">
      <LoadingBand maxWidth={maxWidth} />
    </View>
  );
}

const styles = themedStyles(() => ({
  host: { position: "absolute", top: 0, left: 0, right: 0, height: 0 },
  band: { position: "absolute", left: 0, right: 0 },
}));
