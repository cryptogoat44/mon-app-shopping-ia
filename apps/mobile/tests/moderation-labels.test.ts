import { afterEach, describe, expect, it } from "vitest";
import type { AppNotification } from "@monapp/shared-types";
import { setActiveLocale } from "../src/i18n";
import { ApiError } from "../src/lib/api-error";
import { loadErrorMessage } from "../src/lib/load-error";
import {
  moderationActionLabel,
  moderationNoticeLines,
  moderationReasonLabel,
  mostReportedReason,
  reasonsSummary,
  reportReasonLabel,
  systemNotificationLines,
} from "../src/lib/moderation-labels";

// Lot 5 : ce que lisent la personne concernée (décision, motif, précision —
// jamais qui l'a prise), l'auteur d'un signalement (« traité ») et
// l'administrateur ; dans la langue active.

afterEach(() => setActiveLocale("fr"));

const notification = (overrides: Partial<AppNotification>): AppNotification => ({
  id: "n1",
  type: "moderation",
  actor: null,
  createdAt: "2026-10-11T10:00:00.000Z",
  read: false,
  postId: null,
  moderation: null,
  reportedType: null,
  ...overrides,
});

describe("messages de la modération", () => {
  it("publication masquée : la décision, le motif et la précision entre guillemets", () => {
    expect(moderationNoticeLines({ action: "hide", targetType: "post", reason: "harassment", note: "Propos insultants." })).toEqual([
      "Votre publication a été masquée par la modération.",
      "Motif : Harcèlement",
      "Précision : « Propos insultants. »",
    ]);
  });

  it("commentaire, suspension, rétablissement, levée ; décision illisible", () => {
    expect(moderationNoticeLines({ action: "hide", targetType: "comment", reason: "spam", note: null })[0]).toBe("Votre commentaire a été masqué par la modération.");
    expect(moderationNoticeLines({ action: "suspend", targetType: "post", reason: "spam", note: null })[0]).toMatch(/^Votre compte a été suspendu/);
    expect(moderationNoticeLines({ action: "restore", targetType: "comment", reason: null, note: null })).toEqual(["Votre commentaire a été rétabli."]);
    expect(moderationNoticeLines({ action: "unsuspend", targetType: "user", reason: null, note: null })).toEqual(["La suspension de votre compte a été levée."]);
    expect(moderationNoticeLines(null)).toEqual(["Une décision de la modération vous concerne."]);
  });

  it("en anglais", () => {
    setActiveLocale("en");
    expect(moderationNoticeLines({ action: "hide", targetType: "post", reason: "inappropriate", note: "Nudity." })).toEqual([
      "Your post was hidden by moderation.",
      "Reason: Inappropriate content",
      "Details: “Nudity.”",
    ]);
  });

  it("notifications sans auteur : modération et signalement traité ; les autres n'en sont pas", () => {
    expect(systemNotificationLines(notification({ type: "report_handled", reportedType: "user" }))).toEqual(["Votre signalement d'un profil a été traité. Merci."]);
    expect(systemNotificationLines(notification({ type: "report_handled" }))).toEqual(["Votre signalement a été traité. Merci."]);
    expect(systemNotificationLines(notification({ moderation: { action: "restore", targetType: "post", reason: null, note: null } }))).toEqual([
      "Votre publication a été rétablie.",
    ]);
    const actor = { id: "u2", username: "camille", displayName: "Camille", avatarUrl: null };
    expect(systemNotificationLines(notification({ type: "like", actor, postId: "p1" }))).toBeNull();
  });

  // Point 4 de l'avocat (30 décembre 2026) : la page web d'un look, une décision automatique, et où contester.
  it("dit ce qui est automatique, la page look arrêtée, et où contester une décision qui retire", () => {
    const said = (moderation: AppNotification["moderation"], contact = true) => systemNotificationLines(notification({ type: "moderation", moderation }), contact);
    expect(said({ action: "hide", targetType: "look", reason: "inappropriate", note: null })).toEqual([
      "La page web d'un de vos looks a été arrêtée par la modération\u00a0: son lien ne s'ouvre plus.",
      "Motif\u00a0: Contenu inapproprié",
      "Pour contester cette décision\u00a0: Réglages, puis «\u00a0Nous contacter\u00a0».",
    ]);
    expect(said({ action: "hide", targetType: "post", reason: "spam", note: null, automatic: true })?.[1]).toBe("Décision automatique après plusieurs signalements, avant notre vérification.");
    // Rien à contester quand on rend ; rien de promis sans adresse de contact.
    expect(said({ action: "restore", targetType: "post", reason: null, note: null })).toHaveLength(1);
    expect(said({ action: "hide", targetType: "post", reason: "spam", note: null }, false)).toHaveLength(2);
    for (const action of ["suspend", "remove_image", "remove_bio", "remove_avatar"] as const) expect(said({ action, targetType: "user", reason: "spam", note: null })).toHaveLength(3);
  });
});

