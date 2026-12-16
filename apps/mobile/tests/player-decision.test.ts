import { describe, expect, it } from "vitest";
import { ApiError } from "../src/lib/api-error";
import { afterPlayerFailure, afterSpotFailure, decidePlayer, embedFailureReason, openingPath, playerOffered, playerPossible, playerStaysOffered, retryAfterMinutes, retryOffered, type PlayerDecisionInput } from "../src/lib/player-decision";

// Mission « liens vidéo » : lecteur officiel ou écran de secours ? Option du
// build × interrupteur du serveur × module de l'instantané × accord ×
// plateforme. Le serveur ne peut que couper : jamais allumer un lecteur
// absent du build.
const ON = { tiktok: true, instagram: true };
const base: PlayerDecisionInput = {
  platform: "tiktok",
  os: "ios",
  build: { tiktokPlayer: true, instagramPlayer: true },
  server: ON,
  snapshotReady: true,
  consent: true,
};
const decide = (patch: Partial<PlayerDecisionInput>) => decidePlayer({ ...base, ...patch });

describe("lecteur ou écran de secours", () => {
  it("tout est allumé, accord donné : le lecteur", () => {
    expect(decide({})).toEqual({ kind: "player" });
    expect(decide({ platform: "instagram" })).toEqual({ kind: "player" });
  });

  it("accord jamais donné : on le demande ; refusé : écran de secours", () => {
    expect(decide({ consent: false })).toEqual({ kind: "consent" });
    expect(decide({ consent: "refused" })).toEqual({ kind: "fallback", reason: "consent_refused" });
  });

  it("option du build coupée pour cette plateforme : écran de secours, même serveur allumé et accord donné", () => {
    expect(decide({ build: { tiktokPlayer: false, instagramPlayer: true } })).toEqual({ kind: "fallback", reason: "build_off" });
    expect(decide({ build: { tiktokPlayer: false, instagramPlayer: true }, platform: "instagram" })).toEqual({ kind: "player" });
    expect(decide({ build: { tiktokPlayer: true, instagramPlayer: false }, platform: "instagram" })).toEqual({ kind: "fallback", reason: "build_off" });
  });

  it("le serveur ne peut jamais allumer une plateforme absente du build", () => {
    for (const build of [
      { tiktokPlayer: false, instagramPlayer: false },
      { tiktokPlayer: false, instagramPlayer: true },
    ]) {
      for (const consent of [true, false, "refused"] as const) {
        expect(decide({ build, server: ON, consent }).kind).toBe("fallback");
      }
    }
  });

  it("interrupteur du serveur coupé, ou inconnu (réponse perdue) : écran de secours ; l'autre plateforme reste ouverte", () => {
    expect(decide({ server: { tiktok: false, instagram: true } })).toEqual({ kind: "fallback", reason: "server_off" });
    expect(decide({ server: { tiktok: false, instagram: true }, platform: "instagram" })).toEqual({ kind: "player" });
    expect(decide({ server: null })).toEqual({ kind: "fallback", reason: "server_unknown" });
  });

  it("module de l'instantané absent de l'app installée : écran de secours (« Spotter ce moment » ne marcherait pas)", () => {
    expect(decide({ snapshotReady: false })).toEqual({ kind: "fallback", reason: "no_snapshot" });
  });

  it("site : jamais de lecteur ; Android : écran de secours", () => {
    expect(decide({ os: "web" })).toEqual({ kind: "web" });
    expect(decide({ os: "web", build: { tiktokPlayer: false, instagramPlayer: false } })).toEqual({ kind: "web" });
    expect(decide({ os: "android" })).toEqual({ kind: "fallback", reason: "not_ios" });
  });

  it("toutes les combinaisons : le lecteur seulement si build ET serveur ET module ET accord, sur iPhone", () => {
    for (const platform of ["tiktok", "instagram"] as const) {
      for (const buildOn of [true, false]) {
        for (const serverOn of [true, false, null]) {
          for (const snapshotReady of [true, false]) {
            for (const consent of [true, false, "refused"] as const) {
              const build = { tiktokPlayer: platform === "tiktok" ? buildOn : true, instagramPlayer: platform === "instagram" ? buildOn : true };
              const server = serverOn === null ? null : { ...ON, [platform]: serverOn };
              const decision = decide({ platform, build, server, snapshotReady, consent });
              const expected = buildOn && serverOn === true && snapshotReady && consent === true;
              expect(decision.kind === "player", JSON.stringify({ platform, buildOn, serverOn, snapshotReady, consent })).toBe(expected);
            }
          }
        }
      }
    }
  });
});

