import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Simulateur du fondateur sur 5e8f1b9 (26 décembre 2026) : « la page d'attente arrive trop haut puis redescend d'un coup », celle des
// résultats aussi. Les marges de l'écran sont maintenant connues avant de dessiner (components/safe-area.tsx).

const src = join(__dirname, "../src");
const files = readdirSync(src, { recursive: true, encoding: "utf8" })
  .filter((path) => path.endsWith(".tsx"))
  .map((path) => ({ path, text: readFileSync(join(src, path), "utf8") }));
const pages = files.filter(({ text }) => text.includes("<SafeAreaView"));
const PLAYER = "app/(app)/spot/lecteur.tsx";

describe("les pages arrivent à leur place dès la première image", () => {
  it("toutes prennent la vue de l'app ; seul le lecteur, aux réglages validés, garde celle de la bibliothèque", () => {
    expect(pages.length).toBeGreaterThan(30);
    const library = files.filter(({ text }) => /import \{[^}]*\bSafeAreaView\b[^}]*\} from "react-native-safe-area-context"/.test(text)).map(({ path }) => path);
    expect(library).toEqual([PLAYER]);
    for (const { path, text } of pages) if (path !== PLAYER) expect(text, path).toContain('import { SafeAreaView } from "@/components/safe-area";');
  });

  it("les marges sont lues, pas attendues ; le style donné ne les cache pas", () => {
    const view = files.find(({ path }) => path === "components/safe-area.tsx")!.text;
    expect(view).toContain("const insets = useSafeAreaInsets();");
    expect(view).toContain('style={[style, { paddingTop: margin("top"), paddingRight: margin("right"), paddingBottom: margin("bottom"), paddingLeft: margin("left") }]}');
    let read = 0;
    for (const { path, text } of pages) {
      if (path === PLAYER) continue;
      for (const [tag] of text.matchAll(/<SafeAreaView[^>]*>/g)) {
        expect(tag, path).not.toMatch(/padding/);
        for (const [, name] of tag.matchAll(/styles\.(\w+)/g)) {
          const rule = new RegExp(`\\n  ${name}: \\{([^}]*)\\}`).exec(text);
          expect(rule, `${path} ${name}`).not.toBeNull();
          expect(rule![1], `${path} ${name}`).not.toMatch(/padding/);
          read += 1;
        }
      }
    }
    expect(read).toBeGreaterThan(30);
  });
});
