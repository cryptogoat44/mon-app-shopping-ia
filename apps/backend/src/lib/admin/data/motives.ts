// Pourquoi lire ce qu'un membre n'a montré à personne : choisi avant de lire,
// gardé au journal.
export const MOTIVES = { aide_demandee: "Aide demandée par ce membre", demande_donnees: "Demande sur ses données", abus_securite: "Abus ou sécurité", obligation_legale: "Obligation légale" } as const;
export type Motive = keyof typeof MOTIVES;
