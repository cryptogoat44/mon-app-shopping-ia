import { beforeEach, describe, expect, it, vi } from "vitest";
import { tryonEn } from "../src/i18n/tryon-en";
import { tryonFr } from "../src/i18n/tryon-fr";

// Retrait de l'accord d'essayage (relecture de l'avocat, 30 décembre 2026) :
// « Effacer aussi vos images publiées ou envoyées ? », par la confirmation
// existante. Rien n'est effacé sans oui.

const { confirm, api } = vi.hoisted(() => ({ confirm: vi.fn(), api: { withdrawTryonConsent: vi.fn(), eraseTryonImages: vi.fn() } }));
vi.mock("../src/lib/confirm", () => ({ confirmDestructive: confirm }));
vi.mock("../src/lib/tryon-api", () => api);
vi.mock("../src/i18n", () => ({ t: { common: { retry: "Réessayer" } } }));
vi.mock("../src/i18n/tryon", async () => ({ tryonText: (await import("../src/i18n/tryon-fr")).tryonFr }));

const CONSENT = { required: true, version: "2026-12-v3" };
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
const withdraw = async (toast = vi.fn()) => ({ toast, consent: await (await import("../src/lib/tryon-withdraw")).withdrawPhotoConsent(toast) });

beforeEach(() => {
  vi.clearAllMocks();
  api.withdrawTryonConsent.mockResolvedValue({ consent: CONSENT, imagesLeft: true });
  api.eraseTryonImages.mockResolvedValue(undefined);
});

describe("retirer son accord d'essayage", () => {
  it("il reste des images : la question exacte, après le retrait ; rien n'est effacé sans oui", async () => {
    const { consent, toast } = await withdraw();
    expect(consent).toEqual(CONSENT);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0]![0]).toMatchObject({ title: "Effacer aussi vos images publiées ou envoyées\u00a0?", confirmLabel: "Effacer" });
    await settled();
    expect(api.eraseTryonImages).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  it("« Effacer » : une demande, puis c'est dit", async () => {
    const { toast } = await withdraw();
    confirm.mock.calls[0]![0].onConfirm();
    await settled();
    expect(api.eraseTryonImages).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith(tryonFr.settings.imagesErased);
  });

  it("une image résiste : c'est dit, et « Réessayer » recommence", async () => {
    api.eraseTryonImages.mockRejectedValueOnce(new Error("500"));
    const { toast } = await withdraw();
    confirm.mock.calls[0]![0].onConfirm();
    await settled();
    const [message, options] = toast.mock.calls[0]!;
    expect(message).toBe(tryonFr.settings.imagesError);
    options.action.onPress();
    await settled();
    expect(api.eraseTryonImages).toHaveBeenCalledTimes(2);
    expect(toast).toHaveBeenLastCalledWith(tryonFr.settings.imagesErased);
  });

  it("refusé : une question sans image à effacer, ou après un retrait qui a échoué", async () => {
    api.withdrawTryonConsent.mockResolvedValueOnce({ consent: CONSENT, imagesLeft: false });
    await withdraw();
    api.withdrawTryonConsent.mockRejectedValueOnce(new Error("500"));
    await expect(withdraw()).rejects.toThrow("500");
    expect(confirm).not.toHaveBeenCalled();
  });

  it("en anglais aussi : la même question, le même verbe sur le bouton", () => {
    expect(tryonEn.settings.imagesTitle).toBe("Also delete the images you posted or sent?");
    expect(tryonEn.settings.imagesErase).toBe("Delete");
  });
});
