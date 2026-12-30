import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MembershipStatus, TryonStatus } from "@monapp/shared-types";
import { TRYON_LIVE_CONSENT_TEXT_VERSION } from "../src/i18n/tryon-live-fr";

// Vidéo et miroir de l'essayage : ce que le serveur propose, ce que la cabine montre, et la lecture stricte du statut.
vi.mock("../src/lib/api", () => ({ authorizedFetch: vi.fn() }));

const consent = { required: true, version: TRYON_LIVE_CONSENT_TEXT_VERSION };
const video = { available: true, limit: 30, remaining: 12, consent };
const live = { available: true, limit: 1800, remaining: 1300, consent };
const TODAY = { enabled: true, ageGate: "adult", consent: { required: false, version: "2026-12-v2" }, remaining: { free: 4, bonus: 0, nextReset: "2027-01-14T00:00:00.000Z" } } as const;

let modes: typeof import("../src/lib/tryon-modes");
let status: typeof import("../src/lib/tryon-status");
let read: typeof import("../src/lib/tryon-read");
beforeEach(async () => {
  vi.resetModules();
  modes = await import("../src/lib/tryon-modes");
  status = await import("../src/lib/tryon-status");
  read = await import("../src/lib/tryon-read");
});

describe("statut : lecture stricte", () => {
  it("un serveur d'aujourd'hui n'envoie ni vidéo ni miroir : le statut reste exactement celui d'avant", () => {
    expect(read.readTryonStatus(TODAY)).toEqual(TODAY);
    expect(Object.keys(read.readTryonStatus(TODAY))).toEqual(["enabled", "ageGate", "consent", "remaining"]);
  });

  it("vidéo et miroir relus champ par champ ; un seul illisible n'emporte ni l'autre, ni la photo", () => {
    expect(read.readTryonStatus({ ...TODAY, video, live })).toEqual({ ...TODAY, video, live });
    for (const bad of [null, "oui", {}, { ...video, available: "true" }, { ...video, limit: -1 }, { ...video, remaining: 1.5 }, { ...video, consent: { required: true } }])
      expect(read.readTryonStatus({ ...TODAY, video: bad, live })).toEqual({ ...TODAY, live });
    expect(read.readTryonStatus({ enabled: false, video, live })).toEqual({ enabled: false });
  });

  it("l'état partagé prévient quand la vidéo ou le miroir change, et seulement alors", () => {
    const heard: TryonStatus[] = [];
    status.onTryonStatus((next) => heard.push(next));
    status.setTryonStatus({ ...TODAY, video, live });
    status.setTryonStatus({ ...TODAY, video: { ...video, consent: { ...consent } }, live: { ...live } });
    expect(heard).toHaveLength(1);
    for (const next of [{ video, live: { ...live, remaining: 1299 } }, { video: { ...video, available: false }, live }, { video }, { video: { ...video, consent: { ...consent, required: false } } }]) {
      const before = heard.length;
      status.setTryonStatus({ ...TODAY, ...next });
      expect(heard).toHaveLength(before + 1);
    }
  });
});

describe("« Essayer » : la cabine, ou la feuille du premier essayage d'abord", () => {
  const asked = { ...TODAY, consent: { required: true, version: "2026-12-v2" } } as const;

  it("la photo seule : comme avant, l'accord d'abord, et l'app installée n'est pas regardée", () => {
    const present = vi.fn(() => true);
    expect([modes.opensOnCabin(TODAY, present), modes.opensOnCabin(asked, present), modes.opensOnCabin({ enabled: false }, present)]).toEqual([true, false, false]);
    expect(present).not.toHaveBeenCalled();
  });

  it("vidéo ou miroir proposés : sans l'accord de la photo, la cabine s'ouvre ; jamais sans l'âge", () => {
    expect(modes.opensOnCabin({ ...asked, live }, () => true)).toBe(true);
    expect(modes.opensOnCabin({ ...asked, consent: { required: true, version: "plus-recente" }, video }, () => true)).toBe(true);
    // Proposés, mais inconnus de l'app installée : la photo seule.
    expect(modes.opensOnCabin({ ...asked, video, live }, () => false)).toBe(false);
    for (const ageGate of ["unknown", "minor"] as const) expect(modes.opensOnCabin({ ...asked, ageGate, video, live }, () => true)).toBe(false);
  });

  it("la photo le demande alors à son premier geste, et la vidéo ni le miroir n'en ont besoin", () => {
    const cabin = readFileSync(join(__dirname, "../src/components/tryon-cabin.tsx"), "utf8");
    expect(cabin).toContain("if (choosing.current || !userId || asksAccess()) return;");
    // Adapté le 30 décembre 2026 (avocat) : la case obligatoire passe avant l'accord, dans l'app comme sur le site.
    expect(cabin).toContain("if (running.current || !photo || !attested || asksAccess()) return;");
    expect(cabin).toContain("disabled={!attested}");
    // Une autre photo : la case est à recocher.
    expect(cabin).toMatch(/setPhoto\(chosen\.photo\);\s*setAttested\(false\);/);
    // La photo seule : rien de plus qu'avant, le serveur garde le dernier mot.
    expect(cabin).toContain('if (row === null || stepForStatus(status).step === "photo") return false;');
  });
});

