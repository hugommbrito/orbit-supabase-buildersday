begin;

create schema if not exists extensions;
create extension if not exists vector with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

create schema orbit_private;
revoke all on schema orbit_private from public, anon, authenticated, service_role;

create table orbit_private.builders (
  user_id uuid primary key references auth.users (id) on delete cascade,
  star_id uuid not null unique default gen_random_uuid(),
  expires_at timestamptz not null default (clock_timestamp() + interval '24 hours'),
  embedding extensions.vector(1536),
  contact text,
  share_contact boolean not null default false
);

alter table orbit_private.builders enable row level security;
revoke all on orbit_private.builders from public, anon, authenticated, service_role;

create index orbit_builders_expiration_idx on orbit_private.builders (expires_at)
  where embedding is not null;

create table public.stars (
  id uuid primary key references orbit_private.builders (star_id) on delete cascade,
  name text not null check (char_length(name) between 1 and 30),
  building text not null check (char_length(building) between 1 and 500),
  expires_at timestamptz not null
);

alter table public.stars enable row level security;
revoke all on public.stars from public, anon, authenticated, service_role;
grant select on public.stars to anon, authenticated;

create policy stars_read_active on public.stars for select to anon, authenticated
  using (expires_at > statement_timestamp());

create function public.orbit_submit(
  p_user_id uuid,
  p_name text,
  p_building text,
  p_contact text,
  p_share_contact boolean,
  p_embedding text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  builder_id uuid;
  builder_expiration timestamptz;
  builder_embedding extensions.vector(1536) := p_embedding::extensions.vector(1536);
  matches jsonb;
begin
  if builder_embedding is null or extensions.vector_norm(builder_embedding) = 0 then
    raise sqlstate '22023' using message = 'A nonzero project embedding is required.';
  end if;

  insert into orbit_private.builders as builder (user_id, embedding, contact, share_contact)
  values (p_user_id, builder_embedding, p_contact, p_share_contact)
  on conflict (user_id) do update set
    embedding = excluded.embedding,
    contact = excluded.contact,
    share_contact = excluded.share_contact
  where builder.expires_at > clock_timestamp()
  returning builder.star_id, builder.expires_at into builder_id, builder_expiration;

  if not found then
    raise sqlstate 'PT410' using message = 'This star has expired.';
  end if;

  insert into public.stars (id, name, building, expires_at)
  values (builder_id, p_name, p_building, builder_expiration)
  on conflict (id) do update set
    name = excluded.name,
    building = excluded.building;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', nearest.id,
    'name', nearest.name,
    'building', nearest.building,
    'similarity', 1 - nearest.distance,
    'contact', nearest.contact
  ) order by nearest.distance, nearest.id), '[]'::jsonb)
  into matches
  from (
    select star.id, star.name, star.building,
      builder.embedding operator(extensions.<=>) builder_embedding as distance,
      case when builder.share_contact then builder.contact end as contact
    from public.stars as star
    join orbit_private.builders as builder on builder.star_id = star.id
    where star.id <> builder_id
      and star.expires_at > statement_timestamp()
      and builder.embedding is not null
    order by distance, star.id
    limit 3
  ) as nearest;

  return jsonb_build_object('builderId', builder_id, 'matches', matches);
end;
$$;

revoke all on function public.orbit_submit(uuid, text, text, text, boolean, text)
  from public, anon, authenticated, service_role;
grant execute on function public.orbit_submit(uuid, text, text, text, boolean, text)
  to service_role;

create function public.wall_snapshot() returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with active as materialized (
    select star.id, star.name, star.building, builder.embedding
    from public.stars as star
    join orbit_private.builders as builder on builder.star_id = star.id
    where star.expires_at > statement_timestamp() and builder.embedding is not null
  ), links as (
    -- Keep a single link when two stars are among each other's nearest neighbors.
    select distinct least(star.id, nearest.id) as source,
      greatest(star.id, nearest.id) as target, 1 - nearest.distance as similarity
    from active as star
    cross join lateral (
      select neighbor.id, neighbor.embedding operator(extensions.<=>) star.embedding as distance
      from active as neighbor
      where neighbor.id <> star.id
      order by distance, neighbor.id
      limit 3
    ) as nearest
  )
  select jsonb_build_object(
    'nodes', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'building', building) order by id)
      from active
    ), '[]'::jsonb),
    'links', coalesce((
      select jsonb_agg(to_jsonb(links) order by source, target)
      from links
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.wall_snapshot() from public, anon, authenticated, service_role;
grant execute on function public.wall_snapshot() to anon, authenticated, service_role;

alter publication supabase_realtime add table public.stars;

select cron.schedule('orbit-expire-stars', '* * * * *', $job$
  -- Retain the ID and original deadline so the same Auth user cannot restart the clock.
  with expired as (
    update orbit_private.builders
    set embedding = null, contact = null, share_contact = false
    where expires_at <= statement_timestamp() and embedding is not null
    returning star_id
  )
  delete from public.stars as star using expired where star.id = expired.star_id;
$job$);

commit;
