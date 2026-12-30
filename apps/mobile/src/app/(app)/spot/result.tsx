import { formatDayMonth, formatLongDate, formatPrice } from "@/lib/format";
import { useClockText } from "@/lib/use-clock";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { AccessibilityInfo, Animated, Keyboard, Platform, Pressable, ScrollView, Share, StyleSheet, Text, useWindowDimensions, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SafeAreaView } from "@/components/safe-area";
import { useLocalSearchParams, useNavigation, usePreventZoomTransitionDismissal, useRouter } from "expo-router";
import * as Clipboard from "expo-clipboard";
import * as WebBrowser from "expo-web-browser";
import * as Haptics from "expo-haptics";
import type { MatchFeedbackReason, PrivacyLevel, ProductSearch, ShopOffer, ShopSizes, VaultCategory, VerdictLevel, WishAlertState } from "@monapp/shared-types";
import { color, font, lineHeight, serifFont, serifLineHeight, size, space } from "@/theme/tokens";
import { reduceMotionNow, useReduceMotion } from "@/lib/use-reduce-motion";
import { duration, easing, glint, keepFill, REDUCED_FADE_MS } from "@/theme/motion";
import { buyPillShown, buyPillText, heroAspectRatio, pricesSeenDay, type BlockPlace } from "@/lib/result-hero";
import { BAR_TEXT_MAX_SCALE, TITLE_FIT_MIN_SCALE } from "@/components/screen-header";
import { contentWidth, overlineMaxScale, sectionTitleMaxScale, smallestCap, wordSafeMaxScale } from "@/lib/text-fit";
import { lienSouligne } from "@/theme/accent";
import { surtitre } from "@/theme/surtitre";
import { acceptLanguage, getActiveLocale, t } from "@/i18n";
import { tryonText } from "@/i18n/tryon";
import { backOneStep, closeSpotter, returnToVideo, videoStepBelow } from "@/lib/spot-navigation";
import { addToWishlist, loadSpotResult } from "@/api/client";
import { clearLastSpotResult, getLastSpotResult, rememberLaunchExtras, withLaunchExtras } from "@/api/spotSession";
import type { Piece, SpotFailReason, SpotResult } from "@/api/types";
import { addVaultItemFromMatch, fetchMessagesStatus, fetchProductMatchOffer, fetchSearch, fetchShops, fetchWishAlert, fetchWishAlertsStatus, republishWish } from "@/lib/api";
import { createOfferQueue, offerForCountry, offersOfSearch, shownPrice, shownStock, withOffers, withoutReadPrice } from "@/lib/shop-offer";
import { openMerchantLink } from "@/lib/merchant-links";
import { chooseInitialResult, hdRereadDue, pieceTitle, withHdImages, withoutTextPrompt, withTextSearch, type InitialResultState } from "@/lib/spot-result";
import { afterShops, requestShops, shopsPending, type ShopsOutcome } from "@/lib/spot-shops";
import { marksRowReserved, priceMarksHeld, reservedMarksHeight, shopsArrivalAnnouncement } from "@/lib/shops-wave";
import { allPieces, merchantContextFor, merchantMarkFor, opensOfferPage, rowHasMarksAt } from "@/lib/result-sections";
import {
  bestProposalIndex,
  bigCardLabel,
  firstAvailableIndex,
  chooseCard,
  clickPlacements,
  hasPrice,
  holdCard,
  NO_CHOICE,
  noPriceAnywhere,
  noPriceNoticeShown,
  pieceMatchesWords,
  startIndexOf,
  wordsArrivalReveal,
  wordsSortNote,
  type BigCardChoice,
  type BigCardLabel,
  type ClickPlacement,
  type StartOptions,
} from "@/lib/price-first";
import { cheapestIndex, DEFAULT_RESULT_VIEW, isPriceSort, mostExpensiveIndex, pieceOfferSummary, priceListHeadCount, priceSummary, resultLayout, shownProposalCount, sortedCardLabel, stockFilterShown, type ResultSort, type ResultView, type SortedCardLabel } from "@/lib/result-sort";
import { usePreferences } from "@/lib/preferences-context";
import { searchCountryFrom } from "@/lib/foreign-shop";
import { getDraft, shopWordsAllowed } from "@/lib/spot-draft";
import { autoTextSearchDue, autoTextSearchWords, claimAutoTextSearch } from "@/lib/auto-text-search";
import { failureCorrections, sheetActionCost, successCorrections, successSheetActions, type Correction } from "@/lib/spot-corrections";
import { withIds } from "@/lib/owned-marks";
import { capacityMessages } from "@/lib/use-search-limits";
import { useToast, useToastKeepClear } from "@/lib/toast-context";
import { messagesStatus } from "@/lib/conversations";
import type { SendToFriendFrom } from "@/lib/send-to-friend";
import { useWishAlertsStatus } from "@/lib/use-wish-alerts-status";
import { bellOn, canReportResult, ownTargetText, watchErrorMessage, wishAlertsStatus, type StockReportTarget } from "@/lib/wish-alerts";
import { ResultsSkeleton } from "@/components/results-skeleton";
import { Rise } from "@/components/rise";
import { loadingAccessibility } from "@/components/skeleton";
import { currentWaitingLook, WaitingEntryOverlay } from "@/components/spot-waiting";
import { flightLanded, dropFlight, PHOTO_ENTRY, type Place } from "@/lib/photo-flight";
import { useLanding } from "@/components/photo-flight";
import { usePhotoSwap } from "@/components/photo-swap";
import { echoKept } from "@/lib/keep-echo";
import { OVERLAY_FADE_MS, OVERLAY_START_MS, restoreResultAnimation, WAITING_ENTRY } from "@/lib/waiting-timeline";
import { PieceTile } from "@/components/piece-tile";
import { GALLERY_DOTS_BAND, PieceGallery } from "@/components/piece-gallery";
import { PIECE_GALLERY } from "@/lib/piece-gallery";
import { ChevronIcon, ExternalLinkIcon, MoreIcon, SendIcon } from "@/components/icons";
import type { ZoomState } from "@/components/image-viewer";
import { ErrorMessage } from "@/components/error-message";
import { NoPriceNotice } from "@/components/no-price-notice";
import { CorrectionButtons, CorrectionsLink, CorrectionsSheet, useCorrections, type CorrectionsSheetOption } from "@/components/spot-corrections";
import type { Action } from "@/components/spot-launch-views";
import { ReportedLine, useResultFeedback } from "@/components/result-feedback-sheet";
import { ResultComplement, ShopsPending, textSearchStatusNote } from "@/components/result-complement";
import { TextSearchAlreadyUsed, TextSearchPrompt } from "@/components/text-search-prompt";
import { cardPriceText, CheapestBadge, OfferWatchContext, ProposalCard, ProposalLiftContext, ProposalMenuContext } from "@/components/proposal-card";
import { ShopPriceNote } from "@/components/shop-price-note";
import { ShopSizesNote } from "@/components/shop-sizes";
import { FiltersEmpty, ResultInfoLine, ResultSortBar, WithPriceOnlyEmpty } from "@/components/result-sort-bar";
import { PriceSortedList } from "@/components/price-sorted-list";
import { NoPriceSection } from "@/components/no-price-section";
import { YourPieceChip } from "@/components/your-piece";
import { VideoAttestLine } from "@/components/video-attest-line";
import { AnotherPieceButton, openAnotherPiece, useAnotherPieceLookup } from "@/components/another-piece-link";
import { EraseThisSearchLink } from "@/components/history-erase-sheet";
import { WordsOutcome } from "@/components/words-outcome";
import { bottomWordsSectionHidden, pieceFoundByAiShown, wordsOutcome, wordsShopPieces } from "@/lib/words-outcome";
import { launchNotes, seenImage } from "@/lib/your-piece";
import { useHeroReveal } from "@/lib/use-hero-reveal";
import { useGlideTail } from "@/lib/use-glide-tail";
import { PRICE_SORT_ANCHOR_FROM, RESULT_ROWS } from "@/lib/result-scroll";
import { resultBarCover, resultBottomSpace, resultPage } from "@/lib/result-tab-bar";
import { FLOATING_BAR } from "@/lib/tab-bar-metrics";
import { ResultTabBar } from "@/components/result-tab-bar";
import { marksPullUp } from "@/lib/price-row";
import { ForeignShopNote } from "@/components/foreign-shop-note";
import { OfferMarkNote } from "@/components/offer-mark";
import { AboutResultsContext, AboutResultsLink } from "@/components/about-results";
import { aboutFacts } from "@/lib/about-results";
import { StockNote } from "@/components/stock-note";
import { VerdictLine, verdictLineShown } from "@/components/verdict-line";
import { ACTION_ROW_ICON_SIZE, ActionCell, ActionCellMenu, ActionRow } from "@/components/action-row";
import { verdictToTrack } from "@/lib/verdict";
import { LuxuryResaleEntry } from "@/components/luxury-resale";
import { luxuryResaleToTrack } from "@/lib/luxury-resale";
import { KeptNotice } from "@/components/kept-notice";
import { KeepIcon } from "@/components/living-icons";
import { WishAlertSheet } from "@/components/wish-alert-sheet";
import { PriceAlertCard } from "@/components/price-alert-card";
import { TryonCell } from "@/components/tryon-cell";
import { TryonWindow } from "@/components/tryon-window";
import { PurchaseQuestionSheet, type PurchaseQuestionActions } from "@/components/purchase-question-sheet";
import { StockReportLink, StockReportSheet } from "@/components/stock-report-sheet";
import { useAuth } from "@/lib/auth-context";
import { alertLineState, keepAlertAllowed, keptEarlier, keptNoticeAlert, turnOffKeepAlert, turnOnKeepAlert, type AlertLineChoice, type AlertLineState, type KeepAlertOrigin, type KeptWish } from "@/lib/keep-alert";
import { useAlertLine } from "@/lib/use-alert-line";
import { addToVaultFromQuestion, noStepFor, type QuestionTarget } from "@/lib/purchase-question";
import { ShopWatchContext, usePurchaseQuestion } from "@/lib/use-purchase-question";
import { vaultChanged } from "@/lib/vault-changes";
import { track } from "@/lib/analytics";
import { openWishlistFromSpotter } from "@/lib/wishlist-link";
import { isAffiliateLink, linkToShare } from "@/lib/affiliate-link";
import { pieceToTry } from "@/lib/tryon-cabin";
import { useTryonEntry } from "@/lib/use-tryon-entry";
import { AffiliateMention } from "@/components/affiliate-mention";
import { usePushOffer } from "@/components/push-offer-sheet";
import { ZoomTarget } from "@/components/zoom-transition";
import { Pop } from "@/components/pop";
import { LimitSheetOnce } from "@/components/limit-sheet";
import { LookConfirmSheet } from "@/components/look-confirm-sheet";
import { SendSheet } from "@/components/send-sheet";
import { useSheetContent } from "@/components/sheet";
import { copyLookLink, createLook, rememberedLookReused, rememberedLookUrl, rememberLookUrl, shareLookLink, useLookPagesStatus } from "@/lib/look-pages";
import { dayOf, lookShareAllowed } from "@/lib/look-page";
import { ApiError } from "@/lib/api-error";
import type { MenuAction } from "@/lib/native-menus";
import { shareOutsideInMenu } from "@/lib/wish-menu";
import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { withPressed } from "@/theme/pressed";
import { CategorySheet, afterMenuCloses } from "@/components/category-sheet";
import { useUnkeepPiece } from "@/lib/use-unkeep-piece";
import { removals } from "@/lib/undo-removal";
import { themedStyles } from "@/theme/themed-styles";
import { afterForeignScreen } from "@/lib/foreign-screen";

function displayPrice(piece: Piece): string {
  if (piece.priceFrom === null) return t.result.priceOnSite;
  return formatPrice(piece.priceFrom, piece.currency, getActiveLocale());
}

/** Libellé de la grande carte (lib/price-first.ts, bigCardLabel). */
function bigCardLabelText(label: BigCardLabel): string {
  if (label === "words") return t.result.matchesYourWords;
  if (label === "brand") return t.result.brandStore;
  if (label === "best") return t.result.bestProposal;
  return label === "bestWithPrice" ? t.result.bestWithPrice : t.result.otherProposal;
}

/** Surtitre de la grande carte en tri par prix (lib/result-sort.ts, sortedCardLabel) : jamais « Meilleure proposition ». */
function sortedCardLabelText(label: SortedCardLabel): string {
  if (label === "cheapest") return t.result.cheapestBadge;
  if (label === "mostExpensive") return t.result.mostExpensive;
  return label === "words" ? t.result.matchesYourWords : t.result.otherProposal;
}

/** Retours du build 5 : poids du prix de la grande carte, à côté du titre en Bodoni (réglé à l'œil sur le banc). */
const PRICE_WEIGHT = "500" as const;

/** Un résultat vide, pour calculer la disposition avant de savoir s'il y a un résultat (aucune proposition). */
const NO_LISTS = { pieces: [] };

const OTHERS_SHOWN_FIRST = 11;

/** Point 60 (recette du build 12, 18 décembre 2026) : plafond du texte agrandi de « Voir chez … » (charte R20 : au moins
 * 1,4) ; 16 pt → 32 pt au plus, deux lignes au plus : le bouton reste plus bas que la place libre à toutes les tailles. */
const VIEW_AT_MAX_SCALE = 2;

/** La hauteur de la barre du haut (styles.nav), que la pastille « prix · Voir chez … » ne dépasse jamais sans la faire grandir. */
const NAV_MIN_HEIGHT = 44;

type ScreenState = InitialResultState | { kind: "error"; searchId: string };

/** Les liens dessinés d'avance (rangée invisible du chargement) : jamais touchables. */
const noop = () => {};

/** Build 7 (l'attente, croquis 3) : venue de l'attente (`entree: "attente"`, ouverte sans animation), la page
 * reçoit par-dessus elle le même squelette que l'attente, qui s'efface (components/spot-waiting.tsx,
 * WaitingEntryOverlay) : un fondu enchaîné, rien ne saute. Le calque est indépendant de ce que montre la page
 * (succès, rien trouvé, échec, chargement) et se retire toujours. Sans ce que montrait l'attente (page rechargée
 * sur le site, adresse rouverte), aucun calque. Seule l'entrée est sans animation : le calque retiré, l'écran reprend
 * l'animation normale (« Fermer » et le geste de retour glissent comme ailleurs). */
export default function ResultScreen() {
  const { entree } = useLocalSearchParams<{ entree?: string }>();
  const navigation = useNavigation();
  // Retours du fondateur sur le build 11 (16 décembre 2026, point 21 : « Toucher la photo d'une pièce dans un résultat
  // rouvert depuis l'historique : l'image n'apparaît pas, alors qu'elle s'affichait dans les résultats ») : rouverte
  // depuis « Récemment spottées », la page arrive par l'effet « zoom » d'iOS 18 (croquis 33), qui ajoute ses propres
  // gestes de fermeture sur TOUTE la page : pincer la grande image (pour la zoomer) ou glisser vers le bas la refermait
  // vers sa case, au lieu de la montrer en grand. Seule une page ouverte ainsi était touchée (un résultat tout neuf
  // n'a pas ces gestes). Comme le geste de retour partout ailleurs (lib/back-gesture.ts, R6), la fermeture ne part plus
  // que du bord gauche ; le pincement et le défilement reviennent à la page. Sans effet sur une page ouverte autrement.
  // Aujourd'hui, l'effet « zoom » est coupé (components/zoom-transition.tsx) et la photo de la case grandit par
  // components/photo-flight.tsx : ce réglage ne sert que si l'effet est rallumé un jour.
  usePreventZoomTransitionDismissal({ unstable_dismissalBoundsRect: ZOOM_DISMISS_EDGE });
  const [look] = useState(() => (entree === WAITING_ENTRY ? currentWaitingLook() : null));
  const [overlayShown, setOverlayShown] = useState(look !== null);
  useEffect(() => {
    if (restoreResultAnimation({ entree, overlayShown })) navigation.setOptions({ animation: "default" });
  }, [overlayShown]);
  return (
    <View style={styles.root}>
      <ResultPage fromWaiting={look !== null} />
      {look ? <WaitingEntryOverlay look={look} onRetired={() => setOverlayShown(false)} /> : null}
    </View>
  );
}

/** Les lignes montent quand la phrase de l'attente s'est presque effacée (lib/waiting-timeline.ts) : les deux textes ne
 * se lisent jamais l'un sur l'autre. */
const ARRIVAL_RISE_MS = OVERLAY_START_MS + Math.round(OVERLAY_FADE_MS * 0.7);