describe("bouton « Regarder la vidéo dans le lecteur » (lot « vidéo auto »)", () => {
  const { consent: _consent, ...offer } = base;
  it("proposé seulement si le lecteur peut s'ouvrir ; l'accord est demandé au toucher", () => {
    expect(playerOffered(offer)).toBe(true);
    expect(playerOffered({ ...offer, platform: "instagram" })).toBe(true);
  });

  it("interrupteur du serveur coupé, serveur inconnu, module de l'instantané absent, build coupé, site : pas de bouton", () => {
    expect(playerOffered({ ...offer, server: { tiktok: false, instagram: true } })).toBe(false);
    expect(playerOffered({ ...offer, server: null })).toBe(false);
    expect(playerOffered({ ...offer, snapshotReady: false })).toBe(false);
    expect(playerOffered({ ...offer, build: { tiktokPlayer: false, instagramPlayer: true } })).toBe(false);
    expect(playerOffered({ ...offer, os: "web" })).toBe(false);
    expect(playerOffered({ ...offer, os: "android" })).toBe(false);
  });
});

describe("lecteur possible dans ce build (sans le serveur ni l'accord)", () => {
  it("app iPhone et option allumée seulement", () => {
    expect(playerPossible("ios", { tiktokPlayer: true, instagramPlayer: false })).toBe(true);
    expect(playerPossible("ios", { tiktokPlayer: true, instagramPlayer: false }, "instagram")).toBe(false);
    expect(playerPossible("ios", { tiktokPlayer: false, instagramPlayer: false })).toBe(false);
    expect(playerPossible("web", { tiktokPlayer: true, instagramPlayer: true })).toBe(false);
  });
});

describe("la vidéo d'abord (retours du build 2) : premier écran d'un lien reconnu", () => {
  it("permis : app iPhone, lecteur possible, analyse allumée → l'accord puis le lecteur", () => {
    expect(openingPath({ os: "ios", offered: true, analysis: true })).toBe("decide");
    expect(openingPath({ os: "ios", offered: true, analysis: false })).toBe("decide");
  });

  it("refusé : jamais le lecteur d'abord sur le site, même si on prétend qu'il est proposé", () => {
    expect(openingPath({ os: "web", offered: true, analysis: true })).toBe("auto");
    expect(openingPath({ os: "web", offered: false, analysis: false })).toBe("decide");
  });

  it("lecteur impossible (coupé par le build ou le serveur) : comme avant, l'analyse si elle est allumée", () => {
    expect(openingPath({ os: "ios", offered: false, analysis: true })).toBe("auto");
    expect(openingPath({ os: "ios", offered: false, analysis: false })).toBe("decide");
  });

  it("interrupteur du serveur coupé (TIKTOK_PLAYER_ENABLED=false) : la recherche automatique revient, sans nouveau build", () => {
    const offered = playerOffered({ platform: "tiktok", os: "ios", build: { tiktokPlayer: true, instagramPlayer: true }, server: { tiktok: false, instagram: true }, snapshotReady: true });
    expect(openingPath({ os: "ios", offered, analysis: true })).toBe("auto");
  });
});

describe("après un lecteur en échec ou refusé (retours du build 2)", () => {
  it("permis : app, analyse allumée → la recherche automatique", () => {
    expect(afterPlayerFailure({ os: "ios", analysis: true })).toBe("ai");
  });

  it("refusé : analyse coupée, ou site → l'écran de secours, comme avant", () => {
    expect(afterPlayerFailure({ os: "ios", analysis: false })).toBe("screenshot");
    expect(afterPlayerFailure({ os: "web", analysis: true })).toBe("screenshot");
  });

  it("refusé : l'analyse de ce lien a déjà échoué → l'écran de secours, jamais l'échec d'avant réaffiché", () => {
    expect(afterPlayerFailure({ os: "ios", analysis: true, aiFailed: true })).toBe("screenshot");
  });

  it("permis : analyse pas encore en échec (ou version sans ce champ) → la recherche automatique", () => {
    expect(afterPlayerFailure({ os: "ios", analysis: true, aiFailed: false })).toBe("ai");
    expect(afterPlayerFailure({ os: "ios", analysis: true })).toBe("ai");
  });
});

describe("lecteur reproposé après un échec (retours du build 3, netteté)", () => {
  it("refusé : un lecteur en échec (instantané impossible, erreur, muet…) n'est pas reproposé", () => {
    for (const reason of ["snapshot_failed", "player_error", "no_answer", "webview_error", "embed_unavailable", "consent_refused"] as const) {
      expect(playerStaysOffered(reason)).toBe(false);
    }
  });

  it("permis : aucun échec, ou un instantané refusé pour flou (la mesure peut se tromper) → le lecteur reste proposé", () => {
    expect(playerStaysOffered(null)).toBe(true);
    expect(playerStaysOffered("snapshot_blurry")).toBe(true);
  });
});

