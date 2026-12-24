import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFontScaleStore, normalFontScale, TEXT_SIZE_SETTLE_MS, type FontScaleSource } from "../src/lib/font-scale";
import { heroAspectRatio } from "../src/lib/result-hero";
import { keepTallest, reservedInfoHeight, tallestAtScale, type TallestSeen } from "../src/lib/shops-wave";
import {
  ACCESSIBILITY_TEXT_SCALE_FROM,
  contentWidth,
  EMPTY_STATE_BOX,
  emptyStateCaps,
  entryTilesStacked,
  LARGEST_TEXT_SCALE,
  SETTINGS_VALUE_ROW,
  settingsValueStacked,
  SMALLEST_TEXT_CAP,
  sortRowAboutScrolls,
  stackedValueMaxScale,
  textWords,
  withBreakHints,
  wordFits,
  wordSafeMaxScale,
  wordWidthEm,
} from "../src/lib/text-fit";
import { font } from "../src/theme/tokens";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

// Recette du build 12 dans le simulateur (18 décembre 2026), points 59 à 63 : le texte agrandi de l'iPhone.
// - 62 : la taille du texte changée APP OUVERTE (Centre de contrôle) laissait Spotter sans titre et ses tuiles tranchées
//   (« Vidé », « Pho ») jusqu'à la relance. Demande : tout ce qui dépend de la taille suit la taille EN DIRECT, ce qui a
//   été mesuré pour une taille est oublié quand elle change, et un test simule ce changement SANS remonter l'écran.
// - 59 et 60 : la rangée de pastilles du résultat et « Voir chez … » aux tailles d'accessibilité.
// - 61 et 63 : un mot jamais coupé en deux (l'écran vide de Messages, « @nom_d_utilisateur » dans Réglages).
// Les écrans ne se rendent pas ici (vitest, sans iPhone) : la logique pure est appelée, le branchement relu.

const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");

/** Les tailles du texte d'iOS, telles que React Native les donne (fontScale). */
const SCALES = { normal: 1, xxxl: 1.353, ax1: 1.786, ax2: 2.143, ax3: 2.643, ax4: 3.143, ax5: 3.571 } as const;

/** Une source de taille qu'on change à la main, comme iOS quand on bouge le curseur du Centre de contrôle. */
function fakeDevice(initial: number) {
  let value = initial;
  const listeners = new Set<() => void>();
  const source: FontScaleSource = {
    read: () => value,
    listen: (onMaybeChanged) => {
      listeners.add(onMaybeChanged);
      return () => listeners.delete(onMaybeChanged);
    },
  };
  return {
    source,
    /** iOS change la taille et l'annonce (nouvelles dimensions). */
    change(next: number) {
      value = next;
      for (const listener of [...listeners]) listener();
    },
    /** La taille change sans annonce (l'app était en arrière-plan). */
    changeSilently(next: number) {
      value = next;
    },
    listening: () => listeners.size,
  };
}

