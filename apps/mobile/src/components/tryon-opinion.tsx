import { useEffect, useMemo, useState } from "react";
import { Platform, Text, View, useWindowDimensions } from "react-native";
import { tryonText } from "@/i18n/tryon";
import { afterSheetClose } from "@/lib/after-sheet-close";
import { OnNight } from "@/lib/on-night";
import { contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import type { TryonPiece } from "@/lib/tryon-cabin";
import type { TryonEntry } from "@/lib/tryon-publish";
import { FeedIcon, SendIcon, ShareIcon } from "@/components/icons";
import { SendSheet } from "@/components/send-sheet";
import { Sheet, SheetRow, SheetRows, SheetScroll, useSheetContent } from "@/components/sheet";
import { NextSign } from "@/components/text-signs";
import { TryonPublishSheet } from "@/components/tryon-publish-sheet";
import { color, font, radius, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// « Demander un avis » (croquis « avis » et « ami », validés par le fondateur le 30 décembre 2026) : posée sur la cabine, une
// feuille claire le jour, sombre la nuit, comme toutes les autres. « À un ami » : la feuille « Envoyer » de l'app, avec l'image,
// sa pièce et la question ; « Dans une autre app » : la feuille de partage de l'iPhone. Proposée seulement quand le serveur sait
// envoyer un essai (`sharing`) ou le publier (`publishing`, « Dans mon Fil » : components/tryon-publish-sheet.tsx) : sinon,
// « Avis » ouvre directement le partage de l'iPhone (components/tryon-cabin.tsx).
// Une fenêtre attend que l'autre soit partie (lib/after-sheet-close.ts).

export function TryonOpinion({
  image,
  piece,
  sharing,
  publishing,
  onClose,
  onOtherApp,
  onOpenPost,
}: {
  /** L'image de l'essai ; null : rien n'est demandé. */
  image: string | null;
  piece: TryonPiece;
  sharing: boolean;
  publishing: boolean;
  onClose: () => void;
  onOtherApp: (image: string) => void;
  /** Ouvrir la publication de cet essai. */
  onOpenPost: (postId: string) => void;
}) {
  const { opinion } = tryonText;
  const { width } = useWindowDimensions();
  const [sending, setSending] = useState<string | null>(null);
  const sent = useSheetContent(sending);
  const [toPost, setToPost] = useState<TryonEntry[] | null>(null);
  // Gardée pendant que la feuille redescend : ses lignes ne changent pas sous les yeux.
  const shown = useSheetContent(image);
  // Cet essai est déjà dans le Fil : on propose de le voir, jamais de le publier une seconde fois.
  const [posted, setPosted] = useState<{ image: string; postId: string } | null>(null);
  const mine = posted && posted.image === shown ? posted : null;
  const next = useMemo(() => afterSheetClose(Platform.OS === "web"), []);
  useEffect(() => () => next.cancel(), [next]);

  function follow(run: () => void) {
    next.schedule(run);
    onClose();
  }

  const icon = (Icon: typeof SendIcon) => (
    <View style={styles.round}>
      <Icon size={20} tint={color.encre} strokeWidth={1.5} />
    </View>
  );

  return (
    <OnNight.Provider value={false}>
      <Sheet visible={image !== null} onClose={onClose} onDismiss={() => next.flush()} style={styles.sheet} testID="feuille-avis">
        <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={wordSafeMaxScale(opinion.title, font.title, contentWidth(width), "serif")}>
          {opinion.title}
        </Text>
        <SheetScroll>
          <SheetRows>
            {sharing ? <SheetRow label={opinion.friend} detail={opinion.friendDetail} leading={icon(SendIcon)} trailing={<NextSign />} onPress={() => image && follow(() => setSending(image))} testID="avis-ami" /> : null}
            {mine ? (
              <SheetRow label={opinion.seePost} detail={opinion.seePostDetail} leading={icon(FeedIcon)} trailing={<NextSign />} onPress={() => image && follow(() => onOpenPost(mine.postId))} testID="avis-publication" />
            ) : publishing ? (
              <SheetRow label={opinion.feed} detail={opinion.feedDetail} leading={icon(FeedIcon)} trailing={<NextSign />} onPress={() => image && follow(() => setToPost([{ image, piece }]))} testID="avis-fil" />
            ) : null}
            <SheetRow label={opinion.otherApp} detail={opinion.otherAppDetail} leading={icon(ShareIcon)} trailing={<NextSign />} onPress={() => image && follow(() => onOtherApp(image))} testID="avis-autre-app" />
          </SheetRows>
        </SheetScroll>
      </Sheet>
      <SendSheet
        visible={sending !== null}
        onClose={() => setSending(null)}
        card={sent ? { kind: "tryon", image: sent, text: opinion.question } : null}
        actions={{}}
        title={opinion.choose}
        note={opinion.note(opinion.question)}
        testID="feuille-avis-ami"
      />
      <TryonPublishSheet entries={toPost} onClose={() => setToPost(null)} onPublished={(postId) => toPost?.[0] && setPosted({ image: toPost[0].image, postId })} />
    </OnNight.Provider>
  );
}

const styles = themedStyles(() => ({
  sheet: { width: "100%", maxWidth: size.contentMaxWidth, alignSelf: "center" },
  title: { fontFamily: serifFont, fontWeight: weight.medium, fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre, paddingHorizontal: space.page, paddingBottom: space.xs },
  round: { width: size.touchTarget, height: size.touchTarget, borderRadius: radius.full, backgroundColor: color.poseBloc, alignItems: "center", justifyContent: "center" },
}));
