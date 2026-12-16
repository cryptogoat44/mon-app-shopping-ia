import { useEffect, useState } from "react";
import { AccessibilityInfo, Platform, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { color, font, getActiveScheme, lineHeight, radius, space, weight } from "@/theme/tokens";
import { Button } from "@/components/button";
import { t } from "@/i18n";
import { useAuth } from "@/lib/auth-context";
import { updateFriendShelves } from "@/lib/api";
import { friendShelvesNoticeLines, friendShelvesNoticeShort, needsFriendShelvesNotice, noticeAnnouncement, noticeAnswer, noticeAnswerProfilePatch } from "@/lib/friend-shelves";
import { useToast } from "@/lib/toast-context";
import { ErrorMessage } from "@/components/error-message";
import { lienSouligne } from "@/theme/accent";
import { withPressed } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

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
// Version courte (17 décembre 2026, à relire par l'avocat) : la carte remplissait tout l'écran. « En savoir plus » ouvre
// sur place le texte complet, mot pour mot ; les deux boutons restent visibles dans les deux cas.
// `announcedFor` (partagé par toutes les cartes montées : profil, Réglages
// par-dessus) : l'id du membre à qui l'information a déjà été lue à VoiceOver.
let announcedFor: string | null = null;

/** `style` : la marge autour de la carte, seulement quand elle est montrée
 * (cachée, elle ne prend aucune place). */
export function FriendShelvesNotice({ style }: { style?: StyleProp<ViewStyle> } = {}) {
  const { profile, refreshProfile, patchProfile } = useAuth();
  const { showToast } = useToast();
  const [saving, setSaving] = useState<"ok" | "off" | null>(null);
  const [error, setError] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const shown = needsFriendShelvesNotice(profile);
  const memberId = profile?.id ?? null;
  const short = friendShelvesNoticeShort(profile);

  useEffect(() => {
    const next = noticeAnnouncement(announcedFor, shown, memberId);
    announcedFor = next.announcedFor;
    // iOS n'annonce pas le rôle « alert » : on lit l'information à VoiceOver.
    if (next.announce && Platform.OS === "ios") AccessibilityInfo.announceForAccessibility([t.friendShelves.noticeTitle, short.intro, ...short.items, short.outro].join(" "));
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
        {expanded ? (
          friendShelvesNoticeLines(profile).map((line) => (
            <Text key={line} style={styles.text}>
              {line}
            </Text>
          ))
        ) : (
          <>
            <Text style={styles.text}>{short.intro}</Text>
            {short.items.map((item) => (
              <View key={item} style={styles.item}>
                <Text style={styles.text} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  •
                </Text>
                <Text style={[styles.text, styles.itemText]}>{item}</Text>
              </View>
            ))}
            <Text style={styles.text}>{short.outro}</Text>
          </>
        )}
        <Pressable onPress={() => setExpanded(!expanded)} style={withPressed(styles.more)} accessibilityRole="button" accessibilityState={{ expanded }} testID="information-etageres-plus">
          <Text style={styles.moreText}>{expanded ? t.friendShelves.noticeLess : t.friendShelves.noticeMore}</Text>
        </Pressable>
        {error ? <ErrorMessage>{t.friendShelves.settingError}</ErrorMessage> : null}
        <View style={styles.buttons}>
          <Button
            variant="secondary"
            label={t.friendShelves.noticeOff}
            onPress={() => void answer("off")}
            loading={saving === "off"}
            disabled={saving !== null}
            testID="information-etageres-eteindre"
            style={styles.button}
          />
          <Button
            label={t.friendShelves.noticeOk}
            onPress={() => void answer("ok")}
            loading={saving === "ok"}
            disabled={saving !== null}
            testID="information-etageres-compris"
            style={styles.button}
          />
        </View>
      </View>
    </View>
  );
}

// La marge autour de la carte vient de `style` (profil, Réglages) : la carte elle-même n'en a pas.
const styles = themedStyles(() => ({
  // Le groupe des Réglages (croquis 28, components/settings-rows.tsx) : la surface, coins de 12 (radius.card), filet
  // très fin en thème clair seulement.
  card: {
    backgroundColor: color.surface,
    borderRadius: radius.card,
    borderCurve: "continuous",
    borderWidth: getActiveScheme() === "light" ? StyleSheet.hairlineWidth : 0,
    borderColor: color.filet,
    paddingHorizontal: space.md,
    paddingVertical: space.md,
    gap: space.sm,
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
  },
  title: { fontSize: font.body, lineHeight: lineHeight.body, fontWeight: weight.semibold, color: color.encre },
  text: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  item: { flexDirection: "row", gap: space.sm },
  itemText: { flex: 1 },
  // « En savoir plus » : un lien seul sur sa ligne, dans une zone de 44 points.
  more: { minHeight: 44, alignSelf: "flex-start", justifyContent: "center", marginVertical: -space.xs },
  moreText: { ...lienSouligne, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.vert, alignSelf: "flex-start" },
  buttons: { flexDirection: "row", gap: space.sm, marginTop: space.xs },
  // Deux moitiés égales ; un libellé agrandi passe à la ligne dans son bouton (R20).
  button: { flex: 1 },
}));
