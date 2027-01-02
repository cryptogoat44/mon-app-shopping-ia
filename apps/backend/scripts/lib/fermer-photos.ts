// « Photos vraiment privées » : fermer les deux espaces de photos (ou les
// rouvrir), et le prouver. Sans réseau à lui : tout passe par `client` et
// `fetch`, donnés par scripts/fermer-photos.ts (tests/photosPrivees.test.ts).
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hasFlag, type TargetProject } from "./tryon-admin.js";

/** Les mêmes que PRIVATE_BUCKETS (src/lib/photoAddresses.ts ; un test les compare). */
export const PHOTO_BUCKETS = ["post-media", "vault-media"] as const;
export const CLOSE_FLAG = "--fermer";
export const REOPEN_FLAG = "--rouvrir";

type Client = Pick<SupabaseClient, "storage" | "rpc" | "from">;
type Say = (line: string) => void;
export interface PhotosTools {
  client: Client;
  fetch: typeof fetch;
  say: Say;
  wait: (ms: number) => Promise<void>;
}

export type PhotosRequest = "report" | "close" | "reopen" | { refused: string };

/** Ce que demande la ligne de commande. Sans option : l'essai à blanc, qui ne fait que lire. */
export function photosRequest(args: readonly string[], project: TargetProject): PhotosRequest {
  const close = hasFlag(args, CLOSE_FLAG);
  const reopen = hasFlag(args, REOPEN_FLAG);
  const unknown = args.filter((arg) => ![CLOSE_FLAG, REOPEN_FLAG, "--production"].includes(arg));
  if (unknown.length > 0) return { refused: `Option inconnue : ${unknown.join(" ")}. Rien n'est changé.` };
  if (close && reopen) return { refused: `Choisissez ${CLOSE_FLAG} ou ${REOPEN_FLAG}, pas les deux.` };
  if (!close && !reopen) return "report";
  if (!project.isDev && !hasFlag(args, "--production")) {
    return { refused: `Refusé : la base visée n'est pas celle d'essai (${project.name}). Pour le faire quand même, ajoutez --production.` };
  }
  return close ? "close" : "reopen";
}

interface Bucket {
  id: string;
  public: boolean;
  file_size_limit?: number | null;
  allowed_mime_types?: string[] | null;
}

async function bucketOf(client: Client, id: string): Promise<Bucket> {
  const { data, error } = await client.storage.getBucket(id);
  if (error || !data) throw new Error(`Espace ${id} illisible. Rien n'est changé.`);
  return data;
}

/** Change ce seul réglage : ses limites (taille, formats) sont redites telles quelles. */
async function setPublic(client: Client, bucket: Bucket, open: boolean): Promise<boolean> {
  const { error } = await client.storage.updateBucket(bucket.id, { public: open, fileSizeLimit: bucket.file_size_limit ?? null, allowedMimeTypes: bucket.allowed_mime_types ?? null });
  return !error && (await bucketOf(client, bucket.id)).public === open;
}

const PAGE = 1000;

/** Les fichiers d'un espace (un dossier par compte), un par un. */
async function* filesOf(client: Client, bucket: string): AsyncGenerator<string> {
  const pageOf = async function* (folder: string): AsyncGenerator<{ name: string; folder: boolean }> {
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await client.storage.from(bucket).list(folder, { limit: PAGE, offset, sortBy: { column: "name", order: "asc" } });
      if (error || !data) throw new Error(`Espace ${bucket} illisible. Rien n'est changé.`);
      for (const entry of data) yield { name: entry.name, folder: entry.id === null };
      if (data.length < PAGE) return;
    }
  };
  for await (const entry of pageOf("")) {
    if (!entry.folder) yield entry.name;
    else for await (const file of pageOf(entry.name)) if (!file.folder) yield `${entry.name}/${file.name}`;
  }
}

async function firstFile(client: Client, bucket: string): Promise<string | null> {
  for await (const path of filesOf(client, bucket)) return path;
  return null;
}

/** La base a-t-elle 0074 ? Sans elle, le serveur ne signe rien : fermer cacherait toutes les photos. */
async function migrationThere(client: Client): Promise<boolean> {
  const { data, error } = await client.rpc("private_photos_version");
  return !error && typeof data === "number" && data >= 1;
}

