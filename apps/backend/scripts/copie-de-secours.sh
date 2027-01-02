#!/bin/bash
# Copie de secours de la base de production (spotto-prod), sur le Mac.
#
#   bash apps/backend/scripts/copie-de-secours.sh
#
# L'offre gratuite de Supabase ne garde AUCUNE sauvegarde : cette copie est le
# seul retour possible avant une migration. Elle LIT la base, n'y change rien.
# Même méthode que le 15 novembre 2026 (pg_dump, par l'adresse « Session
# pooler »), en plus simple : le mot de passe est demandé à l'écran, caché, et
# n'est écrit nulle part.
#
# La copie contient les données des membres (e-mails, messages) : elle va dans
# ~/Spotto-copies-de-secours, lisible par ce seul compte du Mac, hors du Bureau
# et de Documents (iCloud et OneDrive les recopient souvent en ligne).
# Les photos n'y sont pas : elles sont dans le stockage (SAUVEGARDE-PHOTOS.md).
#
# Écrit pour le bash du Mac (3.2).
set -u
umask 077

arret() { echo; echo "ARRÊT : $1"; echo "Rien n'a été changé dans la base."; exit 1; }

ICI="$(cd "$(dirname "$0")" && pwd)"
REF="$(sed -n 's/^export const PROD_PROJECT_REF = "\([a-z]*\)".*/\1/p' "$ICI/lib/dev-database.ts" 2>/dev/null)"
[ -n "$REF" ] || arret "le repère de la base de production est introuvable (scripts/lib/dev-database.ts)."

# Les outils de PostgreSQL : dans le chemin habituel, ou là où Homebrew les range.
for d in /opt/homebrew/opt/libpq/bin /usr/local/opt/libpq/bin; do
  if [ -d "$d" ]; then PATH="$PATH:$d"; fi
done
if ! command -v pg_dump >/dev/null 2>&1 || ! command -v pg_restore >/dev/null 2>&1; then
  arret "il manque l'outil de copie. Installez-le avec : brew install libpq"
fi

echo "Copie de secours de spotto-prod (lecture seule)."
echo
echo "1. Dans Supabase, projet spotto-prod : bouton « Connect », puis « Session pooler »."
echo "2. Copiez la ligne qui commence par postgresql:// et collez-la ici telle quelle,"
echo "   avec [YOUR-PASSWORD] dedans. N'y mettez pas le mot de passe."
echo
printf "Ligne copiée : "
IFS= read -r LIGNE || LIGNE=""
LIGNE="$(printf '%s' "$LIGNE" | tr -d "[:space:]\"'")"

# On n'en garde que l'hôte : tout le reste est connu d'avance.
case "$LIGNE" in
  postgresql://postgres."$REF":*@*|postgres://postgres."$REF":*@*|postgresql://postgres."$REF"@*|postgres://postgres."$REF"@*) ;;
  *) arret "cette ligne n'est pas celle de la base de production (bon projet ? bien « Session pooler » ?)." ;;
esac
FIN="${LIGNE##*@}"
LIGNE=""
HOTE="${FIN%%[:/]*}"
if ! printf '%s' "$HOTE" | grep -Eq '^aws-[0-9]+-[a-z0-9-]+\.pooler\.supabase\.com$'; then
  arret "l'adresse ne ressemble pas à un « Session pooler » de Supabase."
fi
case "$FIN" in
  "$HOTE":5432/postgres*) ;;
  *) arret "il faut « Session pooler » (port 5432), pas « Transaction pooler » (port 6543)." ;;
esac

printf "Mot de passe de la base (rien ne s'affiche, c'est normal) : "
IFS= read -rs MOT || MOT=""
echo
[ -n "$MOT" ] || arret "aucun mot de passe."

DOSSIER="$HOME/Spotto-copies-de-secours"
mkdir -p "$DOSSIER" && chmod 700 "$DOSSIER" || arret "impossible de créer le dossier $DOSSIER."
FICHIER="$DOSSIER/spotto-prod-$(date +%Y-%m-%d-%H%M%S).dump"
trap 'rm -f "$FICHIER.encours"' EXIT
trap 'exit 130' INT TERM

echo "Copie en cours, une minute environ…"
ERREUR="$(PGPASSWORD="$MOT" pg_dump "postgresql://postgres.$REF@$HOTE:5432/postgres?sslmode=require" \
  --format=custom --no-owner --no-privileges \
  --exclude-schema='pgsodium|pgsodium_masks|vault|supabase_functions|realtime|graphql|graphql_public|net|pgbouncer|extensions|_realtime|_analytics' \
  --file "$FICHIER.encours" 2>&1)"
CODE=$?
MOT=""
if [ "$CODE" -ne 0 ]; then
  case "$ERREUR" in
    *"password authentication failed"*|*"Wrong password"*) arret "mot de passe refusé. C'est celui de la base (Supabase, « Database », « Reset database password »), pas celui de votre compte." ;;
    *"server version mismatch"*) arret "l'outil de copie est trop ancien. Mettez-le à jour avec : brew upgrade libpq" ;;
    *"could not translate host name"*|*"timeout"*|*"Connection refused"*) arret "la base ne répond pas. Vérifiez la connexion internet, puis recommencez." ;;
    *) arret "la copie a échoué. Première ligne de l'erreur, à donner à Claude : $(printf '%s\n' "$ERREUR" | head -1 | sed "s/$REF/<projet>/g; s/$HOTE/<adresse>/g")" ;;
  esac
fi

# Une copie qu'on n'a pas relue n'est pas une copie.
LISTE="$(pg_restore --list "$FICHIER.encours" 2>/dev/null)" || arret "la copie ne se relit pas."
TABLES="$(printf '%s\n' "$LISTE" | grep -c 'TABLE DATA public ')"
for t in "public profiles" "public product_searches" "public messages" "public consents" "auth users"; do
  printf '%s\n' "$LISTE" | grep -q "TABLE DATA $t " || arret "la table « ${t#* } » manque dans la copie."
done
[ "$TABLES" -ge 30 ] || arret "la copie n'a que $TABLES tables de Spotto (30 au moins attendues)."
COMPTES="$(pg_restore --data-only --schema=public --table=profiles --file=- "$FICHIER.encours" 2>/dev/null | awk '/^COPY /{dans=1; next} /^\\\.$/{dans=0} dans{n++} END{print n+0}')"
[ "$COMPTES" -ge 1 ] || arret "aucun compte dans la copie."

mv "$FICHIER.encours" "$FICHIER" || arret "impossible d'enregistrer la copie."
echo
echo "COPIE FAITE ET RELUE"
echo "  Tables de Spotto : $TABLES"
echo "  Comptes : $COMPTES"
echo "  Taille : $(($(wc -c < "$FICHIER") / 1024)) Ko"
echo "  Fichier : Spotto-copies-de-secours/$(basename "$FICHIER"), dans votre dossier personnel"
echo
echo "Gardez ce fichier sur ce Mac seulement : il contient les données des membres."
echo "Supprimez-le au bout de 30 jours."