describe("retours du build 5 : la vraie raison, et « Réessayer » seulement quand c'est passager", () => {
  const api = (status: number, error: string) => new ApiError(status, { error, message: "x" });

  it("404 « embed_unavailable » (Meta refuse) : définitif ; 404 « player_off » ou 422 : la phrase d'avant", () => {
    expect(embedFailureReason(api(404, "embed_unavailable"))).toBe("embed_refused");
    expect(embedFailureReason(api(404, "player_off"))).toBe("embed_unavailable");
    expect(embedFailureReason(api(422, "not_a_video"))).toBe("embed_unavailable");
    expect(embedFailureReason(api(400, "invalid_link"))).toBe("embed_unavailable");
  });

  it("build 11 : 429 (nos limites par membre) a sa raison, avec « Réessayer » ; plus jamais « ne peut pas être lue ici »", () => {
    expect(embedFailureReason(api(429, "rate_limited"))).toBe("embed_limited");
    expect(retryOffered(embedFailureReason(api(429, "rate_limited")))).toBe(true);
    expect(retryOffered("embed_limited")).toBe(true);
  });

  it("build 11 : « Réessayez dans N min », N lu dans Retry-After (minute du dessus, au moins 1) ; sans en-tête : null", () => {
    const limited = (seconds: number | null) => new ApiError(429, { error: "rate_limited", message: "x" }, seconds);
    expect(retryAfterMinutes(limited(1))).toBe(1);
    expect(retryAfterMinutes(limited(60))).toBe(1);
    expect(retryAfterMinutes(limited(61))).toBe(2);
    expect(retryAfterMinutes(limited(2_520))).toBe(42);
    expect(retryAfterMinutes(limited(3_600))).toBe(60);
    expect(retryAfterMinutes(limited(null))).toBeNull();
    expect(retryAfterMinutes(limited(0))).toBeNull();
    // Seulement pour un 429.
    expect(retryAfterMinutes(new ApiError(503, { error: "embed_busy", message: "x" }, 120))).toBeNull();
    expect(retryAfterMinutes(new TypeError("Network request failed"))).toBeNull();
  });

  it("build 11 : une réponse inconnue est passagère (« Réessayer ») ; seuls les refus connus gardent la phrase d'avant", () => {
    for (const status of [408, 409, 410, 413, 418, 0]) expect(embedFailureReason(api(status, "unknown")), String(status)).toBe("embed_busy");
    for (const status of [400, 401, 403, 404, 422, 426]) expect(embedFailureReason(api(status, "x")), String(status)).toBe("embed_unavailable");
  });

  it("503, 502 ou réseau coupé : passager", () => {
    expect(embedFailureReason(api(503, "embed_busy"))).toBe("embed_busy");
    expect(embedFailureReason(api(502, "unknown"))).toBe("embed_busy");
    expect(embedFailureReason(new TypeError("Network request failed"))).toBe("embed_busy");
  });

  it("refusé comme passager : annulation, pas de session", () => {
    const abort = new Error("aborted");
    abort.name = "AbortError";
    expect(embedFailureReason(abort)).toBe("embed_unavailable");
    expect(embedFailureReason(new Error("Aucune session active — impossible d'appeler le backend."))).toBe("embed_unavailable");
  });

  it("« Réessayer » : Instagram muet ou lecteur muet 12 s ; jamais un refus définitif ni un autre échec", () => {
    expect(retryOffered("embed_busy")).toBe(true);
    expect(retryOffered("no_answer")).toBe(true);
    for (const reason of ["embed_refused", "embed_not_playable", "embed_unavailable", "snapshot_failed", "webview_error", "consent_refused"] as const) expect(retryOffered(reason), reason).toBe(false);
  });

  it("image du moment ratée : avec nos commandes, le premier échec garde le lecteur, le deuxième de suite le quitte", () => {
    expect(afterSpotFailure({ ourControls: true, failuresBefore: 0 })).toBe("stay");
    expect(afterSpotFailure({ ourControls: true, failuresBefore: 1 })).toBe("leave");
    // Sans nos commandes (carte figée, commandes de TikTok) : comme avant, on quitte dès le premier échec.
    expect(afterSpotFailure({ ourControls: false, failuresBefore: 0 })).toBe("leave");
  });

  it("un lecteur refusé par Instagram n'est pas reproposé", () => {
    for (const reason of ["embed_refused", "embed_not_playable", "embed_busy"] as const) expect(playerStaysOffered(reason), reason).toBe(false);
  });
});
