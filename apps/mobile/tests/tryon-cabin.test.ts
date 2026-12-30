import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { TryonStatus } from "@monapp/shared-types";
import { setActiveLocale } from "../src/i18n";
import { isoBirthDate, typeBirthDate } from "../src/lib/birth-date-field";
import { actionLabelsMaxScale, actionsPerRow } from "../src/lib/text-fit";
import { attestedFor, cabinFailure, fitFrame, isQuotaFailure, opinionMessage, outOfTries, ownPhotoFileName, pieceToTry, readOwnPhotoFileName, triesLeftText } from "../src/lib/tryon-cabin";
import type { TryonFailure } from "../src/lib/tryon-flow";

// La cabine de l'essayage dans l'app (croquis validés par le fondateur le 30 décembre 2026) : la logique, sans écran.

const NBSP = "\u00a0";
const status = (free: number, bonus: number, monthlyLimit: number | null = 5): TryonStatus => ({
  enabled: true,
  ageGate: "adult",
  consent: { required: false, version: "essai" },
  remaining: { free, bonus, monthlyLimit, nextReset: "2027-01-12T09:30:00.000Z" },
});
const refused = (code: string, message = "Message du serveur."): TryonFailure => ({ kind: "server", code, message });

afterEach(() => setActiveLocale("fr"));

describe("date de naissance : huit chiffres, les barres posées toutes seules", () => {
  /** Tape chaque caractère à la suite, comme au pavé numérique. */
  const type = (keys: string) => [...keys].reduce((shown, key) => typeBirthDate(shown, shown + key), "");

  it("« 14051994 » s'écrit « 14 / 05 / 1994 » et part « 1994-05-14 »", () => {
    expect(type("1")).toBe("1");
    expect(type("14")).toBe("14 / ");
    expect(type("1405")).toBe("14 / 05 / ");
    expect(type("14051994")).toBe("14 / 05 / 1994");
    expect(type("140519949")).toBe("14 / 05 / 1994");
    expect(isoBirthDate("14 / 05 / 1994")).toBe("1994-05-14");
    expect(isoBirthDate("14 / 05 / 199")).toBe("");
  });

  it("effacer une barre efface le chiffre d'avant : on ne reste jamais bloqué dessus", () => {
    expect(typeBirthDate("14 / ", "14 /")).toBe("1");
    expect(typeBirthDate("14 / 05 / ", "14 / 05 /")).toBe("14 / 0");
    expect(typeBirthDate("14 / 05 / 1", "14 / 05 / ")).toBe("14 / 05 / ");
    let shown = "14 / 05 / 1994";
    for (let press = 0; press < 20 && shown; press++) shown = typeBirthDate(shown, shown.slice(0, -1));
    expect(shown).toBe("");
  });

  it("une date collée s'écrit pareil", () => {
    expect(typeBirthDate("", "14/05/1994")).toBe("14 / 05 / 1994");
  });
});

describe("un essai qui n'aboutit pas : jamais compté, et toujours une suite", () => {
  it("la photo est en cause : une autre photo, et « n'a pas été compté » dit une fois", () => {
    for (const code of ["tryon_pose_not_detected", "tryon_photo_invalid"]) {
      const view = cabinFailure(refused(code), status(3, 0), "fr");
      expect(view.action, code).toBe("photo");
      expect(view.note, code).toBe("Cet essai n'a pas été compté.");
    }
    for (const code of ["tryon_image_unreadable", "tryon_moderation_blocked", "file_too_large"]) expect(cabinFailure(refused(code), status(3, 0), "fr").action, code).toBe("photo");
  });

  it("la pièce ne s'essaie pas : fermer ; tout le reste : réessayer, avec la phrase du service", () => {
    for (const code of ["tryon_item_not_found", "tryon_item_not_eligible", "tryon_item_not_wearable"]) expect(cabinFailure(refused(code), status(3, 0), "fr").action, code).toBe("close");
    const view = cabinFailure(refused("tryon_provider_unavailable", "Message du serveur."), status(3, 0), "fr");
    expect(view).toMatchObject({ action: "retry", note: null });
    // La phrase dit elle-même que l'essai n'est pas décompté : pas de seconde ligne.
    expect(view.message).toContain("cet essai n'a pas été décompté");
  });

  it("plus d'essai n'est pas un échec : son écran à lui", () => {
    expect(isQuotaFailure(refused("tryon_quota_exhausted"))).toBe(true);
    expect(isQuotaFailure(refused("tryon_provider_unavailable"))).toBe(false);
  });
});

