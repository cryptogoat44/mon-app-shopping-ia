import { beforeEach, describe, expect, it, vi } from "vitest";

// Mission « liens vidéo », règle 1b : le code d'intégration officiel
// d'Instagram, seul appel du serveur vers Meta. Tout est simulé : aucun appel
// réel. Vérifié ici : un seul hôte interrogé, la miniature jamais lue, le
// cache de 24 h, la limite horaire, le silence après « trop de demandes ».
// Retour du fondateur sur le build 15 (29 décembre 2026 : « quand on tape
// réessayer, la plupart du temps ça refonctionne ») : une panne ou une limite
// ne ferme plus le lecteur, le serveur écrit lui-même le code d'intégration.
// Revue de sécurité : le pseudo d'un lien n'entre jamais dans la mémoire
// partagée, la limite par membre ne compte que les demandes qui partent vers
// Meta, et les réponses « indisponible » ont leur propre petite mémoire.
vi.mock("../src/lib/safeFetch.js", () => ({ safeFetch: vi.fn() }));

import type { VideoLink } from "@monapp/shared-types";
import { safeFetch } from "../src/lib/safeFetch.js";
import {
  INSTAGRAM_EMBED_CACHE_SIZE,
  INSTAGRAM_EMBED_COOLDOWN_MS,
  INSTAGRAM_EMBED_HOURLY_BUDGET,
  INSTAGRAM_EMBED_MISSING_CACHE_SIZE,
  handleInEmbed,
  instagramEmbed,
  instagramEmbedCalls,
  resetInstagramEmbed,
  standardEmbed,
} from "../src/lib/instagramEmbed.js";

const safeFetchMock = vi.mocked(safeFetch);
const HOUR = 60 * 60 * 1000;

const reel = (code = "C8abcDEF123", handle: string | null = null): VideoLink => ({
  platform: "instagram",
  videoKey: code,
  canonicalUrl: `https://www.instagram.com/reel/${code}/`,
  creatorHandle: handle,
});
const HTML = '<blockquote class="instagram-media" data-instgrm-permalink="https://www.instagram.com/reel/C8abcDEF123/"><a href="https://www.instagram.com/reel/C8abcDEF123/">Une publication partagée par Mode Paris (@Mode.Paris)</a></blockquote>';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  resetInstagramEmbed();
  safeFetchMock.mockReset();
});

