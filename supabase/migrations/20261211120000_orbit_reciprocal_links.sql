begin;

-- Links, and therefore constellations, only join projects that choose each other.
-- A one-sided nearest neighbor no longer bridges two unrelated groups.
create or replace function public.wall_snapshot() returns jsonb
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
  ), nearest as materialized (
    select star.id as source, neighbor.id as target, 1 - neighbor.distance as similarity
    from active as star
    cross join lateral (
      select candidate.id, candidate.embedding operator(extensions.<=>) star.embedding as distance
      from active as candidate
      where candidate.id <> star.id
      order by distance, candidate.id
      limit 3
    ) as neighbor
  ), links as (
    -- Each project ranks the other among its three nearest neighbors, and the pair
    -- clears the minimum similarity. The wall scales link strength from this floor.
    select forward.source, forward.target, forward.similarity
    from nearest as forward
    join nearest as backward on backward.source = forward.target and backward.target = forward.source
    where forward.source < forward.target and forward.similarity >= 0.48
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

commit;
