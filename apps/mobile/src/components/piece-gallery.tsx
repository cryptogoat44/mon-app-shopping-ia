import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Animated, FlatList, LayoutAnimation, Platform, Pressable, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { Image } from "expo-image";
import { PRODUCT_MATCH_PHOTOS_MAX } from "@monapp/shared-types";
import { HeroHollow, HeroPhoto } from "@/components/hero-photo";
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
import { DOT, heroSingle, type HeroPlace } from "@/lib/seen-pair";
import { edgeBackground, twoStepSources } from "@/lib/piece-image";
import type { Size } from "@/lib/crop-geometry";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { t } from "@/i18n";
import { duration } from "@/theme/motion";
import { color, radius, space } from "@/theme/tokens";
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
// - Version 6 : trois places (lib/seen-pair.ts, HeroPlace). Dans la moitié
//   droite de la paire, page par page ; calée à gauche, la suivante dépasse à
//   droite (elle dit qu'on peut glisser) ; seule, sa place prend sa forme,
//   sans cadre autour. Les points vont dans la ligne sous la photo, que
//   l'écran compose (`footer`).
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

/** Le vide entre deux photos quand la suivante dépasse. */
const PEEK_GAP = space.sm;

// Réponses gardées en mémoire de l'app (jamais sur l'appareil) : une seule demande par pièce, même rechoisie.
// Retours du build 5 : la réponse entière (photos, prix lu, image principale vérifiée par notre serveur).
const askPhotos = createPhotoAsker<PhotoFacts>(fetchProductMatchPhotoFacts);

