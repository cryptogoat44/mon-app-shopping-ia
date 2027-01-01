import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  AUTO_RETRIES_PER_HOUR,
  PLAYER_GUIDE_AFTER_MS,
  PLAYER_GUIDE_GRACE_MS,
  PLAYER_LIMITED_DELAY_MS,
  PLAYER_OFFLINE_DELAY_MS,
  PLAYER_PAGE_REOPENINGS,
  PLAYER_RETRY_DELAYS_MS,
  createRetryBudget,
  guideDelay,
  retryDelay,
  worthReopening,
} from "../src/lib/player-patience";
import { ApiError } from "../src/lib/api-error";
import { embedFailureReason } from "../src/lib/player-decision";
import { PLAYER_TIMINGS } from "../src/lib/player-state";
import { en } from "../src/i18n/en";
import { fr } from "../src/i18n/fr";

// Retour du fondateur sur le build 15 (29 décembre 2026) : « quand on tape réessayer, la plupart du temps ça refonctionne.
// Donc essaie de me trouver la raison et fais en sorte que toutes les vidéos sans limite puissent être exploitées ».
// Sa demande du 30 décembre 2026 au soir remplace les deux relances en moins de 3 secondes suivies du bouton
// « Réessayer », que ce fichier tenait jusque-là : « Je veux pas que Instagram, qu'on propose, réessayer au lieu de bloquer.
// Je veux que nous, automatiquement, on réessaye tout seul, sans que l'utilisateur le voit. »

const read = (path: string) => readFileSync(join(__dirname, "..", "src", path), "utf8");
const gate = read("components/official-gate.tsx");
const hook = read("lib/use-player-patience.ts");
const middle = () => 0.5;

describe("les attentes : elles s'allongent, avec un peu de hasard, sans rafale", () => {
  it("0,8 s, 2, 4, 8, 15, 30, puis une minute ; ± 20 %", () => {
    expect(PLAYER_RETRY_DELAYS_MS.map((_, index) => retryDelay({ failures: index + 1 }, middle))).toEqual([800, 2_000, 4_000, 8_000, 15_000, 30_000, 60_000]);
    expect(retryDelay({ failures: 50 }, middle)).toBe(60_000);
    expect(retryDelay({ failures: 1 }, () => 0)).toBe(640);
    expect(retryDelay({ failures: 1 }, () => 1)).toBe(960);
  });

  it("nos limites (429) : le délai donné par le serveur, jamais plus tôt ; sans délai, cinq minutes", () => {
    for (const random of [() => 0, middle, () => 1]) {
      expect(retryDelay({ failures: 1, limited: true, retryAfterSeconds: 2_520 }, random)).toBeGreaterThanOrEqual(2_520_000);
      expect(retryDelay({ failures: 1, limited: true, retryAfterSeconds: null }, random)).toBeGreaterThanOrEqual(PLAYER_LIMITED_DELAY_MS);
    }
    // Le réseau revenu ou l'app rouverte ne devancent pas ce délai.
    expect(hook).toContain("if (!rest.limited || Date.now() >= rest.until) go();");
  });

  it("sans réseau : l'essai repart au retour du réseau ou dans l'app, au plus tard après 30 s, et ne compte pas", () => {
    expect(retryDelay({ failures: 1, offline: true }, middle)).toBe(PLAYER_OFFLINE_DELAY_MS);
    expect(hook).toContain("const stopRecovered = connectivity.onRecovered(early);");
    expect(hook).toContain('if (next === "active") early();');
    expect(hook).toContain('if (connectivity.state() !== "offline") {');
  });

  it("jamais plus de la moitié de nos limites par membre et par heure (serveur), toutes vidéos confondues", () => {
    const limits = readFileSync(join(__dirname, "..", "..", "backend", "src", "lib", "rateLimits.ts"), "utf8");
    const max = (name: string) => Number(new RegExp(`${name}: \\{ max: (\\d+), windowMs: HOUR \\}`).exec(limits)?.[1]);
    expect(AUTO_RETRIES_PER_HOUR.lookup).toBeLessThanOrEqual(max("videoLookup") / 2);
    expect(AUTO_RETRIES_PER_HOUR.shortLink).toBeLessThanOrEqual(max("videoShortLink") / 2);
    expect(AUTO_RETRIES_PER_HOUR.embed).toBeLessThanOrEqual(Math.min(max("videoEmbed"), max("videoEmbedFetch")) / 2);

    const budget = createRetryBudget({ lookup: 2, shortLink: 1, embed: 1, page: 1, look: 1 });
    expect(budget.waitMs("lookup", 0)).toBe(0);
    budget.take("lookup", 0);
    budget.take("lookup", 1_000);
    // L'heure est pleine : la place se libère quand le plus ancien a une heure.
    expect(budget.waitMs("lookup", 2_000)).toBe(3_598_000);
    expect(budget.waitMs("lookup", 3_600_000)).toBe(0);
    expect(budget.waitMs("embed", 2_000)).toBe(0);
  });

  it("une heure de panne complète reste sous le plafond : une simulation des attentes et du compte", () => {
    const budget = createRetryBudget();
    let now = 0;
    let failures = 1;
    let sent = 0;
    while (now < 3_600_000) {
      now += retryDelay({ failures }, middle);
      now += budget.waitMs("embed", now);
      if (now >= 3_600_000) break;
      budget.take("embed", now);
      sent += 1;
      failures += 1;
    }
    expect(sent).toBe(AUTO_RETRIES_PER_HOUR.embed);
  });
});