describe("la taille du texte suivie en direct (lib/font-scale.ts)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("au démarrage, la première taille lue n'est pas un changement : rien n'est recréé", () => {
    const device = fakeDevice(SCALES.xxxl);
    const store = createFontScaleStore(device.source);
    const listener = vi.fn();
    store.subscribe(listener);
    expect(store.scale()).toBe(SCALES.xxxl);
    vi.advanceTimersByTime(10 * TEXT_SIZE_SETTLE_MS);
    expect(store.epoch()).toBe(0);
    expect(listener).not.toHaveBeenCalled();
  });

  it("la taille change app ouverte, SANS remonter l'écran : la nouvelle taille tout de suite, la recréation des textes une fois posée", () => {
    const device = fakeDevice(SCALES.normal);
    const store = createFontScaleStore(device.source);
    const listener = vi.fn();
    store.subscribe(listener);
    device.change(SCALES.ax5);
    // Annoncée tout de suite : les calculs (tuiles empilées, valeur sous le titre…) suivent sans attendre.
    expect(store.scale()).toBe(SCALES.ax5);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.epoch()).toBe(0);
    // Recréation des textes (clé de lib/preferences-context.tsx) quand iOS a fini de remesurer.
    vi.advanceTimersByTime(TEXT_SIZE_SETTLE_MS - 1);
    expect(store.epoch()).toBe(0);
    vi.advanceTimersByTime(1);
    expect(store.epoch()).toBe(1);
    expect(listener).toHaveBeenCalledTimes(2);
    // Une deuxième fois, dans l'autre sens : le compteur avance encore.
    device.change(SCALES.normal);
    vi.advanceTimersByTime(TEXT_SIZE_SETTLE_MS);
    expect(store.scale()).toBe(SCALES.normal);
    expect(store.epoch()).toBe(2);
  });

  it("le curseur du Centre de contrôle passe par plusieurs tailles : chacune suivie, une seule recréation à la fin", () => {
    const device = fakeDevice(SCALES.normal);
    const store = createFontScaleStore(device.source);
    store.subscribe(() => {});
    for (const scale of [SCALES.xxxl, SCALES.ax1, SCALES.ax2, SCALES.ax3]) {
      device.change(scale);
      expect(store.scale()).toBe(scale);
      vi.advanceTimersByTime(TEXT_SIZE_SETTLE_MS / 3);
    }
    expect(store.epoch()).toBe(0);
    vi.advanceTimersByTime(TEXT_SIZE_SETTLE_MS);
    expect(store.epoch()).toBe(1);
  });

  it("la même taille annoncée de nouveau (rotation, retour au premier plan) : rien", () => {
    const device = fakeDevice(SCALES.ax1);
    const store = createFontScaleStore(device.source);
    const listener = vi.fn();
    store.subscribe(listener);
    device.change(SCALES.ax1);
    vi.advanceTimersByTime(TEXT_SIZE_SETTLE_MS);
    expect(listener).not.toHaveBeenCalled();
    expect(store.epoch()).toBe(0);
  });

  it("une annonce manquée (taille changée app en arrière-plan) : relue au retour, jamais une taille périmée", () => {
    const device = fakeDevice(SCALES.normal);
    const store = createFontScaleStore(device.source);
    store.subscribe(() => {});
    device.changeSilently(SCALES.ax2);
    expect(store.scale()).toBe(SCALES.normal);
    store.refresh();
    expect(store.scale()).toBe(SCALES.ax2);
    vi.advanceTimersByTime(TEXT_SIZE_SETTLE_MS);
    expect(store.epoch()).toBe(1);
  });

  it("la source n'est écoutée que tant qu'il y a des abonnés, une seule fois pour tous", () => {
    const device = fakeDevice(SCALES.normal);
    const store = createFontScaleStore(device.source);
    expect(device.listening()).toBe(0);
    const stopFirst = store.subscribe(() => {});
    const stopSecond = store.subscribe(() => {});
    expect(device.listening()).toBe(1);
    stopFirst();
    expect(device.listening()).toBe(1);
    stopSecond();
    expect(device.listening()).toBe(0);
  });

  it("une taille inutilisable vaut la taille de base", () => {
    for (const value of [undefined, null, Number.NaN, 0, -1, Number.POSITIVE_INFINITY, "2"]) expect(normalFontScale(value), String(value)).toBe(1);
    expect(normalFontScale(SCALES.ax5)).toBe(SCALES.ax5);
  });
});

