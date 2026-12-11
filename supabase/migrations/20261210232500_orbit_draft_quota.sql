create table orbit_private.draft_quota (
  user_id uuid primary key references auth.users (id) on delete cascade,
  window_start timestamptz not null,
  attempts smallint not null
);

alter table orbit_private.draft_quota enable row level security;
revoke all on orbit_private.draft_quota from public, anon, authenticated, service_role;

create function public.orbit_claim_draft(p_user_id uuid) returns boolean
language sql
security definer
set search_path = ''
as $$
  with reservation as (
    insert into orbit_private.draft_quota as quota (user_id, window_start, attempts)
    values (p_user_id, statement_timestamp(), 1)
    on conflict (user_id) do update set
      window_start = case when quota.window_start <= excluded.window_start - interval '5 minutes'
                          then excluded.window_start else quota.window_start end,
      attempts = case when quota.window_start <= excluded.window_start - interval '5 minutes'
                      then 1 else quota.attempts + 1 end
    where quota.window_start <= excluded.window_start - interval '5 minutes'
       or quota.attempts < 3
    returning user_id
  )
  select exists (select 1 from reservation);
$$;

revoke all on function public.orbit_claim_draft(uuid) from public, anon, authenticated, service_role;
grant execute on function public.orbit_claim_draft(uuid) to service_role;

select cron.schedule('orbit-expire-draft-quotas', '0 * * * *', $job$
  delete from orbit_private.draft_quota where window_start < statement_timestamp() - interval '1 hour';
$job$);
