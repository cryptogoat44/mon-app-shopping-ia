// Build 9, lot « Instagram prévisible » (croquis validé, planche 3 c) : la carte « À voir dans Instagram », pour une
// publication qu'Instagram ne laisse lire que dans son application (lib/instagram-playability.ts, igCardDecision).
// Jamais une carte morte : la raison quand on la connaît ; EN TÊTE, les pièces déjà trouvées depuis cette vidéo par
// d'autres membres (sans leur nom ni leur image), chacune touchable, qui ouvre « La pièce trouvée depuis cette vidéo »
// (app/(app)/spot/piece-video.tsx) avec tous ses résultats, sans nouvelle recherche ; puis « Votre pièce n'y est
// pas ? Ouvrir dans Instagram › » ; les trois gestes de la capture d'écran, repliés ; et, sous la carte, la phrase des
// 10 minutes (le lien est mis en attente : lib/pending-video-link.ts). Pas de rouge, pas de pictogramme d'alerte :
// ce n'est pas une erreur. États de la liste : chargement (ligne fine), vide, erreur ou hors ligne (« Réessayer »),
// absente quand le serveur ne la donne pas.
import { useState } from "react";
import { Linking, Pressable, Text, useWindowDimensions, View } from "react-native";
import { useRouter } from "expo-router";
import type { VideoFoundPiece } from "@monapp/shared-types";
import { color, font, lineHeight, radius, serifFont, serifLineHeight, size, space } from "@/theme/tokens";
import { lienDansUnePhrase } from "@/theme/accent";
import { getActiveLocale, t } from "@/i18n";
import { track } from "@/lib/analytics";
import { formatPrice } from "@/lib/format";
import { contentWidth, oneLineMaxScale, shopPriceStacked } from "@/lib/text-fit";
import type { IgCardReason } from "@/lib/instagram-playability";
import { ChevronIcon } from "@/components/icons";
import { LoadFailure } from "@/components/load-failure";
import { Skeleton } from "@/components/skeleton";
import { SpotImage } from "@/components/spot-image";
import { pressedStyle } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

/** La liste des pièces déjà trouvées : `off` = le serveur ne la donne pas (interrupteur éteint) — rien de la section. */
export type FoundPiecesState = { kind: "loading" } | { kind: "ready"; pieces: VideoFoundPiece[] } | { kind: "failed"; offline: boolean } | { kind: "off" };

/** « Maison Orme · 89 € » : la boutique (sinon la marque) et le prix, chacun s'il est connu. */
function shopAndPrice(piece: VideoFoundPiece): { shop: string | null; price: string | null } {
  return {
    shop: piece.merchantName ?? piece.brand,
    price: piece.priceMin !== null ? formatPrice(piece.priceMin, piece.currency, getActiveLocale()) : null,
  };
}

/** Recette du lot 8 au simulateur (points 73 et 76) : la largeur du texte d'une ligne, calculée (jamais mesurée) : le
 * contenu de l'écran (components/instagram-precheck-gate.tsx, 16 points de chaque côté, 480 au plus), moins les bords et
 * marges de la carte (1 + 16) et de la ligne (1 + 8), la vignette (56), ses deux écarts (12) et la flèche (18). */
const FOUND_ROW_FIXED = 2 * (1 + space.md) + 2 * (1 + space.sm) + 56 + 2 * 12 + 18;
export function foundRowTextWidth(windowWidth: number): number {
  return contentWidth(windowWidth) - FOUND_ROW_FIXED;
}

