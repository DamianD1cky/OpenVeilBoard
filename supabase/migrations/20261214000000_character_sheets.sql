alter table public.campaign_settings
  add column if not exists rule_system text not null default 'generic'
    check (rule_system in ('generic', 'city_of_mist'));

create table if not exists public.campaign_sheets (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  kind text not null check (kind in ('pc', 'crew', 'npc', 'danger')),
  owner_user_id uuid references public.profiles(id) on delete set null,
  visibility text not null check (visibility in ('gm_only', 'revealed')),
  schema_version int not null default 1 check (schema_version >= 1),
  name text not null check (char_length(name) between 1 and 80),
  portrait_path text,
  core_data jsonb not null default '{}'::jsonb check (jsonb_typeof(core_data) = 'object'),
  modules jsonb not null default '{}'::jsonb check (jsonb_typeof(modules) = 'object'),
  version int not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind not in ('pc', 'crew') or visibility = 'revealed'),
  check (kind = 'pc' or owner_user_id is null),
  check (kind <> 'pc' or char_length(name) between 1 and 40),
  check (octet_length(core_data::text) + octet_length(modules::text) <= 32768)
);

create index if not exists campaign_sheets_campaign_idx
  on public.campaign_sheets (campaign_id, kind, created_at, id);

create unique index if not exists campaign_sheets_one_crew_idx
  on public.campaign_sheets (campaign_id)
  where kind = 'crew';

create unique index if not exists campaign_sheets_one_pc_per_owner_idx
  on public.campaign_sheets (campaign_id, owner_user_id)
  where kind = 'pc' and owner_user_id is not null;

create table if not exists private.campaign_sheet_secrets (
  sheet_id uuid primary key references public.campaign_sheets(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  secret_portrait_path text,
  secret_core jsonb not null default '{}'::jsonb check (jsonb_typeof(secret_core) = 'object'),
  secret_modules jsonb not null default '{}'::jsonb check (jsonb_typeof(secret_modules) = 'object'),
  updated_at timestamptz not null default now(),
  check (octet_length(secret_core::text) + octet_length(secret_modules::text) <= 32768)
);

create index if not exists campaign_sheet_secrets_campaign_idx
  on private.campaign_sheet_secrets (campaign_id);

do $realtime$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'campaign_sheets'
    ) then
      alter publication supabase_realtime add table public.campaign_sheets;
    end if;
  end if;
end;
$realtime$;

revoke all on public.campaign_sheets from public, anon, authenticated;
grant select on public.campaign_sheets to authenticated;

revoke all on private.campaign_sheet_secrets from public, anon, authenticated;

alter table public.campaign_sheets enable row level security;

drop policy if exists campaign_sheets_select on public.campaign_sheets;
create policy campaign_sheets_select
  on public.campaign_sheets
  for select
  to authenticated
  using (
    private.is_member(campaign_id)
    and (
      visibility = 'revealed'
      or private.is_campaign_gm(campaign_id)
    )
  );