describe("essais restants", () => {
  it("les essais offerts compris ; rien sans limite ni essayage éteint", () => {
    expect(triesLeftText(status(3, 2))).toBe("5 restants");
    expect(triesLeftText(status(1, 0))).toBe("1 restant");
    expect(triesLeftText(status(0, 0, null))).toBeNull();
    expect(triesLeftText({ enabled: false })).toBeNull();
    expect([outOfTries(status(0, 0)), outOfTries(status(0, 1)), outOfTries({ enabled: false })]).toEqual([true, false, false]);
  });
});

describe("la photo entière, jamais rognée (le bandeau « générée par IA » est en bas de l'image)", () => {
  it("le cadre épouse la photo dans la place disponible", () => {
    expect(fitFrame({ width: 864, height: 1296 }, { width: 358, height: 600 })).toEqual({ width: 358, height: 537 });
    expect(fitFrame({ width: 864, height: 1296 }, { width: 358, height: 300 })).toEqual({ width: 200, height: 300 });
    expect(fitFrame(null, { width: 358.4, height: 600.9 })).toEqual({ width: 358, height: 600 });
    expect(fitFrame({ width: 0, height: 10 }, { width: 100, height: 100 })).toEqual({ width: 100, height: 100 });
  });
});

describe("« Avis » : l'image, le nom de la pièce et le lien direct de la boutique", () => {
  const piece = { name: "Robe longue plissée", imageHdUrl: null, imageUrl: "https://img.exemple/robe.webp", price: `129${NBSP}€`, shop: "Maison Rivière" };

  it("le lien partagé suit la même règle que le reste de l'app (lib/affiliate-link.ts) : celui de la boutique", () => {
    const shown = pieceToTry(piece, { merchantUrl: "https://boutique.exemple/robe", affiliateUrl: "https://reseau.exemple/c?u=1" });
    expect(shown.link).toBe("https://boutique.exemple/robe");
    expect(shown.affiliate).toBe(false);
    const message = opinionMessage(shown);
    expect(message).toContain("Robe longue plissée");
    expect(message).toContain("Maison Rivière");
    expect(message.endsWith("\nhttps://boutique.exemple/robe")).toBe(true);
    expect(message).not.toMatch(/reseau\.exemple|affili/);
  });

  it("la boutique n'est pas répétée quand le nom de la pièce la dit déjà ; sans lien, la phrase seule", () => {
    const message = opinionMessage({ name: "Robe Maison Rivière", shop: "Maison Rivière", link: null, affiliate: false });
    expect(message.match(/Maison Rivière/g)).toHaveLength(1);
    expect(message).not.toContain("\n");
  });
});

describe("la photo gardée sur l'iPhone : à qui elle est, dans son nom", () => {
  const user = "7d3f0f5e-1111-4222-8333-444455556666";

  it("aller et retour ; tout autre fichier est ignoré", () => {
    const name = ownPhotoFileName(user, { width: 864.2, height: 1296 }, 1767100000000);
    expect(readOwnPhotoFileName(name)).toEqual({ userId: user, width: 864, height: 1296, at: 1767100000000 });
    for (const other of ["photo.jpg", `${user}_0x10_1.jpg`, `${user}_864x1296_1.png`, `../${name}`, `${name}.tmp`]) expect(readOwnPhotoFileName(other), other).toBeNull();
  });
});

describe("la rangée d'actions avec « Essayer »", () => {
  const FIVE = ["Je l'ai achetée", "Prévenez-moi", "Essayer", "Collections", "Plus"];

  it("cinq actions sur un iPhone : trois puis deux ; en grand texte, deux par rangée ; jusqu'à quatre, la règle d'avant", () => {
    expect(actionsPerRow(390, 1, FIVE, 5)).toBe(3);
    expect(actionsPerRow(390, 2, FIVE, 5)).toBe(2);
    expect(actionsPerRow(390, 1, ["Garder", "Essayer", "Envoyer", "Plus"], 4)).toBe(4);
    expect(actionsPerRow(390, 2.5, ["Garder", "Essayer", "Envoyer", "Plus"], 4)).toBe(2);
    expect(actionsPerRow(390, 1, ["Plus"], 1)).toBe(1);
  });

  it("chaque mot tient dans sa case, à la taille permise", () => {
    expect(actionLabelsMaxScale(390, FIVE, 3)).toBeGreaterThanOrEqual(1.4);
    expect(actionLabelsMaxScale(390, FIVE, 2)).toBeGreaterThanOrEqual(actionLabelsMaxScale(390, FIVE, 3));
  });
});