/** L'essai à blanc : ce qui serait fermé. Ne fait que lire. */
export async function reportPhotos({ client, say }: PhotosTools): Promise<void> {
  say(`Migration 0074 : ${(await migrationThere(client)) ? "appliquée" : "ABSENTE (à appliquer d'abord)"}.`);
  for (const id of PHOTO_BUCKETS) {
    const bucket = await bucketOf(client, id);
    let count = 0;
    for await (const _path of filesOf(client, id)) count += 1;
    say(`${id} : ${bucket.public ? "OUVERT, chaque photo s'ouvre par son adresse" : "fermé"}, ${count} fichier(s).`);
    const { count: wishes, error } = await client.from("wishlist_items").select("id", { count: "exact", head: true }).like("image_url", `%/storage/v1/object/public/${id}/%`);
    if (error) throw new Error("Envies illisibles. Rien n'est changé.");
    // Une envie ajoutée par un lien, avec l'adresse d'une photo de membre : le serveur ne la montre plus.
    if (wishes) say(`  ${wishes} envie(s) portent l'adresse d'une photo de cet espace : à regarder (elles s'affichent sans image).`);
  }
  say(`Essai à blanc : rien n'a été changé. Pour fermer : ajoutez ${CLOSE_FLAG}.`);
}

/** L'adresse répond-elle avec un fichier ? Relue quelques fois, le temps que le réglage prenne partout. */
async function opens({ fetch, wait }: PhotosTools, url: string, wanted: boolean): Promise<boolean> {
  let last = !wanted;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    if (attempt > 0) await wait(3_000);
    // Un paramètre qui change : la réponse du stockage, pas une copie gardée en route.
    last = await fetch(`${url}${url.includes("?") ? "&" : "?"}essai=${randomUUID()}`, { redirect: "manual" }).then((response) => response.ok, () => !wanted);
    if (last === wanted) return last;
  }
  return last;
}

/** Une vraie photo de l'espace : son adresse d'origine est refusée, son adresse signée s'ouvre. */
async function provenClosed(tools: PhotosTools, bucket: string): Promise<string | null> {
  const path = await firstFile(tools.client, bucket);
  if (path === null) return null;
  const files = tools.client.storage.from(bucket);
  if (await opens(tools, files.getPublicUrl(path).data.publicUrl, false)) return "une adresse d'origine s'ouvre encore";
  const { data, error } = await files.createSignedUrl(path, 60);
  if (error || !data) return "les adresses signées ne se fabriquent pas";
  return (await opens(tools, data.signedUrl, true)) ? null : "une adresse signée ne s'ouvre pas";
}

/** Ferme les deux espaces, puis le prouve. Au moindre doute, les rouvre. Vrai : c'est fait. */
export async function closePhotos(tools: PhotosTools): Promise<boolean> {
  const { client, say } = tools;
  if (!(await migrationThere(client))) {
    say("Refusé : la migration 0074 manque. Fermer maintenant cacherait toutes les photos. Rien n'est changé.");
    return false;
  }
  const buckets = await Promise.all(PHOTO_BUCKETS.map((id) => bucketOf(client, id)));
  for (const bucket of buckets) {
    const problem = !(await setPublic(client, bucket, false)) ? "le réglage n'a pas été pris" : await provenClosed(tools, bucket.id).catch(() => "la vérification a échoué");
    if (problem === null) {
      say(`${bucket.id} : fermé et vérifié.`);
      continue;
    }
    say(`${bucket.id} : ${problem}. Les deux espaces sont rouverts.`);
    await reopenPhotos(tools);
    return false;
  }
  say("Fermé. Regardez l'app tout de suite (le Fil, un profil, vos achats) : si une photo manque, relancez avec --rouvrir.");
  return true;
}

/** Remet les deux espaces comme avant : chaque photo s'ouvre de nouveau par son adresse. */
export async function reopenPhotos({ client, say }: PhotosTools): Promise<boolean> {
  let done = true;
  for (const id of PHOTO_BUCKETS) {
    const open = await bucketOf(client, id).then((bucket) => bucket.public || setPublic(client, bucket, true)).catch(() => false);
    say(`${id} : ${open ? "ouvert" : "ÉCHEC, à rouvrir dans Supabase (Storage, ⋯, Edit bucket, « Public bucket »)"}.`);
    done &&= open;
  }
  return done;
}
