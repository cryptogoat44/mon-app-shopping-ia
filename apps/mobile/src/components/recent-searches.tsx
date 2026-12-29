import { memo, useContext, useRef, useState } from "react";
import { Pressable, Text, TextInput, useWindowDimensions, View } from "react-native";
import { NoticeFill } from "@/components/notice-fill";
import { color, font, getActiveScheme, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { getActiveLocale, t } from "@/i18n";
import type { Piece } from "@/api/types";
import { ClockIcon, CloseIcon, SearchIcon } from "@/components/icons";
import { BellMark } from "@/components/bell-mark";
import { PieceTile } from "@/components/piece-tile";
import { recentDayLabel, recentDayShort } from "@/lib/recent-searches";
import { useDayStart } from "@/lib/use-clock";
import { oneLineMaxScale, placeholderFor, RECENT_TILE_PRICE, recentTilePriceBeside, recentTileShopStacked } from "@/lib/text-fit";
import { PlaceholderMeasure } from "@/components/placeholder-measure";
import { FieldSilk } from "@/components/silk";
import { themedStyles } from "@/theme/themed-styles";
// Charte (R23) : l'appui commun (0,6), plus une opacité à part (0,7).
import { listRowPress, pressedStyle } from "@/theme/pressed";
import { HistoryEraseContext } from "@/components/history-erase-sheet";
import { ActionContextMenu } from "@/components/action-menu";
import { RecentSearchActionsContext } from "@/components/recent-search-actions";
import { recentSearchMenuActions } from "@/lib/native-menus";
import { markSearchOpened } from "@/lib/background-search";
import { recentTileBadge, recentTilePrice, recentTileSpoken, type RecentTileState } from "@/lib/recent-search-state";
import { ZoomLink } from "@/components/zoom-transition";
import { liftPhoto, placeOf } from "@/components/photo-flight";
import { TILE_RATIO } from "@/lib/piece-image";
import { twoColumnCellWidth } from "@/lib/cell-width";
import type { Href } from "expo-router";

/** La moitié de l'écart entre les deux colonnes. */
const COLUMN_GAP = 4;

/** Une recherche récente : sa pièce (celle que vous avez rangée, sinon la meilleure proposition) et son jour ; croquis 44 :
 * `kept` / `bought` quand un serveur récent dit que cette pièce est dans vos Envies / Mes achats ; `alerted` : son alerte
 * est allumée. */
export interface RecentSearch {
  searchId: string;
  createdAt: string;
  piece: Piece;
  kept?: true;
  bought?: true;
  alerted?: true;
}

/** Une case de « Récemment spottées » (retours du build 3, point 7 : « deux
 * et deux côte à côte qui se suivent en descendant », « les coins arrondis
 * également sur chaque photo ») : la tuile de pièce de la grille (4:5, coins
 * doux), le nom sur une ligne, le jour et la boutique. Deux cases
 * par rangée ; toutes de même hauteur (condition de `numColumns`). Une seule
 * étiquette VoiceOver par case : la tuile n'en porte pas. Image en deux temps
 * (la vignette de la recherche, puis l'originale du marchand si elle est plus
 * nette), comme les grilles des Envies et du Vault. */
// Lot « effacer l'historique » : sur l'accueil, et seulement quand le serveur
// propose l'effacement (HistoryEraseContext), l'appui long ouvre la feuille de
// confirmation, et la même action est offerte à VoiceOver (« Supprimer de
// l'historique », menu Actions). L'appui long seul n'efface rien.
// Build 11, troisième vague (croquis 18, validé par le fondateur le 15 décembre
// 2026) : sur l'iPhone, l'appui long soulève la case et ouvre le menu d'iOS
// (« Rouvrir », « Supprimer » en rouge, components/native-menu.ios.tsx) ;
// « Supprimer » pose l'alerte centrée. VoiceOver garde son action. Le site
// (aucun appui long à la souris) garde la feuille et la ligne du résultat.
// Croquis 33 « Transitions comme Instagram » (validé par le fondateur le 16 décembre 2026) : avec `zoom` (la même page
// que `onOpen`), l'effet « zoom » d'iOS, COUPÉ depuis le build 11 (components/zoom-transition.tsx). Aujourd'hui, c'est une
// copie de la photo qui grandit jusqu'à la grande image des résultats, sur l'iPhone (components/photo-flight.tsx) ; ailleurs,
// et avec « Réduire les animations », le glissement habituel. « Rouvrir » du menu garde `onOpen`.
// Croquis 44 « Un historique qui raconte » (validé par le fondateur le 16 décembre 2026) : la case montre son prix (à
// droite du nom) et où elle en est — une pastille posée en haut à gauche de la photo (« Nouveau », « Achetée »,
// « −20 % », « Gardée » ; lib/recent-search-state.ts) ; l'appui long (R4, components/action-menu.tsx) : « Rouvrir »,
// « Garder » (tant que la pièce n'est ni gardée ni achetée), « Envoyer » (la feuille du croquis 39), « Supprimer » (en
// rouge, l'alerte au centre). Le menu d'iOS sur l'iPhone, la feuille commune ailleurs ; VoiceOver a les mêmes actions.
// « Garder » et « Envoyer » viennent de l'accueil (components/recent-search-actions.tsx) ; ailleurs, seulement les deux
// d'avant. Ouvrir la case lui retire « Nouveau » (croquis 45, lib/background-search.ts).
// Build 12, lot 7 (fluidité, audit du 18 décembre 2026) : la case est mémorisée (React.memo) ; l'écran lui donne des
// fonctions stables qui reçoivent la case (`onOpen(entry)`, `zoomOf(entry)`) au lieu de fonctions recréées à chaque
// rendu : une frappe, un prix ou un retour sur Spotter ne redessinent plus les cases (ni leur menu d'iOS) qui n'ont pas
// changé. Même affichage, mêmes gestes.
// Retour du fondateur sur le build 15 (29 décembre 2026 : « qu'on voit directement avec une petite cloche ») : la pièce de la
// case dont l'alerte est allumée porte la cloche de vos Envies, au coin droit de la photo (components/bell-mark.tsx). Elle
// dit seulement l'état : l'alerte se règle sur la page qui s'ouvre. VoiceOver le lit dans le nom de la case.
export const RecentSearchTile = memo(function RecentSearchTile({
  entry,
  column,
  onOpen,
  zoomOf,
}: {
  entry: RecentSearch;
  column: "left" | "right";
  /** `flying` : la photo de la case part vers la page qui s'ouvre (components/photo-flight.tsx). */
  onOpen: (entry: RecentSearch, flying: boolean) => void;
  zoomOf?: (entry: RecentSearch) => { href: Href; onBeforeOpen?: () => void };
}) {
  const { piece } = entry;
  const zoom = zoomOf?.(entry);
  const askOne = useContext(HistoryEraseContext).askOne;
  const onErase = askOne ? () => askOne(entry.searchId) : undefined;
  const pieceActions = useContext(RecentSearchActionsContext);
  const state = pieceActions.stateOf(entry);
  const alertOn = pieceActions.alertOn(entry);
  const price = recentTilePrice(piece, state, getActiveLocale());
  // Lu par VoiceOver : la date entière ; écrite : la date courte (« Lun. 23 nov. · Le Quai »), lot « finitions de l'œil ».
  // Point 70, puis point 74 des retours du build 12 (au vrai passage de minuit, la case gardait « Aujourd'hui », même au
  // retour sur l'écran) : le jour de l'horloge commune (lib/use-clock.ts, useDayStart), qui PRÉVIENT la case : passé
  // minuit, « Aujourd'hui » devient « Hier », écran ouvert, au retour sur l'écran et sur l'app ; la case (memo) ne se
  // redessine que ce jour-là.
  const dayStart = useDayStart();
  const today = new Date(dayStart);
  const spoken = [recentDayLabel(entry.createdAt, getActiveLocale(), today), piece.merchantName].filter(Boolean).join(", ");
  const day = recentDayShort(entry.createdAt, getActiveLocale(), today);
  const cellStyle = [styles.cell, column === "left" ? styles.cellLeft : styles.cellRight];
  // Retours du build 12 dans le simulateur (point 41, 17 décembre 2026) : la largeur de la case, calculée (la fenêtre,
  // les marges de Spotter, l'écart des deux colonnes : lib/cell-width.ts), jamais mesurée ; donnée au menu d'iOS dès le
  // premier rendu, et au nom comme largeur maximale : il se coupe dans la case, le prix reste à sa droite.
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const tileWidth = twoColumnCellWidth(windowWidth);
  // Recette du lot 8 (point 73, 19 décembre 2026) : un prix n'est jamais coupé (« 245… » en AX3, « 24… » en AX5). Il
  // reste à droite du nom tant qu'il y tient EN ENTIER (lib/text-fit.ts, recentTilePriceBeside) ; sinon il passe sous le
  // nom, sur sa propre ligne, plafonné pour tenir sur la largeur de la case. Aux tailles d'accessibilité, aussi quand le
  // nom n'y tient plus en entier avec lui (point 76 : jamais « Sac… » devant le prix). À la taille normale, rien ne change.
  const priceBeside = price ? recentTilePriceBeside(price, tileWidth, fontScale, piece.name) : true;
  // Recette du lot 9 : de même, la boutique a sa propre ligne quand « date · boutique » ne tient plus sur la ligne de la
  // case (aux tailles d'accessibilité : jamais « Hier · M ») ; rien ne change à la taille normale (lib/text-fit.ts).
  const shopStacked = recentTileShopStacked(day, piece.merchantName, tileWidth, fontScale);
  const open = (flying: boolean) => {
    markSearchOpened(entry.searchId);
    onOpen(entry, flying);
  };
  // Animation validée par le fondateur (26 décembre 2026) : touchée, la photo grandit jusqu'à la grande image des résultats ; si
  // elle n'est pas prête, l'ouverture habituelle. Sa place vient de la colonne, hors du menu d'iOS, qui fausse les mesures.
  const cell = useRef<View>(null);
  const opening = useRef(false);
  const photoPlace = () => {
    const place = cell.current ? placeOf(cell.current) : null;
    return place && { x: place.x + (column === "right" ? COLUMN_GAP : 0), y: place.y, width: tileWidth, height: tileWidth / TILE_RATIO };
  };
  const press = () => {
    if (opening.current) return;
    opening.current = true;
    void liftPhoto(photoPlace, piece).then((flying) => {
      opening.current = false;
      open(flying);
    });
  };
  const owned = state?.kind === "kept" || state?.kind === "bought" || state?.kind === "drop";
  const actions = recentSearchMenuActions({
    open: () => open(false),
    keep: pieceActions.keep && !owned ? () => pieceActions.keep?.(entry) : undefined,
    // Point 7 (retours du fondateur sur le build 11) : une case gardée (« Gardée », ou sa baisse de prix) se retire d'ici.
    unkeep: pieceActions.unkeep && (state?.kind === "kept" || state?.kind === "drop") ? () => pieceActions.unkeep?.(entry) : undefined,
    send: pieceActions.send ? () => pieceActions.send?.(entry) : undefined,
    erase: onErase,
  });
  return (
    // La colonne (largeur, écart, marge) est portée par la vue autour du menu : sur l'iPhone, la case soulevée n'emporte
    // qu'elle-même, à la largeur calculée `tileWidth` (la même colonne, moins l'écart).
    <View ref={cell} collapsable={false} style={cellStyle}>
      <ActionContextMenu actions={actions} width={tileWidth}>
        {(menu) => {
          const pressable = (
            <Pressable
              {...listRowPress}
              {...menu}
              style={({ pressed }) => [pressed ? pressedStyle : null]}
              onPress={press}
              accessibilityRole="button"
              accessibilityLabel={[piece.name, price, state ? recentTileSpoken(state) : null, alertOn ? t.wishAlerts.cellOn : null, spoken].filter(Boolean).join(", ")}
            >
              <View>
                {piece.imageUrl ? (
                  <PieceTile variant="grid" size="card" hdUri={piece.imageHdUrl} fallbackUri={piece.imageUrl} edgeColor={piece.edgeColor} recyclingKey={entry.searchId} />
                ) : (
                  <View style={styles.tileEmpty}>
                    <ClockIcon size={22} tint={color.acier} />
                  </View>
                )}
                {state ? <TileBadge state={state} /> : null}
                {alertOn ? (
                  <View style={styles.bell} testID="cloche-historique">
                    <BellMark on />
                  </View>
                ) : null}
              </View>
              <View style={[styles.nameRow, { maxWidth: tileWidth }]}>
                <Text style={[styles.name, { maxWidth: tileWidth }]} numberOfLines={1}>
                  {piece.name}
                </Text>
                {price && priceBeside ? (
                  <Text style={styles.price} numberOfLines={1}>
                    {price}
                  </Text>
                ) : null}
              </View>
              {/* Point 73 : sans `numberOfLines`, un prix ne se termine jamais par « … » ; le plafond le garde sur une ligne. */}
              {price && !priceBeside ? (
                <Text style={[styles.priceBelow, { maxWidth: tileWidth }]} maxFontSizeMultiplier={oneLineMaxScale(price, RECENT_TILE_PRICE.size, tileWidth)}>
                  {price}
                </Text>
              ) : null}
              {/* À 320 points, la boutique est raccourcie avant la date, jamais l'inverse. */}
              <View style={[styles.metaRow, { maxWidth: tileWidth }]}>
                <Text style={[styles.meta, styles.metaDay]} numberOfLines={1}>
                  {piece.merchantName && !shopStacked ? `${day} ·\u00a0` : day}
                </Text>
                {piece.merchantName && !shopStacked ? (
                  <Text style={[styles.meta, styles.metaShop]} numberOfLines={1}>
                    {piece.merchantName}
                  </Text>
                ) : null}
              </View>
              {piece.merchantName && shopStacked ? (
                <Text style={[styles.meta, { maxWidth: tileWidth }]} numberOfLines={1}>
                  {piece.merchantName}
                </Text>
              ) : null}
            </Pressable>
          );
          return zoom ? (
            <ZoomLink
              href={zoom.href}
              onBeforeOpen={() => {
                markSearchOpened(entry.searchId);
                zoom.onBeforeOpen?.();
              }}
            >
              {pressable}
            </ZoomLink>
          ) : (
            pressable
          );
        }}
      </ActionContextMenu>
    </View>
  );
});

/** La pastille posée sur la photo (croquis 44) : le voile des pastilles sur photo, texte toujours clair (R22 : le mot
 * dit l'état, la couleur ne fait que le souligner). La baisse de prix ressort, comme sur le croquis, mais par l'accent
 * de l'app (l'encre, l'ivoire en sombre) : le vert du croquis est celui du logo, réservé au « + » de la barre du bas
 * (lot « couleurs et logo », tests/couleurs-et-logo.test.ts). Cachée à VoiceOver (la case la dit dans son nom). */
/** Point 68 des retours du build 11 (« Le moins c… » au texte ×1,8, et ses sœurs posées sur une photo) : la pastille
 * d'une case ne se coupe plus. Son texte grandit jusqu'à 1,4 fois (R20 : la case ne grandit pas avec lui) et passe à la
 * ligne, dans la case, s'il ne tient pas. */
const TILE_BADGE_MAX_SCALE = 1.4;

function TileBadge({ state }: { state: RecentTileState }) {
  return (
    <View style={[styles.badge, state.kind === "drop" ? styles.badgeDrop : null]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {state.kind === "drop" ? <NoticeFill /> : null}
      <Text style={[styles.badgeLabel, state.kind === "drop" ? styles.badgeDropLabel : null]} maxFontSizeMultiplier={TILE_BADGE_MAX_SCALE}>
        {recentTileBadge(state)}
      </Text>
    </View>
  );
}

/** Recherche dans l'historique (lot « historique ») : sous le titre de la
 * section, caché tant que l'historique est vide. Les mots partent au serveur
 * pour filtrer vos propres recherches ; ils ne sont gardés nulle part.
 * Build 11 (croquis « Taper dans une recherche », validé par le fondateur le
 * 14 décembre 2026) : sur l'iPhone, le champ de l'accueil (`onActivate`) a
 * l'apparence du champ et ouvre la recherche en haut de l'écran
 * (components/history-search-mode.tsx), où le vrai champ (`inHeader`) reçoit
 * le clavier ; un seul clavier, un seul mouvement. Le site garde le champ
 * accroché d'avant. Jamais la bulle « Remplir » d'iOS : rien à remplir ici. */
export function HistorySearchField({
  value,
  onChangeText,
  onClear,
  onActivate,
  inHeader = false,
}: {
  value: string;
  onChangeText: (value: string) => void;
  onClear: () => void;
  onActivate?: () => void;
  inHeader?: boolean;
}) {
  // Lot « finitions de l'œil » : champ étroit ou texte agrandi, le texte d'attente court (jamais coupé au milieu d'une lettre).
  const { fontScale } = useWindowDimensions();
  const [inputWidth, setInputWidth] = useState(0);
  // Recette du build 12 : la largeur réelle du texte d'attente long (components/placeholder-measure.tsx).
  const [longWidth, setLongWidth] = useState<number | null>(null);
  const waiting = placeholderFor(t.retrouverPieces.historySearchPlaceholder, t.retrouverPieces.historySearchPlaceholderShort, inputWidth, font.secondary, fontScale, longWidth);
  if (onActivate) {
    return (
      <Pressable
        style={styles.searchBar}
        onPress={onActivate}
        accessibilityRole="search"
        accessibilityLabel={t.retrouverPieces.historySearchLabel}
        accessibilityHint={t.retrouverPieces.historySearchOpenHint}
        testID="recherche-historique-ouvrir"
      >
        {value ? null : <FieldSilk text={waiting} textStyle={styles.searchInput} left={14 + 18 + 10} />}
        <PlaceholderMeasure text={t.retrouverPieces.historySearchPlaceholder} style={styles.searchInput} onWidth={setLongWidth} />
        <View style={styles.searchIcon}>
          <SearchIcon size={18} tint={color.acier} strokeWidth={1.6} />
        </View>
        <Text style={[styles.searchInput, value ? null : styles.searchPlaceholder]} numberOfLines={1} onLayout={(event) => setInputWidth(event.nativeEvent.layout.width)}>
          {value || waiting}
        </Text>
      </Pressable>
    );
  }
  return (
    <View style={[styles.searchBar, inHeader ? styles.searchBarHeader : null]}>
      {value ? null : <FieldSilk text={waiting} textStyle={styles.searchInput} left={14 + 18 + 10} />}
        <PlaceholderMeasure text={t.retrouverPieces.historySearchPlaceholder} style={styles.searchInput} onWidth={setLongWidth} />
      <View style={styles.searchIcon}>
        <SearchIcon size={18} tint={inHeader ? color.acierSurPlinthe : color.acier} strokeWidth={1.6} />
      </View>
      <TextInput
        style={[styles.searchInput, inHeader ? styles.searchInputHeader : null]}
        value={value}
        onChangeText={onChangeText}
        placeholder={waiting}
        onLayout={(event) => setInputWidth(event.nativeEvent.layout.width)}
        placeholderTextColor={inHeader ? color.acierSurPlinthe : color.acier}
        accessibilityLabel={t.retrouverPieces.historySearchLabel}
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        // Build 11 : un champ de recherche, jamais la bulle « Remplir » d'iOS ni le remplissage d'Android.
        textContentType="none"
        autoComplete="off"
        importantForAutofill="no"
        returnKeyType="search"
        // Charte d'homogénéité (R12, 16 décembre 2026) : le clavier aux couleurs du thème de l'app, pas du téléphone.
        keyboardAppearance={getActiveScheme()}
        // Ouvert par un toucher sur le champ de l'accueil : le clavier vient avec la recherche.
        autoFocus={inHeader}
        maxLength={60}
        testID="recherche-historique"
      />
      {value.length > 0 ? (
        <Pressable onPress={onClear} style={styles.clearButton} accessibilityRole="button" accessibilityLabel={t.retrouverPieces.historySearchClear}>
          {/* Charte (R31) : la croix de la famille d'icônes, jamais le signe « × » écrit en texte. */}
          <CloseIcon size={18} filled tint={inHeader ? color.acierSurPlinthe : color.acier} cross={inHeader ? color.plinthe : color.surface} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = themedStyles(() => ({
  // Grille de deux colonnes : 8 pt entre les colonnes (4 + 4), 16 entre deux rangées (maquette « Écrin »).
  // Retours du fondateur sur le build 11 (16 décembre 2026, point 2 : deux titres voisins se chevauchaient) : le nom
  // se coupe dans la case (sa largeur calculée, lib/cell-width.ts, twoColumnCellWidth : la moitié de la rangée moins
  // ces 4 pt) ; et, quoi qu'il arrive, rien ne dépasse de la case : elle coupe ce qui déborderait, jamais sur la
  // colonne voisine.
  cell: { width: "50%", marginBottom: space.md, overflow: "hidden" },
  cellLeft: { paddingRight: COLUMN_GAP },
  cellRight: { paddingLeft: COLUMN_GAP },
  tileEmpty: { width: "100%", aspectRatio: 4 / 5, backgroundColor: color.plinthe, borderRadius: radius.thumb, borderCurve: "continuous", alignItems: "center", justifyContent: "center" },
  // Une ligne (le nom entier est dans l'étiquette VoiceOver de la case) : même hauteur pour toutes les cases. Croquis 44 :
  // le prix à droite du nom, sur la même ligne (il ne rétrécit pas ; le nom se coupe avant lui).
  nameRow: { flexDirection: "row", alignItems: "baseline", gap: space.sm, marginTop: space.sm },
  name: { flex: 1, minWidth: 0, fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: "500", color: color.encre },
  price: { flexShrink: 0, maxWidth: "60%", fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  priceBelow: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  // Croquis 44 : la pastille en haut à gauche de la photo, 22 pt de haut, en gélule ; 12 pt clair sur le voile des photos.
  badge: {
    position: "absolute",
    left: space.sm,
    top: space.sm,
    maxWidth: "80%",
    minHeight: 22,
    justifyContent: "center",
    paddingHorizontal: space.sm,
    borderRadius: radius.full,
    backgroundColor: color.voileImage,
  },
  // La cloche en face, à la même distance du coin que dans vos Envies.
  bell: { position: "absolute", right: space.sm, top: space.sm },
  badgeDrop: { backgroundColor: "transparent" },
  badgeLabel: { fontSize: font.label, lineHeight: lineHeight.label, fontWeight: weight.medium, color: color.surImage },
  badgeDropLabel: { color: color.surSigne },
  metaRow: { flexDirection: "row", marginTop: 2 },
  meta: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption },
  // maxWidth : la boutique disparaît d'abord, puis la date se raccourcit DANS la case (grand texte, année affichée).
  metaDay: { flexShrink: 0, maxWidth: "100%" },
  metaShop: { flexShrink: 1 },
  searchBar: {
    overflow: "hidden",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: size.touchTarget,
    // Bloc plein de la maquette « Écrin » (lot « fidélité aux maquettes »), filet en thème clair seulement. Charte (R8) :
    // les coins du champ commun (12).
    borderRadius: radius.field,
    borderCurve: "continuous",
    backgroundColor: color.surface,
    borderWidth: getActiveScheme() === "light" ? 1 : 0,
    borderColor: color.filet,
    paddingLeft: 14,
  },
  // Site (react-native-web) à 320 pt : sans `minWidth: 0`, le champ garde sa
  // largeur minimale de navigateur et pousse la croix hors de l'écran ; la
  // loupe et la croix ne rétrécissent jamais.
  searchIcon: { flexShrink: 0 },
  searchInput: { flex: 1, minWidth: 0, fontSize: font.secondary, color: color.encre, paddingVertical: 10 },
  // Le champ d'apparence de l'accueil (build 11) : son texte d'attente, du gris du vrai champ.
  searchPlaceholder: { color: color.acier },
  // Build 11, en haut de la recherche (croquis « Taper dans une recherche ») : bloc plein de la plinthe, 40 de haut,
  // coins de 12 ; le gris lisible sur la plinthe pour la loupe et le texte d'attente.
  searchBarHeader: { minHeight: 40, borderRadius: radius.field, backgroundColor: color.plinthe, borderWidth: 0, paddingLeft: 12, gap: 8 },
  searchInputHeader: { paddingVertical: 8 },
  clearButton: { flexShrink: 0, minWidth: size.touchTarget, minHeight: size.touchTarget, alignItems: "center", justifyContent: "center" },
}));
