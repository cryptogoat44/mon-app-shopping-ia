-- Essai de la migration 0070 (session, codes, journal, arrêt, absence). À lancer
-- sur une base d'ESSAI seulement (jamais spotto-prod) : tout se passe dans une
-- transaction annulée à la fin, rien ne reste. Résultat attendu : « ESSAI 0070 :
-- tout est bon » dans les messages, et aucune erreur.
begin;
do $$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  t text[] := array(select repeat(chr(96 + n), 64) from generate_series(1, 6) n);
  g text := repeat('0', 64);
  g2 text := repeat('1', 64);
  r record;
  v bigint;
  v_first bigint;
  v_post uuid;
  k integer;
begin
  insert into auth.users (id, email) values (a, 'essai70-a@exemple.invalid'), (b, 'essai70-b@exemple.invalid');
  update auth.users set encrypted_password = 'version-chiffree-1' where id = a;
  insert into admins (user_id) values (a);
  -- Un état propre, quoi qu'il y ait dans la base d'essai (annulé à la fin).
  update admin_state set site_open = true, attempts = 0, locked_until = null, absence_since = null, absence_until = null, stopped_at = null, morning_on = null, evening_on = null;
  update admin_sessions set closed_at = now(), closed_reason = 'essai' where closed_at is null;
  delete from admin_hits;

  set local role service_role;

  -- 1. Le serveur lit, et n'écrit que par les fonctions.
  for k in 1..7 loop
    begin
      case k
        when 1 then update admin_journal set outcome = 'done';
        when 2 then delete from admin_journal;
        when 3 then truncate admin_journal, admin_journal_targets;
        when 4 then insert into admin_journal (n, kind, action, outcome) values (999999, 'g', 'faux', 'done');
        when 5 then update admin_state set site_open = true;
        when 6 then update admin_sessions set expires_at = now() + interval '1 day';
        else delete from admin_journal_targets;
      end case;
      raise exception 'ESSAI : écriture % permise au serveur', k;
    exception when insufficient_privilege then null;
    end;
  end loop;

  -- 2. Le compte : inscrit d'un seul côté, rien ; l'empreinte suit le mot de passe.
  assert (select count(*) from admin_account_check(b)) = 0, 'un membre : rien';
  select * into r from admin_account_check(a);
  assert r.registered and r.password_mark ~ '^[0-9a-f]{32}$', 'le compte et son empreinte';
  reset role;
  update auth.users set encrypted_password = 'version-chiffree-2' where id = a;
  set local role service_role;
  assert (select password_mark from admin_account_check(a)) <> r.password_mark, 'mot de passe changé : autre empreinte';

  -- 3. La session : ouverte, une seule, liée au laissez-passer.
  assert (select verdict from admin_enter('essai', 60, 200, null, g)) = 'ok', 'la porte seule';
  assert (select verdict from admin_enter('essai', 60, 200, t[1], g)) = 'session_none', 'numéro inconnu';
  assert admin_attempt(repeat('c', 64)) = 'ok', 'premier essai';
  select * into r from admin_open_session(t[1], g, a, 'iPhone, Safari', 'FR', false);
  assert r.session_id is not null and not r.replaced and r.expires_at = r.opened_at + interval '1 hour', 'une heure au plus';
  assert (select attempts from admin_state) = 0, 'code juste : compte à zéro';
  select * into r from admin_enter('essai', 60, 200, t[1], g);
  assert r.verdict = 'ok' and not r.read_only and not r.code_fresh, 'session vivante ; le code de la connexion ne compte pas pour un geste';
  select * into r from admin_open_session(t[2], g, a, 'Mac, Safari', 'FR', true);
  assert r.replaced, 'une seconde session ferme la première';
  assert (select verdict from admin_enter('essai', 60, 200, t[1], g)) = 'session_closed', 'la première est fermée';
  assert (select read_only from admin_enter('essai', 60, 200, t[2], g)), 'lecture seule';
  assert (select verdict from admin_enter('essai', 60, 200, t[2], g2)) = 'session_closed', 'laissez-passer changé';
  assert (select closed_reason from admin_sessions where token_hash = t[2]) = 'autre_laissez_passer', 'et la raison est notée';
  assert (select verdict from admin_enter('essai', 60, 200, t[2], g)) = 'session_closed', 'elle ne revient pas';

  -- 4. Soixante et une minutes, seize minutes sans rien faire.
  perform admin_open_session(t[3], g, a, null, null, false);
  reset role; update admin_sessions set last_seen_at = clock_timestamp() - interval '14 minutes' where token_hash = t[3]; set local role service_role;
  assert (select verdict from admin_enter('essai', 60, 200, t[3], g)) = 'ok', 'quatorze minutes : ouverte';
  reset role; update admin_sessions set last_seen_at = clock_timestamp() - interval '16 minutes' where token_hash = t[3]; set local role service_role;
  assert (select verdict from admin_enter('essai', 60, 200, t[3], g)) = 'session_closed', 'seize minutes : fermée';
  perform admin_open_session(t[4], g, a, null, null, false);
  reset role; update admin_sessions set expires_at = clock_timestamp() - interval '1 minute' where token_hash = t[4]; set local role service_role;
  assert (select verdict from admin_enter('essai', 60, 200, t[4], g)) = 'session_closed', 'une heure passée : fermée';

  -- 5. Un code pour un geste : dix minutes, et une seule fois.
  select session_id into v from admin_open_session(t[5], g, a, 'iPhone, Safari', 'FR', false);
  assert admin_attempt(repeat('d', 64)) = 'ok', 'un code';
  perform admin_code_right(v, true);
  assert (select code_fresh from admin_enter('essai', 60, 200, t[5], g)), 'le code vaut pour les gestes';
  reset role; update admin_sessions set code_at = clock_timestamp() - interval '11 minutes' where token_hash = t[5]; set local role service_role;
  assert (select not code_fresh and verdict = 'ok' from admin_enter('essai', 60, 200, t[5], g)), 'onze minutes : il ne vaut plus';
  assert admin_attempt(repeat('d', 64)) = 'used', 'le même code, une seconde fois : non';
  assert (select left_count from admin_attempt_failed('mode_absence', v, 'iPhone, Safari', 'FR')) = 4, 'un raté : il en reste quatre';
  assert admin_attempt(repeat('e', 64)) = 'ok', 'un autre code';
  perform admin_attempt_undo(repeat('e', 64));
  assert (select attempts from admin_state) = 1 and admin_attempt(repeat('e', 64)) = 'ok', 'Supabase muet : ni compté, ni brûlé';

  -- 6. Cinq ratés, connexion et gestes ensemble : tout se ferme trente minutes.
  perform admin_attempt_failed('mode_absence', v, null, null);
  for k in 3..5 loop
    assert admin_attempt(null) = 'ok', 'essai ' || k;
    select * into r from admin_attempt_failed('connexion', null, null, null);
  end loop;
  assert r.locked and r.left_count = 0, 'le cinquième ferme tout';
  assert (select verdict from admin_enter('essai', 60, 200, t[5], g)) = 'locked', 'même la porte seule';
  assert admin_attempt(null) = 'locked', 'plus aucun essai';
  assert (select count(*) from admin_open_session(t[6], g, a, null, null, false)) = 0, 'aucune session';
  assert not exists (select 1 from admin_sessions where closed_at is null), 'la session ouverte est tombée';
  assert (select locked_until from admin_state) between clock_timestamp() + interval '29 minutes' and clock_timestamp() + interval '31 minutes', 'trente minutes';
  -- Mille essais lancés ensemble, sans réponse : cinq passent.
  reset role; update admin_state set locked_until = null; set local role service_role;
  for k in 1..5 loop assert admin_attempt(null) = 'ok', 'en vol ' || k; end loop;
  assert admin_attempt(null) = 'locked', 'le sixième en vol ferme tout';
  reset role; update admin_state set locked_until = null, attempts = 0; set local role service_role;

  -- 7. Les limites par heure et par jour.
  for k in 1..3 loop assert (select verdict from admin_enter('limite', 3, 4, null, g)) = 'ok', 'permis'; end loop;
  assert (select verdict from admin_enter('limite', 3, 4, null, g)) = 'limited', 'quatrième dans l''heure';
  reset role; update admin_hits set at = clock_timestamp() - interval '2 hours' where action = 'limite'; set local role service_role;
  assert (select verdict from admin_enter('limite', 3, 4, null, g)) = 'ok', 'une autre heure';
  assert (select verdict from admin_enter('limite', 3, 4, null, g)) = 'limited', 'cinquième du jour';

  -- 8. Le journal : numéros qui se suivent, membre visé à part, mots seulement.
  assert (select complete from admin_journal_check()), 'journal complet';
  v := admin_note('g', 'essai_geste', 'done', p_target => b, p_reason => 'autre');
  assert v = (select last_n from admin_journal_check()) and exists (select 1 from admin_journal_targets where n = v and user_id = b), 'le membre visé, à part';
  begin
    perform admin_note('g', 'essai_geste', 'done', p_new => 'lea@exemple.fr');
    raise exception 'ESSAI : un e-mail est entré au journal';
  exception when check_violation then null;
  end;
  assert (select complete from admin_journal_check()), 'une ligne refusée ne laisse pas de trou';
  reset role;
  delete from profiles where id = b;
  assert exists (select 1 from admin_journal where n = v) and not exists (select 1 from admin_journal_targets where n = v), 'compte supprimé : la ligne reste, sans lui';
  -- Même le propriétaire de la base ne corrige pas le journal.
  for k in 1..3 loop
    begin
      case k when 1 then update admin_journal set outcome = 'failed' where n = v; when 2 then delete from admin_journal where n = v; else truncate admin_journal cascade; end case;
      raise exception 'ESSAI : journal modifié (%)', k;
    exception when raise_exception then
      if sqlerrm like 'ESSAI%' then raise; end if;
    end;
  end loop;

  -- 9. Douze mois, sans paramètre.
  select first_n into v_first from admin_journal_check();
  if v_first = 1 and (select min(at) from admin_journal) > now() - interval '1 day' then
    alter table admin_journal disable trigger user;
    update admin_journal set at = clock_timestamp() - interval '13 months' where n <= 2;
    alter table admin_journal enable trigger user;
    set local role service_role;
    assert admin_purge() = 2, 'deux lignes de treize mois';
    select * into r from admin_journal_check();
    assert r.complete and r.first_n = 3, 'et le journal reste complet';
  end if;
  set local role service_role;
  assert admin_purge() = 0, 'rien d''autre';

  -- 10. L'arrêt d'urgence, puis la réouverture à la main dans Supabase.
  perform admin_open_session(t[6], g, a, null, null, false);
  perform admin_stop();
  assert (select verdict from admin_enter('essai', 60, 200, t[6], g)) = 'stopped', 'site fermé';
  assert admin_attempt(null) = 'stopped' and (select count(*) from admin_open_session(repeat('9', 64), g, a, null, null, false)) = 0, 'plus aucune entrée';
  assert (select absence_since is not null and absence_until is null and stopped_at is not null and not site_open from admin_state), 'mode absence, jusqu''à la réouverture';
  assert not exists (select 1 from admin_sessions where closed_at is null), 'session fermée';
  perform admin_stop();
  reset role;
  update admin_state set site_open = true;
  assert (select absence_since is null and stopped_at is null from admin_state), 'rouvert : mode absence éteint';
  assert (select action from admin_journal order by n desc limit 1) = 'site_rouvert' and (select complete from admin_journal_check()), 'et noté';
  set local role service_role;

  -- 11. Le mode absence : un jour à venir, deux mois au plus ; un signalement suffit.
  perform admin_set_absence(current_date + 10);
  assert (select absence_until from admin_state) = current_date + 10, 'jour du retour';
  begin
    perform admin_set_absence(current_date + 90);
    raise exception 'ESSAI : trois mois acceptés';
  exception when raise_exception then
    if sqlerrm like 'ESSAI%' then raise; end if;
  end;
  perform admin_set_absence(null);
  assert (select absence_since is null from admin_state), 'éteint';
  assert (select outcome from moderation_auto_hide('post', gen_random_uuid(), 0)) = 'invalid', 'seuil zéro : refusé';
  reset role;
  insert into posts (user_id, type, media_kind, media_url, privacy) values (a, 'lifestyle', 'photo', 'https://exemple.invalid/1.jpg', 'public') returning id into v_post;
  insert into auth.users (id, email, created_at) values (b, 'essai70-c@exemple.invalid', now() - interval '3 days') on conflict (id) do nothing;
  insert into profiles (id, display_name) values (b, 'Essai') on conflict (id) do nothing;
  update profiles set created_at = now() - interval '3 days' where id = b;
  insert into reports (reporter_id, target_type, target_id, reason) values (b, 'post', v_post, 'other');
  set local role service_role;
  assert (select outcome from moderation_auto_hide('post', v_post, 3)) = 'below_threshold', 'sans le mode absence : trois personnes';
  assert (select outcome from moderation_auto_hide('post', v_post, 1)) = 'ok', 'avec : une seule';
  assert (select reports from admin_numbers(3)) >= 1 and (select oldest_report from admin_numbers(3)) is not null, 'et elle compte dans « Ce qui vous attend »';

  -- 12. Un e-mail par passage et par jour.
  assert admin_claim_daily('matin', current_date) and not admin_claim_daily('matin', current_date) and admin_claim_daily('matin', current_date + 1), 'le matin, une fois';
  assert admin_claim_daily('soir', current_date), 'le soir, à part';
  assert admin_version() = 1, 'version';

  raise notice 'ESSAI 0070 : tout est bon';
end;
$$;
rollback;
