import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Profile } from "@monapp/shared-types";
import { createKnownProfileStore, KNOWN_PROFILE_KEY, parseKnownProfile, serializeKnownProfile, type KnownProfileStorage } from "../src/lib/known-profile";
import { resolveRootRoute } from "../src/lib/root-route";

// Analyse « fluidité » du 16 décembre 2026 (point « must ») : l'app ne reste plus figée derrière l'écran de démarrage
// jusqu'à la réponse du serveur (15 s quand il dort). Le dernier profil réellement chargé de ce compte, complet, est
// gardé sur le téléphone et ouvre l'app tout de suite ; le serveur est relu derrière. Les règles de la session ne
// changent pas : ROB-01 (jamais « Dernière étape » sur un profil qui n'a pas été chargé), refus confirmé par Supabase
// = déconnexion, rien pour un autre compte, rien gardé après la déconnexion, jamais le rôle d'administrateur.

const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
/** Code sans ses commentaires. */
const code = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

function profile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: "u1",
    username: "camille",
    displayName: "Camille",
    avatarUrl: null,
    bio: null,
    locale: "fr",
    defaultPrivacy: "followers",
    followersCount: 3,
    followingCount: 4,
    postsCount: 5,
    createdAt: "2026-09-01T00:00:00.000Z",
    updatedAt: "2026-09-01T00:00:00.000Z",
    isAdmin: false,
    pieceSendsFrom: "following",
    messagesFrom: "everyone",
    ...overrides,
  };
}

function memoryStorage(initial: Record<string, string> = {}): KnownProfileStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    async getItem(key) {
      return key in data ? data[key]! : null;
    },
    async setItem(key, value) {
      data[key] = value;
    },
    async removeItem(key) {
      delete data[key];
    },
  };
}

describe("le profil gardé (lib/known-profile.ts)", () => {
  it("relu pour le même compte, tel quel, sauf le rôle d'administrateur (jamais repris du téléphone)", () => {
    const raw = serializeKnownProfile(profile({ isAdmin: true, bio: "Vintage" }))!;
    expect(parseKnownProfile(raw, "u1")).toEqual({ ...profile({ bio: "Vintage" }), isAdmin: false });
  });

  it("refusé : un autre compte, un profil incomplet, un format inconnu ou abîmé", () => {
    const raw = serializeKnownProfile(profile())!;
    expect(parseKnownProfile(raw, "u2")).toBeNull();
    expect(parseKnownProfile(raw, "")).toBeNull();
    expect(serializeKnownProfile(profile({ username: null }))).toBeNull();
    const incomplete = JSON.stringify({ v: 1, owner: "u1", profile: profile({ username: null }) });
    expect(parseKnownProfile(incomplete, "u1")).toBeNull();
    expect(parseKnownProfile(JSON.stringify({ v: 2, owner: "u1", profile: profile() }), "u1")).toBeNull();
    // L'identifiant du profil doit être celui du compte gardé.
    expect(parseKnownProfile(JSON.stringify({ v: 1, owner: "u1", profile: profile({ id: "u2" }) }), "u1")).toBeNull();
    expect(parseKnownProfile(JSON.stringify({ v: 1, owner: "u1", profile: { id: "u1", username: "camille" } }), "u1")).toBeNull();
    expect(parseKnownProfile("{pas du json", "u1")).toBeNull();
    expect(parseKnownProfile(null, "u1")).toBeNull();
  });

  it("ROB-01 tient : un profil gardé est complet, donc il ouvre l'app et jamais « Dernière étape »", () => {
    const kept = parseKnownProfile(serializeKnownProfile(profile())!, "u1");
    expect(resolveRootRoute({ session: { user: { id: "u1" } }, profileStatus: "ready", profile: kept })).toBe("app");
  });

  it("le stockage : gardé, relu, effacé à la déconnexion ; un autre compte ou personne de connecté l'efface", async () => {
    const storage = memoryStorage();
    const store = createKnownProfileStore(storage);
    await store.keep(profile());
    expect(await store.read("u1")).toMatchObject({ id: "u1", username: "camille" });
    expect(await store.read("u2")).toBeNull();
    await store.keepOnly("u1");
    expect(storage.data[KNOWN_PROFILE_KEY]).toBeDefined();
    await store.keepOnly("u2");
    expect(storage.data[KNOWN_PROFILE_KEY]).toBeUndefined();
    await store.keep(profile());
    await store.keepOnly(null);
    expect(storage.data[KNOWN_PROFILE_KEY]).toBeUndefined();
    await store.keep(profile());
    await store.clear();
    expect(await store.read("u1")).toBeNull();
    // Un profil devenu incomplet au serveur efface ce qui était gardé.
    await store.keep(profile());
    await store.keep(profile({ username: null }));
    expect(storage.data[KNOWN_PROFILE_KEY]).toBeUndefined();
  });

  it("le site : rien n'est lu ni gardé (il garde son écran d'attente) ; ce qui resterait est effacé", async () => {
    const storage = memoryStorage({ [KNOWN_PROFILE_KEY]: serializeKnownProfile(profile())! });
    const store = createKnownProfileStore(storage, false);
    expect(await store.read("u1")).toBeNull();
    await store.keep(profile({ id: "u3", username: "x" }));
    expect(JSON.parse(storage.data[KNOWN_PROFILE_KEY]!).owner).toBe("u1");
    await store.clear();
    expect(storage.data[KNOWN_PROFILE_KEY]).toBeUndefined();
    expect(code("src/lib/known-profile-store.ts")).toContain('createKnownProfileStore(AsyncStorage, Platform.OS !== "web")');
  });
});

