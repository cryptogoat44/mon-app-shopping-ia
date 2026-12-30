import { useEffect, useReducer, useState, type ReactNode } from "react";
import { Animated, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions, type StyleProp, type ViewStyle } from "react-native";
import type { MessageWishCard as PieceCard, Post, PostTryon, PostTryonVote } from "@monapp/shared-types";
import { tryonText } from "@/i18n/tryon";
import { announce } from "@/lib/accessibility";
import { voteOnTryonPost } from "@/lib/api";
import { rowWidth } from "@/lib/cell-width";
import { loadErrorMessage } from "@/lib/load-error";
import { RESULT_BAR_OPACITY, voteReducer, voteSender, voteShares, voteStateOf } from "@/lib/post-vote";
import { ACCESSIBILITY_TEXT_SCALE_FROM, wordSafeMaxScale } from "@/lib/text-fit";
import { useToast } from "@/lib/toast-context";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { AffiliateMention } from "@/components/affiliate-mention";
import { CheckIcon } from "@/components/icons";
import { LeaveSign } from "@/components/text-signs";
import { BlockedShopLink, TriedPieceLine, TriedPieceThumb, openTriedPiece, triedPieceFacts, triedPieceLabel } from "@/components/tried-piece-line";
import { duration, easing } from "@/theme/motion";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Sous un essai publié (croquis « fil » et « filchoix », validés par le fondateur le 30 décembre 2026) : l'avis demandé, puis
// les pièces. « Oui » ou « Non » pour une pièce ; plusieurs : chaque ligne est une réponse, et son carré fléché ouvre la
// boutique. Le résultat ne paraît qu'après sa propre réponse, qu'on peut changer ; l'auteur le voit toujours et ne répond pas.
// Qui a répondu n'est jamais montré.

const useNativeDriver = Platform.OS !== "web";

/** Le contour de votre réponse ; les autres gardent sa place, vide : rien ne bouge en répondant. */
const CHOSEN_EDGE = 1.5;
/** La coche et « 100 % ». */
const PERCENT_ROOM = 64;

export function PostTryonDetails({ post, tryon, mine }: { post: Post; tryon: PostTryon; mine: boolean }) {
  const { width } = useWindowDimensions();
  const room = rowWidth(width);
  const { vote, pieces } = tryon;
  return (
    <>
      {vote ? <Vote key={post.id} postId={post.id} vote={vote} pieces={pieces} mine={mine} room={room} /> : null}
      {vote?.kind === "which" ? null : (
        <View style={styles.pieces}>
          {pieces.map((piece, index) => (
            <TriedPieceLine key={index} piece={piece} context="post" width={room} first={index === 0} />
          ))}
        </View>
      )}
    </>
  );
}

function Vote({ postId, vote: read, pieces, mine, room }: { postId: string; vote: PostTryonVote; pieces: readonly PieceCard[]; mine: boolean; room: number }) {
  const { showToast } = useToast();
  const { fontScale } = useWindowDimensions();
  const stacked = fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM;
  const [state, dispatch] = useReducer(voteReducer, read, voteStateOf);
  // Un seul avis part à la fois ; une correction pendant l'envoi part juste après.
  const [ask] = useState(() => voteSender((choice) => voteOnTryonPost(postId, choice)));
  const { vote } = state;
  // Le résultat était déjà là à l'arrivée : ses barres ne montent pas.
  const [knownFirst] = useState(vote.counts !== null);

  // La carte reste montée : l'avis donné sur un autre écran s'y retrouve (lib/post-vote.ts).
  useEffect(() => {
    dispatch({ type: "synced", vote: read });
  }, [read]);

  const total = vote.counts?.reduce((sum, count) => sum + count, 0) ?? 0;
  const shares = vote.counts && total > 0 ? voteShares(vote.counts) : null;
  const labels = vote.kind === "yes_no" ? [tryonText.post.yes, tryonText.post.no] : pieces.map((piece) => piece.title);

  async function choose(choice: number) {
    if (choice === vote.choice) return;
    dispatch({ type: "chosen", choice });
    const outcome = await ask(choice, state);
    if (!outcome) return;
    dispatch(outcome.action);
    if ("error" in outcome) return showToast(loadErrorMessage(outcome.error, tryonText.post.voteError));
    const { counts } = outcome.action.vote;
    if (counts) announce(voteShares(counts).map((share, index) => `${labels[index]}, ${tryonText.post.share(String(share))}`).join(". "));
  }

  const option = (index: number): OptionProps => ({
    label: labels[index]!,
    share: shares ? shares[index]! : null,
    from: knownFirst ? null : 0,
    chosen: vote.choice === index,
    onChoose: mine ? undefined : () => void choose(index),
  });

  return (
    <View style={styles.vote} accessibilityRole={mine ? undefined : "radiogroup"} accessibilityLabel={mine ? undefined : tryonText.post.question} testID="avis-demande">
      {vote.kind === "which" ? (
        pieces.map((piece, index) => <PieceOption key={index} {...option(index)} piece={piece} room={room} testID={`avis-piece-${index + 1}`} />)
      ) : mine && !shares ? null : (
        <View style={[styles.two, stacked ? styles.twoStacked : null]}>
          <YesNoOption {...option(0)} stacked={stacked} testID="avis-oui" />
          <YesNoOption {...option(1)} stacked={stacked} testID="avis-non" />
        </View>
      )}
      {mine ? (
        <Text style={styles.note} testID="avis-recus">
          {total === 0 ? tryonText.post.noAnswer : tryonText.post.answers(total)}
        </Text>
      ) : null}
    </View>
  );
}

