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
import { useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import * as Haptics from "expo-haptics";
import type { VideoProduct } from "@monapp/shared-types";
import { color, font, lineHeight, radius, space, weight } from "@/theme/tokens";
import { getActiveLocale, t } from "@/i18n";
import { confirmVideoProduct, keepVideoProduct } from "@/lib/api";
import { ApiError } from "@/lib/api-error";
import { formatPrice } from "@/lib/format";
import { Button } from "@/components/button";
import { ErrorMessage } from "@/components/error-message";
import { BookmarkIcon, ChevronIcon } from "@/components/icons";
import { MerchantLinkButton } from "@/components/merchant-link-button";
import { Sheet } from "@/components/sheet";
import { SpotImage } from "@/components/spot-image";
import { contentWidth } from "@/lib/text-fit";
import { withPressed } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

/** Vignettes montrées dans l'aperçu (croquis 46 : trois, l'une sur l'autre). */
const PEEK_THUMBS = 3;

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
  // La marque, seulement si le nom et la boutique ne la disent pas déjà.
  const said = `${product.productName} ${product.merchantName ?? ""}`.toLocaleLowerCase();
  const brand = product.brand && !said.includes(product.brand.toLocaleLowerCase()) ? product.brand : null;
  const textWidth = contentWidth(useWindowDimensions().width) - THUMB_WIDTH - space.cell;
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
          {price || brand ? (
            <Text style={styles.details}>
              {price ? <Text style={styles.price}>{price}</Text> : null}
              {price && brand ? "\u2002" : null}
              {brand}
            </Text>
          ) : null}
          <MerchantLinkButton url={product.merchantUrl} merchantName={product.merchantName} matchId={null} context="result" isAffiliate={product.isAffiliate} compact shopOnly maxWidth={textWidth} />
        </View>
      </View>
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
          style={withPressed([styles.confirm, done ? styles.confirmDone : null])}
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

/** L'aperçu juste sous le lecteur (croquis 46) : les trois premières vignettes, le nombre de pièces, la flèche. */
function PiecesPeek({ products, onOpen }: { products: readonly VideoProduct[]; onOpen: () => void }) {
  return (
    <Pressable
      onPress={onOpen}
      style={withPressed(styles.peek)}
      accessibilityRole="button"
      accessibilityLabel={t.videoLink.peekLabel(products.length)}
      accessibilityHint={t.videoLink.peekHint}
      testID="deja-trouvee"
    >
      <View style={styles.stack} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {products.slice(0, PEEK_THUMBS).map((product, index) => (
          <View key={product.productKey} style={[styles.stackThumb, index > 0 ? styles.stackOverlap : null]}>
            <SpotImage fallbackUri={product.imageUrl} style={styles.fill} fit="cover" size="small" />
          </View>
        ))}
      </View>
      <View style={styles.peekText}>
        <Text style={styles.peekTitle}>{t.videoLink.peekTitle(products.length)}</Text>
        <Text style={styles.peekLead}>{t.videoLink.peekLead}</Text>
      </View>
      {/* La flèche des lignes (R31 : une icône de la famille, jamais un caractère). */}
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <ChevronIcon direction="right" size={18} tint={color.acier} />
      </View>
    </Pressable>
  );
}

/** L'aperçu et sa feuille, ou rien. `showEmpty` : vidéo encore inconnue, une phrase discrète invite à la spotter la
 * première. `post` (build 10, textes FR + EN) : une publication de photos ou une publication Instagram, pas « cette
 * vidéo ». */
export function VideoProducts({ products, videoUrl, showEmpty, post = false }: { products: readonly VideoProduct[]; videoUrl: string; showEmpty: boolean; post?: boolean }) {
  const [open, setOpen] = useState(false);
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

  if (products.length === 0) return showEmpty ? <Text style={styles.empty}>{post ? t.videoLink.firstToSpotPost : t.videoLink.firstToSpot}</Text> : null;
  return (
    <View style={styles.section}>
      <PiecesPeek products={products} onOpen={() => setOpen(true)} />
      <Sheet visible={open} onClose={() => setOpen(false)} title={post ? t.videoLink.productsTitlePost : t.videoLink.productsTitle} style={styles.sheet} testID="feuille-deja-trouvee">
        <Text style={styles.sheetLead}>{t.videoLink.peekLead}</Text>
        <ScrollView style={styles.list} contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
          {products.map((product) => (
            <ProductCard
              key={product.productKey}
              product={product}
              keep={keeps.get(product.productKey)}
              onKeep={() => void keep(product)}
              state={confirmState(product)}
              onConfirm={() => void confirm(product)}
            />
          ))}
        </ScrollView>
      </Sheet>
    </View>
  );
}

const THUMB_WIDTH = 56;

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
  sheetLead: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, textAlign: "center", paddingHorizontal: space.page, marginBottom: space.sm },
  list: { flexGrow: 0 },
  // Version 6 : les pièces posées sur la feuille, sans cadre ; la même ligne que « À voir dans Instagram »
  // (components/instagram-elsewhere-card.tsx), puis ses deux actions en texte.
  listContent: { paddingHorizontal: space.page, paddingTop: space.sm, paddingBottom: space.md, gap: space.md },
  card: {},
  row: { flexDirection: "row", gap: space.cell, alignItems: "center" },
  thumb: { width: THUMB_WIDTH, height: 70, borderRadius: radius.vignette, borderCurve: "continuous", backgroundColor: color.plinthe, overflow: "hidden" },
  fill: { width: "100%", height: "100%" },
  text: { flex: 1, minWidth: 0 },
  name: { fontSize: font.secondary, color: color.encre, lineHeight: lineHeight.secondary },
  details: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption },
  price: { color: color.encre, fontWeight: weight.semibold },
  actions: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", columnGap: space.sm },
  // Le bouton texte commun, aligné sur la marge.
  keep: { marginLeft: -space.sm },
  confirm: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  confirmDone: { opacity: 0.7 },
  confirmLabel: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre, fontWeight: "600" },
  confirmDoneLabel: { color: color.acier },
  error: { fontSize: font.caption, lineHeight: lineHeight.caption },
  empty: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption, textAlign: "center", marginTop: space.lg, alignSelf: "stretch" },
}));
