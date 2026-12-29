-- Visibilité des quiz : public, protégé, privé (#263).
--
--   * public   : tous les comptes (inchangé) ;
--   * protégé  : propriétaires, administrateurs, et les personnes à qui l'accès est donné — par pseudo (`quiz_access`) ou par adresse
--                e-mail (`quiz_access_emails`) ;
--   * privé    : propriétaires et administrateurs seulement. Les accès et les liens invités sont CONSERVÉS mais sans effet : ils
--                reprennent si le quiz redevient protégé ou public.
--
-- Accès par e-mail : on ne cherche jamais le compte d'une adresse. L'adresse est gardée telle quelle ; l'accès vaut pour le compte dont
-- l'adresse CONFIRMÉE est celle-là, qu'il existe déjà ou soit créé plus tard. La liste ne montre que les adresses saisies : elle ne dit
-- jamais si un compte existe. Aucune invitation n'est envoyée.
--
-- Les classements (`leaderboard` et les trois autres d'Oliver Quiz) s'exécutaient avec les droits de leur propriétaire et montraient à
-- tout compte les scores de tous les quiz : ils suivent désormais la même règle que les quiz.
--
-- Reprise de l'existant : public reste public ; un quiz avec des joueurs autorisés devient protégé ; les autres deviennent privés.
-- `is_public` est conservée (lue par le reste) et tenue égale à `visibility = 'public'` par un déclencheur.

-- ============================================================================================================
-- La colonne, la reprise, les accès par e-mail
-- ============================================================================================================

alter table public.quizzes add column visibility text not null default 'private'
  check (visibility in ('public', 'protected', 'private'));

update public.quizzes set visibility = 'public' where is_public;

update public.quizzes q set visibility = 'protected'
where not q.is_public and exists (
  select 1 from public.quiz_access a
  where a.quiz_id = q.id and not exists (select 1 from public.quiz_admins m where m.quiz_id = q.id and m.user_id = a.user_id));

create or replace function public.quizzes_sync_is_public() returns trigger
  language plpgsql
  set search_path = public
as $$
begin
  new.is_public := (new.visibility = 'public');
  return new;
end;
$$;
revoke all on function public.quizzes_sync_is_public() from public, anon, authenticated;

create trigger quizzes_sync_is_public
  before insert or update on public.quizzes
  for each row execute function public.quizzes_sync_is_public();

create table public.quiz_access_emails (
  quiz_id uuid not null references public.quizzes(id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and char_length(email) between 3 and 254),
  added_by uuid references auth.users(id) on delete set null,
  added_at timestamptz not null default now(),
  primary key (quiz_id, email)
);
create index quiz_access_emails_email_idx on public.quiz_access_emails (email);
-- Aucune lecture ni écriture directe : tout passe par les fonctions ci-dessous.
alter table public.quiz_access_emails enable row level security;
revoke all on public.quiz_access_emails from anon, authenticated;

-- ============================================================================================================
-- Qui voit un quiz
-- ============================================================================================================

-- Le compte connecté a-t-il reçu l'accès à ce quiz, par son pseudo ou par son adresse confirmée ? (Ne dit rien de la visibilité.)
create or replace function public.has_quiz_grant(p_quiz_id uuid) returns boolean
  language sql security definer stable
  set search_path = public, auth
as $$
  select exists (select 1 from public.quiz_access a where a.quiz_id = p_quiz_id and a.user_id = auth.uid())
    or exists (
      select 1 from public.quiz_access_emails e join auth.users u on lower(u.email) = e.email
      where e.quiz_id = p_quiz_id and u.id = auth.uid() and u.email_confirmed_at is not null)
$$;

-- La règle de lecture d'un quiz, pour les vues des classements. La policy ci-dessous dit la même chose sur la ligne elle-même.
create or replace function public.can_view_quiz(p_quiz_id uuid) returns boolean
  language sql security definer stable
  set search_path = public
as $$
  select public.is_quiz_admin(p_quiz_id) or exists (
    select 1 from public.quizzes q
    where q.id = p_quiz_id and (q.visibility = 'public' or (q.visibility = 'protected' and public.has_quiz_grant(q.id))))
$$;

-- Évaluées dans des policies et des vues : `anon` doit pouvoir les appeler (elles répondent `false` hors quiz public).
revoke all on function public.has_quiz_grant(uuid) from public;
revoke all on function public.can_view_quiz(uuid) from public;
grant execute on function public.has_quiz_grant(uuid) to anon, authenticated;
grant execute on function public.can_view_quiz(uuid) to anon, authenticated;

drop policy "Users can view quizzes they have access to, public ones, or administer" on public.quizzes;
create policy "Users can view public quizzes, protected ones they were given, and those they administer"
  on public.quizzes for select
  using (
    visibility = 'public'
    or public.is_quiz_admin(id)
    or (visibility = 'protected' and public.has_quiz_grant(id))
  );

-- ============================================================================================================
-- Changer la visibilité ; donner l'accès
-- ============================================================================================================

alter table public.admin_audit_log drop constraint if exists admin_audit_log_action_check;
alter table public.admin_audit_log add constraint admin_audit_log_action_check check (action in (
  'disable', 'enable', 'update_profile', 'set_admin', 'reset_progress', 'delete_user', 'grant_access', 'revoke_access',
  'invite_user', 'resend_invite', 'send_password_reset', 'change_email',
  'export_user_data',
  'set_can_create_quizzes',
  'create_quiz', 'delete_quiz', 'set_quiz_public',
  'add_quiz_admin', 'remove_quiz_admin', 'promote_quiz_admin', 'demote_quiz_admin',
  'set_quiz_visibility', 'add_quiz_email', 'remove_quiz_email'
));

-- Propriétaire du quiz. Ne change pas la version du contenu ; inscrit au journal ; sans effet si le niveau est déjà celui-là.
create or replace function public.set_quiz_visibility(p_quiz_id uuid, p_visibility text) returns void
  language plpgsql security definer
  set search_path = public
as $$
declare
  v_title text;
  previous text;
begin
  if not public.is_quiz_owner(p_quiz_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_visibility not in ('public', 'protected', 'private') then raise exception 'invalid_visibility'; end if;
  select title, visibility into v_title, previous from public.quizzes where id = p_quiz_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if previous = p_visibility then return; end if;
  update public.quizzes set visibility = p_visibility where id = p_quiz_id;
  perform public.admin_audit('set_quiz_visibility', null, '',
    jsonb_build_object('quiz_id', p_quiz_id, 'quiz_title', v_title, 'visibility', p_visibility, 'previous', previous));
end;
$$;

-- L'ancienne bascule (051/053), pour l'application tant qu'elle n'est pas publiée : « plus public » redevient protégé, comme avant.
create or replace function public.set_quiz_public(p_quiz_id uuid, p_is_public boolean) returns void
  language plpgsql security definer
  set search_path = public
as $$
declare
  current_level text;
begin
  if not public.is_quiz_owner(p_quiz_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  select visibility into current_level from public.quizzes where id = p_quiz_id;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p_is_public then perform public.set_quiz_visibility(p_quiz_id, 'public');
  elsif current_level = 'public' then perform public.set_quiz_visibility(p_quiz_id, 'protected');
  end if;
end;
$$;

-- Accès par compte (051), refusé sur un quiz privé ; le retirer reste toujours possible.
create or replace function public.admin_set_user_quiz_access(p_user_id uuid, p_quiz_id uuid, p_granted boolean)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  target_pseudo text;
  quiz_title text;
  changed int;
begin
  if not public.is_quiz_admin(p_quiz_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  select pseudo into target_pseudo from public.profiles where id = p_user_id;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  select title into quiz_title from public.quizzes where id = p_quiz_id;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;

  if p_granted and (select visibility from public.quizzes where id = p_quiz_id) = 'private' then raise exception 'quiz_private'; end if;

  if p_granted then
    insert into public.quiz_access (quiz_id, user_id) values (p_quiz_id, p_user_id) on conflict do nothing;
  else
    delete from public.quiz_access where quiz_id = p_quiz_id and user_id = p_user_id;
  end if;
  get diagnostics changed = row_count;
  if changed = 0 then return; end if;
  perform public.admin_audit(case when p_granted then 'grant_access' else 'revoke_access' end, p_user_id, target_pseudo,
    jsonb_build_object('quiz_id', p_quiz_id, 'quiz_title', quiz_title));
end;
$$;

-- Les adresses à qui l'accès est donné, telles que saisies : administrateurs du quiz.
create or replace function public.quiz_access_emails_list(p_quiz_id uuid) returns jsonb
  language plpgsql stable security definer
  set search_path = public
as $$
begin
  if not public.is_quiz_admin(p_quiz_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('email', e.email, 'added_at', e.added_at) order by e.email)
    from public.quiz_access_emails e where e.quiz_id = p_quiz_id
  ), '[]'::jsonb);
end;
$$;

-- Donne l'accès à une adresse : administrateurs du quiz, sur un quiz public ou protégé, 200 adresses au plus par quiz. Ne regarde PAS
-- s'il existe un compte à cette adresse : la réponse est la même dans les deux cas. Le journal ne garde pas l'adresse.
create or replace function public.quiz_add_email(p_quiz_id uuid, p_email text) returns void
  language plpgsql security definer
  set search_path = public
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_title text;
  level text;
begin
  if not public.is_quiz_admin(p_quiz_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(v_email) > 254 or v_email !~ '^[^[:space:]@,;]+@[^[:space:]@,;]+\.[^[:space:]@,;]+$' then raise exception 'invalid_email'; end if;
  select title, visibility into v_title, level from public.quizzes where id = p_quiz_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if level = 'private' then raise exception 'quiz_private'; end if;
  if exists (select 1 from public.quiz_access_emails where quiz_id = p_quiz_id and email = v_email) then return; end if;
  if (select count(*) from public.quiz_access_emails where quiz_id = p_quiz_id) >= 200 then raise exception 'email_limit_reached'; end if;
  insert into public.quiz_access_emails (quiz_id, email, added_by) values (p_quiz_id, v_email, auth.uid());
  perform public.admin_audit('add_quiz_email', null, '', jsonb_build_object('quiz_id', p_quiz_id, 'quiz_title', v_title));
end;
$$;

create or replace function public.quiz_remove_email(p_quiz_id uuid, p_email text) returns void
  language plpgsql security definer
  set search_path = public
as $$
declare
  v_title text;
begin
  if not public.is_quiz_admin(p_quiz_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.quiz_access_emails where quiz_id = p_quiz_id and email = lower(btrim(coalesce(p_email, '')));
  if not found then return; end if;
  select title into v_title from public.quizzes where id = p_quiz_id;
  perform public.admin_audit('remove_quiz_email', null, '', jsonb_build_object('quiz_id', p_quiz_id, 'quiz_title', v_title));
end;
$$;

-- ============================================================================================================
-- Liens invités : jamais pour un quiz privé
-- ============================================================================================================

drop policy "Quiz admins can manage the guest links of their quizzes" on public.guest_links;
create policy "Quiz admins can manage the guest links of their quizzes"
  on public.guest_links for all
  using (public.is_quiz_admin(quiz_id))
  with check (public.is_quiz_admin(quiz_id)
    and exists (select 1 from public.quizzes q where q.id = guest_links.quiz_id and q.visibility <> 'private'));

create or replace function public.fetch_guest_quiz(p_token text) returns jsonb
  language sql security definer stable set search_path = public
as $$
  select jsonb_build_object('mode', gl.mode, 'quiz', q.content)
  from public.guest_links gl
  join public.quizzes q on q.id = gl.quiz_id
  where gl.token = p_token and q.visibility <> 'private'
$$;

create or replace function public.submit_guest_result(
  p_token text, p_respondent_name text, p_answers jsonb, p_score int, p_elapsed_seconds int
) returns void
  language sql security definer volatile set search_path = public
as $$
  insert into public.guest_results (token, respondent_name, answers, score, elapsed_seconds)
  select p_token, btrim(p_respondent_name), p_answers, p_score, greatest(p_elapsed_seconds, 0)
  where exists (select 1 from public.guest_links gl join public.quizzes q on q.id = gl.quiz_id where gl.token = p_token and q.visibility <> 'private')
    and char_length(btrim(p_respondent_name)) between 1 and 80
    and octet_length(p_answers::text) <= 200000
    and (p_score is null or p_score between 0 and 100)
$$;

-- ============================================================================================================
-- Classements : mêmes droits que les quiz. Les parties d'un quiz supprimé (sans `quiz_id`) restent visibles, comme avant.
-- ============================================================================================================

create or replace view public.leaderboard as
 select distinct on ((coalesce(qr.quiz_id::text, qr.quiz_title)), qr.user_id) coalesce(qz.title, qr.quiz_title) as quiz_title,
    qr.user_id, p.pseudo, p.avatar, qr.score as best_score, qr.earned_points, qr.total_points, qr.elapsed_seconds, qr.question_count,
    qr.quiz_id, qr.correct_count,
    round(qr.correct_count::numeric / nullif(qr.elapsed_seconds, 0)::numeric * 60::numeric, 1) as pace_per_minute,
    qr.created_at as played_at
   from public.quiz_results qr
     join public.profiles p on p.id = qr.user_id
     left join public.quizzes qz on qz.id = qr.quiz_id
  where qr.unfiltered and (qr.quiz_id is null or public.can_view_quiz(qr.quiz_id))
  order by (coalesce(qr.quiz_id::text, qr.quiz_title)), qr.user_id, qr.correct_count desc, qr.score desc, qr.earned_points desc, qr.elapsed_seconds;

create or replace view public.streak_leaderboard as
 select distinct on ((coalesce(sr.quiz_id::text, sr.quiz_title)), sr.user_id) coalesce(qz.title, sr.quiz_title) as quiz_title,
    sr.user_id, p.pseudo, p.avatar, sr.streak_count as best_streak, sr.victory, sr.elapsed_seconds, sr.themes, sr.quiz_id,
    round(sr.streak_count::numeric / nullif(sr.elapsed_seconds, 0)::numeric * 60::numeric, 1) as pace_per_minute,
    sr.earned_points, sr.total_points, sr.created_at as played_at
   from public.streak_results sr
     join public.profiles p on p.id = sr.user_id
     left join public.quizzes qz on qz.id = sr.quiz_id
  where sr.unfiltered and (sr.quiz_id is null or public.can_view_quiz(sr.quiz_id))
  order by (coalesce(sr.quiz_id::text, sr.quiz_title)), sr.user_id, sr.streak_count desc, sr.victory desc, sr.elapsed_seconds;

create or replace view public.timed_leaderboard as
 select distinct on ((coalesce(tr.quiz_id::text, tr.quiz_title)), tr.user_id) coalesce(qz.title, tr.quiz_title) as quiz_title,
    tr.user_id, p.pseudo, p.avatar, tr.correct_count, tr.question_count, tr.duration_seconds, tr.elapsed_seconds,
    round(tr.correct_count::numeric / nullif(tr.elapsed_seconds, 0)::numeric * 60::numeric, 1) as pace_per_minute,
    tr.themes, tr.quiz_id, tr.earned_points, tr.total_points, tr.created_at as played_at
   from public.timed_results tr
     join public.profiles p on p.id = tr.user_id
     left join public.quizzes qz on qz.id = tr.quiz_id
  where tr.unfiltered and tr.question_count > 0 and (tr.quiz_id is null or public.can_view_quiz(tr.quiz_id))
  order by (coalesce(tr.quiz_id::text, tr.quiz_title)), tr.user_id, tr.correct_count desc, (tr.correct_count::numeric / nullif(tr.elapsed_seconds, 0)::numeric) desc nulls last;

create or replace view public.overall_leaderboard as
 select coalesce(max(qz.title), max(combined.quiz_title)) as quiz_title,
    combined.user_id, p.pseudo, p.avatar,
    sum(combined.correct_count) as total_correct,
    sum(combined.attempted_count) as total_attempted,
    round(sum(combined.correct_count)::numeric / nullif(sum(combined.attempted_count), 0)::numeric * 100::numeric, 1) as success_rate,
    count(*) as games_played,
    combined.quiz_id,
    sum(coalesce(combined.earned_points, 0)) as total_earned_points,
    max(combined.created_at) as last_played_at
   from ( select quiz_id, quiz_title, user_id, correct_count, question_count as attempted_count, earned_points, created_at
            from public.quiz_results where unfiltered
        union all
         select quiz_id, quiz_title, user_id, streak_count as correct_count,
            streak_count + case when victory then 0 else 1 end as attempted_count, earned_points, created_at
            from public.streak_results where unfiltered
        union all
         select quiz_id, quiz_title, user_id, correct_count, question_count as attempted_count, earned_points, created_at
            from public.timed_results where unfiltered and question_count > 0) combined
     join public.profiles p on p.id = combined.user_id
     left join public.quizzes qz on qz.id = combined.quiz_id
  where combined.quiz_id is null or public.can_view_quiz(combined.quiz_id)
  group by combined.quiz_id, (coalesce(combined.quiz_id::text, combined.quiz_title)), combined.user_id, p.pseudo, p.avatar;

-- ============================================================================================================
-- Comptes : fiche, export et suppression tiennent compte des accès par e-mail
-- ============================================================================================================

create or replace function public.admin_user_detail(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  result jsonb;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'user_id', p.id,
    'pseudo', p.pseudo,
    'avatar', p.avatar,
    'email', u.email,
    'is_admin', p.is_admin,
    'can_create_quizzes', p.can_create_quizzes,
    'is_self', p.id = auth.uid(),
    'created_at', u.created_at,
    'last_sign_in_at', u.last_sign_in_at,
    'disabled', coalesce(u.banned_until > now(), false),
    'games_played', g.classic + g.streak + g.timed,
    'last_played_at', g.last_played,
    'games', jsonb_build_object('classic', g.classic, 'streak', g.streak, 'timed', g.timed),
    'quizzes', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'quiz_id', q.id,
        'quiz_title', q.title,
        'question_count', coalesce(jsonb_array_length(q.content -> 'questions'), 0),
        'seen_count', (
          select count(distinct e.value ->> 'id')
          from jsonb_array_elements(coalesce(q.content -> 'questions', '[]'::jsonb)) as e (value)
          where exists (select 1 from public.question_results r where r.user_id = p.id and r.quiz_id = q.id and r.question_id = e.value ->> 'id')
             or exists (select 1 from public.question_progress pr where pr.user_id = p.id and pr.quiz_id = q.id and pr.question_id = e.value ->> 'id')
        ),
        'games_played', qg.games,
        'last_played_at', qg.last_played,
        'has_access', exists (select 1 from public.quiz_access qa where qa.quiz_id = q.id and qa.user_id = p.id),
        'access_by_email', exists (select 1 from public.quiz_access_emails e where e.quiz_id = q.id and u.email_confirmed_at is not null and e.email = lower(u.email)),
        'visibility', q.visibility,
        'is_public', q.is_public
      ) order by lower(q.title)), '[]'::jsonb)
      from public.quizzes q
      cross join lateral (
        select count(*)::int as games, max(x.created_at) as last_played
        from (
          select created_at from public.quiz_results where user_id = p.id and quiz_id = q.id
          union all
          select created_at from public.streak_results where user_id = p.id and quiz_id = q.id
          union all
          select created_at from public.timed_results where user_id = p.id and quiz_id = q.id and question_count > 0
        ) x
      ) qg
    )
  ) into result
  from public.profiles p
  join auth.users u on u.id = p.id
  cross join lateral (
    select
      (select count(*)::int from public.quiz_results where user_id = p.id) as classic,
      (select count(*)::int from public.streak_results where user_id = p.id) as streak,
      (select count(*)::int from public.timed_results where user_id = p.id and question_count > 0) as timed,
      (select max(x.created_at) from (
        select created_at from public.quiz_results where user_id = p.id
        union all
        select created_at from public.streak_results where user_id = p.id
        union all
        select created_at from public.timed_results where user_id = p.id and question_count > 0
      ) x) as last_played
  ) g
  where p.id = p_user_id;

  if result is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return result;
end;
$$;

create or replace function public.admin_export_user_data(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  target_pseudo text;
  result jsonb;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select pseudo into target_pseudo from public.profiles where id = p_user_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  select jsonb_build_object(
    'scope', 'oliver-quiz',
    'exported_at', now(),
    'account', (
      select jsonb_build_object('id', u.id, 'email', u.email, 'created_at', u.created_at, 'last_sign_in_at', u.last_sign_in_at,
                                'disabled', coalesce(u.banned_until > now(), false))
      from auth.users u where u.id = p_user_id
    ),
    'profile', (select to_jsonb(p) from public.profiles p where p.id = p_user_id),
    'quiz_access', (
      select coalesce(jsonb_agg(jsonb_build_object('quiz_id', a.quiz_id, 'quiz_title', q.title, 'granted_at', a.granted_at) order by a.granted_at), '[]'::jsonb)
      from public.quiz_access a join public.quizzes q on q.id = a.quiz_id where a.user_id = p_user_id
    ),
    'quiz_access_by_email', (
      select coalesce(jsonb_agg(jsonb_build_object('quiz_id', e.quiz_id, 'quiz_title', q.title, 'added_at', e.added_at) order by e.added_at), '[]'::jsonb)
      from public.quiz_access_emails e join public.quizzes q on q.id = e.quiz_id
      where e.email = (select lower(u.email) from auth.users u where u.id = p_user_id)
    ),
    'quiz_results', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at), '[]'::jsonb) from public.quiz_results r where r.user_id = p_user_id),
    'streak_results', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at), '[]'::jsonb) from public.streak_results r where r.user_id = p_user_id),
    'timed_results', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at), '[]'::jsonb) from public.timed_results r where r.user_id = p_user_id),
    'question_results', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at, r.position), '[]'::jsonb) from public.question_results r where r.user_id = p_user_id),
    'question_progress', (select coalesce(jsonb_agg(to_jsonb(r) order by r.updated_at), '[]'::jsonb) from public.question_progress r where r.user_id = p_user_id),
    'admin_actions_on_account', (
      select coalesce(jsonb_agg(jsonb_build_object('created_at', l.created_at, 'admin_pseudo', l.admin_pseudo, 'action', l.action, 'details', l.details) order by l.created_at), '[]'::jsonb)
      from public.admin_audit_log l where l.target_id = p_user_id
    )
  ) into result;

  perform public.admin_audit('export_user_data', p_user_id, target_pseudo);
  return result;
