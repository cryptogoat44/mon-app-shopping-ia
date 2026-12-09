import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Les garde-fous de la lecture de la page d'intégration d'Instagram par le téléphone (lib/instagram-fetch.ts), dont
// se sert la pré-lecture des oui/non (lib/instagram-precheck.ts, tests/instagram-precheck.test.ts). Build 9 (lot
// « branchement ») : la lecture des ADRESSES DES MÉDIAS (fetchInstagramMedia, qui servait au téléchargement des builds
// 7-8) est retirée ; ses tests sont remplacés par l'absence ci-dessous.
import * as fetcher from "../src/lib/instagram-fetch";
import { INSTAGRAM_EMBED_MAX_BYTES, INSTAGRAM_EMBED_TIMEOUT_MS, INSTAGRAM_EMBED_USER_AGENT, instagramEmbedUrl } from "../src/lib/instagram-fetch";

describe("instagramEmbedUrl : l'adresse de la page d'intégration, depuis le lien normalisé", () => {
  it("permis : /reel/ et /tv/ → …/embed/ ; /p/ → …/embed/captioned/ (paramètres de suivi jetés, pseudo devant admis)", () => {
    expect(instagramEmbedUrl("https://www.instagram.com/reel/CodeExemple1/?igsh=abc")).toBe("https://www.instagram.com/reel/CodeExemple1/embed/");
    expect(instagramEmbedUrl("https://instagram.com/reels/CodeExemple1")).toBe("https://www.instagram.com/reel/CodeExemple1/embed/");
    expect(instagramEmbedUrl("https://www.instagram.com/tv/CodeExemple1/")).toBe("https://www.instagram.com/tv/CodeExemple1/embed/");
    expect(instagramEmbedUrl("https://www.instagram.com/p/CodeExemple1/?img_index=3")).toBe("https://www.instagram.com/p/CodeExemple1/embed/captioned/");
    expect(instagramEmbedUrl("https://www.instagram.com/compte.exemple/p/CodeExemple1/")).toBe("https://www.instagram.com/p/CodeExemple1/embed/captioned/");
  });

  it("refusé : profil, TikTok, autre site, texte vide", () => {
    expect(instagramEmbedUrl("https://www.instagram.com/compte.exemple/")).toBeNull();
    expect(instagramEmbedUrl("https://www.tiktok.com/@exemple/video/7554393000504266014")).toBeNull();
    expect(instagramEmbedUrl("https://exemple.example/p/CodeExemple1/")).toBeNull();
    expect(instagramEmbedUrl("")).toBeNull();
  });
});

describe("les garde-fous gardés ; plus aucune lecture d'adresse de média", () => {
  const source = readFileSync(join(__dirname, "../src/lib/instagram-fetch.ts"), "utf8");
  const code = source.replace(/\/\/.*$/gm, "");

  it("permis : un seul hôte, 8 s, 2 Mo, l'agent d'un Safari d'iPhone", () => {
    expect(INSTAGRAM_EMBED_TIMEOUT_MS).toBe(8_000);
    expect(INSTAGRAM_EMBED_MAX_BYTES).toBe(2 * 1024 * 1024);
    expect(INSTAGRAM_EMBED_USER_AGENT).toContain("iPhone");
    expect(fetcher.sameHost("https://www.instagram.com/reel/CodeExemple1/embed/")).toBe(true);
    expect(fetcher.sameHost("https://www.instagram.com.exemple.test/reel/")).toBe(false);
    expect(fetcher.sameHost("http://www.instagram.com/reel/")).toBe(false);
  });

  it("refusé : la lecture des adresses des médias (fetchInstagramMedia) et tout appel réseau dans ce fichier", () => {
    expect("fetchInstagramMedia" in fetcher).toBe(false);
    expect(code).not.toMatch(/fetch\(|instagram-media|RemoteMedia|video_url|display_url/);
  });

  it("ni journal, ni statistique, ni erreur remontée, ni stockage ; aucune vue web", () => {
    for (const forbidden of ["console.", "track(", "captureException", "Sentry", "AsyncStorage", "SecureStore", "WebView", "throw "]) {
      expect(code, forbidden).not.toContain(forbidden);
    }
  });
});
