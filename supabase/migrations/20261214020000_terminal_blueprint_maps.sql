-- 2D Terminal Vector Blueprint Module (CAD-MAP)
-- 3 public tables (including 1 minimal Realtime signal table) + 2 private tables + 10 SECURITY DEFINER RPCs

create table if not exists public.blueprint_sync (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  catalog_rev int not null default 0,
  updated_floor_id uuid null,
  floor_rev int not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.blueprint_maps (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 60),
  sort_order int not null default 0,
  is_unlocked boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.blueprint_floor_headers (
  id uuid primary key default gen_random_uuid(),
  map_id uuid not null references public.blueprint_maps(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  code text not null check (char_length(btrim(code)) between 1 and 12),
  title text not null check (char_length(btrim(title)) between 1 and 60),
  sort_order int not null default 0,
  is_unlocked boolean not null default false,
  grid_w int not null check (grid_w between 16 and 96),
  grid_h int not null check (grid_h between 16 and 64),
  revision int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (map_id, code)
);

create table if not exists private.blueprint_floor_bodies (
  floor_id uuid primary key references public.blueprint_floor_headers(id) on delete cascade,
  walkable_bits varbit not null,
  revealed_bits varbit not null,
  doors jsonb not null default '[]'::jsonb,
  stamps jsonb not null default '[]'::jsonb,
  labels jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists private.blueprint_tokens (
  id uuid primary key default gen_random_uuid(),
  floor_id uuid not null references public.blueprint_floor_headers(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  owner_user_id uuid null references public.profiles(id) on delete set null,
  kind text not null check (kind in ('pc', 'npc', 'threat', 'objective', 'vehicle')),
  label text not null check (char_length(btrim(label)) between 1 and 40),
  glyph text not null check (char_length(btrim(glyph)) between 1 and 4),
  is_hidden boolean not null default false,
  x real not null,
  y real not null,
  revision int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_blueprint_maps_campaign_sort
  on public.blueprint_maps (campaign_id, sort_order);
create index if not exists idx_blueprint_floors_map_sort
  on public.blueprint_floor_headers (map_id, sort_order);
create index if not exists idx_blueprint_floors_campaign
  on public.blueprint_floor_headers (campaign_id);
create index if not exists idx_blueprint_tokens_floor
  on private.blueprint_tokens (floor_id);
create index if not exists idx_blueprint_tokens_campaign
  on private.blueprint_tokens (campaign_id);

alter table public.blueprint_sync enable row level security;
alter table public.blueprint_maps enable row level security;
alter table public.blueprint_floor_headers enable row level security;

drop policy if exists blueprint_sync_select on public.blueprint_sync;
create policy blueprint_sync_select on public.blueprint_sync
  for select to authenticated
  using (private.is_member(campaign_id));

drop policy if exists blueprint_maps_select on public.blueprint_maps;
create policy blueprint_maps_select on public.blueprint_maps
  for select to authenticated
  using (
    private.is_member(campaign_id)
    and (is_unlocked or private.has_role(campaign_id, 'gm'))
  );

drop policy if exists blueprint_floor_headers_select on public.blueprint_floor_headers;
create policy blueprint_floor_headers_select on public.blueprint_floor_headers
  for select to authenticated
  using (
    private.is_member(campaign_id)
    and (
      private.has_role(campaign_id, 'gm')
      or (
        is_unlocked
        and exists (
          select 1
          from public.blueprint_maps m
          where m.id = map_id
            and m.is_unlocked
        )
      )
    )
  );

revoke all on table public.blueprint_sync from public, anon, authenticated;
grant select on table public.blueprint_sync to authenticated;

revoke all on table public.blueprint_maps from public, anon, authenticated;
grant select on table public.blueprint_maps to authenticated;

revoke all on table public.blueprint_floor_headers from public, anon, authenticated;
grant select on table public.blueprint_floor_headers to authenticated;

revoke all on table private.blueprint_floor_bodies from public, anon, authenticated;
revoke all on table private.blueprint_tokens from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'blueprint_sync'
    ) then
      alter publication supabase_realtime add table public.blueprint_sync;
    end if;
  end if;
end;
$$;

-- Bitset MSB-first helpers (bytea <-> varbit)

create or replace function private.blueprint_b64_to_varbit(
  p_b64 text,
  p_bit_len int
)
returns varbit
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_bytes bytea;
  v_expected_bytes int := ceil(p_bit_len / 8.0)::int;
  v_bits_text text;
begin
  if p_b64 is null or p_bit_len <= 0 then
    raise exception 'BLUEPRINT_INVALID_BODY';
  end if;
  begin
    v_bytes := decode(p_b64, 'base64');
  exception when others then
    raise exception 'BLUEPRINT_INVALID_BODY';
  end;
  if octet_length(v_bytes) <> v_expected_bytes then
    raise exception 'BLUEPRINT_INVALID_BODY';
  end if;
  select string_agg(get_byte(v_bytes, idx)::bit(8)::text, '' order by idx)
    into v_bits_text
  from generate_series(0, v_expected_bytes - 1) as idx;
  return substring(v_bits_text from 1 for p_bit_len)::varbit;
end;
$$;

create or replace function private.blueprint_varbit_to_b64(
  p_bits varbit
)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_len int := bit_length(p_bits);
  v_pad int := (8 - (v_len % 8)) % 8;
  v_padded varbit;
  v_byte_count int;
  v_hex text;
begin
  if v_len = 0 then
    return '';
  end if;
  v_padded := case when v_pad = 0 then p_bits else p_bits || repeat('0', v_pad)::varbit end;
  v_byte_count := bit_length(v_padded) / 8;
  select string_agg(
    lpad(to_hex(substring(v_padded from (idx * 8 + 1) for 8)::bit(8)::int), 2, '0'),
    '' order by idx
  )
    into v_hex
  from generate_series(0, v_byte_count - 1) as idx;
  return replace(encode(decode(v_hex, 'hex'), 'base64'), E'\n', '');
end;
$$;

create or replace function private.blueprint_bump_catalog_sync(
  p_campaign_id uuid
)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rev int;
begin
  insert into public.blueprint_sync(campaign_id, catalog_rev, updated_at)
  values (p_campaign_id, 1, now())
  on conflict (campaign_id) do update
    set catalog_rev = public.blueprint_sync.catalog_rev + 1,
        updated_at = now()
  returning catalog_rev into v_rev;
  return v_rev;
end;
$$;

create or replace function private.blueprint_bump_floor_sync(
  p_campaign_id uuid,
  p_floor_id uuid
)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rev int;
begin
  insert into public.blueprint_sync(campaign_id, updated_floor_id, floor_rev, updated_at)
  values (p_campaign_id, p_floor_id, 1, now())
  on conflict (campaign_id) do update
    set updated_floor_id = p_floor_id,
        floor_rev = public.blueprint_sync.floor_rev + 1,
        updated_at = now()
  returning floor_rev into v_rev;
  return v_rev;
end;
$$;

create or replace function private.blueprint_map_json(p_row public.blueprint_maps)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_row.id,
    'campaignId', p_row.campaign_id,
    'title', p_row.title,
    'sortOrder', p_row.sort_order,
    'isUnlocked', p_row.is_unlocked,
    'updatedAt', p_row.updated_at
  );
$$;

create or replace function private.blueprint_floor_header_json(p_row public.blueprint_floor_headers)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_row.id,
    'mapId', p_row.map_id,
    'campaignId', p_row.campaign_id,
    'code', p_row.code,
    'title', p_row.title,
    'sortOrder', p_row.sort_order,
    'isUnlocked', p_row.is_unlocked,
    'gridW', p_row.grid_w,
    'gridH', p_row.grid_h,
    'revision', p_row.revision,
    'updatedAt', p_row.updated_at
  );
$$;

create or replace function private.blueprint_token_json(p_row private.blueprint_tokens)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_row.id,
    'floorId', p_row.floor_id,
    'ownerUserId', p_row.owner_user_id,
    'kind', p_row.kind,
    'label', p_row.label,
    'glyph', p_row.glyph,
    'isHidden', p_row.is_hidden,
    'x', p_row.x,
    'y', p_row.y,
    'revision', p_row.revision
  );
$$;

create or replace function private.blueprint_valid_body(
  p_grid_w int,
  p_grid_h int,
  p_body jsonb
)
returns table(
  walkable_bits varbit,
  revealed_bits varbit,
  doors jsonb,
  stamps jsonb,
  labels jsonb
)
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_total_bits int := p_grid_w * p_grid_h;
  v_walk_b64 text;
  v_rev_b64 text;
  v_doors jsonb;
  v_stamps jsonb;
  v_labels jsonb;
  v_item jsonb;
  v_id text;
  v_x_num numeric;
  v_y_num numeric;
  v_x_int int;
  v_y_int int;
  v_rot_int int;
  v_text text;
  v_orient text;
  v_state text;
  v_kind text;
  v_size text;
begin
  if p_body is null or jsonb_typeof(p_body) <> 'object' then
    raise exception 'BLUEPRINT_INVALID_BODY';
  end if;
  if octet_length(p_body::text) > 65536 then
    raise exception 'BLUEPRINT_TOO_LARGE';
  end if;
  if jsonb_typeof(p_body->'walkableBitsB64') <> 'string'
     or jsonb_typeof(p_body->'revealedBitsB64') <> 'string' then
    raise exception 'BLUEPRINT_INVALID_BODY';
  end if;

  v_walk_b64 := p_body->>'walkableBitsB64';
  v_rev_b64 := p_body->>'revealedBitsB64';
  walkable_bits := private.blueprint_b64_to_varbit(v_walk_b64, v_total_bits);
  revealed_bits := private.blueprint_b64_to_varbit(v_rev_b64, v_total_bits);

  v_doors := coalesce(p_body->'doors', '[]'::jsonb);
  v_stamps := coalesce(p_body->'stamps', '[]'::jsonb);
  v_labels := coalesce(p_body->'labels', '[]'::jsonb);

  if jsonb_typeof(v_doors) <> 'array'
     or jsonb_typeof(v_stamps) <> 'array'
     or jsonb_typeof(v_labels) <> 'array' then
    raise exception 'BLUEPRINT_INVALID_BODY';
  end if;

  if jsonb_array_length(v_doors) > 120
     or jsonb_array_length(v_stamps) > 240
     or jsonb_array_length(v_labels) > 160 then
    raise exception 'BLUEPRINT_TOO_LARGE';
  end if;

  for v_item in select value from jsonb_array_elements(v_doors) loop
    if jsonb_typeof(v_item) <> 'object'
       or jsonb_typeof(v_item->'id') <> 'string'
       or jsonb_typeof(v_item->'x') <> 'number'
       or jsonb_typeof(v_item->'y') <> 'number'
       or jsonb_typeof(v_item->'orientation') <> 'string'
       or jsonb_typeof(v_item->'state') <> 'string' then
      raise exception 'BLUEPRINT_INVALID_BODY';
    end if;
    v_id := btrim(v_item->>'id');
    v_x_num := (v_item->>'x')::numeric;
    v_y_num := (v_item->>'y')::numeric;
    v_orient := v_item->>'orientation';
    v_state := v_item->>'state';
    if char_length(v_id) < 1 or char_length(v_id) > 36
       or v_x_num <> trunc(v_x_num) or v_y_num <> trunc(v_y_num) then
      raise exception 'BLUEPRINT_INVALID_BODY';
    end if;
    v_x_int := v_x_num::int;
    v_y_int := v_y_num::int;
    if v_x_int < 0 or v_x_int >= p_grid_w
       or v_y_int < 0 or v_y_int >= p_grid_h
       or v_orient not in ('h', 'v')
       or v_state not in ('open', 'closed', 'locked') then
      raise exception 'BLUEPRINT_INVALID_BODY';
    end if;
  end loop;

  for v_item in select value from jsonb_array_elements(v_stamps) loop
    if jsonb_typeof(v_item) <> 'object'
       or jsonb_typeof(v_item->'id') <> 'string'
       or jsonb_typeof(v_item->'kind') <> 'string'
       or jsonb_typeof(v_item->'x') <> 'number'
       or jsonb_typeof(v_item->'y') <> 'number'
       or jsonb_typeof(v_item->'rotation') <> 'number' then
      raise exception 'BLUEPRINT_INVALID_BODY';
    end if;
    v_id := btrim(v_item->>'id');
    v_kind := v_item->>'kind';
    v_x_num := (v_item->>'x')::numeric;
    v_y_num := (v_item->>'y')::numeric;
    if char_length(v_id) < 1 or char_length(v_id) > 36
       or v_x_num <> trunc(v_x_num) or v_y_num <> trunc(v_y_num)
       or ((v_item->>'rotation')::numeric) <> trunc((v_item->>'rotation')::numeric) then
      raise exception 'BLUEPRINT_INVALID_BODY';
    end if;
    v_x_int := v_x_num::int;
    v_y_int := v_y_num::int;
    v_rot_int := (v_item->>'rotation')::int;
    if v_kind not in (
         'elevator', 'generator', 'radiation', 'rail',
         'vent', 'camera', 'crate', 'stairs', 'alarm'
       )
       or v_x_int < 0 or v_x_int >= p_grid_w
       or v_y_int < 0 or v_y_int >= p_grid_h
       or v_rot_int not in (0, 90, 180, 270) then
      raise exception 'BLUEPRINT_INVALID_BODY';
    end if;
  end loop;

  for v_item in select value from jsonb_array_elements(v_labels) loop
    if jsonb_typeof(v_item) <> 'object'
       or jsonb_typeof(v_item->'id') <> 'string'
       or jsonb_typeof(v_item->'text') <> 'string'
       or jsonb_typeof(v_item->'x') <> 'number'
       or jsonb_typeof(v_item->'y') <> 'number'
       or jsonb_typeof(v_item->'size') <> 'string' then
      raise exception 'BLUEPRINT_INVALID_BODY';
    end if;
    v_id := btrim(v_item->>'id');
    v_text := btrim(v_item->>'text');
    v_x_num := (v_item->>'x')::numeric;
    v_y_num := (v_item->>'y')::numeric;
    v_size := v_item->>'size';
    if char_length(v_id) < 1 or char_length(v_id) > 36
       or char_length(v_text) < 1 or char_length(v_text) > 48
       or v_x_num < 0 or v_x_num > p_grid_w
       or v_y_num < 0 or v_y_num > p_grid_h
       or v_size not in ('sm', 'md') then
      raise exception 'BLUEPRINT_INVALID_BODY';
    end if;
  end loop;

  doors := v_doors;
  stamps := v_stamps;
  labels := v_labels;
  return next;
end;
$$;

create or replace function private.blueprint_redact_floor_for_player(
  p_grid_w int,
  p_grid_h int,
  p_walkable_bits varbit,
  p_revealed_bits varbit,
  p_doors jsonb,
  p_stamps jsonb,
  p_labels jsonb
)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_visible_walk varbit := p_walkable_bits & p_revealed_bits;
  v_doors jsonb;
  v_stamps jsonb;
  v_labels jsonb;
begin
  select coalesce(jsonb_agg(item), '[]'::jsonb)
    into v_doors
  from jsonb_array_elements(coalesce(p_doors, '[]'::jsonb)) as item
  where get_bit(
    p_revealed_bits,
    ((item->>'y')::int) * p_grid_w + ((item->>'x')::int)
  ) = 1;

  select coalesce(jsonb_agg(item), '[]'::jsonb)
    into v_stamps
  from jsonb_array_elements(coalesce(p_stamps, '[]'::jsonb)) as item
  where get_bit(
    p_revealed_bits,
    ((item->>'y')::int) * p_grid_w + ((item->>'x')::int)
  ) = 1;

  select coalesce(jsonb_agg(item), '[]'::jsonb)
    into v_labels
  from jsonb_array_elements(coalesce(p_labels, '[]'::jsonb)) as item
  where get_bit(
    p_revealed_bits,
    least(p_grid_h - 1, greatest(0, floor((item->>'y')::numeric)::int)) * p_grid_w
    + least(p_grid_w - 1, greatest(0, floor((item->>'x')::numeric)::int))
  ) = 1;

  return jsonb_build_object(
    'walkableBitsB64', private.blueprint_varbit_to_b64(v_visible_walk),
    'revealedBitsB64', private.blueprint_varbit_to_b64(p_revealed_bits),
    'doors', v_doors,
    'stamps', v_stamps,
    'labels', v_labels
  );
end;
$$;

revoke all on function private.blueprint_b64_to_varbit(text, int) from public, anon, authenticated;
revoke all on function private.blueprint_varbit_to_b64(varbit) from public, anon, authenticated;
revoke all on function private.blueprint_bump_catalog_sync(uuid) from public, anon, authenticated;
revoke all on function private.blueprint_bump_floor_sync(uuid, uuid) from public, anon, authenticated;
revoke all on function private.blueprint_map_json(public.blueprint_maps) from public, anon, authenticated;
revoke all on function private.blueprint_floor_header_json(public.blueprint_floor_headers) from public, anon, authenticated;
revoke all on function private.blueprint_token_json(private.blueprint_tokens) from public, anon, authenticated;
revoke all on function private.blueprint_valid_body(int, int, jsonb) from public, anon, authenticated;
revoke all on function private.blueprint_redact_floor_for_player(int, int, varbit, varbit, jsonb, jsonb, jsonb) from public, anon, authenticated;

-- 1. list_blueprint_catalog
create or replace function public.list_blueprint_catalog(
  p_campaign_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_is_gm boolean;
  v_catalog_rev int;
  v_maps jsonb;
  v_floors jsonb;
begin
  perform private.require_actor();
  if not private.is_member(p_campaign_id) then
    raise exception 'CAMPAIGN_ROLE_REQUIRED';
  end if;
  v_is_gm := private.has_role(p_campaign_id, 'gm');
  select coalesce(s.catalog_rev, 0)
    into v_catalog_rev
  from public.blueprint_sync s
  where s.campaign_id = p_campaign_id;
  v_catalog_rev := coalesce(v_catalog_rev, 0);

  select coalesce(jsonb_agg(private.blueprint_map_json(m) order by m.sort_order, m.created_at), '[]'::jsonb)
    into v_maps
  from public.blueprint_maps m
  where m.campaign_id = p_campaign_id
    and (v_is_gm or m.is_unlocked);

  select coalesce(jsonb_agg(private.blueprint_floor_header_json(f) order by f.sort_order, f.created_at), '[]'::jsonb)
    into v_floors
  from public.blueprint_floor_headers f
  join public.blueprint_maps m on m.id = f.map_id
  where f.campaign_id = p_campaign_id
    and (v_is_gm or (m.is_unlocked and f.is_unlocked));

  return jsonb_build_object(
    'catalogRev', v_catalog_rev,
    'maps', v_maps,
    'floorHeaders', v_floors
  );
end;
$$;

-- 2. get_blueprint_floor
create or replace function public.get_blueprint_floor(
  p_floor_id uuid,
  p_as_player boolean default false
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_floor public.blueprint_floor_headers;
  v_map public.blueprint_maps;
  v_body private.blueprint_floor_bodies;
  v_is_gm boolean;
  v_redact boolean;
  v_floor_rev int;
  v_redacted jsonb;
  v_tokens jsonb;
begin
  perform private.require_actor();
  select * into v_floor
  from public.blueprint_floor_headers
  where id = p_floor_id;
  if not found then
    raise exception 'BLUEPRINT_NOT_FOUND';
  end if;
  select * into v_map
  from public.blueprint_maps
  where id = v_floor.map_id;

  if not private.is_member(v_floor.campaign_id) then
    raise exception 'CAMPAIGN_ROLE_REQUIRED';
  end if;
  v_is_gm := private.has_role(v_floor.campaign_id, 'gm');
  if not v_is_gm and (not v_map.is_unlocked or not v_floor.is_unlocked) then
    raise exception 'BLUEPRINT_LOCKED';
  end if;

  select * into v_body
  from private.blueprint_floor_bodies
  where floor_id = p_floor_id;
  if not found then
    raise exception 'BLUEPRINT_NOT_FOUND';
  end if;

  select coalesce(s.floor_rev, 0)
    into v_floor_rev
  from public.blueprint_sync s
  where s.campaign_id = v_floor.campaign_id;
  v_floor_rev := coalesce(v_floor_rev, 0);

  v_redact := (not v_is_gm) or coalesce(p_as_player, false);
  if v_redact then
    v_redacted := private.blueprint_redact_floor_for_player(
      v_floor.grid_w,
      v_floor.grid_h,
      v_body.walkable_bits,
      v_body.revealed_bits,
      v_body.doors,
      v_body.stamps,
      v_body.labels
    );
    select coalesce(jsonb_agg(private.blueprint_token_json(t) order by t.created_at, t.id), '[]'::jsonb)
      into v_tokens
    from private.blueprint_tokens t
    where t.floor_id = p_floor_id
      and not t.is_hidden
      and get_bit(
        v_body.revealed_bits,
        least(v_floor.grid_h - 1, greatest(0, floor(t.y)::int)) * v_floor.grid_w
        + least(v_floor.grid_w - 1, greatest(0, floor(t.x)::int))
      ) = 1;
    return jsonb_build_object(
      'floorRev', v_floor_rev,
      'header', private.blueprint_floor_header_json(v_floor),
      'walkableBitsB64', v_redacted->>'walkableBitsB64',
      'revealedBitsB64', v_redacted->>'revealedBitsB64',
      'doors', v_redacted->'doors',
      'stamps', v_redacted->'stamps',
      'labels', v_redacted->'labels',
      'tokens', v_tokens
    );
  end if;

  select coalesce(jsonb_agg(private.blueprint_token_json(t) order by t.created_at, t.id), '[]'::jsonb)
    into v_tokens
  from private.blueprint_tokens t
  where t.floor_id = p_floor_id;

  return jsonb_build_object(
    'floorRev', v_floor_rev,
    'header', private.blueprint_floor_header_json(v_floor),
    'walkableBitsB64', private.blueprint_varbit_to_b64(v_body.walkable_bits),
    'revealedBitsB64', private.blueprint_varbit_to_b64(v_body.revealed_bits),
    'doors', v_body.doors,
    'stamps', v_body.stamps,
    'labels', v_body.labels,
    'tokens', v_tokens
  );
end;
$$;

-- 3. save_blueprint_map
create or replace function public.save_blueprint_map(
  p_campaign_id uuid,
  p_map_id uuid default null,
  p_title text default '',
  p_sort_order int default 0,
  p_is_unlocked boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text := btrim(coalesce(p_title, ''));
  v_count int;
  v_row public.blueprint_maps;
  v_catalog_rev int;
begin
  perform private.lock_campaign(p_campaign_id, 'gm');
  if char_length(v_title) < 1 or char_length(v_title) > 60 then
    raise exception 'BLUEPRINT_INVALID_BODY';
  end if;

  if p_map_id is null then
    select count(*) into v_count
    from public.blueprint_maps
    where campaign_id = p_campaign_id;
    if v_count >= 12 then
      raise exception 'BLUEPRINT_TOO_LARGE';
    end if;
    insert into public.blueprint_maps(campaign_id, title, sort_order, is_unlocked)
    values (p_campaign_id, v_title, coalesce(p_sort_order, 0), coalesce(p_is_unlocked, false))
    returning * into v_row;
  else
    update public.blueprint_maps
       set title = v_title,
           sort_order = coalesce(p_sort_order, sort_order),
           is_unlocked = coalesce(p_is_unlocked, is_unlocked),
           updated_at = now()
     where id = p_map_id
       and campaign_id = p_campaign_id
    returning * into v_row;
    if not found then
      raise exception 'BLUEPRINT_NOT_FOUND';
    end if;
  end if;

  v_catalog_rev := private.blueprint_bump_catalog_sync(p_campaign_id);
  return jsonb_build_object(
    'map', private.blueprint_map_json(v_row),
    'catalogRev', v_catalog_rev
  );
end;
$$;

-- 4. delete_blueprint_map
create or replace function public.delete_blueprint_map(
  p_map_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign_id uuid;
  v_catalog_rev int;
begin
  select campaign_id into v_campaign_id
  from public.blueprint_maps
  where id = p_map_id;
  if not found then
    raise exception 'BLUEPRINT_NOT_FOUND';
  end if;

  perform private.lock_campaign(v_campaign_id, 'gm');
  delete from public.blueprint_maps where id = p_map_id and campaign_id = v_campaign_id;
  if not found then
    raise exception 'BLUEPRINT_NOT_FOUND';
  end if;

  v_catalog_rev := private.blueprint_bump_catalog_sync(v_campaign_id);
  return jsonb_build_object(
    'deletedMapId', p_map_id,
    'catalogRev', v_catalog_rev
  );
end;
$$;

-- 5. save_blueprint_floor_meta
create or replace function public.save_blueprint_floor_meta(
  p_map_id uuid,
  p_floor_id uuid default null,
  p_code text default '',
  p_title text default '',
  p_sort_order int default 0,
  p_is_unlocked boolean default false,
  p_grid_w int default 64,
  p_grid_h int default 48
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_map public.blueprint_maps;
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_title text := btrim(coalesce(p_title, ''));
  v_count int;
  v_row public.blueprint_floor_headers;
  v_zero_bits varbit;
  v_catalog_rev int;
begin
  select * into v_map
  from public.blueprint_maps
  where id = p_map_id;
  if not found then
    raise exception 'BLUEPRINT_NOT_FOUND';
  end if;
  perform private.lock_campaign(v_map.campaign_id, 'gm');

  if char_length(v_code) < 1 or char_length(v_code) > 12
     or char_length(v_title) < 1 or char_length(v_title) > 60 then
    raise exception 'BLUEPRINT_INVALID_BODY';
  end if;

  if p_floor_id is null then
    if p_grid_w is null or p_grid_h is null
       or p_grid_w < 16 or p_grid_w > 96
       or p_grid_h < 16 or p_grid_h > 64 then
      raise exception 'BLUEPRINT_TOO_LARGE';
    end if;
    select count(*) into v_count
    from public.blueprint_floor_headers
    where map_id = p_map_id;
    if v_count >= 8 then
      raise exception 'BLUEPRINT_TOO_LARGE';
    end if;
    begin
      insert into public.blueprint_floor_headers(
        map_id, campaign_id, code, title, sort_order, is_unlocked, grid_w, grid_h
      )
      values (
        p_map_id, v_map.campaign_id, v_code, v_title,
        coalesce(p_sort_order, 0), coalesce(p_is_unlocked, false),
        p_grid_w, p_grid_h
      )
      returning * into v_row;
    exception when unique_violation then
      raise exception 'BLUEPRINT_DUPLICATE_CODE';
    end;
    v_zero_bits := repeat('0', p_grid_w * p_grid_h)::varbit;
    insert into private.blueprint_floor_bodies(floor_id, walkable_bits, revealed_bits)
    values (v_row.id, v_zero_bits, v_zero_bits);
  else
    begin
      update public.blueprint_floor_headers
         set code = v_code,
             title = v_title,
             sort_order = coalesce(p_sort_order, sort_order),
             is_unlocked = coalesce(p_is_unlocked, is_unlocked),
             updated_at = now()
       where id = p_floor_id
         and map_id = p_map_id
      returning * into v_row;
    exception when unique_violation then
      raise exception 'BLUEPRINT_DUPLICATE_CODE';
    end;
    if not found then
      raise exception 'BLUEPRINT_NOT_FOUND';
    end if;
  end if;

  v_catalog_rev := private.blueprint_bump_catalog_sync(v_map.campaign_id);
  return jsonb_build_object(
    'floorHeader', private.blueprint_floor_header_json(v_row),
    'catalogRev', v_catalog_rev
  );
end;
$$;

-- 6. delete_blueprint_floor
create or replace function public.delete_blueprint_floor(
  p_floor_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign_id uuid;
  v_catalog_rev int;
begin
  select campaign_id into v_campaign_id
  from public.blueprint_floor_headers
  where id = p_floor_id;
  if not found then
    raise exception 'BLUEPRINT_NOT_FOUND';
  end if;

  perform private.lock_campaign(v_campaign_id, 'gm');
  delete from public.blueprint_floor_headers where id = p_floor_id and campaign_id = v_campaign_id;
  if not found then
    raise exception 'BLUEPRINT_NOT_FOUND';
  end if;

  v_catalog_rev := private.blueprint_bump_catalog_sync(v_campaign_id);
  return jsonb_build_object(
    'deletedFloorId', p_floor_id,
    'catalogRev', v_catalog_rev
  );
end;
$$;

-- 7. save_blueprint_floor_body
create or replace function public.save_blueprint_floor_body(
  p_floor_id uuid,
  p_expected_revision int,
  p_body jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_floor public.blueprint_floor_headers;
  v_map public.blueprint_maps;
  v_prev private.blueprint_floor_bodies;
  v_valid record;
  v_before_proj jsonb;
  v_after_proj jsonb;
  v_floor_rev int;
  v_next_rev int;
begin
  select * into v_floor
  from public.blueprint_floor_headers
  where id = p_floor_id;
  if not found then
    raise exception 'BLUEPRINT_NOT_FOUND';
  end if;

  perform private.lock_campaign(v_floor.campaign_id, 'gm');

  select * into v_floor
  from public.blueprint_floor_headers
  where id = p_floor_id
  for update;
  if not found then
    raise exception 'BLUEPRINT_NOT_FOUND';
  end if;
  if v_floor.revision <> p_expected_revision then
    raise exception 'BLUEPRINT_CONFLICT';
  end if;

  select * into v_map
  from public.blueprint_maps
  where id = v_floor.map_id;

  select * into v_prev
  from private.blueprint_floor_bodies
  where floor_id = p_floor_id
  for update;

  select * into v_valid
  from private.blueprint_valid_body(v_floor.grid_w, v_floor.grid_h, p_body);

  if v_map.is_unlocked and v_floor.is_unlocked then
    v_before_proj := private.blueprint_redact_floor_for_player(
      v_floor.grid_w,
      v_floor.grid_h,
      v_prev.walkable_bits,
      v_prev.revealed_bits,
      v_prev.doors,
      v_prev.stamps,
      v_prev.labels
    );
    v_after_proj := private.blueprint_redact_floor_for_player(
      v_floor.grid_w,
      v_floor.grid_h,
      v_valid.walkable_bits,
      v_valid.revealed_bits,
      v_valid.doors,
      v_valid.stamps,
      v_valid.labels
    );
  end if;

  update private.blueprint_floor_bodies
     set walkable_bits = v_valid.walkable_bits,
         revealed_bits = v_valid.revealed_bits,
         doors = v_valid.doors,
         stamps = v_valid.stamps,
         labels = v_valid.labels,
         updated_at = now()
   where floor_id = p_floor_id;

  update public.blueprint_floor_headers
     set revision = revision + 1,
         updated_at = now()
   where id = p_floor_id
  returning revision into v_next_rev;

  if v_map.is_unlocked and v_floor.is_unlocked and (v_before_proj is distinct from v_after_proj) then
    v_floor_rev := private.blueprint_bump_floor_sync(v_floor.campaign_id, p_floor_id);
  else
    select coalesce(s.floor_rev, 0) into v_floor_rev
    from public.blueprint_sync s
    where s.campaign_id = v_floor.campaign_id;
    v_floor_rev := coalesce(v_floor_rev, 0);
  end if;

  return jsonb_build_object(
    'floorId', p_floor_id,
    'revision', v_next_rev,
    'floorRev', v_floor_rev
  );
end;
$$;

-- 8. save_blueprint_token
create or replace function public.save_blueprint_token(
  p_floor_id uuid,
  p_token_id uuid default null,
  p_owner_user_id uuid default null,
  p_kind text default 'pc',
  p_label text default '',
  p_glyph text default '',
  p_is_hidden boolean default false,
  p_x real default 0,
  p_y real default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_floor public.blueprint_floor_headers;
  v_map public.blueprint_maps;
  v_body private.blueprint_floor_bodies;
  v_prev private.blueprint_tokens;
  v_had_prev boolean := false;
  v_saved private.blueprint_tokens;
  v_label text := btrim(coalesce(p_label, ''));
  v_glyph text := btrim(coalesce(p_glyph, ''));
  v_count int;
  v_was_visible boolean := false;
  v_now_visible boolean := false;
  v_floor_rev int;
begin
  select * into v_floor
  from public.blueprint_floor_headers
  where id = p_floor_id;
  if not found then
    raise exception 'BLUEPRINT_NOT_FOUND';
  end if;
  perform private.lock_campaign(v_floor.campaign_id, 'gm');

  select * into v_map from public.blueprint_maps where id = v_floor.map_id;
  select * into v_body from private.blueprint_floor_bodies where floor_id = p_floor_id;

  if p_kind not in ('pc', 'npc', 'threat', 'objective', 'vehicle')
     or char_length(v_label) < 1 or char_length(v_label) > 40
     or char_length(v_glyph) < 1 or char_length(v_glyph) > 4 then
    raise exception 'BLUEPRINT_INVALID_BODY';
  end if;

  if p_x is null or p_y is null or p_x <> p_x or p_y <> p_y
     or p_x < 0 or p_x > v_floor.grid_w
     or p_y < 0 or p_y > v_floor.grid_h then
    raise exception 'BLUEPRINT_OUT_OF_BOUNDS';
  end if;

  if p_owner_user_id is not null then
    if not exists (
      select 1
      from public.campaign_members cm
      where cm.campaign_id = v_floor.campaign_id
        and cm.user_id = p_owner_user_id
        and cm.active
    ) then
      raise exception 'BLUEPRINT_INVALID_BODY';
    end if;
  end if;

  if p_token_id is null then
    select count(*) into v_count
    from private.blueprint_tokens
    where floor_id = p_floor_id;
    if v_count >= 80 then
      raise exception 'BLUEPRINT_TOO_LARGE';
    end if;
    insert into private.blueprint_tokens(
      floor_id, campaign_id, owner_user_id, kind, label, glyph, is_hidden, x, y
    )
    values (
      p_floor_id, v_floor.campaign_id, p_owner_user_id, p_kind, v_label, v_glyph,
      coalesce(p_is_hidden, false), p_x, p_y
    )
    returning * into v_saved;
  else
    select * into v_prev
    from private.blueprint_tokens
    where id = p_token_id
      and floor_id = p_floor_id
    for update;
    if not found then
      raise exception 'BLUEPRINT_NOT_FOUND';
    end if;
    v_had_prev := true;
    update private.blueprint_tokens
       set owner_user_id = p_owner_user_id,
           kind = p_kind,
           label = v_label,
           glyph = v_glyph,
           is_hidden = coalesce(p_is_hidden, false),
           x = p_x,
           y = p_y,
           revision = revision + 1,
           updated_at = now()
     where id = p_token_id
    returning * into v_saved;
  end if;

  if v_map.is_unlocked and v_floor.is_unlocked then
    if v_had_prev and not v_prev.is_hidden then
      v_was_visible := get_bit(
        v_body.revealed_bits,
        least(v_floor.grid_h - 1, greatest(0, floor(v_prev.y)::int)) * v_floor.grid_w
        + least(v_floor.grid_w - 1, greatest(0, floor(v_prev.x)::int))
      ) = 1;
    end if;
    if not v_saved.is_hidden then
      v_now_visible := get_bit(
        v_body.revealed_bits,
        least(v_floor.grid_h - 1, greatest(0, floor(v_saved.y)::int)) * v_floor.grid_w
        + least(v_floor.grid_w - 1, greatest(0, floor(v_saved.x)::int))
      ) = 1;
    end if;
  end if;

  if v_was_visible or v_now_visible then
    v_floor_rev := private.blueprint_bump_floor_sync(v_floor.campaign_id, p_floor_id);
  else
    select coalesce(s.floor_rev, 0) into v_floor_rev
    from public.blueprint_sync s
    where s.campaign_id = v_floor.campaign_id;
    v_floor_rev := coalesce(v_floor_rev, 0);
  end if;

  return jsonb_build_object(
    'token', private.blueprint_token_json(v_saved),
    'floorRev', v_floor_rev
  );
end;
$$;

-- 9. delete_blueprint_token
create or replace function public.delete_blueprint_token(
  p_token_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token private.blueprint_tokens;
  v_floor public.blueprint_floor_headers;
  v_map public.blueprint_maps;
  v_body private.blueprint_floor_bodies;
  v_was_visible boolean := false;
  v_floor_rev int;
begin
  select * into v_token
  from private.blueprint_tokens
  where id = p_token_id;
  if not found then
    raise exception 'BLUEPRINT_NOT_FOUND';
  end if;
  perform private.lock_campaign(v_token.campaign_id, 'gm');

  delete from private.blueprint_tokens
  where id = p_token_id
  returning * into v_token;
  if not found then
    raise exception 'BLUEPRINT_NOT_FOUND';
  end if;

  select * into v_floor from public.blueprint_floor_headers where id = v_token.floor_id;
  select * into v_map from public.blueprint_maps where id = v_floor.map_id;
  select * into v_body from private.blueprint_floor_bodies where floor_id = v_token.floor_id;

  if v_map.is_unlocked and v_floor.is_unlocked and not v_token.is_hidden then
    v_was_visible := get_bit(
      v_body.revealed_bits,
      least(v_floor.grid_h - 1, greatest(0, floor(v_token.y)::int)) * v_floor.grid_w
      + least(v_floor.grid_w - 1, greatest(0, floor(v_token.x)::int))
    ) = 1;
  end if;

  if v_was_visible then
    v_floor_rev := private.blueprint_bump_floor_sync(v_token.campaign_id, v_token.floor_id);
  else
    select coalesce(s.floor_rev, 0) into v_floor_rev
    from public.blueprint_sync s
    where s.campaign_id = v_token.campaign_id;
    v_floor_rev := coalesce(v_floor_rev, 0);
  end if;

  return jsonb_build_object(
    'deletedTokenId', p_token_id,
    'floorRev', v_floor_rev
  );
end;
$$;

-- 10. move_blueprint_token (single-row FOR UPDATE; NEVER locks campaigns)
create or replace function public.move_blueprint_token(
  p_token_id uuid,
  p_x real,
  p_y real,
  p_expected_revision int
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_campaign_id uuid;
  v_token private.blueprint_tokens;
  v_floor public.blueprint_floor_headers;
  v_map public.blueprint_maps;
  v_body private.blueprint_floor_bodies;
  v_is_gm boolean;
  v_cx int;
  v_cy int;
  v_bit_idx int;
  v_saved private.blueprint_tokens;
  v_was_visible boolean := false;
  v_now_visible boolean := false;
  v_floor_rev int;
begin
  select campaign_id into v_campaign_id
  from private.blueprint_tokens
  where id = p_token_id;
  if not found then
    raise exception 'BLUEPRINT_NOT_FOUND';
  end if;

  v_actor := private.require_active_campaign_write(v_campaign_id);

  select * into v_token
  from private.blueprint_tokens
  where id = p_token_id
  for update;
  if not found then
    raise exception 'BLUEPRINT_NOT_FOUND';
  end if;

  if not private.is_member(v_token.campaign_id) then
    raise exception 'TOKEN_NOT_OWNED';
  end if;
  v_is_gm := private.has_role(v_token.campaign_id, 'gm');
  if not v_is_gm then
    if not (
      private.has_role(v_token.campaign_id, 'player')
      and v_token.owner_user_id = v_actor
    ) then
      raise exception 'TOKEN_NOT_OWNED';
    end if;
  end if;

  select * into v_floor from public.blueprint_floor_headers where id = v_token.floor_id;
  select * into v_map from public.blueprint_maps where id = v_floor.map_id;
  select * into v_body from private.blueprint_floor_bodies where floor_id = v_token.floor_id;

  if p_x is null or p_y is null or p_x <> p_x or p_y <> p_y
     or p_x < 0 or p_x > v_floor.grid_w
     or p_y < 0 or p_y > v_floor.grid_h then
    raise exception 'BLUEPRINT_OUT_OF_BOUNDS';
  end if;

  if not v_is_gm then
    if not v_map.is_unlocked or not v_floor.is_unlocked or v_token.is_hidden then
      raise exception 'BLUEPRINT_LOCKED';
    end if;
    v_cx := least(v_floor.grid_w - 1, greatest(0, floor(p_x)::int));
    v_cy := least(v_floor.grid_h - 1, greatest(0, floor(p_y)::int));
    v_bit_idx := v_cy * v_floor.grid_w + v_cx;
    if get_bit(v_body.revealed_bits, v_bit_idx) <> 1
       or get_bit(v_body.walkable_bits, v_bit_idx) <> 1 then
      raise exception 'BLUEPRINT_INVALID_MOVE';
    end if;
  end if;

  if v_token.revision <> p_expected_revision then
    raise exception 'TOKEN_CONFLICT';
  end if;

  update private.blueprint_tokens
     set x = p_x,
         y = p_y,
         revision = revision + 1,
         updated_at = now()
   where id = p_token_id
  returning * into v_saved;

  if v_map.is_unlocked and v_floor.is_unlocked and not v_saved.is_hidden then
    v_was_visible := get_bit(
      v_body.revealed_bits,
      least(v_floor.grid_h - 1, greatest(0, floor(v_token.y)::int)) * v_floor.grid_w
      + least(v_floor.grid_w - 1, greatest(0, floor(v_token.x)::int))
    ) = 1;
    v_now_visible := get_bit(
      v_body.revealed_bits,
      least(v_floor.grid_h - 1, greatest(0, floor(v_saved.y)::int)) * v_floor.grid_w
      + least(v_floor.grid_w - 1, greatest(0, floor(v_saved.x)::int))
    ) = 1;
  end if;

  if v_was_visible or v_now_visible then
    v_floor_rev := private.blueprint_bump_floor_sync(v_token.campaign_id, v_token.floor_id);
  else
    select coalesce(s.floor_rev, 0) into v_floor_rev
    from public.blueprint_sync s
    where s.campaign_id = v_token.campaign_id;
    v_floor_rev := coalesce(v_floor_rev, 0);
  end if;

  return jsonb_build_object(
    'token', private.blueprint_token_json(v_saved),
    'floorRev', v_floor_rev
  );
end;
$$;

revoke all on function public.list_blueprint_catalog(uuid) from public, anon, authenticated;
grant execute on function public.list_blueprint_catalog(uuid) to authenticated;

revoke all on function public.get_blueprint_floor(uuid, boolean) from public, anon, authenticated;
grant execute on function public.get_blueprint_floor(uuid, boolean) to authenticated;

revoke all on function public.save_blueprint_map(uuid, uuid, text, int, boolean) from public, anon, authenticated;
grant execute on function public.save_blueprint_map(uuid, uuid, text, int, boolean) to authenticated;

revoke all on function public.delete_blueprint_map(uuid) from public, anon, authenticated;
grant execute on function public.delete_blueprint_map(uuid) to authenticated;

revoke all on function public.save_blueprint_floor_meta(uuid, uuid, text, text, int, boolean, int, int) from public, anon, authenticated;
grant execute on function public.save_blueprint_floor_meta(uuid, uuid, text, text, int, boolean, int, int) to authenticated;

revoke all on function public.delete_blueprint_floor(uuid) from public, anon, authenticated;
grant execute on function public.delete_blueprint_floor(uuid) to authenticated;

revoke all on function public.save_blueprint_floor_body(uuid, int, jsonb) from public, anon, authenticated;
grant execute on function public.save_blueprint_floor_body(uuid, int, jsonb) to authenticated;

revoke all on function public.save_blueprint_token(uuid, uuid, uuid, text, text, text, boolean, real, real) from public, anon, authenticated;
grant execute on function public.save_blueprint_token(uuid, uuid, uuid, text, text, text, boolean, real, real) to authenticated;

revoke all on function public.delete_blueprint_token(uuid) from public, anon, authenticated;
grant execute on function public.delete_blueprint_token(uuid) to authenticated;

revoke all on function public.move_blueprint_token(uuid, real, real, int) from public, anon, authenticated;
grant execute on function public.move_blueprint_token(uuid, real, real, int) to authenticated;