interface OptionProps {
  label: string;
  /** Son pourcentage ; null : pas encore de résultat à montrer. */
  share: number | null;
  /** D'où part sa barre ; null : déjà en place. */
  from: number | null;
  chosen: boolean;
  /** Absent : l'auteur, qui lit seulement. */
  onChoose?: () => void;
}

/** Une réponse à toucher, ce que VoiceOver en lit et son état. Pour l'auteur, un simple texte : un bouton inactif se dirait
 * « estompé », alors que rien n'est à toucher. */
function OptionBox({ option: { share, chosen, onChoose }, spoken, style, testID, children }: { option: OptionProps; spoken: string; style: StyleProp<ViewStyle>; testID: string; children: ReactNode }) {
  const label = share === null ? spoken : `${spoken}, ${tryonText.post.share(String(share))}`;
  if (!onChoose)
    return (
      <View accessible accessibilityLabel={label} style={style} testID={testID}>
        {children}
      </View>
    );
  return (
    <Pressable onPress={onChoose} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: chosen }} aria-checked={chosen} style={withPressed(style)} testID={testID}>
      {children}
    </Pressable>
  );
}

function YesNoOption({ stacked, testID, ...option }: OptionProps & { stacked: boolean; testID: string }) {
  const { label, share, from, chosen } = option;
  return (
    <OptionBox option={option} spoken={label} style={[styles.choice, stacked ? styles.choiceStacked : styles.choiceBeside, chosen ? styles.chosen : null]} testID={testID}>
      {share === null ? null : <ResultBar share={share} from={from} />}
      {/* Votre réponse : un contour et une coche, jamais la couleur seule. */}
      {chosen ? <CheckIcon size={16} tint={color.signeMot} /> : null}
      <Text style={styles.choiceLabel}>{label}</Text>
      {share === null ? null : <Text style={styles.choiceLabel}>{tryonText.post.share(String(share))}</Text>}
    </OptionBox>
  );
}