describe("ce qui dépend de la taille suit la nouvelle taille, sans remonter l'écran", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("Spotter, Réglages, la grande image du résultat : recalculés à la taille annoncée", () => {
    const device = fakeDevice(SCALES.normal);
    const store = createFontScaleStore(device.source);
    store.subscribe(() => {});
    const tiles = [fr.spotter.tileVideo, fr.spotter.tilePhoto, fr.spotter.tileCamera];
    const username = "@iphone_l_ec931e";
    const before = {
      stacked: entryTilesStacked(390, store.scale(), tiles),
      value: settingsValueStacked(390, store.scale(), fr.settings.usernameLabel, username, false),
      hero: heroAspectRatio(358, 844, store.scale()),
    };
    device.change(SCALES.ax5);
    const after = {
      stacked: entryTilesStacked(390, store.scale(), tiles),
      value: settingsValueStacked(390, store.scale(), fr.settings.usernameLabel, username, false),
      hero: heroAspectRatio(358, 844, store.scale()),
    };
    expect(before).toEqual({ stacked: false, value: false, hero: 358 / 270 });
    expect(after).toEqual({ stacked: true, value: true, hero: 2 });
  });

  it("les écrans lisent la taille en direct (useWindowDimensions), jamais une valeur lue une fois pour toutes", () => {
    expect(read("components/spot-entry.tsx")).toContain("const { width, fontScale } = useWindowDimensions();");
    expect(read("components/settings-rows.tsx")).toContain("const { width, fontScale } = useWindowDimensions();");
    expect(read("components/result-sort-bar.tsx")).toContain("const { fontScale } = useWindowDimensions();");
    expect(read("components/empty-state.tsx")).toContain("const { width } = useWindowDimensions();");
    expect(read("app/(app)/spot/result.tsx")).toContain("const { fontScale, width: windowWidth, height: windowHeight } = useWindowDimensions();");
    // Refusé : une taille lue au chargement du fichier (PixelRatio.getFontScale, Dimensions.get hors d'un écran).
    const sources = walk(join(__dirname, "../src")).filter((path) => !path.endsWith("lib/use-font-scale.ts"));
    for (const path of sources) expect(readFileSync(path, "utf8"), path).not.toMatch(/PixelRatio\.getFontScale\(|Dimensions\.get\(["']window["']\)\.fontScale/);
  });

  it("la place gardée sous les pastilles (ligne grise) : la plus haute vue vaut pour SA taille du texte", () => {
    let seen: TallestSeen = { scale: SCALES.normal, height: 0 };
    seen = keepTallest(seen, 36, SCALES.normal);
    expect(tallestAtScale(seen, SCALES.normal)).toBe(36);
    // Plus basse, à la même taille : rien ne change (le même objet, aucun rendu de plus).
    expect(keepTallest(seen, 20, SCALES.normal)).toBe(seen);
    // La taille change app ouverte : la hauteur mesurée à l'ancienne taille est oubliée.
    expect(tallestAtScale(seen, SCALES.ax2)).toBe(0);
    expect(reservedInfoHeight(SCALES.ax2, tallestAtScale(seen, SCALES.ax2))).toBe(reservedInfoHeight(SCALES.ax2, 0));
    seen = keepTallest(seen, 90, SCALES.ax2);
    expect(seen).toEqual({ scale: SCALES.ax2, height: 90 });
    // Retour au texte normal : la place du très grand texte ne reste pas (refusé : un grand vide sous les pastilles).
    expect(tallestAtScale(seen, SCALES.normal)).toBe(0);
    expect(reservedInfoHeight(SCALES.normal, tallestAtScale(seen, SCALES.normal))).toBeLessThan(90);
    const info = read("components/result-sort-bar.tsx");
    expect(info).toContain("const [seen, setSeen] = useState<TallestSeen>({ scale: fontScale, height: 0 });");
    expect(info).toContain("setSeen((previous) => keepTallest(previous, height, fontScale));");
  });
});

describe("le branchement à React Native (lib/use-font-scale.ts, lib/preferences-context.tsx)", () => {
  it("relue à chaque nouvelle dimension annoncée par iOS et quand l'app redevient active", () => {
    const hook = read("lib/use-font-scale.ts");
    expect(hook).toContain('read: () => Dimensions.get("window").fontScale,');
    expect(hook).toContain('const dimensions = Dimensions.addEventListener("change", onMaybeChanged);');
    expect(hook).toContain('if (state === "active") onMaybeChanged();');
    expect(hook).toContain("dimensions.remove();");
    expect(hook).toContain("app.remove();");
    expect(hook).toContain("return useSyncExternalStore(store.subscribe, store.epoch, store.epoch);");
  });

  it("une nouvelle taille posée recrée les écrans, comme un changement de thème ou de langue", () => {
    const provider = read("lib/preferences-context.tsx");
    expect(provider).toContain('import { useTextSizeEpoch } from "@/lib/use-font-scale";');
    expect(provider).toContain("const textSize = useTextSizeEpoch();");
    expect(provider).toContain("<Fragment key={`${scheme}-${locale}-${textSize}`}>{children}</Fragment>");
    // Le crochet est appelé avant le retour anticipé (règle des crochets de React).
    expect(provider.indexOf("const textSize = useTextSizeEpoch();")).toBeLessThan(provider.indexOf("if (!stored || !locale) return null;"));
  });
});

describe("point 59 : la rangée de pastilles du résultat, jamais coupée ni chevauchée", () => {
  const bar = read("components/result-sort-bar.tsx");
  const styleOf = (name: string) => bar.match(new RegExp(`\\n  ${name}: \\{([^}]*)\\}`))?.[1] ?? "";

  it("« À propos ⓘ » posé à droite jusqu'à la plus grande taille ordinaire, DANS la partie qui défile au-delà", () => {
    // Relecture finale : la page de la taille normale ne change pas (croquis 29 et 47, « À propos » visible en entier, à
    // droite, à 390 points avec « En stock ») ; aux tailles d'accessibilité seulement, au bout de la rangée qui défile.
    for (const scale of [0.823, SCALES.normal, 1.118, 1.235, SCALES.xxxl]) expect(sortRowAboutScrolls(scale), String(scale)).toBe(false);
    for (const scale of [SCALES.ax1, SCALES.ax2, SCALES.ax3, SCALES.ax4, SCALES.ax5]) expect(sortRowAboutScrolls(scale), String(scale)).toBe(true);
    expect(ACCESSIBILITY_TEXT_SCALE_FROM).toBeGreaterThan(SCALES.xxxl);
    expect(ACCESSIBILITY_TEXT_SCALE_FROM).toBeLessThan(SCALES.ax1);
    expect(sortRowAboutScrolls(Number.NaN)).toBe(false);
    // Lue en direct (la taille changée app ouverte déplace « À propos ») ; une seule fois « À propos » dans la rangée.
    const sortBar = bar.slice(bar.indexOf("export function ResultSortBar("), bar.indexOf("export function ResultInfoLine("));
    expect(sortBar).toContain("const { fontScale } = useWindowDimensions();");
    expect(sortBar).toContain("const aboutScrolls = sortRowAboutScrolls(fontScale);");
    const scroller = bar.slice(bar.indexOf("<ScrollView horizontal"), bar.indexOf("</ScrollView>"));
    expect(scroller).toContain("{trailing && aboutScrolls ? <View style={styles.trailingInRow}>{trailing}</View> : null}");
    expect(bar.indexOf("{trailing && aboutScrolls ? <View style={styles.trailingInRow}>")).toBeGreaterThan(bar.indexOf("<InStockOnlyToggle view={view} onChange={onChange} />"));
    expect(bar.slice(bar.indexOf("</ScrollView>"))).toContain("{trailing && !aboutScrolls ? <View style={styles.trailing}>{trailing}</View> : null}");
    expect(sortBar.match(/\{trailing && !?aboutScrolls \? <View style=\{styles\.trailing(InRow)?\}>\{trailing\}<\/View> : null\}/g)).toHaveLength(2);
    expect(styleOf("trailingInRow")).toContain('marginLeft: "auto"');
    expect(styleOf("trailing")).not.toContain("marginLeft");
    expect(styleOf("filters")).toContain("flexGrow: 1");
    // Les pastilles gardent leur largeur : jamais rétrécies, jamais un libellé coupé.
    expect(styleOf("chipZone")).toContain("flexShrink: 0");
    expect(styleOf("chipLabel")).toContain("flexShrink: 0");
    expect(bar).not.toMatch(/styles\.chipLabel[^>]*numberOfLines/);
  });

  it("collée en haut, ses textes plafonnés à 2 (R20 : au moins 1,4) : le tri, « Avec prix », « En stock », « À propos »", () => {
    const cap = Number(bar.match(/export const STICKY_ROW_MAX_SCALE = ([0-9.]+);/)?.[1]);
    expect(cap).toBe(2);
    expect(cap).toBeGreaterThanOrEqual(SMALLEST_TEXT_CAP);
    expect(bar.match(/<Text style=\{\[styles\.chipLabel[^>]*maxFontSizeMultiplier=\{STICKY_ROW_MAX_SCALE\}>/g)).toHaveLength(3);
    expect(read("components/about-results.tsx")).toContain("<Text style={styles.linkLabel} maxFontSizeMultiplier={STICKY_ROW_MAX_SCALE}>");
  });
});

describe("point 60 : « Voir chez … » toujours atteignable en entier", () => {
  it("libellé plafonné à 2 (R20), deux lignes au plus ; le bouton commun transmet le plafond", () => {
    const screen = read("app/(app)/spot/result.tsx");
    const cap = Number(screen.match(/const VIEW_AT_MAX_SCALE = ([0-9.]+);/)?.[1]);
    expect(cap).toBe(2);
    expect(cap).toBeGreaterThanOrEqual(SMALLEST_TEXT_CAP);
    expect(screen).toMatch(/numberOfLines=\{2\}\s*maxFontSizeMultiplier=\{VIEW_AT_MAX_SCALE\}/);
    expect(read("components/button.tsx")).toContain("numberOfLines={numberOfLines} maxFontSizeMultiplier={maxFontSizeMultiplier}>");
  });
});

/** Les fichiers .tsx et .ts d'un dossier. */
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : /\.tsx?$/.test(name) ? [path] : [];
  });
}

/** Chaque balise <EmptyState …> (sur une ou plusieurs lignes, icône comprise). */
function emptyStateTags(code: string): string[] {
  const tags: string[] = [];
  for (const match of code.matchAll(/<EmptyState\b/g)) {
    let depth = 0;
    let end = match.index;
    for (; end < code.length; end += 1) {
      const ch = code[end];
      if (ch === "{") depth += 1;
      else if (ch === "}") depth -= 1;
      else if (ch === ">" && depth === 0 && end > match.index) break;
    }
    tags.push(code.slice(match.index, end + 1));
  }
  return tags;
}

/** Les clés des catalogues écrites dans un attribut (`title={…}`), ternaires comprises. */
function keysOf(tag: string, attribute: string): string[] {
  const start = tag.search(new RegExp(`\\b${attribute}=\\{`));
  if (start < 0) return [];
  let depth = 0;
  let end = tag.indexOf("{", start);
  for (; end < tag.length; end += 1) {
    if (tag[end] === "{") depth += 1;
    else if (tag[end] === "}" && (depth -= 1) === 0) break;
  }
  return [...tag.slice(start, end).matchAll(/\bt\.([\w.]+)/g)].map((match) => match[1]!);
}

function textAt(catalog: unknown, key: string): string {
  const value = key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], catalog);
  // Un texte qui prend un nom (« Nora n'a encore rien publié ») : un nom court, le reste du texte est vérifié.
  return typeof value === "function" ? String((value as (name: string) => string)("Nora")) : String(value);
}

