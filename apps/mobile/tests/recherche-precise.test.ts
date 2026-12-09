import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LENS_CATEGORY_FIELD, LENS_CATEGORY_IDS, isLensCategory, type CropRect, type ProductSearch } from "@monapp/shared-types";

// Build 9, lot « recherche précise » : une catégorie d'une liste fermée, déduite sur le téléphone des mots qu'iOS joint
// à une capture, seule envoyée avec l'image (interrupteur CAPTURE_CATEGORY_SENT, éteint) ; les mots, jamais. Logique
// pure, l'appel de lancement (fetch simulé : jamais un vrai appel réseau) et lecture du source.
const { track } = vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.exemple.test";
  return { track: vi.fn() };
});
vi.mock("../src/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "jeton-factice" } } }) } } }));
vi.mock("../src/lib/analytics", () => ({ track, setAnalyticsConsent: vi.fn(), analyticsAccount: () => "u-1" }));
vi.mock("../src/lib/image-file", () => ({ imageFileFromUri: vi.fn() }));

import { runSearch } from "../src/lib/api";
import { ANALYTICS_EVENTS, sanitizeProps } from "../src/lib/analytics-events";
import { CATEGORY_WORDS, IGNORED_WORDS, WHOLE_IMAGE_MARGIN, captureCategoryFor, categoryFromIosWords, coversWholeImage } from "../src/lib/capture-category";
import { WHOLE_IMAGE } from "../src/lib/crop-geometry";
import { CAPTURE_CATEGORY_SENT } from "../src/lib/spot-flags";
import type { VisualCaptureFacts } from "../src/lib/visual-search-link";

const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");

describe("categoryFromIosWords : une seule catégorie de la liste fermée, ou rien", () => {
  it("les cas de la fiche", () => {
    expect(categoryFromIosWords(["bag", "handbag", "brown"])).toBe("bag");
    expect(categoryFromIosWords(["leather handbag"])).toBe("bag");
    expect(categoryFromIosWords(["sneakers", "shoe"])).toBe("shoes");
    expect(categoryFromIosWords(["sac à main"])).toBe("bag");
    expect(categoryFromIosWords(["Chaussures"])).toBe("shoes");
    expect(categoryFromIosWords(["dress", "shoe"])).toBeNull();
    expect(categoryFromIosWords(["clothing", "person", "fashion"])).toBeNull();
    expect(categoryFromIosWords([])).toBeNull();
    expect(categoryFromIosWords(null)).toBeNull();
    expect(categoryFromIosWords(undefined)).toBeNull();
  });

  it("« t-shirt » donne tshirt, jamais shirt : le mot connu le plus long l'emporte, comme mot entier", () => {
    expect(categoryFromIosWords(["t-shirt"])).toBe("tshirt");
    expect(categoryFromIosWords(["T-Shirts"])).toBe("tshirt");
    expect(categoryFromIosWords(["tee shirt", "t-shirt"])).toBe("tshirt");
    expect(categoryFromIosWords(["sweatshirt"])).toBe("sweater");
    expect(categoryFromIosWords(["shirt"])).toBe("shirt");
    // Un mot connu à l'intérieur d'un autre mot ne compte pas : « handbag » n'est pas « bag » + autre chose.
    expect(categoryFromIosWords(["handbags"])).toBe("bag");
    expect(categoryFromIosWords(["capsule"])).toBeNull();
    expect(categoryFromIosWords(["topcoat"])).toBeNull();
    expect(categoryFromIosWords(["jean jacket"])).toBe("jacket");
    expect(categoryFromIosWords(["trench coat", "coat"])).toBe("coat");
  });

  it("pluriels simples, majuscules, accents, ponctuation : reconnus", () => {
    expect(categoryFromIosWords(["Dresses"])).toBe("dress");
    expect(categoryFromIosWords(["high heels"])).toBe("shoes");
    expect(categoryFromIosWords(["heels"])).toBe("shoes");
    expect(categoryFromIosWords(["Watches"])).toBe("watch");
    expect(categoryFromIosWords(["blouses"])).toBe("shirt");
    expect(categoryFromIosWords(["sunglasses"])).toBe("glasses");
    expect(categoryFromIosWords(["ÉCHARPE"])).toBe("scarf");
    expect(categoryFromIosWords(["boucles d’oreilles"])).toBe("jewelry");
    expect(categoryFromIosWords(["maillot de bain"])).toBe("swimwear");
    expect(categoryFromIosWords(["  denim   jeans "])).toBe("jeans");
    expect(categoryFromIosWords(["shorts", "short"])).toBe("shorts");
  });

  it("mots trop généraux et couleurs : sans effet, ni pour trouver, ni pour empêcher", () => {
    for (const word of IGNORED_WORDS) expect(categoryFromIosWords([word]), word).toBeNull();
    expect(categoryFromIosWords(["black", "leather", "handbag", "fashion", "woman"])).toBe("bag");
    // Aucun mot ignoré n'est aussi un mot de catégorie.
    const tokens = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    const categoryTokens = new Set(Object.values(CATEGORY_WORDS).flatMap((words) => words.flatMap(tokens)));
    for (const word of IGNORED_WORDS) for (const token of tokens(word)) expect(categoryTokens.has(token), token).toBe(false);
  });

  it("refusé : deux pièces différentes dans un même mot d'iOS, ou dans deux mots → rien", () => {
    expect(categoryFromIosWords(["bag OR shoe"])).toBeNull();
    expect(categoryFromIosWords(["t-shirt dress"])).toBeNull();
    expect(categoryFromIosWords(["handbag", "watch"])).toBeNull();
  });

  it("toujours null ou un identifiant de la liste fermée, quels que soient les mots (mots piégés compris)", () => {
    const traps: unknown[] = ["site:x", "bag OR shoe", "bag\u0000", "\u0007shoe\u001b[31m", "-bag", '"dress"', "<script>", "sac' OR 1=1", "x".repeat(500), "🙂", "", " ", 42, null, { bag: 1 }, ["bag"]];
    const sample: unknown[][] = [traps];
    const all = [...Object.values(CATEGORY_WORDS).flat(), ...IGNORED_WORDS, ...traps];
    let seed = 7;
    const next = () => (seed = (seed * 48271) % 2147483647);
    for (let i = 0; i < 400; i += 1) sample.push(Array.from({ length: next() % 7 }, () => all[next() % all.length]));
    for (const words of sample) {
      const category = categoryFromIosWords(words);
      expect(category === null || (LENS_CATEGORY_IDS as readonly string[]).includes(category), JSON.stringify(words)).toBe(true);
    }
    expect(categoryFromIosWords(["site:x"])).toBeNull();
    expect(categoryFromIosWords(["bag\u0000"])).toBe("bag");
  });

  it("chaque catégorie de la liste fermée a ses mots, et chacun de ses mots la désigne seule", () => {
    expect(Object.keys(CATEGORY_WORDS).sort()).toEqual([...LENS_CATEGORY_IDS].sort());
    for (const id of LENS_CATEGORY_IDS) {
      expect(CATEGORY_WORDS[id].length, id).toBeGreaterThan(0);
      for (const word of CATEGORY_WORDS[id]) expect(categoryFromIosWords([word]), word).toBe(id);
    }
  });
});

describe("captureCategoryFor : seulement pour toute l'image remise par iOS, interrupteur allumé", () => {
  const facts = (words: string[] | null): VisualCaptureFacts => ({ sent: null, original: { width: 420, height: 1280 }, screen: { width: 1260, height: 2736 }, call: 1, calls: 1, words });
  const capture = { crop: WHOLE_IMAGE, visualCapture: facts(["bag", "brown leather"]) };

  it("l'interrupteur est ÉTEINT : rien ne part, même pour une capture d'iOS entière", () => {
    expect(CAPTURE_CATEGORY_SENT).toBe(false);
    expect(captureCategoryFor(capture)).toBeNull();
    expect(captureCategoryFor(capture, false)).toBeNull();
  });

  it("permis : image d'iOS entière (toute l'image, aucune zone, ou à 1 % près) avec « bag » → bag", () => {
    expect(captureCategoryFor(capture, true)).toBe("bag");
    expect(captureCategoryFor({ ...capture, crop: null }, true)).toBe("bag");
    expect(captureCategoryFor({ ...capture, crop: { x: 0.01, y: 0.005, width: 0.985, height: 0.99 } }, true)).toBe("bag");
    expect(captureCategoryFor({ ...capture, zoneByAi: false }, true)).toBe("bag");
  });

  it("refusé : brouillon d'une photo partagée ou choisie, du lecteur ou d'une vidéo (aucune capture d'iOS) → null", () => {
    expect(captureCategoryFor({ crop: WHOLE_IMAGE }, true)).toBeNull();
    expect(captureCategoryFor({ crop: WHOLE_IMAGE, visualCapture: null }, true)).toBeNull();
  });

  it("refusé : zone entourée par la personne (« Entourez la pièce », « Entourer à nouveau ») → null", () => {
    const circled: CropRect = { x: 0.2, y: 0.3, width: 0.5, height: 0.4 };
    expect(captureCategoryFor({ ...capture, crop: circled }, true)).toBeNull();
    expect(captureCategoryFor({ ...capture, crop: { ...WHOLE_IMAGE, height: 0.97 } }, true)).toBeNull();
    expect(captureCategoryFor({ ...capture, crop: { x: 0.02, y: 0, width: 0.98, height: 1 } }, true)).toBeNull();
  });

  it("refusé : zone trouvée par l'IA → null ; mots inconnus, absents ou de deux pièces → null", () => {
    expect(captureCategoryFor({ ...capture, zoneByAi: true }, true)).toBeNull();
    expect(captureCategoryFor({ ...capture, visualCapture: facts(null) }, true)).toBeNull();
    expect(captureCategoryFor({ ...capture, visualCapture: facts([]) }, true)).toBeNull();
    expect(captureCategoryFor({ ...capture, visualCapture: facts(["clothing"]) }, true)).toBeNull();
    expect(captureCategoryFor({ ...capture, visualCapture: facts(["dress", "shoe"]) }, true)).toBeNull();
  });

  it("refusé : la personne a écrit la pièce dans le champ → null (ses mots passent avant ceux d'iOS) ; champ vide ou blanc → permis", () => {
    const dress = { crop: WHOLE_IMAGE, visualCapture: facts(["Dress"]) };
    expect(captureCategoryFor(dress, true)).toBe("dress");
    expect(captureCategoryFor({ ...dress, words: "le sac" }, true)).toBeNull();
    expect(captureCategoryFor({ ...dress, words: "les chaussures" }, true)).toBeNull();
    // Même quand ses mots disent la même pièce : ils ne partent pas vers Lens, la catégorie non plus.
    expect(captureCategoryFor({ ...dress, words: "la robe" }, true)).toBeNull();
    expect(captureCategoryFor({ ...dress, words: null }, true)).toBe("dress");
    expect(captureCategoryFor({ ...dress, words: "" }, true)).toBe("dress");
    expect(captureCategoryFor({ ...dress, words: "   " }, true)).toBe("dress");
  });

  it("toute l'image : aucune zone, ou chaque bord à 1 % près ; une zone illisible n'est jamais toute l'image", () => {
    expect(WHOLE_IMAGE_MARGIN).toBe(0.01);
    expect(coversWholeImage(null)).toBe(true);
    expect(coversWholeImage(WHOLE_IMAGE)).toBe(true);
    expect(coversWholeImage({ x: 0.011, y: 0, width: 0.989, height: 1 })).toBe(false);
    expect(coversWholeImage({ x: Number.NaN, y: 0, width: 1, height: 1 })).toBe(false);
  });
});

describe("le lancement : la catégorie seule, jamais les mots d'iOS", () => {
  const fetchMock = vi.fn<typeof fetch>();
  const completed: ProductSearch = { id: "s1", sourceUrl: null, sourcePlatform: "photo", method: "manual_screenshot", status: "completed", errorMessage: null, query: null, createdAt: "2026-12-08T10:00:00.000Z", matches: [] };

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockImplementation(async () => new Response(JSON.stringify(completed), { status: 200, headers: { "Content-Type": "application/json" } }));
  });

  afterEach(() => {
    fetchMock.mockReset();
    track.mockReset();
    vi.unstubAllGlobals();
  });

  const sentForm = () => fetchMock.mock.calls[0]![1]?.body as FormData;
  const launched = () => track.mock.calls.filter(([name]) => name === "spot_launched").at(-1)?.[1];

  it("permis : une catégorie de la liste fermée part dans le champ « category » ; spot_launched dit oui, jamais laquelle", async () => {
    await runSearch("s1", { crop: WHOLE_IMAGE, imageUri: null, category: "bag" });
    expect(LENS_CATEGORY_FIELD).toBe("category");
    expect(sentForm().get("category")).toBe("bag");
    expect(sentForm().getAll("category")).toEqual(["bag"]);
    expect(launched()).toEqual({ zone_adjusted: false, image_imported: false, category_sent: true });
    expect(JSON.stringify(track.mock.calls)).not.toContain("bag");
  });

  it("refusé : sans catégorie (null, absente) ou valeur hors de la liste, aucun champ « category » ; spot_launched dit non", async () => {
    for (const category of [null, undefined, "sac", "BAG", "bag OR site:x"] as const) {
      fetchMock.mockClear();
      await runSearch("s1", { crop: WHOLE_IMAGE, imageUri: null, ...(category === undefined ? {} : { category: category as never }) });
      expect(sentForm().has("category"), String(category)).toBe(false);
      expect(launched()).toEqual({ zone_adjusted: false, image_imported: false, category_sent: false });
    }
  });

  it("refusé : avec les mots d'iOS « bag », « brown leather » dans le brouillon, aucune partie du formulaire ne contient « brown » ni « leather »", async () => {
    const draft = { crop: WHOLE_IMAGE, visualCapture: { sent: null, original: null, screen: { width: 1260, height: 2736 }, call: 1, calls: 1, words: ["bag", "brown leather"] } satisfies VisualCaptureFacts };
    const category = captureCategoryFor(draft, true);
    expect(category).toBe("bag");
    await runSearch("s1", { crop: draft.crop, imageUri: null, words: null, category });
    const parts = [...sentForm().entries()].map(([name, value]) => `${name}=${String(value)}`);
    expect(parts.join("\n")).not.toMatch(/brown|leather/i);
    expect(parts).toContain("category=bag");
    expect(JSON.stringify(track.mock.calls)).not.toMatch(/brown|leather|"bag"/);
  });
});

