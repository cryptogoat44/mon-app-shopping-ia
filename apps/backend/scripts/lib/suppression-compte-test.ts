// Suppression d'un compte de test par l'app elle-même (DELETE /api/me),
// comme « Supprimer mon compte » : fichiers, publications, commentaires…
// partent avec lui. Lot 5 : le mot de confirmation est obligatoire, et le
// serveur refuse un compte administrateur — le rôle du compte de test est
// alors retiré (spotto-dev uniquement), puis la suppression relancée.
// Utilisé par les vérifications à l'écran (site et iPhone).
import type { SupabaseClient } from "@supabase/supabase-js";
import { ACCOUNT_DELETION_WORDS, type DeleteAccountRequest } from "@monapp/shared-types";

const CORPS: DeleteAccountRequest = { confirmation: ACCOUNT_DELETION_WORDS.fr };

/** Vrai si le serveur a supprimé le compte ; sinon, à l'appelant de passer
 * par l'administration (qui, elle, laisse les fichiers). */
export async function supprimerCompteParLApp(apiUrl: string, admin: SupabaseClient, compte: { id: string; jeton: string }): Promise<boolean> {
  const supprimer = () =>
    fetch(`${apiUrl}/api/me`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${compte.jeton}`, "content-type": "application/json" },
      body: JSON.stringify(CORPS),
    }).catch(() => null);
  let reponse = await supprimer();
  if (reponse?.status === 409) {
    await admin.from("admins").delete().eq("user_id", compte.id);
    reponse = await supprimer();
  }
  return Boolean(reponse && (reponse.ok || reponse.status === 204));
}

/** Les buckets rangés par compte (`<compte>/…`) : la même liste que le serveur (src/lib/storage.ts,
 * USER_STORAGE_BUCKETS ; tests/parcoursIphoneDonnees.test.ts vérifie qu'elles restent les mêmes). Pas d'import du
 * serveur ici : son module lit et vérifie tout le .env au chargement. */
export const BUCKETS_DES_COMPTES = ["screenshots", "vault-media", "post-media", "avatars"] as const;

/** Ce que l'administration laisse quand la suppression par l'app a échoué (relecture finale du lot 8 : serveur local
 * injoignable) : les fichiers du compte, effacés ici dossier par dossier, par lots de 100. Rend le nombre de fichiers
 * (ou de dossiers illisibles) restés : 0, tout est parti. */
export async function viderDossiersDuCompte(admin: SupabaseClient, id: string): Promise<number> {
  let restes = 0;
  for (const bucket of BUCKETS_DES_COMPTES) {
    const stockage = admin.storage.from(bucket);
    // 100 lots au plus (10 000 fichiers) : jamais de boucle sans fin si le stockage dit « effacé » sans effacer.
    for (let lot = 0; lot < 100; lot += 1) {
      const { data, error } = await stockage.list(id, { limit: 100, offset: 0, sortBy: { column: "name", order: "asc" } });
      if (error || !data) {
        restes += 1;
        break;
      }
      // Un sous-dossier n'a pas d'identifiant (aucun aujourd'hui) : compté comme resté, une fois les fichiers partis.
      const fichiers = data.filter((entree) => entree.id !== null).map((entree) => `${id}/${entree.name}`);
      if (fichiers.length === 0) {
        restes += data.length;
        break;
      }
      if ((await stockage.remove(fichiers)).error) {
        restes += fichiers.length;
        break;
      }
      if (lot === 99) restes += 1;
    }
  }
  return restes;
}
