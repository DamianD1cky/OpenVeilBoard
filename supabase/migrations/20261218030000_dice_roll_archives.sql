-- Pre-Launch A3: Lossless monthly TOAST-compressed dice roll cold archives with
-- transparent visibility-enforced dual-read in get_dice_state.

do $$
declare
  v_conname text;
begin
  for v_conname in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    join pg_attribute att on att.attrelid = rel.oid and att.attnum = any(con.conkey)
    where nsp.nspname = 'public'
      and rel.relname = 'dice_rolls'
      and con.contype = 'f'
      and att.attname = 'parent_id'
  loop
    execute format('alter table public.dice_rolls drop constraint %I', v_conname);
  end loop;
end;
$$;

alter table public.dice_rolls
  add constraint dice_rolls_parent_id_fkey
  foreign key (parent_id)
  references public.dice_rolls(id)
  on delete set null;

create table if not exists public.dice_roll_archives (
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  month_bucket date not null,
  roll_count integer not null default 0 check (roll_count >= 0),
  min_created_at timestamptz not null,
  max_created_at timestamptz not null,
  payload jsonb not null default '[]'::jsonb check (jsonb_typeof(payload) = 'array'),
  updated_at timestamptz not null default now(),
  primary key (campaign_id, month_bucket)
);

alter table public.dice_roll_archives
  alter column payload set storage extended;

create index if not exists dice_roll_archives_campaign_bucket_idx
  on public.dice_roll_archives (campaign_id, month_bucket desc);

alter table public.dice_roll_archives enable row level security;
revoke all on public.dice_roll_archives from public, anon, authenticated;
grant select on public.dice_roll_archives to authenticated;
grant all on public.dice_roll_archives to service_role;

drop policy if exists dice_roll_archives_read on public.dice_roll_archives;
create policy dice_roll_archives_read
  on public.dice_roll_archives
  for select
  to authenticated
  using (private.dice_member(campaign_id));

