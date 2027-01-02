import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Ménage d'avant le build 16 (logique-5) : à chaque ouverture, les accords du membre (GET /api/consents) étaient lus deux
// fois presque ensemble, par les statistiques (components/analytics-session.tsx) et par les avis (components/app-notices.tsx).
// Ces deux lectures partagent maintenant la demande EN COURS, jamais sa réponse ; partout ailleurs (Réglages, documents,
// précision par l'IA), l'app relit toujours la vraie valeur. `fetch` est simulé.
vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.exemple.test";
});
vi.mock("../src/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "jeton-factice" } } }) } } }));
vi.mock("../src/lib/analytics", () => ({ track: vi.fn(), setAnalyticsConsent: vi.fn() }));
vi.mock("../src/lib/image-file", () => ({ imageFileFromUri: vi.fn() }));

import { acceptConsents, fetchConsentStatus, fetchLaunchConsents, forgetLaunchConsents, recordAnalyticsChoice, recordNamedPieceChoice, recordPieceTrendsChoice } from "../src/lib/api";

const LOUISE = "compte-louise";
const CAMILLE = "compte-camille";
const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Le serveur : chaque lecture attend qu'on lui réponde ; les choix (POST) répondent tout de suite. */
let lectures: { repondre: (statuses: unknown) => void; echouer: () => void }[] = [];
beforeEach(() => {
  forgetLaunchConsents();
  lectures = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((_url: string, init?: RequestInit) => {
      if (init?.method === "POST") return Promise.resolve(new Response("{}", { status: 200 }));
      return new Promise<Response>((resolve, reject) => {
        lectures.push({
          repondre: (statuses) => resolve(new Response(JSON.stringify(statuses), { status: 200 })),
          echouer: () => reject(new Error("fetch failed: The Internet connection appears to be offline.")),
        });
      });
    })
  );
});

describe("les accords, lus une seule fois à l'ouverture", () => {
  it("deux lectures en même temps pour le même compte : une seule demande, la même réponse", async () => {
    const [un, deux] = [fetchLaunchConsents(LOUISE), fetchLaunchConsents(LOUISE)];
    await tick();
    expect(lectures).toHaveLength(1);
    lectures[0]!.repondre([{ type: "analytics" }]);
    expect(await un).toEqual([{ type: "analytics" }]);
    expect(await deux).toEqual([{ type: "analytics" }]);
  });

  it("la réponse n'est jamais gardée : l'une après l'autre, deux demandes ; en échec aussi", async () => {
    const un = fetchLaunchConsents(LOUISE);
    await tick();
    lectures[0]!.repondre([]);
    await un;
    const deux = fetchLaunchConsents(LOUISE);
    await tick();
    expect(lectures).toHaveLength(2);
    lectures[1]!.echouer();
    await expect(deux).rejects.toThrow("fetch failed");
    void fetchLaunchConsents(LOUISE);
    await tick();
    expect(lectures).toHaveLength(3);
  });

  it.each([
    ["accepter un document", () => acceptConsents(["terms"])],
    ["le choix des statistiques", () => recordAnalyticsChoice(false)],
    ["les pièces qui plaisent", () => recordPieceTrendsChoice(true)],
    ["la précision par l'IA", () => recordNamedPieceChoice(true)],
  ])("%s : une lecture partie avant ce choix n'est jamais reprise après", async (_choix, choisir) => {
    void fetchLaunchConsents(LOUISE);
    await tick();
    await choisir();
    void fetchLaunchConsents(LOUISE);
    await tick();
    expect(lectures).toHaveLength(2);
  });

  it("un autre compte, ou une déconnexion : jamais la lecture du compte d'avant ; sa réponse en retard ne touche pas la nouvelle", async () => {
    const louise = fetchLaunchConsents(LOUISE);
    const camille = fetchLaunchConsents(CAMILLE);
    await tick();
    expect(lectures).toHaveLength(2);
    lectures[0]!.repondre([{ type: "terms" }]);
    await louise;
    expect(fetchLaunchConsents(CAMILLE)).toBe(camille);
    forgetLaunchConsents();
    void fetchLaunchConsents(CAMILLE);
    await tick();
    expect(lectures).toHaveLength(3);
  });

  it("partout ailleurs, la lecture directe repart à chaque fois, même pendant celle du lancement", async () => {
    void fetchLaunchConsents(LOUISE);
    void fetchConsentStatus();
    void fetchConsentStatus();
    await tick();
    expect(lectures).toHaveLength(3);
  });

  it("branchement : les deux lectures du lancement, et elles seules ; oubliée au changement de compte", () => {
    for (const file of ["components/analytics-session.tsx", "components/app-notices.tsx"]) {
      expect(read(file), file).toContain("fetchLaunchConsents(userId)");
      expect(read(file), file).not.toContain("fetchConsentStatus");
    }
    expect(read("components/analytics-session.tsx")).toContain("forgetLaunchConsents();");
    for (const file of ["app/(app)/settings.tsx", "components/legal-document-view.tsx", "components/named-piece-setting.tsx", "lib/use-named-piece-ai.ts"]) {
      expect(read(file), file).toContain("fetchConsentStatus()");
      expect(read(file), file).not.toContain("fetchLaunchConsents");
    }
  });
});