/** Largeur réelle (en fois la taille de la police) d'un texte dans le fichier de la police éditoriale de l'app. */
function bodoniWidth(): (text: string) => number {
  const candidates = ["../node_modules", "../../../node_modules"].map((root) => join(__dirname, root, "@expo-google-fonts/bodoni-moda/500Medium/BodoniModa_500Medium.ttf"));
  const path = candidates.find((candidate) => {
    try {
      return statSync(candidate).isFile();
    } catch {
      return false;
    }
  });
  if (!path) throw new Error("police éditoriale introuvable");
  const data = readFileSync(path);
  const tables = new Map<string, number>();
  for (let index = 0; index < data.readUInt16BE(4); index += 1) tables.set(data.toString("latin1", 12 + 16 * index, 16 + 16 * index), data.readUInt32BE(20 + 16 * index));
  const unitsPerEm = data.readUInt16BE(tables.get("head")! + 18);
  const metrics = data.readUInt16BE(tables.get("hhea")! + 34);
  const advance = (glyph: number) => data.readUInt16BE(tables.get("hmtx")! + 4 * Math.min(glyph, metrics - 1));
  const cmap = tables.get("cmap")!;
  const glyphs = new Map<number, number>();
  for (let index = 0; index < data.readUInt16BE(cmap + 2) && glyphs.size === 0; index += 1) {
    const sub = cmap + data.readUInt32BE(cmap + 8 + 8 * index);
    if (data.readUInt16BE(sub) !== 4) continue;
    const segments = data.readUInt16BE(sub + 6) / 2;
    const ends = sub + 14;
    const starts = ends + 2 * segments + 2;
    const deltas = starts + 2 * segments;
    const offsets = deltas + 2 * segments;
    for (let segment = 0; segment < segments; segment += 1) {
      const delta = data.readInt16BE(deltas + 2 * segment);
      const offset = data.readUInt16BE(offsets + 2 * segment);
      for (let code = data.readUInt16BE(starts + 2 * segment); code <= data.readUInt16BE(ends + 2 * segment) && code !== 0xffff; code += 1) {
        const at = offsets + 2 * segment + offset + 2 * (code - data.readUInt16BE(starts + 2 * segment));
        const glyph = offset === 0 ? (code + delta) & 0xffff : data.readUInt16BE(at) && (data.readUInt16BE(at) + delta) & 0xffff;
        glyphs.set(code, glyph);
      }
    }
  }
  return (text) => [...text].reduce((sum, ch) => sum + (ch === "\u200b" ? 0 : advance(glyphs.get(ch.codePointAt(0)!) ?? 0)), 0) / unitsPerEm;
}