function ResultPage({ fromWaiting }: { fromWaiting: boolean }) {
  const router = useRouter();
  const { showToast } = useToast();
  // Build 11 (point 15) : le message flottant passe au-dessus de « Voir chez … » de la grande carte, jamais dessus.
  const keepToastClear = useToastKeepClear();
  // matchId : proposition de la vignette touchée dans « Récemment spottées » (lib/recent-searches.ts).
  // liens : « Ce n'est pas la bonne pièce ? » sera là (reopenParams).
  const { searchId, matchId, entree, liens } = useLocalSearchParams<{ searchId?: string; matchId?: string; entree?: string; liens?: string }>();
  const [state, setState] = useState<ScreenState>(() => chooseInitialResult(getLastSpotResult(), searchId));
  // La copie en mémoire ne sert qu'au passage depuis l'écran Analyse : lue une
  // fois, elle est oubliée (ses mentions propres au lancement sont gardées à
  // part). Tout retour sur cet écran relit donc la recherche sur le serveur.
  const fromLaunch = useRef(state.kind === "ready");
  // Ce que la personne a fait de la grande carte (lib/price-first.ts,
  // BigCardChoice) : aucun geste, elle suit l'ordre « prix d'abord » ; dès
  // qu'elle en touche une ou agit sur la grande carte, celle-ci ne change plus
  // d'elle-même. La ref, tenue à jour avec l'état, sert à handleTextSearchDone,
  // appelé depuis le rendu où « Chercher » a été touché.
  const [choice, setChoice] = useState<BigCardChoice>(NO_CHOICE);
  const choiceRef = useRef<BigCardChoice>(NO_CHOICE);
  // Version 9 : la réponse d'une recherche arrive (rien choisi encore) : les lignes sous la photo montent à leur place.
  const arriving = fromWaiting && choice === NO_CHOICE;
  const [kept, setKept] = useState<Set<string>>(new Set());
  // Ajout aux Envies confirmé par le serveur : « Ajoutée à vos Envies · Voir mes Envies » (lot « premier essai »).
  const [keptSaved, setKeptSaved] = useState<Set<string>>(new Set());
  // La pièce que « Garder » vient de garder : son message, encore à faire voir (onKeptNoticeLayout).
  const noticeToShow = useRef<string | null>(null);
  // Parcours 3 : par proposition gardée, pendant cette visite ou avant (résultat rouvert : le serveur le dit, plus bas),
  // son Envie et l'état de son alerte de baisse de prix (lib/keep-alert.ts).
  const [keptWishes, setKeptWishes] = useState<ReadonlyMap<string, KeptWish>>(new Map());
  // Retour du fondateur sur le build 13 : l'alerte d'une pièce gardée se règle d'ici, avec la feuille de la cloche ; son état
  // tel que le serveur l'a rendu, et la pièce dont la feuille est ouverte (gardée affichée pendant qu'elle redescend).
  const [keptAlerts, setKeptAlerts] = useState<ReadonlyMap<string, WishAlertState>>(new Map());
  const [alertTarget, setAlertTarget] = useState<{ pieceId: string; wish: { id: string; title: string } } | null>(null);
  const [alertSheetOpen, setAlertSheetOpen] = useState(false);
  const [bought, setBought] = useState<Set<string>>(new Set());
  // Retours du fondateur sur le build 11 (16 décembre 2026, point 5) : « Je l'ai achetée » ouvre la feuille commune
  // « Dans quelle catégorie ? » (components/category-sheet.tsx) pour CETTE pièce, une fois son menu refermé ; plus de
  // sous-menu posé par-dessus le premier. `hold` : la grande carte (elle ne change plus d'elle-même ensuite).
  const [categoryTarget, setCategoryTarget] = useState<{ piece: Piece; hold: boolean } | null>(null);
  const categoryShown = useSheetContent(categoryTarget);
  // Point 7 : « Gardée » se touche pour retirer la pièce des Envies (lib/use-unkeep-piece.ts) : la pièce dont l'Envie
  // est en train d'être retrouvée (la case est occupée), et, pendant les 4 s d'« Annuler », l'Envie de chaque pièce
  // retirée (« Garder » de nouveau l'annule au lieu d'en créer une autre).
  const unkeepPiece = useUnkeepPiece();
  const [unkeepBusy, setUnkeepBusy] = useState<string | null>(null);
  const pendingUnkeep = useRef(new Map<string, string>());
  // Recette du build 12 (« Garder » puis « Gardée » touchées vite : « Ajoutée à vos Envies » restait affichée sous
  // « Garder », la ligne arrivant après le retrait) : l'Envie que « Garder » est en train de créer, par pièce. Un retrait
  // demandé pendant ce temps attend qu'elle soit créée (il connaît alors son Envie et retire la ligne avec elle), et la
  // proposition des notifications ne s'ouvre pas pour une pièce qu'on est en train de retirer.
  const keepsInFlight = useRef(new Map<string, Promise<KeptWish | null>>());
  const unkeepAfterKeep = useRef(new Set<string>());
  const [actionError, setActionError] = useState<string | null>(null);
  // La page look (lot « page look ») : « Partager le look » quand le serveur
  // le permet, une feuille de confirmation, puis la feuille de partage.
  const lookStatus = useLookPagesStatus();
  const [lookTarget, setLookTarget] = useState<Piece | null>(null);
  const [lookBusy, setLookBusy] = useState(false);
  // « Copier le lien » de la feuille « Envoyer » passe par la même page look que « Partager » : ce que fera « Créer le
  // lien » une fois confirmé (partager, ou copier).
  const lookMode = useRef<"share" | "copy">("share");
  // Croquis 39 « Un seul Envoyer » (validé par le fondateur le 16 décembre 2026) : la feuille « Envoyer » de la grande
  // carte (sa case de la rangée) ou d'une carte (appui long) ; la pièce, et d'où elle part (statistiques).
  const [sendTarget, setSendTarget] = useState<{ piece: Piece; from: SendToFriendFrom } | null>(null);
  const sendShown = useSheetContent(sendTarget);
  const [blockedMerchantUrl, setBlockedMerchantUrl] = useState<string | null>(null);
  const [showAllOthers, setShowAllOthers] = useState(false);
  // Section « Sans prix » dépliée : son bouton, ou « Ce n'est pas la bonne pièce ? » (relecture ORD-5).
  const [noPriceOpen, setNoPriceOpen] = useState(false);
  const [correctionsOpen, setCorrectionsOpen] = useState(false);
  // « Résultat incohérent » : motif changé ou retiré dans cet écran (null : retiré). Charte d'homogénéité (R2, 16 décembre
  // 2026) : le menu de « Plus » (components/result-feedback-sheet.tsx), plus de feuille.
  const feedbackMenu = useResultFeedback();
  const [feedbackOverrides, setFeedbackOverrides] = useState<ReadonlyMap<string, MatchFeedbackReason | null>>(new Map());
  const reportedFor = (p: Piece) => (feedbackOverrides.has(p.id) ? (feedbackOverrides.get(p.id) ?? null) : (p.feedbackReason ?? null));
  // Voie B (lot c) : seconde recherche avec les mots refusée, sans leurs propositions pour l'instant.
  const [textSearchUsed, setTextSearchUsed] = useState(false);
  // Croquis 42 : « Que cherchez-vous ? » ouvert depuis « Décrire avec des mots » (« Ce n'est pas la bonne pièce ? »).
  const [describeOpen, setDescribeOpen] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  // La rangée d'actions passe en deux rangées de deux dès que « Je l'ai achetée » ne tient plus sur une ligne
  // dans sa case : selon la largeur ET la taille du texte (lot « finitions de l'œil », lib/text-fit.ts).
  const { fontScale, width: windowWidth, height: windowHeight } = useWindowDimensions();
  // Croquis 29 « Résultats : le prix tout de suite » (validé par le fondateur le 16 décembre 2026) : quand « Voir
  // chez … » de la grande carte est passé sous la rangée collée, la pastille « prix · Voir chez … » paraît dans la barre
  // du haut (comme « Obtenir » sur l'App Store). Décidée au passage du seuil seulement (pas un rendu par défilement),
  // d'après chaque position lue de la page (lib/use-hero-reveal.ts) ; le fondu et la petite montée sur le fil de
  // l'affichage, un fondu seul avec « Réduire les animations ».
  const buyButton = useRef<BlockPlace | null>(null);
  const [pillShown, setPillShown] = useState(false);
  // La hauteur de la pastille (mesurée) : la barre ne la tranche jamais (au-delà de ses 44 points, elle la suit).
  const [pillHeight, setPillHeight] = useState(0);
  const pillShownRef = useRef(false);
  const updatePill = (scrollY: number, covered: number) => {
    const next = buyPillShown(scrollY, buyButton.current, covered);
    if (next === pillShownRef.current) return;
    pillShownRef.current = next;
    setPillShown(next);
  };
  const heroReveal = useHeroReveal(scrollRef, updatePill);
  // La fin de l'élan, si lente que la page paraît arrêtée, n'avale plus un toucher (lib/glide-tail.ts).
  const glideTail = useGlideTail((y) => scrollRef.current?.scrollTo({ y, animated: false }));
  const measureBuyButton = (event: LayoutChangeEvent) => {
    buyButton.current = { top: event.nativeEvent.layout.y, height: event.nativeEvent.layout.height };
  };
  const reduceMotion = useReduceMotion();
  const pillProgress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const animation = Animated.timing(pillProgress, {
      toValue: pillShown ? 1 : 0,
      duration: reduceMotion ? REDUCED_FADE_MS : duration.quick,
      easing: easing.standard,
      useNativeDriver: Platform.OS !== "web",
    });
    animation.start();
    return () => animation.stop();
  }, [pillShown, reduceMotion, pillProgress]);
  // La grande image plafonnée (lib/result-hero.ts) : la même forme que sa place pendant l'attente (results-skeleton.tsx).
  // Recette du build 12 (point 51) : au très grand texte, l'image cède de la hauteur pour que « Voir chez … » reste
  // au-dessus de la barre du bas (lib/result-hero.ts).
  const heroRatio = heroAspectRatio(Math.min(windowWidth, size.contentMaxWidth) - 2 * space.page, windowHeight, fontScale);
  // Plus grande taille du texte (recette du build 12, point 69, et le simulateur du fondateur sur 1e300bf) : la largeur de
  // la page (16 pt de marge, 480 au plus) d'après la fenêtre, pour les plafonds « mot entier » de ses titres
  // (lib/text-fit.ts) ; « Autres propositions » partage sa ligne avec le nombre de propositions.
  const pageWidth = contentWidth(windowWidth);
  // Point 70 (même cause), puis point 74 des retours du build 12 : le jour (à Paris) de l'horloge commune
  // (lib/use-clock.ts), pour le jour où les prix ont été vus (« vus le … » d'une recherche rouverte un autre jour) ; le
  // compilateur React gardait sinon le jour du premier affichage. L'écran n'est redessiné que si ce jour change.
  const today = useClockText((now) => dayOf(new Date(now).toISOString()) ?? "");
  const othersTitleCap = (count: number) => sectionTitleMaxScale(windowWidth, t.result.otherProposals, { text: String(count), size: font.caption });
  // Retours du build 4 (barre du bas) : la barre flottante des onglets est posée sur cet écran (components/result-tab-bar.tsx) ;
  // la page garde en bas la place qu'elle recouvre (lib/result-tab-bar.ts), et elle se cache clavier ouvert
  // (« Que cherchez-vous ? » est en bas de la page), comme partout ailleurs.
  const insets = useSafeAreaInsets();
  const keyboardOpen = useKeyboardOpen();
  const barHeight = Platform.OS === "web" ? FLOATING_BAR.webHeight : FLOATING_BAR.height;
  const tabBar = keyboardOpen ? null : <ResultTabBar viewport={heroReveal.viewport} scrolled={heroReveal.scrolled} scrollToTop={heroReveal.scrollToTop} />;
  // Pour amener l'écran sur une section (relecture E2, ORD-5).
  const noPriceSection = useRef<View>(null);
  const noPriceTop = useRef(0);
  const revealWords = useRef(false);
  // À faire une fois « Ce n'est pas la bonne pièce ? » refermée.
  const afterCorrectionsSheet = useRef<(() => void) | null>(null);
  // « Votre pièce » : l'image du lancement, encore sur l'appareil ; lue une
  // fois (un autre essai préparé ensuite depuis cet écran ne la change pas).
  // Recette du build 12 (point 53, lib/your-piece.ts) : une page rouverte (« ‹ » depuis la vidéo rouverte par « Une autre
  // pièce », historique, même session) reprend celle retenue au lancement de sa recherche, tant que le brouillon en cours
  // montre encore la même image ; sinon rien, comme avant (son image n'est gardée nulle part).
  // L'image, sa zone, la vidéo et les mots sont lus par le NUMÉRO de cette recherche, jamais dans le brouillon en cours (il
  // peut déjà être celui d'une autre pièce) : la bonne image, ou aucune (lib/your-piece.ts).
  const shownSearchId = state.kind === "ready" ? state.result.searchId : searchId;
  const [yourPiece] = useState(() => seenImage(shownSearchId, fromLaunch.current, getDraft()));
  const [launch] = useState(() => launchNotes(shownSearchId));
  // Build 9 (lot « Instagram prévisible ») : la vidéo associée à cette recherche, lue une fois au lancement (null pour
  // un résultat rouvert) — « C'est bien cette pièce » sous « Votre pièce » (components/video-attest-line.tsx, éteint).
  const [attestVideo] = useState(() => (fromLaunch.current ? (launch?.draft.video ?? null) : null));
  // Lien vidéo sans prix (lib/auto-text-search.ts, décision du fondateur du
  // 17 novembre 2026) : la description du brouillon, lue une fois ; null pour
  // une photo, une vidéo du téléphone ou un résultat rouvert. « running » :
  // la recherche avec ces mots est partie d'elle-même, l'invitation montre
  // son attente ; « done » : terminée, refusée ou déjà lancée — plus rien ne
  // part de soi-même pour ce résultat.
  const [autoWords] = useState(() => autoTextSearchWords(fromLaunch.current, launch?.draft ?? null));
  // Précision par écrit (lot 7A) : les mots du lancement (jamais enregistrés : rien pour un résultat rouvert), et s'ils sont partis vers les boutiques.
  const [launchWords] = useState(() => (fromLaunch.current ? (launch?.draft.words ?? null) : null));
  const [wordsSentToShops] = useState(() => fromLaunch.current && launch !== null && shopWordsAllowed(launch.draft));
  const [autoText, setAutoText] = useState<"idle" | "running" | "done">("idle");
  // Tri et filtre (lib/result-sort.ts) : les filtres gardés sur l'appareil, les mêmes à chaque nouvelle recherche ;
  // le tri, pour cette recherche seulement (b9) : chaque nouvelle recherche, ou une recherche rouverte depuis
  // l'historique, s'ouvre en « Pertinence ». Tri par prix (retours du build 5) : la même page
  // qu'en « Pertinence » ; en grand, la première du tri, ou la carte que la
  // personne a touchée (ou sur laquelle elle a agi) — rouvert depuis
  // « Récemment spottées », la pièce de la vignette, comme une carte touchée.
  const { resultView: keptView, chooseResultView } = usePreferences();
  const [sort, setSort] = useState<ResultSort>(DEFAULT_RESULT_VIEW.sort);
  const view: ResultView = { ...keptView, sort };
  const priceSort = isPriceSort(view.sort) ? view.sort : null;
  const [pickedInPriceList, setPickedInPriceList] = useState(Boolean(matchId));
  // Le tri au moment où « Chercher » a été touché ne suffit pas (handleTextSearchDone) : le tri en cours.
  const priceSortRef = useRef(priceSort);
  // Lot 2 : « Plus disponible ? » (lib/wish-alerts.ts), seulement avec les alertes du serveur.
  const alerts = useWishAlertsStatus();
  const [stockReport, setStockReport] = useState<StockReportTarget | null>(null);
  // Zoom à deux doigts sur place de la grande carte (retours du build 3) : la page ne défile pas pendant le pincement.
  const [zoomState, setZoomState] = useState<ZoomState>("idle");
  const { session, profile } = useAuth();
  // « Essayer » (croquis validé par le fondateur le 30 décembre 2026) : la cabine s'ouvre par-dessus la page
  // (components/tryon-window.tsx) ; tant qu'elle est là, rien d'autre ne s'ouvre d'ici.
  const tryon = useTryonEntry();
  const tryonOpen = useRef(false);
  tryonOpen.current = tryon.openFor !== null;
  // Parcours 3 : « Vous l'avez achetée ? » au retour de la boutique, pour la
  // grande carte et tous les « Voir chez … » des cartes (lib/use-purchase-question.ts) ;
  // jamais pour une pièce déjà au Vault, ni par-dessus une autre feuille.
  const purchase = usePurchaseQuestion({
    userId: session?.user.id ?? null,
    owned: (target) => bought.has(target.matchId),
    sheetOpen: correctionsOpen || stockReport !== null || sendTarget !== null || categoryTarget !== null || tryon.openFor !== null,
  });
  // Pays de la recherche, pour l'alerte de baisse de prix de « Garder » (lib/keep-alert.ts).
  const keepAlertCountry = searchCountryFrom(acceptLanguage());
  // Croquis 30 « Alertes de prix qui préviennent » (validé par le fondateur le 16 décembre 2026) : juste après le premier
  // « Garder » qui allume une alerte, « Gardée. On vous prévient si le prix baisse ? », puis la demande d'iOS ; une seule
  // fois (rien n'est proposé quand cet appareil a déjà répondu pour les alertes), jamais au lancement de l'app.
  const alertsPushOffer = usePushOffer("alerts");
  const saveAlertLine = useAlertLine(alertsPushOffer.offer);

  // Retours du build 5 (prix lu sur le site, lib/shop-offer.ts) : les prix lus arrivés pendant la visite (`arrivedOffers`)
  // s'écrivent sur leur carte, à sa place ; ils ne comptent dans l'ordre, les sections et les filtres qu'au geste de tri
  // ou de filtre suivant (`appliedOffers`, changeView). « Le moins cher » et la ligne des prix comptent tous les prix
  // affichés, lus compris (marksResult).
  const [arrivedOffers, setArrivedOffers] = useState<ReadonlyMap<string, ShopOffer>>(() => new Map());
  const [appliedOffers, setAppliedOffers] = useState<ReadonlyMap<string, ShopOffer>>(() => new Map());
  const readyResult = state.kind === "ready" ? state.result : null;
  const readyResultRef = useRef(readyResult);
  readyResultRef.current = readyResult;
  const result = readyResult ? withOffers(withOffers(readyResult, appliedOffers, "price"), arrivedOffers, "attach") : null;
  const marksResult = readyResult ? withOffers(readyResult, arrivedOffers, "price") : null;
  // Build 9 : la recherche faite dans le lecteur officiel a laissé sa trace sur ce téléphone (app iPhone ; ailleurs,
  // aucune lecture) : « Une autre pièce de cette vidéo › » sous « Votre pièce ». Lue dès le chargement d'une pièce rouverte
  // (simulateur du fondateur sur 2e5b8be, 26 décembre 2026 : le lien arrivait après les résultats et poussait toute la page).
  const anotherPiece = useAnotherPieceLookup(result?.searchId ?? (state.kind === "loading" ? state.searchId : null), Platform.OS === "ios");
  // Voie C (lot c) : l'indice désigne toutes les propositions de l'écran —
  // recherche visuelle d'abord, puis les sections du complément. Prix
  // d'abord (lib/price-first.ts) : sans choix de la personne, la grande carte
  // est la mieux classée avec un prix, d'abord dans la devise du pays de la
  // recherche (comme « Boutique à l'étranger ») — ou, rouverte depuis
  // « Récemment spottées », la proposition de la vignette ; une pièce déjà
  // gardée ou achetée passe devant.
  const startOptions: StartOptions = { country: searchCountryFrom(acceptLanguage()), matchId: matchId ?? null };
  // Relecture du lot : la grande carte de « Pertinence » se choisit sur les prix connus à l'ouverture (`openingResult`) ;
  // un prix lu compte au geste suivant pour le tri, les filtres et « Le moins cher », jamais pour changer la grande carte.
  // withOffers ne change jamais l'ordre : les indices sont les mêmes que dans `result`.
  const openingResult = readyResult ? withOffers(readyResult, arrivedOffers, "attach") : null;
  const bestIndex = openingResult ? bestProposalIndex(openingResult, startOptions.country) : 0;
  const startIndex = openingResult ? startIndexOf(choice, openingResult, startOptions) : 0;
  const selectedIndex = choice.chosen ?? startIndex;
  // Tri des résultats (lib/result-sort.ts) : en « Pertinence » sans filtre,
  // exactement l'écran d'avant. « Avec prix seulement » : les mêmes sections,
  // sans les propositions sans prix. La ligne des prix et « Le moins cher »
  // portent sur toutes les propositions, boutiques arrivées ensuite
  // comprises. Tri par prix : la grande carte est celle du tri (layout.bigCard).
  const layout = resultLayout(result ?? NO_LISTS, view, { selectedIndex, pickedInPriceList, country: startOptions.country });
  // « Le moins cher », « Le plus cher » et « N offres · à partir de » : sur tous les prix affichés, lus par nous compris.
  // Build 8 (l'attente qui se remplit, lib/shops-wave.ts) : rien de cela tant que les autres boutiques sont attendues
  // (elles pourraient le démentir) ; la ligne grise dit alors « D'autres boutiques arrivent… ».
  const stockOnly = { inStockOnly: view.inStockOnly === true };
  const shopsAwaited = shopsPending(result);
  // Build 8 (temps 3) : la rangée des mentions de la grande carte, réservée pendant l'attente des boutiques (même vide, au
  // décalage de « Le moins cher ») puis gardée toute la visite : la pastille qui arrive ne fait rien descendre.
  const [marksKeptBefore, setMarksKeptBefore] = useState(false);
  const marksKept = marksRowReserved({ reservedBefore: marksKeptBefore, awaited: shopsAwaited, priceSort: priceSort !== null });
  useEffect(() => {
    if (marksKept) setMarksKeptBefore(true);
  }, [marksKept]);
  const priceMarks = priceMarksHeld(result)
    ? { summary: null, cheapest: null, mostExpensive: null }
    : {
        summary: priceSummary(marksResult ?? NO_LISTS, startOptions.country, stockOnly),
        cheapest: cheapestIndex(marksResult ?? NO_LISTS, startOptions.country, stockOnly),
        mostExpensive: mostExpensiveIndex(marksResult ?? NO_LISTS, startOptions.country, stockOnly),
      };
  const bigIndex = priceSort && layout.bigCard !== null ? layout.bigCard : selectedIndex;
  const piece = result ? (allPieces(result)[bigIndex] ?? null) : null;
  // Recette dans le simulateur (retours du fondateur sur le build 11, point 33) : sous le prix de la grande carte, la
  // ligne « N offres · à partir de X » parle de CETTE pièce, dans SA devise (lib/result-sort.ts, pieceOfferSummary) ;
  // jamais la devise dominante d'autres propositions (« 1 offre · 1 250 € » sous une pièce à 89,50 dollars US). Mêmes garde-fous
  // que la ligne d'avant : rien tant que les boutiques sont attendues.
  const heroSummary = priceMarksHeld(result) ? null : pieceOfferSummary(marksResult ?? NO_LISTS, bigIndex, startOptions.country, stockOnly);
  // Place de chaque proposition pour les statistiques du clic, dans la disposition de l'écran.
  const placements: ReadonlyMap<number, ClickPlacement> = result ? clickPlacements(result, startIndex) : new Map();

  // Retours du build 5 : un prix lu arrive (grande carte, carte à l'écran, relecture) — jamais d'une autre devise.
  function receiveOffers(offers: ReadonlyMap<string, ShopOffer>) {
    const accepted = [...offers].flatMap(([id, offer]) => {
      const kept = offerForCountry(offer, startOptions.country);
      return kept ? [[id, kept] as const] : [];
    });
    if (accepted.length === 0) return;
    setArrivedOffers((previous) => {
      const fresh = accepted.filter(([id]) => !previous.has(id));
      return fresh.length === 0 ? previous : new Map([...previous, ...fresh]);
    });
  }
  // Les tailles lues sur la page de la boutique, par proposition (components/shop-sizes.tsx).
  const [arrivedSizes, setArrivedSizes] = useState<ReadonlyMap<string, ShopSizes>>(() => new Map());
  const receiveSizes = (matchId: string, sizes: ShopSizes) => setArrivedSizes((previous) => (previous.has(matchId) ? previous : new Map([...previous, [matchId, sizes]])));
  const receiveOffersRef = useRef(receiveOffers);
  receiveOffersRef.current = receiveOffers;
  const receiveOffer = (matchId: string, offer: ShopOffer) => receiveOffersRef.current(new Map([[matchId, offer]]));

  // Les cartes affichées sans prix demandent leur prix (GET …/offer) : seulement celles qui sont à l'écran, 2 à la fois,
  // 24 par écran au plus, une seule fois chacune (lib/shop-offer.ts), et seulement si la recherche porte `shopOffers`
  // (devant un ancien serveur ou l'interrupteur éteint, rien ne part). Les cartes se signalent (OfferWatchContext).
  const offerWatcher = useRef<{ watch: (matchId: string, node: View | null) => void; check: () => void; stop: () => void } | null>(null);
  const windowHeightRef = useRef(windowHeight);
  windowHeightRef.current = windowHeight;
  if (!offerWatcher.current) {
    const watched = new Map<string, View>();
    const queue = createOfferQueue(fetchProductMatchOffer, (matchId, offer) => receiveOffersRef.current(new Map([[matchId, offer]])));
    let timer: ReturnType<typeof setTimeout> | null = null;
    const run = () => {
      timer = null;
      for (const [matchId, node] of watched) {
        if (queue.has(matchId)) {
          watched.delete(matchId);
          continue;
        }
        node.measureInWindow((_x, y, _width, height) => {
          if (!(height > 0) || y >= windowHeightRef.current || y + height <= 0 || !watched.has(matchId)) return;
          watched.delete(matchId);
          queue.enqueue(matchId);
        });
      }
    };
    const check = () => {
      if (timer === null) timer = setTimeout(run, 250);
    };
    offerWatcher.current = {
      watch: (matchId, node) => {
        if (node) {
          watched.set(matchId, node);
          check();
        } else watched.delete(matchId);
      },
      check,
      stop: () => {
        if (timer !== null) clearTimeout(timer);
        watched.clear();
        queue.stop();
      },
    };
  }
  useEffect(() => () => offerWatcher.current?.stop(), []);
  const offerWatch = result?.shopOffers ? offerWatcher.current.watch : null;
  function onListScroll(event: NativeSyntheticEvent<NativeScrollEvent>) {
    // La page défile sous le doigt : la photo venue de « Récemment spottées » ne reste pas au-dessus d'elle.
    if (Math.abs(event.nativeEvent.contentOffset.y) > 2) dropFlight();
    heroReveal.onScroll(event);
    glideTail.sample(event);
    if (offerWatch) offerWatcher.current?.check();
  }

  // La grande carte a changé (une autre touchée, ou « vos mots » sans geste) :
  // le lien de secours « navigateur a bloqué » et l'erreur d'une action
  // parlaient de l'ancienne (relecture F7).
  const pieceId = piece?.id ?? null;
  useEffect(() => {
    setBlockedMerchantUrl(null);
    setActionError(null);
  }, [pieceId]);

  // Retours du build 4 (barre du bas) : chargement, erreur, « rien trouvé » et la liste des résultats sont des pages
  // différentes, chacune sa vue qui défile ; la nouvelle s'ouvre en haut, la position lue par la loupe repart donc de 0
  // à chaque changement de page (lib/result-tab-bar.ts, resultPage ; sinon la loupe croirait la page encore descendue).
  const failurePage = !result || result.status === "failed" || !piece;
  const page = resultPage(state.kind, failurePage);
  useEffect(() => {
    heroReveal.resetPosition();
  }, [page]);
  // Ouverte en touchant une photo de « Récemment spottées » : elle grandit jusqu'à la grande image (components/photo-flight.tsx).
  const fromPhoto = entree === PHOTO_ENTRY;
  const landing = useLanding(fromPhoto, page, !anotherPiece.pending);
  // Une autre proposition touchée : sa photo monte jusqu'à la grande image (components/photo-swap.tsx).
  const photoSwap = usePhotoSwap(landing.hero);
  const touchedTile = useRef<(() => Place | null) | null>(null);
  const [liftTile] = useState(() => (tile: () => Place | null) => void (touchedTile.current = tile));

  // Résultat absent de la mémoire (rouvert depuis « Récemment spottées »,
  // page rechargée) : relu sur le serveur, sans relancer d'identification.
  const pendingSearchId = state.kind === "loading" ? state.searchId : null;
  useEffect(() => {
    if (!pendingSearchId) return;
    let cancelled = false;
    // Une photo grandit encore jusqu'ici (lib/photo-flight.ts) : la page s'écrit quand elle est posée.
    Promise.all([loadSpotResult(pendingSearchId), flightLanded()])
      .then(([loaded]) => !cancelled && setState({ kind: "ready", result: withLaunchExtras(loaded) }))
      .catch(() => !cancelled && setState({ kind: "error", searchId: pendingSearchId }));
    return () => {
      cancelled = true;
    };
  }, [pendingSearchId]);

  // Relu sur le serveur : « Gardée » et « Ajoutée au Vault » sur ce que la
  // personne a déjà rangé (lot « Retrouver ses pièces », lib/owned-marks.ts).
  // Simulateur du fondateur sur 5e8f1b9 (26 décembre 2026 : rouverte, une pièce gardée montrait d'abord « Garder », puis rejouait
  // son remplissage) : su avant de dessiner, le signet est plein d'emblée ; `shelved`, su plus tard, il le devient sans rien jouer.
  const owned = result?.owned;
  const [ownedRead, setOwnedRead] = useState<typeof owned>(undefined);
  const [shelved, setShelved] = useState<Set<string>>(new Set());
  if (owned && owned !== ownedRead) {
    setOwnedRead(owned);
    setShelved((previous) => withIds(previous, owned.kept.filter((id) => !kept.has(id))));
    setKept((previous) => withIds(previous, owned.kept));
    setBought((previous) => withIds(previous, owned.bought));
    // Essai dans le simulateur du 28 décembre 2026 : l'alerte réglée avant de fermer l'app est su avant de dessiner, elle
    // aussi ; ce que la personne a changé pendant cette visite reste devant.
    const alertsRead = owned.alerts ?? [];
    if (alertsRead.length > 0) {
      setKeptWishes((previous) => new Map([...alertsRead.map((read) => [read.productMatchId, keptEarlier(read)] as const), ...previous]));
      setKeptAlerts((previous) => new Map([...alertsRead.map((read) => [read.productMatchId, read] as const), ...previous]));
    }
  }

  // Charte d'homogénéité (R17, 16 décembre 2026) : plus de vibration à l'arrivée d'un résultat (iOS la garde pour ce
  // qui est enregistré : « Garder », « Je l'ai achetée »).

  // Build 7 : venue de l'attente, VoiceOver dit le nombre de propositions, en file d'attente (une fois).
  const arrivalAnnounced = useRef(false);
  useEffect(() => {
    if (!fromWaiting || arrivalAnnounced.current || result?.status !== "success") return;
    arrivalAnnounced.current = true;
    const shown = shownProposalCount(layout);
    if (Platform.OS === "ios" && shown > 0) AccessibilityInfo.announceForAccessibilityWithOptions(t.result.count(shown, result.query), { queue: true });
  }, [result?.status]);

  // Build 8 (temps 3) : les boutiques arrivées, une annonce en file d'attente — la phrase du verdict s'annonce elle-même
  // en paraissant (components/verdict-line.tsx) ; sans verdict, le nouveau nombre de propositions. Écran devant seulement.
  const shopsWereAwaited = useRef(shopsAwaited);
  const resultNavigation = useNavigation();
  useEffect(() => {
    const wasAwaited = shopsWereAwaited.current;
    shopsWereAwaited.current = shopsAwaited;
    const shown = shownProposalCount(layout);
    const announce = shopsArrivalAnnouncement({ wasAwaited, awaited: shopsAwaited, verdictShown: verdictLineShown(result?.verdict), count: shown, focused: resultNavigation.isFocused() });
    if (announce === "count" && Platform.OS === "ios") AccessibilityInfo.announceForAccessibilityWithOptions(t.result.count(shown, result?.query), { queue: true });
  }, [shopsAwaited]);

  // Une fois, au premier affichage : la copie du lancement est oubliée.
  useEffect(() => {
    if (!fromLaunch.current || state.kind !== "ready") return;
    rememberLaunchExtras(state.result);
    clearLastSpotResult();
  }, []);

  // Boutiques ensuite (lib/spot-shops.ts) : la ligne « Recherche dans
  // d'autres boutiques… », puis les boutiques ajoutées dessous — ou la ligne
  // retirée, sans message. La demande est celle partie avec la réponse du
  // lancement (ou, résultat relu encore en attente, une nouvelle). La grande
  // carte ne change pas (complement.late, lib/price-first.ts).
  const shopsSearchId = result && shopsPending(result) ? result.searchId : null;
  useEffect(() => {
    if (!shopsSearchId) return;
    let active = true;
    void requestShops(shopsSearchId, (signal) => fetchShops(shopsSearchId, signal)).then((outcome) => {
      if (!active) return;
      // Retours du build 5 : la pièce chez sa marque arrive avec les boutiques (brandArrival, plus bas).
      brandArrivalRef.current(shopsSearchId, outcome);
      // Retours du build 5 : un prix lu entre-temps sur une proposition déjà affichée s'écrit sur sa carte, sans rien déplacer.
      if (outcome.kind === "added") receiveOffersRef.current(offersOfSearch(outcome.search, startOptions.country));
      setState((current) => (current.kind === "ready" ? { kind: "ready", result: afterShops(current.result, shopsSearchId, outcome) } : current));
    });
    return () => {
      active = false;
    };
  }, [shopsSearchId]);

  /** Retours du build 5 : la pièce chez sa marque arrive avec les boutiques. Seule exception à « les boutiques ne font
   * jamais défiler l'écran » : si le membre n'a rien touché et qu'elle devient la grande carte, l'écran remonte la montrer
   * et VoiceOver l'annonce (comme pour les mots) ; après un geste, rien ne bouge (la grande carte d'office est figée au
   * premier geste) ; trié par prix, rien n'est déplacé ni montré. */
  function brandArrival(searchId: string, outcome: ShopsOutcome) {
    const before = readyResultRef.current;
    if (!before || priceSortRef.current || choiceRef.current.chosen !== null) return;
    const after = afterShops(before, searchId, outcome);
    const startBefore = allPieces(before)[startIndexOf(choiceRef.current, before, startOptions)];
    const startAfter = allPieces(after)[startIndexOf(choiceRef.current, after, startOptions)];
    if (startAfter && startAfter.brandShop === true && startAfter.id !== startBefore?.id) setTimeout(() => heroReveal.revealHero(startAfter.name), 0);
  }
  const brandArrivalRef = useRef(brandArrival);
  brandArrivalRef.current = brandArrival;

  // La requête des boutiques arrive après le premier affichage : gardée comme celle du lancement (résultat rouvert).
  const lateQuery = result?.complement?.late ? result.complement.query : null;
  useEffect(() => {
    if (result && lateQuery) rememberLaunchExtras(result);
  }, [lateQuery]);

  // Relecture des grandes images (lot « vitrine », retours du build 3) : une
  // fois les boutiques arrivées (et de nouveau après la recherche par les
  // mots), tant qu'une des 8 premières propositions « shopping » ou « words »
  // n'a pas de grande image, la recherche est relue sur notre serveur (route
  // existante) à +6 s, +16 s puis +34 s, seulement tant que l'écran est ouvert
  // (la dernière : une boutique lente répond après 16 s, et le serveur peut
  // finir jusqu'à 32 s après la recherche ; la photo restait floue). Seules
  // les grandes images arrivées sont reprises (withHdImages) : ni l'ordre, ni
  // les filtres, ni la grande carte ne bougent. Erreur réseau : ignorée.
  const hdRereadSearchId = result && !shopsPending(result) && hdRereadDue(result) ? result.searchId : null;
  const hdRereadRound = result?.complement?.words.length ?? 0;
  useEffect(() => {
    if (!hdRereadSearchId) return;
    const controller = new AbortController();
    const reread = () => {
      fetchSearch(hdRereadSearchId, controller.signal)
        .then((search) => {
          if (controller.signal.aborted) return;
          // Retours du build 5 : les prix lus depuis (grande carte, autres cartes, autres membres) s'écrivent sur leur carte.
          receiveOffersRef.current(offersOfSearch(search, startOptions.country));
          setState((current) => {
            if (current.kind !== "ready") return current;
            const next = withHdImages(current.result, search);
            return next === current.result ? current : { kind: "ready", result: next };
          });
        })
        .catch(() => {});
    };
    const timers = [setTimeout(reread, 6000), setTimeout(reread, 16000), setTimeout(reread, 34000)];
    return () => {
      timers.forEach(clearTimeout);
      controller.abort();
    };
  }, [hdRereadSearchId, hdRereadRound]);

  // Lien vidéo sans prix : une fois la recherche visuelle et les boutiques
  // connues, aucune proposition avec un prix — la recherche avec la
  // description part d'elle-même (la même que « Chercher »), une seule fois
  // par recherche (claimAutoTextSearch : nouveau rendu, écran rouvert ou
  // second écran ne la relancent pas). Un prix quelque part : rien ne part.
  const autoTextDue = autoWords !== null && autoText === "idle" && autoTextSearchDue(result);
  const autoTextSearchId = autoTextDue ? (result?.searchId ?? null) : null;
  useEffect(() => {
    if (!autoTextSearchId) return;
    setAutoText(claimAutoTextSearch(autoTextSearchId) ? "running" : "done");
  }, [autoTextSearchId]);

  // Le verdict (lot « verdict », lib/verdict.ts) : verdict_shown une fois par
  // résultat affiché, et de nouveau si son niveau change (boutiques arrivées ensuite).
  const verdictTracked = useRef<{ searchId: string | null; level: VerdictLevel } | null>(null);
  const verdictLevel = result?.verdict?.level ?? null;
  const verdictSearchId = result?.searchId ?? null;
  useEffect(() => {
    const next = verdictToTrack(verdictSearchId, result?.verdict, verdictTracked.current);
    if (!next) return;
    verdictTracked.current = next;
    track("verdict_shown", { level: next.level });
  }, [verdictSearchId, verdictLevel]);

  // Seconde main de luxe (lib/luxury-resale.ts) : luxury_resale_shown une fois
  // par résultat affiché qui montre l'entrée, et quand elle apparaît avec les
  // boutiques arrivées ensuite (mémoire par recherche, comme le verdict).
  const luxuryResaleTracked = useRef<string | null | undefined>(undefined);
  const luxuryResaleShown = result?.status === "success" && result.luxuryResale !== undefined;
  useEffect(() => {
    const next = luxuryResaleToTrack(verdictSearchId, luxuryResaleShown ? result?.luxuryResale : undefined, luxuryResaleTracked.current);
    if (!next) return;
    luxuryResaleTracked.current = next.searchId;
    track("luxury_resale_shown", { sites_count: next.sitesCount });
  }, [verdictSearchId, luxuryResaleShown]);

  useScrollToEndOnKeyboard(scrollRef, result?.complement?.suggestText === true);

  // Messagerie pas encore lue (site rechargé sur cet écran) : lue une fois ici.
  // Les alertes aussi (lot 2) : « Plus disponible ? » n'apparaît qu'avec elles.
  useEffect(() => {
    if (!messagesStatus().enabled) fetchMessagesStatus().catch(() => {});
    if (!wishAlertsStatus().available) fetchWishAlertsStatus().catch(() => {});
  }, []);

  // ---- Corrections (lot 4 ter) : recadrer, autres moments, choisir l'image soi-même ----

  const corrections = useCorrections(result, setActionError);
  // La feuille se referme avant d'ouvrir l'écran suivant (sinon elle resterait par-dessus).
  const fromSheet = (action: Action): Action => ({
    ...action,
    onPress: () => {
      setCorrectionsOpen(false);
      action.onPress();
    },
  });

  // ---- Actions sur une proposition ----

  function updateChoice(change: (current: BigCardChoice) => BigCardChoice) {
    const next = change(choiceRef.current);
    choiceRef.current = next;
    setChoice(next);
  }

  /** Agir sur la grande carte la retient (relecture ORD-1, E1, F1) : elle ne
   * change plus d'elle-même, même si « vos mots » répondent pendant qu'une
   * feuille est ouverte ; la règle annoncée ne vaut que sans aucun geste. */
  function holdPiece() {
    // Tri par prix : la carte du tri en grand est retenue elle (et non celle de « Pertinence ») ; elle ne bouge plus.
    if (priceSort) {
      if (pickedInPriceList && selectedIndex === bigIndex) return;
      updateChoice((current) => chooseCard(current, bigIndex, startIndex, placements.get(bigIndex)));
      setPickedInPriceList(true);
      return;
    }
    updateChoice((current) => holdCard(current, startIndex));
  }

  async function handleOpenMerchant() {
    const url = piece?.affiliateUrl ?? piece?.merchantUrl;
    if (!piece || !url) return;
    holdPiece();
    setBlockedMerchantUrl(null);
    // Où la personne l'a trouvée : la place notée quand elle l'a touchée, sinon la grande carte d'office.
    const placement = (selectedIndex === bigIndex ? choice.placement : null) ?? placements.get(bigIndex);
    // Parcours 3 : le retour de la boutique est guetté pour CETTE pièce (« Vous l'avez achetée ? »).
    const outcome = await purchase.watch.open(
      merchantContextFor(piece),
      () => openMerchantLink({ matchId: piece.real ? piece.id : null, url, context: merchantContextFor(piece), placement, mark: merchantMarkFor(piece) }),
      piece
    );
    if (outcome.blocked) setBlockedMerchantUrl(outcome.url ?? url);
  }

  async function handleKeep() {
    if (!piece || unkeepBusy !== null) return;
    holdPiece();
    setActionError(null);
    // Point 7 : « Gardée » touchée retire la pièce des Envies, avec « Annuler ».
    if (kept.has(piece.id)) return void handleUnkeep(piece);
    noticeToShow.current = piece.id;
    // Retirée il y a moins de 4 s : la garder de nouveau annule le retrait (comme keepPiece), et « Gardée » remplace
    // « Retirée de vos Envies · Annuler », dont le bouton ne ferait plus rien.
    const pendingWish = pendingUnkeep.current.get(piece.id);
    if (pendingWish && removals.cancel("wish", pendingWish)) return void showToast(t.result.kept);
    if (await keepPiece(piece, "save")) return;
    setActionError(t.result.keepError);
    // La page est sous la cabine : le message court passe au-dessus.
    if (tryonOpen.current) showToast(t.result.keepError);
  }

  /** Le message de « Garder » vient d'arriver : le signet finit de se remplir, puis la page le fait voir s'il est derrière la
   * barre du bas. Une seule fois par « Garder » : rien ne bouge quand on revient à une pièce déjà gardée. */
  function onKeptNoticeLayout(event: LayoutChangeEvent) {
    if (!piece || noticeToShow.current !== piece.id) return;
    noticeToShow.current = null;
    const { y, height } = event.nativeEvent.layout;
    const below = resultBottomSpace(insets.bottom, barHeight);
    setTimeout(() => heroReveal.revealNotice({ top: y, height }, below), reduceMotionNow() ? 0 : keepFill.fill);
  }

  /** Point 7 (retours du fondateur sur le build 11) : retirer une pièce gardée de vos Envies, depuis la page (sa case
   * « Gardée », ou l'appui long sur une carte). « Garder » revient tout de suite ; « Annuler » (4 s) ou un échec remet
   * « Gardée », la ligne « Ajoutée à vos Envies » et l'état de son alerte tels qu'ils étaient. */
  async function handleUnkeep(target: Piece) {
    if (unkeepBusy !== null) return;
    let knownWish = keptWishes.get(target.id) ?? null;
    let noticeShown = keptSaved.has(target.id);
    // Recette du build 12 : « Garder » touchée juste avant n'a pas fini ; le retrait l'attend, la case occupée. « Garder »
    // en échec : la pièce n'est pas gardée (« Garder » est déjà revenu), rien à retirer.
    const keeping = keepsInFlight.current.get(target.id);
    if (keeping) {
      unkeepAfterKeep.current.add(target.id);
      setUnkeepBusy(target.id);
      const saved = await keeping;
      unkeepAfterKeep.current.delete(target.id);
      setUnkeepBusy(null);
      if (!saved) return;
      knownWish = saved;
      noticeShown = true;
    }
    const without = (previous: Set<string>) => {
      const next = new Set(previous);
      next.delete(target.id);
      return next;
    };
    await unkeepPiece(target, {
      wishId: knownWish?.wishId ?? null,
      onBusy: (busy) => setUnkeepBusy(busy ? target.id : null),
      onRemoved: (wishId) => {
        pendingUnkeep.current.set(target.id, wishId);
        setKept(without);
        setKeptSaved(without);
        setKeptWishes((previous) => {
          const next = new Map(previous);
          next.delete(target.id);
          return next;
        });
      },
      onRestored: () => {
        pendingUnkeep.current.delete(target.id);
        setKept((previous) => new Set(previous).add(target.id));
        if (noticeShown) setKeptSaved((previous) => new Set(previous).add(target.id));
        if (knownWish) setKeptWishes((previous) => new Map(previous).set(target.id, knownWish));
      },
      onSent: () => {
        pendingUnkeep.current.delete(target.id);
      },
    });
  }

  /** L'appui long sur une carte (R4) : « Garder » cette pièce-là, sans toucher à la grande carte ; un message court
   * le dit (la carte n'a pas la ligne « Ajoutée à vos Envies » de la grande carte). */
  async function keepCard(target: Piece) {
    if (kept.has(target.id)) return;
    if (await keepPiece(target, "save")) showToast(t.result.kept);
    else showToast(t.result.keepError);
  }

  /** Garder `piece` : la grande carte (« Garder »), ou la pièce visée par
   * « Vous l'avez achetée ? », sans toucher à la grande carte. Une fois
   * l'Envie créée, son alerte de baisse de prix s'allume si la pièce le
   * permet (Parcours 3, lib/keep-alert.ts : jamais l'interrupteur des
   * Réglages) ; un refus de l'alerte ne défait jamais « Garder », et le
   * message s'affiche ensuite une seule fois (VoiceOver). null : l'Envie n'a
   * pas pu être créée. `asked` : l'alerte vient d'être choisie sur la ligne de la pièce ; c'est elle, pas celle
   * d'office, qui est enregistrée (elle propose elle-même les notifications). */
  async function keepPiece(shown: Piece, origin: KeepAlertOrigin, asked?: AlertLineChoice): Promise<KeptWish | null> {
    // Point 7 (retours du fondateur sur le build 11) : retirée il y a moins de 4 s (« Annuler » encore possible) : la
    // garder de nouveau (« Garder », l'appui long, « Publier sur mon profil »…), c'est annuler le retrait ; son Envie
    // revient telle quelle, avec son alerte (rien n'est créé, et le retrait ne part plus à la fin du message).
    const pendingWish = pendingUnkeep.current.get(shown.id);
    if (pendingWish && removals.cancel("wish", pendingWish)) return keptWishes.get(shown.id) ?? { wishId: pendingWish, alert: "none" };
    const settle = startKeep(shown.id);
    const touchedAt = Date.now();
    // Retours du build 5 : le prix lu par nous n'est pas recopié dans l'Envie (ni dans son alerte) : la pièce telle que Google l'a donnée.
    const piece = withoutReadPrice(shown);
    setKept((prev) => new Set(prev).add(piece.id));
    try {
      const wish = await addToWishlist(piece);
      // Charte d'homogénéité (R17, 16 décembre 2026) : la vibration « enregistré » d'iOS, une fois l'Envie créée (la même
      // que l'enregistrement d'une publication, components/post-card.tsx), jamais au toucher.
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      const alert = !wish ? null : asked ? await saveAlertLine(wish.id, asked, null, { quiet: true }).catch(() => null) : await turnOnKeepAlert(wish.id, piece, { country: keepAlertCountry, bought: bought.has(piece.id) }, origin).catch(() => null);
      const saved: KeptWish = { wishId: wish?.id ?? null, alert: alert ? "on" : "none" };
      setKeptWishes((prev) => new Map(prev).set(piece.id, saved));
      if (alert) setKeptAlerts((prev) => new Map(prev).set(piece.id, alert));
      setKeptSaved((prev) => new Set(prev).add(piece.id));
      // Croquis 30 : « Garder » touché (pas la question « Vous l'avez achetée ? », déjà une feuille), alerte allumée : le
      // seuil que le serveur a fixé dit sous quel prix la notification partira.
      // Recette du build 12 : pas pour une pièce dont « Gardée » a déjà été touchée (le retrait attend cette Envie).
      // Jamais depuis la cabine de l'essayage : une feuille de la page ne peut pas s'ouvrir dessous.
      if (origin === "save" && !asked && alert && !tryonOpen.current && !unkeepAfterKeep.current.has(piece.id)) {
        const below = alert.targetPrice !== null && alert.targetCurrency ? formatPrice(alert.targetPrice, alert.targetCurrency, getActiveLocale()) : null;
        alertsPushOffer.offer({ title: t.wishAlerts.keepPushOfferTitle, body: t.wishAlerts.keepPushOfferBody(below), hint: null });
      }
      settle(saved);
      // L'écho : le signet finit de se remplir, puis l'icône Profil prend le bronze un instant (c'est là que la pièce est rangée).
      if (origin === "save" && !unkeepAfterKeep.current.has(piece.id)) setTimeout(echoKept, reduceMotionNow() ? 0 : Math.max(0, keepFill.fill - (Date.now() - touchedAt)));
      return saved;
    } catch {
      setKept((prev) => {
        const next = new Set(prev);
        next.delete(piece.id);
        return next;
      });
      settle(null);
      return null;
    }
  }

  /** Recette du build 12 : note que « Garder » est en train de créer l'Envie de `id` (keepsInFlight) ; la fonction
   * rendue dit comment ça s'est fini (l'Envie gardée, ou null) à un retrait qui l'attendrait. */
  function startKeep(id: string): (saved: KeptWish | null) => void {
    let finish: (saved: KeptWish | null) => void = () => {};
    const running = new Promise<KeptWish | null>((resolve) => {
      finish = resolve;
    });
    keepsInFlight.current.set(id, running);
    return (saved) => {
      if (keepsInFlight.current.get(id) === running) keepsInFlight.current.delete(id);
      finish(saved);
    };
  }

  /** « Je l'ai achetée » (retours du fondateur sur le build 11, 16 décembre 2026, point 5 et capture 05 : le sous-menu
   * des catégories s'ouvrait par-dessus le premier menu, « moche, à refaire ») : le menu se referme, puis la feuille
   * commune « Dans quelle catégorie ? » monte (components/category-sheet.tsx) ; la catégorie choisie vise la pièce du
   * menu ouvert, jamais celle affichée au moment du choix. `hold` : la grande carte (elle ne change plus d'elle-même). */
  function openCategories(target: Piece, hold: boolean) {
    afterMenuCloses(() => setCategoryTarget({ piece: target, hold }));
  }

  async function handleBought(target: Piece, category: VaultCategory) {
    if (bought.has(target.id)) return;
    setActionError(null);
    try {
      const added = await addVaultItemFromMatch({ title: pieceTitle(target.name), imageUrl: target.imageUrl, category, productMatchId: target.id });
      setBought((prev) => new Set(prev).add(target.id));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      // Parcours 3 (correction au passage) : déjà là, le serveur le dit ; le Vault est prévenu, comme depuis la fiche d'une Envie.
      showToast(added.alreadyInVault === true ? t.retrouverPieces.alreadyInVault : t.result.boughtToast);
      vaultChanged();
    } catch {
      setActionError(t.result.boughtError);
    }
  }

  /** Parcours 3 : « Activer l'alerte » (question) pour une pièce gardée pendant cette visite. */
  async function turnOnAlertFor(target: Piece): Promise<boolean> {
    const wishId = keptWishes.get(target.id)?.wishId;
    if (!wishId) return false;
    const on = await turnOnKeepAlert(wishId, target, { country: keepAlertCountry, bought: bought.has(target.id) }, "question");
    if (on) {
      setKeptWishes((prev) => new Map(prev).set(target.id, { wishId, alert: "on" }));
      setKeptAlerts((prev) => new Map(prev).set(target.id, on));
    }
    return on !== null;
  }

  /** L'alerte allumée d'une pièce gardée (null : aucune, coupée, ou pièce retirée). */
  function knownAlert(id: string): WishAlertState | null {
    return keptWishes.get(id)?.alert === "on" ? (keptAlerts.get(id) ?? null) : null;
  }

  /** Ce que dit la ligne de l'alerte sous la grande carte ; null : pas de ligne (pas de prix, ou pièce que les alertes ne
   * suivent pas). */
  function alertLineOf(target: Piece): { price: number; soldOut: boolean; state: AlertLineState } | null {
    if (target.priceFrom === null || !keepAlertAllowed(alerts, target, { country: keepAlertCountry, bought: bought.has(target.id) })) return null;
    const soldOut = target.inStock === false;
    return { price: target.priceFrom, soldOut, state: alertLineState(knownAlert(target.id), target.priceFrom, soldOut) };
  }

  /** Retour du fondateur sur le build 15 (point 10 ; croquis validé le 28 décembre 2026) : l'alerte choisie sur la ligne de la
   * pièce (components/price-alert-card.tsx). Pas encore gardée : elle l'est au passage, avec cette alerte-là. Rend null
   * une fois enregistrée, ou la phrase de l'erreur. */
  async function setAlertFromPage(target: Piece, choice: AlertLineChoice): Promise<string | null> {
    try {
      const known = keptWishes.get(target.id) ?? (await keepsInFlight.current.get(target.id)) ?? null;
      let wishId = known?.wishId ?? null;
      let before = knownAlert(target.id);
      // Retirée il y a moins de 4 s (« Annuler » encore possible) : la vouloir prévenue, c'est annuler le retrait (keepPiece).
      const removed = pendingUnkeep.current.get(target.id);
      if (!wishId && removed && removals.cancel("wish", removed)) {
        wishId = removed;
        before = keptAlerts.get(target.id) ?? null;
      }
      if (!wishId) {
        if (!kept.has(target.id)) return (await keepPiece(target, "save", choice))?.alert === "on" ? null : t.wishAlerts.saveError;
        // Gardée avant cette visite, sur un serveur qui n'en dit pas l'Envie : il rend la même Envie (comme `publishPiece`), et son alerte d'aujourd'hui.
        wishId = (await addToWishlist(withoutReadPrice(target)))?.id ?? null;
        if (!wishId) return t.wishAlerts.saveError;
        before = await fetchWishAlert(wishId);
      }
      const saved = await saveAlertLine(wishId, choice, before);
      setKeptAlerts((prev) => new Map(prev).set(target.id, saved));
      setKeptWishes((prev) => new Map(prev).set(target.id, { wishId, alert: bellOn(saved) ? "on" : "off" }));
      return null;
    } catch (error) {
      return watchErrorMessage(error);
    }
  }

  /** « Régler l'alerte », sous la grande carte : la feuille de la cloche, la même que dans les Envies. */
  function editAlertFor(target: Piece) {
    const wishId = keptWishes.get(target.id)?.wishId;
    if (!wishId) return;
    setAlertTarget({ pieceId: target.id, wish: { id: wishId, title: target.name } });
    setAlertSheetOpen(true);
  }

  /** Parcours 3 : « Couper l'alerte », dans la question. */
  async function turnOffAlertFor(target: Piece): Promise<boolean> {
    const wishId = keptWishes.get(target.id)?.wishId;
    if (!wishId) return false;
    const off = await turnOffKeepAlert(wishId);
    if (off) setKeptWishes((prev) => new Map(prev).set(target.id, { wishId, alert: "off" }));
    return off;
  }

  /** Parcours 3 : ce que « Vous l'avez achetée ? » fait pour la pièce visée —
   * celle de la carte touchée, jamais la grande carte affichée au retour. */
  function questionActionsFor(target: QuestionTarget): PurchaseQuestionActions | null {
    const touched = target.piece;
    if (!touched) return null;
    const keptWish = keptWishes.get(touched.id);
    return {
      addToVault: async (category) => {
        const outcome = await addToVaultFromQuestion({ matchId: touched.id, title: pieceTitle(touched.name), imageUrl: touched.imageUrl }, category, { add: addVaultItemFromMatch, changed: vaultChanged });
        if (outcome.kind === "added") {
          setBought((prev) => new Set(prev).add(touched.id));
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        }
        return outcome;
      },
      noStep: () =>
        noStepFor({
          kept: kept.has(touched.id),
          wishKnown: Boolean(keptWish?.wishId),
          alertPossible: keepAlertAllowed(alerts, touched, { country: keepAlertCountry, bought: bought.has(touched.id) }),
          alertOn: keptWish?.alert === "on",
        }),
      keep: async () => {
        const saved = await keepPiece(touched, "question");
        return saved ? saved.alert === "on" : null;
      },
      turnOnAlert: () => turnOnAlertFor(touched),
      turnOffAlert: () => turnOffAlertFor(touched),
    };
  }

  /** « Plus », la ligne « Signalé : … » et l'appui long sur une carte : le menu du signalement de CETTE pièce. */
  function reportActions(target: Piece): MenuAction[] {
    return feedbackMenu(target.id, reportedFor(target), (reason) => setFeedbackOverrides((previous) => new Map(previous).set(target.id, reason)));
  }

  /** L'appui long sur une carte (R4) : les actions de la rangée de la grande carte, pour cette pièce (« Garder »,
   * « Envoyer », puis ce que contient « Plus » : « Je l'ai achetée », « Partager », le signalement). */
  function cardMenu(target: Piece): MenuAction[] {
    return [
      // Point 7 : gardée, l'appui long propose de la retirer (avec « Annuler »), comme la case « Gardée ».
      kept.has(target.id)
        ? { key: "keep", label: t.wishlistItem.remove, systemImage: "minus.circle", onPress: () => void handleUnkeep(target) }
        : { key: "keep", label: t.result.keep, systemImage: "bookmark", onPress: () => void keepCard(target) },
      { key: "send", label: t.sendSheet.title, systemImage: "paperplane", onPress: () => setSendTarget({ piece: target, from: priceSort ? "price_list" : "section" }) },
      ...moreActions(target, false),
    ];
  }

  /** « Plus » sous la grande carte (croquis 39 : « Garder · Envoyer · Plus ») et la fin de l'appui long sur une carte :
   * « Je l'ai achetée » (la feuille des catégories, une fois ce menu refermé ; la question « Vous l'avez achetée ? »
   * reste au retour de la boutique),
   * « Partager » (la page look quand elle est possible), puis le signalement d'une vraie proposition. `hold` : la
   * grande carte (elle ne change plus d'elle-même ensuite). Sur le site, pas de « Partager » dans ce menu : sa feuille
   * de repli lancerait le partage hors du geste, que le navigateur refuserait (lib/wish-menu.ts) ; « Partager vers… »
   * de la feuille « Envoyer » part, lui, dans le geste. */
  function moreActions(target: Piece, hold: boolean): MenuAction[] {
    // Retours du build 12 dans le simulateur (point 46, 17 décembre 2026) : « Je l'ai achetée » était la seule ligne du
    // menu sans symbole ; le sac d'iOS (« bag », déjà permis : lib/native-menus.ts), achetée ou non.
    const actions: MenuAction[] = [
      bought.has(target.id)
        ? { key: "bought", label: t.result.bought, systemImage: "bag", disabled: true }
        : { key: "bought", label: t.result.markAsBought, systemImage: "bag", onPress: () => openCategories(target, hold) },
    ];
    if (shareOutsideInMenu()) {
      actions.push({
        key: "share",
        label: lookShareAllowed(lookStatus, target, result) ? t.look.share : t.result.share,
        systemImage: "square.and.arrow.up",
        onPress: () => {
          if (hold) holdPiece();
          void shareFor(target);
        },
      });
    }
    if (target.real) actions.push(...reportActions(target));
    return actions;
  }

  /** « Envoyer » de la grande carte : sa pièce, retenue comme pour ses autres boutons (elle ne change plus d'elle-même),
   * jamais remplacée ; la feuille s'ouvre par-dessus cet écran, qui reste tel quel. */
  function handleSend() {
    if (!piece) return;
    holdPiece();
    setSendTarget({ piece, from: "big_card" });
  }

  /** « Publier sur mon profil » depuis la feuille « Envoyer » : une publication part d'une Envie (POST
   * /api/wishlist/:id/republish) ; la pièce est donc gardée d'abord si elle ne l'est pas encore (« Garder », avec son
   * alerte, comme le bouton), puis publiée avec la visibilité choisie. */
  async function publishPiece(target: Piece, privacy: PrivacyLevel) {
    setActionError(null);
    const known = keptWishes.get(target.id)?.wishId ?? null;
    // Gardée avant cette visite (un résultat rouvert dit « Gardée » sans connaître son Envie) : le serveur rend la même
    // Envie pour la même proposition (une seule par pièce), sans toucher à son alerte (relecture finale du 16 décembre
    // 2026 : « Publier » échouait toujours pour une pièce déjà gardée).
    const keptBefore = known !== null || kept.has(target.id);
    const wishId =
      known ??
      (kept.has(target.id)
        ? await addToWishlist(withoutReadPrice(target)).then((wish) => wish?.id ?? null, () => null)
        : ((await keepPiece(target, "save"))?.wishId ?? null));
    if (!wishId) {
      showToast(t.wishlistItem.republishError);
      return;
    }
    try {
      await republishWish(wishId, privacy);
      // R17 : une seule vibration « enregistré » ; gardée à l'instant, « Garder » a déjà eu la sienne.
      if (keptBefore) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(t.wishlistItem.republished);
    } catch (error) {
      showToast(error instanceof ApiError ? error.message : t.wishlistItem.republishError);
    }
  }

  /** Partager une pièce (« Partager vers… » de la feuille « Envoyer », « Partager » de « Plus », appui long), ou copier
   * son lien (« Copier le lien ») : la page look quand elle est possible, sinon le lien de la boutique et sa mention. */
  async function shareFor(target: Piece, mode: "share" | "copy" = "share") {
    if (lookShareAllowed(lookStatus, target, result)) {
      // Même pièce déjà partagée pendant cette visite : le même lien, sans nouvelle feuille.
      const known = rememberedLookUrl(target.id);
      if (known) await shareLook(target, known, rememberedLookReused(target.id), mode);
      else {
        lookMode.current = mode;
        setLookTarget(target);
      }
      return;
    }
    // Hors de l'app : le lien de la boutique, jamais un lien affilié (lib/affiliate-link.ts).
    const link = linkToShare(target);
    const message = t.result.shareMessage(target.name, link.url ?? "", link.affiliate);
    try {
      if (mode === "copy" || (Platform.OS === "web" && !(typeof navigator !== "undefined" && "share" in navigator))) {
        // Le message entier, pas le lien seul : la mention « lien affilié »
        // doit accompagner le lien partout où il circule.
        await Clipboard.setStringAsync(message);
        showToast(t.result.linkCopied);
        return;
      }
      await afterForeignScreen(Share.share({ message }));
    } catch {
      // Partage annulé par l'utilisateur : rien à signaler.
    }
  }

  /** « Créer le lien » : la page (ou celle déjà active pour cette pièce), puis la feuille de partage. */
  async function confirmLook() {
    const target = lookTarget;
    setLookTarget(null);
    if (!target || lookBusy) return;
    setLookBusy(true);
    setActionError(null);
    AccessibilityInfo.announceForAccessibility(t.look.creating);
    try {
      const look = await createLook(target.id);
      rememberLookUrl(target.id, look.url, look.created);
      await shareLook(target, look.url, !look.created, lookMode.current);
    } catch (error) {
      const body = error instanceof ApiError ? (error.body as { error?: string; reason?: string }) : null;
      setActionError(body?.error === "look_limit" ? t.look.limitReached : body?.reason === "shops_pending" ? t.look.shopsPending : t.look.createError);
    } finally {
      setLookBusy(false);
    }
  }

  async function shareLook(target: Piece, url: string, reused: boolean, mode: "share" | "copy" = "share") {
    const outcome = mode === "copy" ? await copyLookLink(target.name, url, reused, target.id) : await shareLookLink(target.name, url, reused, target.id);
    if (outcome === "copied") showToast(t.look.linkCopied);
    // Site : le navigateur a refusé après l'attente de la création ; le lien est gardé, un nouveau toucher le partage.
    else if (outcome === "needs_tap") showToast(t.look.tapToShare);
  }

  /** « Plus disponible ? » de la grande carte : sa pièce, retenue comme pour
   * ses autres boutons ; la confirmation s'ouvre par-dessus l'écran. */
  function handleStockReport() {
    if (!piece || !canReportResult(alerts, piece)) return;
    holdPiece();
    setStockReport({ kind: "match", id: piece.id, title: pieceTitle(piece.name) });
  }

  /** Voie B (lot c) : le résultat est remplacé sur place, dans cet écran
   * seulement. Un retour sur l'écran relit la recherche sur le serveur, qui a
   * l'issue de la recherche par les mots (voir fromLaunch). */
  function replaceResult(next: SpotResult) {
    setState({ kind: "ready", result: next });
  }

  /** Lien vidéo sans prix : la recherche partie d'elle-même a son issue
   * (réponse, refus, « déjà lancée ») — l'invitation n'est plus montrée pour
   * elle (le serveur dit seul s'il la propose encore, suggestText). */
  function endAutoTextSearch() {
    setAutoText((current) => (current === "running" ? "done" : current));
  }

  /** La recherche par les mots a répondu, ou elle est relue avec son issue
   * (après « Annuler », un 409 ou une panne). Appelée depuis le rendu où
   * « Chercher » a été touché : le geste de la personne est lu dans la ref.
   * Sans geste, la grande carte peut changer (règle annoncée) : l'écran
   * remonte la montrer et VoiceOver le dit (relecture E3) ; sinon, il amène
   * « Résultats pour vos mots » en haut s'ils sont arrivés au-dessus de la
   * partie visible, une fois la section placée (relecture E2, onWordsLayout). */
  function handleTextSearchDone(search: ProductSearch) {
    endAutoTextSearch();
    if (!result) return;
    const next = withTextSearch(result, search);
    // Tri par prix : ni section ni grande carte d'office à montrer, les propositions des mots prennent leur place dans la liste triée.
    const reveal = priceSortRef.current ? null : wordsArrivalReveal(result, next, choiceRef.current, startOptions);
    revealWords.current = reveal === "words";
    replaceResult(next);
    if (reveal === "hero") heroReveal.revealHero(allPieces(next)[startIndexOf(choiceRef.current, next, startOptions)]?.name ?? null);
  }

  /** Le serveur ne la propose plus (déjà lancée, coupée, non admissible) :
   * l'invitation disparaît, ici comme au retour sur cet écran. */
  function handleTextSearchClosed(alreadyUsed: boolean) {
    endAutoTextSearch();
    if (!result) return;
    replaceResult(withoutTextPrompt(result));
    setTextSearchUsed(alreadyUsed);
  }

  /** Une proposition touchée passe en grand : sa photo monte jusque-là quand elle le peut, sinon la page change d'un coup. */
  function selectPiece(index: number) {
    const tile = touchedTile.current;
    touchedTile.current = null;
    const next = result ? allPieces(result)[index] : undefined;
    if (!next) return showPiece(index, false);
    void photoSwap.run(next, tile, heroReveal.heroTrip, (still) => showPiece(index, still));
  }

  function showPiece(index: number, still: boolean) {
    // Elle garde la place où la personne l'a trouvée, pour les statistiques du clic.
    updateChoice((current) => chooseCard(current, index, startIndex, placements.get(index)));
    // Tri par prix : la carte touchée passe en grand et y reste (elle quitte la grille), comme en « Pertinence ».
    if (priceSort) setPickedInPriceList(true);
    setBlockedMerchantUrl(null);
    setActionError(null);
    // Comparer sans remonter : la page reste où elle est, sauf si la grande
    // image n'est plus assez visible pour voir le changement.
    heroReveal.revealHero(result ? (allPieces(result)[index]?.name ?? null) : null, still);
  }

  /** Nouveau tri (pour cette recherche seulement) ou filtre (gardé pour les recherches suivantes). Changer de
   * tri rend la main au tri (la première du tri passe en grand) ; la grande
   * carte de « Pertinence », elle, reste celle d'avant (aucun geste n'est perdu). */
  function changeView(next: ResultView) {
    // Retours du build 5 : au geste de tri ou de filtre, les prix lus arrivés comptent comme des prix (ordre, sections, filtres).
    setAppliedOffers(arrivedOffers);
    if (next.sort !== view.sort) {
      setPickedInPriceList(false);
      priceSortRef.current = isPriceSort(next.sort) ? next.sort : null;
      revealWords.current = false;
      setSort(next.sort);
    }
    chooseResultView(view, next);
    // Retours du build 4 : la rangée de pastilles est collée en haut, la page peut être loin dessous ; elle revient en
    // douceur au début de la liste pour que la personne voie l'effet de son geste (rien ne bouge en haut de page).
    heroReveal.afterViewChange();
  }

  /** « Résultats pour vos mots » vient d'arriver et de prendre sa place : une
   * fois, l'écran l'amène en haut s'il est arrivé au-dessus de la partie
   * visible (section « Sans prix » dépliée) ; sinon il ne bouge pas — la
   * personne a pu toucher une carte pendant l'attente, passée en grand en haut. */
  function onWordsLayout(event: LayoutChangeEvent) {
    const { y, height } = event.nativeEvent.layout;
    if (!revealWords.current || height === 0) return;
    revealWords.current = false;
    heroReveal.revealArrivedSection(y);
  }

  /** La section « Sans prix » en haut de l'écran. Sa place est mesurée au
   * moment du geste : sur le site, onLayout ne suit pas une section qui se
   * déplace sans changer de taille (« Voir plus » au-dessus, vos mots). */
  function scrollToWithoutPrice() {
    const content = (scrollRef.current as unknown as { getInnerViewRef?: () => View | null } | null)?.getInnerViewRef?.();
    const fallback = () => heroReveal.scrollToSection(noPriceTop.current);
    if (!noPriceSection.current || !content) return fallback();
    noPriceSection.current.measureLayout(content, (_x, y) => heroReveal.scrollToSection(y), fallback);
  }

  function announceWithoutPrice(open: boolean, count: number) {
    // En file d'attente : dit après ce que VoiceOver lit déjà, sans le couper.
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibilityWithOptions(open ? t.result.withoutPriceShown(count) : t.result.withoutPriceHidden(count), { queue: true });
  }

  // ---- Rendus ----

  // Lot « fidélité aux maquettes » (décision 13) : en titre, le nombre de propositions que l'écran peut montrer ;
  // la requête reste dans le nom lu par VoiceOver.
  // Retours du fondateur sur le build 11 (16 décembre 2026, points 19 et 20 : « Flèche retour / « Fermer » sur le
  // résultat… ramène à l'accueil de Spotter au lieu de l'étape d'avant ») : la barre des autres écrans du Spotter
  // (components/spot-flow-header.tsx). « ‹ » à gauche (44 pt, « Retour » pour VoiceOver) revient à l'étape d'avant,
  // telle qu'on l'a laissée : la vidéo au même moment, la photo entourée (rouvert depuis l'historique : Spotter), comme
  // le geste depuis le bord gauche ; « Fermer » passe à droite et quitte tout le parcours, comme avant.
  // Grand texte : le titre s'écarte de « Fermer » mesuré (jamais par-dessus) et ne prend jamais ses touchers.
  const [closeWidth, setCloseWidth] = useState(0);
  const titleInset = Math.max(NAV_TITLE_INSET, closeWidth + 8);
  // Recette dans le simulateur (retours du fondateur sur le build 11, point 36, 17 décembre 2026) : « N propositions »
  // n'était pas centré. « Fermer » mesuré (un peu plus de 76 pt au texte normal) décentrait le titre vers la gauche à
  // chaque fois. Le titre est désormais EXACTEMENT centré (le même écart des deux côtés) tant qu'il y tient, mesuré
  // (`titleWidth`) ; seulement s'il n'y tient plus (grand texte, petit écran), il prend la place libre jusqu'au « ‹ » de
  // gauche plutôt que d'être coupé (lot « finitions de l'œil »), jamais sous « Fermer ».
  const [titleWidth, setTitleWidth] = useState<number | null>(null);
  const titleFitsCentred = titleWidth === null || windowWidth - 2 * titleInset >= titleWidth;
  const titleLeft = titleFitsCentred ? titleInset : NAV_BACK_ZONE;
  // Croquis 29 : `pill`, la pastille « prix · Voir chez … » (page des résultats seulement), à droite, à la place de
  // « Fermer », qui s'efface avec le titre quand elle paraît (et ne sont plus lus par VoiceOver) ; « Fermer » revient
  // quand la page remonte (la loupe de la barre du bas ferme aussi). Le filet sous la barre, seulement quand la page
  // passe dessous (R32).
  const titleFade = pillProgress.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  const renderNav = (title: string, label?: string, pill?: ReactNode) => (
    <View ref={landing.bar} collapsable={false} style={[styles.nav, pill && heroReveal.scrolled ? styles.navEdgeShown : null, pill && pillHeight > NAV_MIN_HEIGHT ? { minHeight: pillHeight } : null]}>
      <Pressable
        onPress={() => backOneStep(router)}
        style={withPressed(styles.navBack)}
        accessibilityRole="button"
        accessibilityLabel={t.common.back}
        testID="resultats-retour"
      >
        <ChevronIcon direction="left" size={NAV_BACK_ICON} tint={color.encre} />
      </Pressable>
      {/* Point 36 : la largeur du titre sur une ligne, mesurée hors de la vue (jamais vue ni lue par VoiceOver). */}
      {/* Recette du build 12 (point 51, très grand texte : « 3 propositions » coupé) : le titre et « Fermer » sont des
          textes de barre, plafonnés à BAR_TEXT_MAX_SCALE (components/screen-header.tsx), mesure comprise ; s'il ne tient
          toujours pas, le titre rétrécit sur sa ligne au lieu d'être coupé. */}
      <Text
        style={[styles.navTitle, styles.navTitleMeasure]}
        onLayout={(event) => setTitleWidth(Math.ceil(event.nativeEvent.layout.width))}
        numberOfLines={1}
        maxFontSizeMultiplier={BAR_TEXT_MAX_SCALE}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        aria-hidden
      >
        {title}
      </Text>
      <View style={[styles.navTitleZone, { left: titleLeft, right: titleInset }]} pointerEvents="none">
        <Animated.Text
          style={[styles.navTitle, pill ? { opacity: titleFade } : null]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={TITLE_FIT_MIN_SCALE}
          maxFontSizeMultiplier={BAR_TEXT_MAX_SCALE}
          accessibilityRole="header" accessibilityLabel={label}
          accessibilityElementsHidden={Boolean(pill) && pillShown}
          importantForAccessibility={pill && pillShown ? "no-hide-descendants" : "auto"}
        >
          {title}
        </Animated.Text>
      </View>
      <View style={styles.navEnd}>
        <Animated.View
          style={pill ? { opacity: titleFade } : null}
          pointerEvents={pill && pillShown ? "none" : "auto"}
          accessibilityElementsHidden={Boolean(pill) && pillShown}
          importantForAccessibility={pill && pillShown ? "no-hide-descendants" : "auto"}
        >
          <Pressable
            onPress={() => closeSpotter(router)}
            onLayout={(event) => setCloseWidth(event.nativeEvent.layout.width + space.sm)}
            style={withPressed(styles.navSide)}
            accessibilityRole="button"
            accessibilityLargeContentTitle={t.spotter.close}
            accessibilityShowsLargeContentViewer
            testID="resultats-fermer"
          >
            <Text style={styles.close} numberOfLines={1} maxFontSizeMultiplier={BAR_TEXT_MAX_SCALE}>
              {t.spotter.close}
            </Text>
          </Pressable>
        </Animated.View>
        {pill ?? null}
      </View>
    </View>
  );
  const nav = renderNav(t.result.title);

  if (state.kind === "loading") {
    // La rangée des liens des résultats qui arrivent, connue d'avance : la grande image a sa place dès maintenant.
    const correctionsExpected = liens !== undefined || successCorrections(corrections.context).length > 0;
    const linksRowExpected = anotherPiece.pending || anotherPiece.target !== null || correctionsExpected;
    const linksExpected = (
      <>
        {anotherPiece.target ? <AnotherPieceButton kind={anotherPiece.target.kind} onPress={noop} /> : null}
        {correctionsExpected ? <CorrectionsLink trailing={anotherPiece.target !== null} onPress={noop} /> : null}
      </>
    );
    return (
      <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
        {nav}
        {/* Build 7 : les formes seules (la place de la grande image, qui respire), jamais de fausses lignes de texte.
            VoiceOver : l'étiquette n'était jamais lue (vue non accessible) ; un seul élément occupé, désormais. */}
        <View style={styles.content} {...loadingAccessibility(t.result.loading)}>
          {/* Croquis 33 : rouverte depuis « Récemment spottées », la case grandit jusqu'ici (puis jusqu'à la vraie image). */}
          <ZoomTarget>
            <ResultsSkeleton shapesOnly linksRow={linksRowExpected} links={linksExpected} heroPlace={fromPhoto ? landing.hero : undefined} />
          </ZoomTarget>
        </View>
        {tabBar}
      </SafeAreaView>
    );
  }

  if (state.kind === "error" || state.kind === "missing") {
    const isError = state.kind === "error";
    return (
      <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
        {nav}
        {/* Charte d'homogénéité (R16 ; croquis 26 « Un écran vide », validé par le fondateur le 16 décembre 2026) :
            l'état commun, un titre court, une phrase, UNE action (« Réessayer », ou « Retour à Spotter »). */}
        <View style={[styles.failContent, { paddingBottom: resultBottomSpace(insets.bottom, barHeight) }]}>
          <EmptyState
            title={isError ? t.result.loadErrorTitle : t.result.missingTitle}
            message={isError ? t.result.loadErrorTip : t.result.missingTip}
            action={{
              label: isError ? t.result.retry : t.result.backToSpotter,
              onPress: () => (state.kind === "error" ? setState({ kind: "loading", searchId: state.searchId }) : closeSpotter(router)),
            }}
          />
        </View>
        {/* Sheet 2b : la barre reste sur l'écran des résultats, dans chaque état (rien n'y défile : la loupe ferme). */}
        {tabBar}
      </SafeAreaView>
    );
  }

  // Voie B (lot c) : « Que cherchez-vous ? » quand le serveur le propose —
  // pré-rempli avec les mots tapés sous la photo, si ce résultat vient d'être
  // calculé (le brouillon en mémoire est alors le sien) ; « déjà lancée » à
  // sa place après un refus du serveur. Lien vidéo sans prix : la même
  // invitation, partie d'elle-même avec la description (son attente, puis
  // « Résultats pour vos mots » ; un refus garde le message habituel).
  const autoTextRunning = autoText === "running";
  const textSearch = (withIntro: boolean) =>
    result?.searchId && (result.complement?.suggestText || autoTextRunning) ? (
      <TextSearchPrompt
        searchId={result.searchId}
        initialWords={autoTextRunning ? autoWords : launchWords}
        onDone={handleTextSearchDone}
        onClosed={handleTextSearchClosed}
        withIntro={withIntro}
        autoStart={autoTextRunning}
        autoFocus={describeOpen}
      />
    ) : textSearchUsed ? (
      <TextSearchAlreadyUsed />
    ) : null;

  if (failurePage) {
    const reason = result?.failReason ?? "no_match";
    return (
      <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
        {nav}
        <FailureView
          reason={reason}
          textSearch={reason === "no_match" ? textSearch(false) : null}
          textNote={reason === "no_match" ? textSearchStatusNote(result?.complement?.textStatus) : null}
          resumesOn={result?.resumesOn}
          corrections={failureCorrections(reason, corrections.context)}
          actions={corrections.actions}
          onAddVideo={corrections.addVideo}
          importing={corrections.importing}
          onBack={() => closeSpotter(router)}
          error={actionError}
          scrollRef={scrollRef}
          bottomSpace={resultBottomSpace(insets.bottom, barHeight)}
          barCover={resultBarCover(insets.bottom, barHeight)}
          onScroll={heroReveal.onScroll}
        />
        {/* La barre reste aussi sur « rien trouvé » et les échecs ; la loupe remonte cette page-ci (même scrollRef). */}
        {tabBar}
      </SafeAreaView>
    );
  }

  const reported = reportedFor(piece);
  const alertLine = piece ? alertLineOf(piece) : null;
  // Prix d'abord (lib/price-first.ts) : « Autres propositions » avec un prix,
  // le complément, puis la section repliée « Sans prix » ; tout comme avant
  // quand rien n'a de prix. Chaque clic garde son rang d'origine.
  const sections = layout.sections;
  const others = sections.others;
  const withoutPriceCount = sections.withoutPrice.length;
  // 11 autres propositions d'emblée (la meilleure + 11 = 12 images à
  // charger), le reste — jusqu'à 40 au total avec la règle des prix — sur demande.
  const visibleOthers = showAllOthers ? others : others.slice(0, OTHERS_SHOWN_FIRST);
  const hiddenCount = others.length - visibleOthers.length;
  // Le message « aucun prix » et le texte du tri suivent la grande carte d'office, pas celle que la personne choisit.
  // Relecture du lot : sur les prix affichés (lus compris), jamais « aucun prix » au-dessus d'un prix lu.
  const noticeShown = noPriceNoticeShown(marksResult ?? NO_LISTS, startIndex);
  const wordsNote = wordsSortNote(result, startIndex);
  const wordsLine = wordsNote && !priceSort ? (wordsNote === "words" ? t.result.sortedByWords : t.result.sortedByWordsPriceFirst) : null;
  // « Ce n'est pas la bonne pièce ? » : voir gratuitement les propositions repliées avant toute nouvelle recherche (relecture ORD-5).
  const successList = successCorrections(corrections.context);
  // Croquis 42 « Mauvais résultat : un seul endroit » (validé par le fondateur le 16 décembre 2026 ; analyse
  // « expérience » n° 13) : la recherche avec des mots, quand le serveur la propose, est la deuxième solution de la
  // feuille (gratuite) au lieu d'un bloc « Pas tout à fait ça ? » à part en bas de la page ; partie d'elle-même (lien
  // vidéo sans prix), elle reste en bas, à sa place.
  const describeOffered = Boolean(result.searchId && result.complement?.suggestText) && !autoTextRunning;
  // Trié par prix, pas de section « Sans prix » où descendre : les propositions sans prix sont en fin de liste.
  const sheetActions = successSheetActions(successList, priceSort ? 0 : withoutPriceCount, describeOffered);
  // Build 7 : « Votre pièce » touchable, « Entourer à nouveau » : ouvre l'écran où l'on entoure, sur la même image
  // (la même action que dans « Ce n'est pas la bonne pièce ? ») ; jamais une recherche d'un toucher.
  // Build 7 (lot « branchement ») : UNE seule action — « Une autre pièce de cette vidéo › » (textes et toucher de
  // components/another-piece-link.tsx) quand la publication est gardée, sinon « Entourer à nouveau », jamais les deux.
  // Croquis 29 (validé par le fondateur le 16 décembre 2026) : « Votre pièce » est une pastille posée sur la grande
  // image ; « Une autre pièce de cette vidéo › » reste un lien visible, seul à gauche de la rangée du haut (comme sur un
  // résultat rouvert), et la pastille fait alors seulement voir la zone ; sinon, toucher la pastille l'entoure à nouveau.
  const anotherTarget = anotherPiece.target;
  // Retours du fondateur sur le build 11 (16 décembre 2026, points 17 et 20 : « revenir à la vidéo pour choisir un autre
  // moment ») : une vidéo de la galerie a le même lien, « Une autre pièce de cette vidéo › » : il revient au choix du
  // moment resté dessous (la vidéo, le curseur au même moment), au lieu de rouvrir l'image figée pour l'entourer de
  // nouveau. Un seul lien vers la vidéo, quelle qu'elle soit (lecteur officiel, vidéo de la galerie).
  const videoBelow = videoStepBelow(resultNavigation.getState());
  const galleryVideo = !anotherTarget && corrections.context.hasVideo && videoBelow?.step === "spot/video" ? videoBelow : null;
  const videoLink = anotherTarget
    ? { kind: anotherTarget.kind, open: () => openAnotherPiece(router, anotherTarget) }
    : galleryVideo
      ? { kind: "video" as const, open: () => returnToVideo(router, galleryVideo) }
      : null;
  const yourPieceAction =
    !videoLink && successList.includes("reframe") && !anotherPiece.pending
      ? { label: t.result.circleAgain, accessibilityLabel: t.result.circleAgainLabel, onPress: corrections.actions.reframe.onPress }
      : undefined;
  const showBigCard = layout.bigCard !== null;
  // Build 11 (point 7a) : « Avec prix » ou « En stock » ne retient pas la grande carte de « Pertinence » : elle reste à
  // sa place (la page ne saute plus), son surtitre dit ce qui lui manque ; ses boutons restent utilisables. Plus jamais
  // grisée (retour du fondateur sur le build 13, 26 décembre 2026 : « la pièce n'apparaît pas correctement, elle est
  // grisée ») : l'estompe du croquis 11 se lisait comme une panne.
  const bigOutside = layout.bigCardOutside;
  const cheapest = priceMarks.cheapest;
  const priceList = layout.priceList ?? [];
  // Surtitre de la grande carte : en « Pertinence », comme avant ; en tri par prix, toujours exactement vrai (jamais « Meilleure proposition »).
  const bigLabel = priceSort
    ? sortedCardLabelText(sortedCardLabel(bigIndex, priceSort, { cheapest, mostExpensive: priceMarks.mostExpensive, matchesWords: pieceMatchesWords(result, bigIndex) }))
    : bigCardLabelText(bigCardLabel(selectedIndex, bestIndex, firstAvailableIndex(result), allPieces(result)[selectedIndex], pieceMatchesWords(result, selectedIndex)));
  // « Le moins cher » sur la rangée des mentions en « Pertinence » ; en tri par prix, c'est le surtitre qui le dit (jamais deux fois).
  const cheapestBadge = !priceSort && bigIndex === cheapest;
  const lowest = priceMarks.summary ? priceMarks.summary.cheapest.piece : null;
  const summaryText =
    priceMarks.summary && lowest && lowest.priceFrom !== null ? t.result.offersSummary(priceMarks.summary.count, formatPrice(lowest.priceFrom, lowest.currency, getActiveLocale())) : null;
  // Point 33 : la ligne posée sous le prix de la grande carte (sa pièce, sa devise) ; `summaryText` reste celle des
  // pastilles quand aucune grande carte n'est montrée (rien au-dessus d'elle à contredire).
  const heroLowest = heroSummary ? heroSummary.cheapest.piece : null;
  const heroSummaryText =
    heroSummary && heroLowest && heroLowest.priceFrom !== null ? t.result.offersSummary(heroSummary.count, formatPrice(heroLowest.priceFrom, heroLowest.currency, getActiveLocale())) : null;
  // « Aucun prix » : en « Pertinence », comme avant ; trié par prix, quand rien n'a de prix ; jamais avec « Avec prix seulement ».
  const noPriceNotice = !view.withPriceOnly && (priceSort ? result.pieces.length > 0 && !allPieces(marksResult ?? NO_LISTS).some(hasPrice) : noticeShown);
  // La phrase du verdict, sous les pastilles (une seule dans l'écran) ; sinon le résumé des prix.
  const verdictNode = verdictLineShown(result.verdict) ? <VerdictLine verdict={result.verdict} /> : null;
  // Croquis 47 « Une seule explication » (validé par le fondateur le 16 décembre 2026) : ce que montre ce résultat, pour
  // les sections de « À propos » (seulement celles qui s'appliquent ; lib/about-results.ts).
  const about = aboutFacts(allPieces(result), { verdict: verdictNode !== null, resale: Boolean(result.luxuryResale) });

  function toggleWithoutPrice() {
    const open = !noPriceOpen;
    setNoPriceOpen(open);
    if (open) track("no_price_results_opened", { results_count: withoutPriceCount, context: "section" });
    announceWithoutPrice(open, withoutPriceCount);
  }

  /** Depuis « Ce n'est pas la bonne pièce ? » : la feuille se referme, la
   * section s'ouvre et l'écran y descend, une fois la feuille refermée — sur
   * le site, le lien qui l'a ouverte reprend alors le focus, ce qui fait
   * remonter la page jusqu'à lui. Filet si la fermeture n'est pas signalée. */
  function showWithoutPriceFromSheet() {
    afterCorrectionsSheet.current = scrollToWithoutPrice;
    setCorrectionsOpen(false);
    if (!noPriceOpen) {
      setNoPriceOpen(true);
      track("no_price_results_opened", { results_count: withoutPriceCount, context: "not_right" });
    }
    announceWithoutPrice(true, withoutPriceCount);
    setTimeout(runAfterCorrectionsSheet, 700);
  }

  /** Croquis 42 : « Décrire avec des mots » : la feuille se referme, puis « Que cherchez-vous ? » s'ouvre en bas de la
   * page, le champ prêt (la recherche avec des mots de toujours : components/text-search-prompt.tsx). */
  function describeFromSheet() {
    afterCorrectionsSheet.current = openDescribe;
    setCorrectionsOpen(false);
    setTimeout(runAfterCorrectionsSheet, 700);
  }

  function openDescribe() {
    setDescribeOpen(true);
    // Le champ arrive tout en bas : l'écran y descend (sur l'iPhone, le clavier l'y garde : useScrollToEndOnKeyboard).
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: !reduceMotionNow() }), 80);
  }

  // Croquis 42 : les solutions de la feuille, de la moins chère à la plus chère (lib/spot-corrections.ts), chacune avec
  // ce qu'elle coûte. « Entourer à nouveau » garde le cercle de la recherche (spot/ciblage.tsx, `again`). L'ancienne
  // recherche par lien (« Ajouter la vidéo ») garde son explication, sous les lignes.
  const sheetOptions: CorrectionsSheetOption[] = sheetActions.flatMap((action): CorrectionsSheetOption[] => {
    if (action === "show_without_price")
      return [{ key: action, label: t.result.notRightWithoutPrice, detail: t.result.notRightWithoutPriceDetail(withoutPriceCount), cost: "free", onPress: showWithoutPriceFromSheet }];
    if (action === "describe") return [{ key: action, label: t.result.notRightDescribe, detail: t.result.notRightDescribeDetail, cost: "free", onPress: describeFromSheet }];
    if (action === "add_video") return [];
    const correction = fromSheet(corrections.actions[action]);
    const again = action === "reframe";
    return [
      {
        key: action,
        label: again ? t.result.circleAgain : correction.label,
        detail: again ? t.result.notRightCircleAgainDetail : undefined,
        cost: sheetActionCost(action),
        onPress: correction.onPress,
        busy: correction.busy,
      },
    ];
  });

  function runAfterCorrectionsSheet() {
    const next = afterCorrectionsSheet.current;
    afterCorrectionsSheet.current = null;
    next?.();
  }

  /** Le lien a repris le focus (site) et la page a fini de remonter : l'écran peut descendre. */
  function onCorrectionsSheetDismissed() {
    setTimeout(runAfterCorrectionsSheet, 80);
  }

  const total = shownProposalCount(layout);
  const heroPrice = cardPriceText(piece);
  const pieceSizes = arrivedSizes.get(piece.id) ?? null;
  // Plus grande taille du texte (retours du build 11, point 69) : le prix en grand et la boutique à sa suite (plus petite)
  // ne grandissent que tant que chacun de leurs mots tient sur la largeur de la page.
  const heroPriceCap = smallestCap(wordSafeMaxScale(heroPrice ?? "", font.title, pageWidth), wordSafeMaxScale(piece.merchantName ? ` ·\u00a0${piece.merchantName}` : "", font.secondary, pageWidth));
  // Croquis 29 : la pastille de la barre du haut, le même toucher et le même libellé que « Voir chez … », précédé du prix.
  const buyLabel = opensOfferPage(piece) ? t.result.viewOffer : t.result.viewAt(piece.merchantName ?? "");
  const pillWidth = windowWidth - NAV_BACK_ZONE - space.sm;
  const pillText = buyPillText(heroPrice, buyLabel, { shop: opensOfferPage(piece) ? null : piece.merchantName, short: t.result.viewShort }, pillWidth, Math.min(fontScale, BAR_TEXT_MAX_SCALE));
  const buyPill =
    showBigCard && piece.merchantUrl ? (
      <Animated.View
        style={[styles.pillZone, { opacity: pillProgress, maxWidth: pillWidth }, reduceMotion ? null : { transform: [{ translateY: pillProgress.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }] }]}
        pointerEvents={pillShown ? "auto" : "none"}
        accessibilityElementsHidden={!pillShown}
        importantForAccessibility={pillShown ? "auto" : "no-hide-descendants"}
      >
        {/* Le bouton commun (R9), en taille compacte (44 points sous le doigt) : la flèche « hors de l'app » devant. */}
        {/* Recette du build 12 (le libellé passait sur trois lignes, coupé en hauteur par la barre) : sur une ligne ; un texte
            plus court quand la place manque (lib/result-hero.ts), jamais un nom coupé ; VoiceOver lit le libellé entier. */}
        {/* Simulateur du fondateur sur 1e300bf (18 décembre 2026, de AX3 à AX5 : « 1250 € · Voir chez… » tranché en hauteur) :
            un texte de barre, plafonné comme le titre et « Fermer » (BAR_TEXT_MAX_SCALE) : la pastille tient dans la barre
            de 44 points ; et si elle était plus haute, la barre la suivrait (pillHeight, mesurée), rien n'est tranché. */}
        <View onLayout={(event) => setPillHeight(Math.ceil(event.nativeEvent.layout.height))}>
          <Button size="compact" label={pillText} accessibilityLabel={heroPrice ? `${heroPrice}, ${buyLabel}` : buyLabel} onPress={handleOpenMerchant} icon={(tint) => <ExternalLinkIcon size={16} tint={tint} />} numberOfLines={1} maxFontSizeMultiplier={BAR_TEXT_MAX_SCALE} fullWidth testID="pastille-acheter" />
        </View>
      </Animated.View>
    ) : null;
  // Analyse « expérience » du 16 décembre 2026 (n° 14) : rouverte un autre jour, la recherche dit quand ses prix ont été vus.
  const seenDay = pricesSeenDay(dayOf(result.createdAt), today, !fromLaunch.current);
  // Cases de la rangée d'actions (build 11, croquis 10, décision du fondateur du 14 décembre 2026) : ni cadre ni
  // filets, des parts égales de la largeur ; grand texte, deux rangées de deux ; avec trois cases, la troisième prend
  // toute la largeur (son pictogramme reste centré). Un toucher estompe la case (aucun fond qui la dessinerait).
  // Charte d'homogénéité (16 décembre 2026) : la rangée commune (components/action-row.tsx) fait ce calcul elle-même.
  // Les libellés de départ (jamais ceux d'après un toucher : la rangée ne change pas de forme sous le doigt), ceux qui
  // doivent tenir sur une ligne. Croquis 39 « Un seul Envoyer » (validé par le fondateur le 16 décembre 2026) : trois
  // cases, « Garder · Envoyer · Plus » ; « Je l'ai achetée » et « Partager » passent dans « Plus ».
  // « Essayer » s'y ajoute quand l'essayage est ouvert et la pièce s'y prête (croquis « fiche » de l'essayage, validé par le
  // fondateur le 30 décembre 2026).
  const tryonItem = tryon.itemFor({ matchId: piece.real ? piece.id : null, imageUrls: [piece.imageHdUrl, piece.imageUrl], buyUrl: piece.affiliateUrl ?? piece.merchantUrl, title: piece.name });
  const actionLabels = [t.result.keep, ...(tryonItem ? [tryonText.entry.button] : []), t.sendSheet.title, t.result.moreShort];
  const screen = (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      {total > 0 ? renderNav(t.result.count(total, null), t.result.count(total, result.query), buyPill) : renderNav(t.result.title, undefined, buyPill)}
      {/* Voie B : le champ « Que cherchez-vous ? » est en bas de la liste. */}
      <OfferWatchContext.Provider value={offerWatch}>
      <ProposalMenuContext.Provider value={cardMenu}>
      <ProposalLiftContext.Provider value={liftTile}>
      {/* Croquis 47 : sur cet écran, les mentions courtes (boutique, stock, prix lu) restent écrites, sans « ⓘ » ni feuille à
          elles ; leur explication est dans « À propos » (components/about-results.tsx). */}
      <AboutResultsContext.Provider value>
      <View style={styles.page}>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[styles.content, { paddingBottom: resultBottomSpace(insets.bottom, barHeight) }]}
        scrollIndicatorInsets={{ bottom: resultBarCover(insets.bottom, barHeight) }}
        keyboardShouldPersistTaps="handled"
        // Charte d'homogénéité (R24, 16 décembre 2026) : glisser la page range le clavier (« Que cherchez-vous ? » est en
        // bas) ; pas sur le site, où react-native-web le fermerait à tout défilement.
        keyboardDismissMode={Platform.OS === "web" ? "none" : "on-drag"}
        automaticallyAdjustKeyboardInsets
        onScroll={onListScroll}
        onScrollBeginDrag={() => {
          glideTail.begin();
          photoSwap.drop();
        }}
        // iPhone : le dernier onScroll peut arriver avant la fin d'un mouvement (toucher l'heure, doigt relâché, élan) ;
        // ces trois événements de fin donnent la vraie position, pour que la loupe ferme bien une fois en haut.
        onScrollToTop={heroReveal.onScroll}
        onScrollEndDrag={(event) => {
          heroReveal.onScroll(event);
          glideTail.release(event);
        }}
        onMomentumScrollEnd={(event) => {
          glideTail.end();
          heroReveal.onScroll(event);
        }}
        scrollEventThrottle={32}
        onLayout={heroReveal.onViewportLayout}
        // Trié par prix : la ligne regardée reste à sa place quand une boutique arrive au-dessus
        // (iPhone ; le navigateur le fait de lui-même). « Pertinence » : inchangé.
        // Le repère est cherché dès le haut (0, « verdict-place ») : la rangée collée (zIndex 10) est rangée après
        // toutes les lignes parmi les vues natives, jamais choisie tant qu'une ligne est visible (lib/result-scroll.ts).
        maintainVisibleContentPosition={priceSort && Platform.OS !== "web" ? { minIndexForVisible: PRICE_SORT_ANCHOR_FROM } : undefined}
        // Retours du build 4 : la rangée « Pertinence / Avec prix / En stock » reste collée en haut quand on descend.
        // Les quatre premiers enfants sont toujours rendus, dans cet ordre (lib/result-scroll.ts, RESULT_ROWS).
        stickyHeaderIndices={[RESULT_ROWS.sortChips]}
        scrollEnabled={zoomState !== "zooming"}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
      >
        {/* Le repère du haut de la liste : une boîte toujours là, vide (collapsable={false} : jamais aplatie), en premier :
            trié par prix sur iPhone, la phrase du verdict arrivée avec les boutiques (sous les pastilles, lot « finitions
            de l'œil ») grandit vers le bas, visible, au lieu de faire passer le haut de la liste au-dessus de l'écran.
            minHeight 1 : une boîte de hauteur 0 en haut de la liste n'est pas « visible » pour iOS ni Android
            (y + hauteur > défilement), qui prendraient alors la ligne d'après comme repère. */}
        <View collapsable={false} testID="verdict-place" style={styles.verdictPlace} />
        {/* Voie C : le décompte, le tri et l'absence de prix parlent de la recherche visuelle seule.
            Prix d'abord : « aucun prix » quand la recherche visuelle n'en a aucun et que la grande carte
            d'office n'en a pas non plus (sinon elles sont toutes repliées en bas, avec le même texte). */}
        {/* Lot « fidélité aux maquettes » : le décompte est passé dans la barre du haut ; ici, l'ordre seul, quand il s'applique. */}
        {/* Toujours posée (une boîte vide quand elle n'a rien à dire, jamais aplatie) : l'indice de la rangée collée ne
            dépend d'aucune ligne facultative, sur l'iPhone comme sur le site (retours du build 4). */}
        <View collapsable={false} testID="words-line">
          {wordsLine ? <Text style={styles.count}>{wordsLine}</Text> : null}
        </View>
        {/* Tri des résultats : en haut de la liste, la ligne des prix avec ; « En stock seulement » à côté
            de « Avec prix seulement », quand une offre dit son stock (ou qu'il est déjà choisi). */}
        {/* Lot « finitions de l'œil » : sous les pastilles, une seule ligne grise : le verdict (d'après les titres des boutiques ;
            rien quand le serveur ne sait pas, components/verdict-line.tsx), sinon le résumé des prix. */}
        {/* Retours du build 4 : la rangée de pastilles (collée en haut) puis la ligne grise (qui défile), deux enfants. */}
        <ResultSortBar
          view={view}
          onChange={changeView}
          summary={summaryText}
          stockShown={stockFilterShown(result, view)}
          verdict={verdictNode}
          onLayout={heroReveal.onStickyLayout}
          // Croquis 47 : UN « À propos ⓘ » au bout de la rangée collée, à la place des ⓘ éparpillés.
          trailing={<AboutResultsLink facts={about} />}
        />
        {/* Croquis 29 « Résultats : le prix tout de suite » (validé par le fondateur le 16 décembre 2026) : la ligne grise
            (verdict, sinon le résumé des prix, sinon « D'autres boutiques arrivent… ») passe sous le prix de la
            grande carte ; ici, sa place vide, toujours posée (l'indice de la rangée collée ne change pas, RESULT_ROWS).
            Sans grande carte (un filtre l'a retirée), elle reste ici, sous les pastilles. */}
        {showBigCard ? <View collapsable={false} testID="info-line-top" /> : <ResultInfoLine summary={summaryText} verdict={verdictNode} shopsAwaited={shopsAwaited} />}
        {layout.emptyWithFilter ? <WithPriceOnlyEmpty onShowAll={() => changeView({ ...view, withPriceOnly: false })} /> : null}
        {/* Stock affiché : « En stock seulement » ne laisse plus rien ; un seul geste retire les deux filtres. La grande carte
            restée juste dessous (point 7a) : « Aucune autre proposition… ». */}
        {layout.emptyWithStockFilter ? (
          <FiltersEmpty others={bigOutside !== null} onShowAll={() => changeView({ ...view, withPriceOnly: false, inStockOnly: false })} />
        ) : null}
        {noPriceNotice ? <NoPriceNotice /> : null}

        {/* Retours du build 5 : « Ce n'est pas la bonne pièce ? » parle de l'image montrée à Spotto ; il est en haut, à la
            même place dans les trois tris, visible sans défilement. Croquis 29 : « Votre pièce » est passée sur la grande
            image ; la rangée ne garde que les liens : « Une autre pièce de cette vidéo › » à gauche s'il y a lieu (comme sur
            un résultat rouvert, retours du build 7), « Ce n'est pas la bonne pièce ? » à sa droite, ou seul à gauche. */}
        {videoLink || sheetActions.length > 0 || anotherPiece.pending ? (
          <View style={styles.contextRow}>
            {videoLink ? <AnotherPieceButton kind={videoLink.kind} onPress={videoLink.open} /> : null}
            {sheetActions.length > 0 ? <CorrectionsLink trailing={Boolean(videoLink)} onPress={() => setCorrectionsOpen(true)} /> : null}
          </View>
        ) : null}
        <VideoAttestLine video={attestVideo} searchId={result.searchId} fromLaunch={fromLaunch.current} hasResults={allPieces(result).length > 0} />
        {/* Précision par écrit (lot 7A) : ce que les mots ont donné, au-dessus de la grande carte. */}
        <WordsOutcome
          outcome={wordsOutcome(result, launchWords, fromLaunch.current, wordsSentToShops)}
          words={launchWords ?? ""}
          pieces={wordsShopPieces(result)}
          onSelect={selectPiece}
          placements={placements}
          cheapestIndex={cheapest}
          // Lot 7B : « L'IA a repéré « … » dans votre zone », seulement quand le cadre de l'IA a vraiment servi à cette recherche.
          foundByAi={pieceFoundByAiShown(result, launchWords, fromLaunch.current)}
        />
        {/* La grande carte, dans les trois tris (tri par prix : la première du tri, ou la carte touchée) ; un filtre peut la cacher. */}
        {showBigCard ? (
          <>
            {/* La grande tuile « Écrin » (components/piece-tile.tsx) : coins doux, la photo remplie ou entière (sur la couleur unie de ses bords, sinon dans un passe-partout), plus rien d'étiré.
                Retours du build 4 (galerie d'une pièce) : la même tuile, en première page d'une galerie qu'on balaye quand la
                boutique montre d'autres photos (components/piece-gallery.tsx) ; PIECE_GALLERY à faux : la tuile seule, comme avant. */}
            {/* Croquis 29 (validé par le fondateur le 16 décembre 2026) : la grande image plafonnée en hauteur (heroRatio,
                lib/result-hero.ts) et « Votre pièce » posée sur elle, en bas à gauche (cachée pendant un zoom). L'enveloppe
                porte la mesure de la grande image (useHeroReveal) et passe devant ce qui suit pendant un zoom. */}
            {/* Croquis 33 « Transitions comme Instagram » : la case touchée dans « Récemment spottées » grandit jusqu'ici. */}
            <ZoomTarget>
            {/* Point 21 : une vraie vue (collapsable={false}), jamais aplatie : la cible du zoom n'accepte qu'UN enfant natif,
                et sans elle la galerie et la pastille « Votre pièce » lui arrivaient côte à côte (la seconde était laissée
                de côté par expo-router, invisible). */}
            <Animated.View ref={landing.hero} collapsable={false} style={[zoomState !== "idle" ? styles.heroLifted : null, { opacity: photoSwap.heroShown }]} onLayout={heroReveal.onHeroLayout}>
              {PIECE_GALLERY ? (
                <PieceGallery
                  matchId={piece.real ? piece.id : null}
                  hdUri={piece.imageHdUrl}
                  fallbackUri={piece.imageUrl}
                  edgeColor={piece.edgeColor}
                  label={t.result.heroPhotoLabel}
                  estimatedWidth={Math.min(windowWidth, size.contentMaxWidth) - 2 * space.page}
                  aspectRatio={heroRatio}
                  onZoomStateChange={setZoomState}
                  onOffer={receiveOffer}
                  onSizes={receiveSizes}
                />
              ) : (
                <PieceTile
                  variant="hero"
                  framed
                  enlargeable
                  aspectRatio={heroRatio}
                  hdUri={piece.imageHdUrl}
                  fallbackUri={piece.imageUrl}
                  edgeColor={piece.edgeColor}
                  accessibilityLabel={t.result.heroPhotoLabel}
                  fullResolution
                  onZoomStateChange={setZoomState}
                />
              )}
              {yourPiece && zoomState === "idle" ? <YourPieceChip image={yourPiece} action={yourPieceAction} /> : null}
            </Animated.View>
            </ZoomTarget>

            {/* Plus grande taille du texte (recette du build 12, point 69 : « Escar / pins ») : le surtitre et le nom de la pièce
                ne grandissent que tant que chacun de leurs mots tient sur la largeur de la page (lib/text-fit.ts). */}
            {/* Version 9 : à l'arrivée d'une recherche, ce qui suit la photo monte à sa place, un bloc après l'autre
                (components/rise.tsx) ; résultat rouvert, autre pièce choisie : tout est là d'emblée. */}
            <Rise active={arriving} order={0} delay={ARRIVAL_RISE_MS}>
            <Text style={styles.rankLabel} maxFontSizeMultiplier={overlineMaxScale(bigOutside ? `${bigLabel} ·\u00a0${t.result.bigCardOutside[bigOutside]}` : bigLabel, pageWidth)}>
              {bigLabel}
              {bigOutside ? <Text style={styles.outsideNote}>{` ·\u00a0${t.result.bigCardOutside[bigOutside]}`}</Text> : null}
            </Text>
            <Text style={styles.name} accessibilityRole="header" maxFontSizeMultiplier={wordSafeMaxScale(piece.name, font.title, pageWidth, "serif")}>
              {piece.name}
            </Text>
            </Rise>
            {/* Retours du build 5 (capture 11, « ça fait cheap ») : le prix en grand, à l'encre, la boutique à sa suite, dans
                un seul texte (même ligne d'écriture, passe à la ligne de lui-même, jamais coupé) ; sans prix, toute la ligne en
                gris. Plus aucun lien sur cette ligne : « Ce n'est pas la bonne pièce ? » est en haut, à droite de « Votre pièce ». */}
            {/* Retours du build 5 : un prix lu sur le site s'écrit à la même place, en grand ; « à partir de » s'il y en a plusieurs. */}
            {/* Espace insécable après le « · » : la ligne ne se coupe qu'avant lui, jamais un point seul en fin de ligne (320 pt, grand texte). */}
            <Rise active={arriving} order={1} delay={ARRIVAL_RISE_MS}>
            {heroPrice !== null ? (
              <Text style={styles.price} accessibilityLabel={[piece.merchantName, heroPrice].filter(Boolean).join(", ")} maxFontSizeMultiplier={heroPriceCap}>
                {heroPrice}
                {piece.merchantName ? <Text style={styles.priceShop}>{` ·\u00a0${piece.merchantName}`}</Text> : null}
              </Text>
            ) : (
              <Text style={styles.noPrice}>{[piece.merchantName, displayPrice(piece)].filter(Boolean).join(" · ")}</Text>
            )}
            <ForeignShopNote piece={piece} />
            {/* Rien à dire (ni pastille, ni mention, ni stock) : pas de rangée, sa marge négative ne tire pas le bouton sur le prix.
                « Le moins cher » est sur la rangée des mentions (correctif du lot « finitions de l'œil » : pas de ligne de plus).
                Build 8 (temps 3) : boutiques attendues, la rangée est là même vide, à la hauteur et au décalage qu'elle a avec
                « Le moins cher », jusqu'à la sortie de l'écran (marksKept) : rien ne descend quand la pastille arrive. */}
            {marksKept || cheapestBadge || piece.offerMark || shownStock(piece) !== null || shownPrice(piece)?.read ? (
              <View style={[styles.marks, { marginTop: -marksPullUp(fontScale, cheapestBadge || marksKept) }, marksKept ? { minHeight: reservedMarksHeight(fontScale) } : null]}>
                {cheapestBadge ? <CheapestBadge inline /> : null}
                {/* Boutiques douteuses : « Boutique connue » ou « Prix inhabituellement bas » (components/offer-mark.tsx). */}
                <OfferMarkNote piece={piece} maxWidth={pageWidth} />
                {/* Stock affiché : « En stock » ou « Épuisée » d'après Google, au moment de la recherche (components/stock-note.tsx). */}
                <StockNote piece={piece} maxWidth={pageWidth} />
                {/* Retours du build 5 : « Prix lu sur le site » (components/shop-price-note.tsx ; croquis 47 : sans « ⓘ »). */}
                <ShopPriceNote piece={piece} maxWidth={pageWidth} />
              </View>
            ) : null}

            {pieceSizes ? <ShopSizesNote sizes={pieceSizes} /> : null}
            {/* Croquis 29 : la ligne grise sous le prix (le verdict, « Même modèle, même couleur »…), avant « Voir chez … » ;
                rouverte un autre jour, « Prix vus le … » dessous. */}
            <View style={styles.infoUnderPrice}>
              <ResultInfoLine summary={heroSummaryText} verdict={verdictNode} shopsAwaited={shopsAwaited} />
              {seenDay ? <Text style={styles.pricesSeen}>{t.result.pricesSeenOn(formatDayMonth(seenDay, getActiveLocale()))}</Text> : null}
            </View>
            </Rise>

            {piece.merchantUrl ? (
              // Charte d'homogénéité (R9, 16 décembre 2026) : le bouton principal commun ; la flèche « hors de l'app » devant.
              // Croquis 29 : sa place dans la page, pour la pastille « prix · Voir chez … » de la barre du haut.
              <Rise active={arriving} order={2} delay={ARRIVAL_RISE_MS} style={styles.primary} ref={keepToastClear} onLayout={measureBuyButton}>
                {/* Recette du build 12 dans le simulateur (point 60, 18 décembre 2026) : à la plus grande taille du texte,
                    « Voir chez … » devenait plus haut que la place libre entre la rangée collée et la barre du bas, jamais
                    vu en entier. Charte R20 : son libellé est plafonné (VIEW_AT_MAX_SCALE, au moins 1,4) et tient sur
                    deux lignes au plus (le nom de la boutique est écrit en entier juste au-dessus, à côté du prix ;
                    VoiceOver lit tout le libellé) : le bouton garde une hauteur raisonnable, la page défile au-dessus de
                    la barre du bas (resultBottomSpace). */}
                <Button
                  label={opensOfferPage(piece) ? t.result.viewOffer : t.result.viewAt(piece.merchantName ?? "")}
                  onPress={handleOpenMerchant}
                  icon={(tint) => <ExternalLinkIcon size={18} tint={tint} />}
                  numberOfLines={2}
                  maxFontSizeMultiplier={VIEW_AT_MAX_SCALE}
                  glint={arriving ? ARRIVAL_RISE_MS + glint.wait : undefined}
                  fullWidth
                />
              </Rise>
            ) : null}
            {blockedMerchantUrl ? (
              <Pressable
                onPress={() => {
                  afterForeignScreen(WebBrowser.openBrowserAsync(blockedMerchantUrl)).catch(() => {});
                  setBlockedMerchantUrl(null);
                }}
                accessibilityRole="link"
                style={withPressed()}
              >
                <Text style={styles.blockedLink}>{t.result.merchantLinkBlocked}</Text>
              </Pressable>
            ) : null}
            {/* « Lien affilié » seulement pour un vrai lien affilié (lot garde-fous, lib/affiliate-link.ts). Croquis 47 : la
                mention reste écrite sous le lien ; ce qu'elle veut dire est dans « À propos » (section « Liens affiliés »). */}
            <AffiliateMention isAffiliate={isAffiliateLink(piece)} centered />

            {/* Rangée d'actions à pictogrammes (maquette « Écrin » 4, décision 15).
                Build 11 (croquis 10, décision du fondateur du 14 décembre 2026) : des pictogrammes nus et leur petit
                libellé, sans cadre ni filets, à parts égales, comme la rangée sous une publication Instagram ; chaque case
                touchable fait 44 points au moins. Charte d'homogénéité (R2, R7, 16 décembre 2026) : la rangée commune
                (components/action-row.tsx, la même que sur la fiche d'une envie).
                Croquis 39 « Un seul Envoyer » (validé par le fondateur le 16 décembre 2026) : « Garder · Envoyer · Plus ».
                « Envoyer » ouvre la feuille commune (components/send-sheet.tsx : une personne → la pièce part dans vos
                Messages ; « Publier sur mon profil », « Copier le lien », « Partager vers… ») ; elle remplace le lien
                « Envoyer à un ami ». « Plus » ouvre le menu d'iOS accroché à sa case (la feuille commune sur le site) :
                « Je l'ai achetée › » (les catégories de Mes achats), « Partager » (la page look quand elle est possible),
                puis le signalement. États inchangés : signet plein une fois gardée, case désactivée (lue « estompé » par
                VoiceOver), « Plus » occupé pendant la création du lien. */}
            <Rise active={arriving} order={3} delay={ARRIVAL_RISE_MS}>
            <ActionRow labels={actionLabels} style={styles.actions}>
              <ActionCell
                // Le signet se remplit de bronze comme de l'eau, puis bat une fois (components/living-icons.tsx ; rien sous
                // « Réduire les animations ») ; une autre grande carte repart sans rien jouer (clé de la pièce).
                icon={(tint) => (
                  <Pop key={`${piece.id} ${shelved.has(piece.id)}`} active={kept.has(piece.id)} delay={keepFill.fill}>
                    <KeepIcon kept={kept.has(piece.id)} size={ACTION_ROW_ICON_SIZE} tint={tint} strokeWidth={1.5} />
                  </Pop>
                )}
                label={kept.has(piece.id) ? t.result.kept : t.result.keep}
                about={piece.id}
                onPress={handleKeep}
                // Point 7 (retours du fondateur sur le build 11) : « Gardée » n'est plus éteinte : touchée, elle retire la
                // pièce des Envies (« Annuler » 4 s) ; occupée le temps de retrouver son Envie. VoiceOver : allumée, et ce
                // que fait le double toucher.
                busy={unkeepBusy === piece.id}
                selected={kept.has(piece.id)}
                accessibilityHint={kept.has(piece.id) ? t.result.keptRemoveHint : undefined}
              />
              {tryonItem ? (
                <TryonCell
                  title={piece.name}
                  onPress={() => {
                    holdPiece();
                    tryon.open(tryonItem);
                  }}
                />
              ) : null}
              <ActionCell
                icon={(tint) => <SendIcon size={ACTION_ROW_ICON_SIZE} tint={tint} strokeWidth={1.5} />}
                label={t.sendSheet.title}
                onPress={handleSend}
                testID="envoyer-piece"
              />
              <ActionCellMenu
                icon={(tint) => <MoreIcon size={ACTION_ROW_ICON_SIZE} tint={tint} />}
                label={t.result.moreShort}
                menuLabel={t.common.moreOptions}
                actions={moreActions(piece, true)}
                busy={lookBusy}
                testID="plus-piece"
              />
            </ActionRow>
            </Rise>
            {/* Retour du fondateur sur le build 15 (point 10 ; croquis validé le 28 décembre 2026) : l'alerte, sur une ligne qui ne
                s'ouvre que si on la touche (« il doit pouvoir l'ignorer »). */}
            {alertLine ? <PriceAlertCard key={piece.id} price={alertLine.price} currency={piece.currency} soldOut={alertLine.soldOut} state={alertLine.state} onChoose={(choice) => setAlertFromPage(piece, choice)} onFolded={heroReveal.revealFoldedLine} style={styles.alertCard} /> : null}
            {/* Le lien visible, à sa place (jamais sous « … » : décision du fondateur du 26 novembre). Croquis 39 : « Envoyer
                à un ami » est parti dans la case « Envoyer » ; « Plus disponible ? » reste seul. */}
            {canReportResult(alerts, piece) ? (
              <View style={styles.quietLinks}>
                <StockReportLink style={styles.quietLink} pieceName={piece.name} onPress={handleStockReport} />
              </View>
            ) : null}
            {/* Seconde main de luxe : sous « Plus disponible ? », seulement quand le serveur a retenu une seule maison (components/luxury-resale.tsx). */}
            <LuxuryResaleEntry resale={result.luxuryResale} />
            {/* L'alerte se lit et se règle sur sa ligne, juste au-dessus ; le message ne la redit que si la ligne ne parle pas du
                prix (pas de prix, ou épuisée). */}
            {/* Sans clé (VoiceOver ne relit pas le message à chaque pièce). Jamais sous « Garder » (recette du build 12 : la ligne arrivée après un retrait rapide). */}
            {kept.has(piece.id) && keptSaved.has(piece.id) ? (
              <KeptNotice pieceId={piece.id} onOpen={() => openWishlistFromSpotter(router)} alert={alertLine && !alertLine.soldOut ? "none" : keptNoticeAlert(keptWishes.get(piece.id), bought.has(piece.id))} below={ownTargetText(keptAlerts.get(piece.id), getActiveLocale())} onEdit={() => editAlertFor(piece)} onLayout={onKeptNoticeLayout} />
            ) : null}
            {piece.real && reported ? <ReportedLine reason={reported} actions={reportActions(piece)} /> : null}
            {actionError ? <ErrorMessage style={styles.actionError}>{actionError}</ErrorMessage> : null}
          </>
        ) : null}
        {/* Seconde main de luxe, sans grande carte : en haut de la liste. */}
        {!showBigCard ? <LuxuryResaleEntry style={styles.luxuryResaleTop} resale={result.luxuryResale} /> : null}

        {priceSort ? (
          <>
            {/* Retours du build 5 : les mêmes cartes qu'« Autres propositions » en « Pertinence », dans l'ordre du tri ;
                boutiques en attente : la ligne d'attente, au-dessus. */}
            {result.complement?.pending ? <ShopsPending /> : null}
            {priceList.length > 0 ? (
              <View style={styles.sectionHead}>
                {/* Simulateur du fondateur sur 1e300bf (18 décembre 2026, de AX3 à AX5 : « propositi / ons ») : le titre ne
                    grandit que tant que chacun de ses mots tient sur sa ligne, à côté du nombre (lib/text-fit.ts). */}
                <Text style={styles.sectionTitle} accessibilityRole="header" maxFontSizeMultiplier={othersTitleCap(priceListHeadCount(priceList))}>
                  {t.result.otherProposals}
                </Text>
                {/* Les seules cartes rangées sous ce titre, comme en « Pertinence » (sans prix : sous leur propre titre). */}
                <Text style={styles.sectionCount} accessibilityLabel={t.result.count(priceListHeadCount(priceList), null)}>
                  {priceListHeadCount(priceList)}
                </Text>
              </View>
            ) : null}
            <PriceSortedList key={priceSort} items={priceList} cheapestIndex={cheapest} onSelect={selectPiece} placements={placements} />
          </>
        ) : (
          <>
            {others.length > 0 ? (
              <>
                <View style={styles.sectionHead}>
                  <Text style={styles.sectionTitle} accessibilityRole="header" maxFontSizeMultiplier={othersTitleCap(others.length)}>
                    {t.result.otherProposals}
                  </Text>
                  {/* Tout ce que la section peut montrer, « Voir plus » compris (maquette « Écrin » 5). */}
                  <Text style={styles.sectionCount} accessibilityLabel={t.result.count(others.length, null)}>
                    {others.length}
                  </Text>
                </View>
                <View style={styles.grid}>
                  {/* Cartes (image, nom, boutique, prix, « Voir chez … ») : components/proposal-card.tsx. Deux colonnes à 8 pt. */}
                  {visibleOthers.map(({ piece: p, index }, i, list) => (
                    <ProposalCard
                      key={p.id}
                      piece={p}
                      onSelect={() => selectPiece(index)}
                      placement={placements.get(index)}
                      cheapest={index === cheapest}
                      column={i % 2 === 0 ? "left" : "right"}
                      rowHasMarks={rowHasMarksAt(list.map((entry) => entry.piece), i)}
                      neighbour={list[i ^ 1]?.piece}
                    />
                  ))}
                </View>
                {hiddenCount > 0 ? (
                  <Button
                    variant="secondary"
                    label={t.result.showMore(hiddenCount)}
                    onPress={() => {
                      setShowAllOthers(true);
                      // price_first : cette section ne montre que des propositions avec prix (analytics-events.ts, relecture F5).
                      track("similar_results_opened", { price_first: !noPriceAnywhere(result) });
                    }}
                    fullWidth
                    style={styles.secondary}
                  />
                ) : null}
              </>
            ) : null}

            {/* Voie C (lot c) : le complément, sous « Autres propositions » — jamais à leur place. Prix d'abord : la
                grande carte n'en vient que si aucune proposition de la recherche visuelle n'a de prix, et jamais
                quand les boutiques arrivent après l'affichage (boutiques ensuite : la ligne d'attente, à leur place). */}
            {result.complement?.pending ? <ShopsPending /> : null}
            <ResultComplement source="ai" others={sections.shopping} query={result.complement?.query} onSelect={selectPiece} placements={placements} cheapestIndex={cheapest} />
            <View onLayout={onWordsLayout}>
              {/* Précision par écrit (lot 7A) : boutiques trouvées avec les mots, déjà montrées en haut (WordsOutcome) : pas deux fois. */}
              {bottomWordsSectionHidden(result) ? null : (
                <ResultComplement
                  source="words"
                  others={sections.words}
                  textStatus={result.complement?.textStatus}
                  onSelect={selectPiece}
                  placements={placements}
                  cheapestIndex={cheapest}
                />
              )}
            </View>
            {/* Prix d'abord : les propositions sans prix en dernier, repliées ; « Que cherchez-vous ? » reste tout en bas (clavier). */}
            <View
              ref={noPriceSection}
              onLayout={(event) => {
                noPriceTop.current = event.nativeEvent.layout.y;
              }}
            >
              <NoPriceSection
                pieces={sections.withoutPrice}
                open={noPriceOpen}
                onToggle={toggleWithoutPrice}
                caption={!noticeShown}
                onSelect={selectPiece}
                placements={placements}
              />
            </View>
          </>
        )}
        {/* Croquis 42 : « Que cherchez-vous ? » s'ouvre depuis « Ce n'est pas la bonne pièce ? » (« Décrire avec des
            mots »), le champ prêt ; il reste ici quand il part de lui-même (lien vidéo sans prix) ou pour dire qu'il a
            déjà été lancé. Plus jamais un second point d'entrée affiché d'office. */}
        {describeOpen || autoTextRunning || textSearchUsed ? textSearch(!describeOpen) : null}
        {/* Lot « effacer l'historique » : « Supprimer cette recherche » (caché tant que le serveur n'annonce pas la fonction, donc sans la migration 0059). */}
        {result.searchId ? <EraseThisSearchLink searchId={result.searchId} onErased={() => closeSpotter(router)} /> : null}
      </ScrollView>
      {photoSwap.layer}
      </View>
      </AboutResultsContext.Provider>
      </ProposalLiftContext.Provider>
      </ProposalMenuContext.Provider>
      </OfferWatchContext.Provider>

      {/* Retours du build 4 (proposition du fondateur) : la barre d'icônes du bas, la même que sur les onglets ; la loupe
          remonte tout en haut, ou ferme les résultats quand la page est déjà en haut. Posée avant les feuilles : elles
          passent par-dessus (Modal). */}
      {tabBar}

      {lookTarget ? (
        <LookConfirmSheet date={formatLongDate(dayOf(result.createdAt) ?? "", getActiveLocale())} onConfirm={confirmLook} onClose={() => setLookTarget(null)} />
      ) : null}

      {/* Croquis 39 « Un seul Envoyer » : la feuille commune, pour la pièce de la grande carte ou d'une carte. Une personne :
          la proposition part dans vos Messages (`matchId`, comme l'ancien « Envoyer à un ami ») ; une pièce de
          démonstration n'a que les actions du dessous. « Publier sur mon profil » la garde d'abord (une publication part
          d'une Envie). « Copier le lien » et « Partager vers… » : la page look quand elle est possible. */}
      <SendSheet
        visible={sendTarget !== null}
        onClose={() => setSendTarget(null)}
        card={sendShown?.piece.real ? { kind: "match", id: sendShown.piece.id } : null}
        actions={
          sendShown
            ? {
                publish: sendShown.piece.real ? { defaultPrivacy: profile?.defaultPrivacy ?? "followers", onPublish: (privacy) => void publishPiece(sendShown.piece, privacy) } : undefined,
                copyLink:
                  lookShareAllowed(lookStatus, sendShown.piece, result) || sendShown.piece.affiliateUrl || sendShown.piece.merchantUrl ? () => void shareFor(sendShown.piece, "copy") : undefined,
                shareTo: () => void shareFor(sendShown.piece),
              }
            : {}
        }
        // Statistiques : d'où la pièce est partie, rien d'autre (liste fermée, consentement).
        onSent={() => {
          if (sendShown) track("piece_sent_to_friend", { from: sendShown.from });
        }}
      />

      {alerts.available ? <StockReportSheet target={stockReport} onClose={() => setStockReport(null)} /> : null}

      {alerts.available && alertTarget ? (
        <WishAlertSheet
          wish={alertTarget.wish}
          state={keptAlerts.get(alertTarget.pieceId) ?? null}
          visible={alertSheetOpen}
          onClose={() => setAlertSheetOpen(false)}
          onSaved={(saved) => {
            setKeptAlerts((prev) => new Map(prev).set(alertTarget.pieceId, saved));
            setKeptWishes((prev) => new Map(prev).set(alertTarget.pieceId, { wishId: alertTarget.wish.id, alert: bellOn(saved) ? "on" : "off" }));
          }}
        />
      ) : null}

      {/* Point 5 (retours du fondateur sur le build 11) : « Je l'ai achetée » → « Dans quelle catégorie ? », la feuille
          commune, pour la pièce du menu qui l'a ouverte (gardée affichée pendant qu'elle redescend). */}
      <CategorySheet
        visible={categoryTarget !== null}
        onClose={() => setCategoryTarget(null)}
        onChoose={(category) => {
          if (!categoryShown) return;
          if (categoryShown.hold) holdPiece();
          void handleBought(categoryShown.piece, category);
        }}
      />

      <CorrectionsSheet visible={correctionsOpen} onClose={() => setCorrectionsOpen(false)} onDismiss={onCorrectionsSheetDismissed} options={sheetOptions}>
        {successList.length === 1 && successList[0] === "add_video" ? (
          <CorrectionButtons list={successList} actions={corrections.actions} onAddVideo={fromSheet(corrections.actions.add_video).onPress} importing={corrections.importing} />
        ) : null}
      </CorrectionsSheet>

      {/* Croquis 30 : la proposition des notifications d'alertes, après le premier « Garder ». */}
      {alertsPushOffer.sheet}

      {/* L'essayage de la grande carte. « Garder » et « Voir chez … » y sont ceux de la page. */}
      <TryonWindow
        openFor={tryon.openFor}
        piece={pieceToTry({ name: piece.name, imageHdUrl: piece.imageHdUrl, imageUrl: piece.imageUrl, price: heroPrice, shop: piece.merchantName }, piece)}
        keep={{ kept: kept.has(piece.id), busy: unkeepBusy === piece.id, onPress: () => void handleKeep() }}
        shop={
          <View>
            <Button label={buyLabel} onPress={() => void handleOpenMerchant()} icon={(tint) => <ExternalLinkIcon size={18} tint={tint} />} numberOfLines={2} maxFontSizeMultiplier={VIEW_AT_MAX_SCALE} fullWidth testID="boutique-depuis-essayage" />
            <AffiliateMention isAffiliate={isAffiliateLink(piece)} centered />
          </View>
        }
        onClose={tryon.close}
      />
      {/* Parcours 3 : « Vous l'avez achetée ? » au retour de la boutique. */}
      <PurchaseQuestionSheet question={purchase.question} actions={purchase.question ? questionActionsFor(purchase.question.target) : null} onClose={purchase.close} />
    </SafeAreaView>
  );
  // Parcours 3 : les « Voir chez … » des cartes (sections, complément, « Sans
  // prix », liste triée) guettent le retour de la boutique par ce contexte
  // (components/proposal-card.tsx, ShopLink).
  return <ShopWatchContext.Provider value={purchase.watch}>{screen}</ShopWatchContext.Provider>;
}

