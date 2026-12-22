import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { FlatList, Platform, Pressable, Text, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { Image } from "expo-image";
import { PRODUCT_MATCH_PHOTOS_MAX } from "@monapp/shared-types";
import { PieceTile } from "@/components/piece-tile";
import { EnlargeableImage, ImageViewer, type ZoomState } from "@/components/image-viewer";
import { fetchProductMatchPhotoFacts } from "@/lib/api";
import type { ShopOffer } from "@monapp/shared-types";
import { track } from "@/lib/analytics";
import { carouselFrameAccessibility, indexFromOffset, stepIndex } from "@/lib/carousel";
import {
  createPhotoAsker,
  firstPosition,
  galleryPages,
  galleryRequestKey,
  galleryShown,
  pageDrawn,
  pageId,
  photoVerdict,
  photosToCheck,
  resolveCurrent,
  sharpHeroCandidate,
  type GalleryPage,
  type GalleryPosition,
  type PhotoFacts,
  type PhotoVerdict,
} from "@/lib/piece-gallery";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { t } from "@/i18n";
import { color, font, radius, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";
import { pressedStyle } from "@/theme/pressed";
import { ChevronIcon } from "@/components/icons";

// Galerie de photos d'une pièce (retours du build 4, demande 7, capture 13) :
// sur la grande image du résultat, un doigt qui balaye vers la gauche montre
// la photo suivante prise sur la page de la boutique, vers la droite la
// précédente, sans quitter l'app. Logique : lib/piece-gallery.ts.
//
// - La liste horizontale native, page par page (comme le carrousel des
//   publications, components/post-carousel.tsx) : aucun geste écrit à la
//   main ; un défilement vertical continue de faire défiler la page.
// - Le zoom tenu (components/image-viewer.tsx, EnlargeableImage) enveloppe
//   la liste : deux doigts zooment la photo EN COURS ; un doigt seul n'est
//   jamais pris par le zoom. Tant que le zoom n'est pas revenu au repos, la
//   liste ne défile plus, et elle se recale sur la photo en cours.
// - Le toucher qui ouvre en grand (iPhone) est posé sur CHAQUE page, sous la
//   liste, jamais autour d'elle (point 71 des retours du build 12) : un
//   glissé montre la photo suivante, un toucher simple ouvre la photo en cours.
// - La première page EST la tuile d'avant (PieceTile « hero », carrée), à la
//   même place dans l'arbre dès le premier rendu : quand la réponse arrive,
//   elle n'est ni rechargée ni recadrée ; seuls les points apparaissent, SOUS
//   l'image, dans leur bande à eux avant « Meilleure proposition »
//   (GALLERY_DOTS_BAND, gardée par l'écran : la hauteur de la carte ne change
//   pas ; rien de la pièce n'est caché).
// - Moins de deux photos, ou la suivante qui ne se charge pas : la grande
//   image d'avant, sans point, sans message. Une photo trop petite, en
//   bannière ou qui ne se charge pas est retirée avec son point.
// - Le téléphone ne charge une photo de la boutique que lorsqu'elle devient
//   visible ou qu'elle est la suivante : une image cachée d'un point la
//   vérifie (taille lue au chargement), puis la tuile la dessine depuis la
//   mémoire des images.
// - VoiceOver : la grande image devient « réglable » (balayer vers le haut ou
//   le bas : photo suivante ou précédente, « Photo 2 sur 5 ») ; le double
//   toucher ouvre la photo en cours en plein écran. Site : flèches « Photo
//   précédente » et « Photo suivante » (clavier compris), le clic ouvre la
//   photo en cours en grand.

/** Site : temps sans défilement après lequel le glissement d'une flèche est fini (le navigateur ne le dit pas). */
const WEB_SLIDE_SETTLE_MS = 120;

/** Retours du build 11 (point 64, capture : les points posés SUR « MEILLEURE PROPOSITION AVEC PRIX ») : la bande des
 * points sous l'image, à eux seuls (16, le jeton space.md, au lieu des 8 d'avant). Le point de 6 y est centré (5 points
 * libres dessus et dessous) ; l'écran pose le texte qui suit sous cette bande (son écart du haut), à toute taille de
 * texte : il ne grandit que vers le bas. */
export const GALLERY_DOTS_BAND = space.md;

// Réponses gardées en mémoire de l'app (jamais sur l'appareil) : une seule demande par pièce, même rechoisie.
// Retours du build 5 : la réponse entière (photos, prix lu, image principale vérifiée par notre serveur).
const askPhotos = createPhotoAsker<PhotoFacts>(fetchProductMatchPhotoFacts);

export function PieceGallery({
  matchId,
  hdUri,
  fallbackUri,
  edgeColor,
  label,
  estimatedWidth,
  onLayout,
  onZoomStateChange,
  onOffer,
  dimmed = false,
  aspectRatio = 1,
}: {
  /** L'identifiant du résultat sur le serveur ; null (proposition non enregistrée) : jamais de demande. */
  matchId: string | null;
  hdUri?: string | null;
  fallbackUri: string;
  edgeColor?: string | null;
  /** Nom de la pièce (VoiceOver, plein écran). */
  label: string;
  /** Largeur attendue de l'image avant sa mesure (la première page est dessinée dès le premier rendu). */
  estimatedWidth: number;
  onLayout?: (event: LayoutChangeEvent) => void;
  /** L'écran bloque son défilement pendant « zooming ». */
  onZoomStateChange: (state: ZoomState) => void;
  /** Retours du build 5 : le prix lu sur la page de la boutique (proposition sans prix), remis à l'écran. */
  onOffer?: (matchId: string, offer: ShopOffer) => void;
  /** Build 11 (point 7a) : grande carte gardée à sa place alors que le filtre choisi ne la retient pas : estompée
   * (jamais pendant un zoom : la photo pincée reste nette). */
  dimmed?: boolean;
  /** Forme du cadre (largeur / hauteur) : le carré d'avant par défaut. Croquis 29 (validé par le fondateur le 16 décembre
   * 2026) : la grande carte des résultats est plafonnée en hauteur (lib/result-hero.ts) ; chaque photo s'y pose entière. */
  aspectRatio?: number;
}) {
  const reduceMotion = useReduceMotion();
  const web = Platform.OS === "web";
  const listRef = useRef<FlatList<GalleryPage>>(null);
  const [width, setWidth] = useState(() => Math.max(1, estimatedWidth));
  const [zoom, setZoom] = useState<ZoomState>("idle");
  const [viewerOpen, setViewerOpen] = useState(false);
  // Photos reçues pour cette pièce (la dernière réponse ; une seconde demande, grande image arrivée, la remplace).
  const [received, setReceived] = useState<{ matchId: string; photos: readonly string[]; sharp: string | null } | null>(null);
  // Ce que le chargement a dit de chaque photo (par adresse, valable pour toute la visite de l'écran).
  const [verdicts, setVerdicts] = useState<ReadonlyMap<string, PhotoVerdict>>(() => new Map());

  const onOfferRef = useRef(onOffer);
  onOfferRef.current = onOffer;
  const pieceKey = matchId ?? fallbackUri;
  const requestKey = galleryRequestKey(matchId, hdUri);
  useEffect(() => {
    if (!requestKey || !matchId) return;
    let active = true;
    void askPhotos(requestKey, matchId).then((facts) => {
      if (!active || !facts) return;
      setReceived({ matchId, photos: facts.photos, sharp: sharpHeroCandidate(facts.image, { hdUri, fallbackUri }) });
      if (facts.offer) onOfferRef.current?.(matchId, facts.offer);
    });
    return () => {
      active = false;
    };
  }, [requestKey, matchId]);

  const photos = matchId && received?.matchId === matchId ? received.photos : [];
  // Retours du build 5 (demande 11) : l'image principale vérifiée par notre serveur devient la grande image, mais
  // seulement une fois chargée sur le téléphone (vérifiée comme les photos, image cachée d'un point) : elle prend alors
  // la place de l'image affichée, une fois (piece-image.ts, HERO_SHARPER_REFRAME). Elle ne charge pas : l'image d'avant
  // reste (l'originale, sinon la vignette) — jamais de case vide.
  const sharp = matchId && received?.matchId === matchId ? received.sharp : null;
  const sharpReady = sharp !== null && verdicts.get(sharp) === "ok";
  const shownHd = sharpReady ? sharp : hdUri;
  const pages = galleryPages({ hdUri: shownHd, fallbackUri }, photos.filter((url) => url !== sharp || sharpReady), verdicts);
  const shown = galleryShown(pages, verdicts);
  const data = shown ? pages : pages.slice(0, 1);
  const count = data.length;

  // La photo en cours : une autre pièce repart de la première.
  const [position, setPosition] = useState<GalleryPosition>(() => firstPosition(pieceKey));
  const live = position.key === pieceKey ? position : firstPosition(pieceKey);
  if (live !== position) setPosition(live);
  const current = resolveCurrent(data, shown, live);
  const currentPage = data[current] ?? data[0]!;
  const viewed = currentPage.kind === "photo" ? { hdUri: null, fallbackUri: currentPage.url } : { hdUri: shownHd, fallbackUri };

  // Défilement natif : la position lue (jamais pendant un geste du membre pour la corriger).
  const offset = useRef(0);
  const dragging = useRef(false);
  const align = (index: number, animated: boolean) => {
    const target = index * width;
    if (Math.abs(offset.current - target) < 1) return;
    offset.current = target;
    listRef.current?.scrollToOffset({ offset: target, animated });
  };
  // Une autre pièce : la liste revient au début, avant d'être peinte.
  useLayoutEffect(() => {
    offset.current = 0;
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [pieceKey]);
  // La photo en cours et la largeur, lues par les recalages différés (fin du glissement de la flèche, site).
  const currentRef = useRef(current);
  currentRef.current = current;
  const widthRef = useRef(width);
  widthRef.current = width;
  /** Recale la liste exactement sur la photo en cours, sans condition (relecture galerie-app tour 1 : une photo
   * retirée pendant le glissement de la flèche laissait le site arrêté entre deux photos). */
  const snap = () => {
    if (dragging.current) return;
    const target = currentRef.current * widthRef.current;
    offset.current = target;
    listRef.current?.scrollToOffset({ offset: target, animated: false });
  };
  // Site : un glissement lancé par une flèche ; le recalage attend qu'il soit fini (plus aucun défilement depuis WEB_SLIDE_SETTLE_MS).
  const sliding = useRef(false);
  const slideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settleAfterSlide = () => {
    if (slideTimer.current) clearTimeout(slideTimer.current);
    slideTimer.current = setTimeout(() => {
      slideTimer.current = null;
      sliding.current = false;
      snap();
    }, WEB_SLIDE_SETTLE_MS);
  };
  useEffect(
    () => () => {
      if (slideTimer.current) clearTimeout(slideTimer.current);
    },
    [],
  );
  // Une photo retirée, la largeur mesurée : la liste se recale sur la photo en cours, toujours (jamais pendant un
  // balayage ; la photo en cours qui change par le défilement lui-même ne recale rien). Site : encore une fois quand le
  // glissement de la flèche est fini (le navigateur, interrompu par le retrait d'une page, ne finit pas sur une page).
  const signature = data.map(pageId).join("\n");
  useEffect(() => {
    snap();
    if (web && sliding.current) settleAfterSlide();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, width]);

  // Une fois par pièce montrée : le membre est passé à une autre photo (aucune propriété).
  const counted = useRef<string | null>(null);
  useEffect(() => {
    if (current > 0 && counted.current !== pieceKey) {
      counted.current = pieceKey;
      track("piece_gallery_swiped");
    }
  }, [current, pieceKey]);

  function choose(index: number) {
    const page = data[index];
    if (!page || index === current) return;
    setPosition({ key: pieceKey, id: pageId(page), index });
  }
  function goTo(index: number) {
    const target = Math.min(Math.max(index, 0), count - 1);
    choose(target);
    currentRef.current = target;
    align(target, !reduceMotion);
    if (web && !reduceMotion) {
      sliding.current = true;
      settleAfterSlide();
    }
  }
  function onScroll(event: NativeSyntheticEvent<NativeScrollEvent>) {
    offset.current = event.nativeEvent.contentOffset.x;
    // Site : le glissement de la flèche continue ; son recalage attend la fin.
    if (web && sliding.current) settleAfterSlide();
    choose(indexFromOffset(offset.current, width, count));
  }
  function onScrollEnd(event: NativeSyntheticEvent<NativeScrollEvent>) {
    dragging.current = false;
    onScroll(event);
  }
  function onDragEnd(event: NativeSyntheticEvent<NativeScrollEvent>) {
    // Doigt levé sans élan : plus de balayage en cours (avec élan, la fin vient de onMomentumScrollEnd).
    if (Math.abs(event.nativeEvent.velocity?.x ?? 0) < 0.01) dragging.current = false;
    onScroll(event);
  }

  const handleZoom = (next: ZoomState) => {
    setZoom(next);
    onZoomStateChange(next);
    // Pincement commencé pendant un balayage, ou zoom revenu : la photo en cours, entière, à sa place.
    align(current, false);
  };

  function handleFrameLayout(event: LayoutChangeEvent) {
    // La largeur exacte (jamais arrondie) : la liste avance d'une largeur de cadre par page.
    const measured = event.nativeEvent.layout.width;
    if (measured > 0 && Math.abs(measured - width) > 0.01) setWidth(measured);
  }

  const toCheck = [...(sharp !== null && !verdicts.has(sharp) ? [sharp] : []), ...photosToCheck(pages, current, verdicts).filter((url) => url !== sharp)];
  const judge = (url: string, verdict: PhotoVerdict) =>
    setVerdicts((previous) => (previous.get(url) === verdict ? previous : new Map(previous).set(url, verdict)));

  const positionText = t.carousel.position(current + 1, count);
  const a11y = shown
    ? {
        ...carouselFrameAccessibility(web, label, positionText),
        ...(web
          ? {}
          : {
              accessibilityValue: { text: positionText },
              accessibilityHint: t.common.imageViewer.openHint,
              accessibilityActions: [{ name: "increment" as const }, { name: "decrement" as const }, { name: "activate" as const }],
              onAccessibilityAction: (event: { nativeEvent: { actionName: string } }) => {
                if (event.nativeEvent.actionName === "increment") goTo(stepIndex(current, 1, count));
                else if (event.nativeEvent.actionName === "decrement") goTo(stepIndex(current, -1, count));
                else setViewerOpen(true);
              },
            }),
      }
    : {};

  return (
    <View style={[styles.wrap, zoom !== "idle" ? styles.lifted : dimmed ? styles.dimmed : null]} onLayout={onLayout} {...a11y} testID="galerie-piece">
      <EnlargeableImage hdUri={viewed.hdUri} fallbackUri={viewed.fallbackUri} label={label} style={styles.zoomFrame} onZoomStateChange={handleZoom}>
        {(press) => (
          <View style={[styles.frame, { aspectRatio }]} onLayout={handleFrameLayout}>
            <FlatList
              ref={listRef}
              data={data}
              horizontal
              pagingEnabled
              // Une seule photo : rien ne bouge (la grande image d'avant). Zoom pas au repos : la liste est bloquée.
              scrollEnabled={shown && zoom === "idle"}
              bounces={shown}
              // L'heure touchée remonte la page des résultats, jamais cette liste (une seule vue « scrollsToTop » par écran).
              scrollsToTop={false}
              showsHorizontalScrollIndicator={false}
              keyExtractor={pageId}
              getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
              initialNumToRender={PRODUCT_MATCH_PHOTOS_MAX}
              extraData={`${current}\n${width}\n${verdicts.size}\n${shownHd ?? ""}\n${edgeColor ?? ""}`}
              onScroll={onScroll}
              onScrollBeginDrag={() => {
                dragging.current = true;
              }}
              onScrollEndDrag={onDragEnd}
              onMomentumScrollEnd={onScrollEnd}
              scrollEventThrottle={32}
              renderItem={({ item, index }) => {
                const page =
                  item.kind === "shown" ? (
                    <PieceTile variant="hero" aspectRatio={aspectRatio} hdUri={shownHd} fallbackUri={fallbackUri} edgeColor={edgeColor} fullResolution />
                  ) : pageDrawn(data, index, current, verdicts) ? (
                    <PieceTile variant="hero" aspectRatio={aspectRatio} hdUri={null} fallbackUri={item.url} fullResolution />
                  ) : (
                    <View style={[styles.waiting, { aspectRatio }]} />
                  );
                // Point 71 : iPhone, le toucher qui ouvre en grand est posé sur la page, SOUS la liste (comme le carrousel des
                // publications) : un glissé le reprend et montre la photo suivante ; un toucher simple ouvre la photo en cours.
                // Site : le clic reste sur l'enveloppe (`press` vaut null).
                return press ? (
                  <Pressable {...press} style={{ width }}>
                    {page}
                  </Pressable>
                ) : (
                  <View style={{ width }}>{page}</View>
                );
              }}
              showsVerticalScrollIndicator={false}
            />
          </View>
        )}
      </EnlargeableImage>
      {shown && zoom === "idle" ? (
        <View style={styles.dots} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {data.map((page, index) => (
            <View key={pageId(page)} style={[styles.dot, index === current ? styles.dotActive : null]} />
          ))}
        </View>
      ) : null}
      {/* Site : des boutons (la souris ne fait pas glisser une liste), atteints au clavier. */}
      {web && shown && current > 0 ? (
        <Pressable onPress={() => goTo(current - 1)} style={({ pressed }) => [styles.arrow, styles.arrowLeft, pressed ? pressedStyle : null]} accessibilityRole="button" accessibilityLabel={t.carousel.previous}>
          <ChevronIcon size={18} direction="left" tint={color.surDisque} strokeWidth={1.7} />
        </Pressable>
      ) : null}
      {web && shown && current < count - 1 ? (
        <Pressable onPress={() => goTo(current + 1)} style={({ pressed }) => [styles.arrow, styles.arrowRight, pressed ? pressedStyle : null]} accessibilityRole="button" accessibilityLabel={t.carousel.next}>
          <ChevronIcon size={18} direction="right" tint={color.surDisque} strokeWidth={1.7} />
        </Pressable>
      ) : null}
      {/* Vérification : la photo en cours et la suivante, chargées dans une image d'un point, invisible. */}
      {toCheck.length > 0 ? (
        <View style={styles.check} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {toCheck.map((url) => (
            <Image
              key={url}
              source={{ uri: url }}
              style={styles.checkImage}
              cachePolicy="memory-disk"
              onLoad={(event) => judge(url, photoVerdict(event.source?.width && event.source?.height ? { width: event.source.width, height: event.source.height } : null))}
              onError={() => judge(url, "refused")}
            />
          ))}
        </View>
      ) : null}
      {/* iPhone avec VoiceOver : le double toucher ouvre la photo en cours en grand. */}
      {viewerOpen ? <ImageViewer hdUri={viewed.hdUri} fallbackUri={viewed.fallbackUri} label={label} onClose={() => setViewerOpen(false)} /> : null}
    </View>
  );
}

const styles = themedStyles(() => ({
  wrap: { width: "100%" },
  // Pendant le zoom, la galerie passe devant le titre et les boutons qui la suivent (comme la tuile seule).
  lifted: { zIndex: 10, overflow: "visible" },
  dimmed: { opacity: 0.5 },
  zoomFrame: { width: "100%" },
  // Le cadre de la liste : carré, comme la tuile (aucun fond ni coin à lui : ceux de chaque tuile).
  frame: { width: "100%", aspectRatio: 1, overflow: "hidden" },
  // Page pas encore dessinée : la forme et le fond de la tuile.
  waiting: { width: "100%", aspectRatio: 1, backgroundColor: color.plinthe, borderRadius: radius.piece, borderCurve: "continuous" },
  // Points SOUS l'image (fiche du lot 9b, décisions 2 et 5 ; relecture galerie-app tour 1) : dans leur bande, entre la
  // tuile et « Meilleure proposition » (point 64 des retours du build 11 : la bande de 8 points les collait au texte ;
  // l'écran pose maintenant le texte sous GALLERY_DOTS_BAND), sans voile, sur le fond de la page ; posés hors du flux :
  // la hauteur de la carte et « Voir chez … » ne bougent pas quand ils paraissent. Acier (texte secondaire, 4,9:1 clair,
  // 7,6:1 sombre) et encre pour la photo en cours.
  dots: { position: "absolute", left: 0, right: 0, top: "100%", height: GALLERY_DOTS_BAND, flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 5 },
  dot: { width: 6, height: 6, borderRadius: radius.full, backgroundColor: color.acier },
  dotActive: { backgroundColor: color.encre },
  // Charte (R31, R23) : le chevron de la famille d'icônes (plus les signes « ‹ » « › » écrits en texte) ; touché, il pâlit.
  arrow: {
    position: "absolute",
    top: "50%",
    marginTop: -22,
    width: 44,
    height: 44,
    borderRadius: radius.full,
    borderWidth: 5,
    borderColor: "transparent",
    backgroundClip: "padding-box",
    backgroundColor: color.disque,
    alignItems: "center",
    justifyContent: "center",
  },
  arrowLeft: { left: space.sm },
  arrowRight: { right: space.sm },
  check: { position: "absolute", left: 0, top: 0, width: 1, height: 1, opacity: 0, overflow: "hidden" },
  checkImage: { width: 1, height: 1 },
}));