describe("instagramEmbed : le code d'intégration officiel, et lui seul", () => {
  it("un seul appel, vers graph.facebook.com seulement, sans jeton, avec l'adresse publique de la vidéo", async () => {
    safeFetchMock.mockResolvedValueOnce(json({ html: HTML, thumbnail_url: "https://scontent.cdninstagram.example/miniature.jpg", author_name: "Mode Paris" }));
    const embed = await instagramEmbed(reel());
    expect(embed).toEqual({ ok: true, html: HTML, creatorHandle: "mode.paris", standard: null });
    expect(safeFetchMock).toHaveBeenCalledOnce();
    const [url, options] = safeFetchMock.mock.calls[0]!;
    expect(url).toBe("https://graph.facebook.com/v25.0/instagram_oembed?url=https%3A%2F%2Fwww.instagram.com%2Freel%2FC8abcDEF123%2F&omitscript=true");
    expect(url).not.toContain("access_token");
    expect(options.allowedHosts).toEqual(["graph.facebook.com"]);
  });

  it("l'adresse de la miniature jointe par Meta n'est ni rendue ni gardée", async () => {
    safeFetchMock.mockResolvedValueOnce(json({ html: HTML, thumbnail_url: "https://scontent.cdninstagram.example/miniature.jpg" }));
    const first = await instagramEmbed(reel());
    const second = await instagramEmbed(reel());
    expect(JSON.stringify([first, second])).not.toContain("miniature");
    expect(Object.keys(first)).toEqual(["ok", "html", "creatorHandle", "standard"]);
  });

  it("le pseudo : celui écrit par Meta dans le code, sinon celui du lien de la personne qui demande, sinon aucun", async () => {
    safeFetchMock.mockResolvedValueOnce(json({ html: HTML }));
    expect(((await instagramEmbed(reel("AAAAAAAAAAA", "boutique_x"))) as { creatorHandle: string | null }).creatorHandle).toBe("mode.paris");
    safeFetchMock.mockResolvedValueOnce(json({ html: '<blockquote class="instagram-media">Sans pseudo</blockquote>' }));
    expect(((await instagramEmbed(reel("BBBBBBBBBBB", "boutique_x"))) as { creatorHandle: string | null }).creatorHandle).toBe("boutique_x");
    expect(((await instagramEmbed(reel("BBBBBBBBBBB"))) as { creatorHandle: string | null }).creatorHandle).toBeNull();
    expect(handleInEmbed("<blockquote class=\"instagram-media\">Publication (@Mode.Paris)</blockquote>")).toBe("mode.paris");
    expect(handleInEmbed("<blockquote class=\"instagram-media\">Sans pseudo</blockquote>")).toBeNull();
  });

  it("revue de sécurité : le pseudo glissé dans un lien fabriqué n'est jamais servi aux autres membres (cache partagé)", async () => {
    safeFetchMock.mockResolvedValue(json({ html: '<blockquote class="instagram-media">Une publication partagée par Vrai (@vrai.createur)</blockquote>' }));
    const attacker = await instagramEmbed(reel("C8abcDEF123", "arnaque.promo"));
    const victim = await instagramEmbed(reel("C8abcDEF123"));
    const other = await instagramEmbed(reel("C8abcDEF123", "autre.lien"));
    expect(safeFetchMock).toHaveBeenCalledTimes(1);
    expect([attacker, victim, other].map((embed) => (embed as { creatorHandle: string | null }).creatorHandle)).toEqual(["vrai.createur", "vrai.createur", "vrai.createur"]);

    // Sans pseudo dans le code de Meta : chacun ne reçoit que celui de SON lien.
    resetInstagramEmbed();
    safeFetchMock.mockResolvedValue(json({ html: '<blockquote class="instagram-media">Sans pseudo</blockquote>' }));
    expect(((await instagramEmbed(reel("C8abcDEF123", "arnaque.promo"))) as { creatorHandle: string | null }).creatorHandle).toBe("arnaque.promo");
    expect(((await instagramEmbed(reel("C8abcDEF123"))) as { creatorHandle: string | null }).creatorHandle).toBeNull();
    expect(((await instagramEmbed(reel("C8abcDEF123", "vrai.createur"))) as { creatorHandle: string | null }).creatorHandle).toBe("vrai.createur");
  });

  it("le pseudo retenu est la DERNIÈRE occurrence « (@…) » (celle que Meta écrit), pas celle glissée dans le nom affiché", () => {
    expect(handleInEmbed('<blockquote class="instagram-media"><p>Promo (@arnaque.promo) !</p><a>A post shared by Vrai (@Vrai.Createur)</a></blockquote>')).toBe("vrai.createur");
  });

  it("une publication TikTok n'est jamais demandée à Meta", async () => {
    expect(await instagramEmbed({ platform: "tiktok", videoKey: "7412345678901234567", canonicalUrl: "https://www.tiktok.com/@/video/7412345678901234567", creatorHandle: null })).toEqual({ ok: false, issue: "unavailable" });
    expect(safeFetchMock).not.toHaveBeenCalled();
  });
});