create or replace function private.storage_sheet_id(object_name text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
declare
  segment text := split_part(object_name, '/', 2);
begin
  if segment ~ '^sheet-[0-9a-f-]{36}$' then
    return substr(segment, 7)::uuid;
  end if;
  return null;
exception when invalid_text_representation then
  return null;
end;
$$;

revoke all on function private.storage_sheet_id(text) from public, anon, authenticated;
grant execute on function private.storage_sheet_id(text) to authenticated;

create or replace function private.is_secret_only_portrait(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from private.campaign_sheet_secrets sec
    join public.campaign_sheets s on s.id = sec.sheet_id
    where sec.secret_portrait_path = object_name
      and (s.visibility <> 'revealed' or s.portrait_path is distinct from object_name)
  );
$$;

revoke all on function private.is_secret_only_portrait(text) from public, anon, authenticated;
grant execute on function private.is_secret_only_portrait(text) to authenticated;

create or replace function private.portrait_quota_available(p_campaign_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    p_campaign_id is not null
    and private.is_member(p_campaign_id)
    and exists (
      select 1
      from public.campaigns c
      where c.id = p_campaign_id
        and c.status = 'active'
    )
    and (
      select count(*)
      from storage.objects o
      where o.bucket_id = 'campaign-portraits'
        and o.name like p_campaign_id::text || '/%'
    ) < 80;
$$;

revoke all on function private.portrait_quota_available(uuid) from public, anon, authenticated;
grant execute on function private.portrait_quota_available(uuid) to authenticated;

create or replace function private.require_active_campaign_write(p_campaign_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := private.require_actor();
begin
  perform private.require_writes();
  if not exists (
    select 1
    from public.campaigns c
    where c.id = p_campaign_id
      and c.status = 'active'
  ) then
    raise exception 'CAMPAIGN_NOT_ACTIVE';
  end if;
  return actor;
end;
$$;

revoke all on function private.require_active_campaign_write(uuid) from public, anon, authenticated;

create or replace function private.validate_portrait_path(
  p_campaign_id uuid,
  p_sheet_id uuid,
  p_path text
)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  trimmed text;
begin
  if p_path is null then
    return null;
  end if;
  trimmed := btrim(p_path);
  if trimmed = '' then
    return null;
  end if;
  if trimmed !~ ('^' || p_campaign_id::text || '/sheet-' || p_sheet_id::text || '/[0-9a-f-]{36}\.(webp|jpg)$') then
    raise exception 'INVALID_PORTRAIT_PATH';
  end if;
  return trimmed;
end;
$$;

revoke all on function private.validate_portrait_path(uuid, uuid, text) from public, anon, authenticated;

create or replace function private.validate_sheet_modules_quota(p_modules jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  mod_entry record;
  item_count int;
begin
  if p_modules is null then
    return;
  end if;
  if jsonb_typeof(p_modules) <> 'object' then
    raise exception 'INVALID_SHEET_PAYLOAD';
  end if;
  for mod_entry in select key, value from jsonb_each(p_modules) loop
    if jsonb_typeof(mod_entry.value) = 'object'
      and mod_entry.value ? 'items'
      and jsonb_typeof(mod_entry.value -> 'items') = 'object' then
      select count(*) into item_count
      from jsonb_object_keys(mod_entry.value -> 'items');
      if item_count > 24 then
        raise exception 'MODULE_ITEM_LIMIT_EXCEEDED';
      end if;
    end if;
  end loop;
end;
$$;

revoke all on function private.validate_sheet_modules_quota(jsonb) from public, anon, authenticated;

create or replace function private.sheet_envelope_json(
  p_sheet public.campaign_sheets,
  p_include_secret boolean
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  sec private.campaign_sheet_secrets;
  base jsonb;
begin
  base := jsonb_build_object(
    'id', p_sheet.id,
    'campaignId', p_sheet.campaign_id,
    'kind', p_sheet.kind,
    'ownerUserId', p_sheet.owner_user_id,
    'visibility', p_sheet.visibility,
    'schemaVersion', p_sheet.schema_version,
    'name', p_sheet.name,
    'portraitPath', p_sheet.portrait_path,
    'coreData', p_sheet.core_data,
    'modules', p_sheet.modules,
    'version', p_sheet.version,
    'createdAt', p_sheet.created_at,
    'updatedAt', p_sheet.updated_at
  );
  if p_include_secret then
    select * into sec
    from private.campaign_sheet_secrets
    where sheet_id = p_sheet.id;
    if found then
      base := base || jsonb_build_object(
        'secretOverlay',
        jsonb_build_object(
          'secretPortraitPath', sec.secret_portrait_path,
          'secretCore', sec.secret_core,
          'secretModules', sec.secret_modules,
          'updatedAt', sec.updated_at
        )
      );
    end if;
  end if;
  return base;
end;
$$;

revoke all on function private.sheet_envelope_json(public.campaign_sheets, boolean) from public, anon, authenticated;

create or replace function private.seed_campaign_crew_sheet()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.campaign_sheets (
    campaign_id, kind, owner_user_id, visibility, name, core_data, modules
  ) values (
    new.id, 'crew', null, 'revealed', '团队档案', jsonb_build_object('intro', ''), '{}'::jsonb
  )
  on conflict (campaign_id) where kind = 'crew' do nothing;
  return new;
end;
$$;

revoke all on function private.seed_campaign_crew_sheet() from public, anon, authenticated;

drop trigger if exists seed_campaign_crew_sheet on public.campaigns;
create trigger seed_campaign_crew_sheet
  after insert on public.campaigns
  for each row
  execute function private.seed_campaign_crew_sheet();

create or replace function private.seed_member_pc_sheet()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  seeded_name text;
begin
  if new.active and new.role = 'player' then
    seeded_name := left(coalesce(nullif(btrim(new.character_name), ''), '调查员'), 40);
    insert into public.campaign_sheets (
      campaign_id, kind, owner_user_id, visibility, name, core_data, modules
    ) values (
      new.campaign_id,
      'pc',
      new.user_id,
      'revealed',
      seeded_name,
      jsonb_build_object(
        'intro', coalesce(new.profile_text, ''),
        'subtitle', coalesce(new.job_title, '')
      ),
      '{}'::jsonb
    )
    on conflict (campaign_id, owner_user_id) where kind = 'pc' and owner_user_id is not null do nothing;
  end if;
  return new;
end;
$$;

revoke all on function private.seed_member_pc_sheet() from public, anon, authenticated;

drop trigger if exists seed_member_pc_sheet on public.campaign_members;
create trigger seed_member_pc_sheet
  after insert or update of role, active on public.campaign_members
  for each row
  execute function private.seed_member_pc_sheet();

insert into public.campaign_sheets (
  campaign_id, kind, owner_user_id, visibility, name, core_data, modules
)
select
  c.id,
  'crew',
  null,
  'revealed',
  '团队档案',
  jsonb_build_object('intro', ''),
  '{}'::jsonb
from public.campaigns c
on conflict (campaign_id) where kind = 'crew' do nothing;

insert into public.campaign_sheets (
  campaign_id, kind, owner_user_id, visibility, name, core_data, modules
)
select
  m.campaign_id,
  'pc',
  m.user_id,
  'revealed',
  left(coalesce(nullif(btrim(m.character_name), ''), '调查员'), 40),
  jsonb_build_object(
    'intro', coalesce(m.profile_text, ''),
    'subtitle', coalesce(m.job_title, '')
  ),
  '{}'::jsonb
from public.campaign_members m
where m.active and m.role = 'player'
on conflict (campaign_id, owner_user_id) where kind = 'pc' and owner_user_id is not null do nothing;

create or replace function public.update_member_profile(
  p_campaign_id uuid,
  p_character_name text,
  p_job_title text,
  p_profile_text text
)
returns public.campaign_members
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  actor uuid := private.require_actor();
  result public.campaign_members;
  before_name text;
  before_job text;
  normalized_name text := trim(p_character_name);
  normalized_job text := trim(p_job_title);
  normalized_profile text := trim(coalesce(p_profile_text, ''));
begin
  perform private.lock_campaign(p_campaign_id, null);
  if char_length(normalized_name) not between 1 and 40
    or char_length(normalized_job) not between 1 and 40
    or char_length(normalized_profile) > 2000 then
    raise exception 'INVALID_MEMBER_PROFILE';
  end if;
  select character_name, job_title into before_name, before_job
  from public.campaign_members
  where campaign_id = p_campaign_id and user_id = actor and active
  for update;
  if not found then raise exception 'MEMBER_NOT_ACTIVE'; end if;
  update public.campaign_members set
    character_name = normalized_name,
    job_title = normalized_job,
    profile_text = normalized_profile
  where campaign_id = p_campaign_id and user_id = actor
  returning * into result;
  update public.campaign_sheets set
    name = normalized_name,
    version = version + 1,
    updated_at = now()
  where campaign_id = p_campaign_id
    and kind = 'pc'
    and owner_user_id = actor
    and name is distinct from normalized_name;
  insert into public.event_log(
    campaign_id, actor_id, event_type, entity_type, entity_id, payload
  ) values (
    p_campaign_id, actor, 'member_profile_updated', 'member', actor,
    jsonb_build_object(
      'before', jsonb_build_object(
        'character_name', before_name,
        'job_title', before_job
      ),
      'after', jsonb_build_object(
        'character_name', result.character_name,
        'job_title', result.job_title
      )
    )
  );
  return result;
end;
$$;

revoke all on function public.update_member_profile(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.update_member_profile(uuid, text, text, text) to authenticated;

create or replace function public.get_campaign_sheets(p_campaign_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  is_gm boolean;
  rule_sys text;
  sheet_list jsonb;
begin
  perform private.require_actor();
  if not private.is_member(p_campaign_id) then
    raise exception 'CAMPAIGN_ROLE_REQUIRED';
  end if;
  is_gm := private.is_campaign_gm(p_campaign_id);
  select coalesce(cs.rule_system, 'generic') into rule_sys
  from public.campaign_settings cs
  where cs.campaign_id = p_campaign_id;
  if rule_sys is null then
    rule_sys := 'generic';
  end if;
  select coalesce(
    jsonb_agg(
      private.sheet_envelope_json(s, is_gm)
      order by
        case s.kind
          when 'crew' then 0
          when 'pc' then 1
          when 'npc' then 2
          else 3
        end,
        s.created_at,
        s.id
    ),
    '[]'::jsonb
  )
  into sheet_list
  from public.campaign_sheets s
  where s.campaign_id = p_campaign_id
    and (s.visibility = 'revealed' or is_gm);
  return jsonb_build_object(
    'ruleSystem', rule_sys,
    'sheets', sheet_list
  );
end;
$$;

revoke all on function public.get_campaign_sheets(uuid) from public, anon, authenticated;
grant execute on function public.get_campaign_sheets(uuid) to authenticated;

create or replace function public.create_campaign_sheet(
  p_campaign_id uuid,
  p_kind text,
  p_visibility text default 'revealed',
  p_name text default '',
  p_core_data jsonb default '{}'::jsonb,
  p_modules jsonb default '{}'::jsonb,
  p_secret_core jsonb default '{}'::jsonb,
  p_secret_modules jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized_name text := btrim(coalesce(p_name, ''));
  core_payload jsonb := coalesce(p_core_data, '{}'::jsonb);
  modules_payload jsonb := coalesce(p_modules, '{}'::jsonb);
  secret_core_payload jsonb := coalesce(p_secret_core, '{}'::jsonb);
  secret_modules_payload jsonb := coalesce(p_secret_modules, '{}'::jsonb);
  merged_secret_core jsonb;
  merged_secret_modules jsonb;
  sheet_count int;
  created_sheet public.campaign_sheets;
begin
  perform private.require_active_campaign_write(p_campaign_id);
  if not private.has_role(p_campaign_id, 'gm') then
    raise exception 'CAMPAIGN_ROLE_REQUIRED';
  end if;
  if p_kind not in ('pc', 'npc', 'danger') then
    raise exception 'INVALID_SHEET_KIND';
  end if;
  if p_visibility not in ('gm_only', 'revealed') then
    raise exception 'INVALID_SHEET_VISIBILITY';
  end if;
  if p_kind = 'pc' and p_visibility <> 'revealed' then
    raise exception 'INVALID_SHEET_VISIBILITY';
  end if;
  if p_kind = 'pc' then
    if char_length(normalized_name) not between 1 and 40 then
      raise exception 'INVALID_SHEET_NAME';
    end if;
  else
    if char_length(normalized_name) not between 1 and 80 then
      raise exception 'INVALID_SHEET_NAME';
    end if;
  end if;
  if jsonb_typeof(core_payload) <> 'object'
    or jsonb_typeof(modules_payload) <> 'object'
    or jsonb_typeof(secret_core_payload) <> 'object'
    or jsonb_typeof(secret_modules_payload) <> 'object' then
    raise exception 'INVALID_SHEET_PAYLOAD';
  end if;
  perform private.validate_sheet_modules_quota(modules_payload);
  perform private.validate_sheet_modules_quota(secret_modules_payload);
  select count(*) into sheet_count
  from public.campaign_sheets
  where campaign_id = p_campaign_id;
  if sheet_count >= 60 then
    raise exception 'SHEET_QUOTA_EXCEEDED';
  end if;
  if p_visibility = 'gm_only' then
    merged_secret_core := core_payload || secret_core_payload || jsonb_build_object('name', normalized_name);
    merged_secret_modules := modules_payload || secret_modules_payload;
    perform private.validate_sheet_modules_quota(merged_secret_modules);
    insert into public.campaign_sheets (
      campaign_id, kind, owner_user_id, visibility, name, portrait_path, core_data, modules
    ) values (
      p_campaign_id, p_kind, null, 'gm_only', '未公开档案', null, '{}'::jsonb, '{}'::jsonb
    )
    returning * into created_sheet;
    insert into private.campaign_sheet_secrets (
      sheet_id, campaign_id, secret_portrait_path, secret_core, secret_modules
    ) values (
      created_sheet.id, p_campaign_id, null, merged_secret_core, merged_secret_modules
    );
  else
    insert into public.campaign_sheets (
      campaign_id, kind, owner_user_id, visibility, name, portrait_path, core_data, modules
    ) values (
      p_campaign_id, p_kind, null, 'revealed', normalized_name, null, core_payload, modules_payload
    )
    returning * into created_sheet;
    if secret_core_payload <> '{}'::jsonb or secret_modules_payload <> '{}'::jsonb then
      insert into private.campaign_sheet_secrets (
        sheet_id, campaign_id, secret_portrait_path, secret_core, secret_modules
      ) values (
        created_sheet.id, p_campaign_id, null, secret_core_payload, secret_modules_payload
      );
    end if;
  end if;
  return jsonb_build_object(
    'ok', true,
    'sheet', private.sheet_envelope_json(created_sheet, true)
  );
end;
$$;

revoke all on function public.create_campaign_sheet(uuid, text, text, text, jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.create_campaign_sheet(uuid, text, text, text, jsonb, jsonb, jsonb, jsonb) to authenticated;

create or replace function public.assign_campaign_sheet_owner(
  p_sheet_id uuid,
  p_owner_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_sheet public.campaign_sheets;
  prior_sheet_id uuid;
begin
  perform private.require_actor();
  perform private.require_writes();
  select * into target_sheet
  from public.campaign_sheets
  where id = p_sheet_id
  for update;
  if not found then
    raise exception 'SHEET_NOT_FOUND';
  end if;
  if not exists (
    select 1 from public.campaigns c
    where c.id = target_sheet.campaign_id and c.status = 'active'
  ) then
    raise exception 'CAMPAIGN_NOT_ACTIVE';
  end if;
  if not private.has_role(target_sheet.campaign_id, 'gm') then
    raise exception 'CAMPAIGN_ROLE_REQUIRED';
  end if;
  if target_sheet.kind <> 'pc' then
    raise exception 'INVALID_SHEET_KIND';
  end if;
  if p_owner_user_id is not null then
    if not exists (
      select 1
      from public.campaign_members m
      where m.campaign_id = target_sheet.campaign_id
        and m.user_id = p_owner_user_id
        and m.active
        and m.role = 'player'
    ) then
      raise exception 'INVALID_SHEET_OWNER';
    end if;
    select id into prior_sheet_id
    from public.campaign_sheets
    where campaign_id = target_sheet.campaign_id
      and kind = 'pc'
      and owner_user_id = p_owner_user_id
      and id <> p_sheet_id
    for update;
    if found then
      update public.campaign_sheets
      set
        owner_user_id = null,
        version = version + 1,
        updated_at = now()
      where id = prior_sheet_id;
    end if;
  end if;
  update public.campaign_sheets
  set
    owner_user_id = p_owner_user_id,
    version = version + 1,
    updated_at = now()
  where id = p_sheet_id
  returning * into target_sheet;
  return jsonb_build_object(
    'ok', true,
    'sheet', private.sheet_envelope_json(target_sheet, true),
    'clearedSheetId', prior_sheet_id
  );
end;
$$;

revoke all on function public.assign_campaign_sheet_owner(uuid, uuid) from public, anon, authenticated;
grant execute on function public.assign_campaign_sheet_owner(uuid, uuid) to authenticated;

create or replace function public.upsert_campaign_sheet_core(
  p_sheet_id uuid,
  p_name text,
  p_portrait_path text,
  p_core_data jsonb,
  p_expected_version int
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := private.require_actor();
  target_sheet public.campaign_sheets;
  is_gm boolean;
  is_player boolean;
  normalized_name text := btrim(coalesce(p_name, ''));
  core_payload jsonb := coalesce(p_core_data, '{}'::jsonb);
  validated_portrait text;
  superseded_portrait text;
begin
  perform private.require_writes();
  select * into target_sheet
  from public.campaign_sheets
  where id = p_sheet_id
  for update;
  if not found then
    raise exception 'SHEET_NOT_FOUND';
  end if;
  if not exists (
    select 1 from public.campaigns c
    where c.id = target_sheet.campaign_id and c.status = 'active'
  ) then
    raise exception 'CAMPAIGN_NOT_ACTIVE';
  end if;
  is_gm := private.has_role(target_sheet.campaign_id, 'gm');
  is_player := private.has_role(target_sheet.campaign_id, 'player');
  if not (
    is_gm
    or (
      is_player
      and (
        target_sheet.kind = 'crew'
        or (target_sheet.kind = 'pc' and target_sheet.owner_user_id = actor)
      )
    )
  ) then
    raise exception 'CAMPAIGN_ROLE_REQUIRED';
  end if;
  if target_sheet.visibility = 'gm_only' then
    raise exception 'SHEET_IS_GM_ONLY';
  end if;
  if target_sheet.kind = 'pc' then
    if char_length(normalized_name) not between 1 and 40 then
      raise exception 'INVALID_SHEET_NAME';
    end if;
  else
    if char_length(normalized_name) not between 1 and 80 then
      raise exception 'INVALID_SHEET_NAME';
    end if;
  end if;
  if jsonb_typeof(core_payload) <> 'object' then
    raise exception 'INVALID_SHEET_PAYLOAD';
  end if;
  validated_portrait := private.validate_portrait_path(
    target_sheet.campaign_id,
    target_sheet.id,
    p_portrait_path
  );
  if p_expected_version is null or target_sheet.version <> p_expected_version then
    return jsonb_build_object(
      'ok', false,
      'status', 409,
      'latestSheet', private.sheet_envelope_json(target_sheet, is_gm)
    );
  end if;
  if target_sheet.portrait_path is not null
    and target_sheet.portrait_path is distinct from validated_portrait
    and not exists (
      select 1
      from private.campaign_sheet_secrets sec
      where sec.sheet_id = target_sheet.id
        and sec.secret_portrait_path = target_sheet.portrait_path
    ) then
    superseded_portrait := target_sheet.portrait_path;
  end if;
  update public.campaign_sheets
  set
    name = normalized_name,
    portrait_path = validated_portrait,
    core_data = core_payload,
    version = version + 1,
    updated_at = now()
  where id = p_sheet_id
  returning * into target_sheet;
  if target_sheet.kind = 'pc' and target_sheet.owner_user_id is not null then
    update public.campaign_members
    set character_name = target_sheet.name
    where campaign_id = target_sheet.campaign_id
      and user_id = target_sheet.owner_user_id
      and character_name is distinct from target_sheet.name;
  end if;
  return jsonb_build_object(
    'ok', true,
    'sheet', private.sheet_envelope_json(target_sheet, is_gm),
    'supersededPortraitPath', superseded_portrait
  );
end;
$$;

revoke all on function public.upsert_campaign_sheet_core(uuid, text, text, jsonb, int) from public, anon, authenticated;
grant execute on function public.upsert_campaign_sheet_core(uuid, text, text, jsonb, int) to authenticated;

create or replace function public.patch_campaign_sheet_module(
  p_sheet_id uuid,
  p_module_key text,
  p_ops jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := private.require_actor();
  target_sheet public.campaign_sheets;
  is_gm boolean;
  is_player boolean;
  current_module jsonb;
  current_items jsonb;
  op_item jsonb;
  op_kind text;
  item_key text;
  existing_item jsonb;
  fields_payload jsonb;
  has_expected boolean;
  expected_item_v int;
  current_item_v int;
  current_value numeric;
  delta_num numeric;
  next_item jsonb;
  next_modules jsonb;
  item_count int;
begin
  perform private.require_writes();
  select * into target_sheet
  from public.campaign_sheets
  where id = p_sheet_id
  for update;
  if not found then
    raise exception 'SHEET_NOT_FOUND';
  end if;
  if not exists (
    select 1 from public.campaigns c
    where c.id = target_sheet.campaign_id and c.status = 'active'
  ) then
    raise exception 'CAMPAIGN_NOT_ACTIVE';
  end if;
  is_gm := private.has_role(target_sheet.campaign_id, 'gm');
  is_player := private.has_role(target_sheet.campaign_id, 'player');
  if not (
    is_gm
    or (
      is_player
      and (
        target_sheet.kind = 'crew'
        or (target_sheet.kind = 'pc' and target_sheet.owner_user_id = actor)
      )
    )
  ) then
    raise exception 'CAMPAIGN_ROLE_REQUIRED';
  end if;
  if target_sheet.visibility = 'gm_only' then
    raise exception 'SHEET_IS_GM_ONLY';
  end if;
  if p_module_key is null or p_module_key !~ '^[a-z][a-z0-9_]{0,63}$' then
    raise exception 'INVALID_MODULE_KEY';
  end if;
  if p_ops is null or jsonb_typeof(p_ops) <> 'array' then
    raise exception 'INVALID_MODULE_OPS';
  end if;
  current_module := coalesce(target_sheet.modules -> p_module_key, '{}'::jsonb);
  if jsonb_typeof(current_module) <> 'object' then
    raise exception 'INVALID_MODULE_STATE';
  end if;
  current_items := coalesce(current_module -> 'items', '{}'::jsonb);
  if jsonb_typeof(current_items) <> 'object' then
    raise exception 'INVALID_MODULE_STATE';
  end if;
  for op_item in select value from jsonb_array_elements(p_ops) loop
    if jsonb_typeof(op_item) <> 'object' then
      raise exception 'INVALID_MODULE_OP';
    end if;
    op_kind := op_item ->> 'op';
    item_key := btrim(coalesce(op_item ->> 'itemId', ''));
    if char_length(item_key) not between 1 and 64 then
      raise exception 'INVALID_MODULE_OP';
    end if;
    existing_item := current_items -> item_key;
    if op_kind = 'upsert_item' then
      fields_payload := op_item -> 'fields';
      if fields_payload is null or jsonb_typeof(fields_payload) <> 'object' then
        raise exception 'INVALID_MODULE_OP';
      end if;
      has_expected := (op_item ? 'expectedItemVersion')
        and jsonb_typeof(op_item -> 'expectedItemVersion') <> 'null';
      if not has_expected then
        if existing_item is not null then
          return jsonb_build_object(
            'ok', false,
            'status', 409,
            'conflictItemId', item_key,
            'latestItem', existing_item,
            'latestSheet', private.sheet_envelope_json(target_sheet, is_gm)
          );
        end if;
        next_item := (fields_payload - 'v') || jsonb_build_object('v', 1);
        current_items := jsonb_set(current_items, array[item_key], next_item, true);
      else
        if jsonb_typeof(op_item -> 'expectedItemVersion') <> 'number' then
          raise exception 'INVALID_MODULE_OP';
        end if;
        expected_item_v := (op_item ->> 'expectedItemVersion')::int;
        if existing_item is null
          or coalesce((existing_item ->> 'v')::int, 0) <> expected_item_v then
          return jsonb_build_object(
            'ok', false,
            'status', 409,
            'conflictItemId', item_key,
            'latestItem', existing_item,
            'latestSheet', private.sheet_envelope_json(target_sheet, is_gm)
          );
        end if;
        next_item := (existing_item || (fields_payload - 'v'))
          || jsonb_build_object('v', expected_item_v + 1);
        current_items := jsonb_set(current_items, array[item_key], next_item, true);
      end if;
    elsif op_kind = 'remove_item' then
      if not (op_item ? 'expectedItemVersion')
        or jsonb_typeof(op_item -> 'expectedItemVersion') <> 'number' then
        raise exception 'INVALID_MODULE_OP';
      end if;
      expected_item_v := (op_item ->> 'expectedItemVersion')::int;
      if existing_item is null
        or coalesce((existing_item ->> 'v')::int, 0) <> expected_item_v then
        return jsonb_build_object(
          'ok', false,
          'status', 409,
          'conflictItemId', item_key,
          'latestItem', existing_item,
          'latestSheet', private.sheet_envelope_json(target_sheet, is_gm)
        );
      end if;
      current_items := current_items - item_key;
    elsif op_kind = 'delta_value' then
      if not (op_item ? 'delta')
        or jsonb_typeof(op_item -> 'delta') <> 'number' then
        raise exception 'INVALID_MODULE_OP';
      end if;
      if existing_item is null then
        return jsonb_build_object(
          'ok', false,
          'status', 409,
          'conflictItemId', item_key,
          'latestItem', null,
          'latestSheet', private.sheet_envelope_json(target_sheet, is_gm)
        );
      end if;
      if jsonb_typeof(existing_item -> 'value') <> 'number' then
        raise exception 'INVALID_MODULE_OP';
      end if;
      delta_num := (op_item ->> 'delta')::numeric;
      current_value := (existing_item ->> 'value')::numeric;
      current_item_v := coalesce((existing_item ->> 'v')::int, 0);
      next_item := existing_item
        || jsonb_build_object('value', current_value + delta_num, 'v', current_item_v + 1);
      current_items := jsonb_set(current_items, array[item_key], next_item, true);
    else
      raise exception 'INVALID_MODULE_OP';
    end if;
  end loop;
  select count(*) into item_count from jsonb_object_keys(current_items);
  if item_count > 24 then
    raise exception 'MODULE_ITEM_LIMIT_EXCEEDED';
  end if;
  next_modules := jsonb_set(
    target_sheet.modules,
    array[p_module_key],
    current_module || jsonb_build_object('items', current_items),
    true
  );
  update public.campaign_sheets
  set
    modules = next_modules,
    version = version + 1,
    updated_at = now()
  where id = p_sheet_id
  returning * into target_sheet;
  return jsonb_build_object(
    'ok', true,
    'sheet', private.sheet_envelope_json(target_sheet, is_gm)
  );
end;
$$;

revoke all on function public.patch_campaign_sheet_module(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.patch_campaign_sheet_module(uuid, text, jsonb) to authenticated;

create or replace function public.upsert_campaign_sheet_secret(
  p_sheet_id uuid,
  p_secret_portrait_path text,
  p_secret_core jsonb,
  p_secret_modules jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_sheet public.campaign_sheets;
  previous_secret private.campaign_sheet_secrets;
  saved_secret private.campaign_sheet_secrets;
  secret_core_payload jsonb := coalesce(p_secret_core, '{}'::jsonb);
  secret_modules_payload jsonb := coalesce(p_secret_modules, '{}'::jsonb);
  validated_portrait text;
  superseded_portrait text;
  candidate_name text;
begin
  perform private.require_actor();
  perform private.require_writes();
  select * into target_sheet
  from public.campaign_sheets
  where id = p_sheet_id
  for update;
  if not found then
    raise exception 'SHEET_NOT_FOUND';
  end if;
  if not exists (
    select 1 from public.campaigns c
    where c.id = target_sheet.campaign_id and c.status = 'active'
  ) then
    raise exception 'CAMPAIGN_NOT_ACTIVE';
  end if;
  if not private.has_role(target_sheet.campaign_id, 'gm') then
    raise exception 'CAMPAIGN_ROLE_REQUIRED';
  end if;
  if jsonb_typeof(secret_core_payload) <> 'object'
    or jsonb_typeof(secret_modules_payload) <> 'object' then
    raise exception 'INVALID_SHEET_PAYLOAD';
  end if;
  perform private.validate_sheet_modules_quota(secret_modules_payload);
  if target_sheet.visibility = 'gm_only' and secret_core_payload ? 'name' then
    candidate_name := btrim(coalesce(secret_core_payload ->> 'name', ''));
    if char_length(candidate_name) not between 1 and 80 then
      raise exception 'INVALID_SHEET_NAME';
    end if;
  end if;
  validated_portrait := private.validate_portrait_path(
    target_sheet.campaign_id,
    target_sheet.id,
    p_secret_portrait_path
  );
  select * into previous_secret
  from private.campaign_sheet_secrets
  where sheet_id = p_sheet_id;
  if found
    and previous_secret.secret_portrait_path is not null
    and previous_secret.secret_portrait_path is distinct from validated_portrait
    and previous_secret.secret_portrait_path is distinct from target_sheet.portrait_path then
    superseded_portrait := previous_secret.secret_portrait_path;
  end if;
  insert into private.campaign_sheet_secrets (
    sheet_id, campaign_id, secret_portrait_path, secret_core, secret_modules, updated_at
  ) values (
    target_sheet.id,
    target_sheet.campaign_id,
    validated_portrait,
    secret_core_payload,
    secret_modules_payload,
    now()
  )
  on conflict (sheet_id) do update
  set
    secret_portrait_path = excluded.secret_portrait_path,
    secret_core = excluded.secret_core,
    secret_modules = excluded.secret_modules,
    updated_at = now()
  returning * into saved_secret;
  return jsonb_build_object(
    'ok', true,
    'secretOverlay', jsonb_build_object(
      'secretPortraitPath', saved_secret.secret_portrait_path,
      'secretCore', saved_secret.secret_core,
      'secretModules', saved_secret.secret_modules,
      'updatedAt', saved_secret.updated_at
    ),
    'supersededSecretPortraitPath', superseded_portrait
  );
end;
$$;

revoke all on function public.upsert_campaign_sheet_secret(uuid, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.upsert_campaign_sheet_secret(uuid, text, jsonb, jsonb) to authenticated;

create or replace function public.reveal_campaign_sheet(
  p_sheet_id uuid,
  p_visibility text,
  p_promote_fields text[] default array['name', 'portrait', 'intro', 'subtitle', 'threatTag', 'modules']
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_sheet public.campaign_sheets;
  secret_row private.campaign_sheet_secrets;
  has_secret boolean := false;
  promote_list text[] := coalesce(p_promote_fields, array[]::text[]);
  field_name text;
  next_name text;
  next_portrait text;
  next_core jsonb;
  next_modules jsonb;
  next_secret_core jsonb;
  next_secret_modules jsonb;
  next_secret_portrait text;
  overlay_json jsonb := null;
begin
  perform private.require_actor();
  perform private.require_writes();
  select * into target_sheet
  from public.campaign_sheets
  where id = p_sheet_id
  for update;
  if not found then
    raise exception 'SHEET_NOT_FOUND';
  end if;
  if not exists (
    select 1 from public.campaigns c
    where c.id = target_sheet.campaign_id and c.status = 'active'
  ) then
    raise exception 'CAMPAIGN_NOT_ACTIVE';
  end if;
  if not private.has_role(target_sheet.campaign_id, 'gm') then
    raise exception 'CAMPAIGN_ROLE_REQUIRED';
  end if;
  if target_sheet.kind not in ('npc', 'danger') then
    raise exception 'INVALID_SHEET_KIND';
  end if;
  if p_visibility not in ('gm_only', 'revealed') then
    raise exception 'INVALID_SHEET_VISIBILITY';
  end if;
  select * into secret_row
  from private.campaign_sheet_secrets
  where sheet_id = p_sheet_id;
  has_secret := found;
  if p_visibility = 'revealed' then
    foreach field_name in array promote_list loop
      if field_name not in ('name', 'portrait', 'intro', 'subtitle', 'threatTag', 'modules') then
        raise exception 'INVALID_PROMOTE_FIELD';
      end if;
    end loop;
    next_name := target_sheet.name;
    next_portrait := target_sheet.portrait_path;
    next_core := target_sheet.core_data;
    next_modules := target_sheet.modules;
    if has_secret then
      if 'name' = any(promote_list)
        and nullif(btrim(coalesce(secret_row.secret_core ->> 'name', '')), '') is not null then
        next_name := left(btrim(secret_row.secret_core ->> 'name'), 80);
      end if;
      if 'portrait' = any(promote_list)
        and secret_row.secret_portrait_path is not null then
        next_portrait := secret_row.secret_portrait_path;
      end if;
      if 'intro' = any(promote_list) and secret_row.secret_core ? 'intro' then
        next_core := jsonb_set(next_core, array['intro'], secret_row.secret_core -> 'intro', true);
      end if;
      if 'subtitle' = any(promote_list) and secret_row.secret_core ? 'subtitle' then
        next_core := jsonb_set(next_core, array['subtitle'], secret_row.secret_core -> 'subtitle', true);
      end if;
      if 'threatTag' = any(promote_list) and secret_row.secret_core ? 'threatTag' then
        next_core := jsonb_set(next_core, array['threatTag'], secret_row.secret_core -> 'threatTag', true);
      end if;
      if 'modules' = any(promote_list) and secret_row.secret_modules <> '{}'::jsonb then
        next_modules := next_modules || secret_row.secret_modules;
      end if;
    end if;
    perform private.validate_sheet_modules_quota(next_modules);
    update public.campaign_sheets
    set
      visibility = 'revealed',
      name = next_name,
      portrait_path = next_portrait,
      core_data = next_core,
      modules = next_modules,
      version = version + 1,
      updated_at = now()
    where id = p_sheet_id
    returning * into target_sheet;
  else
    if target_sheet.visibility = 'revealed' then
      next_secret_core := coalesce(secret_row.secret_core, '{}'::jsonb)
        || target_sheet.core_data
        || jsonb_build_object('name', target_sheet.name);
      next_secret_modules := coalesce(secret_row.secret_modules, '{}'::jsonb)
        || target_sheet.modules;
      next_secret_portrait := coalesce(target_sheet.portrait_path, secret_row.secret_portrait_path);
      perform private.validate_sheet_modules_quota(next_secret_modules);
      insert into private.campaign_sheet_secrets (
        sheet_id, campaign_id, secret_portrait_path, secret_core, secret_modules, updated_at
      ) values (
        target_sheet.id,
        target_sheet.campaign_id,
        next_secret_portrait,
        next_secret_core,
        next_secret_modules,
        now()
      )
      on conflict (sheet_id) do update
      set
        secret_portrait_path = excluded.secret_portrait_path,
        secret_core = excluded.secret_core,
        secret_modules = excluded.secret_modules,
        updated_at = now()
      returning * into secret_row;
      has_secret := true;
      update public.campaign_sheets
      set
        visibility = 'gm_only',
        name = '未公开档案',
        portrait_path = null,
        core_data = '{}'::jsonb,
        modules = '{}'::jsonb,
        version = version + 1,
        updated_at = now()
      where id = p_sheet_id
      returning * into target_sheet;
    end if;
  end if;
  if has_secret then
    overlay_json := jsonb_build_object(
      'secretPortraitPath', secret_row.secret_portrait_path,
      'secretCore', secret_row.secret_core,
      'secretModules', secret_row.secret_modules,
      'updatedAt', secret_row.updated_at
    );
  end if;
  return jsonb_build_object(
    'ok', true,
    'sheet', private.sheet_envelope_json(target_sheet, true),
    'secretOverlay', overlay_json
  );
end;
$$;

revoke all on function public.reveal_campaign_sheet(uuid, text, text[]) from public, anon, authenticated;
grant execute on function public.reveal_campaign_sheet(uuid, text, text[]) to authenticated;

create or replace function public.delete_campaign_sheet(p_sheet_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_sheet public.campaign_sheets;
  secret_portrait text;
  deleted_paths text[] := array[]::text[];
begin
  perform private.require_actor();
  perform private.require_writes();
  select * into target_sheet
  from public.campaign_sheets
  where id = p_sheet_id
  for update;
  if not found then
    raise exception 'SHEET_NOT_FOUND';
  end if;
  if not exists (
    select 1 from public.campaigns c
    where c.id = target_sheet.campaign_id and c.status = 'active'
  ) then
    raise exception 'CAMPAIGN_NOT_ACTIVE';
  end if;
  if not private.has_role(target_sheet.campaign_id, 'gm') then
    raise exception 'CAMPAIGN_ROLE_REQUIRED';
  end if;
  if target_sheet.kind = 'crew' then
    raise exception 'SHEET_NOT_DELETABLE';
  end if;
  if target_sheet.kind = 'pc' and target_sheet.owner_user_id is not null then
    if exists (
      select 1
      from public.campaign_members m
      where m.campaign_id = target_sheet.campaign_id
        and m.user_id = target_sheet.owner_user_id
        and m.active
    ) then
      raise exception 'SHEET_NOT_DELETABLE';
    end if;
  end if;
  select sec.secret_portrait_path into secret_portrait
  from private.campaign_sheet_secrets sec
  where sec.sheet_id = p_sheet_id;
  if target_sheet.portrait_path is not null then
    deleted_paths := array_append(deleted_paths, target_sheet.portrait_path);
  end if;
  if secret_portrait is not null and not (secret_portrait = any(deleted_paths)) then
    deleted_paths := array_append(deleted_paths, secret_portrait);
  end if;
  delete from public.campaign_sheets where id = p_sheet_id;
  return jsonb_build_object(
    'ok', true,
    'deletedSheetId', p_sheet_id,
    'deletedPortraitPaths', to_jsonb(deleted_paths)
  );
end;
$$;

revoke all on function public.delete_campaign_sheet(uuid) from public, anon, authenticated;
grant execute on function public.delete_campaign_sheet(uuid) to authenticated;

create or replace function public.set_campaign_rule_system(
  p_campaign_id uuid,
  p_rule_system text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_active_campaign_write(p_campaign_id);
  if not private.has_role(p_campaign_id, 'gm') then
    raise exception 'CAMPAIGN_ROLE_REQUIRED';
  end if;
  if p_rule_system not in ('generic', 'city_of_mist') then
    raise exception 'INVALID_RULE_SYSTEM';
  end if;
  insert into public.campaign_settings (campaign_id, rule_system, updated_at)
  values (p_campaign_id, p_rule_system, now())
  on conflict (campaign_id) do update
  set
    rule_system = excluded.rule_system,
    updated_at = now();
  return jsonb_build_object(
    'ok', true,
    'ruleSystem', p_rule_system
  );
end;
$$;

revoke all on function public.set_campaign_rule_system(uuid, text) from public, anon, authenticated;
grant execute on function public.set_campaign_rule_system(uuid, text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'campaign-portraits',
  'campaign-portraits',
  false,
  1572864,
  array['image/webp', 'image/jpeg']
)
on conflict (id) do update
set
  public = false,
  file_size_limit = 1572864,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists campaign_portraits_select on storage.objects;
create policy campaign_portraits_select
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'campaign-portraits'
    and storage.objects.name ~ '^[0-9a-f-]{36}/sheet-[0-9a-f-]{36}/[0-9a-f-]{36}\.(webp|jpg)$'
    and (
      private.is_campaign_gm(private.storage_campaign_id(storage.objects.name))
      or (
        private.is_member(private.storage_campaign_id(storage.objects.name))
        and not private.is_secret_only_portrait(storage.objects.name)
        and (
          owner_id = auth.uid()::text
          or exists (
            select 1
            from public.campaign_sheets s
            where s.id = private.storage_sheet_id(storage.objects.name)
              and s.campaign_id = private.storage_campaign_id(storage.objects.name)
              and s.visibility = 'revealed'
              and s.portrait_path = storage.objects.name
          )
          or (
            private.has_role(private.storage_campaign_id(storage.objects.name), 'player')
            and exists (
              select 1
              from public.campaign_sheets s
              where s.id = private.storage_sheet_id(storage.objects.name)
                and s.campaign_id = private.storage_campaign_id(storage.objects.name)
                and (
                  s.kind = 'crew'
                  or (s.kind = 'pc' and s.owner_user_id = private.current_actor_id())
                )
            )
          )
        )
      )
    )
  );

drop policy if exists campaign_portraits_insert on storage.objects;
create policy campaign_portraits_insert
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'campaign-portraits'
    and storage.objects.name ~ '^[0-9a-f-]{36}/sheet-[0-9a-f-]{36}/[0-9a-f-]{36}\.(webp|jpg)$'
    and private.portrait_quota_available(private.storage_campaign_id(storage.objects.name))
    and (
      (
        private.has_role(private.storage_campaign_id(storage.objects.name), 'gm')
        and exists (
          select 1
          from public.campaign_sheets s
          where s.id = private.storage_sheet_id(storage.objects.name)
            and s.campaign_id = private.storage_campaign_id(storage.objects.name)
        )
      )
      or (
        private.has_role(private.storage_campaign_id(storage.objects.name), 'player')
        and exists (
          select 1
          from public.campaign_sheets s
          where s.id = private.storage_sheet_id(storage.objects.name)
            and s.campaign_id = private.storage_campaign_id(storage.objects.name)
            and (
              s.kind = 'crew'
              or (s.kind = 'pc' and s.owner_user_id = private.current_actor_id())
            )
        )
      )
    )
  );

drop policy if exists campaign_portraits_delete on storage.objects;
create policy campaign_portraits_delete
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'campaign-portraits'
    and storage.objects.name ~ '^[0-9a-f-]{36}/sheet-[0-9a-f-]{36}/[0-9a-f-]{36}\.(webp|jpg)$'
    and exists (
      select 1
      from public.campaigns c
      where c.id = private.storage_campaign_id(storage.objects.name)
        and c.status = 'active'
    )
    and (
      private.has_role(private.storage_campaign_id(storage.objects.name), 'gm')
      or (
        private.has_role(private.storage_campaign_id(storage.objects.name), 'player')
        and exists (
          select 1
          from public.campaign_sheets s
          where s.id = private.storage_sheet_id(storage.objects.name)
            and s.campaign_id = private.storage_campaign_id(storage.objects.name)
            and (
              s.kind = 'crew'
              or (s.kind = 'pc' and s.owner_user_id = private.current_actor_id())
            )
        )
      )
    )
  );

drop policy if exists campaign_media_insert on storage.objects;
create policy campaign_media_insert
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'campaign-media'
    and (
      private.has_role(private.storage_campaign_id(name), 'gm')
      or (
        private.has_role(private.storage_campaign_id(name), 'player')
        and name like '%/note-%'
      )
    )
  );
