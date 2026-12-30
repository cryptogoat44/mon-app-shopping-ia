// « Pièces déjà repérées dans cette vidéo » (mission « liens vidéo ») : la
// mémoire collective, telle que le serveur la rend (triée par confirmations,
// puis apparitions, puis récence — jamais par commission), sans jamais dire
// qui a trouvé quoi. Chaque carte : image, nom, prix, boutique, « Voir chez
// <boutique> » (bouton marchand habituel, mention « Lien affilié » comprise)
// et « C'est bien cette pièce ».
// Build 11, croquis 46 « Déjà trouvée » (validé par le fondateur le 16 décembre 2026 ; analyse « expérience » n° 8, « la
// réponse de la communauté d'abord ») : juste sous le lecteur, à la place de la longue liste, un aperçu compact
// (« Déjà trouvée · 3 pièces », trois vignettes, « par la communauté, sans nouvelle recherche ») qui ouvre la feuille
// commune (R1) avec les cartes. Chaque carte gagne « Garder » (vos Envies, comme un résultat gardé : POST
// /api/video-links/keep ; aucune nouvelle recherche, aucun crédit). « Gardée » s'affiche tout de suite (R26) et revient
// avec une phrase sous la carte si le serveur refuse ; la vibration « enregistré » d'iOS une fois gardée (R17). Ce qui
// est gardé le reste à l'écran, feuille fermée puis rouverte. Les mêmes écrans qu'avant le montrent (le lecteur de
// l'iPhone, components/official-gate.tsx ; celui du site et d'Android, app/(app)/spot/lecteur.tsx).
// 26 décembre 2026 (idée validée par le fondateur : « Garde les 4 ») : sous le lecteur officiel de l'iPhone, l'aperçu et sa
// feuille laissent la place à un onglet et à la page d'en dessous (components/found-floor.tsx), avec les mêmes cartes et le
// même état (`useFoundPieces`, `FoundList`). La page de secours et l'autre lecteur gardent l'aperçu et sa feuille.
import { useRef, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import type { VideoProduct } from "@monapp/shared-types";
import { color, font, lineHeight, radius, space, weight } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { getActiveLocale, t } from "@/i18n";
import { confirmVideoProduct, keepVideoProduct } from "@/lib/api";
import { ApiError } from "@/lib/api-error";
import { formatPrice } from "@/lib/format";
import { ownPiecesApart, type OwnPiece } from "@/lib/media-library-rules";
import { recentDayCompact, recentDayLabel } from "@/lib/recent-searches";
import { useDayStart } from "@/lib/use-clock";
import { Button } from "@/components/button";
import { ErrorMessage } from "@/components/error-message";
import { BookmarkIcon, ChevronIcon } from "@/components/icons";
import { MerchantLinkButton } from "@/components/merchant-link-button";
import { PieceTile } from "@/components/piece-tile";
import { RewardQuestionHost } from "@/components/reward-question";
import { Rise } from "@/components/rise";
import { Sheet, type SheetHandle } from "@/components/sheet";
import { SpotImage } from "@/components/spot-image";
import { withPressed } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

/** Vignettes montrées dans l'aperçu (croquis 46 : trois, l'une sur l'autre). */
const PEEK_THUMBS = 3;
const NO_OWN: readonly OwnPiece[] = [];

/** « Garder » d'une carte : gardée (tout de suite, R26), ou refusée par le serveur (la phrase sous la carte). */
type KeepState = { kind: "kept" } | { kind: "failed"; message: string };
/** « C'est bien cette pièce » d'une carte. */
type ConfirmState = "idle" | "sending" | "done" | "failed";

function ProductCard({
  product,
  keep,
  onKeep,
  state,
  onConfirm,
}: {
  product: VideoProduct;
  keep: KeepState | undefined;
  onKeep: () => void;
  state: ConfirmState;
  onConfirm: () => void;
}) {
  const price = product.priceMin !== null ? formatPrice(product.priceMin, product.currency, getActiveLocale()) : null;
  const details = [product.brand, price, product.merchantName].filter(Boolean).join(" · ");

  const done = state === "done";
  const kept = keep?.kind === "kept";
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={styles.thumb}>
          <SpotImage fallbackUri={product.imageUrl} style={styles.fill} fit="cover" size="small" accessibilityLabel={product.productName} />
        </View>
        <View style={styles.text}>
          <Text style={styles.name} numberOfLines={2}>
            {product.productName}
          </Text>
          {details ? <Text style={styles.details}>{details}</Text> : null}
        </View>
      </View>
      <MerchantLinkButton url={product.merchantUrl} merchantName={product.merchantName} matchId={null} context="result" isAffiliate={product.isAffiliate} />
      {/* « Garder » à gauche (le signet, comme sous un résultat), « C'est bien cette pièce » à droite. */}
      <View style={styles.actions}>
        <Button
          variant="tertiary"
          label={kept ? t.result.kept : t.result.keep}
          icon={(tint) => <BookmarkIcon size={22} tint={tint} filled={kept} />}
          onPress={onKeep}
          disabled={kept}
          accessibilityLabel={kept ? t.result.kept : t.collections.keepLabel(product.productName)}
          testID={`garder-${product.productKey}`}
          style={styles.keep}
        />
        <Pressable
          style={[styles.confirm, done ? styles.confirmDone : null]}
          onPress={onConfirm}
          disabled={done || state === "sending"}
          accessibilityRole="button"
          accessibilityState={{ disabled: done || state === "sending" }}
        >
          <Text style={[styles.confirmLabel, done ? styles.confirmDoneLabel : null]}>{done ? t.videoLink.thanks : t.videoLink.confirm}</Text>
        </Pressable>
      </View>
      {keep?.kind === "failed" ? <ErrorMessage style={styles.error}>{keep.message}</ErrorMessage> : null}
      {state === "failed" ? <ErrorMessage style={styles.error}>{t.videoLink.confirmFailed}</ErrorMessage> : null}
    </View>
  );
}

