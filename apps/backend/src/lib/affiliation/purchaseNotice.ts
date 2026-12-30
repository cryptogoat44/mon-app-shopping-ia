// Affiliation : « La boutique nous signale votre achat. » (décision du fondateur,
// 30 décembre 2026 ; jamais « confirmé » : elle peut encore le refuser). Une boutique partenaire vient de signaler un
// achat qui attend le membre dans l'app : on le lui dit, une fois par achat.
//
// - Jamais la pièce, la boutique ni le montant : un cadeau reste secret sur
//   l'écran verrouillé, et dans les données jointes.
// - Par le chemin de toutes les notifications (lib/push.ts), sur ses appareils
//   qui reçoivent les notifications de messages : une alerte de prix, elle,
//   promet « Rien d'autre ». Sans réglage à elle : il faudrait une colonne de
//   plus dans push_tokens.
// - Affiliation éteinte ou notifications coupées : rien ne part, et rien n'est
//   gardé pour plus tard. La pièce attend dans l'app de toute façon.
// - Plusieurs achats au même passage : une seule notification.
// Le journal : des nombres, jamais un membre.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { PURCHASES_PUSH_DATA } from "@monapp/shared-types";
import { suspendedAmong } from "../moderation.js";
import { chunks } from "../pagedReads.js";
import { pushAvailable, sendPush } from "../push.js";

export const PURCHASE_PUSH_TEXT = {
  fr: "La boutique nous signale votre achat.",
  en: "The shop has reported your purchase to us.",
} as const;

const LOCALES = z.array(z.object({ id: z.string(), locale: z.string().nullable().optional() }));

/** Prévient ces membres, un par un ; ne relève jamais d'erreur (celle de l'un ne prive pas les autres). */
export async function announcePurchases(fastify: Pick<FastifyInstance, "supabaseAdmin" | "log">, members: readonly string[]): Promise<void> {
  if (members.length === 0) return;
  const failed = (error: unknown) => fastify.log.warn({ name: error instanceof Error ? error.name : null }, "Achats signalés : notification non envoyée");
  try {
    if (!(await pushAvailable(fastify))) return;
    for (const batch of chunks([...members])) {
      const [suspended, profiles] = await Promise.all([suspendedAmong(fastify, batch), fastify.supabaseAdmin.from("profiles").select("id, locale").in("id", batch)]);
      const rows = LOCALES.safeParse(profiles.data);
      if (profiles.error || !rows.success) throw new Error("Profils illisibles");
      for (const { id, locale } of rows.data) {
        if (suspended.has(id)) continue;
        await sendPush(fastify, fastify.log, id, { kind: "purchase", body: PURCHASE_PUSH_TEXT[locale === "en" ? "en" : "fr"], data: PURCHASES_PUSH_DATA }).catch(failed);
      }
    }
  } catch (error) {
    failed(error);
  }
}
