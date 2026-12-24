import { useRef, useState, type ReactNode } from "react";
import { Pressable, ScrollView, Text, useWindowDimensions, View, type LayoutChangeEvent } from "react-native";
import { color, font, lineHeight, radius, size, space } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import type { ResultSort, ResultView } from "@/lib/result-sort";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { infoLineContent, infoLineFadeKey, INFO_FADE_MS, keepTallest, reservedInfoHeight, tallestAtScale, type TallestSeen } from "@/lib/shops-wave";
import { sortRowAboutScrolls } from "@/lib/text-fit";
import { fadeMs } from "@/lib/waiting-timeline";
import { ChevronIcon } from "@/components/icons";
import { FadeSwap } from "@/components/fade-swap";
import { NativeMenuButton } from "@/components/native-menu";
import { useSystemMenus } from "@/lib/use-system-menus";
import { Sheet, SheetRow, SheetRows, type SheetHandle } from "@/components/sheet";
import { pressedStyle } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

// Tri des résultats (2026-11-08, lib/result-sort.ts) : « Pertinence »,
// « Prix croissant », « Prix décroissant », la ligne « N offres · à partir de
// X € » et le filtre « Avec prix seulement ». Annoncés comme un groupe de
// boutons radio et un interrupteur ; sur le site, l'état passe par
// aria-checked (react-native-web ignore accessibilityState). Zones tactiles
// de 44 points au moins, sans zone élargie invisible (le site l'ignore).
// Lot « fidélité aux maquettes » (décision 11, maquette « Écrin » 4) : une
// seule ligne de pastilles — le tri choisi (« Pertinence ⌄ ») ouvre une
// feuille avec les trois tris en boutons radio, puis « Avec prix » et
// « En stock » (libellés visibles courts, contenus dans leur nom lu) ; puis
// la ligne des prix. Aucun tri ni filtre ne disparaît.
// Lot « finitions de l'œil » : sous les pastilles, UNE seule ligne
// d'information (deux lignes au plus) : la phrase du verdict quand elle
// existe (elle dit déjà le nombre de boutiques et la fourchette de prix),
// sinon « N offres · à partir de X € ». Avec le verdict, ce résumé n'est plus
// affiché, mais il reste lu par VoiceOver, dans le nom de la pastille du tri.
// Retours du build 4 (lot « résultats ») : la rangée de pastilles et la ligne
// grise sont deux éléments posés l'un après l'autre dans la page
// (ResultSortBar puis ResultInfoLine) : seule la rangée reste collée en haut
// quand on descend, sur le fond de l'écran (rien ne se voit à travers), et la
// ligne grise, qu'on lit une fois, part avec la page. Aucun point de hauteur
// en plus en haut de page : la marge de 4 points est passée sous la ligne grise.

// Recette du build 12 dans le simulateur (point 59, 18 décembre 2026) : aux tailles d'accessibilité d'iOS, la rangée
// était cassée : « Pertinence » coupé (« Pertin »), « Avec prix » coupé ou caché, « À propos » qui chevauchait. Désormais :
// - une seule rangée qui défile sur le côté, dont les pastilles gardent leur largeur naturelle sur UNE ligne (jamais
//   rétrécies, jamais coupées, jamais l'une sur l'autre) ;
// - « À propos ⓘ » : posé à droite, hors de la partie qui défile, jusqu'à la plus grande taille ordinaire (croquis 29 et
//   47, la page de la taille normale inchangée) ; aux tailles d'accessibilité seulement, DANS la rangée qui défile, au
//   bout (on l'atteint en faisant défiler la rangée ; lib/text-fit.ts, sortRowAboutScrolls) : plus rien de posé à côté
//   d'une pastille coupée ;
// - la rangée reste collée en haut de la page : ses textes sont plafonnés (STICKY_ROW_MAX_SCALE, charte R20 : au moins
//   1,4), pour qu'elle garde sa hauteur de 44 points et laisse la page lisible dessous (point 60, « Voir chez … »).
/** Plafond du texte agrandi de la rangée collée (pastilles, « À propos ⓘ ») : 2 (13 pt → 26 pt au plus). */
export const STICKY_ROW_MAX_SCALE = 2;

function sortOptions(): { value: ResultSort; label: string }[] {
  return [
    { value: "relevance", label: t.result.sortRelevance },
    { value: "price_asc", label: t.result.sortPriceAsc },
    { value: "price_desc", label: t.result.sortPriceDesc },
  ];
}

