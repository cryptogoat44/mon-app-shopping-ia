// Fonctions pures de scripts/fashn-effacement.ts (tests/fashnEffacement.test.ts).
import { monthKeyAt, zonedMidnight } from "../../src/lib/tryon/calendar.js";

const JOB = /^[A-Za-z0-9_-]{1,128}$/;
const PARIS = "Europe/Paris";

/** Le début du mois en cours : tout ce qui est avant est à demander. */
export function listedUntil(now: Date): string {
  const [year, month] = monthKeyAt(now, PARIS).split("-").map(Number) as [number, number];
  return zonedMidnight({ year, month, day: 1 }, PARIS).toISOString();
}

/** Les numéros d'un fichier, un par ligne ; une seule ligne étrangère, et rien n'est effacé. */
export function jobsOf(content: string): string[] {
  const lines = content.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length === 0) throw new Error("Ce fichier est vide.");
  const wrong = lines.findIndex((line) => !JOB.test(line));
  if (wrong >= 0) throw new Error(`Ce fichier n'est pas une liste de numéros (ligne ${wrong + 1}) : rien n'a été effacé.`);
  return [...new Set(lines)];
}

export function erasureMessage(count: number): string {
  return [
    "Hello,",
    "",
    `Please delete the request records of the ${count} prediction ${count === 1 ? "ID" : "IDs"} in the attached file (one per line), including any metadata, input URL and output kept with ${count === 1 ? "it" : "them"}, and confirm by reply once done.`,
    "",
    "These requests were sent through our API account. This is a deletion request under our data processing agreement.",
    "",
    "Thank you.",
  ].join("\n");
}
