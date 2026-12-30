// L'envoi d'images d'essai par l'app : dans un message (routes/conversations.ts,
// une image) ou dans le Fil (routes/tryonPosts.ts, une à cinq). Les octets
// restent en mémoire, tels quels : leur empreinte doit être celle de l'image
// rendue par l'essai (lib/tryon/ownResult.ts). Rien n'est décodé ici.
import type { FastifyRequest } from "fastify";
import { isFileTooLargeError, isTooManyPartsError } from "../multipartErrors.js";

/** L'image rendue par un essai fait moins de 3 Mo (JPEG, bandeau compris) : large. */
const TRYON_IMAGE_MAX_BYTES = 8 * 1024 * 1024;
/** Toutes les images d'un même envoi : la mémoire du serveur est partagée. */
const TRYON_UPLOAD_MAX_BYTES = 20 * 1024 * 1024;

/** Le formulaire attendu : le nom du champ des images, combien au plus, et les champs courts. */
export interface TryonForm {
  fileField: string;
  files: number;
  fields: number;
  fieldSize: number;
}

export type TryonUpload = { images: Buffer[]; fields: Record<string, string> } | "too_large" | "invalid";

/** Lit l'envoi, en mémoire : les images, dans l'ordre, et les champs courts,
 * vérifiés ensuite. Aucune image, une image vide, une de trop ou tout autre
 * fichier rend l'envoi invalide. À l'appelant d'effacer ces images de la
 * mémoire (`fill(0)`) ; un envoi refusé ici l'a déjà fait. */
export async function readTryonImages(request: FastifyRequest, form: TryonForm): Promise<TryonUpload> {
  const images: Buffer[] = [];
  const fields: Record<string, string> = {};
  const refuse = (reason: "too_large" | "invalid") => {
    for (const image of images) image.fill(0);
    return reason;
  };
  const limits = { files: form.files, fileSize: TRYON_IMAGE_MAX_BYTES, fields: form.fields, fieldSize: form.fieldSize, parts: form.files + form.fields };
  try {
    for await (const part of request.parts({ limits })) {
      if (part.type === "field") {
        fields[part.fieldname] = String(part.value);
        continue;
      }
      if (part.fieldname !== form.fileField || images.length >= form.files) return refuse("invalid");
      images.push(await part.toBuffer());
      if (images.reduce((total, image) => total + image.length, 0) > TRYON_UPLOAD_MAX_BYTES) return refuse("too_large");
    }
  } catch (error) {
    refuse("invalid");
    if (isFileTooLargeError(error)) return "too_large";
    if (isTooManyPartsError(error)) return "invalid";
    throw error;
  }
  return images.length > 0 && images.every((image) => image.length > 0) ? { images, fields } : refuse("invalid");
}