export function ResultSortBar({
  view,
  onChange,
  summary,
  stockShown = false,
  verdict = null,
  onLayout,
  trailing = null,
}: {
  view: ResultView;
  onChange: (view: ResultView) => void;
  summary: string | null;
  /** « En stock seulement » : quand une offre dit son stock, ou qu'il est déjà choisi (lib/result-sort.ts, stockFilterShown). */
  stockShown?: boolean;
  /** La phrase du verdict est montrée (ResultInfoLine) : le résumé des prix n'est plus que lu, dans le nom de la pastille du tri. */
  verdict?: ReactNode;
  /** Hauteur de la rangée collée, pour poser une section juste dessous (lib/use-hero-reveal.ts). */
  onLayout?: (event: LayoutChangeEvent) => void;
  /** Croquis 47 « Une seule explication » : « À propos ⓘ », au bout de la rangée, à droite (components/about-results.tsx). */
  trailing?: ReactNode;
}) {
  // Point 59 (relecture finale) : la taille du texte lue en direct décide où va « À propos ⓘ » (lib/text-fit.ts).
  const { fontScale } = useWindowDimensions();
  const aboutScrolls = sortRowAboutScrolls(fontScale);
  return (
    // Croquis 47 (validé par le fondateur le 16 décembre 2026) : « À propos ⓘ » au bout de la rangée, à droite, hors de la
    // partie qui défile : toujours visible, collé en haut avec elle. Point 59 (recette du build 12) : aux tailles
    // d'accessibilité seulement, dans la partie qui défile, au bout.
    <View style={[styles.bar, trailing && !aboutScrolls ? styles.barWithTrailing : null]} onLayout={onLayout} testID="result-sort-bar">
      {/* Une seule rangée de pastilles, qui défile sur le côté quand elle ne tient pas (320 points, grand texte)
          plutôt qu'une pastille seule sur une deuxième rangée (lot « finitions de l'œil »). scrollsToTop={false} :
          toucher l'heure remonte la page, la seule liste de l'écran qui l'accepte (iOS ne remonte rien quand deux
          listes l'acceptent ; retours du build 4). */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters} testID="sort-chips" scrollsToTop={false} showsVerticalScrollIndicator={false}>
        <SortMenuButton view={view} onChange={onChange} hiddenSummary={verdict ? summary : null} />
        <Pressable
          accessibilityRole="switch"
          accessibilityState={{ checked: view.withPriceOnly }}
          aria-checked={view.withPriceOnly}
          accessibilityLabel={t.result.withPriceOnly}
          accessibilityHint={t.result.withPriceOnlyHint}
          onPress={() => onChange({ ...view, withPriceOnly: !view.withPriceOnly })}
          style={({ pressed }) => [styles.chipZone, pressed ? pressedStyle : null]}
          testID="with-price-only"
        >
          <View style={[styles.chip, view.withPriceOnly ? styles.chipActive : null]}>
            <Text style={[styles.chipLabel, view.withPriceOnly ? styles.chipLabelActive : null]} maxFontSizeMultiplier={STICKY_ROW_MAX_SCALE}>
              {view.withPriceOnly ? "✓ " : ""}
              {t.result.withPriceShort}
            </Text>
          </View>
        </Pressable>
        {stockShown ? <InStockOnlyToggle view={view} onChange={onChange} /> : null}
        {/* Point 59 : aux tailles d'accessibilité, au bout de la rangée qui défile ; poussé à droite s'il reste de la place. */}
        {trailing && aboutScrolls ? <View style={styles.trailingInRow}>{trailing}</View> : null}
      </ScrollView>
      {trailing && !aboutScrolls ? <View style={styles.trailing}>{trailing}</View> : null}
    </View>
  );
}

/** La ligne grise sous les pastilles : le verdict seul, ou le résumé des prix. Elle défile avec la page. La zone
 * annoncée (site et Android, sans couper) est TOUJOURS là, autour des deux : quand les boutiques arrivent avec un
 * verdict, son changement est annoncé (une zone ajoutée déjà remplie ne l'est pas). Correctif du lot « finitions de
 * l'œil ». collapsable={false} : jamais aplatie sur l'iPhone, elle reste le repère du tri par prix (lib/result-scroll.ts).
 * Build 8 (l'attente qui se remplit, lib/shops-wave.ts) : boutiques attendues (`shopsAwaited`), elle dit « Recherche
 * dans d'autres boutiques… » ; elle garde au moins deux lignes de hauteur, comme le squelette de l'attente, et ne
 * redescend jamais pendant la visite ; à l'arrivée des boutiques, un seul fondu (240 ms) vers le verdict ou le résumé. */
