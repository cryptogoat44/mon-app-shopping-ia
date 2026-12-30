import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { FORBIDDEN_OLD_SERVER, assertDeployId, assertEditableVariable, resolveService } from "../scripts/lib/render-guard.js";

// Script render-bride : deux services, trois actions, rien d'autre
// (décision du fondateur, 2026-09-29).
describe("garde-fou de l'accès à l'API de Render", () => {
  it("n'accepte que spotto-api et le site, par nom ou par identifiant", () => {
    expect(resolveService("spotto-api").id).toBe("srv-darcqk3tqb8s73f082f0");
    expect(resolveService("srv-darcqk3tqb8s73f082f0").name).toBe("spotto-api");
    expect(resolveService("site").id).toBe("srv-dagsaamk1f9s73do3isg");
    expect(resolveService("srv-dagsaamk1f9s73do3isg").name).toBe("site");
  });

  it("refuse l'ancien serveur (Oregon) et tout autre service", () => {
    for (const refused of [FORBIDDEN_OLD_SERVER, "mon-app-shopping-ia", "mon-app-shopping-ia-web", "srv-autre123456", "", undefined]) {
      expect(() => resolveService(refused)).toThrow();
    }
  });

  it("n'accepte que l'adresse du serveur de Francfort pour EXPO_PUBLIC_API_URL", () => {
    expect(assertEditableVariable("site", "EXPO_PUBLIC_API_URL", "https://spotto-api.onrender.com").value).toBe("https://spotto-api.onrender.com");
    for (const refused of [
      "https://spotto-api.onrender.com/",
      "https://mon-app-shopping-ia.onrender.com",
      "http://spotto-api.onrender.com",
      "https://spotto-api.onrender.com.exemple.com",
      "",
      undefined,
    ]) {
      expect(() => assertEditableVariable("site", "EXPO_PUBLIC_API_URL", refused)).toThrow();
    }
  });

  it("variables du lot 2 : liste fermée par service, valeurs contrôlées, jamais de secret", () => {
    const dsn = "https://0123abcdef@o4500000000000000.ingest.de.sentry.io/4500000000000001";
    expect(assertEditableVariable("site", "EXPO_PUBLIC_SENTRY_DSN", dsn).mustExist).toBe(false);
    expect(assertEditableVariable("spotto-api", "SENTRY_DSN", dsn).key).toBe("SENTRY_DSN");
    expect(assertEditableVariable("site", "EXPO_PUBLIC_POSTHOG_KEY", "phc_abcdefghijklmnopqrstuvwxyz0123").key).toBe("EXPO_PUBLIC_POSTHOG_KEY");
    expect(assertEditableVariable("site", "EXPO_PUBLIC_ENVIRONMENT", "production").value).toBe("production");
    expect(assertEditableVariable("spotto-api", "SENTRY_ENVIRONMENT", "production").value).toBe("production");
    const refused: [string, string, string][] = [
      ["site", "EXPO_PUBLIC_SENTRY_DSN", dsn.replace(".de.", ".us.")], // hors UE
      ["site", "EXPO_PUBLIC_POSTHOG_KEY", "sk_secret_abcdefghijklmnopqrstuvwxyz"],
      ["site", "EXPO_PUBLIC_ENVIRONMENT", "development"],
      ["site", "SENTRY_AUTH_TOKEN", "sntrys_quelquechose"], // secret : saisi par le fondateur
      ["site", "EXPO_PUBLIC_PUBLISHER_EMAIL", "x@example.com"], // coordonnées : jamais
      ["site", "EXPO_PUBLIC_SUPABASE_ANON_KEY", "sb_publishable_x"],
      ["spotto-api", "SUPABASE_SERVICE_ROLE_KEY", "sb_secret_x"],
      ["spotto-api", "EXPO_PUBLIC_API_URL", "https://spotto-api.onrender.com"], // mauvais service
      ["site", "SENTRY_DSN", dsn], // variable du serveur, pas du site
    ];
    for (const [service, key, value] of refused) {
      expect(() => assertEditableVariable(service as "site" | "spotto-api", key, value), `${service} ${key}`).toThrow();
    }
  });

  it("vérifie la forme d'un identifiant de déploiement", () => {
    expect(assertDeployId("dep-darcb4c9v7es73e3070g")).toBe("dep-darcb4c9v7es73e3070g");
    for (const refused of ["srv-darcqk3tqb8s73f082f0", "dep-", "dep-../../x", undefined]) expect(() => assertDeployId(refused)).toThrow();
  });

  it("le script n'utilise jamais les points d'accès qui remplacent ou suppriment des variables", () => {
    const source = readFileSync(fileURLToPath(new URL("../scripts/render-bride.ts", import.meta.url)), "utf8");
    expect(source).not.toMatch(/"DELETE"/);
    expect(source).not.toMatch(/env-groups/);
    // Seul point d'accès de variable : celui d'UNE variable (clé dans l'adresse).
    expect(source).not.toMatch(/\/env-vars`/);
    expect(source).toMatch(/\/env-vars\/\$\{variable\.key\}/);
  });
});

// Lot « propositions » (Parcours 2) : l'interrupteur des propositions de l'IA
// se règle à la main dans Render, jamais par ces outils.
describe("garde-fou de Render : VIDEO_PIECES_ENABLED", () => {
  it("refusé : aucun outil ne peut l'allumer ni le couper, sur aucun service", () => {
    for (const service of ["spotto-api", "site"] as const) {
      for (const value of ["true", "false"]) expect(() => assertEditableVariable(service, "VIDEO_PIECES_ENABLED", value), `${service} ${value}`).toThrow(/refusée/);
    }
  });

  it("permis : les variables déjà autorisées le restent (SENTRY_ENVIRONMENT sur spotto-api)", () => {
    expect(assertEditableVariable("spotto-api", "SENTRY_ENVIRONMENT", "production")).toEqual({ key: "SENTRY_ENVIRONMENT", value: "production", mustExist: false });
  });
});

describe("garde-fou de Render : VIDEO_LINK_FRAME_ENABLED (image du moment, retours du build 3)", () => {
  it("refusé : aucun outil ne peut l'allumer ni le couper, sur aucun service (le fondateur seul, à la main)", () => {
    for (const service of ["spotto-api", "site"] as const) {
      for (const value of ["true", "false"]) expect(() => assertEditableVariable(service, "VIDEO_LINK_FRAME_ENABLED", value), `${service} ${value}`).toThrow(/refusée/);
    }
  });

  it("refusé : VIDEO_LINK_FILMSTRIP_ENABLED (retours du build 5, la pellicule) non plus, sur aucun service", () => {
    for (const service of ["spotto-api", "site"] as const) {
      for (const value of ["true", "false"]) expect(() => assertEditableVariable(service, "VIDEO_LINK_FILMSTRIP_ENABLED", value), `${service} ${value}`).toThrow(/refusée/);
    }
  });

  it("refusés : VIDEO_LINK_MEDIA_ENABLED et VIDEO_LINK_MEDIA_INSTAGRAM_ENABLED (build 7, le relais vers le lecteur) non plus, sur aucun service", () => {
    for (const name of ["VIDEO_LINK_MEDIA_ENABLED", "VIDEO_LINK_MEDIA_INSTAGRAM_ENABLED"]) {
      for (const service of ["spotto-api", "site"] as const) {
        for (const value of ["true", "false"]) expect(() => assertEditableVariable(service, name, value), `${name} ${service} ${value}`).toThrow(/refusée/);
      }
    }
  });

  it("refusé : VIDEO_LINK_FRAME_INSTAGRAM_ENABLED (lot 4a, image du moment pour Instagram) non plus, sur aucun service", () => {
    for (const service of ["spotto-api", "site"] as const) {
      for (const value of ["true", "false"]) expect(() => assertEditableVariable(service, "VIDEO_LINK_FRAME_INSTAGRAM_ENABLED", value), `${service} ${value}`).toThrow(/refusée/);
      // Le réglage du service vidéo (règle v2 de l'image du moment) n'est modifiable sur aucun service non plus.
      expect(() => assertEditableVariable(service, "MOMENT_SHARP_SELECTION", "true"), service).toThrow(/refusée/);
    }
  });

  it("permis : les variables déjà autorisées le restent (SENTRY_ENVIRONMENT sur spotto-api)", () => {
    expect(assertEditableVariable("spotto-api", "SENTRY_ENVIRONMENT", "production")).toEqual({ key: "SENTRY_ENVIRONMENT", value: "production", mustExist: false });
  });
});

// Retours du build 3 : l'interrupteur de la grande image des RÉSULTATS ne
// s'allume qu'une fois la politique de confidentialité mise à jour, sur la
// phrase du fondateur, à la main dans Render : jamais par ces outils.
describe("garde-fou de Render : MERCHANT_IMAGE_RESULTS_ENABLED", () => {
  it("refusé : aucun outil ne peut l'allumer ni le couper, sur aucun service", () => {
    for (const service of ["spotto-api", "site"] as const) {
      for (const value of ["true", "false"]) expect(() => assertEditableVariable(service, "MERCHANT_IMAGE_RESULTS_ENABLED", value), `${service} ${value}`).toThrow(/refusée/);
    }
  });

  it("permis : les variables déjà autorisées le restent (SENTRY_ENVIRONMENT sur spotto-api)", () => {
    expect(assertEditableVariable("spotto-api", "SENTRY_ENVIRONMENT", "production")).toEqual({ key: "SENTRY_ENVIRONMENT", value: "production", mustExist: false });
  });
});

// Lot « couleur des bords » : le serveur télécharge des vignettes qu'il ne
// téléchargeait pas ; l'interrupteur ne s'allume qu'après la politique de
// confidentialité, sur la phrase du fondateur, à la main dans Render.
describe("garde-fou de Render : EDGE_COLOR_ENABLED", () => {
  it("refusé : aucun outil ne peut l'allumer ni le couper, sur aucun service", () => {
    for (const service of ["spotto-api", "site"] as const) {
      for (const value of ["true", "false"]) expect(() => assertEditableVariable(service, "EDGE_COLOR_ENABLED", value), `${service} ${value}`).toThrow(/refusée/);
    }
  });

  it("permis : les variables déjà autorisées le restent (SENTRY_ENVIRONMENT sur spotto-api)", () => {
    expect(assertEditableVariable("spotto-api", "SENTRY_ENVIRONMENT", "production")).toEqual({ key: "SENTRY_ENVIRONMENT", value: "production", mustExist: false });
  });
});

// Retours du build 4 : l'interrupteur de la galerie d'une pièce ne s'allume
// qu'une fois la politique de confidentialité mise à jour, sur la phrase du
// fondateur, à la main dans Render : jamais par ces outils.
describe("garde-fou de Render : MERCHANT_GALLERY_ENABLED", () => {
  it("refusé : aucun outil ne peut l'allumer ni le couper, sur aucun service", () => {
    for (const service of ["spotto-api", "site"] as const) {
      for (const value of ["true", "false"]) expect(() => assertEditableVariable(service, "MERCHANT_GALLERY_ENABLED", value), `${service} ${value}`).toThrow(/refusée/);
    }
  });

  it("permis : les variables déjà autorisées le restent (SENTRY_ENVIRONMENT sur spotto-api)", () => {
    expect(assertEditableVariable("spotto-api", "SENTRY_ENVIRONMENT", "production")).toEqual({ key: "SENTRY_ENVIRONMENT", value: "production", mustExist: false });
  });
});

// Retours du build 5 : l'interrupteur des faits lus sur la page de la
// boutique (prix, stock, image principale, lecture pour les cartes) ne
// s'allume qu'une fois les textes juridiques mis à jour, sur la phrase du
// fondateur, à la main dans Render : jamais par ces outils.
describe("garde-fou de Render : MERCHANT_PAGE_FACTS_ENABLED", () => {
  it("refusé : aucun outil ne peut l'allumer ni le couper, sur aucun service", () => {
    for (const service of ["spotto-api", "site"] as const) {
      for (const value of ["true", "false"]) expect(() => assertEditableVariable(service, "MERCHANT_PAGE_FACTS_ENABLED", value), `${service} ${value}`).toThrow(/refusée/);
    }
  });

  it("permis : les variables déjà autorisées le restent (SENTRY_ENVIRONMENT sur spotto-api)", () => {
    expect(assertEditableVariable("spotto-api", "SENTRY_ENVIRONMENT", "production")).toEqual({ key: "SENTRY_ENVIRONMENT", value: "production", mustExist: false });
  });
});

describe("garde-fou de Render : RESULT_LINK_CHECK_ENABLED", () => {
  it("refusé : aucun outil ne peut l'allumer ni le couper, sur aucun service", () => {
    for (const service of ["spotto-api", "site"] as const) {
      for (const value of ["true", "false"]) expect(() => assertEditableVariable(service, "RESULT_LINK_CHECK_ENABLED", value), `${service} ${value}`).toThrow(/refusée/);
    }
  });

  it("permis : les variables déjà autorisées le restent (SENTRY_ENVIRONMENT sur spotto-api)", () => {
    expect(assertEditableVariable("spotto-api", "SENTRY_ENVIRONMENT", "production")).toEqual({ key: "SENTRY_ENVIRONMENT", value: "production", mustExist: false });
  });
});
