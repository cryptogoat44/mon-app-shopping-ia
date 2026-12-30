import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import multipart from "@fastify/multipart";
import tryonRoutes from "../src/routes/tryon.js";
import tryonLiveRoutes from "../src/routes/tryonLive.js";
import rateLimitPlugin from "../src/plugins/rateLimit.js";
import { MULTIPART_LIMITS } from "../src/lib/multipartErrors.js";
import { isErrorBody, localizeMessage } from "../src/lib/messages.js";
import { requestLocale } from "../src/lib/locale.js";
import { LOG_REDACT_PATHS, MASKED_DATA, requestLogFields, scrubLogLine, withoutErrorDetails } from "../src/lib/logPrivacy.js";
import { DEFAULT_FASHN_API_BASE_URL, TRYON_CONSENT_VERSION, type TryonConfig, type TryonConfigState } from "../src/lib/tryon/config.js";
import { TRYON_LIVE_CONSENT_VERSION, type LiveConfig, type LiveConfigState } from "../src/lib/tryon/liveConfig.js";
import { storedLiveConsent } from "../src/lib/tryon/liveConsent.js";
import type { LiveTryonProvider } from "../src/lib/tryon/live.js";
import { FakeProvider } from "../src/lib/tryon/providers/fake.js";
import { MockLiveProvider } from "../src/lib/tryon/providers/liveMock.js";
import type { PictureCheckState } from "../src/lib/tryon/pictureCheck.js";
import type { TryOnProvider } from "../src/lib/tryon/provider.js";
import { fakeSupabase, type FakeDbOptions, type Row } from "./fakeSupabase.js";
import { formulasRpc, type FakeFormula, type FakeFormulasOptions } from "./fakeTryonFormules.js";

// Banc d'essai commun aux tests de l'essayage avec les trois formules
// (migration 0063) : une fausse base en mémoire, l'app réduite aux routes de
// l'essayage avec le journal de production, et des clips MP4 ou MOV fabriqués
// ici (des en-têtes seulement, aucune vraie vidéo). Aucun réseau.

export const USER = "a0000000-0000-4000-8000-000000000001";
export const OTHER = "b0000000-0000-4000-8000-000000000002";
const SEARCH = "5e000000-0000-4000-8000-000000000001";
const OTHER_SEARCH = "5e000000-0000-4000-8000-000000000002";
export const DRESS = "11000000-0000-4000-8000-000000000001";
export const JEANS = "11000000-0000-4000-8000-000000000002";
export const BIKINI = "11000000-0000-4000-8000-000000000003";
export const BODY = "11000000-0000-4000-8000-000000000004";
export const SHOES = "11000000-0000-4000-8000-000000000005";
export const NAMELESS = "11000000-0000-4000-8000-000000000006";
export const NOT_MINE = "11000000-0000-4000-8000-000000000007";
export const NO_IMAGE = "11000000-0000-4000-8000-000000000008";
/** 30 décembre 2026, 13 h à Paris ; la période du membre finit le 12 janvier. */
export const NOW = new Date("2026-12-30T12:00:00.000Z");
export const PERIOD_END = "2027-01-12T09:30:00.000Z";

export const CONFIG: TryonConfig = {
  provider: "fake",
  apiKey: null,
  apiBaseUrl: DEFAULT_FASHN_API_BASE_URL,
  freePerMonth: 5,
  bonusPerPurchase: 5,
  bonusValidityDays: 365,
  requireBuyLink: true,
  monthlyBudgetUsd: 100,
  alertThreshold: 0.8,
  pricePerCreditUsd: 0.075,
  minProviderCredits: 20,
  timeZone: "Europe/Paris",
};
export const LIVE_CONFIG: LiveConfig = {
  provider: "mock",
  apiKey: null,
  video: true,
  live: true,
  monthlyBudgetUsd: 100,
  videoPricePerSecondUsd: 0.04,
  livePricePerSecondUsd: 0.02,
  sessionMaxSeconds: 180,
};