/** Voie B (lot c) : « Que cherchez-vous ? » est en bas de la liste ; au
 * clavier, l'écran y descend, sinon « Chercher » reste caché dessous sur
 * iPhone (même défaut que « Lancer », lancer.tsx). Seul champ de l'écran :
 * rien tant que l'invitation n'est pas affichée.
 * Build 11 (revue des champs, décision du fondateur du 14 décembre 2026 : « un seul mouvement ») : sur iPhone, la
 * descente part dès que le clavier commence à monter, avec lui, et non une fois arrivé (la liste remontait le champ
 * avec le clavier, puis repartait vers « Chercher » : deux sauts). Android n'a que « keyboardDidShow ». */
function useScrollToEndOnKeyboard(scrollRef: RefObject<ScrollView | null>, active: boolean) {
  useEffect(() => {
    if (!active) return;
    const event = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    // « Réduire les animations » (le réglage commun, lu à cet instant) : la page saute d'un coup au lieu de défiler.
    const subscription = Keyboard.addListener(event, () => scrollRef.current?.scrollToEnd({ animated: !reduceMotionNow() }));
    return () => subscription.remove();
  }, [scrollRef, active]);
}

/** Le clavier est-il ouvert ? (la barre du bas se cache alors). Sur le site, ces événements n'existent pas : faux. */
function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const shown = Keyboard.addListener("keyboardDidShow", () => setOpen(true));
    const hidden = Keyboard.addListener("keyboardDidHide", () => setOpen(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return open;
}

function FailureView({
  reason,
  textSearch,
  textNote,
  resumesOn,
  corrections,
  actions,
  onAddVideo,
  importing,
  onBack,
  error,
  scrollRef,
  bottomSpace,
  barCover,
  onScroll,
}: {
  reason: SpotFailReason;
  /** Voie B (lot c), « rien trouvé » seulement : « Que cherchez-vous ? »,
   * quand le serveur le propose. */
  textSearch: ReactNode;
  /** Voie B : la recherche par les mots n'a rien donné, ou n'a pas abouti. */
  textNote: string | null;
  /** Plafond du mois atteint (lot 4 quater) : jour de la reprise. */
  resumesOn?: string | null;
  /** Deux au plus, la plus utile d'abord (lib/spot-corrections.ts). */
  corrections: Correction[];
  actions: Record<Correction, Action>;
  onAddVideo: () => void;
  importing: boolean;
  onBack: () => void;
  error: string | null;
  /** La référence de la page de l'écran (la grande liste n'est pas affichée ici) : la loupe de la barre remonte celle-ci. */
  scrollRef: RefObject<ScrollView | null>;
  /** Place de la barre du bas sous le contenu (resultBottomSpace) et marge de l'indicateur (resultBarCover). */
  bottomSpace: number;
  barCover: number;
  /** La position de la page, lue par la loupe (useHeroReveal.onScroll). */
  onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
}) {
  useScrollToEndOnKeyboard(scrollRef, Boolean(textSearch));
  const copy = {
    no_match: [t.result.noMatchTitle, t.result.noMatchTip],
    technical: [t.result.technicalTitle, t.result.technicalTip],
    // Build 11 (erreurs) : pas de réseau au lancement ; rien n'est parti, la photo est gardée.
    offline: [t.result.offlineTitle, t.result.offlineTip],
    rate_limited: [t.result.rateLimitedTitle, t.result.rateLimitedTip],
    needs_photo: [t.result.previewUnavailableTitle, t.result.previewUnavailableTip],
    // Plafond des recherches (lot 4 quater) : pour le mois, la date de la reprise ;
    // le chiffre de la part et l'heure de reprise quand on les connaît (lot limites annoncées).
    capacity_day: capacityMessages("capacity_day", resumesOn),
    capacity_month: capacityMessages("capacity_month", resumesOn),
    capacity_user: capacityMessages("capacity_user", resumesOn),
    // Part du mois épuisée (lot quotas) : le mois et la date du retour.
    capacity_user_month: capacityMessages("capacity_user_month", resumesOn),
    // Recherche relue encore en cours (lot recherche coupée) : jamais « rien trouvé ».
    running: [t.searchRecovery.runningTitle, t.searchRecovery.runningTip],
    // Fournisseur en panne (disjoncteur, lot garde-fous) : rien n'a été compté.
    paused: [t.result.pausedTitle, t.result.pausedTip],
  }[reason];

  return (
    <ScrollView
      ref={scrollRef}
      contentContainerStyle={[styles.failContent, { paddingBottom: bottomSpace }]}
      scrollIndicatorInsets={{ bottom: barCover }}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode={Platform.OS === "web" ? "none" : "on-drag"}
      automaticallyAdjustKeyboardInsets
      onScroll={onScroll}
      onScrollToTop={onScroll}
      onScrollEndDrag={onScroll}
      onMomentumScrollEnd={onScroll}
      scrollEventThrottle={32}
      showsVerticalScrollIndicator={false}
      showsHorizontalScrollIndicator={false}
    >
      {/* Charte d'homogénéité (R16 ; croquis 26 « Un écran vide », validé par le fondateur le 16 décembre 2026) : le
          titre court et la phrase de l'état commun ; dessous, les corrections et « Que cherchez-vous ? » restent (ils
          relancent la recherche), puis « Retour à Spotter » en texte seul. */}
      <EmptyState title={copy[0]} message={copy[1]} style={styles.failState} />
      {/* Formules : une recherche laissée en arrière-plan, refusée pour le mois : ce qu'on peut faire (rien sans formules). */}
      {reason === "capacity_user_month" ? <LimitSheetOnce resumesOn={resumesOn} /> : null}
      {textNote ? <Text style={styles.failTip}>{textNote}</Text> : null}
      {error ? <ErrorMessage style={styles.actionError}>{error}</ErrorMessage> : null}
      {corrections.length > 0 ? <CorrectionButtons list={corrections} actions={actions} onAddVideo={onAddVideo} importing={importing} /> : null}
      {textSearch}
      <Button variant="tertiary" label={t.result.backToSpotter} onPress={onBack} style={styles.textButton} />
    </ScrollView>
  );
}

/** Point 21 : la page rouverte par l'effet « zoom » ne se referme plus que depuis le bord gauche (points depuis le bord).
 * L'effet est coupé aujourd'hui (components/zoom-transition.tsx) : gardé pour le jour où il serait rallumé. */
const ZOOM_DISMISS_EDGE = { maxX: 32 } as const;

/** Écart minimal du titre de la barre à chaque bord ; plus grand quand « Fermer » mesuré est plus large (grand texte). */
const NAV_TITLE_INSET = 76;
/** La place du « ‹ » de gauche (8 pt de marge de la barre, sa case de 44 pt, 8 pt d'air) : le titre décentré par le grand
 * texte s'arrête là. */
const NAV_BACK_ZONE = 60;
/** Le chevron du retour commun des écrans poussés (components/screen-header.tsx, PushedHeader : 28 pt). */
const NAV_BACK_ICON = 28;

const styles = themedStyles(() => ({
  root: { flex: 1, backgroundColor: color.porcelaine },
  screen: { flex: 1, backgroundColor: color.porcelaine },
  page: { flex: 1 },
  // Au moins 44 pt, jamais une hauteur fixe : aux plus grandes tailles de texte, « Fermer » et le titre poussent la
  // barre au lieu de déborder sur le contenu (analyse VoiceOver du 16 décembre 2026, R20).
  // Croquis 29 et R32 : le filet sous la barre, sa place réservée dès le chargement, visible quand la page passe dessous.
  nav: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.porcelaine },
  navSide: { minHeight: 44, minWidth: 44, paddingHorizontal: 8, justifyContent: "center" },
  // Points 19 et 20 : le « ‹ » commun des écrans poussés (44 pt sous le doigt, le chevron au centre).
  navBack: { minHeight: 44, minWidth: 44, alignItems: "center", justifyContent: "center" },
  // La case de droite : « Fermer », et la pastille du croquis 29 posée à sa place quand elle paraît.
  // Recette du build 12 : toute la largeur à droite du « ‹ » (flex 1, « Fermer » reste au bout) : la pastille posée
  // dedans y trouve sa place (dans une case de la largeur de « Fermer », son libellé passait sur trois lignes).
  navEnd: { flex: 1, minHeight: 44, minWidth: 44, justifyContent: "center", alignItems: "flex-end" },
  close: { fontSize: font.body, fontWeight: "400", color: color.encre },
  // Centré sur l'écran comme la maquette (« Fermer » est plus large que la case vide de droite) ; jamais sous les deux côtés.
  navTitleZone: { position: "absolute", top: 0, bottom: 0, left: NAV_TITLE_INSET, right: NAV_TITLE_INSET, justifyContent: "center" },
  // Même taille que « Fermer » (maquette 4) : les deux lignes de base sont alignées (lot « finitions de l'œil »).
  navTitle: { textAlign: "center", fontSize: font.body, fontWeight: "500", color: color.encre },
  // Point 36 : la mesure du titre, hors de la vue, sur une seule ligne, à sa largeur naturelle.
  navTitleMeasure: { position: "absolute", top: 0, left: 0, opacity: 0 },
  navEdgeShown: { borderBottomColor: color.filet },
  // Croquis 29 : la pastille « prix · Voir chez … » à droite de la barre (16 points du bord), dans une zone de 44 points,
  // posée sur la case de « Fermer » : le bouton principal commun en taille compacte (R9) ; le libellé passe à la ligne
  // plutôt que d'être coupé (R20), jamais plus large que la place à droite du « ‹ » (au rendu).
  pillZone: { position: "absolute", top: 0, bottom: 0, right: 0, minHeight: 44, justifyContent: "center", marginLeft: space.sm, marginRight: space.sm },
  // Retours du build 4 (barre du bas) : la page des résultats prend en plus la place de la barre (resultBottomSpace, au rendu).
  content: { paddingHorizontal: space.page, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  count: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginBottom: space.xs },
  verdictPlace: { minHeight: 1 },
  // Lot « finitions de l'œil » : marges resserrées pour que la rangée d'actions tienne sans défiler (390 × 844, titre de deux lignes).
  // Point 64 des retours du build 11 (les points de la galerie posés SUR ce surtitre) : avec la galerie, il passe sous
  // la bande de ses points (GALLERY_DOTS_BAND), jamais dessus, à toute taille de texte ; sans elle, 8 points comme avant.
  rankLabel: { ...surtitre, color: color.acier, marginTop: PIECE_GALLERY ? GALLERY_DOTS_BAND : space.sm },
  name: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, color: color.encre, lineHeight: serifLineHeight.title, marginTop: 4 },
  // Retours du build 5 : le prix en grand (taille du titre, police du téléphone, encre), la boutique à sa suite en gris.
  price: { fontSize: font.title, lineHeight: 28, fontWeight: PRICE_WEIGHT, color: color.encre, marginTop: space.xs },
  priceShop: { fontSize: font.secondary, fontWeight: "400", color: color.acier },
  // Sans prix : toute la ligne en gris, jamais ce long texte en grand.
  noPrice: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier, marginTop: space.xs },
  // « Une autre pièce de cette vidéo › » à gauche, « Ce n'est pas la bonne pièce ? » à droite (ou seul, à gauche) : une
  // rangée de 44 points au moins ; leur boîte de 44 points a déjà du vide sous le texte (croquis 29 : « Votre pièce »
  // est passée sur la grande image).
  contextRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", columnGap: space.md, minHeight: 44, marginBottom: space.xs },
  // Les mentions (zones touchables de 32 points pour un texte de 16) ne réservent plus leur marge vide à l'œil :
  // leur zone déborde sur l'espace de la ligne du prix et du bouton, sans les recouvrir (la ligne du prix est au-dessus :
  // sous le lien, c'est lui qui reçoit le toucher). alignSelf : la rangée a la largeur de son contenu ; minHeight :
  // « Le moins cher » seul y reste centré.
  // Recette du build 12 (point 57, 17 décembre 2026 : la pastille touchait le bas du nom de la boutique) : une rangée qui
  // passe à la ligne (flexWrap) range ses lignes EN HAUT de sa zone (alignContent vaut « flex-start » sur l'iPhone comme
  // sur le site) : seule, la pastille de 19 points n'était pas centrée dans ses 32 points mais collée en haut, 2 points
  // AU-DESSUS du bas de la ligne du prix. `alignContent: "center"` la centre vraiment, comme lib/price-row.ts le compte :
  // 4 points de vide au moins sous la boutique (BADGE_CLEARANCE, space.xs), au texte normal comme au grand texte.
  marks: { flexDirection: "row", flexWrap: "wrap", columnGap: space.sm, alignItems: "center", alignContent: "center", alignSelf: "flex-start", minHeight: 32, marginVertical: -8 },
  // Le haut de la rangée remonte du vide réellement libre au-dessus de son texte : 8 points au texte normal, moins au
  // grand texte (retours du build 4, lib/price-row.ts, marksPullUp). Avec « Le moins cher » (pastille de 19 points),
  // point 45 des retours du build 12 (17 décembre 2026) : la pastille garde toujours 4 points de vide sous le prix et sa
  // boutique, même sur deux lignes (2 points de remontée au texte normal ; la rangée descend au grand texte).
  // Croquis 29 : la ligne grise sous le prix (et « Prix vus le … »), juste au-dessus du bouton.
  infoUnderPrice: { marginTop: space.xs },
  pricesSeen: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginBottom: space.xs },
  // Pendant un zoom, la grande image (et son enveloppe) passe devant le titre et les boutons qui la suivent.
  heroLifted: { zIndex: 10 },
  // Charte d'homogénéité (R9, 16 décembre 2026) : la place du bouton principal commun (components/button.tsx).
  primary: { marginTop: 12 },
  // Build 11 (point 7a) : la grande carte que le filtre choisi ne retient pas : ce qui lui manque, à l'encre.
  outsideNote: { color: color.encre },
  secondary: { marginTop: space.sm },
  textButton: { alignSelf: "center", marginTop: space.sm },
  blockedLink: { ...lienSouligne, textAlign: "center", fontSize: font.caption, color: color.vert, fontWeight: "600", marginTop: 10, alignSelf: "center" },
  // Build 11 (croquis 10, décision du fondateur du 14 décembre 2026) : plus de cadre ni de filets, des pictogrammes nus
  // à parts égales ; la rangée commune (components/action-row.tsx) porte cases, libellés et deux rangées au grand texte.
  actions: { marginTop: space.sm },
  alertCard: { marginTop: space.md },
  actionError: { fontSize: font.caption, marginTop: space.sm },
  quietLinks: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", columnGap: space.lg, marginTop: 4 },
  quietLink: { alignSelf: "center", marginTop: 0 },
  luxuryResaleTop: { alignSelf: "flex-start", marginTop: 0 },
  sectionHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", marginTop: space.lg, marginBottom: 12 },
  sectionTitle: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, lineHeight: serifLineHeight.title, color: color.encre, flexShrink: 1 },
  sectionCount: { fontSize: font.caption, color: color.acier },
  // Deux colonnes à 8 pt (4 + 4, portés par chaque carte) : une carte seule en fin de rangée garde sa demi-largeur.
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: space.md },
  failContent: { flexGrow: 1, justifyContent: "center", paddingHorizontal: space.page, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  // L'état commun, sans ses marges propres : l'écran a déjà les siennes (16 pt).
  failState: { paddingHorizontal: 0, paddingVertical: 0 },
  failTip: { fontSize: font.secondary, color: color.acier, lineHeight: lineHeight.secondary, marginTop: space.sm, textAlign: "center" },
}));
