import { createContext, Fragment, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Appearance, AppState, Platform, StatusBar as NativeStatusBar, useColorScheme } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getLocales } from "expo-localization";
import { StatusBar } from "expo-status-bar";
import { setActiveLocale, setDeviceRegion } from "@/i18n";
import { color, setActiveScheme, type ColorScheme } from "@/theme/tokens";
import { useAuth } from "@/lib/auth-context";
import { updateMyLocale } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { useForegroundReturn } from "@/lib/use-foreground-return";
import { useTextSizeEpoch } from "@/lib/use-font-scale";
import { setForeignScreenReturn } from "./foreign-screen";
import { track } from "@/lib/analytics";
import { DEFAULT_RESULT_VIEW, keptResultView, parseResultView, RESULT_VIEW_STORAGE_KEY, resultViewChangeProps, serializeResultView, type ResultView } from "@/lib/result-sort";
import { readWishlistSort, saveWishlistSort, wishlistSortChangeProps, type WishlistSort } from "@/lib/wishlist-view";
import {
  LOCALE_STORAGE_KEY,
  THEME_STORAGE_KEY,
  detectLocale,
  nativeAppearance,
  parseLocale,
  parseThemePreference,
  resolveScheme,
  type Locale,
  type ThemePreference,
} from "@/lib/preferences";

// Langue et apparence de l'app (lot 3). Mémorisées sur l'appareil ; la
// langue est aussi enregistrée dans le profil (profiles.locale) dès qu'un
// compte est connecté — le choix fait sur cet appareil fait foi.
//
// Changer l'une ou l'autre REMONTE l'arbre des écrans (clé ci-dessous) :
// textes et couleurs sont lus au rendu, et le compilateur React garde en
// mémoire les parties qui n'ont pas changé. L'adresse de la page (site) est
// conservée ; la session aussi (AuthProvider est au-dessus). La taille du
// texte de l'iPhone changée app ouverte aussi (point 62, lib/font-scale.ts).
//
// Filtres de l'écran Résultat (2026-11-08, lib/result-sort.ts) : gardés
// sur l'appareil seulement, lus avec la langue (aucun saut d'affichage à
// l'ouverture d'un résultat) ; les changer ne remonte rien. Le tri, lui, n'est
// plus gardé ici (b9) : il vaut pour la recherche en cours (spot/result.tsx),
// et `resultView` est toujours en « Pertinence » (keptResultView).
//
// Tri de l'écran Envies (2026-11-09, lib/wishlist-view.ts) : de même, gardé
// sur l'appareil seulement, lu au démarrage, sous try/catch.

interface PreferencesValue {
  locale: Locale;
  themePreference: ThemePreference;
  chooseLocale: (locale: Locale, context: "welcome" | "settings") => Promise<void>;
  chooseTheme: (preference: ThemePreference) => Promise<void>;
  resultView: ResultView;
  chooseResultView: (current: ResultView, next: ResultView) => void;
  wishlistSort: WishlistSort;
  chooseWishlistSort: (sort: WishlistSort, context: { inCollection: boolean }) => void;
}

const PreferencesContext = createContext<PreferencesValue | null>(null);

// Heure et batterie (retours du build 4, point 15 : « lorsque l'application
// est claire, on ne voit plus l'heure, ni la batterie […] il faudrait que ce
// soit noir »). Le style de la barre d'état suit le thème CHOISI DANS L'APP
// (Réglages : Automatique / Clair / Sombre), pas celui du téléphone : texte
// sombre en thème clair, clair en thème sombre. Seuls les écrans qui restent
// sombres dans les deux thèmes (plein écran d'une image, attente d'une
// recherche) demandent un texte clair, et seulement tant qu'ils sont affichés.
//
// Le composant <StatusBar> ne renvoie son style à iOS que s'il a changé
// (cache de React Native) : si un écran qui n'est pas à nous (navigateur
// d'une boutique, vidéo passée en plein écran, autre app) a remis l'heure en
// blanc, il ne la corrigeait jamais. `reaffirmStatusBar` renvoie donc le bon
// style directement à iOS : au retour de l'app au premier plan, au changement
// de thème, et quand un écran sombre se ferme ou perd le focus.

