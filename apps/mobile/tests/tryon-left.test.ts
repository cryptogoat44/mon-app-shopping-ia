import { afterEach, describe, expect, it, vi } from "vitest";
import type { MembershipStatus, TryonStatus } from "@monapp/shared-types";
import { setActiveLocale } from "../src/i18n";
import { clock, formatSeconds, leftOfText, leftText, noneLeftText, returnDay, spokenSeconds } from "../src/lib/tryon-left";

// Ce qu'il reste de vidéos et de miroir, écrit comme sur les croquis du 30 décembre 2026.
vi.mock("../src/lib/api", () => ({ authorizedFetch: vi.fn() }));

const N = "\u00a0";
const consent = { required: false, version: "v" };
const video = (remaining: number) => ({ available: true, limit: 30, remaining, consent });
const live = (remaining: number) => ({ available: true, limit: 1800, remaining, consent });
afterEach(() => setActiveLocale("fr"));

describe("durées", () => {
  it("« 21 min 40 s », jamais coupé en fin de ligne", () => {
    expect(formatSeconds(1300)).toBe(`21${N}min${N}40${N}s`);
    expect(formatSeconds(1800)).toBe(`30${N}min`);
    expect(formatSeconds(45)).toBe(`45${N}s`);
    expect(formatSeconds(0)).toBe(`0${N}s`);
    expect(formatSeconds(-3)).toBe(`0${N}s`);
    expect(formatSeconds(59.9)).toBe(`59${N}s`);
  });

  it("l'heure qui file, et ce que dit VoiceOver", () => {
    expect([clock(1300), clock(10), clock(60), clock(0), clock(5.4)]).toEqual(["21:40", "0:10", "1:00", "0:00", "0:05"]);
    expect(spokenSeconds(1300)).toBe("21 minutes et 40 secondes");
    expect(spokenSeconds(61)).toBe("1 minute et 1 seconde");
    expect(spokenSeconds(0)).toBe("0 seconde");
    setActiveLocale("en");
    expect(spokenSeconds(61)).toBe("1 minute and 1 second");
    expect(spokenSeconds(0)).toBe("0 seconds");
  });
});

describe("ce qui reste", () => {
  it("à droite de la pièce : l'accord du pluriel", () => {
    expect([leftText("video", video(24)), leftText("video", video(1)), leftText("video", video(0))]).toEqual(["24 restantes", "1 restante", "0 restante"]);
    expect(leftText("miroir", live(1300))).toBe(`21${N}min${N}40${N}s restantes`);
    expect(leftText("miroir", live(60))).toBe(`1${N}min restante`);
    expect(leftText("miroir", live(1))).toBe(`1${N}s restante`);
  });

  it("avec la limite", () => {
    expect(leftOfText("video", video(12))).toBe("12 vidéos sur 30");
    expect(leftOfText("miroir", live(1300))).toBe(`21${N}min${N}40${N}s sur 30${N}min`);
    setActiveLocale("en");
    expect(leftOfText("video", video(12))).toBe("12 of 30 videos");
  });

  it("plus rien : la date de retour du serveur, celle de la formule d'abord ; illisible : sans date", () => {
    const status: TryonStatus = { enabled: true, ageGate: "adult", consent, remaining: { free: 0, bonus: 0, nextReset: "2027-02-01T10:00:00.000Z" } };
    const member = { resetsOn: "2027-01-14" } as MembershipStatus;
    expect(returnDay(status, member, "fr")).toBe("14 janvier");
    expect(returnDay(status, null, "fr")).toBe("1er février");
    expect(returnDay({ enabled: false }, null, "fr")).toBeNull();
    expect(noneLeftText("video", video(0), "14 janvier")).toBe("Vos 30 vidéos reviennent le 14 janvier.");
    expect(noneLeftText("miroir", live(0), "14 janvier")).toBe(`Vos 30${N}min de miroir reviennent le 14 janvier.`);
    expect(noneLeftText("video", video(0), null)).toBe("Vous avez utilisé toutes vos vidéos.");
  });
});
