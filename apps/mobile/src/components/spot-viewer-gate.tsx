// Voie B (build 7, lot « branchement ») : l'aiguillage de l'écran « vidéo partagée » (app/(app)/spot/lecteur.tsx)
// vers le lecteur de Spotto. Monté SEULEMENT dans l'app iPhone, quand NATIVE_VIEWER est vrai et que le lien est
// celui d'une publication TikTok ou Instagram ; partout ailleurs (site, Android, constante éteinte) lecteur.tsx rend
// le corps du build 6 tel quel, et rien de ce fichier n'est appelé.
//
// Le chemin (contrat-media.md § 1, croquis circuits 1, 4 et 5) :
//  1. « Une autre pièce de cette vidéo » (paramètre `search`) : la publication gardée et le moment de cette
//     recherche (mediaForSearch) → le lecteur, en pause à ce moment, zone effacée, sans réseau ;
//  2. déjà gardée dans « Mes vidéos » (findKept) → le lecteur tout de suite, sans attente ni réseau ; un lien court
//     TikTok (build 8) y est aussi cherché sous son adresse complète, rendue par la lecture gratuite de notre serveur
//     pendant la lecture du statut du relais : déjà gardée, la publication s'ouvre sans appel au relais ;
//  3. sinon l'obtention (lib/media-acquire.ts), la page déjà dessinée et « Préparation de la vidéo… »
//     (MediaPreparing), avancement exact quand il est connu ; un lien court TikTok reste neutre (« Ouverture de la
//     publication… », « Publication TikTok ») jusqu'à la réponse du relais, puis la forme réelle. L'accord du build 6
//     reste la règle : le TÉLÉPHONE ne contacte Instagram qu'après l'accord donné par le premier « Lecture » (« …qui
//     reçoit votre adresse IP… ») ; sans lui, l'écran d'accord du build 6 s'affiche, et c'est son « Lecture » qui
//     lance l'obtention. TikTok ne passe que par NOTRE serveur (le relais) : il part sans cet accord ;
//  4. tout échec (obtention, téléchargement, délai, ou NativeSpot lui-même) → le corps du build 6, inchangé, sans
//     message ; une fois replié, on y reste pour cette visite. Le corps du build 6 ne charge rien tant que le
//     lecteur de Spotto est à l'essai (il n'est pas monté) : quand on y replie, il démarre comme au build 6.
// Statistiques : viewer_opened, viewer_fallback, viewer_frame (jamais d'adresse, de pseudo ni de temps exact).
// La trace du moment : une recherche montrée depuis ce lecteur est notée dans « Mes vidéos » (recordMoment), pour
// « Une autre pièce de cette vidéo » ; aucune recherche n'est modifiée.
import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import { ActivityIndicator, Linking, Pressable, ScrollView, Text, View, useWindowDimensions, type LayoutChangeEvent } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { normalizeVideoLink, type VideoLookupResponse } from "@monapp/shared-types";
import { color, font, space } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import { track } from "@/lib/analytics";
import { lookupVideoLink } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { containBox, type Size } from "@/lib/crop-geometry";
import { acquireMedia, isTiktokShortLink, mediaShape, shortLinkFullUrl, waitingKind } from "@/lib/media-acquire";
import { findKept, mediaForSearch, recordMoment, remove } from "@/lib/media-library";
import { readPlayerConsent } from "@/lib/player-access";
import { PLAYER_STEP_SECONDS } from "@/lib/player-flags";
import type { PlayerPlatform } from "@/lib/player-link";
import { isInstagramPost } from "@/lib/player-state";
import { fetchRelaySwitches, type RelaySwitches } from "@/lib/server-media";
import { PLAYER_CONSENT_GATE } from "@/lib/spot-flags";
import { onSearchShown } from "@/lib/spot-identify";
import type { LocalMedia, MediaFailure, SpotMediaContext } from "@/lib/spot-media";
import { closeSpotter } from "@/lib/spot-navigation";
import { controlsHeight, galleryAspect, momentToKeep, openFrame, viewerLayout, type ViewerLayout, type ViewerStartAt } from "@/lib/viewer-state";
import { MediaPreparing } from "@/components/media-preparing";
import { NativeSpot } from "@/components/native-spot";
import { PlayerControls } from "@/components/player-controls";
import { VideoProducts } from "@/components/video-products";
import { themedStyles } from "@/theme/themed-styles";

