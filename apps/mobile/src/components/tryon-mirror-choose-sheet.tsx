import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import * as Haptics from "expo-haptics";
import { Button } from "@/components/button";
import { CheckIcon } from "@/components/icons";
import { Sheet } from "@/components/sheet";
import { SpotImage } from "@/components/spot-image";
import { t } from "@/i18n";
import { tryonLiveText } from "@/i18n/tryon-live";
import { announce } from "@/lib/accessibility";
import { OnNight } from "@/lib/on-night";
import { buttonLabelMaxScale, contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { TRAY_MAX, type TrayPiece } from "@/lib/tryon-mirror-pieces";
import { useMirrorChoices, type MirrorTray } from "@/lib/use-tryon-mirror-pieces";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, radius, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// « Dans votre cabine » (croquis « preselection », validé par le fondateur le 30 décembre 2026) : 5 pièces au plus, prises dans
// la recherche ouverte et dans les Envies, seulement celles qui s'essaient (lib/tryon-mirror-pieces.ts). Toucher ajoute ou
// retire ; la cabine n'est jamais vide.

const COLUMNS = 3;
const GAP = 10;
/** La suite des Envies est demandée un peu avant le bas. */
const NEAR_END = 400;

export function MirrorChooseSheet({ visible, onClose, userId, itemId, cabin }: { visible: boolean; onClose: () => void; userId: string | null; itemId: string; cabin: MirrorTray }) {
  const text = tryonLiveText.mirror.tray;
  const { width } = useWindowDimensions();
  const { results, wishes, loading, failed, retry, more } = useMirrorChoices(visible, userId, itemId);
  const [refusal, setRefusal] = useState<string | null>(null);
  useEffect(() => {
    if (!visible) setRefusal(null);
  }, [visible]);

  const { tray, seen, toggle } = cabin;
  // Une pièce choisie une autre fois n'est plus forcément dans ces listes : elle reste en tête, pour pouvoir la retirer.
  const listed = new Set([...results, ...wishes].map((piece) => piece.itemId));
  const others = seen.filter((piece) => !listed.has(piece.itemId));
  const cell = Math.floor((Math.min(width, size.contentMaxWidth) - 2 * space.page - (COLUMNS - 1) * GAP) / COLUMNS);

  function press(piece: TrayPiece) {
    const inside = tray.some((other) => other.itemId === piece.itemId);
    if (toggle(piece)) {
      Haptics.selectionAsync().catch(() => {});
      setRefusal(null);
      return;
    }
    const why = inside ? text.last : text.full(TRAY_MAX);
    setRefusal(why);
    announce(why);
  }

  function onScroll({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }: NativeSyntheticEvent<NativeScrollEvent>) {
    if (contentOffset.y + layoutMeasurement.height > contentSize.height - NEAR_END) more();
  }

  const grid = (pieces: readonly TrayPiece[]) => (
    <View style={styles.grid}>
      {pieces.map((piece) => {
        const inside = tray.some((other) => other.itemId === piece.itemId);
        const { name, price, shop, imageHdUrl, imageUrl } = piece.piece;
        return (
          <Pressable
            key={piece.itemId}
            onPress={() => press(piece)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: inside }}
            accessibilityLabel={[name, price, shop].filter(Boolean).join(", ")}
            style={withPressed([styles.tile, { width: cell, height: Math.round((cell * 4) / 3) }])}
            testID="choisir-une-piece"
          >
            <SpotImage hdUri={imageHdUrl} fallbackUri={imageUrl} size="small" fit="cover" style={StyleSheet.absoluteFill} />
            <View style={[styles.check, inside ? styles.checkOn : null]}>{inside ? <CheckIcon size={15} tint={color.avisIvoire} /> : null}</View>
          </Pressable>
        );
      })}
    </View>
  );

  return (
    // Posée sur la cabine, toujours noire, la feuille garde le thème du téléphone, comme toutes les autres.
    <OnNight.Provider value={false}>
      <Sheet
        visible={visible}
        onClose={onClose}
        style={styles.sheet}
        testID="feuille-cabine-du-miroir"
        footer={
          <View style={styles.foot}>
            <Text style={styles.count} accessibilityLiveRegion="polite" testID="nombre-de-pieces">
              {refusal ?? text.count(tray.length, TRAY_MAX)}
            </Text>
            <Button label={text.done} onPress={onClose} fullWidth maxFontSizeMultiplier={buttonLabelMaxScale(text.done, contentWidth(width))} testID="cabine-prete" />
          </View>
        }
      >
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content} alwaysBounceVertical={false} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} onScroll={onScroll} scrollEventThrottle={100}>
          <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={wordSafeMaxScale(text.title, font.title, contentWidth(width), "serif")}>
            {text.title}
          </Text>
          <Text style={styles.text}>{text.body(TRAY_MAX)}</Text>
          {others.length > 0 ? grid(others) : null}
          {results.length > 0 ? (
            <>
              <Text style={styles.part} accessibilityRole="header">
                {text.results}
              </Text>
              {grid(results)}
            </>
          ) : null}
          {wishes.length > 0 ? (
            <>
              <Text style={styles.part} accessibilityRole="header">
                {text.wishes}
              </Text>
              {grid(wishes)}
            </>
          ) : null}
          {loading ? <ActivityIndicator style={styles.loading} color={color.acier} /> : null}
          {failed ? (
            <>
              <Text style={styles.text}>{text.failed}</Text>
              <Button variant="secondary" label={t.common.retry} onPress={retry} testID="relire-les-envies" />
            </>
          ) : null}
          {!loading && !failed && listed.size === 0 ? <Text style={styles.text}>{text.empty}</Text> : null}
        </ScrollView>
      </Sheet>
    </OnNight.Provider>
  );
}

const styles = themedStyles(() => ({
  sheet: { width: "100%", maxWidth: size.contentMaxWidth, alignSelf: "center", maxHeight: "92%" },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { paddingHorizontal: space.page, paddingBottom: space.cell, gap: space.cell },
  title: { fontFamily: serifFont, fontWeight: weight.medium, fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre },
  text: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  part: { marginTop: space.xs, fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: GAP },
  tile: { borderRadius: radius.tile, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.pose },
  check: { position: "absolute", top: 7, right: 7, width: 24, height: 24, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: color.voileImage, borderWidth: 1.5, borderColor: color.surNuit },
  checkOn: { backgroundColor: color.nuit, borderColor: color.avisIvoire },
  loading: { paddingVertical: space.lg },
  foot: { gap: space.sm },
  count: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, textAlign: "center" },
}));
