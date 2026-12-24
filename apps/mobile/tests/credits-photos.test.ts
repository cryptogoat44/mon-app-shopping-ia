import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { en } from "../src/i18n/en";
import { fr } from "../src/i18n/fr";
import { PHOTO_CREDITS, PHOTO_LICENSE_URL } from "../src/lib/photo-credits";

// Les photos de l'accueil sont sous licence CC BY 2.0 : l'app doit nommer chaque auteur. Une photo sans crédit ne passe pas.
const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("Crédits des photos de l'accueil", () => {
  it("une ligne de crédit par photo du mur, sans oubli", () => {
    const photos = readdirSync(join(root, "assets/images/mur")).filter((name) => name.endsWith(".webp"));
    expect(PHOTO_CREDITS).toHaveLength(photos.length);
    expect(new Set(PHOTO_CREDITS.map((credit) => credit.piece)).size).toBe(photos.length);
    expect(new Set(PHOTO_CREDITS.map((credit) => credit.url)).size).toBe(photos.length);
  });

  it("chaque crédit nomme son auteur et mène à la photo d'origine, et la licence à son texte", () => {
    for (const { author, url } of PHOTO_CREDITS) {
      expect(author.trim()).not.toBe("");
      expect(url).toMatch(/^https:\/\/www\.flickr\.com\/photos\/[^/]+\/\d+$/);
    }
    expect(PHOTO_LICENSE_URL).toBe("https://creativecommons.org/licenses/by/2.0/");
  });

  it("chaque pièce a son nom en français et en anglais, et les retouches sont dites", () => {
    for (const words of [fr.photoCredits, en.photoCredits]) {
      for (const { piece } of PHOTO_CREDITS) expect(words.pieces[piece]).toBeTruthy();
      expect(words.license).toContain("CC BY 2.0");
    }
    expect(fr.photoCredits.note).toContain("recadrées et passées en noir et blanc");
    expect(en.photoCredits.note).toContain("cropped and turned black and white");
  });

  it("la ligne est dans les Réglages, avec les documents", () => {
    const settings = read("src/app/(app)/settings.tsx");
    const documents = settings.slice(settings.indexOf("label={t.settings.documents}"), settings.indexOf("label={t.contact.settingsSection}"));
    expect(documents).toContain("<PhotoCreditsSetting />");
  });
});
