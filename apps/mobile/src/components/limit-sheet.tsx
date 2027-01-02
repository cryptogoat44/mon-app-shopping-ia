import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Platform, Text, View, useWindowDimensions } from "react-native";
import { useRouter } from "expo-router";
import type { MembershipStatus } from "@monapp/shared-types";
import { Button } from "@/components/button";
import { BookmarkIcon, ChevronIcon, HangerIcon } from "@/components/icons";
import { Sheet, SheetRow, SheetRows, SheetScroll } from "@/components/sheet";
import { getActiveLocale, t } from "@/i18n";
import { moveAccessibilityFocus } from "@/lib/accessibility";
import { afterSheetClose } from "@/lib/after-sheet-close";
import { formulasForSale } from "@/lib/formulas-for-sale";
import { memberSees } from "@/lib/formulas";
import { firstOffer, formulasShown, limitSheetView } from "@/lib/month-searches";
import { rewardPromise } from "@/lib/rewards";
import { savedHubRoute } from "@/lib/saved-hub";
import { loadPrices, storeAvailable } from "@/lib/store-purchase";
import { ACCESSIBILITY_TEXT_SCALE_FROM, SHEET_TITLE_MAX_SCALE, contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { useMembership } from "@/lib/use-membership";
import { useRewards } from "@/lib/use-rewards";
import { useTryonStatus } from "@/lib/use-tryon-status";
import { color, font, lineHeight, radius, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// « Vos 250 recherches sont utilisées » (croquis « limite » validé par le fondateur le 30 décembre 2026) : jamais un mur, trois
// façons de continuer (acheter une pièce gardée, prendre une formule, attendre la date). Elle ne s'ouvre qu'à une recherche
// demandée, se referme d'un geste, et ce qu'on avait préparé (photo, pièce entourée, mots) reste sur l'écran dessous : les Envies
// et les formules s'ouvrent par-dessus, « ‹ » y ramène.
// Une ligne n'existe que si elle est vraie : les récompenses ouvertes, des formules en vente, l'essayage ouvert à ce membre.
// Abonné au-delà de la limite contre les abus : une phrase et la date. Ce qu'elle dit : lib/month-searches.ts (testé).

export interface LimitSheetProps {
  visible: boolean;
  /** La date du refus du serveur (« AAAA-MM-JJ »), si c'est lui qui a dit non. */
  resumesOn?: string | null;
  onClose: () => void;
}

/** Rien sans formules (serveur, site, build d'avant) : aucune feuille, aucune demande de plus. */
export function LimitSheet(props: LimitSheetProps) {
  const member = useMembership();
  // Montée à sa première ouverture, gardée ensuite : elle redescend avec son mouvement.
  const [opened, setOpened] = useState(props.visible);
  if (props.visible && !opened) setOpened(true);
  return opened && formulasShown(member, storeAvailable()) ? <OpenedLimitSheet {...props} member={member} /> : null;
}

/** La même, posée par un écran qui dit déjà la limite (l'échec d'une recherche partie, « vos mots ») : ouverte une fois. */
export function LimitSheetOnce({ resumesOn }: { resumesOn?: string | null }) {
  const [open, setOpen] = useState(true);
  return <LimitSheet visible={open} resumesOn={resumesOn} onClose={() => setOpen(false)} />;
}

function OpenedLimitSheet({ visible, resumesOn = null, onClose, member }: LimitSheetProps & { member: MembershipStatus }) {
  const router = useRouter();
  const tryon = useTryonStatus();
  const { width, fontScale } = useWindowDimensions();
  const large = fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM;
  const title = useRef<Text>(null);
  // iPhone : l'écran suivant attend que la fenêtre soit partie (lib/after-sheet-close.ts).
  const afterClose = useMemo(() => afterSheetClose(Platform.OS === "web"), []);
  useEffect(() => () => afterClose.cancel(), [afterClose]);
  const offer = formulasForSale(member, tryon) ? firstOffer(member, tryon) : null;
  const price = useStorePrice(offer?.productId ?? null);
  const gain = rewardPromise(memberSees(member, tryon), useRewards());
  const view = limitSheetView({ member, resumesOn, sells: offer?.fairUseSearches ?? null, price, gain, now: Date.now(), locale: getActiveLocale() });

  function leaveFor(open: () => void) {
    afterClose.schedule(open);
    onClose();
  }

  // « 100 recherches » reste d'un seul tenant : il ne grandit pas plus que sa ligne, à côté du « › ».
  const detailScale = (words: string) => wordSafeMaxScale(words, font.caption, contentWidth(width) - CHEVRON - space.cell);
  // Au très grand texte, le bas de la feuille prendrait la place de ce qu'elle dit : le bouton suit alors les lignes.
  const wait = <Button variant="tertiary" label={view.wait} onPress={onClose} fullWidth testID="attendre-les-recherches" />;
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      onShow={() => moveAccessibilityFocus(title)}
      onDismiss={() => afterClose.flush()}
      style={styles.sheet}
      testID="feuille-limite-recherches"
      footer={large ? undefined : wait}
    >
      <SheetScroll>
        <View style={styles.words}>
          <Text ref={title} style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={Math.min(SHEET_TITLE_MAX_SCALE, wordSafeMaxScale(view.title, font.title, contentWidth(width), "serif"))}>
            {view.title}
          </Text>
          <Text style={styles.text} maxFontSizeMultiplier={wordSafeMaxScale(view.text, font.secondary, contentWidth(width))}>
            {view.text}
          </Text>
        </View>
        <SheetRows>
          {view.buy !== null ? (
            <SheetRow
              label={t.searchLimits.month.buy}
              detail={view.buy}
              detailMaxScale={detailScale(view.buy)}
              leading={large ? null : <Round><BookmarkIcon size={ICON} /></Round>}
              trailing={<ChevronIcon direction="right" size={CHEVRON} tint={color.acier} />}
              onPress={() => leaveFor(() => router.push(savedHubRoute("pieces")))}
              testID="limite-acheter"
            />
          ) : null}
          {view.formulas !== null ? (
            <SheetRow
              label={t.searchLimits.month.formula}
              detail={view.formulas}
              detailMaxScale={detailScale(view.formulas)}
              leading={large ? null : <Round><HangerIcon size={ICON} /></Round>}
              trailing={<ChevronIcon direction="right" size={CHEVRON} tint={color.acier} />}
              onPress={() => leaveFor(() => router.push("/formules"))}
              testID="limite-formules"
            />
          ) : null}
        </SheetRows>
        {large ? <View style={styles.wait}>{wait}</View> : null}
      </SheetScroll>
    </Sheet>
  );
}

/** Le prix d'une formule, écrit par l'App Store ; null : pas encore connu, ou l'App Store ne répond pas (rien n'est inventé). */
function useStorePrice(productId: string | null): string | null {
  const [price, setPrice] = useState<string | null>(null);
  useEffect(() => {
    if (productId === null) return;
    let here = true;
    void loadPrices([productId]).then((prices) => {
      if (here) setPrice(prices?.[productId] ?? null);
    });
    return () => {
      here = false;
    };
  }, [productId]);
  return price;
}

const ICON = 22;
const CHEVRON = 16;

/** Le rond de 44 pt autour de l'icône d'une ligne (croquis). */
function Round({ children }: { children: ReactNode }) {
  return <View style={styles.round}>{children}</View>;
}

const styles = themedStyles(() => ({
  sheet: { width: "100%", maxWidth: size.contentMaxWidth, alignSelf: "center", maxHeight: "92%" },
  words: { paddingHorizontal: space.page, gap: space.xs, paddingBottom: space.sm },
  title: { fontFamily: serifFont, fontWeight: weight.medium, fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre },
  text: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  wait: { paddingHorizontal: space.page, paddingVertical: space.md },
  round: { width: size.touchTarget, height: size.touchTarget, borderRadius: radius.full, backgroundColor: color.poseBloc, alignItems: "center", justifyContent: "center" },
}));