function FoundPieceRow({ piece, onPress }: { piece: VideoFoundPiece; onPress: () => void }) {
  const { shop, price } = shopAndPrice(piece);
  // Point 73 : un prix n'est jamais coupé. Avant : un seul texte d'une ligne, où une boutique longue cachait le prix
  // (« Maison Orme Paris Rive… »). La boutique se raccourcit à côté du prix, entier ; point 76 : aux tailles
  // d'accessibilité, quand les deux ne tiennent plus ensemble, la boutique a sa ligne et le prix la sienne.
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const textWidth = foundRowTextWidth(windowWidth);
  const priceBeside = price === null ? "" : `\u00a0· ${price}`;
  const stacked = shopPriceStacked(shop, priceBeside, textWidth, fontScale, oneLineMaxScale(priceBeside, font.caption, textWidth));
  const foundBy = t.videoLink.elsewhere.foundBy(piece.finders);
  // Un seul libellé VoiceOver par ligne : le nom, la boutique et le prix, puis combien de personnes l'ont trouvée ; des
  // virgules, jamais « · », que VoiceOver peut lire « point médian » (analyse VoiceOver du 16 décembre 2026).
  const label = [piece.productName, shop, price, foundBy].filter(Boolean).join(", ");
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed ? pressedStyle : null]} accessibilityRole="button" accessibilityLabel={label}>
      <View style={styles.thumb}>
        <SpotImage fallbackUri={piece.imageUrl} style={styles.fill} fit="cover" size="small" />
      </View>
      <View style={styles.rowText}>
        <Text style={styles.rowName} numberOfLines={2}>
          {piece.productName}
        </Text>
        {stacked ? (
          <>
            <Text style={styles.rowDetails} numberOfLines={1}>
              {shop}
            </Text>
            <Text style={[styles.rowDetails, styles.rowPrice]} maxFontSizeMultiplier={oneLineMaxScale(price ?? "", font.caption, textWidth)}>
              {price}
            </Text>
          </>
        ) : shop || price ? (
          <View style={styles.detailsRow}>
            {shop ? (
              <Text style={[styles.rowDetails, styles.detailsShop]} numberOfLines={1}>
                {shop}
              </Text>
            ) : null}
            {price ? (
              <Text style={[styles.rowDetails, styles.detailsPrice]} maxFontSizeMultiplier={oneLineMaxScale(shop ? priceBeside : price, font.caption, textWidth)}>
                {shop ? "\u00a0· " : ""}
                <Text style={styles.rowPrice}>{price}</Text>
              </Text>
            ) : null}
          </View>
        ) : null}
        <Text style={styles.rowFinders}>{foundBy}</Text>
      </View>
      {/* La flèche des lignes (R31 : une icône de la famille, jamais un caractère). */}
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <ChevronIcon direction="right" size={18} tint={color.acier} />
      </View>
    </Pressable>
  );
}

function FoundPiecesSection({ state, onRetry, onOpen }: { state: Exclude<FoundPiecesState, { kind: "off" }>; onRetry: () => void; onOpen: (piece: VideoFoundPiece) => void }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle} accessibilityRole="header">
        {t.videoLink.elsewhere.piecesTitle}
      </Text>
      {/* Charte d'homogénéité (R25 et R16, 16 décembre 2026) : l'attente a la forme des lignes à venir (le squelette
          commun), l'échec est l'état « erreur » commun (la phrase, puis « Réessayer »). */}
      {state.kind === "loading" ? (
        <View style={styles.rows} accessible accessibilityRole="progressbar" accessibilityLabel={t.videoLink.elsewhere.piecesTitle}>
          {[0, 1].map((key) => (
            <View key={key} style={[styles.row, styles.skeletonRow]}>
              <Skeleton style={styles.thumb} />
              <View style={styles.rowText}>
                <Skeleton style={styles.skeletonName} />
                <Skeleton style={styles.skeletonDetails} />
              </View>
            </View>
          ))}
        </View>
      ) : state.kind === "failed" ? (
        <LoadFailure message={state.offline ? t.common.offline : t.videoLink.elsewhere.piecesFailed} onRetry={onRetry} />
      ) : state.pieces.length === 0 ? (
        <Text style={styles.note}>{t.videoLink.elsewhere.piecesEmpty}</Text>
      ) : (
        <View style={styles.rows}>
          {state.pieces.map((piece) => (
            <FoundPieceRow key={piece.productKey} piece={piece} onPress={() => onOpen(piece)} />
          ))}
        </View>
      )}
    </View>
  );
}

/** La carte, et sous elle la phrase des 10 minutes. `url` : le lien de la publication (pour « Ouvrir dans Instagram »
 * et la page d'une pièce) ; `pieces` : la liste, chargée par components/instagram-precheck-gate.tsx. */