export const GRATUIT: FakeFormula = { formula: "gratuit", photos: 5, videos: 0, liveSeconds: 0, periodStart: "2026-12-12T09:30:00.000Z", periodEnd: PERIOD_END };
export const VIDEO: FakeFormula = { ...GRATUIT, formula: "video", photos: 100, videos: 30 };
export const MIROIR: FakeFormula = { ...GRATUIT, formula: "miroir", photos: 200, videos: 50, liveSeconds: 1800 };

export type Fake = ReturnType<typeof fakeSupabase>;

/** Une horloge que le test avance. */
export function clock(start = NOW) {
  let at = start.getTime();
  return { now: () => new Date(at), advance: (seconds: number) => void (at += seconds * 1000) };
}

export interface BenchSetup {
  formula?: FakeFormula;
  now?: () => Date;
  db?: FakeDbOptions;
  rpc?: Partial<FakeFormulasOptions>;
  flag?: boolean;
  /** Profil du membre ; null : aucun. Par défaut : majeur, les deux consentements donnés. */
  profile?: Row | null;
  /** Le pays gardé avec le compte (0073) ; null : aucun. Par défaut la France, seule ouverte à la vidéo et au miroir. */
  country?: string | null;
}

export const BOTH_CONSENTS: Row = {
  age_status: "adult",
  age_checked_at: NOW.toISOString(),
  consent_version: TRYON_CONSENT_VERSION,
  consent_accepted_at: NOW.toISOString(),
  consent_withdrawn_at: null,
  // Un accord par mode, gardés ensemble (30 décembre 2026) : ici, la vidéo et le direct.
  live_consent_version: storedLiveConsent(TRYON_LIVE_CONSENT_VERSION, ["video", "live"]),
  live_consent_accepted_at: NOW.toISOString(),
  live_consent_withdrawn_at: null,
};

export function database(setup: BenchSetup = {}) {
  let fake!: Fake;
  const { rpc, calls } = formulasRpc(() => fake, { formula: () => setup.formula ?? MIROIR, now: setup.now ?? (() => NOW), ...setup.rpc });
  // Comme la vraie table : une alerte par sorte et par mois (unique, 23505).
  const failWrite: FakeDbOptions["failWrite"] = (name, action, values) => {
    const written = values as Row | null;
    const known = name === "tryon_alerts" && action === "insert" && fake.table(name).some((row) => row.kind === written?.kind && row.period === written?.period);
    return known ? { code: "23505", message: "déjà enregistrée" } : (setup.db?.failWrite?.(name, action, values) ?? null);
  };
  fake = fakeSupabase({ ...setup.db, failWrite, rpc });
  fake.table("feature_flags").push({ key: "tryon", enabled: setup.flag ?? true, updated_at: NOW.toISOString() });
  if (setup.country !== null) for (const user_id of [USER, OTHER]) fake.table("member_country").push({ user_id, country: setup.country ?? "FR" });
  fake.table("product_searches").push({ id: SEARCH, user_id: USER }, { id: OTHER_SEARCH, user_id: OTHER });
  const piece = (id: string, product_name: string, fields: Row = {}) => ({
    id,
    search_id: SEARCH,
    product_name,
    image_url: "https://encrypted-tbn0.gstatic.com/images?q=tbn:piece",
    image_hd_url: `https://boutique.example/images/${id}.jpg`,
    merchant_url: `https://boutique.example/produit/${id}`,
    ...fields,
  });
  fake.table("product_matches").push(
    piece(DRESS, "Robe longue satinée"),
    piece(JEANS, "Jean slim body fit"),
    piece(BIKINI, "Bikini triangle à nouer"),
    piece(BODY, "Body manches longues"),
    piece(SHOES, "Baskets en cuir"),
    piece(NAMELESS, "Rosalie rouge T38"),
    piece(NOT_MINE, "Robe courte", { search_id: OTHER_SEARCH }),
    piece(NO_IMAGE, "Robe droite", { image_url: "http://boutique.example/robe.jpg", image_hd_url: null })
  );
  const profile = setup.profile === undefined ? BOTH_CONSENTS : setup.profile;
  if (profile) fake.table("tryon_profiles").push({ user_id: USER, ...profile });
  return Object.assign(fake, { calls, events: () => fake.table("tryon_events") });
}

