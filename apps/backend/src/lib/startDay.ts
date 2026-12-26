/** Un jour de début écrit AAAA-MM-JJ dans Render, rendu en instant : minuit UTC, soit 1 h ou 2 h du matin à Paris. Cette
 * heure de marge est voulue : une recherche lancée la veille au soir n'est notée qu'à la fin (30 minutes au plus,
 * video_spot_record) et ne doit pas compter pour le nouveau jour. Absent, mal écrit ou jour qui n'existe pas (30
 * février) : null, jamais une erreur au démarrage du serveur. */
export function parseStartDay(value: string | undefined): string | null {
  const day = value?.trim() ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const start = new Date(`${day}T00:00:00.000Z`);
  if (!Number.isFinite(start.getTime())) return null;
  const iso = start.toISOString();
  return iso.startsWith(day) ? iso : null;
}