describe("point 61 : l'écran vide commun, aucun mot coupé en deux", () => {
  const LARGE_TITLE_MAX_SCALE = Number(read("components/screen-header.tsx").match(/export const LARGE_TITLE_MAX_SCALE = ([0-9.]+);/)?.[1]);
  const tags = walk(join(__dirname, "../src")).flatMap((path) => emptyStateTags(readFileSync(path, "utf8")));
  const titleKeys = [...new Set(tags.flatMap((tag) => keysOf(tag, "title")))];
  const messageKeys = [...new Set(tags.flatMap((tag) => keysOf(tag, "message")))];
  const actionKeys = [...new Set(tags.flatMap((tag) => keysOf(tag, "action")))];
  /** Largeurs d'iPhone (points) : de l'iPhone SE et du mini (375) au plus grand (440). */
  const IPHONES = [375, 390, 393, 402, 414, 430, 440];

  it("les textes relus sont bien ceux des écrans (l'écran vide de Messages compris)", () => {
    expect(LARGE_TITLE_MAX_SCALE).toBe(1.76);
    expect(titleKeys).toContain("messages.emptyTitle");
    expect(titleKeys.length).toBeGreaterThan(20);
    expect(messageKeys).toContain("messages.emptyBody");
    expect(actionKeys).toContain("messages.newMessage");
  });

  it("chaque titre, chaque phrase, chaque action : le plus long mot tient sur sa ligne au plafond calculé, plafond au moins 1,4", () => {
    for (const catalog of [fr, en]) {
      for (const width of IPHONES) {
        const inner = contentWidth(width) - 2 * EMPTY_STATE_BOX.padding;
        for (const key of titleKeys) {
          const title = textAt(catalog, key);
          const cap = emptyStateCaps(width, { title }, LARGE_TITLE_MAX_SCALE).title;
          expect(cap, `${key} ${width}`).toBeGreaterThanOrEqual(SMALLEST_TEXT_CAP);
          expect(cap, `${key} ${width}`).toBeLessThanOrEqual(LARGE_TITLE_MAX_SCALE);
          for (const word of textWords(title)) expect(wordFits(word, EMPTY_STATE_BOX.titleSize, cap, inner, "serif"), `${key} « ${word} » ${width}`).toBe(true);
        }
        for (const key of messageKeys) {
          const message = textAt(catalog, key);
          const cap = emptyStateCaps(width, { message }, LARGE_TITLE_MAX_SCALE).message;
          for (const word of textWords(message)) expect(wordFits(word, EMPTY_STATE_BOX.messageSize, cap, inner), `${key} « ${word} » ${width}`).toBe(true);
        }
        for (const key of actionKeys) {
          const action = textAt(catalog, key);
          const cap = emptyStateCaps(width, { action }, LARGE_TITLE_MAX_SCALE).action;
          const actionInner = inner - 2 * EMPTY_STATE_BOX.actionPadding;
          for (const word of textWords(action)) expect(wordFits(word, EMPTY_STATE_BOX.actionSize, cap, actionInner), `${key} « ${word} » ${width}`).toBe(true);
        }
      }
    }
  });

  it("mesuré dans le fichier de la police éditoriale : l'estimation n'est jamais plus étroite que le mot réel", () => {
    const real = bodoniWidth();
    // Repère : « conversation » de « Aucune conversation pour l'instant » (6,02 fois la taille).
    expect(real("conversation")).toBeCloseTo(6.018, 2);
    // Les i accentués comptent parmi les lettres étroites (écrits en codes dans lib/text-fit.ts), sans être plus étroits que réels.
    expect(wordWidthEm("îïìí", "serif")).toBeCloseTo(4 * 0.36, 5);
    expect(wordWidthEm("îïìí", "serif")).toBeGreaterThanOrEqual(real("îïìí"));
    for (const catalog of [fr, en]) {
      for (const key of titleKeys) {
        const title = textAt(catalog, key);
        for (const word of textWords(title)) expect(wordWidthEm(word, "serif"), `${key} « ${word} »`).toBeGreaterThanOrEqual(real(word));
        for (const width of IPHONES) {
          const inner = contentWidth(width) - 2 * EMPTY_STATE_BOX.padding;
          const cap = emptyStateCaps(width, { title }, LARGE_TITLE_MAX_SCALE).title;
          for (const word of textWords(title)) expect(real(word) * EMPTY_STATE_BOX.titleSize * cap, `${key} « ${word} » ${width}`).toBeLessThanOrEqual(inner);
        }
      }
    }
  });

  it("le cas du simulateur : « Aucune conversation pour l'instant » à la plus grande taille, sur 390 points", () => {
    const inner = contentWidth(390) - 2 * EMPTY_STATE_BOX.padding;
    // Sans plafond, « conversation » (20 pt × 3,571) déborde de sa ligne : coupé en deux.
    expect(wordFits("conversation", EMPTY_STATE_BOX.titleSize, LARGEST_TEXT_SCALE, inner, "serif")).toBe(false);
    const caps = emptyStateCaps(390, { title: fr.messages.emptyTitle, message: fr.messages.emptyBody, action: fr.messages.newMessage }, LARGE_TITLE_MAX_SCALE);
    expect(caps.title).toBeGreaterThanOrEqual(SMALLEST_TEXT_CAP);
    expect(wordFits("conversation", EMPTY_STATE_BOX.titleSize, caps.title, inner, "serif")).toBe(true);
  });

  it("branché dans components/empty-state.tsx : titre, phrase (échec compris) et action plafonnés", () => {
    const empty = read("components/empty-state.tsx");
    expect(empty).toContain("const caps = emptyStateCaps(width, { title: props.title, message: props.message, action: action?.label, actionTextOnly: action?.variant === \"tertiary\" }, LARGE_TITLE_MAX_SCALE);");
    // Version 6 : Réglages et leurs pages, le titre dans la police du téléphone, plus petit (17) ; le même plafond.
    expect(empty).toContain('<Text style={!error && props.titleFont === "system" ? styles.titleSystem : styles.title} accessibilityRole="header" maxFontSizeMultiplier={caps.title}>');
    expect(empty).toContain('<ErrorMessage tone="plain" style={styles.message} maxFontSizeMultiplier={caps.message}>');
    expect(empty).toContain("<Text style={[styles.message, styles.messageQuiet]} maxFontSizeMultiplier={caps.message}>");
    expect(empty).toContain("maxFontSizeMultiplier={caps.action}");
    // Les marges de la boîte sont celles de l'estimation.
    expect(empty).toContain("paddingHorizontal: space.xl + space.sm");
    expect(empty).toContain('title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.part, lineHeight: serifLineHeight.part,');
    expect(empty).toContain("titleSystem: { fontWeight: weight.semibold, fontSize: font.body, lineHeight: lineHeight.body,");
    expect(EMPTY_STATE_BOX.titleSize).toBe(font.part);
  });

  it("R20 : un plafond calculé n'est jamais sous 1,4, même pour un mot trop long", () => {
    expect(wordSafeMaxScale("Anticonstitutionnellement", font.title, 100, "serif")).toBe(SMALLEST_TEXT_CAP);
    expect(SMALLEST_TEXT_CAP).toBe(1.4);
    // Rien à mesurer (largeur inconnue, texte vide) : le plafond propre au texte, sans effet sinon.
    expect(wordSafeMaxScale("", font.title, 300)).toBe(LARGEST_TEXT_SCALE);
    expect(wordSafeMaxScale("Bonjour", font.title, Number.NaN, "serif", 1.76)).toBe(1.76);
  });
});

