import { useState, type ReactNode } from "react";
import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Button } from "@/components/button";
import { SafeAreaView } from "@/components/safe-area";
import { CabinBar, CABIN_FOOT_MIN, PieceLine, cabinRoom } from "@/components/tryon-cabin";
import type { Room } from "@/components/tryon-cabin-frame";
import type { CabinHandle, TryonModeProps } from "@/components/tryon-cabin-modes";
import { getActiveLocale } from "@/i18n";
import { tryonLiveText } from "@/i18n/tryon-live";
import { formulasForSale } from "@/lib/formulas-for-sale";
import { ACCESSIBILITY_TEXT_SCALE_FROM, wordSafeMaxScale } from "@/lib/text-fit";
import { leftText, noneLeftText, returnDay } from "@/lib/tryon-left";
import { higherFormulaGives, modeAccess, type NewCabinMode, type TryonAllowance } from "@/lib/tryon-modes";
import { useMembership } from "@/lib/use-membership";
import { useTryonStatus } from "@/lib/use-tryon-status";
import { color, font, lineHeight, radius, serifDisplayLetterSpacing, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// L'écran d'un mode de la cabine, hors caméra : le même que celui de la photo, à la même place (components/tryon-cabin.tsx) :
// la barre et sa croix, la glace, le bas, la rangée des modes. En passant de l'un à l'autre, rien ne saute.
// Chargé avec les modes, jamais à l'ouverture de l'app.

/** `frame` : ce que montre la glace, à la taille donnée (`ModeIntro`, une vidéo, des photos). `foot` : ce qu'on peut faire. */
export function ModeScreen({ cabin, frame, foot, children }: { cabin: CabinHandle; frame: (room: Room) => ReactNode; foot: ReactNode; /** Les feuilles du mode. */ children?: ReactNode }) {
  const { width, fontScale } = useWindowDimensions();
  const large = fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM;
  const [viewport, setViewport] = useState(0);
  const [footHeight, setFootHeight] = useState(0);
  const room = cabinRoom(width, viewport, footHeight, large);
  return (
    <View style={styles.screen}>
      <SafeAreaView style={styles.safe} edges={["top", "left", "right", "bottom"]}>
        <CabinBar onClose={cabin.askLeave} />
        <ScrollView contentContainerStyle={styles.page} alwaysBounceVertical={false} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} onLayout={(event) => setViewport(Math.floor(event.nativeEvent.layout.height))}>
          <View style={styles.stage}>{room ? frame(room) : null}</View>
          <View style={[styles.foot, large ? null : styles.footRoom]} onLayout={(event) => setFootHeight(Math.ceil(event.nativeEvent.layout.height))}>
            {foot}
          </View>
        </ScrollView>
        {cabin.row}
      </SafeAreaView>
      {children}
    </View>
  );
}

/** Sous chaque bouton qui envoie des images à Decart, à chaque séance, même l'accord déjà donné (avocat, 30 décembre 2026). */
export function DecartReminder() {
  return (
    <Text style={styles.reminder} testID="rappel-decart">
      {tryonLiveText.reminder}
    </Text>
  );
}

/** La glace éteinte du premier écran : ce que fait le mode. `note` : une phrase de plus, plus petite. */
export function ModeIntro({ room, title, body, note }: { room: Room; title: string; body?: string; note?: string }) {
  return (
    <View style={[styles.frame, { width: room.width, minHeight: room.height }]}>
      <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={wordSafeMaxScale(title, font.display, room.width - 2 * space.lg, "serif")}>
        {title}
      </Text>
      {body ? <Text style={styles.body}>{body}</Text> : null}
      {note ? <Text style={styles.note}>{note}</Text> : null}
    </View>
  );
}

/** La pièce essayée et ce qu'il reste : « 24 restantes », « 21 min 40 s restantes ». `left` : false pendant l'attente. */
export function ModePieceLine({ mode, allowance, piece, left = true }: { mode: NewCabinMode; allowance: TryonAllowance; piece: TryonModeProps["piece"]; left?: boolean }) {
  const large = useWindowDimensions().fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM;
  return <PieceLine piece={piece} left={left ? leftText(mode, allowance) : null} large={large} />;
}

/** Pas dans la formule, ou plus rien jusqu'à la date de retour (modeAccess : « not_included », « none_left ») : ce que fait le
 * mode, où il se trouve, et « Voir les formules » quand il y a mieux à prendre. Ni reproche, ni compte à rebours. */
export function ModeInvitation({ mode, allowance, piece, shop, cabin }: TryonModeProps) {
  const status = useTryonStatus();
  const member = useMembership();
  const { intro, invite } = tryonLiveText;
  const none = modeAccess(allowance) === "none_left";
  // Rien de plus dans une formule plus haute, ou aucune en vente : le bouton ne mènerait nulle part, et « Voir chez … » reste,
  // comme sous une photo sans essai. Un seul bouton principal à la fois.
  const see = formulasForSale(member, status) && higherFormulaGives(mode, allowance, member);
  return (
    <ModeScreen
      cabin={cabin}
      frame={(room) =>
        none ? (
          <ModeIntro room={room} title={noneLeftText(mode, allowance, returnDay(status, member, getActiveLocale()))} />
        ) : (
          <ModeIntro room={room} title={intro[mode].title} body={intro[mode].body} note={invite[mode]} />
        )
      }
      foot={
        <>
          <ModePieceLine mode={mode} allowance={allowance} piece={piece} left={none} />
          {see ? <Button label={invite.see} onPress={cabin.openFormulas} fullWidth testID="voir-les-formules" /> : shop}
        </>
      }
    />
  );
}

const styles = themedStyles(() => ({
  reminder: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.brume, textAlign: "center" },
  screen: { flex: 1, backgroundColor: color.nuit },
  safe: { flex: 1 },
  page: { flexGrow: 1, width: "100%", maxWidth: size.contentMaxWidth, alignSelf: "center" },
  stage: { flexGrow: 1, alignItems: "center", justifyContent: "center" },
  foot: { paddingHorizontal: space.page, paddingTop: space.cell, paddingBottom: space.sm, gap: space.cell },
  footRoom: { minHeight: CABIN_FOOT_MIN },
  frame: {
    alignItems: "center",
    justifyContent: "center",
    padding: space.lg,
    gap: space.md,
    borderRadius: radius.photo,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.nuitFilet,
    backgroundColor: color.nuitCadre,
  },
  title: { maxWidth: 300, fontFamily: serifFont, fontWeight: weight.medium, fontSize: font.display, lineHeight: serifLineHeight.display, letterSpacing: serifDisplayLetterSpacing, color: color.surNuit, textAlign: "center" },
  body: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.brume, textAlign: "center" },
  note: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.brume, textAlign: "center" },
}));
