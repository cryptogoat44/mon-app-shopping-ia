import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { VERIFIED_MARK } from "../src/lib/verified-mark";
import { shelfCellLabel } from "../src/lib/friend-shelves";
import { darkPalette, lightPalette } from "../src/theme/tokens";

// La marque d'un achat vérifié (demande du fondateur, 30 décembre 2026) : une petite coche ronde sur la photo, partout où la
// pièce paraît ; rien du tout sur une pièce ajoutée à la main ; et jamais pour un achat seulement signalé, que la boutique
// peut encore refuser.
const SRC = join(__dirname, "../src");
const read = (path: string) => readFileSync(join(SRC, path), "utf8");
const profile = read("app/(app)/(tabs)/profile/index.tsx");
const post = read("components/post-card.tsx");
const sheet = read("app/(app)/vault-item/[id].tsx");
const publish = read("app/(app)/post-item/new.tsx");
const party = read("components/purchase-party.tsx");
const shelf = read("components/friend-shelf-grid.tsx");

describe("la marque d'un achat vérifié", () => {
  it("Mes achats : la marque pour un achat vérifié, les mots pour un achat signalé, rien pour une pièce ajoutée à la main", () => {
    expect(profile).toContain("recyclingKey={item.id} verified={item.verified} />");
    expect(profile).toMatch(/\{item\.reported && !item\.verified \? \(\s*<Text style=\{styles\.pstate\}[\s\S]{0,160}?\{t\.profile\.reportedShort\}\s*<\/Text>\s*\) : null\}/);
    // Lue avec le nom de la pièce, marque ou mots.
    expect(profile).toContain('accessibilityLabel={[item.title, markOf(item)].filter(Boolean).join(", ")}');
  });

  it("les achats d'un ami (case et feuille), la publication, la fiche, « Mes achats » à publier et la fête", () => {
    expect(shelf.match(/verified=\{entry\.kind === "vault" && entry\.item\.verified === true\}/g)).toHaveLength(2);
    expect(post).toContain('const isVerified = (post: Post): boolean => post.type !== "wish" && post.vaultItem?.verified === true;');
    expect(post).toContain("recyclingKey={post.id} verified={isVerified(post)} />");
    expect(post).toContain("{isVerified(post) ? <VerifiedMark /> : null}");
    expect(post).toContain("{verified && photos.length > 1 && !tryon ? <VerifiedMark /> : null}");
    expect(sheet).toContain("verified={shown.verified}");
    expect(publish).toContain("{item.verified ? <VerifiedMark /> : null}");
    // Sous la soie, qui la découvre avec la photo.
    expect(party.indexOf("{verified ? <VerifiedMark /> : null}")).toBeLessThan(party.indexOf("<Animated.View style={[styles.silk"));
    expect(party).toContain("verified={party.verified}");
  });

  it("jamais pour un achat signalé : aucune marque ne regarde autre chose que « vérifié »", () => {
    const files = (readdirSync(SRC, { recursive: true }) as string[]).filter((file) => file.endsWith(".tsx"));
    const marked = files.filter((file) => read(file).includes("<VerifiedMark />"));
    expect(marked.map((file) => file.split("\\").join("/")).sort()).toEqual([
      "app/(app)/post-item/new.tsx",
      "components/hero-photo.tsx",
      "components/piece-tile.tsx",
      "components/post-card.tsx",
      "components/purchase-party.tsx",
    ]);
    for (const file of marked) expect(read(file), file).not.toMatch(/reported[^\n]*<VerifiedMark/);
    for (const file of files) expect(read(file), file).not.toMatch(/verified=\{[^}]*reported/);
  });

  it("VoiceOver : la marque se tait, la case dit « Achat vérifié » ; rien de plus pour une pièce ajoutée à la main", () => {
    expect(read("components/verified-mark.tsx")).toContain('accessibilityElementsHidden importantForAccessibility="no-hide-descendants"');
    const item = { id: "p1", title: "Mocassins à franges", category: "shoes" as const, imageUrl: null, imageHdUrl: null };
    expect(shelfCellLabel({ kind: "vault", item: { ...item, verified: true } })).toMatch(/^Mocassins à franges, .+, Achat vérifié$/);
    expect(shelfCellLabel({ kind: "vault", item: { ...item, verified: false } })).not.toContain("Achat vérifié");
  });

  it("un seul réglage choisit le dessin (A : ivoire, par défaut) ; les mêmes couleurs le jour et la nuit, et la coche s'y lit", () => {
    expect(VERIFIED_MARK).toBe("ivoire");
    expect(lightPalette.signeFonce).toBe(darkPalette.signeFonce);
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((part) => (part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const contrast = (a: string, b: string) => {
      const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
      return (light! + 0.05) / (dark! + 0.05);
    };
    for (const palette of [lightPalette, darkPalette]) {
      expect(contrast(palette.surSigne, palette.avisIvoire)).toBeGreaterThan(4.3);
      expect(contrast(palette.avisIvoire, palette.signeFonce)).toBeGreaterThan(4.3);
    }
  });
});
