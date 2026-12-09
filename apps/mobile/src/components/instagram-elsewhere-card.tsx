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
import { Linking, Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import type { VideoFoundPiece } from "@monapp/shared-types";
import { color, font, radius, serifFont, serifLineHeight, size, space } from "@/theme/tokens";
import { lienDansUnePhrase, lienSouligne } from "@/theme/accent";
import { getActiveLocale, t } from "@/i18n";
import { track } from "@/lib/analytics";
import { formatPrice } from "@/lib/format";
import type { IgCardReason } from "@/lib/instagram-playability";
import { ChevronIcon } from "@/components/icons";
import { SpotImage } from "@/components/spot-image";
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

function FoundPieceRow({ piece, onPress }: { piece: VideoFoundPiece; onPress: () => void }) {
  const { shop, price } = shopAndPrice(piece);
  const foundBy = t.videoLink.elsewhere.foundBy(piece.finders);
  // Un seul libellé VoiceOver par ligne : le nom, la boutique et le prix, puis combien de personnes l'ont trouvée.
  const label = [piece.productName, [shop, price].filter(Boolean).join(" · "), foundBy].filter(Boolean).join(", ");
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]} accessibilityRole="button" accessibilityLabel={label}>
      <View style={styles.thumb}>
        <SpotImage fallbackUri={piece.imageUrl} style={styles.fill} fit="cover" size="small" />
      </View>
      <View style={styles.rowText}>
        <Text style={styles.rowName} numberOfLines={2}>
          {piece.productName}
        </Text>
        {shop || price ? (
          <Text style={styles.rowDetails} numberOfLines={1}>
            {shop}
            {shop && price ? " · " : ""}
            {price ? <Text style={styles.rowPrice}>{price}</Text> : null}
          </Text>
        ) : null}
        <Text style={styles.rowFinders}>{foundBy}</Text>
      </View>
      <Text style={styles.chevron}>›</Text>
    </Pressable>
  );
}

function FoundPiecesSection({ state, onRetry, onOpen }: { state: Exclude<FoundPiecesState, { kind: "off" }>; onRetry: () => void; onOpen: (piece: VideoFoundPiece) => void }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle} accessibilityRole="header">
        {t.videoLink.elsewhere.piecesTitle}
      </Text>
      {state.kind === "loading" ? (
        // Une ligne fine, pas de rond qui tourne.
        <View style={styles.loadingTrack} accessible accessibilityRole="progressbar" accessibilityLabel={t.videoLink.elsewhere.piecesTitle}>
          <View style={styles.loadingFill} />
        </View>
      ) : state.kind === "failed" ? (
        <View style={styles.failed}>
          <Text style={styles.note}>{state.offline ? t.common.offline : t.videoLink.elsewhere.piecesFailed}</Text>
          <Pressable onPress={onRetry} style={styles.retry} accessibilityRole="button" hitSlop={8}>
            <Text style={styles.retryLabel}>{t.videoLink.retry}</Text>
          </Pressable>
        </View>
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
  card: { borderRadius: radius.piece, borderCurve: "continuous", backgroundColor: color.surface, borderWidth: 1, borderColor: color.filet, paddingTop: 18, paddingHorizontal: space.md, paddingBottom: 14 },
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre },
  reason: { marginTop: 2, fontSize: font.secondary, lineHeight: 21, color: color.acier },
  section: { marginTop: space.md },
  sectionTitle: { fontSize: font.secondary, lineHeight: 20, fontWeight: "600", color: color.encre },
  rows: { marginTop: 10, gap: space.sm },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: size.touchTarget, padding: space.sm, borderWidth: 1, borderColor: color.filet, borderRadius: radius.md, backgroundColor: color.porcelaine },
  rowPressed: { opacity: 0.7 },
  thumb: { width: 56, height: 68, borderRadius: radius.pieceThumb, borderCurve: "continuous", backgroundColor: color.plinthe, overflow: "hidden" },
  fill: { width: "100%", height: "100%" },
  rowText: { flex: 1, minWidth: 0 },
  rowName: { fontSize: font.secondary, lineHeight: 20, fontWeight: "500", color: color.encre },
  rowDetails: { fontSize: font.caption, lineHeight: 18, color: color.acier },
  rowPrice: { color: color.encre, fontWeight: "600" },
  rowFinders: { fontSize: font.caption, lineHeight: 17, color: color.acier, marginTop: 1 },
  chevron: { fontSize: 22, lineHeight: 22, color: color.acier },
  loadingTrack: { marginTop: space.md, height: 2, borderRadius: 1, backgroundColor: color.filet, overflow: "hidden" },
  loadingFill: { width: "30%", height: "100%", backgroundColor: color.encre },
  failed: { marginTop: space.sm, gap: space.xs },
  note: { marginTop: space.sm, fontSize: font.caption, lineHeight: 18, color: color.acier },
  retry: { minHeight: size.touchTarget, justifyContent: "center", alignSelf: "flex-start" },
  retryLabel: { ...lienSouligne, fontSize: font.caption, color: color.vert, fontWeight: "600", alignSelf: "flex-start" },
  notThere: { marginTop: 10, minHeight: size.touchTarget, justifyContent: "center" },
  notThereText: { fontSize: font.caption, lineHeight: 18, color: color.acier },
  inlineLink: { ...lienDansUnePhrase, color: color.vert },
  fold: { minHeight: size.touchTarget, flexDirection: "row", alignItems: "center", gap: 6 },
  foldText: { flexShrink: 1, fontSize: font.caption, lineHeight: 18, color: color.acier },
  steps: { marginTop: space.xs, gap: space.sm },
  stepRow: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  stepNumber: { width: 22, height: 22, borderRadius: radius.full, borderWidth: 1, borderColor: color.filet, textAlign: "center", lineHeight: 20, fontSize: font.caption, color: color.encre, fontWeight: "600" },
  stepText: { flex: 1, fontSize: font.secondary, color: color.encre, lineHeight: 21 },
  held: { marginTop: 10, fontSize: font.caption, lineHeight: 18, color: color.acier },
}));
