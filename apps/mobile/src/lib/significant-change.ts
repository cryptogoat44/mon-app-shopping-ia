// Le changement important à annoncer là où la loi l'exige (Texas ; lib/age-signal.ts). null : rien à annoncer.
//
// À remplir AVANT de rendre l'app plus sensible pour les membres américains : allumer l'essayage là-bas, changer l'âge
// indiqué sur l'App Store, ajouter une collecte de données ou des achats. Un nouvel `id` à chaque changement ; la phrase dit
// en clair ce qui change. Où c'est exigé, l'iPhone la montre une fois, dans sa propre fenêtre.
//   Exemple : { id: "2027-03-essayage", fr: "Vous pouvez maintenant…", en: "You can now…" }
export const SIGNIFICANT_CHANGE: { id: string; fr: string; en: string } | null = null;