/** Une pièce parmi plusieurs : la ligne entière est la réponse ; au bout, sa boutique. */
function PieceOption({ piece, room, testID, ...option }: OptionProps & { piece: PieceCard; room: number; testID: string }) {
  const { share, from, chosen } = option;
  const { fontScale } = useWindowDimensions();
  const large = fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM;
  const [blockedUrl, setBlockedUrl] = useState<string | null>(null);
  const facts = triedPieceFacts(piece);
  const shop = piece.merchantUrl ? size.touchTarget : 0;
  const words = room - 2 * (6 + CHOSEN_EDGE) - shop - (large ? 0 : 44 + 2 * space.cell + PERCENT_ROOM);
  return (
    <>
      <View style={[styles.piece, chosen ? styles.chosen : null]}>
        {share === null ? null : <ResultBar share={share} from={from} />}
        <OptionBox option={option} spoken={[piece.title, ...facts].join(", ")} style={[styles.pieceVote, large ? styles.pieceVoteLarge : null]} testID={testID}>
          <TriedPieceThumb piece={piece} />
          <View style={large ? null : styles.pieceWords}>
            <Text style={styles.name} numberOfLines={large ? 4 : 2} maxFontSizeMultiplier={wordSafeMaxScale(piece.title, font.secondary, words)}>
              {piece.title}
            </Text>
            {(large ? facts : [facts.join(" · ")]).filter(Boolean).map((fact) => (
              <Text key={fact} style={styles.facts} numberOfLines={large ? 2 : 1}>
                {fact}
              </Text>
            ))}
            <AffiliateMention isAffiliate={piece.isAffiliate} url={piece.merchantUrl} onTint />
          </View>
          {share !== null || chosen ? (
            <View style={styles.percent}>
              {chosen ? <CheckIcon size={16} tint={color.signeMot} /> : null}
              {share === null ? null : <Text style={styles.choiceLabel}>{tryonText.post.share(String(share))}</Text>}
            </View>
          ) : null}
        </OptionBox>
        {piece.merchantUrl ? (
          <Pressable
            onPress={() => void openTriedPiece(piece, "post").then(setBlockedUrl)}
            style={withPressed([styles.shop, large ? styles.shopLarge : null])}
            accessibilityRole="link"
            accessibilityLabel={triedPieceLabel(piece)}
            testID="piece-essayee"
          >
            <LeaveSign />
          </Pressable>
        ) : null}
      </View>
      {blockedUrl ? <BlockedShopLink url={blockedUrl} onOpened={() => setBlockedUrl(null)} /> : null}
    </>
  );
}

/** Le résultat, derrière les mots : une barre de bronze pâle, depuis la gauche. */
function ResultBar({ share, from }: { share: number; from: number | null }) {
  const reduceMotion = useReduceMotion();
  const [width, setWidth] = useState(0);
  const [progress] = useState(() => new Animated.Value((from ?? share) / 100));
  useEffect(() => {
    const target = share / 100;
    if (reduceMotion) return progress.setValue(target);
    const play = Animated.timing(progress, { toValue: target, duration: duration.large, easing: easing.standard, useNativeDriver });
    play.start(({ finished }) => {
      if (finished) progress.setValue(target);
    });
    return () => play.stop();
  }, [share, reduceMotion, progress]);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" onLayout={(event) => setWidth(Math.round(event.nativeEvent.layout.width))}>
      {width > 0 ? <Animated.View style={[styles.bar, { width, transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [-width, 0] }) }] }]} /> : null}
    </View>
  );
}

const styles = themedStyles(() => ({
  vote: { marginTop: space.cell, gap: space.sm },
  two: { flexDirection: "row", gap: 10 },
  twoStacked: { flexDirection: "column" },
  choiceBeside: { flex: 1 },
  // L'un sous l'autre, aux très grandes tailles de texte : la hauteur suit les mots.
  choiceStacked: { gap: space.cell, paddingVertical: space.sm },
  choice: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: space.cell,
    borderRadius: radius.button,
    borderCurve: "continuous",
    borderWidth: CHOSEN_EDGE,
    borderColor: "transparent",
    backgroundColor: color.pose,
    overflow: "hidden",
  },
  chosen: { borderColor: color.signe },
  choiceLabel: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre, fontVariant: ["tabular-nums"] },
  bar: { position: "absolute", top: 0, bottom: 0, left: 0, backgroundColor: color.signe, opacity: RESULT_BAR_OPACITY },
  piece: { flexDirection: "row", alignItems: "center", borderRadius: radius.tile, borderCurve: "continuous", borderWidth: CHOSEN_EDGE, borderColor: "transparent", backgroundColor: color.pose, overflow: "hidden" },
  pieceVote: { flex: 1, minWidth: 0, minHeight: 64, flexDirection: "row", alignItems: "center", gap: space.cell, padding: 6 },
  pieceVoteLarge: { flexDirection: "column", alignItems: "flex-start", gap: space.xs },
  pieceWords: { flex: 1, minWidth: 0 },
  name: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  // Un gris un peu plus foncé que d'ordinaire : ces mots se lisent aussi sur la barre du résultat (tests/contrast.test.ts).
  facts: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acierSurPlinthe },
  percent: { flexDirection: "row", alignItems: "center", gap: space.xs },
  shop: { width: size.touchTarget, minHeight: size.touchTarget, alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
  shopLarge: { justifyContent: "flex-start", paddingTop: space.cell },
  note: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  pieces: { marginTop: space.sm },
}));