export function ResultInfoLine({ summary, verdict = null, shopsAwaited = false }: { summary: string | null; verdict?: ReactNode; shopsAwaited?: boolean }) {
  const { fontScale } = useWindowDimensions();
  const reduceMotion = useReduceMotion();
  // Point 62 (recette du build 12) : la plus grande hauteur vue vaut pour UNE taille du texte ; la taille changée app
  // ouverte, elle repart de zéro (lib/shops-wave.ts, tallestAtScale), au lieu de garder la place d'un texte plus grand.
  const [seen, setSeen] = useState<TallestSeen>({ scale: fontScale, height: 0 });
  const tallest = tallestAtScale(seen, fontScale);
  // La place de deux lignes ne sert qu'à l'arrivée des boutiques (rien ne saute quand le verdict remplace l'attente).
  // Une recherche rouverte (historique) n'attend rien : la ligne prend sa hauteur, sans vide dessous (retour du fondateur
  // du 14 décembre 2026, « l'écart a grandi » au-dessus de « Une autre pièce »).
  const [awaitedHere, setAwaitedHere] = useState(shopsAwaited);
  if (shopsAwaited && !awaitedHere) setAwaitedHere(true);
  const content = infoLineContent({ awaited: shopsAwaited, verdict: Boolean(verdict), summary });
  return (
    <View style={styles.infoLine} collapsable={false} accessibilityLiveRegion="polite" testID="info-line">
      <View
        style={awaitedHere ? { minHeight: reservedInfoHeight(fontScale, tallest) } : null}
        onLayout={(event) => {
          const height = event.nativeEvent.layout.height;
          setSeen((previous) => keepTallest(previous, height, fontScale));
        }}
        testID="info-line-place"
      >
        <FadeSwap swapKey={infoLineFadeKey(shopsAwaited)} durationMs={fadeMs(INFO_FADE_MS, reduceMotion)}>
          {content === "awaited" ? (
            <Text style={styles.summary} testID="shops-awaited">
              {t.result.shopsPending}
            </Text>
          ) : verdict ? (
            verdict
          ) : (
            <Text style={styles.summary} testID="price-summary">
              {summary ?? ""}
            </Text>
          )}
        </FadeSwap>
      </View>
    </View>
  );
}

/** La pastille du tri : le tri choisi, pleine, et sa feuille. Deux touches
 * pour changer de tri (les deux filtres restent à une touche). La feuille
 * garde le groupe radio d'avant ; toucher une ligne la ferme toujours (celui
 * qui vérifie le tri, ou confirme la ligne cochée avec VoiceOver, n'a pas à
 * chercher le fond) ; le tri ne change que si le choix est nouveau. Site :
 * le Modal de react-native-web (Échap ferme) ; jamais la feuille d'actions d'iOS (absente du site).
 * Build 11, troisième vague (croquis 17 « Trier, menu d'iOS », validé par le fondateur le 15 décembre 2026) :
 * sur l'iPhone, plus de feuille qui monte avec son voile sombre ; le menu déroulant d'iOS s'ouvre accroché à la
 * pastille, « Trier les résultats » en tête, la coche sur le tri en cours (components/native-menu.ios.tsx). Mêmes
 * libellés, même règle (le tri ne change que si le choix est nouveau), même nom lu par VoiceOver. Le site garde la feuille.
 * Charte d'homogénéité (règle R1 ; croquis 27 « La feuille type », validé par le fondateur le 16 décembre 2026) : la
 * feuille du site et d'Android est la feuille commune (components/sheet.tsx : le voile en fondu, seule la feuille
 * monte, glisser pour fermer), son titre centré et ses lignes de 56 pt, la coche sur le tri en cours.
 * Point 72 des retours du build 12 : sur iOS 18, aux tailles d'accessibilité du texte, le menu d'iOS ne montrait plus la
 * pastille (« Pertinence » invisible, sa place répondait encore) ; là, la feuille commune sert aussi sur l'iPhone
 * (lib/native-menus.ts, systemMenusUsable). iOS 26, et iOS 18 jusqu'à la plus grande taille ordinaire : le menu d'iOS. */
