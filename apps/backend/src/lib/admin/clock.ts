// L'heure de Paris, pour le site d'administration : les e-mails du jour, les
// dates affichées et l'heure de la page d'installation.

const PARIS = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Paris",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Le jour (« 2027-01-12 ») et l'heure (0 à 23) à Paris. */
export function parisNow(now: Date | number): { day: string; hour: number; minute: number } {
  const text = PARIS.format(now);
  return { day: text.slice(0, 10), hour: Number(text.slice(11, 13)), minute: Number(text.slice(14, 16)) };
}

/** « 18 h 05 », à Paris. */
export function parisHourText(now: Date | number): string {
  const { hour, minute } = parisNow(now);
  return `${hour}\u00a0h\u00a0${String(minute).padStart(2, "0")}`;
}

/** Le jour `days` jours après `day` (« AAAA-MM-JJ »). */
export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** « 2027-01-12 18:30 » (ou avec un T) à l'heure de Paris, en millisecondes ;
 * null si ce n'est pas une date et une heure écrites ainsi. Une heure qui
 * n'existe pas (passage à l'heure d'été) : null aussi. */
export function parisDateTime(text: string): number | null {
  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{1,2})[:h](\d{2})$/.exec(text.trim());
  if (!match) return null;
  const wanted = `${match[1]} ${match[2]!.padStart(2, "0")}:${match[3]}`;
  const asUtc = Date.parse(`${match[1]}T${match[2]!.padStart(2, "0")}:${match[3]}:00Z`);
  if (Number.isNaN(asUtc)) return null;
  // Paris a une ou deux heures d'avance.
  for (const hours of [1, 2]) {
    const at = asUtc - hours * 3_600_000;
    if (PARIS.format(at) === wanted) return at;
  }
  return null;
}
