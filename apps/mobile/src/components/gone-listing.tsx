import { useRef, useState } from "react";
import { Pressable, Text, View, useWindowDimensions, type StyleProp, type ViewStyle } from "react-native";
import { useRouter } from "expo-router";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";
import { t } from "@/i18n";
import { startFindAgain } from "@/lib/find-again";
import { pressOnce } from "@/lib/press-lock";
import { buttonLabelMaxScale, contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { Button } from "@/components/button";
import { ErrorMessage } from "@/components/error-message";

/** Une annonce gardée n'est plus en ligne : la boutique a renvoyé ailleurs à la dernière ouverture (lib/gone-listings.ts).
 * La phrase, puis « Retrouver cette pièce » : la recherche habituelle, avec la photo gardée. Le lien d'origine reste sur
 * l'écran, ouvrable. L'écran n'affiche ce bloc que si useGoneListing le dit. */
export function GoneListing({
  photos,
  small = false,
  width,
  onReady,
  style,
}: {
  /** Les images de la pièce, la plus nette d'abord. */
  photos: readonly (string | null | undefined)[];
  /** Dans une case ou une ligne de liste : la phrase en légende, l'action en texte. */
  small?: boolean;
  /** La largeur de la case ou de la ligne, quand ce n'est pas celle de l'écran. */
  width?: number;
  /** Dans une feuille : reçoit l'ouverture de la recherche, à faire une fois la feuille partie. Sans lui, tout de suite. */
  onReady?: (open: () => void) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const router = useRouter();
  const { width: windowWidth } = useWindowDimensions();
  const [failed, setFailed] = useState(false);
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const room = width ?? contentWidth(windowWidth);
  const phrase = [styles.phrase, small ? styles.small : null];
  const phraseSize = small ? font.caption : font.secondary;

  async function findAgain() {
    setFailed(false);
    if (!(await startFindAgain(photos))) {
      setFailed(true);
      return;
    }
    const open = () => router.push({ pathname: "/spot/lancer", params: { source: "photo" } });
    if (onReady) onReady(open);
    else open();
  }

  return (
    <View style={[small ? null : styles.block, style]} testID="annonce-retiree">
      <Text style={phrase} maxFontSizeMultiplier={wordSafeMaxScale(t.goneListing.note, phraseSize, room)}>
        {t.goneListing.note}
      </Text>
      {small ? (
        // La même écriture que le lien vers la boutique, juste au-dessus (components/merchant-link-button.tsx).
        <Pressable onPress={() => pressOnce(lock, findAgain, setBusy)} disabled={busy} hitSlop={6} accessibilityRole="button" accessibilityState={{ busy, disabled: busy }} aria-busy={busy} style={withPressed(styles.action)} testID="retrouver-cette-piece">
          <Text style={[styles.actionLabel, busy ? styles.busy : null]} maxFontSizeMultiplier={wordSafeMaxScale(t.goneListing.findAgain, font.caption, room)}>
            {t.goneListing.findAgain}
          </Text>
        </Pressable>
      ) : (
        <Button label={t.goneListing.findAgain} onPress={findAgain} fullWidth maxFontSizeMultiplier={buttonLabelMaxScale(t.goneListing.findAgain, room)} testID="retrouver-cette-piece" />
      )}
      {failed ? (
        <ErrorMessage style={phrase} maxFontSizeMultiplier={wordSafeMaxScale(t.goneListing.photoFailed, phraseSize, room)}>
          {t.goneListing.photoFailed}
        </ErrorMessage>
      ) : null}
    </View>
  );
}

const styles = themedStyles(() => ({
  block: { gap: space.sm },
  phrase: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  small: { fontSize: font.caption, lineHeight: lineHeight.caption },
  action: { alignSelf: "flex-start", minHeight: 32, justifyContent: "center" },
  actionLabel: { fontSize: font.caption, lineHeight: lineHeight.caption, fontWeight: weight.semibold, color: color.encre },
  busy: { color: color.acier },
}));
