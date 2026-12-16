import { useContext, useState } from "react";
import { Platform, Pressable, Text, TextInput, useWindowDimensions, View } from "react-native";
import { color, font, getActiveScheme, lineHeight, radius, size, space } from "@/theme/tokens";
import { getActiveLocale, t } from "@/i18n";
import type { Piece } from "@/api/types";
import { ClockIcon, CloseIcon, SearchIcon } from "@/components/icons";
import { PieceTile } from "@/components/piece-tile";
import { recentDayLabel, recentDayShort } from "@/lib/recent-searches";
import { placeholderFor } from "@/lib/text-fit";
import { themedStyles } from "@/theme/themed-styles";
// Charte (R23) : l'appui commun (0,6), plus une opacité à part (0,7).
import { listRowPress, pressedStyle } from "@/theme/pressed";
import { HistoryEraseContext } from "@/components/history-erase-sheet";
import { NativeContextMenu } from "@/components/native-menu";
import { holdForNativeMenu, recentSearchMenuActions } from "@/lib/native-menus";
import { ZoomLink } from "@/components/zoom-transition";
import type { Href } from "expo-router";

/** Une recherche récente : sa meilleure proposition et son jour. */
export interface RecentSearch {
  searchId: string;
  createdAt: string;
  piece: Piece;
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
export function RecentSearchTile({ entry, column, onOpen, zoom }: { entry: RecentSearch; column: "left" | "right"; onOpen: () => void; zoom?: { href: Href; onBeforeOpen?: () => void } }) {
  const { piece } = entry;
  const askOne = useContext(HistoryEraseContext).askOne;
  const onErase = askOne ? () => askOne(entry.searchId) : undefined;
  const nativeMenu = Platform.OS === "ios" && onErase !== undefined;
  // Lu par VoiceOver : la date entière ; écrite : la date courte (« Lun. 23 nov. · Le Quai »), lot « finitions de l'œil ».
  const spoken = [recentDayLabel(entry.createdAt, getActiveLocale()), piece.merchantName].filter(Boolean).join(", ");
  const day = recentDayShort(entry.createdAt, getActiveLocale());
  const cellStyle = [styles.cell, column === "left" ? styles.cellLeft : styles.cellRight];
  const pressable = (
    <Pressable
      {...listRowPress}
      // Avec le menu d'iOS, la colonne (largeur, écart, marge) passe à la vue qui l'entoure : la case soulevée n'emporte qu'elle-même.
      style={({ pressed }) => [nativeMenu ? null : cellStyle, pressed ? pressedStyle : null]}
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={`${piece.name}, ${spoken}`}
      onLongPress={nativeMenu ? holdForNativeMenu : onErase}
      accessibilityActions={onErase ? [{ name: "erase", label: t.retrouverPieces.eraseTileAction }] : undefined}
      onAccessibilityAction={onErase ? (event) => event.nativeEvent.actionName === "erase" && onErase() : undefined}
    >
      {piece.imageUrl ? (
        <PieceTile variant="grid" size="card" hdUri={piece.imageHdUrl} fallbackUri={piece.imageUrl} edgeColor={piece.edgeColor} recyclingKey={entry.searchId} />
      ) : (
        <View style={styles.tileEmpty}>
          <ClockIcon size={22} tint={color.acier} />
        </View>
      )}
      <Text style={styles.name} numberOfLines={1}>
        {piece.name}
      </Text>
      {/* À 320 points, la boutique est raccourcie avant la date, jamais l'inverse. */}
      <View style={styles.metaRow}>
        <Text style={[styles.meta, styles.metaDay]} numberOfLines={1}>
          {piece.merchantName ? `${day} ·\u00a0` : day}
        </Text>
        {piece.merchantName ? (
          <Text style={[styles.meta, styles.metaShop]} numberOfLines={1}>
            {piece.merchantName}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
  const tile = zoom ? (
    <ZoomLink href={zoom.href} onBeforeOpen={zoom.onBeforeOpen}>
      {pressable}
    </ZoomLink>
  ) : (
    pressable
  );
  if (!nativeMenu || !onErase) return tile;
  return (
    <View style={cellStyle}>
      <NativeContextMenu actions={recentSearchMenuActions()} onAction={(action) => (action === "erase" ? onErase() : onOpen())}>
        {tile}
      </NativeContextMenu>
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
        <View style={styles.searchIcon}>
          <SearchIcon size={18} tint={color.acier} strokeWidth={1.6} />
        </View>
        <Text style={[styles.searchInput, value ? null : styles.searchPlaceholder]} numberOfLines={1} onLayout={(event) => setInputWidth(event.nativeEvent.layout.width)}>
          {value || placeholderFor(t.retrouverPieces.historySearchPlaceholder, t.retrouverPieces.historySearchPlaceholderShort, inputWidth, font.secondary, fontScale)}
        </Text>
      </Pressable>
    );
  }
  return (
    <View style={[styles.searchBar, inHeader ? styles.searchBarHeader : null]}>
      <View style={styles.searchIcon}>
        <SearchIcon size={18} tint={inHeader ? color.acierSurPlinthe : color.acier} strokeWidth={1.6} />
      </View>
      <TextInput
        style={[styles.searchInput, inHeader ? styles.searchInputHeader : null]}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholderFor(t.retrouverPieces.historySearchPlaceholder, t.retrouverPieces.historySearchPlaceholderShort, inputWidth, font.secondary, fontScale)}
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
  cell: { width: "50%", marginBottom: space.md },
  cellLeft: { paddingRight: 4 },
  cellRight: { paddingLeft: 4 },
  tileEmpty: { width: "100%", aspectRatio: 4 / 5, backgroundColor: color.plinthe, borderRadius: radius.thumb, borderCurve: "continuous", alignItems: "center", justifyContent: "center" },
  // Une ligne (le nom entier est dans l'étiquette VoiceOver de la case) : même hauteur pour toutes les cases.
  name: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: "500", color: color.encre, marginTop: space.sm },
  metaRow: { flexDirection: "row", marginTop: 2 },
  meta: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption },
  // maxWidth : la boutique disparaît d'abord, puis la date se raccourcit DANS la case (grand texte, année affichée).
  metaDay: { flexShrink: 0, maxWidth: "100%" },
  metaShop: { flexShrink: 1 },
  searchBar: {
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