/** Ses propres pièces (retour du build 13) : la photo de boutique et le jour, trois par rangée ; toucher rouvre les
 * résultats. Le téléphone ne garde ni le nom ni le prix : ils sont relus sur la page des résultats. */
function OwnPieces({ pieces, onOpen, rise }: { pieces: readonly OwnPiece[]; onOpen: (searchId: string) => void; rise?: number }) {
  const today = new Date(useDayStart());
  const locale = getActiveLocale();
  return (
    <View style={styles.own}>
      {pieces.map((piece, index) => {
        const day = new Date(piece.searchedAt).toISOString();
        return (
          <Rise key={piece.searchId} active={rise !== undefined} order={riseOrder(index)} delay={rise} style={styles.ownPlace}>
            <Pressable
              onPress={() => onOpen(piece.searchId)}
              style={withPressed(styles.ownPiece)}
              accessibilityRole="button"
              accessibilityLabel={t.videoLink.ownLabel(recentDayLabel(day, locale, today))}
              accessibilityHint={t.videoLink.ownHint}
              testID={`ma-piece-${piece.searchId}`}
            >
              <PieceTile variant="grid" corner="tileSmall" size="card" fallbackUri={piece.image.url} hdUri={piece.image.hdUrl} />
              <Text style={styles.ownDay} numberOfLines={1} maxFontSizeMultiplier={OWN_DAY_MAX_SCALE}>
                {recentDayCompact(day, locale, today)}
              </Text>
            </Pressable>
          </Rise>
        );
      })}
    </View>
  );
}

