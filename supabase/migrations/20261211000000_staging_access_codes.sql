create table private.staging_access_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  note text not null default '' check (char_length(note) <= 120),
  max_uses integer check (max_uses is null or (max_uses >= 1 and max_uses <= 1000)),
  used_count integer not null default 0 check (used_count >= 0),
  created_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index staging_access_codes_created_idx
  on private.staging_access_codes(created_at desc, id desc);
alter table private.staging_access_codes enable row level security;
revoke all on private.staging_access_codes from public, anon, authenticated;
grant all on private.staging_access_codes to service_role;

create function private.can_manage_staging_access_codes() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_site_admin()
    and exists(
      select 1
      from public.profiles p
      join auth.users u on u.id = p.auth_user_id
      where p.id = private.current_actor_id()
        and not p.disabled
        and not coalesce(u.is_anonymous, true)
        and (u.banned_until is null or u.banned_until <= now())
        and lower(split_part(coalesce(u.email, ''), '@', 1)) = 'dicky'
    )
$$;
revoke all on function private.can_manage_staging_access_codes() from public, anon, authenticated;

create function private.generate_staging_access_code_value() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  offsets constant integer[] := array[1, 3, 5, 7, 9, 11, 19, 21];
  raw_hex text := replace(gen_random_uuid()::text, '-', '');
  result text := 'VB-';
  idx integer;
  byte_val integer;
begin
  for idx in 1..8 loop
    byte_val := ('x' || substr(raw_hex, offsets[idx], 2))::bit(8)::integer;
    result := result || substr(alphabet, (byte_val % 32) + 1, 1);
    if idx = 4 then
      result := result || '-';
    end if;
  end loop;
  return result;
end;
$$;
revoke all on function private.generate_staging_access_code_value() from public, anon, authenticated;

create function public.can_manage_staging_access_codes() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.can_manage_staging_access_codes()
$$;
revoke all on function public.can_manage_staging_access_codes() from public, anon, authenticated;
grant execute on function public.can_manage_staging_access_codes() to authenticated;

create function public.create_staging_access_code(
  p_note text default '',
  p_max_uses integer default 1,
  p_expires_hours integer default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor_id uuid := private.current_actor_id();
  clean_note text := trim(coalesce(p_note, ''));
  expiry timestamptz := null;
  candidate text;
  inserted private.staging_access_codes;
  attempt integer := 0;
begin
  if not private.can_manage_staging_access_codes() then
    raise exception 'STAGING_ACCESS_ADMIN_REQUIRED';
  end if;
  if char_length(clean_note) > 120 then
    raise exception 'INVALID_STAGING_CODE_NOTE';
  end if;
  if p_max_uses is not null and (p_max_uses < 1 or p_max_uses > 1000) then
    raise exception 'INVALID_STAGING_CODE_MAX_USES';
  end if;
  if p_expires_hours is not null then
    if p_expires_hours < 1 or p_expires_hours > 8760 then
      raise exception 'INVALID_STAGING_CODE_EXPIRY';
    end if;
    expiry := now() + make_interval(hours => p_expires_hours);
  end if;

  loop
    attempt := attempt + 1;
    candidate := private.generate_staging_access_code_value();
    begin
      insert into private.staging_access_codes(
        code, note, max_uses, created_by, expires_at
      )
      values (candidate, clean_note, p_max_uses, actor_id, expiry)
      returning * into inserted;
      exit;
    exception when unique_violation then
      if attempt >= 5 then
        raise;
      end if;
    end;
  end loop;

  return jsonb_build_object(
    'id', inserted.id,
    'code', inserted.code,
    'note', inserted.note,
    'max_uses', inserted.max_uses,
    'used_count', inserted.used_count,
    'created_at', inserted.created_at,
    'expires_at', inserted.expires_at,
    'last_used_at', inserted.last_used_at,
    'revoked_at', inserted.revoked_at
  );
end;
$$;
revoke all on function public.create_staging_access_code(text, integer, integer) from public, anon, authenticated;
grant execute on function public.create_staging_access_code(text, integer, integer) to authenticated;

create function public.list_staging_access_codes(
  p_limit integer default 30
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  safe_limit integer := least(greatest(coalesce(p_limit, 30), 1), 100);
begin
  if not private.can_manage_staging_access_codes() then
    raise exception 'STAGING_ACCESS_ADMIN_REQUIRED';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', row_item.id,
      'code', row_item.code,
      'note', row_item.note,
      'max_uses', row_item.max_uses,
      'used_count', row_item.used_count,
      'created_at', row_item.created_at,
      'expires_at', row_item.expires_at,
      'last_used_at', row_item.last_used_at,
      'revoked_at', row_item.revoked_at
    ) order by row_item.created_at desc, row_item.id desc)
    from (
      select *
      from private.staging_access_codes
      order by created_at desc, id desc
      limit safe_limit
    ) row_item
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.list_staging_access_codes(integer) from public, anon, authenticated;
grant execute on function public.list_staging_access_codes(integer) to authenticated;

