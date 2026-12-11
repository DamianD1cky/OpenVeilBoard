import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import {
  clearStoredRemoteGrant,
  getPasscodeStorageKey,
  hasStoredPasscodeGrant,
  isPasscodeValid,
  isStagingCodeManagerEmail,
  isStagingEnvironment,
  normalizeAppEnv,
  readStoredRemoteGrant,
  storePasscodeGrant,
  storeRemoteGrant,
} from "../src/lib/appEnv.ts";

test("normalizeAppEnv and isStagingEnvironment classify environments accurately", () => {
  assert.equal(normalizeAppEnv(undefined), "production");
  assert.equal(normalizeAppEnv(""), "production");
  assert.equal(normalizeAppEnv("production"), "production");
  assert.equal(normalizeAppEnv("staging"), "staging");
  assert.equal(normalizeAppEnv(" STAGING "), "staging");
  assert.equal(normalizeAppEnv("test"), "test");

  assert.equal(isStagingEnvironment(undefined), false);
  assert.equal(isStagingEnvironment("production"), false);
  assert.equal(isStagingEnvironment("staging"), true);
  assert.equal(isStagingEnvironment("test"), true);
});

test("passcode validation and storage key rotation behave safely", () => {
  assert.equal(isPasscodeValid("", ""), true);
  assert.equal(isPasscodeValid("VB-TEST-1234", "VB-TEST-1234"), true);
  assert.equal(isPasscodeValid("  VB-TEST-1234  ", "VB-TEST-1234"), true);
  assert.equal(isPasscodeValid("wrong", "VB-TEST-1234"), false);
  assert.equal(isPasscodeValid("VB-TEST-1235", "VB-TEST-1234"), false);

  const keyOne = getPasscodeStorageKey("CODE-A");
  const keyTwo = getPasscodeStorageKey("CODE-B");
  assert.notEqual(keyOne, keyTwo);

  const store = new Map();
  const mockStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
  };

  assert.equal(hasStoredPasscodeGrant(mockStorage, "CODE-A"), false);
  storePasscodeGrant(mockStorage, "CODE-A");
  assert.equal(hasStoredPasscodeGrant(mockStorage, "CODE-A"), true);
  assert.equal(hasStoredPasscodeGrant(mockStorage, "CODE-B"), false);

  assert.equal(isStagingCodeManagerEmail("dicky@gm.local"), true);
  assert.equal(isStagingCodeManagerEmail(" DICKY@gm.local "), true);
  assert.equal(isStagingCodeManagerEmail("dickytest@gm.local"), false);
  assert.equal(isStagingCodeManagerEmail("other@gm.local"), false);
  assert.equal(isStagingCodeManagerEmail(null), false);

  const remoteMap = new Map();
  const remoteStorage = {
    getItem: (key) => remoteMap.get(key) ?? null,
    setItem: (key, value) => {
      remoteMap.set(key, value);
    },
    removeItem: (key) => {
      remoteMap.delete(key);
    },
  };
  assert.equal(readStoredRemoteGrant(remoteStorage), null);
  storeRemoteGrant("grant-123", "2026-12-31T00:00:00.000Z", remoteStorage);
  assert.deepEqual(readStoredRemoteGrant(remoteStorage), {
    grantId: "grant-123",
    expiresAt: "2026-12-31T00:00:00.000Z",
  });
  clearStoredRemoteGrant(remoteStorage);
  assert.equal(readStoredRemoteGrant(remoteStorage), null);
});

