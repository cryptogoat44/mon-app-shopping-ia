// Vidéos gardées en mémoire en même temps : le serveur a 512 Mo, et une vidéo
// de 25 Mo y pèse deux à trois fois son poids le temps de repartir chez le
// fournisseur. Une à la fois par membre, `max` en tout ; au-delà, la demande
// est refusée AVANT que l'envoi soit lu.

export type SlotRefusal = "member" | "full";

export class UploadSlots {
  private readonly members = new Set<string>();

  constructor(private readonly max: number) {}

  /** Une place, à rendre dans tous les cas ; ou la raison du refus. */
  take(userId: string): (() => void) | SlotRefusal {
    if (this.members.has(userId)) return "member";
    if (this.members.size >= this.max) return "full";
    this.members.add(userId);
    return () => {
      this.members.delete(userId);
    };
  }
}