/** Style attendu de la barre d'état : clair si un écran sombre est ouvert, sinon celui du thème de l'app. */
export function expectedBarStyle(scheme: ColorScheme, darkScreensOpen: number): "light-content" | "dark-content" {
  if (darkScreensOpen > 0) return "light-content";
  return scheme === "dark" ? "light-content" : "dark-content";
}

let barScheme: ColorScheme = "light";
let darkScreensOpen = 0;

/** Renvoie à iOS le style attendu, sans passer par le cache de <StatusBar>. Sans effet sur le site. */
export function reaffirmStatusBar(): void {
  if (Platform.OS === "web") return;
  NativeStatusBar.setBarStyle(expectedBarStyle(barScheme, darkScreensOpen), false);
}

// Navigateur d'une boutique, partage, sélecteur de photos : la barre est réaffirmée à leur fermeture (lib/foreign-screen.ts).
setForeignScreenReturn(reaffirmStatusBar);

// Recette du build 12 dans le simulateur (point 52, 17 décembre 2026) : passé en sombre app ouverte, l'heure restait
// NOIRE sur le fond sombre. Le style demandé suivait pourtant le thème (les écrans, eux, étaient sombres). Cause
// probable, non prouvée (rien à mesurer ici sans l'iPhone) : la demande arrive pendant qu'iOS fait passer les fenêtres
// dans l'autre apparence, iOS garde la barre d'avant, et un style redemandé identique ne lui fait rien redessiner.
// Après chaque changement d'apparence (celle du téléphone, ou le thème choisi dans l'app), une fois la bascule finie
// (STATUS_BAR_SETTLE_MS), la barre est donc redessinée de force : le style inverse puis le bon, l'un après l'autre
// sans attendre (iOS ne dessine qu'ensuite : aucun clignotement attendu, à vérifier sur l'iPhone). iPhone seulement.
/** Le temps laissé à iOS pour finir de passer l'app dans l'autre thème, avant de redessiner la barre d'état. */
export const STATUS_BAR_SETTLE_MS = 400;

/** Simulateur du fondateur sur 5e8f1b9 (26 décembre 2026, vu une fois : passé en sombre juste après avoir fermé une feuille, l'heure
 * restait noire) : iOS finissait de retirer la fenêtre de la feuille. La barre est redessinée une seconde fois, un peu plus tard.
 * Rend de quoi tout annuler. */
export function settleStatusBar(): () => void {
  const passes = [STATUS_BAR_SETTLE_MS, 3 * STATUS_BAR_SETTLE_MS].map((after) => setTimeout(refreshStatusBar, after));
  return () => passes.forEach((pass) => clearTimeout(pass));
}

/** Redessine la barre d'état dans le style attendu, même si iOS croit l'avoir déjà (style inverse, puis le bon). */
export function refreshStatusBar(): void {
  if (Platform.OS !== "ios") return;
  const expected = expectedBarStyle(barScheme, darkScreensOpen);
  NativeStatusBar.setBarStyle(expected === "light-content" ? "dark-content" : "light-content", false);
  NativeStatusBar.setBarStyle(expected, false);
}

/** Un écran sombre s'ouvre (heure claire) ; la fonction rendue le ferme et rend le style du thème. */
export function holdLightStatusBar(): () => void {
  darkScreensOpen += 1;
  reaffirmStatusBar();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    darkScreensOpen = Math.max(0, darkScreensOpen - 1);
    reaffirmStatusBar();
  };
}

interface Stored {
  locale: Locale;
  theme: ThemePreference;
  resultView: ResultView;
  wishlistSort: WishlistSort;
}

/** Filtres gardés, en « Pertinence » (un tri gardé avant b9 est ignoré) ; stockage illisible ou refusé (navigation privée) : le choix par défaut. */
async function readResultView(): Promise<ResultView> {
  try {
    return keptResultView(parseResultView(await AsyncStorage.getItem(RESULT_VIEW_STORAGE_KEY)));
  } catch {
    return DEFAULT_RESULT_VIEW;
  }
}

