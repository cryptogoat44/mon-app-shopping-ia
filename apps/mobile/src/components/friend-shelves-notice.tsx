import { useEffect, useState } from "react";
import { AccessibilityInfo, Platform, Text, useWindowDimensions, View, type StyleProp, type ViewStyle } from "react-native";
import { color, font, lineHeight, space, weight } from "@/theme/tokens";
import { Button } from "@/components/button";
import { t } from "@/i18n";
import { useAuth } from "@/lib/auth-context";
import { updateFriendShelves } from "@/lib/api";
import { friendShelvesNoticeLines, friendShelvesNoticeShort, needsFriendShelvesNotice, noticeAnnouncement, noticeAnswer, noticeAnswerProfilePatch } from "@/lib/friend-shelves";
import { useToast } from "@/lib/toast-context";
import { ErrorMessage } from "@/components/error-message";
import { themedStyles } from "@/theme/themed-styles";
import { ACCESSIBILITY_TEXT_SCALE_FROM, buttonLabelMaxScale, buttonRowStacked, smallestCap } from "@/lib/text-fit";

// Étagères des amis, refonte (décision 3 du fondateur) : « un membre est
// prévenu avant d'être vu ». Les deux réglages sont allumés par défaut, mais
// le serveur n'ouvre les étagères d'un membre à ses amis qu'après sa réponse
// à cette information (la date est notée par ce seul geste). Montrée en tête
// de son propre profil (iPhone et site) et dans Réglages, tant qu'il n'a pas
// répondu ; jamais une fois répondu. Ce n'est pas un consentement (aucune
// case à cocher) : une information, avec le moyen de refuser tout de suite.
// - « Compris » : les étagères s'ouvrent (réglages inchangés).
// - « Éteindre » : les deux réglages sont éteints, puis la date est notée.
// Elle ne bloque rien : sans réponse, l'app marche et les étagères restent
// fermées. VoiceOver l'annonce une fois à son apparition (pas à chaque
// montage : le profil la remonte à chaque onglet, Réglages en ajoute une).
// Raccord avec la nouvelle interface : une carte comme celles de Réglages
// (fond `surface`, coins doux, filet très fin en thème clair seulement), les
// boutons de toujours (« Éteindre » encadré, « Compris » plein).
// Charte d'homogénéité (16 décembre 2026, règle R9) : les deux boutons communs (components/button.tsx), côte à côte, à
// parts égales : « Éteindre » secondaire, « Compris » principal ; celui qui part tourne sur place (même largeur), et
// les deux restent intouchables pendant l'envoi. La carte : le groupe des Réglages (croquis 28, coins de 12).
// Recette dans le simulateur (retours du fondateur sur le build 11, point 37, 17 décembre 2026) : la carte occupait
// tout l'écran du profil à la première visite. Elle est compacte : le titre, UNE phrase (ce qui sera montré, selon les
// réglages allumés), « En savoir plus » qui ouvre sur place le texte complet (rien n'est retiré de l'information), puis
// les deux boutons, comme avant. VoiceOver entend toujours le texte complet à l'apparition de la carte.
// `announcedFor` (partagé par toutes les cartes montées : profil, Réglages
// par-dessus) : l'id du membre à qui l'information a déjà été lue à VoiceOver.
let announcedFor: string | null = null;

/** Recette du lot 8 au simulateur (point 75 : « Désac / tiver » au très grand texte) : la largeur des deux boutons,
 * calculée (jamais mesurée) : à 20 points des bords de l'écran, 640 au plus. */
export function noticeButtonsWidth(windowWidth: number): number {
  return Math.min(windowWidth - 2 * space.page, 640);
}

/** `ground="block"` : dans un bloc des Réglages, dont `style` donne le fond, l'arrondi et la marge de 16.
 * `style` : la marge autour de la carte, seulement quand elle est montrée
 * (cachée, elle ne prend aucune place). */