describe("la session (lib/auth-context.tsx) : l'app s'ouvre avec le profil gardé, le serveur relu derrière", () => {
  const auth = code("src/lib/auth-context.tsx");
  const load = auth.slice(auth.indexOf("const loadProfile = useCallback("), auth.indexOf("}, []);", auth.indexOf("const loadProfile = useCallback(")));

  it("seulement à l'ouverture (« loading »), pour le compte de la session ; jamais pour « Réessayer »", () => {
    // Formules (30 décembre 2026) : la dernière formule est lue en même temps que lui (tests/formule-connue.test.ts), sans attendre de plus.
    expect(load).toContain('const [known, formula] = initialStatus === "loading" && owner ? await Promise.all([knownProfile.read(owner), knownMembership.read(owner)]) : [null, null];');
    expect(load).toMatch(/if \(isStale\(\)\) return;\s+if \(owner\) recallMembership\(owner, formula\);\s+if \(known\) \{\s+setProfile\(known\);\s+setProfileStatus\("ready"\);\s+\}/);
    expect(auth).toContain('loadProfile("loading", userId);');
    expect(auth).toContain('loadProfile("retrying");');
  });

  it("le profil du serveur remplace le profil gardé et est gardé à son tour (et à chaque rafraîchissement)", () => {
    expect(load).toMatch(/setProfile\(nextProfile\);[\s\S]*?setProfileStatus\("ready"\);\s+void knownProfile\.keep\(nextProfile\)/);
    const refresh = auth.slice(auth.indexOf("const refreshProfile = useCallback("), auth.indexOf("const patchProfile = useCallback("));
    expect(refresh).toContain("void knownProfile.keep(nextProfile).catch(() => {});");
  });

  it("ouverte avec le profil gardé : ni écran d'attente ni « injoignable » pendant les essais ; un refus confirmé déconnecte toujours", () => {
    expect(load).toContain("if (isStale() || known) return;");
    expect(load).toContain('} else if (!known) setProfileStatus("failed");');
    // Le refus confirmé par Supabase : la déconnexion d'avant, profil gardé ou non.
    const rejected = load.slice(load.indexOf("if (rejected) {"), load.indexOf('} else if (!known) setProfileStatus("failed");'));
    expect(rejected).toContain('await supabase.auth.signOut({ scope: "local" });');
    expect(rejected).not.toContain("known");
    expect(load).toMatch(/console\.error\("Impossible de charger le profil", error\);\s+if \(known\) return;/);
  });

  it("effacé à la déconnexion (et à la suppression du compte), et pour tout autre compte ou personne de connecté", () => {
    const close = auth.slice(auth.indexOf("const closeSession = useCallback("), auth.indexOf("const signOut = useCallback("));
    expect(close).toContain("await knownProfile.clear().catch(() => {});");
    expect(close.indexOf("await knownProfile.clear()")).toBeLessThan(close.indexOf("supabase.auth.signOut("));
    expect(auth).toContain("void knownProfile.keepOnly(current).catch(() => {});");
  });
});