async function readStored(): Promise<Stored> {
  const [locale, theme, resultView, wishlistSort] = await Promise.all([
    AsyncStorage.getItem(LOCALE_STORAGE_KEY).catch(() => null),
    AsyncStorage.getItem(THEME_STORAGE_KEY).catch(() => null),
    readResultView(),
    readWishlistSort((key) => AsyncStorage.getItem(key)),
  ]);
  return {
    locale: parseLocale(locale) ?? detectLocale(getLocales().map((entry) => entry.languageCode)),
    theme: parseThemePreference(theme),
    resultView,
    wishlistSort,
  };
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [stored, setStored] = useState<Stored | null>(null);
  // Analyse « fluidité » du 16 décembre 2026 : en « Automatique », iOS peut changer l'apparence de l'app pendant qu'elle
  // est en arrière-plan (il en prend des images claires et sombres pour l'écran des apps) ; chaque changement
  // reconstruisait toute l'app (listes relues, place perdue, message en cours effacé). Le thème du téléphone n'est donc
  // suivi qu'app au premier plan ; changé pendant l'absence, il s'applique au retour, une seule fois (à vérifier sur
  // l'iPhone : en « Automatique », partir sur l'écran d'accueil puis revenir ne doit plus remonter le Fil en haut).
  const liveSystem = useColorScheme();
  const [system, setSystem] = useState(liveSystem);
  useEffect(() => {
    if (AppState.currentState === "active") setSystem(liveSystem);
  }, [liveSystem]);
  useForegroundReturn(() => setSystem(liveSystem));
  const { session, profile } = useAuth();
  const synced = useRef<string | null>(null);

  useEffect(() => {
    setDeviceRegion(getLocales()[0]?.regionCode ?? null);
    readStored().then(setStored);
  }, []);

  const locale = stored?.locale ?? null;
  const scheme = resolveScheme(stored?.theme ?? "system", system);
  // Recette du build 12 (point 62, 18 décembre 2026) : la taille du texte changée app ouverte (Centre de contrôle)
  // laissait des textes tranchés ou effacés jusqu'à la relance (React garde ses textes mesurés à l'ancienne taille,
  // lib/font-scale.ts). Une fois la nouvelle taille posée, l'arbre des écrans est remonté comme pour le thème et la
  // langue (clé ci-dessous) : chaque texte est recréé et mesuré à la nouvelle taille. Rien au démarrage, rien sur le site.
  const textSize = useTextSizeEpoch();
  // Avant le rendu des écrans : ils lisent directement textes et couleurs.
  setActiveScheme(scheme);
  barScheme = scheme;
  if (locale) setActiveLocale(locale);

  // Heure et batterie : le style du thème choisi, réaffirmé à chaque changement
  // de thème et à chaque retour au premier plan (un écran étranger a pu le changer).
  useEffect(() => {
    reaffirmStatusBar();
  }, [scheme]);
  useForegroundReturn(reaffirmStatusBar);

  // Point 52 (recette du build 12) : la barre suit le thème EN DIRECT. Une fois la bascule d'apparence finie, elle est
  // redessinée de force (refreshStatusBar) : après un changement du thème de l'app (`scheme`), et après chaque
  // changement d'apparence signalé par iOS, même quand le thème de l'app n'en dépend pas (Clair ou Sombre imposés) ou
  // que l'app n'est pas au premier plan à cet instant (le thème suivra au retour, et la barre avec lui).
  useEffect(() => {
    if (Platform.OS !== "ios") return;
    return settleStatusBar();
  }, [scheme]);
  useEffect(() => {
    if (Platform.OS !== "ios") return;
    let cancel: (() => void) | null = null;
    const subscription = Appearance.addChangeListener(() => {
      cancel?.();
      cancel = settleStatusBar();
    });
    return () => {
      subscription.remove();
      cancel?.();
    };
  }, []);

  // Build 11 (décision du fondateur du 14 décembre 2026, « un mode sombre qui passe quand on écrit ») : le clavier,
  // les alertes, les menus et le verre d'iOS suivaient le thème du TÉLÉPHONE, l'app le sien : un clavier sombre
  // glissait sur l'app claire (téléphone sombre, app « Clair »), et l'inverse. Le choix fait dans l'app est donc
  // imposé à iOS (toutes ses fenêtres, feuilles comprises) ; « Automatique » n'impose rien. iPhone seulement : le site
  // n'a pas cette fonction (elle y lèverait une erreur).
  //
  // Conséquence voulue : useColorScheme() (`system` plus haut) rend ensuite ce choix, plus celui du téléphone. Sans
  // effet sur `scheme` : resolveScheme ne lit `system` qu'en « Automatique », où rien n'est imposé. En revenant à
  // « Automatique », `system` garde l'ancien choix le temps qu'iOS signale le thème du téléphone (un instant), puis
  // le thème suit (tests/apparence-native.test.ts).
  const themeChoice = stored?.theme ?? null;
  useEffect(() => {
    if (Platform.OS !== "ios" || !themeChoice) return;
    Appearance.setColorScheme(nativeAppearance(themeChoice));
  }, [themeChoice]);

  useEffect(() => {
    if (!locale || !session || !profile || profile.locale === locale) return;
    const key = `${profile.id}:${locale}`;
    if (synced.current === key) return;
    synced.current = key;
    // Échec (réseau) : nouvel essai au prochain lancement ou changement ; les
    // messages du serveur suivent de toute façon la langue envoyée par l'app.
    updateMyLocale(locale).catch(() => {
      synced.current = null;
    });
  }, [locale, session, profile]);

  // Même langue pour les e-mails envoyés par Supabase (confirmation, mot de
  // passe oublié) : lue par leurs modèles dans les métadonnées du compte.
  useEffect(() => {
    if (!locale || !session || session.user.user_metadata?.locale === locale) return;
    supabase.auth.updateUser({ data: { locale } }).catch(() => {
      // Sans effet visible : nouvel essai au prochain lancement.
    });
  }, [locale, session]);

  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    if (locale) document.documentElement.lang = locale;
    document.documentElement.style.colorScheme = scheme;
    document.body.style.backgroundColor = color.porcelaine;
  }, [locale, scheme]);

  if (!stored || !locale) return null;

  async function chooseLocale(next: Locale, context: "welcome" | "settings") {
    setStored((current) => (current ? { ...current, locale: next } : current));
    track("language_changed", { locale: next, context });
    await AsyncStorage.setItem(LOCALE_STORAGE_KEY, next).catch(() => {});
  }

  async function chooseTheme(next: ThemePreference) {
    setStored((current) => (current ? { ...current, theme: next } : current));
    track("theme_changed", { theme: next });
    await AsyncStorage.setItem(THEME_STORAGE_KEY, next).catch(() => {});
  }

  /** Écran Résultat : un nouveau tri ou filtre (`current` : celui de l'écran, tri compris). Seuls les filtres sont
   * gardés pour les recherches suivantes ; le tri, tenu par l'écran, vaut pour cette recherche seulement. */
  function chooseResultView(current: ResultView, next: ResultView) {
    if (!stored) return;
    const change = resultViewChangeProps(current, next);
    if (!change) return;
    const kept = keptResultView(next);
    setStored((previous) => (previous ? { ...previous, resultView: kept } : previous));
    track("result_view_changed", change);
    void (async () => {
      try {
        await AsyncStorage.setItem(RESULT_VIEW_STORAGE_KEY, serializeResultView(kept));
      } catch {
        // Stockage refusé : le choix vaut pour cette session seulement.
      }
    })();
  }

  /** Écran Envies : le nouveau tri tout de suite, gardé pour la prochaine fois. */
  function chooseWishlistSort(next: WishlistSort, context: { inCollection: boolean }) {
    if (!stored) return;
    const change = wishlistSortChangeProps(stored.wishlistSort, next, context.inCollection);
    if (!change) return;
    setStored((current) => (current ? { ...current, wishlistSort: next } : current));
    track("wishlist_sort_changed", change);
    void saveWishlistSort((key, value) => AsyncStorage.setItem(key, value), next);
  }

  return (
    <PreferencesContext.Provider
      value={{ locale, themePreference: stored.theme, chooseLocale, chooseTheme, resultView: stored.resultView, chooseResultView, wishlistSort: stored.wishlistSort, chooseWishlistSort }}
    >
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      <Fragment key={`${scheme}-${locale}-${textSize}`}>{children}</Fragment>
    </PreferencesContext.Provider>
  );
}

export function usePreferences(): PreferencesValue {
  const value = useContext(PreferencesContext);
  if (!value) throw new Error("usePreferences doit être utilisé à l'intérieur de PreferencesProvider.");
  return value;
}
