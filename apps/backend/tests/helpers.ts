import { createClient } from "@supabase/supabase-js";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { env } from "../src/env.js";
import { settleModerationFiles } from "../src/lib/moderationFiles.js";

if (!env.SUPABASE_ANON_KEY) {
  throw new Error(
    "SUPABASE_ANON_KEY doit être définie dans apps/backend/.env pour lancer les tests (voir .env.example)."
  );
}

// Client dédié à la connexion par mot de passe des utilisateurs de test —
// jamais le client service-role de l'app, sinon se connecter avec lui
// écraserait son contexte d'auth et toutes les requêtes admin suivantes
// tourneraient avec le rôle "authenticated" au lieu de "service_role".
const anonClient = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const TEST_PASSWORD = "TestPass123!";

let counter = 0;

function uniqueSuffix(): string {
  counter += 1;
  return (Date.now().toString(36) + counter.toString(36) + Math.random().toString(36).slice(2, 4)).slice(-10);
}

export interface TestUser {
  id: string;
  token: string;
  email: string;
  username: string;
}

export async function buildTestApp(): Promise<FastifyInstance> {
  const app = await buildApp({ logger: false });
  await app.ready();
  return app;
}

// Crée un vrai utilisateur Supabase (compte + profil + session) — le même
// motif que les scripts de QA manuels utilisés tout au long de cette
// session, formalisé ici pour être rejouable via `pnpm test`.
export async function createTestUser(app: FastifyInstance, label: string): Promise<TestUser> {
  return signInTestUser(await createTestUserWithoutSession(app, label));
}

/**
 * Un compte de test SANS connexion (jeton vide) : pour les tests qui créent
 * beaucoup de comptes d'un coup (listes de 35 membres), car le service de
 * connexion de Supabase limite le nombre de connexions par quelques minutes.
 * Les rares comptes qui doivent appeler l'API passent ensuite par
 * signInTestUser.
 */
export async function createTestUserWithoutSession(app: FastifyInstance, label: string): Promise<TestUser> {
  const suffix = uniqueSuffix();
  const email = `test-${label}-${suffix}@example.com`;
  const username = `t${label}${suffix}`.replace(/[^a-z0-9]/gi, "").toLowerCase().slice(0, 20);

  const { data, error } = await app.supabaseAdmin.auth.admin.createUser({
    email,
    password: TEST_PASSWORD,
    email_confirm: true,
  });
  if (error || !data.user) throw error ?? new Error("Échec de création de l'utilisateur de test.");

  const { error: profileError } = await app.supabaseAdmin
    .from("profiles")
    .update({ username, display_name: username })
    .eq("id", data.user.id);
  if (profileError) throw profileError;

  return { id: data.user.id, token: "", email, username };
}

/** Connecte un compte de test (créé avec ou sans session) et renvoie son jeton. */
export async function signInTestUser(user: TestUser): Promise<TestUser> {
  const { data: session, error: signInError } = await anonClient.auth.signInWithPassword({
    email: user.email,
    password: TEST_PASSWORD,
  });
  if (signInError || !session.session) throw signInError ?? new Error("Échec de connexion de l'utilisateur de test.");
  return { ...user, token: session.session.access_token };
}

export async function deleteTestUser(app: FastifyInstance, userId: string): Promise<void> {
  await app.supabaseAdmin.auth.admin.deleteUser(userId).catch(() => {});
}

export function authHeaders(token: string): { authorization: string } {
  return { authorization: `Bearer ${token}` };
}

/**
 * L'adresse d'origine d'une photo de nos membres, celle que garde la base. Avec la migration 0074 (« Photos vraiment
 * privées »), une réponse donne à la place une adresse signée, qui expire (lib/photoAddresses.ts) : un test qui veut savoir
 * QUEL fichier c'est, ou comparer avec la base, passe par ici. Sans 0074, l'adresse ne change pas.
 */
export function originalPhoto(url: string | null | undefined): string {
  if (!url) throw new Error("Image attendue");
  return url.replace("/storage/v1/object/sign/", "/storage/v1/object/public/").replace(/\?token=[^?]*$/, "");
}

/** Le nom du fichier de cette photo, dans le dossier de son auteur. */
export function photoFile(url: string | null | undefined): string {
  return originalPhoto(url).split("/").pop()!;
}

/**
 * La base des tests garde-t-elle 30 jours les images retirées (migration 0069, lib/moderationFiles.ts) ? Avec elle, une
 * décision est notée D'ABORD et le fichier suit, même si le stockage est en panne ; sans elle, le stockage en panne fait
 * tout refuser.
 */
export async function keepsRemovedFiles(): Promise<boolean> {
  const { data, error } = await createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } }).rpc("moderation_files_version");
  return !error && data === 1;
}

/** Le temps passe : les fichiers de cette personne encore à ranger sont repris tout de suite, comme au passage suivant du serveur. */
export async function retryFilesNow(app: FastifyInstance, userId: string): Promise<void> {
  const { error } = await app.supabaseAdmin.from("moderation_files").update({ next_try_at: new Date(0).toISOString() }).eq("user_id", userId);
  if (error) throw error;
  await settleModerationFiles(app);
}

// Construit un corps multipart/form-data à la main — aucune route testée
// ici ne l'exige typiquement via une bibliothèque cliente, mais les routes
// d'upload du backend (vault, posts, avatar...) n'acceptent que ce format.
export interface MultipartFile {
  fieldname: string;
  filename: string;
  contentType: string;
  data: Buffer;
}

export function buildMultipart(
  fields: Record<string, string>,
  file?: MultipartFile | MultipartFile[]
): { payload: Buffer; headers: { "content-type": string } } {
  const boundary = `testboundary${uniqueSuffix()}`;
  const parts: Buffer[] = [];

  for (const [name, value] of Object.entries(fields)) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  }

  for (const part of file === undefined ? [] : Array.isArray(file) ? file : [file]) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${part.fieldname}"; filename="${part.filename}"\r\nContent-Type: ${part.contentType}\r\n\r\n`
      )
    );
    parts.push(part.data);
    parts.push(Buffer.from("\r\n"));
  }

  parts.push(Buffer.from(`--${boundary}--\r\n`));

  return { payload: Buffer.concat(parts), headers: { "content-type": `multipart/form-data; boundary=${boundary}` } };
}