function SortMenuButton({ view, onChange, hiddenSummary }: { view: ResultView; onChange: (view: ResultView) => void; hiddenSummary: string | null }) {
  const [open, setOpen] = useState(false);
  const sheet = useRef<SheetHandle>(null);
  const native = useSystemMenus();
  // Relecture finale du lot 9 : la feuille ouverte quand le menu d'iOS reprend la place (iOS 18, taille du texte
  // redescendue) est fermée pour de bon, jamais rouverte seule au retour de la grande taille (components/action-menu.tsx).
  if (native && open) setOpen(false);
  const close = () => setOpen(false);
  const current = sortOptions().find((option) => option.value === view.sort) ?? sortOptions()[0];
  const label = hiddenSummary ? `${t.result.sortMenuLabel(current.label)}. ${hiddenSummary}` : t.result.sortMenuLabel(current.label);
  const chip = (
    <View style={[styles.chip, styles.chipActive]}>
      <Text style={[styles.chipLabel, styles.chipLabelActive]} maxFontSizeMultiplier={STICKY_ROW_MAX_SCALE}>
        {current.label}
      </Text>
      <View accessible={false}>
        <ChevronIcon direction="down" size={14} tint={color.blanc} strokeWidth={1.7} />
      </View>
    </View>
  );
  if (native) {
    return (
      <NativeMenuButton
        title={t.result.sortLabel}
        label={label}
        choices={sortOptions().map((option) => ({ value: option.value, label: option.label, checked: option.value === view.sort }))}
        onSelect={(value) => { if (value !== view.sort) onChange({ ...view, sort: value }); }}
        testID="sort-menu"
      >
        {/* La zone de 44 points ouvre le menu ; VoiceOver lit le menu d'iOS (son nom : `label`), pas la pastille. */}
        <View style={styles.menuZone} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {chip}
        </View>
      </NativeMenuButton>
    );
  }
  return (
    <>
      <Pressable
        style={({ pressed }) => [styles.chipZone, pressed ? pressedStyle : null]}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        testID="sort-menu"
      >
        {chip}
      </Pressable>
      <Sheet ref={sheet} visible={open} onClose={close} title={t.result.sortLabel} style={styles.sheet}>
        <View accessibilityRole="radiogroup" accessibilityLabel={t.result.sortLabel}>
          <SheetRows>
            {sortOptions().map((option) => {
              const selected = option.value === view.sort;
              return (
                <SheetRow
                  key={option.value}
                  label={option.label}
                  checked={selected}
                  // La feuille redescend d'abord ; le tri ne change que si le choix est nouveau.
                  onPress={() => sheet.current?.close(() => { close(); if (!selected) onChange({ ...view, sort: option.value }); })}
                  testID={`sort-${option.value}`}
                />
              );
            })}
          </SheetRows>
        </View>
      </Sheet>
    </>
  );
}

/** « En stock seulement » (lot « stock visible ») : à côté de « Avec prix
 * seulement », sur la même ligne de pastilles (dessous si la place manque :
 * écran de 320 points, grand texte). Retire les offres que Google disait
 * épuisées au moment de la recherche ; garde celles au stock inconnu (le
 * libellé lu par VoiceOver le dit). Même interrupteur, mêmes zones tactiles. */
export function InStockOnlyToggle({ view, onChange }: { view: ResultView; onChange: (view: ResultView) => void }) {
  const checked = view.inStockOnly === true;
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked }}
      aria-checked={checked}
      accessibilityLabel={t.result.inStockOnly}
      accessibilityHint={t.result.inStockOnlyHint}
      onPress={() => onChange({ ...view, inStockOnly: !checked })}
      style={({ pressed }) => [styles.chipZone, pressed ? pressedStyle : null]}
      testID="in-stock-only"
    >
      <View style={[styles.chip, checked ? styles.chipActive : null]}>
        <Text style={[styles.chipLabel, checked ? styles.chipLabelActive : null]} maxFontSizeMultiplier={STICKY_ROW_MAX_SCALE}>
          {checked ? "✓ " : ""}
          {t.result.inStockShort}
        </Text>
      </View>
    </Pressable>
  );
}

/** « En stock seulement » choisi et plus aucune proposition à montrer (avec
 * ou sans « Avec prix seulement ») : le dire, et proposer de retirer les
 * filtres, plutôt qu'une page vide. Build 11 (point 7a, après la revue) :
 * `others`, la grande carte que les filtres ne retiennent pas reste juste
 * dessous, estompée : « Aucune autre proposition… », pas « Aucune ». */
export function FiltersEmpty({ onShowAll, others = false }: { onShowAll: () => void; others?: boolean }) {
  return (
    <View style={styles.empty} testID="filters-empty">
      <Text style={styles.emptyText}>{others ? t.result.filtersEmptyOthers : t.result.filtersEmpty}</Text>
      <Pressable style={styles.emptyButton} onPress={onShowAll} accessibilityRole="button">
        <Text style={styles.emptyButtonLabel}>{t.result.showAllWithoutFilters}</Text>
      </Pressable>
    </View>
  );
}