export function InstagramElsewhereCard({ url, reason, pieces, onRetry }: { url: string; reason: IgCardReason; pieces: FoundPiecesState; onRetry: () => void }) {
  const router = useRouter();
  const [stepsOpen, setStepsOpen] = useState(false);
  const texts = t.videoLink.elsewhere;
  const reasonText = reason === "music" ? texts.reasonMusic : reason === "refused" ? texts.reasonRefused : texts.reasonAppOnly;

  function openInstagram() {
    track("ig_not_playable_action", { action: "open_instagram" });
    void Linking.openURL(url).catch(() => {});
  }

  function openPiece(piece: VideoFoundPiece) {
    track("ig_not_playable_action", { action: "open_piece" });
    router.push({ pathname: "/spot/piece-video", params: { url, key: piece.productKey } });
  }

  function toggleSteps() {
    if (!stepsOpen) track("ig_not_playable_action", { action: "screenshot_steps" });
    setStepsOpen((open) => !open);
  }

  return (
    <View>
      <View style={styles.card}>
        <Text style={styles.title} accessibilityRole="header">
          {texts.title}
        </Text>
        <Text style={styles.reason}>{reasonText}</Text>
        {pieces.kind !== "off" ? <FoundPiecesSection state={pieces} onRetry={onRetry} onOpen={openPiece} /> : null}
        <Pressable onPress={openInstagram} style={styles.notThere} accessibilityRole="link" accessibilityLabel={`${texts.notThereLead} ${texts.notThereLink}`}>
          <Text style={styles.notThereText}>
            {texts.notThereLead} <Text style={styles.inlineLink}>{texts.notThereLink}</Text>
          </Text>
        </Pressable>
        <Pressable onPress={toggleSteps} style={styles.fold} accessibilityRole="button" accessibilityState={{ expanded: stepsOpen }}>
          <Text style={styles.foldText}>{texts.screenshotFold}</Text>
          <ChevronIcon size={16} tint={color.acier} direction={stepsOpen ? "up" : "down"} />
        </Pressable>
        {stepsOpen ? (
          <View style={styles.steps}>
            {t.videoLink.steps.map((text, index) => (
              <View key={index} style={styles.stepRow}>
                <Text style={styles.stepNumber}>{index + 1}</Text>
                <Text style={styles.stepText}>{text}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
      <Text style={styles.held}>{texts.heldCapture}</Text>
    </View>
  );
}

const styles = themedStyles(() => ({
  // Charte (R27) : UN rayon pour les cartes et encadrés (radius.card, 12 ; croquis 28).
  card: { borderRadius: radius.card, borderCurve: "continuous", backgroundColor: color.surface, borderWidth: 1, borderColor: color.filet, paddingTop: 18, paddingHorizontal: space.md, paddingBottom: 14 },
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre },
  reason: { marginTop: 2, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  section: { marginTop: space.md },
  sectionTitle: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: "600", color: color.encre },
  rows: { marginTop: 10, gap: space.sm },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: size.touchTarget, padding: space.sm, borderWidth: 1, borderColor: color.filet, borderRadius: radius.md, backgroundColor: color.porcelaine },
  thumb: { width: 56, height: 68, borderRadius: radius.thumb, borderCurve: "continuous", backgroundColor: color.plinthe, overflow: "hidden" },
  fill: { width: "100%", height: "100%" },
  rowText: { flex: 1, minWidth: 0 },
  rowName: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: "500", color: color.encre },
  rowDetails: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  rowPrice: { color: color.encre, fontWeight: "600" },
  // Point 73 : la boutique se raccourcit (une ligne), le prix ne rétrécit jamais (comme les cartes de proposition).
  detailsRow: { flexDirection: "row" },
  detailsShop: { flexShrink: 1 },
  detailsPrice: { flexShrink: 0 },
  rowFinders: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: 1 },
  // Les lignes du squelette : la place du nom et de la boutique.
  skeletonRow: { borderColor: color.filet },
  skeletonName: { height: 14, width: "70%", borderRadius: radius.sm },
  skeletonDetails: { height: 12, width: "45%", borderRadius: radius.sm, marginTop: space.sm },
  note: { marginTop: space.sm, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  notThere: { marginTop: 10, minHeight: size.touchTarget, justifyContent: "center" },
  notThereText: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  inlineLink: { ...lienDansUnePhrase, color: color.vert },
  fold: { minHeight: size.touchTarget, flexDirection: "row", alignItems: "center", gap: 6 },
  foldText: { flexShrink: 1, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  steps: { marginTop: space.xs, gap: space.sm },
  stepRow: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  stepNumber: { width: 22, height: 22, borderRadius: radius.full, borderWidth: 1, borderColor: color.filet, textAlign: "center", lineHeight: lineHeight.caption, fontSize: font.caption, color: color.encre, fontWeight: "600" },
  stepText: { flex: 1, fontSize: font.secondary, color: color.encre, lineHeight: lineHeight.secondary },
  held: { marginTop: 10, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
}));