export function FriendShelvesNotice({ style, ground = "page" }: { style?: StyleProp<ViewStyle>; ground?: "page" | "block" } = {}) {
  const { profile, refreshProfile, patchProfile } = useAuth();
  const { showToast } = useToast();
  const [saving, setSaving] = useState<"ok" | "off" | null>(null);
  const [error, setError] = useState(false);
  // Point 37 : le texte complet, ouvert sur place par « En savoir plus » (fermé à chaque apparition de la carte).
  const [detailsOpen, setDetailsOpen] = useState(false);
  const shown = needsFriendShelvesNotice(profile);
  const memberId = profile?.id ?? null;
  const lines = friendShelvesNoticeLines(profile);
  // Point 75 : côte à côte tant que chaque mot des deux libellés tient dans sa moitié, à la taille du texte de
  // l'appareil ; sinon l'un sous l'autre, chacun sur toute la largeur (lib/text-fit.ts, buttonRowStacked). Le libellé
  // ne grandit que tant que ses mots tiennent dans son bouton. À la taille normale, rien ne change.
  const { width: windowWidth, fontScale } = useWindowDimensions();
  // Jamais « modifier. » seul sur la dernière ligne (sauf aux tailles d'accessibilité, où les deux mots n'y tiendraient plus).
  const short = fontScale < ACCESSIBILITY_TEXT_SCALE_FROM ? friendShelvesNoticeShort(profile).replace(/ (\S+)$/, "\u00a0$1") : friendShelvesNoticeShort(profile);
  const buttonsWidth = noticeButtonsWidth(windowWidth) - (ground === "block" ? 2 * space.md : 0);
  const stacked = buttonRowStacked([{ label: t.friendShelves.noticeOff }, { label: t.friendShelves.noticeOk }], buttonsWidth, fontScale);
  const buttonWidth = stacked ? buttonsWidth : (buttonsWidth - space.sm) / 2;
  // Recette du lot 9 (plus grande taille du texte, l'un sous l'autre : « OK » bien plus grand que « Désactiver ») : les
  // deux libellés à la même taille, le plus petit des deux plafonds. À la taille normale, rien ne change.
  const labelCap = smallestCap(buttonLabelMaxScale(t.friendShelves.noticeOff, buttonWidth), buttonLabelMaxScale(t.friendShelves.noticeOk, buttonWidth));

  useEffect(() => {
    const next = noticeAnnouncement(announcedFor, shown, memberId);
    announcedFor = next.announcedFor;
    // iOS n'annonce pas le rôle « alert » : on lit l'information à VoiceOver.
    if (next.announce && Platform.OS === "ios") AccessibilityInfo.announceForAccessibility([t.friendShelves.noticeTitle, ...lines].join(" "));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, memberId]);

  if (!shown) return null;

  async function answer(choice: "ok" | "off") {
    if (saving) return;
    setSaving(choice);
    setError(false);
    try {
      await updateFriendShelves(noticeAnswer(choice));
      // Réponse enregistrée : appliquée tout de suite au profil affiché (la
      // carte se cache, les phrases « privé » restent vraies), même si le
      // rechargement qui suit échoue.
      if (memberId) patchProfile(memberId, noticeAnswerProfilePatch(choice));
      await refreshProfile();
      showToast(choice === "ok" ? t.friendShelves.noticeOkDone : t.friendShelves.noticeOffDone);
    } catch {
      setError(true);
    } finally {
      setSaving(null);
    }
  }

  return (
    <View style={style}>
      <View style={styles.card} testID="information-etageres-amis">
        <Text style={styles.title} accessibilityRole="alert">
          {t.friendShelves.noticeTitle}
        </Text>
        {detailsOpen ? (
          lines.map((line) => (
            <Text key={line} style={styles.text}>
              {line}
            </Text>
          ))
        ) : (
          <Text style={styles.text}>{short}</Text>
        )}
        <Button
          variant="tertiary"
          label={detailsOpen ? t.friendShelves.noticeLess : t.friendShelves.noticeMore}
          onPress={() => setDetailsOpen((open) => !open)}
          expanded={detailsOpen}
          testID="information-etageres-details"
          style={styles.more}
        />
        {error ? <ErrorMessage>{t.friendShelves.settingError}</ErrorMessage> : null}
        <View style={stacked ? styles.buttonsStacked : styles.buttons}>
          <Button
            variant="secondary"
            ground={ground}
            label={t.friendShelves.noticeOff}
            onPress={() => void answer("off")}
            loading={saving === "off"}
            disabled={saving !== null}
            testID="information-etageres-eteindre"
            style={stacked ? null : styles.button}
            maxFontSizeMultiplier={labelCap}
          />
          <Button
            label={t.friendShelves.noticeOk}
            onPress={() => void answer("ok")}
            loading={saving === "ok"}
            disabled={saving !== null}
            testID="information-etageres-compris"
            style={stacked ? null : styles.button}
            maxFontSizeMultiplier={labelCap}
          />
        </View>
      </View>
    </View>
  );
}

// La marge autour vient de `style` : l'information elle-même n'en a pas.
const styles = themedStyles(() => ({
  // Version 6 : plus de carte ni de filet, l'information est posée sur la page.
  card: { gap: space.xs, width: "100%", maxWidth: 640, alignSelf: "center" },
  title: { fontSize: font.body, lineHeight: lineHeight.body, fontWeight: weight.semibold, color: color.encre },
  text: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  // « En savoir plus » : le lien d'action commun (R9), son texte aligné sur celui de la carte ; sa zone de 44 pt
  // déborde sur l'air autour au lieu d'en ajouter.
  more: { alignSelf: "flex-start", marginLeft: -space.sm, marginVertical: -space.sm },
  buttons: { flexDirection: "row", gap: space.sm, marginTop: space.sm },
  // Point 75 : l'un sous l'autre, chacun sur toute la largeur de la carte, dans le même ordre.
  buttonsStacked: { gap: space.sm, marginTop: space.sm },
  // Deux moitiés égales ; un libellé agrandi passe à la ligne dans son bouton (R20).
  button: { flex: 1 },
}));
