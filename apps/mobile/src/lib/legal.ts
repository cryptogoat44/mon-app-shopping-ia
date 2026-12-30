// Logique pure des documents juridiques (Lot Q, bloc 5) : dates, versions,
// repérage des champs laissés au fondateur. Imports relatifs : ce fichier
// est testé par vitest, qui ne connaît pas l'alias « @/ ».
import type { ConsentStatus, LegalDocumentType, VersionedConsentType } from "@monapp/shared-types";
import { PLACEHOLDER_PATTERN, type LegalSection } from "../legal/types";

/** « projet-2026-09-25 » → { isDraft: true, day: "2026-09-25" }. */
export function parseLegalVersion(version: string): { isDraft: boolean; day: string | null } {
  const day = version.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? null;
  return { isDraft: version.startsWith("projet-"), day };
}

export interface TextPart {
  text: string;
  placeholder: boolean;
}

/** Découpe un texte en morceaux, en isolant les « [À compléter : …] »,
 * « [À décider : …] » et « [À vérifier : …] » pour les mettre en évidence. */
export function splitPlaceholders(text: string): TextPart[] {
  return text
    .split(PLACEHOLDER_PATTERN)
    .filter((part) => part.length > 0)
    .map((part) => ({ text: part, placeholder: PLACEHOLDER_PATTERN.test(part) }));
}

/** Ce qu'un membre lit (30 décembre 2026) : jamais un crochet ni un « à compléter ». Les notes du fondateur et de l'avocat
 * restent dans les fichiers, où le contrôle du build les compte (scripts/verifier-build.js) ; à l'écran, elles disparaissent,
 * et avec elles la phrase qui ne tenait que par le blanc à remplir (« Directeur de la publication : … »). */
export function memberText(text: string): string {
  const blank = "\uFFFC";
  const marked = splitPlaceholders(text)
    .map((part) => (part.placeholder ? blank : part.text))
    .join("");
  if (!marked.includes(blank)) return text;
  return marked
    // Une fin facultative : « … — téléphone : [blanc] », « Nom, [blanc], [blanc] ».
    .replace(/ — [^—\uFFFC]*\uFFFC/g, "")
    .replace(/, \uFFFC/g, "")
    // Une note posée après une phrase finie : elle seule s'en va.
    .replace(/(^|[.!?][»”)]?) *\uFFFC\.?/g, "$1")
    .trim()
    .split(/(?<=[.!?][»”)]?) +/)
    .filter((sentence) => !sentence.includes(blank))
    .join(" ");
}

/** Les parties d'un document telles qu'un membre les lit : sans paragraphe, liste ni partie devenus vides. */
export function memberSections(sections: readonly LegalSection[]): LegalSection[] {
  const kept = (texts: readonly string[]) => texts.map(memberText).filter((text) => text.length > 0);
  return sections
    .map((section) => ({ ...section, blocks: section.blocks.map((block) => (typeof block === "string" ? memberText(block) : kept(block))).filter((block) => block.length > 0) }))
    .filter((section) => section.blocks.length > 0);
}

/** Statut d'un consentement, ou null s'il est absent. */
export function consentFor(statuses: readonly ConsentStatus[], type: VersionedConsentType): ConsentStatus | null {
  return statuses.find((status) => status.type === type) ?? null;
}

/** Ce qu'il reste à accepter pour être à jour sur un document. Les
 * conditions d'utilisation vont avec la déclaration d'âge : les comptes qui
 * ne l'ont pas encore faite la confirment en même temps (décision du
 * fondateur, 2026-09-25). */
export function pendingConsents(statuses: readonly ConsentStatus[], document: LegalDocumentType): VersionedConsentType[] {
  const required: VersionedConsentType[] = document === "terms" ? ["terms", "age_declaration"] : [document];
  return required.filter((type) => !consentFor(statuses, type)?.isCurrent);
}