describe("statistiques : category_sent, oui / non, au catalogue fermé et documenté", () => {
  it("au catalogue de spot_launched, en oui / non ; une catégorie à la place d'un oui / non est retirée", () => {
    expect(ANALYTICS_EVENTS.spot_launched).toHaveProperty("category_sent");
    expect(sanitizeProps("spot_launched", { zone_adjusted: false, image_imported: true, category_sent: true })).toEqual({ zone_adjusted: false, image_imported: true, category_sent: true });
    expect(sanitizeProps("spot_launched", { zone_adjusted: false, image_imported: true, category_sent: "bag" } as never)).not.toHaveProperty("category_sent");
    expect(sanitizeProps("spot_launched", { zone_adjusted: false, image_imported: true, category: "bag" } as never)).not.toHaveProperty("category");
  });

  it("STATISTIQUES.md le documente", () => {
    const doc = read("STATISTIQUES.md");
    expect(doc).toContain("`category_sent` (nouveau, build 9)");
    expect(doc).toContain("`CAPTURE_CATEGORY_SENT`");
  });
});

describe("lecture du source : les mots d'iOS ne quittent jamais le téléphone", () => {
  const sources = (dir: string): string[] =>
    readdirSync(join(__dirname, "..", dir), { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? sources(join(dir, entry.name)) : /\.(ts|tsx)$/.test(entry.name) ? [join(dir, entry.name)] : []
    );

  it("les mots d'une capture ne sont lus que par capture-category.ts et visual-capture-texts.ts (et recopiés dans le brouillon par l'accueil)", () => {
    const readers = sources("src")
      .filter((path) => /(?:visualCapture\??|facts|capture)\.words\b/.test(read(path)))
      .map((path) => path.split("\\").join("/"))
      .sort();
    expect(readers).toEqual(["src/app/(app)/(tabs)/index.tsx", "src/lib/capture-category.ts", "src/lib/visual-capture-texts.ts"]);
    expect(read("src/app/(app)/(tabs)/index.tsx").match(/capture\.words\b[^\n]*/g)).toEqual(["capture.words : null,"]);
  });

  it("jamais dans l'appel au serveur, les statistiques, le lancement ni le suivi d'erreurs", () => {
    for (const path of ["src/lib/api.ts", "src/lib/analytics.ts", "src/lib/analytics-events.ts", "src/lib/spot-identify.ts", "src/lib/error-tracking.ts", "src/lib/visual-capture-stats.ts"]) {
      expect(read(path), path).not.toMatch(/\bvisualCapture\b|\bVisualCaptureFacts\b|\bVisualCaptureInfo\b|\.words\b(?<!params\.words)(?<!draft\.words)/);
    }
    // spot-identify.ts ne passe au lancement que la catégorie calculée, jamais le brouillon ni ses mots d'iOS.
    const identify = read("src/lib/spot-identify.ts");
    expect(identify).toContain("const category = captureCategoryFor(draft);");
    expect(identify).toContain("...(category ? { category } : {})");
    // capture-category.ts ne fait que calculer : ni envoi, ni journal, ni statistique.
    expect(read("src/lib/capture-category.ts")).not.toMatch(/fetch\(|track\(|console\.|captureException|Sentry|formData|AsyncStorage/);
  });

  it("la catégorie part par la liste fermée seulement, vérifiée dans api.ts", () => {
    const api = read("src/lib/api.ts");
    expect(api).toContain("const category = isLensCategory(params.category) ? params.category : null;");
    expect(api).toContain("if (category) formData.append(LENS_CATEGORY_FIELD, category);");
    expect(isLensCategory("bag")).toBe(true);
    expect(isLensCategory("sac")).toBe(false);
  });
});