export interface SpotViewerGateProps {
  /** Le lien reçu (paramètre `url` de l'écran). */
  url: string;
  platform: PlayerPlatform;
  /** « Une autre pièce de cette vidéo » : la recherche dont on rouvre le moment (paramètre `search`), sinon null. */
  search: string | null;
  /** Le corps du build 6 (SharedVideo), inchangé. `onConsentPlay` : seulement pour son écran d'accord, quand le
   * « Lecture » de l'accord doit lancer l'obtention par le téléphone au lieu de charger la carte d'Instagram.
   * `consentJustGiven` : repli après ce « Lecture » ; le lecteur officiel démarre alors comme au build 6 après ce
   * toucher (la vidéo joue, sans s'ouvrir en pause). `downloaded` : repli APRÈS le téléchargement (le lecteur de
   * Spotto n'a pas pu montrer des fichiers déjà sur le téléphone) — la phrase « sans téléchargement » serait fausse. */
  renderBuild6: (options: { onConsentPlay?: () => void; consentJustGiven?: boolean; downloaded?: boolean }) => ReactElement;
}

/** `layout` : la forme de la publication une fois ses éléments connus (null avant) — la page d'attente prend alors la
 * même ligne du compte, la même place sous le média et le même cadre que le lecteur : rien ne saute. `kind` : `post`
 * tant qu'un lien court TikTok n'a pas dit ce qu'il désigne. `handle` : le compte, connu du lien ou de la réponse. */
type Wait = { since: number; progress: number | null; kind: "video" | "photos" | "post"; aspect: number | null; itemAspect: number | null; layout: ViewerLayout | null; handle: string | null };
type GateState =
  /** Les lectures locales (« Mes vidéos », accord) : quelques millisecondes, la page seule. `relay` : TikTok, le
   * statut du relais est lu sur notre serveur (jusqu'à 4 s) — l'ouverture du build 6 s'affiche déjà. */
  | { kind: "checking"; relay?: true }
  /** Instagram sans l'accord du build 6 : son écran d'accord (le corps du build 6), dont « Lecture » lance l'obtention. */
  | { kind: "consent" }
  | { kind: "acquiring"; wait: Wait }
  | { kind: "ready"; media: LocalMedia; startAt?: ViewerStartAt; wait: Wait | null }
  | { kind: "fallback" };

/** La raison du repli, telle que la statistique la connaît (une annulation n'est jamais comptée). */
const FALLBACK_REASONS: readonly MediaFailure[] = ["no_media", "unreachable", "too_large", "unreadable", "timeout"];