/** L'aperçu juste sous le lecteur (croquis 46) : les trois premières vignettes, le nombre de pièces, la flèche. */
function PiecesPeek({ thumbs, count, lead, onOpen }: { thumbs: readonly { key: string; uri: string }[]; count: number; lead: string; onOpen: () => void }) {
  return (
    <Pressable
      onPress={onOpen}
      style={withPressed(styles.peek)}
      accessibilityRole="button"
      accessibilityLabel={t.videoLink.peekLabel(count, lead)}
      accessibilityHint={t.videoLink.peekHint}
      testID="deja-trouvee"
    >
      <View style={styles.stack} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {thumbs.slice(0, PEEK_THUMBS).map((thumb, index) => (
          <View key={thumb.key} style={[styles.stackThumb, index > 0 ? styles.stackOverlap : null]}>
            <SpotImage fallbackUri={thumb.uri} style={styles.fill} fit="cover" size="small" />
          </View>
        ))}
      </View>
      <View style={styles.peekText}>
        <Text style={styles.peekTitle}>{t.videoLink.peekTitle(count)}</Text>
        <Text style={styles.peekLead}>{lead}</Text>
      </View>
      {/* La flèche des lignes (R31 : une icône de la famille, jamais un caractère). */}
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <ChevronIcon direction="right" size={18} tint={color.acier} />
      </View>
    </Pressable>
  );
}

/** « Aujourd'hui » tient entier sous une vignette d'un tiers de page. */
const OWN_DAY_MAX_SCALE = 1.4;

/** Ce que cette publication a déjà donné, et l'état des cartes (gardées, confirmées) : le même sous l'onglet du lecteur et dans
 * la feuille. */
export interface FoundPieces {
  mine: readonly OwnPiece[];
  products: readonly VideoProduct[];
  /** Ses pièces d'abord, puis celles de la communauté. */
  thumbs: readonly { key: string; uri: string }[];
  /** « par vous, sans nouvelle recherche ». */
  lead: string;
  keepState: (product: VideoProduct) => KeepState | undefined;
  confirmState: (product: VideoProduct) => ConfirmState;
  keep: (product: VideoProduct) => Promise<void>;
  confirm: (product: VideoProduct) => Promise<void>;
}

/** Les pièces déjà repérées ici ; null : aucune. `own` (retour du fondateur sur le build 13) : ses propres pièces, gardées
 * sur ce téléphone ; elles passent d'abord. */
