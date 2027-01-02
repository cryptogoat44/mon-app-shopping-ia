// Retrait de l'accord d'essayage photo (Réglages, iPhone et site). Relecture de
// l'avocat, 30 décembre 2026 : « Au retrait, demande « Effacer aussi vos images
// publiées ou envoyées ? » ». L'accord est retiré d'abord, toujours. La
// question ne vient qu'ensuite, et seulement s'il reste de ces images ; sans un
// « Effacer », rien n'est effacé. Imports relatifs : fichier lu par vitest.
import type { TryonConsentState } from "@monapp/shared-types";
import { t } from "../i18n";
import { tryonText } from "../i18n/tryon";
import { confirmDestructive } from "./confirm";
import type { ToastOptions } from "./toast-context";
import { eraseTryonImages, withdrawTryonConsent } from "./tryon-api";

type ShowToast = (message: string, options?: ToastOptions) => void;

async function erase(showToast: ShowToast): Promise<void> {
  const { settings } = tryonText;
  try {
    await eraseTryonImages();
    showToast(settings.imagesErased);
  } catch {
    // Ce qui est parti ne revient pas ; le reste se redemande d'un geste.
    showToast(settings.imagesError, { durationMs: 8000, action: { label: t.common.retry, onPress: () => void erase(showToast) } });
  }
}

/** Retire l'accord, puis pose la question s'il reste des images publiées ou
 * envoyées. Un retrait refusé lève son erreur, et rien n'est demandé. */
export async function withdrawPhotoConsent(showToast: ShowToast): Promise<TryonConsentState> {
  const { consent, imagesLeft } = await withdrawTryonConsent();
  if (imagesLeft) {
    const { settings } = tryonText;
    confirmDestructive({ title: settings.imagesTitle, message: settings.imagesBody, confirmLabel: settings.imagesErase, onConfirm: () => void erase(showToast) });
  }
  return consent;
}