// Relecture du 30 décembre 2026 : « Vous êtes la personne sur cette photo et vous avez 18 ans ou plus. » ne vaut que pour
// l'image devant laquelle on l'a cochée.
describe("la case obligatoire suit l'image, pas l'écran", () => {
  const component = (name: string) => readFileSync(join(__dirname, "../src/components", name), "utf8");
  const file = (at: number) => `file:///essayage/${ownPhotoFileName("a0000000-0000-4000-8000-000000000001", { width: 900, height: 1200 }, at)}`;
  const first = file(1_000);
  const cabin = component("tryon-cabin.tsx");

  it("cochée devant une photo : elle vaut pour celle-là", () => {
    expect(attestedFor(null, first)).toBe(false);
    expect(attestedFor(first, first)).toBe(true);
    expect(cabin).toContain("const attested = attestedFor(ticked, photo?.uri ?? null);");
    expect(cabin).toContain("onToggle={() => setTicked(attested ? null : photo.uri)}");
  });

  it("nouvelle photo, même de la même taille : décochée", () => {
    expect(attestedFor(first, file(1_001))).toBe(false);
  });

  it("photo reprise de l'iPhone à l'ouverture de la cabine : décochée", () => {
    expect(cabin).toContain("useState<OwnPhoto | null>(() => readOwnPhoto(userId))");
    expect(cabin).toContain("const [ticked, setTicked] = useState<string | null>(null);");
  });

  it("photo effacée : décochée, et la suivante aussi", () => {
    expect(attestedFor(first, null)).toBe(false);
    expect(attestedFor(null, null)).toBe(false);
    expect(attestedFor(first, file(2_000))).toBe(false);
  });

  it("seule la pièce change : elle reste cochée", () => {
    // Un seul endroit la coche ou la décoche : le toucher. Rien n'y dépend de la pièce.
    expect(cabin.match(/setTicked\(/g)).toHaveLength(1);
    expect(cabin).not.toMatch(/key=\{(?:scene\.)?itemId\}/);
  });

  it("sur le site : toute photo nouvelle, refusée ou retirée la décoche", () => {
    const site = component("tryon-sheet.web.tsx");
    expect(site.match(/setPhoto\(/g)).toHaveLength(1);
    expect(site).toMatch(/setPhoto\(chosen\);\s*setAttested\(false\);/);
  });

  it("vidéo : chaque prise a la sienne, et rien ne part sans elle", () => {
    const video = component("tryon-video.tsx");
    expect(attestedFor("file:///filme-1000.mov", "file:///filme-2000.mov")).toBe(false);
    expect(video).toContain("const attested = attestedFor(ticked, state.clip);");
    expect(video).toContain("if (!clip || !attested || !(await cabin.askConsent(video.acceptAndSend)) || !mounted.current) return;");
    expect(video).toContain("disabled={elsewhere !== null || !attested}");
    expect(video.match(/setTicked\(/g)).toHaveLength(1);
  });

  it("miroir : chaque séance a la sienne ; changer de pièce ne la décoche pas", () => {
    const mirror = component("tryon-mirror.tsx");
    expect(mirror).toContain("if (!attested || !(await cabin.askConsent(text.acceptAndTurnOn))) return;");
    expect(mirror).toContain("disabled={!attested}");
    // Le miroir qui s'allume la décoche : la séance suivante la redemande.
    expect(mirror).toMatch(/if \(running\) setAttested\(false\);\s*\}, \[running\]\);/);
    expect(mirror.match(/setAttested\(/g)).toHaveLength(2);
    // Un seul chemin allume le miroir.
    expect(mirror.match(/mirror\.turnOn\(/g)).toHaveLength(1);
  });
});
