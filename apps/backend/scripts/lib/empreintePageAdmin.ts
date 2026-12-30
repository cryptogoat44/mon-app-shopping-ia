import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

/** Les fichiers comptés, dans l'ordre où la page les relit (admin.js, PAGE_FILES). */
export const PAGE_FILES = ["index.html", "admin.css", "admin.js"] as const;
export const PAGE_FOLDER = new URL("../../../admin/public/", import.meta.url);

export function pageFingerprint(): string {
  const hash = createHash("sha256");
  for (const name of PAGE_FILES) hash.update(readFileSync(new URL(name, PAGE_FOLDER)));
  return hash.digest("hex");
}
