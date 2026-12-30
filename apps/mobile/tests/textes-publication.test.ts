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
        texts.videoLink.fallbackLead.notHerePost,
        texts.videoLink.fallbackLead.refusedPost,
        texts.videoLink.fallbackLead.uncheckedPost,
        texts.videoLink.fallbackLead.snapshot,
        texts.videoLink.leadBusy("TikTok"),
        texts.videoLink.leadLimitedPost(12),
        texts.videoLink.leadLimitedPost(null),
        texts.videoLink.leadWaitingPost,
        texts.videoLink.leadWaitingLimitedPost(12),
        texts.videoLink.leadWaitingLimitedPost(null),
        texts.player.openPost,
      ];
      for (const text of post) expect(text).not.toMatch(/vidéo|video/i);
    }
    // 26 décembre 2026 : vraies aussi quand quelqu'un a déjà spotté sans que ses pièces soient montrées (deux membres, ou
    // l'affichage dès le premier) : jamais « aucune pièce n'a été repérée », ni « soyez le premier ».
    expect(fr.videoLink.firstToSpot).toBe("Pas encore de pièce à montrer pour cette vidéo : à vous de spotter.");
    expect(fr.videoLink.firstToSpotPost).toBe("Pas encore de pièce à montrer pour cette publication : à vous de spotter.");
    expect(en.videoLink.firstToSpot).toBe("No pieces to show for this video yet: yours can be next.");
    expect(en.videoLink.firstToSpotPost).toBe("No pieces to show for this post yet: yours can be next.");
    expect(fr.videoLink.elsewhere.piecesEmpty).toBe("Pas encore de pièce à montrer pour cette vidéo.");
    expect(en.videoLink.elsewhere.piecesEmpty).toBe("No pieces to show for this video yet.");
    expect(en.videoLink.productsTitlePost).toBe("Pieces already spotted in this post");
  });

  it("la liste des pièces et l'écran de secours les prennent pour des photos ou une publication Instagram", () => {
    const gate = read("src", "components", "official-gate.tsx");
    expect(gate).toContain('const post = playerKind === "photos" ||');
    expect(gate).toContain("const showEmpty = Boolean(lookup?.memoryAvailable && link);");
    expect(gate).toContain("showEmpty={showEmpty} post={post} />");
    expect(gate).toContain("<NothingFound post={post} />");
    // 30 décembre 2026 : le guide sert aussi pendant que les essais continuent (waitingLead), avec la même règle.
    expect(gate).toContain("const guideProps = { post, onOpenVideo: openVideo,");
    expect(gate).toContain("<VideoFallback lead={fallbackLead(stage.reason, post)} {...guideProps} />");
    expect(gate).toContain("<VideoFallback post={post} lead={waitingLead(guide.reason, post, minutes)} {...rest} />");
    expect(read("src", "components", "video-products.tsx")).toContain("{post ? t.videoLink.productsTitlePost : t.videoLink.productsTitle}");
    const fallback = read("src", "components", "video-fallback.tsx");
    expect(fallback).toContain("title = post ? t.videoLink.fallbackTitlePost : t.videoLink.fallbackTitle,");
    expect(fallback).toContain("{post ? t.player.openPost : t.player.open}");
    expect(fallback).toContain("{post ? t.videoLink.heldPost : t.videoLink.held}");
  });

  it("relecture du build 10 : un lien « /video/ » qui se révèle être des photos dit aussi « cette publication »", () => {
    const gate = read("src", "components", "official-gate.tsx");
    expect(gate).toContain('const post = playerKind === "photos" || (shownKind?.url === canonicalUrl && shownKind.kind === "photos");');
    expect(gate).toMatch(/<OfficialSpot\s[\s\S]*?onKind=\{onKind\}[\s\S]*?\/>/);
    const spot = read("src", "components", "official-spot.tsx");
    expect(spot).toMatch(/useEffect\(\(\) => \{\s*onKindRef\.current\?\.\(tk\.kind\);\s*\}, \[tk\.kind\]\);/);
  });

  it("relecture du build 10 : la phrase sous le titre de l'écran de secours suit aussi, pour toutes les raisons", () => {
    const gate = read("src", "components", "official-gate.tsx");
    // 30 décembre 2026 : les pannes passagères (nos limites, plateforme muette) ont leurs propres phrases, waitingLead.
    const body = gate.slice(gate.indexOf("function waitingLead("), gate.indexOf("\n}\n", gate.indexOf("function fallbackLead(")));
    const returns = body.split("\n").filter((line) => line.includes("return "));
    // Build 11 : une phrase de plus, nos limites par membre (« Beaucoup de vidéos / publications d'un coup »), avec le délai.
    expect(returns.length).toBe(8);
    for (const line of returns) {
      // Seule la phrase sans le mot « vidéo » (l'image du moment) est commune.
      if (line.includes("fallbackLead.snapshot")) continue;
      expect(line, line).toMatch(/return post \? t\.videoLink\.[\w.]+Post(\(waitMinutes\))? : t\.videoLink\.[\w.]+(\(waitMinutes\))?;$/);
    }
  });
});