/** « Avec prix seulement » et aucune proposition avec prix (pour l'instant :
 * les boutiques peuvent encore en apporter) : le dire, et proposer de tout
 * afficher, plutôt qu'une page vide. */
export function WithPriceOnlyEmpty({ onShowAll }: { onShowAll: () => void }) {
  return (
    <View style={styles.empty} testID="with-price-only-empty">
      <Text style={styles.emptyText}>{t.result.noPriceTitle}</Text>
      <Pressable style={styles.emptyButton} onPress={onShowAll} accessibilityRole="button">
        <Text style={styles.emptyButtonLabel}>{t.result.showAllProposals}</Text>
      </Pressable>
    </View>
  );
}

const styles = themedStyles(() => ({
  // La rangée collée : le fond de l'écran jusqu'aux bords (la gouttière de 16 points comprise), sans trait ni ombre ;
  // aucune marge ni hauteur en plus (le haut de la page reste celui mesuré au lot « finitions de l'œil »). La gouttière
  // passe dans la rangée qui défile : les pastilles glissent jusqu'au bord de l'écran au lieu d'être coupées à 16 points.
  bar: { backgroundColor: color.porcelaine, marginHorizontal: -space.page },
  // Croquis 47 : la rangée qui défile prend la place libre, « À propos ⓘ » garde la sienne, à 16 points du bord droit.
  // Recette du lot 3 (très grand texte) : 8 points d'air à gauche, pour qu'une pastille coupée au bord de la rangée ne
  // se lise pas collée à « À propos » (« AveÀ propos »).
  barWithTrailing: { flexDirection: "row", alignItems: "center" },
  trailing: { flexShrink: 0, paddingRight: space.page, paddingLeft: space.sm },
  // Point 59, aux tailles d'accessibilité : « À propos ⓘ » au bout de la rangée qui défile ; `marginLeft: "auto"` le
  // pousse à droite (à 16 points du bord, la marge de la rangée) s'il reste de la place, 8 points d'air au moins après la
  // dernière pastille.
  trailingInRow: { flexShrink: 0, marginLeft: "auto", paddingLeft: space.sm },
  infoLine: { marginBottom: space.xs },
  // `flexGrow: 1` : la rangée prend au moins toute la largeur qu'on lui laisse (aux tailles d'accessibilité, « À propos ⓘ »
  // peut y aller à droite) ; plus large, elle défile.
  filters: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.page, flexGrow: 1 },
  // Zone tactile de 44 points autour d'une pastille de 32 (maquette « Écrin » 4). Grand texte : la pastille grandit
  // (minHeight, jamais height). Point 59 : elle garde sa largeur naturelle sur une ligne (`flexShrink: 0`, la rangée
  // défile) : refusé, la pastille rétrécie dont le libellé passait à la ligne au milieu du mot (« Pertin / ence »).
  chipZone: { minHeight: size.touchTarget, justifyContent: "center", flexShrink: 0 },
  // iPhone (croquis 17) : la même zone dans le menu d'iOS, qui prend la taille de la pastille (aucun pourcentage :
  // la largeur vient du contenu, la rangée défile sur le côté quand elle ne tient pas).
  menuZone: { minHeight: size.touchTarget, justifyContent: "center" },
  chip: {
    minHeight: 32,
    paddingVertical: 4,
    paddingHorizontal: 12,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: color.filet,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  chipActive: { backgroundColor: color.vert, borderColor: color.vert },
  chipLabel: { fontSize: font.caption, fontWeight: "500", color: color.encre, flexShrink: 0 },
  chipLabelActive: { color: color.blanc },
  summary: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, fontWeight: "400" },
  // Sur un grand écran (site), la feuille garde la largeur du contenu ; l'espace au-dessus de la barre d'accueil.
  sheet: { width: "100%", maxWidth: size.contentMaxWidth, alignSelf: "center", paddingBottom: space.md },
  empty: { borderWidth: 1, borderColor: color.filet, borderRadius: radius.sm, padding: space.md, marginBottom: space.md },
  emptyText: { fontSize: font.secondary, color: color.encre, fontWeight: "600" },
  emptyButton: { minHeight: size.touchTarget, justifyContent: "center", marginTop: space.xs },
  emptyButtonLabel: { ...lienSouligne, fontSize: font.caption, color: color.vert, fontWeight: "600", alignSelf: "flex-start" },
}));
