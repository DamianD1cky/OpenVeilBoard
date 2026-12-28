-- Open room creation to every active registered account without manual GM
-- approval, while capping standard accounts to 3 concurrent active rooms
-- (site admins bypass the quota; explicitly revoked gm_access rows stay blocked).

create index if not exists campaigns_created_by_active_idx
  on public.campaigns(created_by)
  where status = 'active';

create or replace function private.has_role(target uuid, wanted public.member_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists(
    select 1
    from public.campaign_members m
    join public.profiles p on p.id = m.user_id
    where m.campaign_id = target
      and m.user_id = private.current_actor_id()
      and m.active
      and m.role = wanted
      and (
        wanted <> 'gm'
        or not exists(
          select 1
          from public.gm_access g
          where g.user_id = p.id
            and g.status = 'revoked'
        )
      )
  )
$$;

create or replace function private.is_campaign_gm(target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists(
    select 1
    from public.campaign_members m
    where m.campaign_id = target
      and m.user_id = private.current_actor_id()
      and m.role = 'gm'
      and not exists(
        select 1
        from public.gm_access g
        where g.user_id = m.user_id
          and g.status = 'revoked'
      )
  )
$$;

revoke all on function private.is_campaign_gm(uuid) from public, anon, authenticated;
grant execute on function private.is_campaign_gm(uuid) to authenticated;

create or replace function public.create_campaign(
  p_name text,
  p_character_name text,
  p_job_title text
)
returns public.campaigns
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := private.require_actor();
  result public.campaigns;
  code text;
  active_owned_count integer;
  normalized_name text := btrim(coalesce(p_name, ''));
  normalized_char text := btrim(coalesce(p_character_name, ''));
  normalized_job text := coalesce(nullif(btrim(p_job_title), ''), '主持人');
begin
  perform private.require_writes();
  perform 1 from public.profiles where id = actor for update;

  if exists(
    select 1
    from public.gm_access g
    where g.user_id = actor
      and g.status = 'revoked'
  ) then
    raise exception 'GM_ACCESS_REVOKED';
  end if;

  if not private.is_site_admin() then
    select count(*)::integer into active_owned_count
    from public.campaigns c
    where c.created_by = actor
      and c.status = 'active';

    if active_owned_count >= 3 then
      raise exception 'CAMPAIGN_LIMIT_REACHED';
    end if;
  end if;

  if char_length(normalized_name) not between 1 and 80 then
    raise exception 'INVALID_CAMPAIGN_SETTINGS';
  end if;
  if char_length(normalized_char) not between 1 and 40 then
    raise exception 'INVALID_CHARACTER_NAME';
  end if;
  if char_length(normalized_job) not between 1 and 40 then
    raise exception 'INVALID_JOB_TITLE';
  end if;

  loop
    code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    exit when not exists(
      select 1 from public.campaigns where join_code = code
    );
  end loop;

  insert into public.campaigns(name, join_code, created_by)
  values (normalized_name, code, actor)
  returning * into result;

  insert into public.campaign_members(campaign_id, user_id, role, character_name, job_title)
  values (result.id, actor, 'gm', normalized_char, normalized_job);

  insert into public.event_log(campaign_id, actor_id, event_type, entity_type, entity_id, payload)
  values (
    result.id,
    actor,
    'campaign_created',
    'campaign',
    result.id,
    jsonb_build_object('job_title', normalized_job)
  );

  return result;
end;
$$;

revoke all on function public.create_campaign(text, text, text) from public, anon, authenticated;
grant execute on function public.create_campaign(text, text, text) to authenticated;
