import { afterEach, describe, expect, it } from "vitest";
import { forgetSignupConsents, hasSignupConsents, rememberSignupConsents, signupAge } from "../src/lib/signup-consents";

describe("ce qui a été accepté à l'inscription (Dernière étape)", () => {
  afterEach(() => forgetSignupConsents());

  it("par défaut, rien n'est considéré comme accepté : la phrase sera écrite de nouveau", () => {
    expect(hasSignupConsents("a@example.com")).toBe(false);
    expect(hasSignupConsents(null)).toBe(false);
    expect(hasSignupConsents(undefined)).toBe(false);
  });

  it("reconnaît l'inscription qui vient d'avoir lieu, pour le même e-mail seulement", () => {
    rememberSignupConsents("  Camille@Example.com ", 15);
    expect(hasSignupConsents("camille@example.com")).toBe(true);
    expect(hasSignupConsents("autre@example.com")).toBe(false);
    // L'âge certifié, pour ne pas prendre 15 ans pour 18 (États-Unis, lib/app-country.ts).
    expect([signupAge("camille@example.com"), signupAge("autre@example.com")]).toEqual([15, 0]);
  });

  it("ne sert qu'une fois", () => {
    rememberSignupConsents("camille@example.com", 15);
    forgetSignupConsents();
    expect(hasSignupConsents("camille@example.com")).toBe(false);
  });
});