describe("la capture proposée pendant que les essais continuent", () => {
  it("après 15 s : un peu plus que l'attente déjà validée d'un lecteur muet, le temps de cinq essais", () => {
    expect(PLAYER_GUIDE_AFTER_MS).toBeGreaterThan(PLAYER_TIMINGS.noAnswerMs);
    expect(PLAYER_RETRY_DELAYS_MS.slice(0, 4).reduce((sum, ms) => sum + ms, 0)).toBeLessThan(PLAYER_GUIDE_AFTER_MS);
    expect(guideDelay({ sinceMs: 0, now: 1_000, failures: 1 })).toBe(14_000);
    expect(guideDelay({ sinceMs: 0, now: 40_000, failures: 2 })).toBe(0);
    // Un premier échec tardif (appel pendu) : le temps d'un nouvel essai d'abord, sans guide qui passe en un éclair.
    expect(guideDelay({ sinceMs: 0, now: 40_000, failures: 1 })).toBe(PLAYER_GUIDE_GRACE_MS);
  });

  it("nos limites : tout de suite si l'attente annoncée est longue, après 15 s sinon", () => {
    expect(guideDelay({ sinceMs: 0, now: 500, failures: 1, limited: true, waitMs: 120_000 })).toBe(0);
    expect(guideDelay({ sinceMs: 0, now: 500, failures: 1, limited: true, waitMs: 5_000 })).toBe(14_500);
  });

  it("le guide est posé par-dessus le lecteur qui se prépare, sans jamais le remonter, et s'en va dès qu'il est prêt", () => {
    expect(gate).toContain('<View style={styles.guide} testID="guide-en-attendant">');
    expect(gate.match(/onReady=\{onReady\}/g)).toHaveLength(2);
    expect(gate).toMatch(/const onReady = useCallback\(\s*\(raw: boolean\) => \{\s*if \(!raw\) opened\.current = true;[^}]*\}[^}]*\}[^}]*settled\(\);/);
    expect(gate).toContain("collapsable={false}");
    expect(read("components/official-spot.tsx")).toContain("const settled = revealed || hook.notice !== null;");
    // Refusé : le bouton « Réessayer », sur cet écran comme dans le lecteur.
    expect(gate).not.toContain("t.videoLink.retry");
    expect(read("components/official-spot.tsx")).not.toContain("t.videoLink.retry");
  });

  it("le membre a commencé autre chose (capture, app de la vidéo, pièces, autre écran) : plus d'essai, rien ne prend sa place", () => {
    expect(gate).toContain("usePlayerPatience({ paused: !focused || elsewhere !== null || occupied, onAttempt })");
    expect(gate).toContain("const heldBack = guideShown && elsewhere !== null;");
    expect(gate).toContain('setElsewhere("choosing");');
    // Il renonce à choisir une photo : les essais reprennent. Il préfère la vidéo : un bouton la lui rend.
    expect(gate).toContain('if (picked.kind !== "picked") return setElsewhere((current) => (current === "choosing" ? null : current));');
    expect(gate).toContain("label={t.player.gate.play} onPress={playHere}");
  });

  it("textes FR et EN : la vidéo s'ouvrira toute seule ; jamais « Réessayez », jamais « tu »", () => {
    for (const texts of [fr.videoLink, en.videoLink]) {
      const all = [texts.leadWaiting, texts.leadWaitingPost, texts.leadWaitingLimited(42), texts.leadWaitingLimited(null), texts.leadWaitingLimitedPost(3), texts.leadWaitingLimitedPost(null)];
      for (const text of all) {
        expect(text).toMatch(/toute seule|by itself/);
        expect(text).not.toMatch(/[Rr]éessay|[Tt]ry again|\btu\b/);
      }
      expect(texts.leadWaitingLimited(42)).toContain("42");
      expect(texts.leadWaitingLimitedPost(3)).toContain("3");
    }
  });
});