describe("point 63 : Réglages, « @nom_d_utilisateur » jamais coupé au milieu d'un morceau", () => {
  it("des indices de coupure invisibles après « _ » et « . » ; une fois seulement ; VoiceOver lit l'original", () => {
    expect(withBreakHints("@iphone_l_ec931e")).toBe("@iphone_\u200bl_\u200bec931e");
    expect(withBreakHints(withBreakHints("@iphone_l_ec931e"))).toBe("@iphone_\u200bl_\u200bec931e");
    expect(withBreakHints("jean.dupont@mail.fr")).toBe("jean.\u200bdupont@mail.\u200bfr");
    expect(withBreakHints("nora_")).toBe("nora_");
    expect(textWords(withBreakHints("@iphone_l_ec931e"))).toEqual(["@iphone_", "l_", "ec931e"]);
    const rows = read("components/settings-rows.tsx");
    expect(rows).toContain('const hinted = withBreakHints(value ?? "");');
    expect(rows).toContain("accessibilityLabel={value}");
  });

  it("empilée sous son titre, la valeur ne grandit que tant que son plus long morceau tient sur sa ligne", () => {
    for (const width of [375, 390, 402, 440]) {
      const row = contentWidth(width) - 2 * SETTINGS_VALUE_ROW.padding;
      for (const value of ["@iphone_l_ec931e", "@nora", "jean.dupont@mail.fr"]) {
        const hinted = withBreakHints(value);
        const cap = stackedValueMaxScale(width, hinted, false);
        expect(cap, `${value} ${width}`).toBeGreaterThanOrEqual(SMALLEST_TEXT_CAP);
        for (const piece of textWords(hinted)) expect(wordFits(piece, SETTINGS_VALUE_ROW.valueSize, cap, row), `${value} « ${piece} » ${width}`).toBe(true);
      }
    }
    // Un identifiant court n'est pas plafonné du tout.
    expect(stackedValueMaxScale(390, "@nora", false)).toBe(LARGEST_TEXT_SCALE);
  });
});