describe("cache de 24 h par vidéo", () => {
  it("la même vidéo n'est demandée qu'une fois en 24 h, puis redemandée", async () => {
    safeFetchMock.mockImplementation(async () => json({ html: HTML }));
    let now = 10 * HOUR;
    const clock = () => now;
    await instagramEmbed(reel(), clock);
    await instagramEmbed(reel(), clock);
    now += 23 * HOUR;
    await instagramEmbed(reel(), clock);
    expect(safeFetchMock).toHaveBeenCalledTimes(1);
    now += HOUR + 1;
    await instagramEmbed(reel(), clock);
    expect(safeFetchMock).toHaveBeenCalledTimes(2);
  });

  it("deux demandes de la même vidéo en même temps : un seul appel", async () => {
    safeFetchMock.mockImplementation(async () => json({ html: HTML }));
    const answers = await Promise.all([1, 2, 3].map(() => instagramEmbed(reel())));
    expect(answers.every((answer) => answer.ok)).toBe(true);
    expect(safeFetchMock).toHaveBeenCalledTimes(1);
  });

  it("privée, supprimée ou non intégrable (code 100 ou 24, ou 404) : « unavailable », gardé 1 h ; réponse de Meta inattendue : le code écrit ici", async () => {
    let now = 0;
    const clock = () => now;
    safeFetchMock.mockImplementation(async () => json({ error: { message: "Unsupported get request", code: 100 } }, 400));
    expect(await instagramEmbed(reel(), clock)).toEqual({ ok: false, issue: "unavailable" });
    await instagramEmbed(reel(), clock);
    expect(safeFetchMock).toHaveBeenCalledTimes(1);
    now += HOUR + 1;
    await instagramEmbed(reel(), clock);
    expect(safeFetchMock).toHaveBeenCalledTimes(2);

    for (const body of [{}, { html: "" }, { html: "<script>alert(1)</script>" }, { html: 42 }, { html: `<blockquote class="instagram-media">${"x".repeat(40_000)}</blockquote>` }]) {
      resetInstagramEmbed();
      safeFetchMock.mockImplementation(async () => json(body));
      // Avant le 29 décembre 2026 : « unavailable ». Une forme inattendue ne dit rien de la publication : le lecteur s'ouvre,
      // et jamais avec ce que Meta a rendu.
      expect(await instagramEmbed(reel()), JSON.stringify(body).slice(0, 40)).toEqual({ ok: true, html: standardEmbed(reel()), creatorHandle: null, standard: "unreachable" });
    }
    for (const refusal of [json({ error: { code: 24 } }, 400), json({ error: { code: 803 } }, 404), new Response("introuvable", { status: 404 })]) {
      resetInstagramEmbed();
      safeFetchMock.mockImplementation(async () => refusal);
      expect(await instagramEmbed(reel())).toEqual({ ok: false, issue: "unavailable" });
    }
  });

  it("Meta muet ou en panne : le lecteur s'ouvre quand même (code écrit ici), jamais gardé : la prochaine ouverture redemande", async () => {
    const standard = { ok: true, html: standardEmbed(reel()), creatorHandle: "boutique_x", standard: "unreachable" };
    // Pas de réponse, panne, et les erreurs passagères de Meta (codes 1 et 2, ou « is_transient »), même en statut 400.
    const failures = [new Error("délai dépassé"), json({}, 503), json({ error: { code: 1 } }, 400), json({ error: { code: 2 } }, 400), json({ error: { code: 100, is_transient: true } }, 400), json({ error: { code: 10, type: "OAuthException" } }, 403), new Response("<html>", { status: 403 })];
    for (const failure of failures) {
      if (failure instanceof Error) safeFetchMock.mockRejectedValueOnce(failure);
      else safeFetchMock.mockResolvedValueOnce(failure);
      expect(await instagramEmbed(reel("C8abcDEF123", "boutique_x"))).toEqual(standard);
    }
    safeFetchMock.mockResolvedValueOnce(json({ html: HTML }));
    expect(await instagramEmbed(reel())).toEqual({ ok: true, html: HTML, creatorHandle: "mode.paris", standard: null });
    expect(safeFetchMock).toHaveBeenCalledTimes(failures.length + 1);
  });

  it("le code écrit ici : la forme de celui de Meta, avec la seule adresse publique ; refusé : toute autre adresse", () => {
    const html = standardEmbed(reel())!;
    expect(html).toMatch(/^<blockquote class="instagram-media" data-instgrm-captioned data-instgrm-permalink="https:\/\/www\.instagram\.com\/reel\/C8abcDEF123\/\?utm_source=ig_embed&amp;utm_campaign=loading" data-instgrm-version="14" /);
    expect(html).toMatch(/<\/blockquote>$/);
    expect(html).not.toMatch(/<script|<iframe|\son\w+=|thumbnail|access_token/i);
    expect(html.match(/https?:\/\/[^/"?]+/g)).toEqual(["https://www.instagram.com", "https://www.instagram.com"]);
    for (const canonicalUrl of ['https://www.instagram.com/reel/C8abc"><script>/', "https://www.instagram.com.exemple.fr/reel/C8abcDEF123/", "http://www.instagram.com/reel/C8abcDEF123/", "https://www.instagram.com/stories/C8abcDEF123/"])
      expect(standardEmbed({ ...reel(), canonicalUrl }), canonicalUrl).toBeNull();
  });

  it(`le cache ne dépasse jamais ${INSTAGRAM_EMBED_CACHE_SIZE} vidéos`, async () => {
    safeFetchMock.mockImplementation(async () => json({ html: HTML }));
    let now = 0;
    // Étalé dans le temps pour rester sous la limite horaire.
    for (let index = 0; index < INSTAGRAM_EMBED_CACHE_SIZE + 5; index++) {
      now += 5_000;
      await instagramEmbed(reel(`CODE${String(index).padStart(7, "0")}`), () => now);
    }
    const before = safeFetchMock.mock.calls.length;
    now += 5_000;
    await instagramEmbed(reel("CODE0000000"), () => now);
    await instagramEmbed(reel(`CODE${String(INSTAGRAM_EMBED_CACHE_SIZE + 4).padStart(7, "0")}`), () => now);
    expect(safeFetchMock.mock.calls.length - before).toBe(1);
  });
});

describe("revue de sécurité : codes inventés et limite par membre", () => {
  it("beforeFetch n'est appelée que pour une demande qui part vraiment vers Meta ; refusée : aucun appel, et le code écrit ici", async () => {
    safeFetchMock.mockImplementation(async () => json({ html: HTML }));
    const beforeFetch = vi.fn(() => true);
    await instagramEmbed(reel(), Date.now, { beforeFetch });
    await instagramEmbed(reel(), Date.now, { beforeFetch });
    expect(beforeFetch).toHaveBeenCalledTimes(1);
    expect(await instagramEmbed(reel("NOUVEAU0001"), Date.now, { beforeFetch: () => false })).toEqual({ ok: true, html: standardEmbed(reel("NOUVEAU0001")), creatorHandle: null, standard: "member_limit" });
    expect(safeFetchMock).toHaveBeenCalledTimes(1);
    expect(instagramEmbedCalls()).toBe(1);
    // Réponse « indisponible » gardée : servie sans recompter le membre.
    safeFetchMock.mockResolvedValueOnce(json({ error: { code: 100 } }, 400));
    await instagramEmbed(reel("INCONNU0001"), Date.now, { beforeFetch });
    expect(await instagramEmbed(reel("INCONNU0001"), Date.now, { beforeFetch })).toEqual({ ok: false, issue: "unavailable" });
    expect(beforeFetch).toHaveBeenCalledTimes(2);
  });

  it(`les codes inventés (« indisponible ») ont leur propre mémoire de ${INSTAGRAM_EMBED_MISSING_CACHE_SIZE} places : ils ne chassent jamais un vrai code`, async () => {
    let now = 0;
    const clock = () => now;
    safeFetchMock.mockResolvedValueOnce(json({ html: HTML }));
    expect((await instagramEmbed(reel(), clock)).ok).toBe(true);
    safeFetchMock.mockImplementation(async () => json({ error: { code: 100 } }, 400));
    for (let index = 0; index < INSTAGRAM_EMBED_MISSING_CACHE_SIZE + 100; index++) {
      now += 1_000;
      expect(await instagramEmbed(reel(`FAUX${String(index).padStart(7, "0")}`), clock)).toEqual({ ok: false, issue: "unavailable" });
    }
    const before = safeFetchMock.mock.calls.length;
    // Le vrai code est toujours servi par la mémoire, sans appel.
    expect(await instagramEmbed(reel(), clock)).toEqual({ ok: true, html: HTML, creatorHandle: "mode.paris", standard: null });
    // Le plus récent des codes inventés est encore gardé ; le premier est sorti de la petite mémoire.
    await instagramEmbed(reel(`FAUX${String(INSTAGRAM_EMBED_MISSING_CACHE_SIZE + 99).padStart(7, "0")}`), clock);
    expect(safeFetchMock.mock.calls.length).toBe(before);
    await instagramEmbed(reel("FAUX0000000"), clock);
    expect(safeFetchMock.mock.calls.length).toBe(before + 1);
  });
});

describe("limite de Meta : 1 000 demandes par heure sans jeton", () => {
  it(`le serveur s'arrête de lui-même à ${INSTAGRAM_EMBED_HOURLY_BUDGET} demandes dans l'heure : sans appel, le code écrit ici ; l'heure passée, il reprend`, async () => {
    safeFetchMock.mockImplementation(async () => json({ html: HTML }));
    let now = 0;
    const clock = () => now;
    for (let index = 0; index < INSTAGRAM_EMBED_HOURLY_BUDGET; index++) {
      expect((await instagramEmbed(reel(`VIDEO${String(index).padStart(6, "0")}`), clock)).ok).toBe(true);
    }
    expect(instagramEmbedCalls(now)).toBe(INSTAGRAM_EMBED_HOURLY_BUDGET);
    expect(await instagramEmbed(reel("UNEDEPLUS00"), clock)).toEqual({ ok: true, html: standardEmbed(reel("UNEDEPLUS00")), creatorHandle: null, standard: "limit" });
    expect(safeFetchMock).toHaveBeenCalledTimes(INSTAGRAM_EMBED_HOURLY_BUDGET);
    // Une vidéo déjà en mémoire reste servie pendant la limite.
    expect((await instagramEmbed(reel("VIDEO000000"), clock)).ok).toBe(true);
    now += HOUR + 1;
    expect((await instagramEmbed(reel("UNEDEPLUS00"), clock)).ok).toBe(true);
  });

  it("Meta répond « trop de demandes » (statut 429, ou code d'erreur 4, 17, 32, 613) : le code écrit ici, et 10 minutes de silence vers Meta", async () => {
    for (const refusal of [json({}, 429), json({ error: { code: 4 } }, 400), json({ error: { code: 17 } }, 400), json({ error: { code: 32 } }, 403), json({ error: { code: 613 } }, 400)]) {
      resetInstagramEmbed();
      safeFetchMock.mockReset();
      safeFetchMock.mockResolvedValueOnce(refusal);
      let now = 0;
      const clock = () => now;
      expect(await instagramEmbed(reel(), clock)).toMatchObject({ ok: true, html: standardEmbed(reel()), standard: "limit" });
      // Pendant le silence : aucune demande, pour aucune vidéo ; le lecteur s'ouvre quand même.
      expect(await instagramEmbed(reel("AUTREVIDEO1"), clock)).toMatchObject({ ok: true, html: standardEmbed(reel("AUTREVIDEO1")), standard: "limit" });
      expect(safeFetchMock).toHaveBeenCalledTimes(1);
      now += INSTAGRAM_EMBED_COOLDOWN_MS + 1;
      safeFetchMock.mockResolvedValueOnce(json({ html: HTML }));
      expect(await instagramEmbed(reel(), clock)).toMatchObject({ ok: true, html: HTML, standard: null });
    }
  });
});

describe("build 11 : le journal dit ce que Meta a répondu, sans l'adresse ni le message", () => {
  // Essai du fondateur du 15 décembre 2026 : sans le statut ni le code de Meta, impossible de distinguer nos limites,
  // celles de Meta et un vrai refus.
  it("statut HTTP, code, sous-code et type d'erreur de Meta ; une fois par demande partie, jamais pour la mémoire", async () => {
    const onMetaFailure = vi.fn();
    safeFetchMock.mockResolvedValueOnce(
      json({ error: { message: "Invalid URL https://www.instagram.com/reel/C8abcDEF123/ for user", type: "OAuthException", code: 100, error_subcode: 2207026, fbtrace_id: "Abc" } }, 400)
    );
    expect(await instagramEmbed(reel(), Date.now, { onMetaFailure })).toEqual({ ok: false, issue: "unavailable" });
    expect(onMetaFailure).toHaveBeenCalledOnce();
    expect(onMetaFailure).toHaveBeenCalledWith({ issue: "unavailable", metaStatus: 400, metaCode: 100, metaSubcode: 2207026, metaType: "OAuthException", failure: "error", networkError: null });
    // Ni l'adresse de la vidéo, ni le message de Meta (qui peut la contenir) : rien qui désigne une publication ou un membre.
    expect(JSON.stringify(onMetaFailure.mock.calls)).not.toMatch(/instagram\.com|C8abcDEF123|Invalid URL|graph\.facebook/);
    // La réponse gardée une heure : servie sans demande, donc sans nouvelle ligne au journal.
    await instagramEmbed(reel(), Date.now, { onMetaFailure });
    expect(onMetaFailure).toHaveBeenCalledOnce();
  });

  it("limite de Meta, panne, réseau coupé, réponse illisible ou sans code : chaque cas a sa ligne", async () => {
    const cases: Array<[Response | Error, Record<string, unknown>]> = [
      [json({ error: { code: 4, type: "OAuthException" } }, 400), { issue: "limit", metaStatus: 400, metaCode: 4, failure: "error" }],
      [json({}, 429), { issue: "limit", metaStatus: 429, metaCode: null, failure: "error" }],
      [json({}, 503), { issue: "unreachable", metaStatus: 503, failure: "error" }],
      [new Response("<html>panne</html>", { status: 200 }), { issue: "unreachable", metaStatus: 200, failure: "json" }],
      [json({ html: "" }), { issue: "unreachable", metaStatus: 200, failure: "no_html" }],
      [Object.assign(new Error("délai dépassé pour https://graph.facebook.com/…?url=…"), { name: "TimeoutError" }), { issue: "unreachable", metaStatus: null, failure: "network", networkError: "TimeoutError" }],
    ];
    for (const [answer, expected] of cases) {
      resetInstagramEmbed();
      safeFetchMock.mockReset();
      if (answer instanceof Error) safeFetchMock.mockRejectedValueOnce(answer);
      else safeFetchMock.mockResolvedValueOnce(answer);
      const onMetaFailure = vi.fn();
      await instagramEmbed(reel(), Date.now, { onMetaFailure });
      expect(onMetaFailure, JSON.stringify(expected)).toHaveBeenCalledOnce();
      expect(onMetaFailure.mock.calls[0]![0]).toMatchObject(expected);
      expect(JSON.stringify(onMetaFailure.mock.calls)).not.toMatch(/https?:|graph\.facebook|délai/);
    }
  });

  it("un type d'erreur inattendu (long, avec des espaces ou une adresse) n'est jamais journalisé tel quel", async () => {
    const onMetaFailure = vi.fn();
    safeFetchMock.mockResolvedValueOnce(json({ error: { code: "100", type: "https://exemple.fr/?membre=alice", error_subcode: "x" } }, 400));
    await instagramEmbed(reel(), Date.now, { onMetaFailure });
    expect(onMetaFailure.mock.calls[0]![0]).toMatchObject({ metaStatus: 400, metaCode: null, metaSubcode: null, metaType: null });
  });

  it("une demande réussie n'écrit rien au journal", async () => {
    const onMetaFailure = vi.fn();
    safeFetchMock.mockResolvedValueOnce(json({ html: HTML }));
    expect((await instagramEmbed(reel(), Date.now, { onMetaFailure })).ok).toBe(true);
    expect(onMetaFailure).not.toHaveBeenCalled();
  });
});