export function SpotViewerGate({ url, platform, search, renderBuild6 }: SpotViewerGateProps) {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const link = normalizeVideoLink(url);
  const context = useRef<SpotMediaContext>({ url: link?.canonicalUrl ?? url, platform, creatorHandle: link?.creatorHandle ?? null }).current;
  /** Un lien court TikTok : la publication (vidéo ou photos ?) n'est connue qu'à la réponse de notre serveur. */
  const shortLink = platform === "tiktok" && isTiktokShortLink(url);
  const [state, setState] = useState<GateState>({ kind: "checking" });
  const stateRef = useRef(state);
  stateRef.current = state;
  const controller = useRef<AbortController | null>(null);
  const alive = useRef(true);
  /** Le « Lecture » de l'accord a été touché pendant cette visite (repli : la vidéo joue, comme au build 6). */
  const consentJustGiven = useRef(false);
  /** Le repli vient après le téléchargement (NativeSpot avait des fichiers du téléphone et n'a pas pu les montrer). */
  const downloaded = useRef(false);
  /** Le temps d'ouverture (viewer_opened.ready_ms) : depuis l'ouverture du lien par cet écran (ou depuis le « Lecture »
   * de l'accord : le temps de lire l'écran d'accord n'est pas une attente) jusqu'à la première image peinte, obtention
   * et téléchargement compris. `shownAt` : quand NativeSpot prend la place (son onReady compte depuis là). */
  const openedAt = useRef(Date.now());
  const shownAt = useRef<number | null>(null);

  const fallBack = useCallback(
    (reason: MediaFailure | null) => {
      if (!alive.current || stateRef.current.kind === "fallback") return;
      controller.current?.abort();
      // Le lecteur de Spotto n'a pas pu montrer des fichiers déjà sur le téléphone : une publication qu'il ne sait pas
      // montrer n'est pas gardée (sinon chaque toucher dans « Mes vidéos » échouerait de même, 30 jours durant).
      const shown = stateRef.current.kind === "ready" ? stateRef.current.media : null;
      if (shown) {
        downloaded.current = true;
        if (shown.entryId && userId) void remove(userId, shown.entryId).catch(() => {});
      }
      if (reason && FALLBACK_REASONS.includes(reason)) track("viewer_fallback", { link_platform: platform, reason });
      setState({ kind: "fallback" });
    },
    [platform, userId]
  );

  const acquire = useCallback(async (relay?: RelaySwitches) => {
    if (!userId) return fallBack(null);
    const run = new AbortController();
    controller.current?.abort();
    controller.current = run;
    const since = Date.now();
    const wait: Wait = { since, progress: null, kind: waitingKind(null, context.url), aspect: null, itemAspect: null, layout: null, handle: context.creatorHandle };
    setState({ kind: "acquiring", wait });
    const update = (patch: Partial<Wait>) => {
      if (!alive.current || run.signal.aborted) return;
      setState((current) => (current.kind === "acquiring" ? { kind: "acquiring", wait: { ...current.wait, ...patch } } : current));
    };
    const result = await acquireMedia(userId, context, {
      signal: run.signal,
      startedAt: since,
      relay: relay ?? fetchRelaySwitches(run.signal),
      onProgress: (progress) => update({ progress }),
      onRemote: (remote) => {
        const first = remote.items[0];
        const layout = viewerLayout(remote.items);
        // Plusieurs éléments : le cadre du lecteur prend le plus haut des formats (galleryAspect), comme ici.
        const aspect = remote.items.length > 1 ? galleryAspect(remote.items) : first && first.width && first.height ? first.width / first.height : null;
        // Le format du premier élément, qui s'ouvre centré dans ce cadre (le voile d'attente prend sa place).
        const itemAspect = first && first.width && first.height ? first.width / first.height : null;
        update({ kind: waitingKind(remote, context.url), aspect, itemAspect, layout, handle: remote.context.creatorHandle });
      },
    });
    if (!alive.current || run.signal.aborted) return;
    if (!result.ok) return fallBack(result.reason);
    shownAt.current = Date.now();
    setState((current) => ({ kind: "ready", media: result.media, wait: current.kind === "acquiring" ? { ...current.wait, progress: 1 } : { ...wait, progress: 1 } }));
  }, [userId, context, fallBack]);

  // La lecture gratuite de notre serveur (lookupVideoLink), une seule fois par visite : « Pièces déjà repérées dans
  // cette vidéo » sous le lecteur et, pour un lien court TikTok, son adresse complète (« Mes vidéos »).
  const lookupRead = useRef<Promise<VideoLookupResponse | null> | null>(null);
  const readLookup = () => (lookupRead.current ??= lookupVideoLink(url).catch(() => null));

  // L'ouverture : le moment d'une recherche, puis « Mes vidéos », puis l'accord (Instagram), puis l'obtention.
  useEffect(() => {
    alive.current = true;
    void (async () => {
      if (!userId) return fallBack(null);
      if (search) {
        const found = await mediaForSearch(userId, search);
        if (!alive.current) return;
        if (found) {
          shownAt.current = Date.now();
          return setState({ kind: "ready", media: found.media, startAt: { itemIndex: found.itemIndex, ...(found.seconds !== null ? { seconds: found.seconds } : {}) }, wait: null });
        }
      }
      const kept = await findKept(userId, context.url);
      if (!alive.current) return;
      if (kept) {
        shownAt.current = Date.now();
        return setState({ kind: "ready", media: kept, wait: null });
      }
      // Le téléphone ne contacte Instagram qu'avec l'accord du build 6 (la même règle que pour sa carte).
      if (platform === "instagram" && PLAYER_CONSENT_GATE) {
        const consent = await readPlayerConsent();
        if (!alive.current) return;
        if (!consent.instagram) return setState({ kind: "consent" });
      }
      // TikTok ne passe que par notre relais : éteint, le lecteur officiel tout de suite, comme au build 6 (ni page
      // d'attente, ni statistique de repli) ; la page d'attente ne s'affiche que si le relais est vraiment appelé.
      // Lien court : pendant la lecture du statut, son adresse complète (lecture gratuite, au plus le même délai) ;
      // déjà gardée sous cette adresse, la publication s'ouvre sans appel au relais, comme un lien complet.
      if (platform === "tiktok") {
        const read = new AbortController();
        controller.current = read;
        setState({ kind: "checking", relay: true });
        const [relay, fullUrl] = await Promise.all([fetchRelaySwitches(read.signal), shortLink ? shortLinkFullUrl(readLookup()) : null]);
        if (!alive.current || read.signal.aborted) return;
        const keptFull = fullUrl ? await findKept(userId, fullUrl) : null;
        if (!alive.current || read.signal.aborted) return;
        if (keptFull) {
          shownAt.current = Date.now();
          return setState({ kind: "ready", media: keptFull, wait: null });
        }
        if (!relay.tiktok) return setState({ kind: "fallback" });
        return void acquire(relay);
      }
      void acquire();
    })();
    return () => {
      alive.current = false;
      controller.current?.abort();
    };
    // Une fois par visite (un autre lien ouvre un nouvel écran).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // « Pièces déjà repérées dans cette vidéo » (la mémoire collective, comme sous le lecteur du build 6) : la même
  // lecture gratuite de notre serveur, en parallèle de l'ouverture ; montrée sous le pli du lecteur seulement (jamais
  // dans l'attente : rien ne saute). Échec ou hors ligne : rien.
  const [lookup, setLookup] = useState<VideoLookupResponse | null>(null);
  useEffect(() => {
    let current = true;
    void readLookup().then((response) => {
      if (current) setLookup(response);
    });
    return () => {
      current = false;
    };
    // Une fois par visite (un autre lien ouvre un nouvel écran).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // La trace du moment : une recherche montrée depuis ce lecteur est notée pour « Une autre pièce de cette vidéo »
  // (seulement pour une publication gardée ; aucune recherche n'est modifiée) : l'élément de la publication et, pour un
  // élément vidéo, l'instant exact de l'image cherchée (onShot), pas la seconde arrondie de la pastille. La publication
  // se rouvre sur cet élément, à cette image.
  const lastShot = useRef<{ itemIndex: number; seconds: number | null } | null>(null);
  const onShot = useCallback((shot: { itemIndex: number; seconds: number | null }) => {
    lastShot.current = shot;
  }, []);
  const readyMedia = state.kind === "ready" ? state.media : null;
  const entryId = readyMedia?.entryId ?? null;
  const mediaUrl = readyMedia?.context.url ?? null;
  useEffect(() => {
    if (!userId || !entryId || !mediaUrl) return;
    return onSearchShown((draft, shown) => {
      const video = draft.video;
      if (!video || video.url !== mediaUrl || !shown.id) return;
      void recordMoment(userId, entryId, { searchId: shown.id, ...momentToKeep(lastShot.current, video.momentSeconds) });
    });
  }, [userId, entryId, mediaUrl]);

  const reportedOpen = useRef(false);
  const onReady = useCallback(
    (ms: number) => {
      if (reportedOpen.current || !readyMedia) return;
      reportedOpen.current = true;
      const before = shownAt.current !== null ? Math.max(0, shownAt.current - openedAt.current) : 0;
      track("viewer_opened", { link_platform: platform, media: mediaShape(readyMedia.items), from: readyMedia.origin, ready_ms: before + ms });
    },
    [platform, readyMedia]
  );
  const onFrame = useCallback((result: "ok" | "retried" | "failed") => track("viewer_frame", { result }), []);

  if (state.kind === "fallback") return renderBuild6({ ...(consentJustGiven.current ? { consentJustGiven: true } : {}), ...(downloaded.current ? { downloaded: true } : {}) });
  if (state.kind === "consent") {
    return renderBuild6({
      onConsentPlay: () => {
        consentJustGiven.current = true;
        openedAt.current = Date.now();
        void acquire();
      },
    });
  }
  if (state.kind === "ready") {
    return (
      <NativeSpot
        media={state.media}
        startAt={state.startAt}
        onFailure={fallBack}
        onReady={onReady}
        onFrame={onFrame}
        onShot={onShot}
        {...(state.wait ? { preparingSince: state.wait.since, preparingProgress: 1 } : {})}
        belowFold={lookup ? <VideoProducts products={lookup.products} videoUrl={lookup.link?.canonicalUrl ?? context.url} showEmpty={Boolean(lookup.memoryAvailable && lookup.link)} /> : null}
      />
    );
  }
  // Relecture finale du build 8 : un lien complet de photos (/photo/) dit aussi « publication », comme le lecteur du build 6.
  if (state.kind === "checking" && state.relay) return <ViewerOpening post={shortLink || waitingKind(null, context.url) === "photos"} />;
  return <ViewerWaiting context={context} wait={state.kind === "acquiring" ? state.wait : null} />;
}

/** TikTok, pendant la lecture du statut du relais (un aller-retour avec notre serveur) : exactement l'ouverture du
 * build 6 (le rond et « Ouverture de la vidéo… », comme SharedVideo) — relais éteint, le build 6 la continue sans que
 * rien ne change ; allumé, la page d'attente du lecteur prend la suite. Jamais une page vide. Lien court TikTok
 * (`post`) : « Ouverture de la publication… », neutre, comme le build 6 pour une publication. */
function ViewerOpening({ post }: { post: boolean }) {
  const router = useRouter();
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.nav}>
        <Pressable onPress={() => router.back()} style={styles.navSide} accessibilityRole="button" accessibilityLabel={t.common.back}>
          <Text style={styles.navLabel}>‹ {t.common.back}</Text>
        </Pressable>
        <Pressable onPress={() => closeSpotter(router)} style={[styles.navSide, styles.navRight]} accessibilityRole="button">
          <Text style={styles.navLabel}>{t.spotter.close}</Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.openingScroll}>
        <View style={styles.opening}>
          <ActivityIndicator color={color.encre} />
          <Text style={styles.openingText}>{post ? t.player.postOpening : t.player.opening}</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

/** La page déjà dessinée pendant l'obtention (croquis 5, écran 1) : la même que le lecteur à l'ouverture — « ‹ Retour »
 * et « Fermer », le cadre sur la plinthe avec la ligne fine et « Préparation de la vidéo… » (rien la première
 * seconde), la barre au repos et grisée, la ligne du compte. Pendant les lectures locales (`wait` null) : la barre du
 * haut seule (rien ne clignote quand la publication est déjà gardée). */
function ViewerWaiting({ context, wait }: { context: SpotMediaContext; wait: Wait | null }) {
  const router = useRouter();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [stageWidth, setStageWidth] = useState(0);
  const platformName = t.spotter.platformName[context.platform];
  const handle = wait?.handle ?? context.creatorHandle;
  const layout = wait?.layout ?? null;
  // Les éléments connus : la ligne du lecteur (« Photos Instagram de @… », « Photo … », « Publication … » pour un
  // mélange, « Vidéo … »). Avant : une publication de photos supposée (un `/p/` d'Instagram, un lien de photos
  // TikTok) dit « Publication Instagram », comme au build 6 ; un lien court TikTok, « Publication TikTok » (neutre).
  const post = wait?.kind === "photos" || wait?.kind === "post" || (context.platform === "instagram" && isInstagramPost(context.url));
  const caption =
    layout === "photos"
      ? handle
        ? t.player.photos.photosBy(platformName, handle)
        : t.player.photos.photosTitle(platformName)
      : layout === "photo"
        ? handle
          ? t.player.photos.photoBy(platformName, handle)
          : t.player.photos.photoTitle(platformName)
        : layout === "mixed" || (layout === null && post)
          ? handle
            ? t.player.postBy(platformName, handle)
            : t.player.postTitle(platformName)
          : handle
            ? t.player.videoBy(platformName, handle)
            : t.player.frameTitle(platformName);
  const available = windowHeight - insets.top - insets.bottom;
  // La place sous le média : la barre au repos pour une vidéo (ou tant que la forme n'est pas connue), sinon la place
  // vide de la bande et de la rangée des photos (aucune pour une photo seule), à la hauteur du lecteur.
  const reserved = layout && layout !== "video" ? controlsHeight(layout) : null;
  const open = openFrame(windowWidth - insets.left - insets.right, available, wait?.aspect ?? null, controlsHeight(layout ?? "video"));
  // Le même cadre que le lecteur (components/media-stage.tsx) : la plus grande place, au format du média (9:16 avant).
  // Plusieurs éléments : le cadre de hauteur fixe du lecteur (boxHeight = open.height), le premier élément centré
  // dedans ; une publication en largeur (1,91:1, 16:9) ne fait donc pas descendre la bande quand le lecteur arrive.
  const fixedBox = layout === "photos" || layout === "mixed";
  const shownAspect = fixedBox ? (wait?.itemAspect ?? null) : (wait?.aspect ?? null);
  const size: Size = shownAspect ? { width: shownAspect, height: 1 } : { width: 9, height: 16 };
  const frameHeight = stageWidth ? Math.min(open.height, (stageWidth * size.height) / size.width) : open.height;
  const stageHeight = fixedBox ? open.height : frameHeight;
  const offsetTop = fixedBox ? Math.max(0, (open.height - frameHeight) / 2) : 0;
  const box = containBox({ width: stageWidth, height: frameHeight }, size);
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.nav}>
        <Pressable onPress={() => router.back()} style={styles.navSide} accessibilityRole="button" accessibilityLabel={t.common.back}>
          <Text style={styles.navLabel}>‹ {t.common.back}</Text>
        </Pressable>
        <Pressable onPress={() => closeSpotter(router)} style={[styles.navSide, styles.navRight]} accessibilityRole="button">
          <Text style={styles.navLabel}>{t.spotter.close}</Text>
        </Pressable>
      </View>
      {wait ? (
        <View style={styles.content}>
          <View style={[styles.stage, { height: stageHeight }]} onLayout={(event: LayoutChangeEvent) => setStageWidth(event.nativeEvent.layout.width)}>
            {box.width > 0 ? (
              <View style={{ position: "absolute", left: box.left, top: box.top + offsetTop }}>
                <MediaPreparing kind={wait.kind} progress={wait.progress} since={wait.since} width={box.width} height={box.height} />
              </View>
            ) : null}
          </View>
          {reserved === null ? (
            <View style={styles.controls} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <PlayerControls duration={null} currentTime={0} playing={false} sound="muted" onPlay={noop} onPause={noop} onSeek={noop} onSound={noop} step={PLAYER_STEP_SECONDS} hint={t.player.scrub.hint} locked />
            </View>
          ) : reserved > 0 ? (
            <View style={[styles.controls, { height: reserved }]} />
          ) : null}
          <View style={styles.captionRow}>
            <Text style={styles.caption} numberOfLines={1}>
              {caption}
            </Text>
            <Pressable onPress={() => void Linking.openURL(context.url).catch(() => {})} hitSlop={8} style={styles.openLink} accessibilityRole="link">
              <Text style={styles.link}>{t.player.openIn(platformName)}</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const noop = () => {};

// Mêmes mesures que components/native-spot.tsx : la page ne bouge pas quand le lecteur prend sa place.
const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  nav: { height: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8 },
  navSide: { minHeight: 44, minWidth: 44, paddingHorizontal: 8, justifyContent: "center" },
  navRight: { alignItems: "flex-end" },
  navLabel: { fontSize: font.body, fontWeight: "400", color: color.encre },
  content: { paddingHorizontal: space.md, paddingBottom: space.xxl, maxWidth: 480, alignSelf: "center", width: "100%" },
  stage: { width: "100%" },
  controls: { marginTop: space.sm },
  captionRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm, minHeight: 36, marginTop: 4 },
  caption: { fontSize: font.caption, color: color.acier, flexShrink: 1 },
  openLink: { minHeight: 36, justifyContent: "center" },
  link: { ...lienSouligne, fontSize: font.caption, color: color.vert },
  // L'ouverture du build 6 (app/(app)/spot/lecteur.tsx : scroll, centered, body, center), à l'identique.
  openingScroll: { flexGrow: 1, paddingBottom: space.xxl },
  opening: { flex: 1, justifyContent: "center", paddingHorizontal: space.xl, gap: space.lg },
  openingText: { fontSize: font.secondary, color: color.acier, lineHeight: 21, textAlign: "center" },
}));