export function useFoundPieces({ products, own = NO_OWN, videoUrl }: { products: readonly VideoProduct[]; own?: readonly OwnPiece[]; videoUrl: string }): FoundPieces | null {
  const [keeps, setKeeps] = useState<ReadonlyMap<string, KeepState>>(() => new Map());
  // Relecture finale du build 11 : la feuille démonte ses cartes quand elle se ferme ; « Merci » (comme « Gardée ») est
  // donc gardé ici, sinon « C'est bien cette pièce » reviendrait à la réouverture et se laisserait renvoyer.
  const [confirms, setConfirms] = useState<ReadonlyMap<string, ConfirmState>>(() => new Map());
  const confirmState = (product: VideoProduct): ConfirmState => confirms.get(product.productKey) ?? (product.confirmedByMe ? "done" : "idle");

  async function confirm(product: VideoProduct) {
    const current = confirmState(product);
    if (current === "done" || current === "sending") return;
    setConfirms((previous) => new Map(previous).set(product.productKey, "sending"));
    try {
      await confirmVideoProduct({ url: videoUrl, productKey: product.productKey });
      setConfirms((previous) => new Map(previous).set(product.productKey, "done"));
    } catch {
      setConfirms((previous) => new Map(previous).set(product.productKey, "failed"));
    }
  }

  async function keep(product: VideoProduct) {
    if (keeps.get(product.productKey)?.kind === "kept") return;
    setKeeps((previous) => new Map(previous).set(product.productKey, { kind: "kept" }));
    try {
      await keepVideoProduct(videoUrl, product);
      // Charte (R17) : la vibration « enregistré » d'iOS, une fois l'Envie créée, jamais au toucher.
      if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (error) {
      // Plafond d'envies atteint : la phrase du serveur (« retirez-en une ») ; sinon la phrase de « Garder ».
      const message = error instanceof ApiError && error.body?.error === "wishlist_full" ? error.message : t.result.keepError;
      setKeeps((previous) => new Map(previous).set(product.productKey, { kind: "failed", message }));
    }
  }

  const mine = ownPiecesApart(own, products);
  if (products.length === 0 && mine.length === 0) return null;
  const lead = mine.length === 0 ? t.videoLink.peekLead : products.length === 0 ? t.videoLink.peekLeadOwn : t.videoLink.peekLeadBoth;
  const thumbs = [...mine.map((piece) => ({ key: piece.searchId, uri: piece.image.url })), ...products.map((product) => ({ key: product.productKey, uri: product.imageUrl }))];
  return { mine, products, thumbs, lead, keepState: (product) => keeps.get(product.productKey), confirmState, keep, confirm };
}

/** Les pièces montent l'une après l'autre ; au-delà d'un écran, toutes ensemble. */
const RISE_ROWS = 9;
const riseOrder = (index: number) => Math.min(index, RISE_ROWS);

/** Ses pièces, puis celles de la communauté. `rise` : elles montent à leur place, après ce délai (ms) ; sans lui, rien ne bouge. */
export function FoundList({ found, onOpenOwn, rise }: { found: FoundPieces; onOpenOwn: (searchId: string) => void; rise?: number }) {
  const { mine, products } = found;
  const both = mine.length > 0 && products.length > 0;
  return (
    <>
      {both ? <Text style={styles.group} accessibilityRole="header">{t.videoLink.ownTitle}</Text> : null}
      {mine.length > 0 ? <OwnPieces pieces={mine} onOpen={onOpenOwn} rise={rise} /> : null}
      {both ? <Text style={styles.group} accessibilityRole="header">{t.videoLink.communityTitle}</Text> : null}
      {products.map((product, index) => (
        <Rise key={product.productKey} active={rise !== undefined} order={riseOrder(mine.length + index)} delay={rise}>
          <ProductCard product={product} keep={found.keepState(product)} onKeep={() => void found.keep(product)} state={found.confirmState(product)} onConfirm={() => void found.confirm(product)} />
        </Rise>
      ))}
    </>
  );
}

/** Rien à montrer (jamais spottée, ou des pièces qui attendent un deuxième membre) : une phrase discrète invite à
 * spotter, sans dire que personne ne l'a fait. `post` (build 10, textes FR + EN) : une publication de photos ou une
 * publication Instagram, pas « cette vidéo ». */
export function NothingFound({ post }: { post: boolean }) {
  return <Text style={styles.empty}>{post ? t.videoLink.firstToSpotPost : t.videoLink.firstToSpot}</Text>;
}

/** L'aperçu et sa feuille, ou rien. `showEmpty` : rien à montrer encore, la phrase qui invite à spotter
 * (jamais quand la personne y a déjà ses propres pièces). */
export function VideoProducts({
  products,
  own = NO_OWN,
  onOpenOwn,
  onBrowse,
  videoUrl,
  showEmpty,
  post = false,
}: {
  products: readonly VideoProduct[];
  own?: readonly OwnPiece[];
  onOpenOwn?: (searchId: string) => void;
  /** Le membre ouvre la feuille des pièces : la vidéo qui se prépare derrière ne doit pas prendre sa place. */
  onBrowse?: () => void;
  videoUrl: string;
  showEmpty: boolean;
  post?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const sheet = useRef<SheetHandle>(null);
  const found = useFoundPieces({ products, own, videoUrl });
  // La feuille descend d'abord, puis la page des résultats arrive (jamais une page sous une feuille ouverte).
  const openMine = (searchId: string) =>
    sheet.current?.close(() => {
      setOpen(false);
      onOpenOwn?.(searchId);
    });
  const browse = () => {
    onBrowse?.();
    setOpen(true);
  };
  if (!found) return showEmpty ? <NothingFound post={post} /> : null;
  const { thumbs, lead } = found;
  return (
    <View style={styles.section}>
      <PiecesPeek thumbs={thumbs} count={thumbs.length} lead={lead} onOpen={browse} />
      {/* `nested` : « Voir chez … » peut poser la question du lien affilié, par-dessus cette feuille. */}
      <Sheet ref={sheet} visible={open} onClose={() => setOpen(false)} title={post ? t.videoLink.productsTitlePost : t.videoLink.productsTitle} style={styles.sheet} testID="feuille-deja-trouvee" nested={<RewardQuestionHost />}>
        <Text style={styles.sheetLead}>{lead}</Text>
        <ScrollView style={styles.list} contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
          <FoundList found={found} onOpenOwn={openMine} />
        </ScrollView>
      </Sheet>
    </View>
  );
}

const styles = themedStyles(() => ({
  // Juste sous le lecteur (croquis 46 : 8 pt sous le cadre).
  section: { alignSelf: "stretch", marginTop: space.sm },
  // L'aperçu : une carte basse (60 pt, croquis 46) sur la surface, au rayon des cartes (R27), filet fin.
  peek: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: space.sm,
    borderRadius: radius.card,
    borderCurve: "continuous",
    backgroundColor: color.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.filet,
  },
  stack: { flexDirection: "row" },
  // Trois vignettes l'une sur l'autre, séparées par le fond de la carte (croquis 46).
  stackThumb: { width: 36, height: 36, borderRadius: radius.thumb, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.plinthe, borderWidth: 2, borderColor: color.surface },
  stackOverlap: { marginLeft: -space.sm },
  peekText: { flex: 1, minWidth: 0 },
  peekTitle: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  peekLead: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  // La feuille (croquis 27) : la phrase de l'aperçu en légende sous le titre, puis les cartes, qui défilent.
  sheet: { maxHeight: "85%" },
  sheetLead: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, textAlign: "center", paddingHorizontal: space.md, marginBottom: space.sm },
  list: { flexGrow: 0 },
  listContent: { paddingHorizontal: space.md, paddingBottom: space.md, gap: space.md },
  group: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  // Trois par rangée, comme les grilles du profil ; à une seule pièce, la même case, au début de la rangée.
  own: { flexDirection: "row", flexWrap: "wrap", columnGap: "3.5%", rowGap: space.md },
  ownPlace: { width: "31%" },
  ownPiece: { gap: 6 },
  ownDay: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  // Charte (R27) : UN rayon pour les cartes et encadrés (radius.card, 12 ; croquis 28).
  card: { borderWidth: 1, borderColor: color.filet, borderRadius: radius.card, borderCurve: "continuous", padding: space.md, gap: space.sm },
  row: { flexDirection: "row", gap: space.md, alignItems: "center" },
  thumb: { width: 72, height: 72, borderRadius: radius.thumb, borderCurve: "continuous", backgroundColor: color.plinthe, overflow: "hidden" },
  fill: { width: "100%", height: "100%" },
  text: { flex: 1, gap: 4 },
  name: { fontSize: font.secondary, color: color.encre, fontWeight: "600", lineHeight: lineHeight.secondary },
  details: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption },
  actions: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", columnGap: space.sm },
  // Le bouton texte commun, aligné sur le bord de la carte.
  keep: { marginLeft: -space.sm },
  confirm: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  confirmDone: { opacity: 0.7 },
  confirmLabel: { ...lienSouligne, fontSize: font.secondary, color: color.vert, fontWeight: "600" },
  confirmDoneLabel: { color: color.acier, textDecorationLine: "none", borderBottomWidth: 0 },
  error: { fontSize: font.caption, lineHeight: lineHeight.caption },
  empty: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption, textAlign: "center", marginTop: space.lg, alignSelf: "stretch" },
}));