export function PieceGallery({
  matchId,
  hdUri,
  fallbackUri,
  edgeColor,
  label,
  frame,
  room = null,
  bleed = 0,
  onZoomStateChange,
  onOffer,
  onShown,
  arrival,
  settle,
  dimmed = false,
  dotGap = DOT.gap,
  footer,
}: {
  /** L'identifiant du résultat sur le serveur ; null (proposition non enregistrée) : jamais de demande. */
  matchId: string | null;
  hdUri?: string | null;
  fallbackUri: string;
  edgeColor?: string | null;
  /** Nom de la pièce (VoiceOver, plein écran). */
  label: string;
  /** La place exacte d'une photo, connue avant de dessiner. */
  frame: Size;
  /** La largeur du contenu : la photo y est calée à gauche. null : la moitié droite de la paire. */
  room?: number | null;
  /** La marge de l'écran à droite, où la photo suivante continue. */
  bleed?: number;
  /** L'écran bloque son défilement pendant « zooming ». */
  onZoomStateChange: (state: ZoomState) => void;
  /** Retours du build 5 : le prix lu sur la page de la boutique (proposition sans prix), remis à l'écran. */
  onOffer?: (matchId: string, offer: ShopOffer) => void;
  /** La grande image est à l'écran, ou ne viendra pas (l'arrivée, components/result-photo.tsx). */
  onShown?: (loaded: boolean) => void;
  /** L'arrivée : l'opacité de la photo seule ; ce qui est dessous (`footer`) est là tout de suite. */
  arrival?: Animated.Value;
  /** L'arrivée : la photo se pose DANS son cadre (1,06 à 1) ; le cadre et les points ne bougent pas. */
  settle?: Animated.Value;
  /** Build 11 (point 7a) : grande carte gardée à sa place alors que le filtre choisi ne la retient pas : estompée
   * (jamais pendant un zoom : la photo pincée reste nette). */
  dimmed?: boolean;
  /** L'écart entre deux points (lib/seen-pair.ts, pairNotes). */
  dotGap?: number;
  /** La ligne sous la photo : reçoit les points (null : une seule photo). */
  footer: (dots: ReactNode) => ReactNode;
}) {
  const reduceMotion = useReduceMotion();
  const web = Platform.OS === "web";
  // Site : des flèches seulement pour une souris (au doigt, la photo se glisse, comme sur l'iPhone).
  const mouse = web && typeof window !== "undefined" && window.matchMedia?.("(hover: hover)").matches === true;
  const listRef = useRef<FlatList<GalleryPage>>(null);
  const [zoom, setZoom] = useState<ZoomState>("idle");
  const [viewerOpen, setViewerOpen] = useState(false);
  // Photos reçues pour cette pièce (la dernière réponse ; une seconde demande, grande image arrivée, la remplace).
  const [received, setReceived] = useState<{ matchId: string; photos: readonly string[]; sharp: string | null } | null>(null);
  // La demande à laquelle la boutique a répondu (même par rien) : seulement alors on sait que la photo est seule.
  const [answered, setAnswered] = useState<string | null>(null);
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
      if (!active) return;
      // Seule : sa place prend sa forme, en douceur.
      if (room !== null && !reduceMotion && !web && (facts?.photos.length ?? 0) < 2) LayoutAnimation.configureNext(LayoutAnimation.create(duration.standard, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));
      setAnswered(requestKey);
      if (!facts) return;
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
  // Seule pour de bon (réponse reçue, aucune autre photo à attendre) : une place à sa forme.
  const alone = !shown && (requestKey === null || answered === requestKey) && !(pages[1]?.kind === "photo" && !verdicts.has(pages[1].url));
  const place: HeroPlace = room === null ? "half" : alone ? "single" : "peek";
  const [natural, setNatural] = useState<{ uri: string; size: Size } | null>(null);
  const photo = place === "single" && room !== null ? heroSingle(natural?.uri === fallbackUri ? natural.size : null, frame, room, twoStepSources("large", shownHd, fallbackUri) === null, edgeBackground(edgeColor) !== null) : frame;
  // Un pas de la liste : une photo, et le vide avant la suivante.
  const gap = place === "peek" ? PEEK_GAP : 0;
  const width = photo.width + gap;
  const strip = place === "peek" && room !== null ? room + bleed : photo.width;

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

  const dots =
    shown ? (
      <View style={[styles.dots, { columnGap: dotGap }, zoom === "idle" ? null : styles.gone]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {data.map((page, index) => (
          <View key={pageId(page)} style={[styles.dot, index === current ? styles.dotActive : null]} />
        ))}
      </View>
    ) : null;

  return (
    <View style={[styles.wrap, zoom !== "idle" ? styles.lifted : null]} testID="galerie-piece">
      <View style={[photo, dimmed && zoom === "idle" ? styles.dimmed : null]} {...a11y}>
      <EnlargeableImage hdUri={viewed.hdUri} fallbackUri={viewed.fallbackUri} label={label} style={photo} onZoomStateChange={handleZoom}>
        {(press) => (
          <View style={{ width: strip, height: photo.height }}>
            <FlatList
              ref={listRef}
              data={data}
              horizontal
              // Page par page dans la paire ; sinon d'une photo à l'autre, la suivante dépassant à droite.
              pagingEnabled={place !== "peek"}
              snapToInterval={place === "peek" ? width : undefined}
              decelerationRate={place === "peek" ? "fast" : undefined}
              contentContainerStyle={place === "peek" ? { paddingRight: Math.max(0, strip - width) } : null}
              // Une seule photo : rien ne bouge (la grande image d'avant). Zoom pas au repos : la liste est bloquée.
              scrollEnabled={shown && zoom === "idle"}
              bounces={shown}
              // L'heure touchée remonte la page des résultats, jamais cette liste (une seule vue « scrollsToTop » par écran).
              scrollsToTop={false}
              showsHorizontalScrollIndicator={false}
              keyExtractor={pageId}
              getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
              initialNumToRender={PRODUCT_MATCH_PHOTOS_MAX}
              extraData={`${current}\n${width}\n${place}\n${zoom}\n${verdicts.size}\n${shownHd ?? ""}\n${edgeColor ?? ""}`}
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
                    <HeroPhoto hdUri={shownHd} fallbackUri={fallbackUri} edgeColor={edgeColor} frame={photo} place={place} onShown={onShown} onSize={(size) => setNatural({ uri: fallbackUri, size })} shown={arrival} settle={settle} />
                  ) : pageDrawn(data, index, current, verdicts) ? (
                    <HeroPhoto hdUri={null} fallbackUri={item.url} frame={photo} place={place} />
                  ) : (
                    <HeroHollow frame={photo} place={place} />
                  );
                // Pendant un zoom, seule la photo pincée reste à l'écran.
                const cell = [{ width: photo.width, marginRight: gap }, zoom !== "idle" && index !== current ? styles.gone : null];
                // Point 71 : iPhone, le toucher qui ouvre en grand est posé sur la page, SOUS la liste (comme le carrousel des
                // publications) : un glissé le reprend et montre la photo suivante ; un toucher simple ouvre la photo en cours.
                // Celle qui dépasse à droite vient d'abord à sa place. Site : le clic reste sur l'enveloppe (`press` vaut null).
                return press ? (
                  <Pressable {...press} {...(index === current ? null : { onPress: () => goTo(index) })} style={cell}>
                    {page}
                  </Pressable>
                ) : (
                  <View style={cell}>{page}</View>
                );
              }}
              showsVerticalScrollIndicator={false}
            />
          </View>
        )}
      </EnlargeableImage>
      {/* Site, à la souris : des boutons (elle ne fait pas glisser une liste), atteints au clavier. */}
      {mouse && shown && current > 0 ? (
        <Pressable onPress={() => goTo(current - 1)} style={({ pressed }) => [styles.arrow, styles.arrowLeft, pressed ? pressedStyle : null]} accessibilityRole="button" accessibilityLabel={t.carousel.previous}>
          <ChevronIcon size={18} direction="left" tint={color.surDisque} />
        </Pressable>
      ) : null}
      {mouse && shown && current < count - 1 ? (
        <Pressable onPress={() => goTo(current + 1)} style={({ pressed }) => [styles.arrow, styles.arrowRight, pressed ? pressedStyle : null]} accessibilityRole="button" accessibilityLabel={t.carousel.next}>
          <ChevronIcon size={18} direction="right" tint={color.surDisque} />
        </Pressable>
      ) : null}
      </View>
      {footer(dots)}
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
  gone: { opacity: 0 },
  // Les points, sans voile, sur le fond de la page : encre pour la photo en cours, gris pour les autres.
  dots: { flexDirection: "row", alignItems: "center" },
  dot: { width: DOT.size, height: DOT.size, borderRadius: radius.full, backgroundColor: color.acier, opacity: 0.45 },
  dotActive: { backgroundColor: color.encre, opacity: 1 },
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
