import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { sanitizeProps } from "../src/lib/analytics-events";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

// Retours du build 5, lot « lecteur Instagram » (étape 1, « plus d'impasse ») :
// vidéo absente de la page d'Instagram repérée tout de suite ; image du moment
// ratée = on reste sur le lecteur (au deuxième échec de suite seulement, le
// guide) ; la vraie raison sur l'écran de secours, et « Réessayer » quand
// c'est passager. Tests qui lisent le source (style du projet), un cas permis
// et un cas refusé par règle.
const MOBILE = join(__dirname, "..");
const code = (path: string) =>
  readFileSync(join(MOBILE, path), "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
const screen = code("src/app/(app)/spot/lecteur.tsx");
/** Le morceau de `start` à `end`. Les deux repères doivent exister : sans la fin, on lirait jusqu'au bout du fichier. */
const between = (text: string, start: string, end: string) => {
  const from = text.indexOf(start);
  expect(from, start).toBeGreaterThanOrEqual(0);
  const to = text.indexOf(end, from + start.length);
  expect(to, end).toBeGreaterThanOrEqual(0);
  return text.slice(from, to);
};

describe("vidéo absente de la page d'Instagram (« no_video »)", () => {
  it("permis : pendant la recherche de la vidéo, l'écran de secours avec la vraie raison, sans carte ni attente", () => {
    const igError = between(screen, "function igError(", "function igNoVideo(");
    expect(igError).toContain('if (code === "no_video") return igNoVideo();');
    const noVideo = between(screen, "function igNoVideo() {", "function igToCard(");
    expect(noVideo).toContain('igModeRef.current !== "looking"');
    expect(noVideo).toContain("clearIgTimers();");
    expect(noVideo).toContain('track("player_ig_video", { result: "no_video", link_platform: platform });');
    expect(noVideo).toContain('fallback("embed_not_playable");');
    // Refusé : la carte figée (igToCard) pour une vidéo qui n'existe pas.
    expect(noVideo).not.toContain("igToCard(");
  });

  it("refusé : lien « /p/ » (souvent une photo) : jamais le guide « vidéo non lisible » ; permis : reel et tv l'ont", () => {
    const noVideo = between(screen, "function igNoVideo() {", "function igToCard(");
    const guard = 'if (linkRef.current?.canonicalUrl.includes("/p/")) return;';
    expect(noVideo).toContain(guard);
    expect(noVideo.indexOf(guard)).toBeLessThan(noVideo.indexOf('fallback("embed_not_playable");'));
    expect(noVideo.indexOf(guard)).toBeLessThan(noVideo.indexOf("clearIgTimers();"));
    // Le chemin du build 5 reste pour « /p/ » : 6 s, puis la carte figée.
    expect(screen).toContain('igTimers.current.push(setTimeout(() => igToCard("not_found"), PLAYER_TIMINGS.igFoundMs));');
    expect("https://www.instagram.com/reel/ABCDE/".includes("/p/")).toBe(false);
    expect("https://www.instagram.com/tv/ABCDE/".includes("/p/")).toBe(false);
  });

  it("refusé : après « found » ou une fois la vidéo adoptée, « no_video » ne fait rien (garde « looking ») ; le repli des 6 s reste", () => {
    expect(screen).toContain('igTimers.current.push(setTimeout(() => igToCard("not_found"), PLAYER_TIMINGS.igFoundMs));');
  });
});

describe("image du moment ratée : on reste sur le lecteur", () => {
  const spot = () => between(screen, "async function spotMoment() {", "function cancelMoment()");

  it("permis : premier échec avec nos commandes → en pause au même instant, avis et capture ; deuxième de suite → l'écran de secours", () => {
    const none = between(spot(), 'if (choice.source === "none") {', "const videoContext");
    const stay = between(none, "afterSpotFailure(", 'return fallback("snapshot_failed");');
    expect(stay).toContain("ourControls: ourControlsNow()");
    expect(stay).toContain("restoreAt(at);");
    expect(stay).toContain('setNotice("frame_failed");');
    expect(stay).toContain('track("player_moment", { action: "frame_failed", link_platform: platform });');
    expect(none.indexOf("spotFailures.current = failuresBefore + 1;")).toBeLessThan(none.indexOf("afterSpotFailure("));
    expect(none).toContain('return fallback("snapshot_failed");');
  });

  it("le compte repart à zéro après une image réussie et à chaque nouveau lecteur ; refusé : jamais remis à zéro par un flou", () => {
    expect(spot()).toContain("spotFailures.current = 0;");
    const blurry = between(spot(), 'if (choice.reason === "snapshot_blurry") {', "const failuresBefore");
    expect(blurry).not.toContain("spotFailures.current");
    expect(between(screen, "async function startPlayer(", "async function decide(")).toContain("spotFailures.current = 0;");
  });

  it("l'avis « frame_failed » a son texte et « Faire une capture à la place » dessous, comme le flou ; il s'efface au prochain geste", () => {
    expect(screen).toContain('if (kind === "frame_failed") return t.player.frameFailed;');
    expect(screen).toContain('const noticeWithCapture = (kind: Notice | null) => kind === "blurry" || kind === "frame_failed";');
    expect(between(screen, "function clearBlurry() {", "}")).toContain("noticeWithCapture(current)");
  });
});

describe("la vraie raison, et « Réessayer » seulement quand c'est passager", () => {
  it("permis : le code d'intégration refusé ou absent → la raison lue dans l'erreur ; refusé : une seule phrase pour tout", () => {
    const start = between(screen, "async function startPlayer(", "async function decide(");
    expect(start).toContain("fallback(embedFailureReason(error));");
    expect(start).not.toMatch(/catch \{\s*\n?\s*fallback\("embed_unavailable"\)/);
  });

  it("phrases : vidéo absente, refus de Meta, panne passagère (nom de la plateforme)", () => {
    const lead = between(screen, "function fallbackLead(", "function TopBar(");
    expect(lead).toContain('if (reason === "embed_not_playable") return t.videoLink.leadNotPlayable;');
    expect(lead).toContain('if (reason === "embed_refused") return t.videoLink.leadRefused;');
    expect(lead).toContain("if (retryOffered(reason) && platformName) return t.videoLink.leadBusy(platformName);");
  });

  it("« Réessayer » sous l'écran de secours seulement si retryOffered et la vidéo reconnue ; il redemande le lecteur et le mesure", () => {
    const branch = between(screen, '} else if (stage.kind === "fallback") {', '} else if (stage.kind === "web") {');
    expect(branch).toContain("{retryOffered(stage.reason) && lookup?.link ? (");
    expect(branch).toContain("onPress={retryPlayer}");
    // Fin du morceau : la ligne qui suit (playerToAuto est partie avec l'analyse d'un lien, build 9).
    const retry = between(screen, "function retryPlayer() {", "const back = () => router.back();");
    expect(retry).toContain('track("player_fallback", { platform, choice: "retry", link_platform: platform });');
    expect(retry).toContain("void decide(lookup);");
  });

  it("textes FR et EN présents, en « vous », jamais vides", () => {
    for (const dict of [fr, en]) {
      expect(dict.player.frameFailed.length).toBeGreaterThan(10);
      expect(dict.videoLink.leadNotPlayable).toContain("Instagram");
      expect(dict.videoLink.leadRefused).toContain("Instagram");
      expect(dict.videoLink.leadBusy("Instagram")).toContain("Instagram");
      expect(dict.videoLink.retry.length).toBeGreaterThan(3);
    }
    expect(fr.player.frameFailed).toBe("L'image de ce moment n'a pas pu être prise. Choisissez un autre moment.");
    expect(fr.videoLink.leadNotPlayable).toBe("Instagram ne permet pas de lire cette vidéo en dehors de son app. Trois gestes suffisent\u00a0:");
  });
});

describe("statistiques : valeurs ajoutées, jamais retirées", () => {
  it("permis : no_video, embed_not_playable, embed_refused, embed_busy, retry, frame_failed ; refusé : une valeur inconnue", () => {
    expect(sanitizeProps("player_ig_video", { result: "no_video", link_platform: "instagram" })).toEqual({ result: "no_video", link_platform: "instagram" });
    for (const value of ["adopted", "not_found", "not_adopted", "lost"]) expect(sanitizeProps("player_ig_video", { result: value }).result).toBe(value);
    for (const reason of ["embed_not_playable", "embed_refused", "embed_busy", "embed_unavailable", "snapshot_failed"]) {
      expect(sanitizeProps("player_unavailable", { reason }).reason, reason).toBe(reason);
    }
    expect(sanitizeProps("player_fallback", { choice: "retry" }).choice).toBe("retry");
    expect(sanitizeProps("player_moment", { action: "frame_failed" }).action).toBe("frame_failed");
    expect(sanitizeProps("player_ig_video", { result: "autre" }).result).toBeUndefined();
  });
});