end;
$$;

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if exists (select 1 from public.profiles where id = uid and is_admin)
     and not exists (select 1 from public.profiles where is_admin and id <> uid) then
    raise exception 'last_admin' using errcode = 'P0001';
  end if;
  perform public.assert_not_sole_quiz_owner(uid);
  update public.quizzes set created_by = null where created_by = uid;
  update public.guest_links set created_by = null where created_by = uid;
  -- Les accès accordés à cette adresse (055) partent avec le compte.
  delete from public.quiz_access_emails where email = (select lower(u.email) from auth.users u where u.id = uid);
  delete from auth.users where id = uid;
end;
$$;

create or replace function public.admin_delete_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  target_pseudo text;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select pseudo into target_pseudo from public.profiles where id = p_user_id;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p_user_id = auth.uid() then raise exception 'self_forbidden'; end if;
  perform public.admin_assert_other_admin_remains(p_user_id);
  perform public.assert_not_sole_quiz_owner(p_user_id);

  perform public.admin_audit('delete_user', p_user_id, target_pseudo);
  update public.quizzes set created_by = null where created_by = p_user_id;
  update public.guest_links set created_by = null where created_by = p_user_id;
  delete from public.quiz_access_emails where email = (select lower(u.email) from auth.users u where u.id = p_user_id);
  delete from auth.users where id = p_user_id;
end;
$$;

-- ============================================================================================================
-- Droits d'exécution : connectés seulement
-- ============================================================================================================

revoke all on function public.set_quiz_visibility(uuid, text) from public, anon;
revoke all on function public.set_quiz_public(uuid, boolean) from public, anon;
revoke all on function public.quiz_access_emails_list(uuid) from public, anon;
revoke all on function public.quiz_add_email(uuid, text) from public, anon;
revoke all on function public.quiz_remove_email(uuid, text) from public, anon;
grant execute on function public.set_quiz_visibility(uuid, text) to authenticated;
grant execute on function public.set_quiz_public(uuid, boolean) to authenticated;
grant execute on function public.quiz_access_emails_list(uuid) to authenticated;
grant execute on function public.quiz_add_email(uuid, text) to authenticated;
grant execute on function public.quiz_remove_email(uuid, text) to authenticated;