create or replace function private.archive_old_dice_rolls(
  p_older_than_days integer default 30,
  p_batch_limit integer default 5000
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cutoff timestamptz := now() - make_interval(days => greatest(1, coalesce(p_older_than_days, 30)));
  v_limit integer := greatest(1, least(50000, coalesce(p_batch_limit, 5000)));
  v_archived_rows integer := 0;
  v_affected_buckets integer := 0;
begin
  with batch as (
    select r.*
    from public.dice_rolls r
    where r.status = 'complete'
      and r.created_at < v_cutoff
    order by r.created_at asc, r.id asc
    limit v_limit
    for update skip locked
  ),
  grouped as (
    select
      b.campaign_id,
      date_trunc('month', b.created_at at time zone 'UTC')::date as month_bucket,
      min(b.created_at) as min_created_at,
      max(b.created_at) as max_created_at,
      jsonb_agg(to_jsonb(b) order by b.created_at desc, b.id desc) as payload
    from batch b
    group by b.campaign_id, date_trunc('month', b.created_at at time zone 'UTC')::date
  ),
  upserted as (
    insert into public.dice_roll_archives (
      campaign_id, month_bucket, roll_count, min_created_at, max_created_at, payload, updated_at
    )
    select
      g.campaign_id,
      g.month_bucket,
      jsonb_array_length(g.payload),
      g.min_created_at,
      g.max_created_at,
      g.payload,
      now()
    from grouped g
    on conflict (campaign_id, month_bucket) do update
      set
        payload = (
          select coalesce(jsonb_agg(dedup.item order by (dedup.item->>'created_at')::timestamptz desc, (dedup.item->>'id')::uuid desc), '[]'::jsonb)
          from (
            select distinct on (elem->>'id') elem as item
            from jsonb_array_elements(public.dice_roll_archives.payload || excluded.payload) elem
            order by elem->>'id', (elem->>'created_at')::timestamptz desc
          ) dedup
        ),
        roll_count = (
          select count(*)
          from (
            select distinct elem->>'id'
            from jsonb_array_elements(public.dice_roll_archives.payload || excluded.payload) elem
          ) uniq
        ),
        min_created_at = least(public.dice_roll_archives.min_created_at, excluded.min_created_at),
        max_created_at = greatest(public.dice_roll_archives.max_created_at, excluded.max_created_at),
        updated_at = now()
    returning campaign_id, month_bucket
  ),
  deleted as (
    delete from public.dice_rolls d
    using batch b
    where d.id = b.id
    returning d.id
  )
  select
    (select count(*) from deleted),
    (select count(*) from upserted)
  into v_archived_rows, v_affected_buckets;

  return jsonb_build_object(
    'archivedRows', coalesce(v_archived_rows, 0),
    'affectedBuckets', coalesce(v_affected_buckets, 0)
  );
end;
$$;

revoke all on function private.archive_old_dice_rolls(integer, integer) from public, anon, authenticated;
grant execute on function private.archive_old_dice_rolls(integer, integer) to service_role;

create or replace function public.get_dice_state(
  p_campaign_id uuid,
  p_before timestamptz default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor uuid := private.require_actor();
  rolls jsonb;
  presets jsonb;
  checks jsonb;
begin
  if not private.dice_member(p_campaign_id) then
    raise exception 'DICE_ACCESS_REQUIRED';
  end if;

  with hot as (
    select
      r.id,
      r.created_at,
      case
        when private.dice_visible(r.campaign_id, r.actor_id, r.visibility, r.revealed_at)
          then to_jsonb(r)
        else to_jsonb(r) - 'result'
      end as value
    from public.dice_rolls r
    where r.campaign_id = p_campaign_id
      and (p_before is null or r.created_at < p_before)
      and (
        r.actor_id = actor
        or private.dice_visible(r.campaign_id, r.actor_id, r.visibility, r.revealed_at)
      )
    order by r.created_at desc, r.id desc
    limit 51
  ),
  hot_count as (
    select count(*) as cnt from hot
  ),
  cold as (
    select
      (elem->>'id')::uuid as id,
      (elem->>'created_at')::timestamptz as created_at,
      case
        when private.dice_visible(
          p_campaign_id,
          (elem->>'actor_id')::uuid,
          elem->>'visibility',
          nullif(elem->>'revealed_at', '')::timestamptz
        ) then elem
        else elem - 'result'
      end as value
    from public.dice_roll_archives a
    cross join lateral jsonb_array_elements(a.payload) elem
    where (select cnt from hot_count) < 51
      and a.campaign_id = p_campaign_id
      and (p_before is null or a.min_created_at < p_before)
      and (p_before is null or (elem->>'created_at')::timestamptz < p_before)
      and (
        (elem->>'actor_id')::uuid = actor
        or private.dice_visible(
          p_campaign_id,
          (elem->>'actor_id')::uuid,
          elem->>'visibility',
          nullif(elem->>'revealed_at', '')::timestamptz
        )
      )
    order by (elem->>'created_at')::timestamptz desc, (elem->>'id')::uuid desc
    limit 51
  ),
  merged as (
    select id, created_at, value
    from (
      select distinct on (combined.id) combined.id, combined.created_at, combined.value
      from (
        select id, created_at, value, 1 as source_rank from hot
        union all
        select id, created_at, value, 2 as source_rank from cold
      ) combined
      order by combined.id, combined.source_rank asc
    ) deduped
    order by created_at desc, id desc
    limit 51
  )
  select coalesce(jsonb_agg(value order by created_at desc, id desc), '[]'::jsonb)
  into rolls
  from merged;

  select coalesce(jsonb_agg(to_jsonb(p) order by name), '[]'::jsonb)
  into presets
  from public.dice_presets p
  where p.campaign_id = p_campaign_id
    and (p.shared or p.owner_id = actor);

  select coalesce(jsonb_agg(to_jsonb(c) order by created_at desc), '[]'::jsonb)
  into checks
  from (
    select *
    from public.dice_checks
    where campaign_id = p_campaign_id
    order by created_at desc
    limit 30
  ) c;

  return jsonb_build_object(
    'rolls', rolls,
    'presets', presets,
    'checks', checks,
    'hasMore', jsonb_array_length(rolls) > 50
  );
end;
$$;