export type Bench = ReturnType<typeof database>;

export interface AppSetup {
  config?: TryonConfigState;
  live?: LiveConfigState;
  provider?: LiveTryonProvider;
  photoProvider?: TryOnProvider;
  /** Contrôle des images : éteint par défaut. */
  pictureCheck?: PictureCheckState;
  minimumAge?: 15 | 18;
  now?: () => Date;
  userId?: string;
  lines?: string[];
}

/** L'app réduite aux routes de l'essayage (photo, vidéo, direct). */
export async function tryonBench(fake: Fake, setup: AppSetup = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: "info",
      stream: { write: (line: string) => void setup.lines?.push(line) },
      redact: { paths: LOG_REDACT_PATHS, censor: MASKED_DATA },
      serializers: { req: requestLogFields },
      formatters: { log: withoutErrorDetails },
      hooks: { streamWrite: scrubLogLine },
    },
  });
  await app.register(multipart, { limits: MULTIPART_LIMITS });
  app.decorate("supabaseAdmin", fake.db as unknown as FastifyInstance["supabaseAdmin"]);
  app.decorateRequest("user", null);
  app.decorate("requireAuth", async (request: FastifyRequest) => {
    request.user = { id: (request.headers["x-membre"] as string | undefined) ?? setup.userId ?? USER, email: null };
  });
  app.decorate("requireActiveAccount", async () => {});
  app.addHook("preSerialization", async (request, reply, payload) =>
    reply.statusCode < 400 || !isErrorBody(payload) ? payload : { ...payload, message: localizeMessage(payload.message, reply.statusCode, requestLocale(request)) }
  );
  await app.register(rateLimitPlugin);
  const common = {
    configState: setup.config ?? ({ state: "ready", config: CONFIG } as const),
    liveState: setup.live ?? ({ state: "ready", config: LIVE_CONFIG } as const),
    minimumAge: setup.minimumAge ?? (18 as const),
    now: setup.now ?? (() => NOW),
  };
  await app.register(tryonRoutes, { ...common, provider: setup.photoProvider ?? new FakeProvider(), pictureCheck: setup.pictureCheck ?? { state: "off" } });
  await app.register(tryonLiveRoutes, { ...common, provider: setup.provider ?? new MockLiveProvider() });
  await app.ready();
  return app;
}

/** Un formulaire multipart : des champs, puis un fichier. */
export function form(fields: Record<string, string>, file: { name: string; type: string; bytes: Buffer }) {
  const boundary = "limiteDeTestEssayage";
  const parts: Buffer[] = Object.entries(fields).map(([name, value]) => Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${file.name}"; filename="fichier"\r\nContent-Type: ${file.type}\r\n\r\n`), file.bytes, Buffer.from("\r\n"));
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { payload: Buffer.concat(parts), headers: { "content-type": `multipart/form-data; boundary=${boundary}` } };
}

// ---- Clips fabriqués ----

const u32 = (...values: number[]) => {
  const bytes = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => bytes.writeUInt32BE(value >>> 0, index * 4));
  return bytes;
};

export function box(type: string, ...content: Buffer[]): Buffer {
  const body = Buffer.concat(content);
  return Buffer.concat([u32(body.length + 8), Buffer.from(type, "latin1"), body]);
}

export interface ClipOptions {
  seconds?: number;
  brand?: string;
  /** Durée de la piste, si elle diffère de celle de l'en-tête. */
  trackSeconds?: number;
  frames?: number;
  /** Version 1 : durées sur 64 bits. */
  wide?: boolean;
  handler?: string;
  /** moov avant les images (« fast start ») ; par défaut après, comme un iPhone. */
  moovFirst?: boolean;
  /** Poids des images. */
  padding?: number;
  /** Liste de montage de la piste : durée (s) et vitesse de chaque morceau. */
  edits?: { seconds: number; rate?: number }[];
  /** Comme un iPhone : une piste son, une piste de lieu, le modèle et la date. */
  iphone?: boolean;
}

