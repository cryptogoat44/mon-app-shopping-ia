// Build 9, lot « TikTok officiel » : le cadre de l'écran du lecteur officiel (components/official-spot.tsx), frère de
// components/media-stage.tsx. Le lecteur officiel de TikTok (vue web, components/embedded-player.tsx) à la place de la
// vidéo du téléphone ; par-dessus, nos couches seulement :
// - l'image posée : la photo du lecteur en pause, prise sur le téléphone (lib/player-capture.ts), posée exactement à
//   sa place et à sa taille ; c'est sur elle qu'on entoure, elle qu'on agrandit ×2 (components/zoom-trace.tsx), elle
//   qui rétrécit quand la zone est choisie. La vue web n'est JAMAIS redimensionnée (le lecteur se remettrait en page) :
//   elle reste montée à sa taille, en pause, et devient transparente une fois la pièce entourée. Seule exception, sous
//   le voile : un lien de vidéo qui se révèle être des photos prend le cadre des photos avant d'être montré ;
// - en lecture, une surface « toucher = pause » ; à l'ouverture, l'attente (MediaPreparing) sur le cadre ;
// - la consigne « Entourez la pièce avec votre doigt » (en pause, par la couche de tracé) ; la pastille du zoom.
// Le doigt n'atteint jamais la vue web tant que nos couches sont là ; VoiceOver non plus (hiddenFromAccessibility) :
// il activerait les boutons de TikTok sans passer par notre écran. Seule exception : après un refus de lecture
// automatique (3002), nos couches se retirent pour que le doigt touche le bouton Lecture de TikTok (`layersShown`).
// Les marques de TikTok (logo, colonne, en-tête) ne sont jamais recouvertes en permanence : l'image posée les montre
// telles quelles, la consigne est en bas au centre, la pastille du zoom en haut au centre, et seulement à ×2.
// Instagram (variante A, lot « branchement ») : le même cadre ; l'en-tête d'Instagram est dans la vue web, et l'image
// posée est la photo du cadre ENTIER (en-tête compris), comme pour TikTok (logo et colonne compris) : elle rétrécit
// tout entière quand la zone est choisie. `headerHeight` reste à 0 ; les scripts des cadres (pilote d'Instagram,
// canevas) et le canal du canevas passent à la vue web. La carte d'Instagram telle quelle (script coupé ou en échec)
// défile dans le cadre (`scrollable`).
// « Une autre pièce de cette vidéo » : la copie du moment spotté est posée avant que le lecteur soit prêt ; le voile
// ne la cache pas, et l'on peut déjà entourer dessus.
// Build 10, Instagram (`badge`) : l'élément montré prend tout le cadre, bandes sombres (lib/instagram-frame-script.ts,
// « fullFrame ») ; l'en-tête d'Instagram n'est plus montré dans la vue web (sur l'iPhone, son texte ne paraissait pas).
// L'app dessine elle-même, en haut à gauche du cadre, le logo d'Instagram (son glyphe, en blanc) suivi du compte, comme
// TikTok montre son en-tête (demande du fondateur du 13 décembre 2026 : « on ne voit clairement que c'est Instagram, il
// n'y a pas le logo ») : jamais sur l'image agrandie, ni une fois la pièce entourée, et jamais dans l'image cherchée.
// Build 11 (croquis 20, « Instagram mêlé en plein cadre », validé par le fondateur le 15 décembre 2026) : le logo et le
// compte sont posés SUR l'image, dans une pastille sombre translucide (lisible sur une image claire comme sombre).
// Build 10, pause tenue d'une vidéo TikTok (`heldVisual`) : la vue figée posée sur le lecteur par le téléphone EST
// l'image de la pause (le lecteur tel qu'il jouait : rien ne bouge). L'image posée, elle, est la page de TikTok en
// pause (image de la vidéo grossie de 5 %, en-tête du créateur, bande du bas) : la montrer à ×1 faisait « changer le
// cadre ». Elle reste donc cachée à ×1 et ne se montre qu'agrandie (components/zoom-trace.tsx) ou quand elle couvre
// le lecteur : pièce entourée (elle rétrécit) et retour à la pleine hauteur.
import { useEffect, useRef, useState, type RefObject } from "react";
import { Animated, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import Svg, { Circle, Rect } from "react-native-svg";
import type { WebView } from "react-native-webview";
import { color, font, radius } from "@/theme/tokens";
import { duration, easing } from "@/theme/motion";
import { t } from "@/i18n";
import type { Size } from "@/lib/crop-geometry";
import type { PieceZone } from "@/lib/piece-trace";
import { accountTag } from "@/lib/official-layout";
import { formatPlayerTime, type HostMessage } from "@/lib/player-state";
import { traceActive, type ViewerPhase } from "@/lib/viewer-state";
import { EmbeddedPlayer } from "@/components/embedded-player";
import { MediaPreparing } from "@/components/media-preparing";
import { ZoomTrace } from "@/components/zoom-trace";
import { usePressAtOnce } from "@/lib/use-press-at-once";
import { themedStyles } from "@/theme/themed-styles";

/** Le fondu de l'attente quand le lecteur prêt la remplace (le fondu court commun, theme/motion.ts). */
const REVEAL_MS = duration.quick;

export interface OfficialStageProps {
  /** Le cadre à l'ouverture : la taille de la vue web, qui ne change jamais. */
  frame: Size;
  /** La hauteur montrée (elle glisse quand la zone est choisie). */
  height: number;
  /** Instagram (lot suivant) : la hauteur de son en-tête, comptée dans le cadre ; 0 pour TikTok. */
  headerHeight?: number;
  /** La vue web du lecteur officiel. */
  html: string;
  baseUrl: string;
  /** Change à chaque rechargement de la page (une nouvelle vue web). */
  generation: number;
  webRef: RefObject<WebView | null>;
  frameRef: RefObject<View | null>;
  /** Les scripts des cadres (pilote d'Instagram, canevas de l'image posée : lib/player-canvas.ts). */
  frameScript?: string;
  frameScriptAtStart?: boolean;
  /** TikTok seulement : le son sort de la vidéo elle-même (lib/tiktok-sound-script.ts). */
  startScript?: string;
  /** Le canal du canevas (lib/player-canvas.ts), seulement si la vue web porte son script. */
  captureChannel?: { receive(raw: string): boolean };
  /** La carte d'Instagram telle quelle défile dans le cadre (ses propres commandes). */
  scrollable?: boolean;
  onMessage: (message: HostMessage) => void;
  onLeave: () => void;
  onLoadFailure: () => void;
  onCrash: () => void;
  phase: ViewerPhase;
  zone: PieceZone | null;
  /** Le voile est levé (le lecteur est prêt). */
  revealed: boolean;
  /** Nos couches couvrent le lecteur (faux quand le doigt doit toucher la page : 3002, refus de lecture d'Instagram,
   * carte d'Instagram telle quelle). */
  layersShown: boolean;
  /** On peut entourer : l'image montrée est confirmée (Instagram : saut suivi), ou une image est posée. */
  traceAllowed?: boolean;
  /** L'image posée (fichier du téléphone), ou null tant qu'elle n'est pas prise. */
  posed: { uri: string } | null;
  /** Build 10, Instagram : le compte (null : inconnu), écrit par l'app en haut du cadre derrière le logo d'Instagram. */
  badge?: { account: string | null } | null;
  /** Build 10 : la vue figée du lecteur est l'image de la pause ; l'image posée reste cachée à ×1. */
  heldVisual?: boolean;
  /** Build 10 : une zone tracée sur la vue figée → la même zone dans l'image posée. */
  restZone?: (zone: PieceZone) => PieceZone;
  preparingSince: number;
  preparingKind: "video" | "photos";
  /** L'instant montré (VoiceOver : « Vidéo, en pause à 0:03 »). */
  currentTime: number;
  isPhoto: boolean;
  scrubbing: boolean;
  zoomEnabled: boolean;
  zoomResetKey: number;
  onZone: (zone: PieceZone) => void;
  /** Un toucher simple en pause (à ×1) : la vidéo repart (rien pour une photo). */
  onTapPaused: () => void;
  /** Un toucher en lecture : pause. */
  onTapPlaying: () => void;
  onDragChange: (dragging: boolean) => void;
  onZoom: (gesture: "double_tap" | "pinch") => void;
  /** Retours du fondateur sur le build 11 (point 28) : la consigne posée sur le cadre à la place de « Entourez la pièce
   * avec votre doigt » (« Glissez la barre, puis entourez la pièce » après « Autre moment ») ; une seule à la fois. */
  instruction?: string;
}

/** Le glyphe d'Instagram (le carré arrondi, l'objectif et le point), en blanc, comme le permettent les ressources de la
 * marque pour désigner un contenu d'Instagram. Décoratif : le compte et « Instagram » sont dits sous le cadre. */
const GLYPH = 18;
function InstagramGlyph() {
  // Sur la pastille sombre (build 11) : lisible sur toute image, sans ombre.
  return (
    <View style={styles.glyph}>
      <Svg width={GLYPH} height={GLYPH} viewBox="0 0 24 24" accessible={false}>
        <Rect x={2.25} y={2.25} width={19.5} height={19.5} rx={5.5} fill="none" stroke={color.surNuit} strokeWidth={2} />
        <Circle cx={12} cy={12} r={4.4} fill="none" stroke={color.surNuit} strokeWidth={2} />
        <Circle cx={17.45} cy={6.55} r={1.25} fill={color.surNuit} />
      </Svg>
    </View>
  );
}

export function OfficialStage(p: OfficialStageProps) {
  const tapPlaying = usePressAtOnce(() => p.onTapPlaying());
  const header = Math.max(0, p.headerHeight ?? 0);
  // La copie du moment spotté, posée avant que le lecteur soit prêt, n'est pas cachée par le voile.
  const unveiled = p.revealed || p.posed !== null;
  const veil = useRef(new Animated.Value(unveiled ? 0 : 1)).current;
  const [veilShown, setVeilShown] = useState(!unveiled);
  useEffect(() => {
    if (!unveiled) {
      // Rechargement (3001, arrêt de la vue web) : l'attente revient à sa place.
      veil.stopAnimation();
      veil.setValue(1);
      setVeilShown(true);
      return;
    }
    Animated.timing(veil, { toValue: 0, duration: REVEAL_MS, easing: easing.standard, useNativeDriver: Platform.OS !== "web" }).start(({ finished }) => finished && setVeilShown(false));
  }, [unveiled, veil]);

  const playing = p.phase === "playing";
  const circled = p.phase === "circled";
  const shownHeight = Math.min(p.height, p.frame.height);
  const heldVisual = p.heldVisual === true;
  // L'image posée couvre le lecteur : la pièce entourée (elle rétrécit) ; pause tenue : aussi le retour à la pleine
  // hauteur (au point près : la hauteur qui glisse est arrondie).
  const covering = p.posed !== null && (circled || (heldVisual && shownHeight < p.frame.height - 1));
  // Sous la vue web : la place exacte du cadre (rien ne saute quand nos couches se retirent ou reviennent).
  return (
    <View style={[styles.stage, { height: shownHeight }]}>
      {/* Le lecteur officiel, à sa taille, jamais redimensionné ; transparent une fois la pièce entourée (l'image posée,
          identique, rétrécit à sa place). Il ne reçoit le doigt que pendant le repli 3002. */}
      <View pointerEvents={p.layersShown ? "none" : "box-none"} style={[StyleSheet.absoluteFill, styles.center]}>
        <View style={[styles.clip, { width: p.frame.width, height: shownHeight, opacity: covering ? 0 : 1 }]}>
          <EmbeddedPlayer
            key={p.generation}
            html={p.html}
            baseUrl={p.baseUrl}
            width={p.frame.width}
            height={p.frame.height}
            scrollable={p.scrollable === true}
            webRef={p.webRef}
            frameRef={p.frameRef}
            frameScript={p.frameScript}
            frameScriptAtStart={p.frameScriptAtStart}
            startScript={p.startScript}
            captureChannel={p.captureChannel}
            onMessage={p.onMessage}
            onLeave={p.onLeave}
            onLoadFailure={p.onLoadFailure}
            onCrash={p.onCrash}
            hiddenFromAccessibility={p.layersShown}
          />
        </View>
      </View>
      {p.layersShown ? (
        <View style={header > 0 ? { paddingTop: header } : null}>
          <ZoomTrace
            frame={{ width: p.frame.width, height: p.frame.height - header }}
            height={shownHeight - header}
            zone={p.zone}
            active={traceActive(p.phase) && unveiled && !p.scrubbing && p.traceAllowed !== false}
            zoomEnabled={p.zoomEnabled}
            resetKey={p.zoomResetKey}
            onZone={p.onZone}
            onTap={p.onTapPaused}
            // Une vidéo en pause : un toucher la relance aussitôt (sans attendre un second toucher).
            tapAtOnce={!p.isPhoto}
            onDragChange={p.onDragChange}
            onZoom={p.onZoom}
            instruction={p.instruction}
            // Une photo : l'image « Zone analysée » et l'aide pour entourer ; une vidéo : un bouton qui la relance.
            accessibilityRole={p.isPhoto ? undefined : "button"}
            accessibilityLabel={p.isPhoto ? undefined : t.player.native.pausedAt(formatPlayerTime(p.currentTime))}
            accessibilityHint={p.isPhoto ? undefined : circled ? t.player.native.resumeClearsHint : t.player.native.playHint}
            image={p.posed?.uri ?? null}
            zoomed={p.posed ? <Image source={{ uri: p.posed.uri }} style={StyleSheet.absoluteFill} contentFit="fill" cachePolicy="none" accessible={false} /> : null}
            restHidden={heldVisual && !covering}
            restZone={p.restZone}
            restOverlay={
              p.badge && !circled && shownHeight >= p.frame.height - 1 ? (
                <View pointerEvents="none" style={styles.badge} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  <InstagramGlyph />
                  {p.badge.account ? (
                    <Text style={styles.badgeText} numberOfLines={1} maxFontSizeMultiplier={1.4}>
                      {accountTag(p.badge.account)}
                    </Text>
                  ) : null}
                </View>
              ) : null
            }
          >
            {playing ? (
              <Pressable
                style={StyleSheet.absoluteFill}
                // La pause dès que le doigt se pose (retour du fondateur : « encore de la latence »).
                onPressIn={tapPlaying.onPressIn}
                onPressOut={tapPlaying.onPressOut}
                onPress={tapPlaying.onPress}
                accessibilityRole="button"
                accessibilityLabel={t.player.native.videoPlaying}
                accessibilityHint={t.player.native.pauseHint}
              />
            ) : null}
          </ZoomTrace>
        </View>
      ) : null}
      {veilShown ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
          <Animated.View style={{ opacity: veil }}>
            <MediaPreparing key={p.preparingSince} kind={p.preparingKind} progress={null} since={p.preparingSince} width={p.frame.width} height={p.frame.height} />
          </Animated.View>
        </View>
      ) : null}
    </View>
  );
}

const styles = themedStyles(() => ({
  stage: { width: "100%" },
  center: { alignItems: "center" },
  clip: { overflow: "hidden", borderRadius: radius.piece, borderCurve: "continuous" },
  // Build 11 (croquis 20) : une pastille sombre translucide posée sur l'image, en haut à gauche (14 pt des bords), le
  // logo puis le compte ; jamais plus large que les trois quarts du cadre (le compte se coupe).
  badge: {
    position: "absolute",
    top: 14,
    left: 14,
    maxWidth: "75%",
    minHeight: 32,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingLeft: 8,
    paddingRight: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
    borderCurve: "continuous",
    backgroundColor: color.voileImage,
  },
  glyph: { width: GLYPH, height: GLYPH },
  // Charte (R21) : 15 pt, le jeton `secondary` (avant écrit `font.caption + 2`, la même taille).
  badgeText: { flexShrink: 1, fontSize: font.secondary, fontWeight: "600", color: color.surNuit },
}));
