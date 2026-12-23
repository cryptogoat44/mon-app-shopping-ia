// « Entourez la pièce » (mission « liens vidéo ») : la recherche est associée
// à une vidéo TikTok ou Instagram (lecteur, ou lien en attente) ; une croix
// l'en détache (le spot ne sera pas noté, le lien en attente est oublié).
// Dessous, une phrase dit ce que l'association fait (revue de sécurité) : les
// pièces trouvées seront ajoutées, sans le nom de la personne, aux pièces
// repérées de cette vidéo, que d'autres membres peuvent voir.
// Lot 4b : l'instant pris dans le lecteur suit le libellé (« · 0:07 »,
// secondes entières) ; sans instant, le libellé d'avant.
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { color, font, lineHeight, radius, space, weight } from "@/theme/tokens";
import { t } from "@/i18n";
import { CloseIcon, LinkIcon } from "@/components/icons";
import { Sheet } from "@/components/sheet";
import { withPressed } from "@/theme/pressed";
import { formatPlayerTime } from "@/lib/player-state";
import { detachVideoFromDraft, draftVideo } from "@/lib/video-context";
import type { DraftVideoContext } from "@/lib/spot-draft";
import { themedStyles } from "@/theme/themed-styles";

/** `label` (lecteur de Spotto, lot « photos ») : le texte à la place de « Associée à la vidéo … » quand la recherche
 * part d'une photo (« Associée aux photos Instagram · 3 / 8 ») ; sans lui, rien ne change.
 * `preview` (lecteur de Spotto, build 7) : la pastille montrée pendant que l'image du moment est prise, avant que son
 * brouillon existe — même texte, même place ; la croix attend le brouillon (inactive). Sans elle : le brouillon.
 * `plain` (version 6, « Entourez la pièce ») : une ligne posée sur la page, sans cadre ; ce que l'association fait est dit,
 * mot pour mot, derrière « En savoir plus ». L'écran du lecteur garde sa pastille et sa phrase. */
export function VideoContextLabel({ preview, label: override, plain = false }: { preview?: DraftVideoContext; label?: string; plain?: boolean } = {}) {
  const [video, setVideo] = useState(() => preview ?? draftVideo());
  const [explained, setExplained] = useState(false);
  if (!video) return null;
  const name = t.spotter.platformName[video.platform];
  const base = video.creatorHandle ? t.videoLink.attached(video.creatorHandle) : t.videoLink.attachedPlatform(name);
  const moment = video.momentSeconds !== null && video.momentSeconds !== undefined ? formatPlayerTime(video.momentSeconds) : null;
  const label = moment === null ? base : plain ? t.videoLink.attachedAt(base, moment) : `${base} · ${moment}`;
  return (
    <View style={[styles.block, plain ? styles.blockPlain : null]}>
      <View style={[styles.row, plain ? styles.rowPlain : null]}>
        {plain ? null : <LinkIcon size={14} tint={color.acier} />}
        <Text style={styles.label} numberOfLines={plain ? undefined : 1}>
          {override ?? label}
        </Text>
        {plain ? (
          <Pressable onPress={() => setExplained(true)} hitSlop={MORE_SLOP} style={withPressed(styles.more)} accessibilityRole="button" testID="video-associee-plus">
            <Text style={styles.moreLabel}>{t.common.learnMore}</Text>
          </Pressable>
        ) : null}
        <Pressable
          onPress={() => {
            setVideo(null);
            void detachVideoFromDraft();
          }}
          hitSlop={plain ? CROSS_SLOP : 12}
          disabled={preview !== undefined}
          style={withPressed(plain ? styles.crossPlain : styles.cross)}
          accessibilityRole="button"
          accessibilityLabel={t.videoLink.detach}
        >
          {/* Charte (R31, R23) : la croix de la famille d'icônes (plus le signe « × » écrit en texte) ; touchée, elle pâlit. */}
          <CloseIcon size={14} tint={color.acier} />
        </Pressable>
      </View>
      {/* Photos (lot « photos ») : « …de cette publication », jamais « vidéo ». */}
      {plain ? null : <Text style={styles.note}>{override !== undefined ? t.player.photos.sharedAnonymously : <>{t.videoLink.sharedAnonymously}</>}</Text>}
      {explained ? (
        <Sheet visible onClose={() => setExplained(false)} title={base} testID="video-associee-feuille">
          <Text style={styles.explanation}>{t.videoLink.sharedAnonymously}</Text>
        </Sheet>
      ) : null}
    </View>
  );
}

/** « En savoir plus » : 44 de haut au doigt. */
const MORE_SLOP = { top: 6, bottom: 6, left: space.xs, right: space.xs };
/** La croix de 14 sur la page : 44 × 44 au doigt. */
const CROSS_SLOP = { top: 6, bottom: 6, left: 15, right: 15 };

const styles = themedStyles(() => ({
  // Sous la photo, avant le champ et le bouton (lot « fidélité aux maquettes ») : sans marge du bas.
  block: { marginBottom: 0, gap: space.xs },
  blockPlain: { gap: 0 },
  rowPlain: { alignSelf: "stretch", borderWidth: 0, borderRadius: 0, paddingLeft: 0, paddingRight: 0 },
  more: { minHeight: 32, justifyContent: "center" },
  moreLabel: { fontSize: font.caption, lineHeight: lineHeight.caption, fontWeight: weight.semibold, color: color.encre },
  explanation: { paddingHorizontal: space.page, paddingBottom: space.lg, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  note: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    alignSelf: "flex-start",
    borderWidth: 1,
    borderColor: color.filet,
    borderRadius: radius.full,
    paddingLeft: space.md,
    paddingRight: space.xs,
    minHeight: 32,
    maxWidth: "100%",
  },
  label: { fontSize: font.caption, color: color.encre, flexShrink: 1 },
  // Sur la marge de la page ; le doigt a toute sa place autour.
  crossPlain: { minHeight: 32, marginLeft: "auto", marginRight: -1, justifyContent: "center" },
  cross: { minWidth: 32, minHeight: 32, alignItems: "center", justifyContent: "center" },
}));