/** Ce qu'une vidéo d'iPhone dit en plus de ses images, et qui ne doit pas partir. */
export const IPHONE_TRACES = ["iPhone 17 Pro", "+48.8566+002.3522/", "2026-12-30T10:12:00", "paroles enregistrees"];

/** mvhd ou mdhd : version, dates, échelle, durée. */
export function timeBox(type: string, scale: number, units: number, wide = false): Buffer {
  const tail = Buffer.alloc(type === "mvhd" ? 80 : 4);
  return wide ? box(type, u32(1 << 24, 0, 0, 0, 0, scale, 0, units), tail) : box(type, u32(0, 0, 0, scale, units), tail);
}

export function clip(options: ClipOptions = {}): Buffer {
  const seconds = options.seconds ?? 8;
  const trackSeconds = options.trackSeconds ?? seconds;
  const frames = options.frames ?? Math.round(trackSeconds * 30);
  const images = Buffer.alloc(options.padding ?? 64, 7);
  const traces = options.iphone ? IPHONE_TRACES.map((text) => Buffer.from(text, "latin1")) : [];
  const dates = options.iphone ? 0xe5d0a1b2 : 0;

  /** Une piste : ses temps, ses données rangées en un seul morceau à cette adresse. */
  const track = (handler: string, at: number, size: number, count: number, ...extra: Buffer[]) =>
    box(
      "trak",
      box("tkhd", u32(0, dates, dates), Buffer.alloc(72)),
      ...extra,
      box(
        "mdia",
        timeBox("mdhd", 600, Math.round(trackSeconds * 600), options.wide),
        box("hdlr", u32(0, 0), Buffer.from(handler, "latin1"), Buffer.alloc(13)),
        box(
          "minf",
          box(
            "stbl",
            box("stts", u32(0, 1, count, count === 0 ? 0 : Math.round((trackSeconds * 600) / count))),
            box("stsz", count === 0 ? u32(0, 0, 0) : u32(0, 0, 1, size)),
            box("stsc", u32(0, 1, 1, 1, 1)),
            box("stco", u32(0, 1, at))
          )
        )
      )
    );
  const edits = options.edits?.map(({ seconds: length, rate }) => u32(Math.round(length * 1000), 0, Math.round((rate ?? 1) * 0x10000)));
  const edts = edits ? [box("edts", box("elst", u32(0, edits.length), ...edits))] : [];
  const header = (dataAt: number) =>
    box(
      "moov",
      timeBox("mvhd", 1000, Math.round(seconds * 1000), options.wide),
      // Le son d'abord, comme beaucoup d'appareils : la piste vidéo n'est pas toujours la première.
      ...(options.iphone ? [track("soun", dataAt + images.length + sizeUntil(traces, 3), traces[3]!.length, 1)] : []),
      track(options.handler ?? "vide", dataAt, images.length, frames, ...edts),
      ...(options.iphone ? [track("meta", dataAt + images.length + sizeUntil(traces, 1), traces[1]!.length, 1), box("meta", ...traces.slice(0, 3)), box("udta", box("\u00a9xyz", traces[1]!))] : [])
    );
  const mdat = box("mdat", images, ...traces);
  const ftyp = box("ftyp", Buffer.from(options.brand ?? "mp42", "latin1"), u32(0), Buffer.from("isommp42", "latin1"));
  if (!options.moovFirst) return Buffer.concat([ftyp, mdat, header(ftyp.length + 8)]);
  return Buffer.concat([ftyp, header(ftyp.length + header(0).length + 8), mdat]);
}

const sizeUntil = (parts: readonly Buffer[], index: number) => parts.slice(0, index).reduce((sum, part) => sum + part.length, 0);