create function public.revoke_staging_access_code(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  updated private.staging_access_codes;
begin
  if not private.can_manage_staging_access_codes() then
    raise exception 'STAGING_ACCESS_ADMIN_REQUIRED';
  end if;
  update private.staging_access_codes
  set revoked_at = coalesce(revoked_at, now())
  where id = p_id
  returning * into updated;

  if not found then
    raise exception 'STAGING_ACCESS_CODE_NOT_FOUND';
  end if;

  return jsonb_build_object(
    'id', updated.id,
    'code', updated.code,
    'note', updated.note,
    'max_uses', updated.max_uses,
    'used_count', updated.used_count,
    'created_at', updated.created_at,
    'expires_at', updated.expires_at,
    'last_used_at', updated.last_used_at,
    'revoked_at', updated.revoked_at
  );
end;
$$;
revoke all on function public.revoke_staging_access_code(uuid) from public, anon, authenticated;
grant execute on function public.revoke_staging_access_code(uuid) to authenticated;

create function public.redeem_staging_access_code(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  normalized text := upper(trim(coalesce(p_code, '')));
  target private.staging_access_codes;
begin
  if normalized = '' or char_length(normalized) > 64 then
    return jsonb_build_object('valid', false, 'reason', 'invalid');
  end if;

  select * into target
  from private.staging_access_codes
  where code = normalized
  for update;

  if not found then
    return jsonb_build_object('valid', false, 'reason', 'invalid');
  end if;

  if target.revoked_at is not null then
    return jsonb_build_object('valid', false, 'reason', 'revoked');
  end if;

  if target.expires_at is not null and target.expires_at <= now() then
    return jsonb_build_object('valid', false, 'reason', 'expired');
  end if;

  if target.max_uses is not null and target.used_count >= target.max_uses then
    return jsonb_build_object('valid', false, 'reason', 'exhausted');
  end if;

  update private.staging_access_codes
  set used_count = used_count + 1,
      last_used_at = now()
  where id = target.id
  returning * into target;

  return jsonb_build_object(
    'valid', true,
    'grant_id', target.id,
    'expires_at', target.expires_at
  );
end;
$$;
revoke all on function public.redeem_staging_access_code(text) from public, anon, authenticated;
grant execute on function public.redeem_staging_access_code(text) to anon, authenticated;

create function public.check_staging_access_grant(p_grant_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  target private.staging_access_codes;
begin
  if p_grant_id is null then
    return jsonb_build_object('valid', false, 'reason', 'invalid');
  end if;

  select * into target
  from private.staging_access_codes
  where id = p_grant_id;

  if not found then
    return jsonb_build_object('valid', false, 'reason', 'invalid');
  end if;

  if target.revoked_at is not null then
    return jsonb_build_object('valid', false, 'reason', 'revoked');
  end if;

  if target.expires_at is not null and target.expires_at <= now() then
    return jsonb_build_object('valid', false, 'reason', 'expired');
  end if;

  return jsonb_build_object(
    'valid', true,
    'grant_id', target.id,
    'expires_at', target.expires_at
  );
end;
$$;
revoke all on function public.check_staging_access_grant(uuid) from public, anon, authenticated;
grant execute on function public.check_staging_access_grant(uuid) to anon, authenticated;
