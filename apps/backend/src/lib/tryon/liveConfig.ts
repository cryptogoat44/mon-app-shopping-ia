// Réglages de l'essayage vidéo et du direct (« miroir »), lus et vérifiés une
// seule fois, au démarrage (30 décembre 2026, migration 0063, fournisseur
// Decart). ÉTEINTS par défaut, chacun son interrupteur (TRYON_VIDEO_ENABLED,
// TRYON_LIVE_ENABLED), en plus de ceux de l'essayage (TRYON_ENABLED et le
// drapeau feature_flags.tryon). Même règle que config.ts : au moindre doute
// (fournisseur absent ou inconnu, clé absente, nombre hors des bornes, faux
// fournisseur en production), les deux restent éteints et le journal dit
// quelle variable corriger, jamais sa valeur ; jamais un arrêt du serveur.
// Les deux interrupteurs coupés : la clé de Decart n'est même pas lue.
// Le seuil d'alerte et le fuseau sont ceux de l'essayage photo.
import { z } from "zod";
import type { env } from "../../env.js";
import { API_KEY, DECIMAL, INTEGER } from "./config.js";

/** Fournisseurs connus : « mock » (faux, sans réseau, refusé en production) ou « decart ». */
export const LIVE_PROVIDER_NAMES = ["mock", "decart"] as const;
export type LiveProviderName = (typeof LIVE_PROVIDER_NAMES)[number];

/** Version des textes de consentement propres à Decart (vidéo et direct, un
 * accord chacun : lib/tryon/liveConsent.ts) : la changer les fait redemander à
 * tous les membres. « v2 » : le texte de l'avocat du 30 décembre 2026, qui dit
 * que Decart peut garder les images et entraîner son IA avec ; un accord donné
 * avant ne vaut plus. */
export const TRYON_LIVE_CONSENT_VERSION = "2026-12-v2";

export interface LiveConfig {
  provider: LiveProviderName;
  /** Clé secrète de Decart (fournisseur « decart » seulement) ; jamais journalisée, jamais envoyée à l'app. */
  apiKey: string | null;
  /** TRYON_VIDEO_ENABLED et TRYON_LIVE_ENABLED : l'un peut être allumé sans l'autre. */
  video: boolean;
  live: boolean;
  /** Dépense du mois au plus chez le fournisseur, vidéo et direct ensemble. */
  monthlyBudgetUsd: number;
  videoPricePerSecondUsd: number;
  livePricePerSecondUsd: number;
  /** Durée d'un direct au plus, en secondes. */
  sessionMaxSeconds: number;
}

/** Éteint (les deux interrupteurs coupés), invalide (variables à corriger) ou prêt. */
export type LiveConfigState = { state: "off" } | { state: "invalid"; problems: string[] } | { state: "ready"; config: LiveConfig };

export type LiveEnvSource = Pick<
  typeof env,
  | "TRYON_VIDEO_ENABLED"
  | "TRYON_LIVE_ENABLED"
  | "DECART_API_KEY"
  | "TRYON_LIVE_PROVIDER"
  | "TRYON_LIVE_MONTHLY_BUDGET_USD"
  | "TRYON_VIDEO_PRICE_PER_SECOND_USD"
  | "TRYON_LIVE_PRICE_PER_SECOND_USD"
  | "TRYON_LIVE_SESSION_MAX_SECONDS"
>;

const NUMBER_RULES = {
  TRYON_LIVE_MONTHLY_BUDGET_USD: { integer: false, min: 0.01, max: 100_000, fallback: 100 },
  TRYON_VIDEO_PRICE_PER_SECOND_USD: { integer: false, min: 0.001, max: 10, fallback: 0.04 },
  TRYON_LIVE_PRICE_PER_SECOND_USD: { integer: false, min: 0.001, max: 10, fallback: 0.02 },
  TRYON_LIVE_SESSION_MAX_SECONDS: { integer: true, min: 30, max: 1800, fallback: 180 },
} as const;

/** Absente ou vide : la valeur par défaut ; sinon lisible et dans ses bornes. */
function readNumber(name: keyof typeof NUMBER_RULES, raw: string | undefined, problems: string[]): number {
  const rule = NUMBER_RULES[name];
  const text = raw?.trim();
  if (!text) return rule.fallback;
  const parsed = z
    .string()
    .regex(rule.integer ? INTEGER : DECIMAL)
    .transform(Number)
    .pipe(z.number().min(rule.min).max(rule.max))
    .safeParse(text);
  if (parsed.success) return parsed.data;
  problems.push(`${name} : nombre illisible ou hors des bornes (${rule.min} à ${rule.max})`);
  return rule.fallback;
}

/** La clé de Decart, lue SEULEMENT ici, et seulement pour le fournisseur « decart ». */
function readApiKey(source: LiveEnvSource, problems: string[]): string | null {
  const key = source.DECART_API_KEY;
  if (key && API_KEY.test(key)) return key;
  problems.push(key ? "DECART_API_KEY : forme invalide" : "DECART_API_KEY : absente (obligatoire avec TRYON_LIVE_PROVIDER=decart)");
  return null;
}

/** Réglages de la vidéo et du direct, vérifiés. `production` : le faux
 * fournisseur y est refusé (isProductionServer, config.ts). */
export function readLiveConfig(source: LiveEnvSource, production: boolean): LiveConfigState {
  const video = source.TRYON_VIDEO_ENABLED === true;
  const live = source.TRYON_LIVE_ENABLED === true;
  if (!video && !live) return { state: "off" };
  const problems: string[] = [];
  // Pas de fournisseur par défaut : allumer sans le choisir est un oubli.
  const provider = z.enum(LIVE_PROVIDER_NAMES).safeParse(source.TRYON_LIVE_PROVIDER?.trim());
  if (!provider.success) problems.push("TRYON_LIVE_PROVIDER : fournisseur absent ou inconnu (mock ou decart)");
  else if (provider.data === "mock" && production) problems.push("TRYON_LIVE_PROVIDER : le faux fournisseur est refusé en production");
  const config: LiveConfig = {
    provider: provider.data ?? "mock",
    apiKey: provider.data === "decart" ? readApiKey(source, problems) : null,
    video,
    live,
    monthlyBudgetUsd: readNumber("TRYON_LIVE_MONTHLY_BUDGET_USD", source.TRYON_LIVE_MONTHLY_BUDGET_USD, problems),
    videoPricePerSecondUsd: readNumber("TRYON_VIDEO_PRICE_PER_SECOND_USD", source.TRYON_VIDEO_PRICE_PER_SECOND_USD, problems),
    livePricePerSecondUsd: readNumber("TRYON_LIVE_PRICE_PER_SECOND_USD", source.TRYON_LIVE_PRICE_PER_SECOND_USD, problems),
    sessionMaxSeconds: readNumber("TRYON_LIVE_SESSION_MAX_SECONDS", source.TRYON_LIVE_SESSION_MAX_SECONDS, problems),
  };
  return problems.length > 0 ? { state: "invalid", problems } : { state: "ready", config };
}

interface WarnLog {
  warn(fields: Record<string, unknown>, message: string): void;
}

/** Une ligne de journal, une seule fois au démarrage, si les réglages sont
 * invalides : les variables à corriger, jamais leur valeur. */
export function logLiveConfigState(state: LiveConfigState, log: WarnLog): void {
  if (state.state === "invalid") log.warn({ problems: state.problems }, "Essayage vidéo et direct éteints : réglages invalides");
}