test("staging_access_codes SQL migration enforces dicky admin-only management and anon redemption", async () => {
  const db = new PGlite();
  const uuid = (num) =>
    `00000000-0000-4000-8000-${String(num).padStart(12, "0")}`;
  async function asUser(num, role, fn) {
    await db.exec("begin");
    try {
      if (num !== null) {
        await db.query(
          "select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",
          [uuid(num), JSON.stringify({ sub: uuid(num), is_anonymous: false })],
        );
      } else {
        await db.query(
          "select set_config('request.jwt.claim.sub','',true),set_config('request.jwt.claims','{}',true)",
        );
      }
      await db.exec(`set local role ${role}`);
      const result = await fn();
      await db.exec("commit");
      return result;
    } catch (cause) {
      await db.exec("rollback");
      throw cause;
    }
  }
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
      create schema auth;
      create table auth.users(id uuid primary key,email text,is_anonymous boolean default false,banned_until timestamptz,raw_user_meta_data jsonb default '{}');
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
      create schema storage;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,owner_id text);
      alter table storage.objects enable row level security;
      grant usage on schema auth,storage to authenticated;grant execute on all functions in schema auth to authenticated;`);
    const directory = new URL("../supabase/migrations/", import.meta.url);
    for (const filename of (await readdir(directory))
      .filter((name) => name.endsWith(".sql"))
      .sort()) {
      await db.exec(await readFile(new URL(filename, directory), "utf8"));
    }
    await db.exec("update private.runtime set business_writes=true");

    await db.query("insert into auth.users(id,email) values($1,$2),($3,$4)", [
      uuid(1),
      "dicky@gm.local",
      uuid(2),
      "other@gm.local",
    ]);
    await asUser(1, "authenticated", () => db.query("select public.ensure_actor()"));
    await asUser(2, "authenticated", () => db.query("select public.ensure_actor()"));

    const dickyProfile = (
      await db.query("select id from public.profiles where auth_user_id=$1", [uuid(1)])
    ).rows[0].id;
    const otherProfile = (
      await db.query("select id from public.profiles where auth_user_id=$1", [uuid(2)])
    ).rows[0].id;

    // Before granting site_admin, even dicky cannot manage codes.
    const beforeAdmin = await asUser(1, "authenticated", () =>
      db.query("select public.can_manage_staging_access_codes() as ok"),
    );
    assert.equal(beforeAdmin.rows[0].ok, false);

    // Grant site_admin to both dicky and other; only dicky should be allowed.
    await db.query(
      "insert into private.site_admins(user_id, active) values($1, true), ($2, true)",
      [dickyProfile, otherProfile],
    );
    const dickyAllowed = await asUser(1, "authenticated", () =>
      db.query("select public.can_manage_staging_access_codes() as ok"),
    );
    const otherAllowed = await asUser(2, "authenticated", () =>
      db.query("select public.can_manage_staging_access_codes() as ok"),
    );
    assert.equal(dickyAllowed.rows[0].ok, true);
    assert.equal(otherAllowed.rows[0].ok, false);

    await assert.rejects(
      () =>
        asUser(2, "authenticated", () =>
          db.query("select public.create_staging_access_code('nope', 1, 24)"),
        ),
      /STAGING_ACCESS_ADMIN_REQUIRED/,
    );

    // dicky creates a single-use code.
    const created = (
      await asUser(1, "authenticated", () =>
        db.query(
          "select public.create_staging_access_code('给小明内测', 1, 24) as row",
        ),
      )
    ).rows[0].row;
    assert.match(created.code, /^VB-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    assert.equal(created.note, "给小明内测");
    assert.equal(created.used_count, 0);

    // Anonymous tester redeems code (lowercase with spaces should still work).
    const firstRedeem = (
      await asUser(null, "anon", () =>
        db.query("select public.redeem_staging_access_code($1) as res", [
          `  ${created.code.toLowerCase()}  `,
        ]),
      )
    ).rows[0].res;
    assert.equal(firstRedeem.valid, true);
    assert.equal(firstRedeem.grant_id, created.id);

    // Second redemption should fail as exhausted.
    const secondRedeem = (
      await asUser(null, "anon", () =>
        db.query("select public.redeem_staging_access_code($1) as res", [
          created.code,
        ]),
      )
    ).rows[0].res;
    assert.equal(secondRedeem.valid, false);
    assert.equal(secondRedeem.reason, "exhausted");

    // Grant remains valid until revoked.
    const grantBeforeRevoke = (
      await asUser(null, "anon", () =>
        db.query("select public.check_staging_access_grant($1) as res", [
          created.id,
        ]),
      )
    ).rows[0].res;
    assert.equal(grantBeforeRevoke.valid, true);

    // dicky revokes the code -> grant becomes invalid immediately.
    await asUser(1, "authenticated", () =>
      db.query("select public.revoke_staging_access_code($1)", [created.id]),
    );
    const grantAfterRevoke = (
      await asUser(null, "anon", () =>
        db.query("select public.check_staging_access_grant($1) as res", [
          created.id,
        ]),
      )
    ).rows[0].res;
    assert.equal(grantAfterRevoke.valid, false);
    assert.equal(grantAfterRevoke.reason, "revoked");
  } finally {
    await db.close();
  }
});