describe("pièces envoyées (lot 5, 5.C)", () => {
  it("l'expéditeur apprend le masquage et le rétablissement de SA pièce, avec le motif", () => {
    expect(moderationNoticeLines({ action: "hide", targetType: "piece", reason: "inappropriate", note: null })).toEqual([
      "Une pièce que vous avez envoyée a été masquée par la modération.",
      "Motif : Contenu inapproprié",
    ]);
    expect(moderationNoticeLines({ action: "restore", targetType: "piece", reason: null, note: null })).toEqual([
      "Une pièce que vous avez envoyée a été rétablie.",
    ]);
    setActiveLocale("en");
    expect(moderationNoticeLines({ action: "hide", targetType: "piece", reason: null, note: null })[0]).toBe("A piece you sent was hidden by moderation.");
  });

  it("la personne qui a signalé une pièce apprend seulement qu'elle est traitée", () => {
    expect(systemNotificationLines(notification({ type: "report_handled", reportedType: "piece" }))).toEqual([
      "Votre signalement d'une pièce reçue a été traité. Merci.",
    ]);
  });

  it("« vous a envoyé une pièce » a un auteur : ce n'est pas une notification système", () => {
    const actor = { id: "u2", username: "louise", displayName: "Louise", avatarUrl: null };
    expect(systemNotificationLines(notification({ type: "piece_received", actor }))).toBeNull();
  });
});

describe("image copiée retirée (lot 5, partie B)", () => {
  it("la personne qui avait partagé l'envie apprend le retrait, avec le motif neutre, sans savoir qui l'a décidé", () => {
    expect(moderationNoticeLines({ action: "remove_image", targetType: "post", reason: "image_rights", note: "Demande du titulaire." })).toEqual([
      "L'image de votre publication « envie » a été retirée par la modération. La publication reste visible, sans son image.",
      "Motif : Droits sur l'image",
      "Précision : « Demande du titulaire. »",
    ]);
    expect(moderationNoticeLines({ action: "remove_image", targetType: "piece", reason: "image_rights", note: null })).toEqual([
      "L'image d'une pièce que vous avez envoyée a été retirée par la modération. La pièce reste visible, sans son image.",
      "Motif : Droits sur l'image",
    ]);
  });

  it("en anglais ; et dans l'historique de l'administrateur", () => {
    expect(moderationActionLabel("remove_image")).toBe("Image retirée");
    setActiveLocale("en");
    expect(moderationNoticeLines({ action: "remove_image", targetType: "post", reason: "image_rights", note: null })).toEqual([
      "The image of your wish post was removed by moderation. The post stays visible, without its image.",
      "Reason: Image rights",
    ]);
    expect(moderationNoticeLines({ action: "remove_image", targetType: "piece", reason: "image_rights", note: null })[0]).toBe(
      "The image of a piece you sent was removed by moderation. The piece stays visible, without its image."
    );
    expect(moderationActionLabel("remove_image")).toBe("Image removed");
    expect(moderationReasonLabel("image_rights")).toBe("Image rights");
    expect(moderationReasonLabel("spam")).toBe("Spam");
  });
});

describe("libellés de l'administrateur", () => {
  it("les motifs suivent la langue active (défaut du menu de signalement, resté en français)", () => {
    expect(reportReasonLabel("harassment")).toBe("Harcèlement");
    setActiveLocale("en");
    expect(reportReasonLabel("harassment")).toBe("Harassment");
    expect(moderationActionLabel("unsuspend")).toBe("Suspension lifted");
  });

  it("résumé des motifs dans l'ordre de la liste, motif proposé par défaut : le plus signalé", () => {
    expect(reasonsSummary({ harassment: 1, spam: 2 })).toBe("Spam × 2 · Harcèlement × 1");
    expect(mostReportedReason({ harassment: 3, spam: 2 })).toBe("harassment");
    expect(mostReportedReason({ other: 1, inappropriate: 1 })).toBe("inappropriate");
    expect(mostReportedReason({})).toBe("spam");
  });
});

describe("chargement en échec (charte, règle 1)", () => {
  it("hors ligne, message du serveur, ou texte de repli", () => {
    expect(loadErrorMessage(new TypeError("Network request failed"), "Repli")).toBe(
      "Vous semblez hors ligne. Vérifiez votre connexion internet, puis réessayez."
    );
    expect(loadErrorMessage(new ApiError(404, { error: "not_found", message: "Page introuvable." }), "Repli")).toBe("Page introuvable.");
    expect(loadErrorMessage(new Error("autre"), "Repli")).toBe("Repli");
    setActiveLocale("en");
    expect(loadErrorMessage(new TypeError("Failed to fetch"), "Fallback")).toBe("You seem to be offline. Check your internet connection, then try again.");
  });
});