describe("un vrai refus de notre serveur est dit tout de suite, sans essai", () => {
  it("seules les pannes passagères repartent : serveur muet, plateforme muette, nos limites", () => {
    expect(gate).toContain('if (reason === "embed_busy" || reason === "embed_limited") return failed(reason, "embed", error);');
    // 1er janvier 2027 : un refus de Meta n'en est plus un à lui seul (tests/instagram-verdict.test.ts).
    expect(gate).toContain("{ ...current, html, readings: igRefused(current.readings, driven) } : { kind: \"fallback\", reason }");
    expect(gate).toContain('if (!absent && (reason === "embed_busy" || error instanceof NoSessionError)) return failed("server_unknown", "lookup");');
    // Build 16 : une page sans la vidéo, ou de connexion, est passagère aussi ; jamais un refus.
    expect(gate).toContain("if (SILENT_PAGE.includes(reason)) return pageSilent();");
    expect(gate).toContain('const SILENT_PAGE: readonly FallbackReason[] = ["no_answer", "embed_busy", "webview_error"];');
  });

  // Relecture du build 17 : ces deux pannes finissaient sur « ne peut pas être lue ici », sans autre essai.
  it("une session que l'appareil n'a pas pu renouveler, faute de réseau, n'est pas un refus : redemandé", () => {
    expect(gate).toContain('if (error instanceof NoSessionError) return failed("embed_busy", "embed");');
    // 1er janvier 2027 : un 401 est redemandé aussi (session finie : l'espace connecté se ferme de lui-même). Un compte
    // suspendu (403) reste dit tout de suite.
    expect(embedFailureReason(new ApiError(401, { error: "unauthorized", message: "" }))).toBe("embed_busy");
    expect(embedFailureReason(new ApiError(403, { error: "suspended", message: "" }))).toBe("embed_unavailable");
  });

  it("la page d'Instagram arrêtée par iOS repart une fois aussitôt, puis comme une panne passagère", () => {
    const crash = gate.slice(gate.indexOf("onCrash={(from) => {"), gate.indexOf("onShot={onShot}", gate.indexOf("onCrash={(from) => {")));
    expect(crash).toContain('if (stage.mount >= 1) return toFallback("webview_error");');
    expect(crash).toContain("resumePlayer(from);");
    expect(gate).toContain("{ ...current, mount: current.mount + 1, resume }");
    expect(crash).not.toContain('kind: "fallback"');
  });

  it("un appel pendu est abandonné et redemandé", () => {
    expect(gate).toContain("withTimeout(PLAYER_ATTEMPT_TIMEOUT_MS, (signal) => lookupVideoLink(url, signal))");
    expect(gate).toContain("withTimeout(PLAYER_ATTEMPT_TIMEOUT_MS, (signal) => fetchInstagramEmbed(igCanonical, signal))");
  });
});

describe("la page d'Instagram arrivée sans la vidéo est rouverte, sous le même voile", () => {
  it("permis : vidéo pas trouvée, mise en page trop lente, page sans vidéo ; refusé : la page dit elle-même que la vidéo ne se lit pas ici", () => {
    expect((["not_found", "no_answer", "not_adopted", "not_primed", "no_video"] as const).every(worthReopening)).toBe(true);
    expect((["not_playable", "script_off", "lost", null] as const).some(worthReopening)).toBe(false);
  });

  it("deux fois au plus (une seule avant le 30 décembre 2026), puis la carte ; une page vide sans réseau ne compte pas", () => {
    const spot = read("components/official-spot.tsx");
    expect(PLAYER_PAGE_REOPENINGS).toBe(2);
    expect(gate).toContain("key={`${stage.mount}-${stage.reopened}`}");
    expect(gate).toContain("onReopen={stage.silent >= PLAYER_PAGE_REOPENINGS ? undefined : pageSilent}");
    expect(gate).toContain('pageFailedOffline.current = connectivity.state() === "offline";');
    expect(gate).toContain("playWhenReady={stage.playNow && (resume === null || resume.play)}");
    expect(spot).toContain("const reopening = onReopen !== undefined && driver.card && worthReopening(driver.cardReason);");
    const effect = spot.slice(spot.indexOf("if (reopening) {"), spot.indexOf("}, [reopening, reopen,"));
    expect(effect).toContain('if (driver.cardReason === "no_video") fallback("embed_busy");');
    expect(effect).toContain('else if (driver.cardReason === "no_answer") fallback("no_answer");');
    expect(read("lib/use-instagram-player.ts")).toContain("}, PLAYER_TIMINGS.noAnswerMs)");
    expect(spot).toContain("driver={veiled ? { ...driver, ...page.current, card: false, revealed: false, layersShown: true } : driver}");
    // 1er janvier 2027 : le voile reste baissé tant que la porte cherche encore, même après la dernière réouverture : sinon la
    // page vide était prise pour une vidéo prête (onReady), et les essais comme le guide repartaient de zéro, sans fin.
    expect(spot).toContain('const veiled = reopening || lost || (driver.card && (driver.cardReason === "no_video" || driver.cardReason === "no_answer" || driver.cardReason === "not_playable"));');
  });

  it("un lien court TikTok resté muet, ou nos limites : redemandé tout seul (avant : « Réessayer »)", () => {
    expect(gate).toContain('return failed(response.linkIssue === "unreachable" ? "embed_busy" : "embed_limited", "shortLink");');
  });
});
