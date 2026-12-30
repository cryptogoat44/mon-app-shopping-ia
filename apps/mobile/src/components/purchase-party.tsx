import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Animated, Platform, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import { Button } from "@/components/button";
import { PhotoEdge } from "@/components/photo-edge";
import { Rise } from "@/components/rise";
import { SpotImage } from "@/components/spot-image";
import { VerifiedMark } from "@/components/verified-mark";
import { t } from "@/i18n";
import { announce } from "@/lib/accessibility";
import { updateVaultItem } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { vaultShownNow } from "@/lib/friend-shelves";
import type { PurchaseParty as Party } from "@/lib/purchase-party";
import type { QuestionTarget } from "@/lib/purchase-question";
import { rewardText } from "@/lib/rewards";
import { contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { reduceMotionNow } from "@/lib/use-reduce-motion";
import { vaultChanged } from "@/lib/vault-changes";
import { duration, easing, purchaseParty, type EasingCurve } from "@/theme/motion";
import { color, font, lineHeight, radius, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// La fête d'un achat (« B : la soie se retire », choisie par le fondateur le 30 décembre 2026) : la pièce arrive sous la soie du
// logo, qui glisse et la découvre ; les mots montent ; ses autres achats se rangent de chaque côté.
// - Elle commence une fois la pièce vraiment dans Mes achats, et ne joue qu'une fois ; les boutons servent dès la première image.
// - Tout voyage sur le fil de l'affichage (position, taille par `scale`, opacité) ; la scène, à part et mémorisée, ne se redessine
//   pas pendant ce temps : sur l'iPhone, une vue animée redessinée ou dont la taille change repart de sa place d'avant.
// - « Réduire les animations » : tout est en place, sans mouvement ni soie.
// - « Achat signalé », « Achat vérifié » et la récompense : seulement quand le serveur les a dits ; « Vos amis la verront » : seulement si c'est vrai.
// - Ajoutée toute seule, le membre seul la voit (consigne du fondateur, même jour) : la montrer est un geste, jamais une question.

const useNativeDriver = Platform.OS !== "web";
/** La grande photo, au centre, et la vignette de la question, son tiers exact (components/purchase-question-sheet.tsx). */
const TILE = { width: 168, height: 210 } as const;
const THUMB = { width: TILE.width / 3, height: TILE.height / 3 } as const;
const GAP = space.cell;
/** Ses autres achats viennent d'un peu plus loin (points). */
const NEIGHBOUR_SHIFT = 40;
/** Fêtée sans vignette d'où partir : la photo grandit à peine. */
const ALONE_SCALE = 0.9;
/** L'endroit d'où part la photo, mesuré ; sans réponse, elle part du haut de la feuille. */
const MEASURE_GUARD_MS = 100;
/** La soie (assets/marque/eau/soie-fete.webp), en points : elle couvre toute la photo, puis sort par la droite. */
const SILK = { width: 349, height: 222, from: -68, to: 172 } as const;

export function PurchaseParty({ target, party, from, onUndo, onPublish, onLater }: { target: QuestionTarget; party: Party; /** Le haut de la vignette de la question, dans la fenêtre (NaN : pas mesuré) ; null : la feuille s'ouvre sur la fête. */ from: number | null; onUndo: () => void; onPublish: () => void; onLater: () => void }) {
  const { profile } = useAuth();
  const { width } = useWindowDimensions();
  const text = t.purchaseParty;
  const added = party.alreadyInVault ? t.retrouverPieces.alreadyInVault : party.verified ? text.verified : party.reported ? text.reported : t.result.boughtToast;
  const lines = [party.gain ? rewardText(party.gain, text.gain) : null, party.audience === "setting" && vaultShownNow(profile) ? text.friends : null].filter((line): line is string => line !== null);
  const start = from === null ? purchaseParty.sheet : 0;
  const row = contentWidth(width);

  // Dit une fois, d'un trait (VoiceOver) : les lignes qui montent ne sont pas des zones annoncées.
  useEffect(() => {
    announce([text.title, added, ...lines, party.audience === "self" ? text.onlyYou : null].filter(Boolean).join(" "));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View testID="fete-achat">
      <PartyScene target={target} verified={party.verified} neighbours={party.neighbours} from={from} start={start} />
      <Rise delay={start + purchaseParty.words}>
        <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={wordSafeMaxScale(text.title, font.title, row, "serif")}>
          {text.title}
        </Text>
      </Rise>
      <Rise delay={start + purchaseParty.words} order={1} style={styles.added}>
        <Text style={[styles.addedText, styles.beside]} maxFontSizeMultiplier={wordSafeMaxScale(added, font.secondary, row)}>
          {added}
        </Text>
        {party.alreadyInVault ? null : <Button variant="tertiary" size="compact" label={t.common.undo} onPress={onUndo} style={styles.undo} testID="annuler-achat" />}
      </Rise>
      {lines.map((line, index) => (
        <Rise key={line} delay={start + purchaseParty.words} order={index + 2}>
          <Text style={styles.line} maxFontSizeMultiplier={wordSafeMaxScale(line, font.caption, row)}>
            {line}
          </Text>
        </Rise>
      ))}
      {party.audience === "self" ? (
        <Rise delay={start + purchaseParty.words} order={lines.length + 2} style={styles.added}>
          <PartyAudience vaultItemId={party.vaultItemId} canShow={vaultShownNow(profile)} room={row} />
        </Rise>
      ) : null}
      <Text style={styles.share} accessibilityRole="header">
        {t.result.purchaseQuestion.shareTitle}
      </Text>
      <Button label={t.result.purchaseQuestion.publish} onPress={onPublish} fullWidth style={styles.button} />
      <Button variant="secondary" label={t.result.purchaseQuestion.later} onPress={onLater} fullWidth style={styles.button} />
    </View>
  );
}

/** « Vous seul la voyez. », et de quoi la montrer à ses amis si son réglage le permet ; dans les deux sens, sans rien retenir. */
function PartyAudience({ vaultItemId, canShow, room }: { vaultItemId: string; canShow: boolean; room: number }) {
  const text = t.purchaseParty;
  const [shown, setShown] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const line = failed ? t.vaultItem.updateError : shown ? text.friendsSee : text.onlyYou;

  async function change() {
    const next = !shown;
    setBusy(true);
    setFailed(false);
    setShown(next);
    try {
      await updateVaultItem(vaultItemId, { friendsSee: next });
      vaultChanged();
      announce(next ? text.friendsSee : text.onlyYou);
    } catch {
      setShown(!next);
      setFailed(true);
      announce(t.vaultItem.updateError);
    }
    setBusy(false);
  }

  return (
    <>
      <Text style={[styles.line, styles.beside]} maxFontSizeMultiplier={wordSafeMaxScale(line, font.caption, room)}>
        {line}
      </Text>
      {canShow ? <Button variant="tertiary" size="compact" label={shown ? text.keepToMyself : text.showFriends} onPress={() => void change()} disabled={busy} style={styles.undo} testID="montrer-a-mes-amis" /> : null}
    </>
  );
}

const PartyScene = memo(function PartyScene({ target, verified, neighbours, from, start }: { target: QuestionTarget; verified: boolean; neighbours: Party["neighbours"]; from: number | null; start: number }) {
  const { width } = useWindowDimensions();
  const [still] = useState(reduceMotionNow);
  const [moves] = useState(() => {
    const move = () => new Animated.Value(still ? 1 : 0);
    return { photo: move(), cover: move(), slide: move(), others: move() };
  });
  // La feuille grandit d'un coup vers le haut : la photo part de l'endroit où l'on vient de voir sa vignette. null : à mesurer.
  const scene = useRef<View>(null);
  const [drop, setDrop] = useState<number | null>(still || from === null ? 0 : null);
  useLayoutEffect(() => {
    if (drop !== null || from === null) return;
    scene.current?.measureInWindow((_x, top) => setDrop((known) => known ?? (Number.isFinite(from - top) ? from - top : 0)));
    const guard = setTimeout(() => setDrop((known) => known ?? 0), MEASURE_GUARD_MS);
    return () => clearTimeout(guard);
  }, [drop, from]);
  useEffect(() => {
    if (still || drop === null) return;
    const play = (value: Animated.Value, delay: number, ms: number, curve: EasingCurve) =>
      Animated.timing(value, { toValue: 1, delay: start + delay, duration: ms, easing: curve, useNativeDriver, isInteraction: false });
    const party = Animated.parallel([
      play(moves.photo, 0, purchaseParty.photo, easing.standard),
      play(moves.cover, 0, duration.quick, easing.standard),
      play(moves.slide, purchaseParty.hold, purchaseParty.slide, easing.loop),
      play(moves.others, purchaseParty.others, purchaseParty.photo, easing.standard),
    ]);
    party.start();
    return () => party.stop();
    // Une seule fois, à son arrivée.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drop]);

  const between = (value: Animated.Value, from: number, to: number) => value.interpolate({ inputRange: [0, 1], outputRange: [from, to] });
  // La vignette de la question : à la marge de la feuille.
  const room = Math.min(width, size.contentMaxWidth);
  const thumb = { x: space.page + THUMB.width / 2 - room / 2, y: (drop ?? 0) + (THUMB.height - TILE.height) / 2, scale: THUMB.width / TILE.width };
  const photo = from !== null
    ? { opacity: drop === null ? 0 : 1, transform: [{ translateX: between(moves.photo, thumb.x, 0) }, { translateY: between(moves.photo, thumb.y, 0) }, { scale: between(moves.photo, thumb.scale, 1) }] }
    : { opacity: moves.photo, transform: [{ scale: between(moves.photo, ALONE_SCALE, 1) }] };
  return (
    <View ref={scene} style={styles.scene} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none">
      {neighbours.map((item, index) => {
        const side = index === 0 ? -1 : 1;
        const place = side * (TILE.width + GAP);
        return (
          <Animated.View key={item.id} style={[styles.tile, styles.neighbour, { opacity: moves.others, transform: [{ translateX: between(moves.others, place + side * NEIGHBOUR_SHIFT, place) }] }]}>
            <SpotImage hdUri={item.imageHdUrl} fallbackUri={item.imageUrl} style={styles.fill} fit="cover" />
            <PhotoEdge corner={radius.tile} />
          </Animated.View>
        );
      })}
      <Animated.View style={[styles.tile, photo]}>
        <SpotImage hdUri={target.imageHdUrl} fallbackUri={target.imageUrl} style={styles.fill} fit="cover" />
        {/* Sous la soie : elle la découvre avec la photo. */}
        {verified ? <VerifiedMark /> : null}
        {still ? null : (
          <Animated.View style={[styles.silk, { opacity: moves.cover, transform: [{ translateX: between(moves.slide, SILK.from, SILK.to) }] }]}>
            <Image source={require("../../assets/marque/eau/soie-fete.webp") as number} style={styles.fill} contentFit="fill" cachePolicy="memory" />
          </Animated.View>
        )}
        <PhotoEdge corner={radius.tile} />
      </Animated.View>
    </View>
  );
});

const styles = themedStyles(() => ({
  // D'un bord à l'autre de la feuille, qui coupe ses autres achats ; la photo, elle, peut arriver de plus bas.
  scene: { height: TILE.height, marginHorizontal: -space.page, alignItems: "center" },
  tile: { width: TILE.width, height: TILE.height, borderRadius: radius.tile, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.plinthe },
  neighbour: { position: "absolute", top: 0 },
  fill: { width: "100%", height: "100%" },
  silk: { position: "absolute", top: (TILE.height - SILK.height) / 2, left: 0, width: SILK.width, height: SILK.height },
  title: { fontFamily: serifFont, fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre, textAlign: "center", marginTop: space.cell },
  // « Annuler » garde toute sa hauteur sous le doigt sans écarter les lignes.
  added: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "center", marginTop: -space.sm, marginBottom: -space.xs },
  addedText: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier, textAlign: "center", flexShrink: 1 },
  // Au grand texte, le bouton passe dessous : cet air garde les lignes de se toucher, et le bouton passe à la ligne sans sortir.
  beside: { paddingVertical: space.sm },
  undo: { paddingHorizontal: space.sm, maxWidth: "100%" },
  line: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, textAlign: "center" },
  share: { fontSize: font.body, lineHeight: lineHeight.body, fontWeight: weight.semibold, color: color.encre, textAlign: "center", marginTop: space.lg, marginBottom: space.sm },
  button: { marginTop: space.sm },
}));
