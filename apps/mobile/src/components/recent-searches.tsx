import { memo, useContext } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";
import { color, radius } from "@/theme/tokens";
import { getActiveLocale, t } from "@/i18n";
import type { Piece } from "@/api/types";
import { ClockIcon } from "@/components/icons";
import { PieceCaption } from "@/components/piece-caption";
import { PieceTile } from "@/components/piece-tile";
import { pieceCaptionLayout, type PieceCaptionText } from "@/lib/piece-caption";
import { pieceCellWidth } from "@/lib/piece-grid";
import { recentDayCompact, recentDayLabel } from "@/lib/recent-searches";
import { useDayStart } from "@/lib/use-clock";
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
import type { Href } from "expo-router";
import { SearchField } from "@/components/search-field";

/** Une recherche récente : sa meilleure proposition et son jour ; croquis 44 : `kept` / `bought` quand un serveur récent
 * dit que cette pièce est dans vos Envies / Mes achats. */
export interface RecentSearch {
  searchId: string;
  createdAt: string;
  piece: Piece;
  kept?: true;
  bought?: true;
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
// que `onOpen`), la case touchée grandit jusqu'à la grande image des résultats sur l'iPhone (components/zoom-transition.tsx) ;
// ailleurs, et avec « Réduire les animations », le glissement habituel. « Rouvrir » du menu garde `onOpen`.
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
// Version 6 : la case et la légende communes (components/piece-tile.tsx, components/piece-caption.tsx) : le nom sur deux
// lignes au plus, le prix et l'état (un mot, ou le signet bronze) juste après, la date courte à droite, la boutique
// dessous. Plus rien n'est posé sur la photo. `neighbour` : l'autre case de la rangée ; les deux décident ensemble de leur
// mise en page (lib/piece-caption.ts), les prix sont à la même hauteur.
export const RecentSearchTile = memo(function RecentSearchTile({
  entry,
  neighbour,
  onOpen,
  zoomOf,
}: {
  entry: RecentSearch;
  neighbour: RecentSearch | null;
  onOpen: (entry: RecentSearch) => void;
  zoomOf?: (entry: RecentSearch) => { href: Href; onBeforeOpen?: () => void };
}) {
  const { piece } = entry;
  const zoom = zoomOf?.(entry);
  const askOne = useContext(HistoryEraseContext).askOne;
  const onErase = askOne ? () => askOne(entry.searchId) : undefined;
  const pieceActions = useContext(RecentSearchActionsContext);
  const state = pieceActions.stateOf(entry);
  const price = recentTilePrice(piece, state, getActiveLocale());
  // Lu par VoiceOver : la date entière ; écrite : la date courte (« 23 nov. »).
  // Point 70, puis point 74 des retours du build 12 (au vrai passage de minuit, la case gardait « Aujourd'hui », même au
  // retour sur l'écran) : le jour de l'horloge commune (lib/use-clock.ts, useDayStart), qui PRÉVIENT la case : passé
  // minuit, « Aujourd'hui » devient « Hier », écran ouvert, au retour sur l'écran et sur l'app ; la case (memo) ne se
  // redessine que ce jour-là.
  const dayStart = useDayStart();
  const today = new Date(dayStart);
  const spoken = [recentDayLabel(entry.createdAt, getActiveLocale(), today), piece.merchantName].filter(Boolean).join(", ");
  // Retours du build 12 dans le simulateur (point 41, 17 décembre 2026) : la largeur de la case, calculée (la fenêtre,
  // la marge des pages, l'écart des deux colonnes : lib/piece-grid.ts), jamais mesurée ; donnée au menu d'iOS dès le
  // premier rendu, et à la légende comme largeur maximale.
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const tileWidth = pieceCellWidth(windowWidth);
  // Recette du lot 8 (point 73, 19 décembre 2026) : un prix n'est jamais coupé ; la légende le plafonne pour qu'il tienne
  // sur sa ligne, et passe la date dessous quand elle ne tient plus à côté.
  const text = tileCaption(entry, state, today);
  const captionLayout = pieceCaptionLayout(text, neighbour ? tileCaption(neighbour, pieceActions.stateOf(neighbour), today) : null, tileWidth, fontScale);
  const open = () => {
    markSearchOpened(entry.searchId);
    onOpen(entry);
  };
  const owned = state?.kind === "kept" || state?.kind === "bought" || state?.kind === "drop";
  const actions = recentSearchMenuActions({
    open,
    keep: pieceActions.keep && !owned ? () => pieceActions.keep?.(entry) : undefined,
    // Point 7 (retours du fondateur sur le build 11) : une case gardée (« Gardée », ou sa baisse de prix) se retire d'ici.
    unkeep: pieceActions.unkeep && (state?.kind === "kept" || state?.kind === "drop") ? () => pieceActions.unkeep?.(entry) : undefined,
    send: pieceActions.send ? () => pieceActions.send?.(entry) : undefined,
    erase: onErase,
  });
  return (
    // La colonne (largeur, écart) est portée par la rangée (components/piece-grid.tsx) : sur l'iPhone, la case soulevée
    // n'emporte qu'elle-même, à la largeur calculée `tileWidth`.
    <View style={styles.cell}>
      <ActionContextMenu actions={actions} width={tileWidth}>
        {(menu) => {
          const pressable = (
            <Pressable
              {...listRowPress}
              {...menu}
              style={({ pressed }) => [pressed ? pressedStyle : null]}
              onPress={open}
              accessibilityRole="button"
              accessibilityLabel={[piece.name, price, state ? recentTileSpoken(state) : null, spoken].filter(Boolean).join(", ")}
            >
              {piece.imageUrl ? (
                <PieceTile variant="grid" size="card" hdUri={piece.imageHdUrl} fallbackUri={piece.imageUrl} edgeColor={piece.edgeColor} recyclingKey={entry.searchId} />
              ) : (
                <View style={styles.tileEmpty}>
                  <ClockIcon size={24} tint={color.acier} />
                </View>
              )}
              <PieceCaption text={text} layout={captionLayout} shop={piece.merchantName} />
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

/** Ce qu'écrit la légende d'une case. Croquis 44 : le prix et où elle en est (« Nouveau », « Achetée », « −20 % », ou le
 * signet bronze d'une pièce gardée ; lib/recent-search-state.ts). R22 : VoiceOver le lit dans le nom de la case. */
function tileCaption(entry: RecentSearch, state: RecentTileState | null, today: Date): PieceCaptionText {
  const kept = state?.kind === "kept";
  return {
    name: entry.piece.name,
    price: recentTilePrice(entry.piece, state, getActiveLocale()),
    state: state && !kept ? recentTileBadge(state) : null,
    kept,
    detail: recentDayCompact(entry.createdAt, getActiveLocale(), today),
  };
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
  return (
    <SearchField
      value={value}
      onChangeText={onChangeText}
      onClear={onClear}
      // Champ étroit ou texte agrandi : le texte d'attente court, jamais coupé au milieu d'une lettre.
      placeholder={t.retrouverPieces.historySearchPlaceholder}
      placeholderShort={t.retrouverPieces.historySearchPlaceholderShort}
      accessibilityLabel={t.retrouverPieces.historySearchLabel}
      accessibilityHint={onActivate ? t.retrouverPieces.historySearchOpenHint : undefined}
      clearLabel={t.retrouverPieces.historySearchClear}
      onActivate={onActivate}
      // Ouvert par un toucher sur le champ de l'accueil : le clavier vient avec la recherche.
      autoFocus={inHeader}
      maxLength={60}
      testID={onActivate ? "recherche-historique-ouvrir" : "recherche-historique"}
    />
  );
}

const styles = themedStyles(() => ({
  // Retours du fondateur sur le build 11 (16 décembre 2026, point 2 : deux titres voisins se chevauchaient) : quoi qu'il
  // arrive, rien ne dépasse de la case ; elle coupe ce qui déborderait, jamais sur la colonne voisine.
  cell: { overflow: "hidden" },
  tileEmpty: { width: "100%", aspectRatio: 4 / 5, backgroundColor: color.plinthe, borderRadius: radius.tile, borderCurve: "continuous", alignItems: "center", justifyContent: "center" },
}));
