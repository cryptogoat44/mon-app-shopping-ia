import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { en } from "../src/i18n/en";
import { fr } from "../src/i18n/fr";

// Build 10, décision du fondateur du 10 décembre 2026 (« 6. textes FR + EN ») et retour du build 9 (« textes « vidéo »
// seulement ») : sous une publication de photos (TikTok) ou une publication Instagram, l'écran dit « cette
// publication », jamais « cette vidéo ».

const MOBILE = join(__dirname, "..");
const read = (...parts: string[]) => readFileSync(join(MOBILE, ...parts), "utf8");

describe("textes : « cette publication » pour des photos", () => {
  it("français et anglais, sans le mot vidéo", () => {
    for (const texts of [fr, en]) {
      const post = [
        texts.videoLink.productsTitlePost,
        texts.videoLink.firstToSpotPost,
        texts.videoLink.fallbackTitlePost,
        texts.videoLink.heldPost,
        texts.videoLink.leadNotPlayablePost,
        texts.videoLink.leadRefusedPost,
        texts.player.openPost,
      ];
      for (const text of post) expect(text).not.toMatch(/vidéo|video/i);
    }
    expect(fr.videoLink.firstToSpotPost).toBe("Aucune pièce n'a encore été repérée dans cette publication : à vous de commencer.");
    expect(en.videoLink.productsTitlePost).toBe("Pieces already spotted in this post");
  });

  it("la liste des pièces et l'écran de secours les prennent pour des photos ou une publication Instagram", () => {
    const gate = read("src", "components", "official-gate.tsx");
    expect(gate).toContain('const post = playerKind === "photos";');
    expect(gate).toContain("showEmpty={Boolean(lookup.memoryAvailable && link)} post={post} />");
    expect(gate).toContain("<VideoFallback post={post} lead={fallbackLead(stage.reason, platformName, post)}");
    expect(read("src", "components", "video-products.tsx")).toContain("{post ? t.videoLink.productsTitlePost : t.videoLink.productsTitle}");
    const fallback = read("src", "components", "video-fallback.tsx");
    expect(fallback).toContain("title = post ? t.videoLink.fallbackTitlePost : t.videoLink.fallbackTitle,");
    expect(fallback).toContain("{post ? t.player.openPost : t.player.open}");
    expect(fallback).toContain("{post ? t.videoLink.heldPost : t.videoLink.held}");
  });
});
