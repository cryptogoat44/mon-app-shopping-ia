import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { PlusIcon } from "@/components/icons";
import { SpotImage } from "@/components/spot-image";
import { tryonLiveText } from "@/i18n/tryon-live";
import type { TryonPiece } from "@/lib/tryon-cabin";
import { TRAY_MAX, type TrayPiece } from "@/lib/tryon-mirror-pieces";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, radius, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Les pièces de la cabine, en rang (croquis « miroir » et « direct », validés par le fondateur le 30 décembre 2026) : celles
// qu'on a préparées, puis, devant le miroir, celles qu'on touche pour en changer.

const THUMB = { width: 62, height: 76 } as const;
/** L'anneau de la pièce portée : deux points de nuit, deux d'ivoire. */
const RING = 4;

function Picture({ piece }: { piece: TryonPiece }) {
  return <SpotImage hdUri={piece.imageHdUrl} fallbackUri={piece.imageUrl} size="small" fit="cover" style={StyleSheet.absoluteFill} />;
}

function Row({ children, centered }: { children: ReactNode; centered?: boolean }) {
  return (
    <ScrollView horizontal style={styles.scroll} contentContainerStyle={[styles.row, centered ? styles.centered : styles.left]} alwaysBounceHorizontal={false} showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false}>
      {children}
    </ScrollView>
  );
}

/** Avant d'allumer : les pièces préparées et le « + » ; toucher l'une ou l'autre ouvre la même feuille. Cabine pleine, le « + »
 * s'en va : il ne pourrait rien ajouter, et sortirait de l'écran. `left` : le temps du mois. */
export function ReadyTray({ tray, left, onChoose }: { tray: readonly TrayPiece[]; left: string; onChoose: () => void }) {
  const text = tryonLiveText.mirror.tray;
  const count = text.count(tray.length, TRAY_MAX);
  return (
    <View>
      <View style={styles.bleed}>
        <Row>
          {tray.map(({ itemId, piece }) => (
            <Pressable key={itemId} onPress={onChoose} style={withPressed(styles.thumb)} accessibilityRole="button" accessibilityLabel={piece.name} accessibilityHint={text.change} testID="piece-de-la-cabine">
              <Picture piece={piece} />
            </Pressable>
          ))}
          {tray.length < TRAY_MAX ? (
            <Pressable onPress={onChoose} style={withPressed([styles.thumb, styles.add])} accessibilityRole="button" accessibilityLabel={text.add} accessibilityHint={count} testID="ajouter-une-piece">
              <PlusIcon size={22} tint={color.surNuit} />
            </Pressable>
          ) : null}
        </Row>
      </View>
      <View style={styles.facts}>
        <Text style={styles.fact}>{count}</Text>
        <Text style={styles.fact} testID="temps-du-mois">
          {left}
        </Text>
      </View>
    </View>
  );
}

/** Devant le miroir. `worn` : la pièce portée ; `changing` : celle qui arrive. */
export function LiveTray({ tray, worn, changing, onWear }: { tray: readonly TrayPiece[]; worn: string | null; changing: string | null; onWear: (itemId: string) => void }) {
  const text = tryonLiveText.mirror;
  return (
    <View accessibilityLabel={text.tray.label}>
      <Row centered>
        {tray.map(({ itemId, piece }) => {
          const chosen = itemId === worn;
          const busy = itemId === changing;
          return (
            <Pressable
              key={itemId}
              onPress={() => {
                if (chosen || changing) return;
                Haptics.selectionAsync().catch(() => {});
                onWear(itemId);
              }}
              accessibilityRole="button"
              accessibilityLabel={piece.name}
              accessibilityHint={chosen ? undefined : text.live.wear}
              accessibilityState={{ selected: chosen, busy, disabled: changing !== null && !busy }}
              style={withPressed([styles.ring, chosen ? styles.ringChosen : null])}
              testID={chosen ? "piece-portee" : "changer-de-piece"}
            >
              <View style={[styles.liveThumb, chosen || busy ? null : styles.waiting]}>
                <Picture piece={piece} />
                {busy ? (
                  <View style={styles.busy}>
                    <ActivityIndicator color={color.surNuit} />
                  </View>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </Row>
    </View>
  );
}

const styles = themedStyles(() => ({
  // Les pièces glissent jusqu'au bord de l'écran.
  bleed: { marginHorizontal: -space.page },
  scroll: { flexGrow: 0 },
  row: { flexGrow: 1 },
  left: { gap: 10, paddingHorizontal: space.page },
  // L'anneau tient dans l'écart entre deux pièces.
  centered: { justifyContent: "center", gap: 10 - 2 * RING, paddingHorizontal: space.sm },
  thumb: { ...THUMB, borderRadius: radius.tileSmall, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.nuitCadre },
  add: { alignItems: "center", justifyContent: "center", backgroundColor: color.capsule },
  facts: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: space.cell, marginTop: space.sm },
  fact: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.brume, fontVariant: ["tabular-nums"] },
  ring: { padding: RING - 2, borderWidth: 2, borderColor: "transparent", borderRadius: radius.tileSmall + RING, borderCurve: "continuous" },
  ringChosen: { borderColor: color.avisIvoire, backgroundColor: color.nuit },
  liveThumb: { ...THUMB, borderRadius: radius.tileSmall, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.nuitCadre },
  waiting: { opacity: 0.62 },
  busy: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", backgroundColor: color.voileImage },
}));
