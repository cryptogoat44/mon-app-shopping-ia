import { useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import * as Haptics from "expo-haptics";
import { MerchantLinkButton } from "@/components/merchant-link-button";
import { ResultActions } from "@/components/tryon-cabin";
import type { Room } from "@/components/tryon-cabin-frame";
import type { TryonModeProps } from "@/components/tryon-cabin-modes";
import { ModePieceLine, ModeScreen } from "@/components/tryon-mode-screen";
import { tryonText } from "@/i18n/tryon";
import { tryonLiveText } from "@/i18n/tryon-live";
import { TAB_ROLE, useAccessibilityFocus } from "@/lib/accessibility";
import { isAffiliateLink } from "@/lib/affiliate-link";
import { confirmDestructive } from "@/lib/confirm";
import { fitFrame } from "@/lib/tryon-cabin";
import { eraseFile, keepMirrorPicture } from "@/lib/tryon-clip";
import { leftText } from "@/lib/tryon-left";
import type { MirrorPicture } from "@/lib/tryon-mirror";
import type { TrayPiece } from "@/lib/tryon-mirror-pieces";
import { modeAccess } from "@/lib/tryon-modes";
import { useTrayKeep } from "@/lib/use-tryon-mirror-keep";
import { useTryonResult } from "@/lib/use-tryon-result";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, radius, serifFont, serifLineHeight, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Le miroir éteint, les photos côte à côte (croquis « fini », validé par le fondateur le 30 décembre 2026 : « switcher pour
// faire un choix au final ») : toucher celle qui plaît ; dessous, sa pièce et les gestes de l'essai photo.
// Les photos ne vivent qu'en mémoire. « Enregistrer » et « Avis » en écrivent une copie le temps du geste, effacée aussitôt.
// Chacune porte la mention, gravée en bas (modules/mirror-picture). Côte à côte, elles sont cadrées sur la personne et la bande
// tombe hors du cadre : la mention est alors écrite dessous, une fois pour toutes.

/** La bande gravée, en part de la hauteur (modules/mirror-picture/ios/MirrorPixels.swift, MirrorBand). */
const BAND_SHARE = 0.055;
const GAP = 10;
/** L'anneau de la photo choisie tient dans l'écart. */
const RING = 4;
/** Au-delà de trois, elles glissent sous le doigt, sans devenir des bandes. */
const SIDE_BY_SIDE = 3;
const SLIDING_SHARE = 0.44;
/** Une ligne de texte, 44 pt sous le doigt. */
const AGAIN_SLOP = { top: 13, bottom: 13, left: 12, right: 12 };

const uriOf = ({ base64 }: MirrorPicture) => `data:image/jpeg;base64,${base64}`;

export function MirrorDone({
  pictures,
  spent,
  pieces,
  onSaved,
  onRemove,
  onAgain,
  notice,
  ...props
}: TryonModeProps & {
  pictures: readonly MirrorPicture[];
  /** Ce que le miroir a décompté. */
  spent: string | null;
  pieces: readonly TrayPiece[];
  /** Celle qui plaît est dans Photos. */
  onSaved: () => void;
  onRemove: (id: string) => void;
  /** Retour à l'écran où l'on prépare les pièces, pour rallumer. */
  onAgain: () => void;
  /** Pourquoi le miroir s'est éteint, s'il l'a fait tout seul ; ou le jour où le temps revient. */
  notice: string | null;
}) {
  const { mode, allowance, itemId, keep, shop, cabin } = props;
  const text = tryonLiveText.mirror.done;
  const [chosenId, setChosenId] = useState(pictures[0]?.id);
  const chosen = pictures.find(({ id }) => id === chosenId) ?? pictures[0];
  const keepOf = useTrayKeep();
  const gestures = useTryonResult();
  const heading = useRef<Text>(null);
  useAccessibilityFocus(heading, true);
  if (!chosen) return null;

  const from = pieces.find((piece) => piece.itemId === chosen.itemId);
  const here = chosen.itemId === itemId;
  const piece = from?.piece ?? props.piece;
  const several = pictures.length > 1;

  /** Le geste a besoin d'un fichier : une copie, le temps qu'il finisse. */
  async function withFile(run: (uri: string) => Promise<unknown>) {
    if (gestures.busy) return;
    const uri = keepMirrorPicture(chosen!.base64, pictures.indexOf(chosen!) + 1);
    try {
      await run(uri);
    } finally {
      eraseFile(uri);
    }
  }

  function askRemove() {
    confirmDestructive({ title: text.removeTitle, message: tryonText.cabin.removeBody, confirmLabel: tryonText.cabin.remove, onConfirm: () => onRemove(chosen!.id) });
  }

  // Ce qui a été utilisé, ce qui reste ; plus rien : le second n'est plus là.
  const time = [spent, allowance.remaining > 0 ? leftText(mode, allowance) : null].filter(Boolean).join(", ");

  return (
    <ModeScreen
      cabin={cabin}
      frame={(room) =>
        several ? (
          <Compare room={room} pictures={pictures} chosen={chosen.id} pieces={pieces} onChoose={setChosenId} />
        ) : (
          <View style={[styles.frame, fitFrame(chosen, room)]}>
            <Image source={{ uri: uriOf(chosen) }} style={StyleSheet.absoluteFill} contentFit="contain" cachePolicy="memory" transition={0} accessible accessibilityLabel={text.picture(piece.name, 1, 1)} />
            <View pointerEvents="none" style={styles.edge} />
          </View>
        )
      }
      foot={
        <>
          <View style={styles.words}>
            {several ? (
              <Text ref={heading} style={styles.which} accessibilityRole="header">
                {text.which}
              </Text>
            ) : null}
            {notice ? <Text style={styles.caption}>{notice}</Text> : null}
            <View style={styles.time}>
              {time ? (
                <Text ref={several ? undefined : heading} style={styles.caption} testID="temps-utilise">
                  {time}
                </Text>
              ) : null}
              {modeAccess(allowance) === "ready" ? (
                <Pressable onPress={onAgain} hitSlop={AGAIN_SLOP} style={withPressed(null)} accessibilityRole="button" testID="revenir-au-miroir">
                  <Text style={styles.again}>{text.again}</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
          <ModePieceLine mode={mode} allowance={allowance} piece={piece} left={false} />
          <ResultActions
            keep={here ? keep : from ? keepOf(from) : undefined}
            onOpinion={() => void withFile((uri) => gestures.askOpinion(uri, "photo", piece))}
            onSave={() =>
              void withFile(async (uri) => {
                if (await gestures.save(uri, "photo")) onSaved();
              })
            }
            onReport={(reason) => void gestures.report(chosen.itemId, reason)}
            onRemove={askRemove}
          />
          {here || !from ? shop : <PieceShop piece={from} />}
        </>
      }
    />
  );
}

/** « Voir chez … » d'une pièce qui n'est pas celle de la fiche ouverte. */
function PieceShop({ piece: { itemId, piece, raw, from } }: { piece: TrayPiece }) {
  const url = raw?.affiliateUrl ?? raw?.merchantUrl ?? piece.link;
  if (!url) return null;
  return <MerchantLinkButton url={url} merchantName={piece.shop} matchId={itemId} context={from === "wish" ? "wishlist" : "result"} isAffiliate={raw ? isAffiliateLink(raw) : piece.affiliate} primary externalIcon />;
}

/** Les photos côte à côte, cadrées sur la personne. */
function Compare({ room, pictures, chosen, pieces, onChoose }: { room: Room; pictures: readonly MirrorPicture[]; chosen: string; pieces: readonly TrayPiece[]; onChoose: (id: string) => void }) {
  const text = tryonLiveText.mirror.done;
  const slides = pictures.length > SIDE_BY_SIDE;
  const width = slides ? Math.round(room.width * SLIDING_SHARE) : Math.floor((room.width - (pictures.length - 1) * GAP) / pictures.length);
  const height = room.height - lineHeight.caption - space.sm - 2 * RING;
  const columns = pictures.map((picture, index) => {
    const isChosen = picture.id === chosen;
    const name = pieces.find((piece) => piece.itemId === picture.itemId)?.piece.name ?? "";
    return (
      <Pressable
        key={picture.id}
        onPress={() => {
          if (isChosen) return;
          Haptics.selectionAsync().catch(() => {});
          onChoose(picture.id);
        }}
        accessibilityRole={TAB_ROLE}
        accessibilityState={{ selected: isChosen }}
        accessibilityLabel={text.picture(name, index + 1, pictures.length)}
        accessibilityHint={isChosen ? undefined : text.choose}
        style={withPressed([styles.column, isChosen ? styles.columnChosen : null])}
        testID={isChosen ? "photo-choisie" : "choisir-une-photo"}
      >
        <View style={[styles.columnFrame, { width, height }, isChosen ? null : styles.columnWaiting]}>
          <Image source={{ uri: uriOf(picture) }} style={{ width, height: Math.ceil(height / (1 - BAND_SHARE)) }} contentFit="cover" cachePolicy="memory" transition={0} accessible={false} />
        </View>
      </Pressable>
    );
  });
  return (
    <View style={{ width: room.width, height: room.height }}>
      {slides ? (
        <ScrollView horizontal style={styles.bleed} contentContainerStyle={[styles.columns, styles.columnsSliding]} alwaysBounceHorizontal={false} showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false}>
          {columns}
        </ScrollView>
      ) : (
        <View style={[styles.columns, styles.columnsStill]}>{columns}</View>
      )}
      <Text style={styles.modified} testID="mention-ia">
        {text.modified}
      </Text>
    </View>
  );
}

const styles = themedStyles(() => ({
  frame: { borderRadius: radius.photo, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.nuitCadre },
  edge: { ...StyleSheet.absoluteFill, borderRadius: radius.photo, borderCurve: "continuous", borderWidth: StyleSheet.hairlineWidth, borderColor: color.nuitFilet },
  // Chaque colonne porte la place de son anneau : choisie ou non, rien ne bouge.
  columns: { flexDirection: "row", gap: GAP - 2 * RING },
  columnsStill: { marginHorizontal: -RING },
  bleed: { flexGrow: 0, marginHorizontal: -space.page },
  columnsSliding: { paddingHorizontal: space.page - RING },
  column: { padding: RING - 2, borderWidth: 2, borderColor: "transparent", borderRadius: radius.photo + RING, borderCurve: "continuous" },
  columnChosen: { borderColor: color.avisIvoire },
  columnFrame: { borderRadius: radius.photo, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.nuitCadre },
  columnWaiting: { opacity: 0.55 },
  modified: { marginTop: space.sm, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.brume, textAlign: "center" },
  words: { gap: space.xs },
  // Sur la même ligne quand elle suffit, sinon dessous.
  time: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", columnGap: space.md, rowGap: space.xs },
  again: { fontSize: font.caption, lineHeight: lineHeight.caption, fontWeight: weight.semibold, color: color.surNuit },
  which: { fontFamily: serifFont, fontWeight: weight.medium, fontSize: font.part, lineHeight: serifLineHeight.part, color: color.surNuit, textAlign: "center" },
  caption: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.brume, textAlign: "center" },
}));
