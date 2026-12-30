import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { en } from "../src/i18n/en";
import { fr } from "../src/i18n/fr";
import { ApiError, parseRetryAfter } from "../src/lib/api-error";
import { embedFailureReason, retryAfterMinutes, retryOffered } from "../src/lib/player-decision";
import { sanitizeProps } from "../src/lib/analytics-events";

// Build 11, essai du fondateur du 15 décembre 2026 (« je n'ai plus du tout la possibilité de spotter… de la lire ») :
// après 8 ou 9 vidéos Instagram dans l'heure, notre serveur répondait 429 (10 demandes vers Meta par membre et par
// heure) et l'app disait « Cette vidéo ne peut pas être lue ici », sans « Réessayer ». Désormais : la limite relevée
// (serveur), et ce 429 dit tel quel, avec le délai (en-tête Retry-After) et « Réessayer » ; une réponse inconnue est
// passagère.

const MOBILE = join(__dirname, "..");
const read = (...parts: string[]) => readFileSync(join(MOBILE, ...parts), "utf8");
const plain = (text: string) => text.replace(/[  ]/g, " ");

describe("l'en-tête Retry-After", () => {
  it("un nombre de secondes ; une date HTTP (délai restant) ; absent, illisible, nul ou passé : null", () => {
    expect(parseRetryAfter("2520")).toBe(2520);
    expect(parseRetryAfter(" 60 ")).toBe(60);
    const now = Date.parse("2026-12-15T10:00:00Z");
    expect(parseRetryAfter("Tue, 15 Dec 2026 10:05:00 GMT", now)).toBe(300);
    for (const value of [null, undefined, "", "0", "-5", "bientôt", "Tue, 15 Dec 2026 09:00:00 GMT", "1e3"]) expect(parseRetryAfter(value, now), String(value)).toBeNull();
  });

  it("lu par authorizedFetch pour un 429 seulement, et gardé dans l'erreur", () => {
    const api = read("src", "lib", "api.ts");
    expect(api).toContain('const retryAfter = response.status === 429 ? parseRetryAfter(response.headers?.get?.("Retry-After")) : null;');
    // Build 11 (erreurs) : la réponse passe par memberErrorBody (lib/api-error.ts) : le code gardé, jamais de texte technique.
    expect(api).toContain("throw new ApiError(response.status, memberErrorBody(response.status, body), retryAfter);");
    expect(new ApiError(429, { error: "rate_limited", message: "x" }, 120).retryAfterSeconds).toBe(120);
    // Les erreurs construites ailleurs, sans délai, restent valables.
    expect(new ApiError(404, { error: "x", message: "x" }).retryAfterSeconds).toBeNull();
  });
});

describe("le 429 de nos limites : sa phrase, son délai, « Réessayer »", () => {
  const limited = new ApiError(429, { error: "rate_limited", message: "Trop de tentatives en peu de temps." }, 41 * 60 + 5);

  it("plus jamais « ne peut pas être lue ici » : la raison « embed_limited », passagère, avec N minutes", () => {
    expect(embedFailureReason(limited)).toBe("embed_limited");
    expect(retryOffered("embed_limited")).toBe(true);
    expect(retryAfterMinutes(limited)).toBe(42);
  });

  it("l'écran du lecteur officiel : la phrase avec le délai, et « Réessayer »", () => {
    const gate = read("src", "components", "official-gate.tsx");
    expect(gate).toContain("const waitMinutes = retryAfterMinutes(error);");
    expect(gate).toContain('reason === "embed_refused" ? { ...current, unplayable: "refused" } : { kind: "fallback", reason, waitMinutes }');
    expect(gate).toContain('if (reason === "embed_limited") return post ? t.videoLink.leadLimitedPost(waitMinutes) : t.videoLink.leadLimited(waitMinutes);');
    expect(gate).toContain('const TRANSIENT: readonly FallbackReason[] = ["server_unknown", "embed_busy", "no_answer", "embed_limited", "webview_error"];');
    expect(gate).toContain("{TRANSIENT.includes(stage.reason) ? (");
    // L'écran du build 6 (site, Android) : la même phrase, sans délai, jamais « Instagram ne répond pas ».
    const screen = read("src", "app", "(app)", "spot", "lecteur.tsx");
    const lead = screen.slice(screen.indexOf("function fallbackLead("), screen.indexOf("function TopBar("));
    expect(lead.indexOf('if (reason === "embed_limited") return t.videoLink.leadLimited(null);')).toBeGreaterThan(-1);
    expect(lead.indexOf('if (reason === "embed_limited")')).toBeLessThan(lead.indexOf("leadBusy("));
  });

  it("textes FR et EN, en « vous » : « Beaucoup de vidéos d'un coup. Réessayez dans N min », ou « quelques minutes »", () => {
    expect(plain(fr.videoLink.leadLimited(42))).toBe("Beaucoup de vidéos d'un coup. Réessayez dans 42 min, ou suivez ces trois gestes :");
    expect(fr.videoLink.leadLimited(42)).toContain("42 min");
    expect(fr.videoLink.leadLimited(null)).toBe("Beaucoup de vidéos d'un coup. Réessayez dans quelques minutes, ou suivez ces trois gestes :");
    expect(plain(fr.videoLink.leadLimitedPost(3))).toBe("Beaucoup de publications d'un coup. Réessayez dans 3 min, ou suivez ces trois gestes :");
    expect(plain(en.videoLink.leadLimited(42))).toBe("Too many videos at once. Try again in 42 min, or follow these three steps:");
    expect(en.videoLink.leadLimitedPost(null)).toBe("Too many posts at once. Try again in a few minutes, or follow these three steps:");
    for (const text of [fr.videoLink.leadLimited(5), fr.videoLink.leadLimitedPost(null)]) {
      expect(text).not.toMatch(/\btu\b|\bton\b|\bta\b|ne peut pas être lue/);
      expect(text).toMatch(/Réessayez/);
    }
  });

  it("statistiques : la nouvelle raison est acceptée, sans rien retirer", () => {
    expect(sanitizeProps("player_unavailable", { reason: "embed_limited" }).reason).toBe("embed_limited");
    for (const reason of ["embed_busy", "embed_unavailable", "embed_refused"]) expect(sanitizeProps("player_unavailable", { reason }).reason).toBe(reason);
  });
});

describe("une réponse inconnue est passagère", () => {
  it("statut inattendu : « Réessayer » ; refus connus (lien, session, lecteur coupé, mise à jour) : la phrase d'avant", () => {
    const api = (status: number) => new ApiError(status, { error: "x", message: "x" });
    expect(embedFailureReason(api(409))).toBe("embed_busy");
    expect(embedFailureReason(api(504))).toBe("embed_busy");
    expect(embedFailureReason(new SyntaxError("JSON Parse error"))).toBe("embed_busy");
    expect(embedFailureReason(api(404))).toBe("embed_unavailable");
    expect(embedFailureReason(api(426))).toBe("embed_unavailable");
  });
});