describe("les modes proposés", () => {
  it("rien de plus proposé par le serveur : la photo seule, et l'app installée n'est même pas regardée", () => {
    const present = vi.fn(() => true);
    expect(modes.offeredModes({ enabled: false }, present)).toEqual(["photo"]);
    expect(modes.offeredModes(TODAY, present)).toEqual(["photo"]);
    expect(present).not.toHaveBeenCalled();
  });

  it("il faut le serveur ET l'app ; pas dans la formule : montré quand même (une invitation)", () => {
    const on: TryonStatus = { ...TODAY, video: { ...video, available: false, limit: 0, remaining: 0 }, live };
    expect(modes.offeredModes(on, () => true)).toEqual(["photo", "video", "miroir"]);
    expect(modes.offeredModes(on, (mode) => mode === "video")).toEqual(["photo", "video"]);
    expect(modes.offeredModes(on, () => false)).toEqual(["photo"]);
    const present = vi.fn(() => true);
    modes.offeredModes({ ...TODAY, live }, present);
    expect(present.mock.calls).toEqual([["miroir"]]);
  });

  it("ce que le mode montre d'abord", () => {
    expect(modes.modeAccess({ ...video, available: false, limit: 0, remaining: 0 })).toBe("not_included");
    expect(modes.modeAccess({ ...video, remaining: 0 })).toBe("none_left");
    expect(modes.modeAccess(video)).toBe("consent");
    expect(modes.modeAccess({ ...video, consent: { required: true, version: "2027-05-v9" } })).toBe("update");
    expect(modes.modeAccess({ ...video, consent: { ...consent, required: false } })).toBe("ready");
  });

  it("le dernier mode choisi revient, pour ce compte, s'il est encore proposé", () => {
    const all = ["photo", "video", "miroir"] as const;
    expect(modes.modeToOpen(all, "a")).toBe("photo");
    modes.rememberMode("a", "miroir");
    expect(modes.modeToOpen(all, "a")).toBe("miroir");
    expect(modes.modeToOpen(["photo", "video"], "a")).toBe("photo");
    expect(modes.modeToOpen(all, "b")).toBe("photo");
    expect(modes.modeToOpen(all, "a", "video")).toBe("video");
  });
});

describe("l'état suit une réponse du serveur", () => {
  // Adapté le 30 décembre 2026 : les textes de l'avocat ne sont pas les mêmes pour la vidéo et pour le miroir ; l'accord de l'un
  // n'ouvre donc jamais l'autre.
  it("un accord par mode : l'un ne vaut pas pour l'autre ; rien sans eux", () => {
    status.setTryonStatus({ ...TODAY, video, live });
    expect(modes.liveConsent(status.tryonStatus(), "miroir")).toEqual(consent);
    modes.applyLiveConsent("miroir", { ...consent, required: false });
    expect(status.tryonStatus()).toMatchObject({ video: { consent: { required: true } }, live: { consent: { required: false } }, consent: { version: "2026-12-v2" } });
    modes.applyLiveConsent("video", { ...consent, required: false });
    expect(status.tryonStatus()).toMatchObject({ video: { consent: { required: false } }, live: { consent: { required: false } } });
    status.setTryonStatus(TODAY);
    modes.applyLiveConsent("video", { ...consent, required: false });
    expect(status.tryonStatus()).toEqual(TODAY);
    expect(modes.liveConsent(TODAY, "video")).toBeNull();
  });

  it("ce qui reste, dans la bonne unité, jamais sous zéro", () => {
    status.setTryonStatus({ ...TODAY, video, live });
    modes.applyRemaining("miroir", 1187.6);
    modes.applyRemaining("video", -2);
    expect(status.tryonStatus()).toMatchObject({ video: { remaining: 0, limit: 30 }, live: { remaining: 1187, limit: 1800 } });
  });
});

describe("« Voir les formules » : seulement si une formule en vente en donne plus", () => {
  const offer = (formula: "video" | "miroir", videos: number, liveMinutes: number) => ({ formula, productId: `essai.${formula}`, photos: 100, videos, liveMinutes, fairUseSearches: 500 });
  const member = (formula: MembershipStatus["formula"], offers: ReturnType<typeof offer>[]) => ({ formula, offers }) as unknown as MembershipStatus;
  const both = [offer("video", 30, 0), offer("miroir", 50, 30)];

  it("selon la formule du membre et le mode", () => {
    const none = { ...video, available: false, limit: 0, remaining: 0 };
    expect(modes.higherFormulaGives("video", none, member("gratuit", both))).toBe(true);
    expect(modes.higherFormulaGives("miroir", none, member("gratuit", both))).toBe(true);
    expect(modes.higherFormulaGives("video", { ...video, remaining: 0 }, member("video", both))).toBe(true);
    expect(modes.higherFormulaGives("video", { ...video, limit: 50, remaining: 0 }, member("miroir", both))).toBe(false);
    expect(modes.higherFormulaGives("miroir", { ...live, remaining: 0 }, member("miroir", both))).toBe(false);
  });

  it("formules inconnues, ou aucune en vente : jamais un bouton qui ne mène nulle part", () => {
    expect(modes.higherFormulaGives("video", { ...video, available: false, limit: 0 }, null)).toBe(false);
    expect(modes.higherFormulaGives("video", { ...video, available: false, limit: 0 }, member("gratuit", []))).toBe(false);
  });
});
