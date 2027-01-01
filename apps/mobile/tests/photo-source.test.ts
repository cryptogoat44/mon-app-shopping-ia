import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { photoKey, photoSource } from "../src/lib/photo-source";

const STORAGE = "https://spotto-dev.supabase.co/storage/v1/object";

describe("une photo de membre garde le même nom dans le téléphone quand son adresse signée change", () => {
  it("deux adresses signées de la même photo : le même nom, celui de l'adresse d'origine", () => {
    const first = photoSource(`${STORAGE}/sign/post-media/u1/photo.jpg?token=un`);
    const second = photoSource(`${STORAGE}/sign/post-media/u1/photo.jpg?token=deux`);
    expect(first).toEqual({ uri: `${STORAGE}/sign/post-media/u1/photo.jpg?token=un`, cacheKey: `${STORAGE}/public/post-media/u1/photo.jpg` });
    expect(second.cacheKey).toBe(first.cacheKey);
    expect(photoKey(`${STORAGE}/public/post-media/u1/photo.jpg`)).toBe(first.cacheKey);
  });

  it("deux photos : deux noms ; les achats et les pages look aussi", () => {
    expect(photoKey(`${STORAGE}/sign/post-media/u1/a.jpg?token=x`)).not.toBe(photoKey(`${STORAGE}/sign/post-media/u1/b.jpg?token=x`));
    expect(photoKey(`${STORAGE}/sign/vault-media/u1/a.jpg?token=x`)).toBe(`${STORAGE}/public/vault-media/u1/a.jpg`);
    // La photo masquée par la modération, montrée à son seul auteur : la même d'une lecture à l'autre.
    expect(photoKey(`${STORAGE}/sign/quarantaine/u1/a.jpg?token=x`)).toBe(photoKey(`${STORAGE}/sign/quarantaine/u1/a.jpg?token=y`));
    expect(photoKey(`${STORAGE}/sign/post-media/looks/a.jpg?token=x`)).toBe(`${STORAGE}/public/post-media/looks/a.jpg`);
  });

  it("toute autre image : telle quelle, sans nom à part", () => {
    for (const uri of [
      "https://cdn.marchand.test/robe.jpg?token=x",
      `${STORAGE}/public/avatars/u1/moi.jpg`,
      // Les images d'essayage ont leur propre chemin (lib/tryon-…) : jamais gardées sous un autre nom.
      `${STORAGE}/sign/tryon-results/u1/a.jpg?token=x`,
      "https://cdn.marchand.test/a/storage/v1/object/sign/post-media/x.jpg?token=x",
      "file:///photo.jpg",
    ]) {
      expect(photoSource(uri)).toEqual({ uri });
    }
  });
});

describe("les composants d'images gardent la photo quand son adresse se renouvelle", () => {
  const read = (path: string) => readFileSync(join(import.meta.dirname, "..", path), "utf8");

  it("chaque image du serveur passe par photoSource", () => {
    const spot = read("src/components/spot-image.tsx");
    expect(spot.match(/source=\{(?:uri \? )?photoSource\(/g)).toHaveLength(3);
    expect(spot).not.toContain("source={{ uri");
    const fade = read("src/components/fade-in-image.tsx");
    expect(fade).toContain("photoSource(source.uri)");
    expect(fade).toContain('if (typeof source === "string") return photoSource(source);');
  });

  it("une publication laissée ouverte redemande ses adresses au retour dans l'app", () => {
    expect(read("src/app/(app)/publication.tsx")).toContain("useResumeRefresh(() => void load());");
  });

  it("deux temps : la même photo sous une nouvelle adresse reste à l'écran ; seule celle qui avait échoué est redemandée", () => {
    const spot = read("src/components/spot-image.tsx");
    expect(spot).toContain("const key = `${photoKey(thumb)}\\n${photoKey(hd)}`;");
    expect(spot).toContain('{ ...from, address, hd: from.hd === "failed" ? "loading" : from.hd, thumbFailed: false }');
  });
});
