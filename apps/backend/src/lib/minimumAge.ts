// L'âge minimum à l'inscription, selon le pays (décision du fondateur, 30
// décembre 2026) : 18 ans aux États-Unis, 15 ailleurs (MINIMUM_AGE_BY_COUNTRY,
// paquet partagé, la seule table). Le pays : lib/memberCountry.ts, un seul signe
// suffit. Une déclaration, pas une vérification : la personne certifie son âge.
//
// Seulement pour s'inscrire : un compte déjà complet n'est jamais bloqué ici.
import type { FastifyInstance, FastifyRequest } from "fastify";
import { APP_BUILD_HEADER, MINIMUM_AGE, ageDeclarationVersion, minimumAgeFor } from "@monapp/shared-types";
import { buildFromHeader, isBelowMinimum } from "./appVersion.js";
import { hasCurrentConsent } from "./consents.js";
import { memberCountries } from "./memberCountry.js";

/** 403 : la déclaration porte sur un âge plus bas que celui demandé dans ce
 * pays (app ancienne, ou pays appris après coup). */
export const MINIMUM_AGE_REQUIRED = { error: "minimum_age", message: "Dans votre pays, l'âge minimum pour s'inscrire est plus élevé. Confirmez votre âge pour continuer." } as const;

/** Premier build de l'app iPhone qui sait demander 18 ans. Avant lui (TestFlight seulement, jamais dans l'App Store), l'app
 * ne propose que « 15 ans » et montrerait « Une erreur est survenue » à chaque essai : la règle de tous y reste. Dès que ce
 * build est téléchargeable, APP_MIN_IOS_BUILD (Render) ferme les précédents. Le site, lui, suit toujours la règle. */
export const AGE_BY_COUNTRY_MIN_BUILD = 17;

/** L'âge demandé à cette personne. Pays illisible : une erreur, l'inscription se refait. */
export async function minimumAgeOf(fastify: FastifyInstance, request: FastifyRequest, userId: string): Promise<number> {
  if (isBelowMinimum(buildFromHeader(request.headers[APP_BUILD_HEADER]), AGE_BY_COUNTRY_MIN_BUILD)) return MINIMUM_AGE;
  return minimumAgeFor(await memberCountries(fastify, request, userId));
}

/** Vrai si un compte encore sans nom (l'inscription n'est pas finie) n'a pas
 * certifié l'âge demandé dans son pays. Là où cet âge est celui de tous (15
 * ans), rien n'est lu et rien ne change. */
export async function signupAgeMissing(fastify: FastifyInstance, request: FastifyRequest, userId: string): Promise<boolean> {
  const age = await minimumAgeOf(fastify, request, userId);
  if (age <= MINIMUM_AGE) return false;
  const { data, error } = await fastify.supabaseAdmin.from("profiles").select("username").eq("id", userId).maybeSingle();
  if (error) throw new Error("Profil illisible");
  if ((data as { username: string | null } | null)?.username) return false;
  return !(await hasCurrentConsent(fastify, userId, "age_declaration", [ageDeclarationVersion(age)]));
}
