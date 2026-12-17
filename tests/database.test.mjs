import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import assert from "node:assert/strict";
import {
  createEmptyBitset,
  encodeBitsetBase64,
  fillRectBits,
} from "../src/features/terminal-blueprint/bitset.ts";
import { redactFloorForPlayer } from "../src/features/terminal-blueprint/autoTileKernel.ts";
async function createMigratedDb() {
  const db = new PGlite();
  const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  async function user(n, fn) {
    await db.exec("begin");
    try {
      await db.query(
        "select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",
        [uuid(n), JSON.stringify({ sub: uuid(n), is_anonymous: false })],
      );
      await db.exec("set local role authenticated");
      const result = await fn();
      await db.exec("commit");
      return result;
    } catch (cause) {
      await db.exec("rollback");
      throw cause;
    }
  }
  async function anon(fn) {
    await db.exec("begin");
    try {
      await db.query(
        "select set_config('request.jwt.claim.sub','',true),set_config('request.jwt.claims','{}',true)",
      );
      await db.exec("set local role anon");
      const result = await fn();
      await db.exec("commit");
      return result;
    } catch (cause) {
      await db.exec("rollback");
      throw cause;
    }
  }
  const first = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key,email text,is_anonymous boolean default false,banned_until timestamptz,raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
    create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,owner_id text);
    alter table storage.objects enable row level security;
    grant usage on schema public,auth,storage to anon,authenticated;
    grant execute on all functions in schema auth to anon,authenticated;
    grant select,insert,update,delete on storage.objects to authenticated;
    grant select on storage.objects to anon;`);
  const directory = new URL("../supabase/migrations/", import.meta.url);
  for (const filename of (await readdir(directory))
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    try {
      await db.exec(await readFile(new URL(filename, directory), "utf8"));
    } catch (cause) {
      throw new Error(`${filename}: ${cause.message}`, { cause });
    }
  }
  return { db, uuid, user, anon, first };
}

test("增量迁移保持旧接口、隔离机密并检测并发冲突", async () => {
  const { db, uuid, user, first } = await createMigratedDb();
  try {
    await db.exec("update private.runtime set business_writes=true");
    for (const n of [1, 2, 3]) {
      await db.query("insert into auth.users(id,email) values($1,$2)", [
        uuid(n),
        `${n}@gm.local`,
      ]);
      await user(n, () => db.query("select public.ensure_actor()"));
    }
    const gm = (
      await first("select id from public.profiles where auth_user_id=$1", [
        uuid(1),
      ])
    ).id;
    const player = (
      await first("select id from public.profiles where auth_user_id=$1", [
        uuid(2),
      ])
    ).id;
    await user(1, () => db.query("select public.request_gm_access()"));
    await db.query(
      "update public.gm_access set status='approved' where user_id=$1",
      [gm],
    );
    const campaign = (
      await user(1, () =>
        first("select (public.create_campaign('测试桌','GM','主持人')).id id"),
      )
    ).id;
    await db.query(
      "insert into public.campaign_members(campaign_id,user_id,role,character_name,job_title) values($1,$2,'player','玩家','调查员')",
      [campaign, player],
    );
    const patch = {
      title: "真正的机密",
      body: "暗号是午夜",
      card_style: "dossier",
      surface_x: 0.2,
      surface_y: -0.1,
      capabilities: [
        {
          id: "seal",
          type: "secret",
          enabled: true,
          data: { scope: "gm", users: [] },
        },
        {
          id: "task",
          type: "checklist",
          enabled: true,
          data: { items: [{ id: "clue", text: "隐秘证据", done: false }] },
        },
      ],
    };
    const id = uuid(10);
    const save = (who, p, expected = null) =>
      user(who, () =>
        first("select public.save_veilboard_note($1,$2,$3,$4) data", [
          campaign,
          id,
          p,
          expected,
        ]),
      );
    const created = await save(1, patch);
    assert.equal(created.data.body, "暗号是午夜");
    const publicRow = await first(
      "select title,body,image_path,capabilities from public.notes where id=$1",
      [id],
    );
    assert.equal(publicRow.title, "机密便签");
    assert.equal(publicRow.body, "");
    assert.equal(JSON.stringify(publicRow).includes("隐秘证据"), false);
    const visible = (who) =>
      user(who, () =>
        first("select public.get_veilboard($1) data", [campaign]),
      );
    const playerBoard = (await visible(2)).data;
    assert.equal(JSON.stringify(playerBoard).includes("暗号是午夜"), false);
    assert.equal((await visible(1)).data.notes[0].body, "暗号是午夜");
    await assert.rejects(
      user(3, () => first("select public.get_veilboard($1)", [campaign])),
      /ROLE_REQUIRED/,
    );
    await assert.rejects(
      save(2, { title: "窃取" }, { title: "机密便签" }),
      /NOT_EDITABLE/,
    );
    await save(1, { body: "新暗号" }, { body: "暗号是午夜" });
    await assert.rejects(
      save(1, { body: "覆盖" }, { body: "暗号是午夜" }),
      /NOTE_CONFLICT/,
    );
    const selected = [
      {
        id: "seal",
        type: "secret",
        enabled: true,
        data: { scope: "selected", users: [player] },
      },
    ];
    await save(
      1,
      { capabilities: selected },
      { capabilities: patch.capabilities },
    );
    assert.equal((await visible(2)).data.notes[0].body, "新暗号");
    await save(1, { surface_x: -0.3 }, { surface_x: 0.2 });
    assert.equal(
      (await first("select x from public.notes where id=$1", [id])).x,
      Math.round(0.2 * 2056 + 44),
    );
    await db.query("update public.notes set x=1098 where id=$1", [id]);
    assert.ok(
      Math.abs(
        (await visible(1)).data.notes[0].surface_x - ((1098 - 44) / 2056 - 0.5),
      ) < 1e-10,
    );
    await save(
      1,
      { archived_at: new Date().toISOString() },
      { archived_at: null },
    );
    assert.ok((await visible(1)).data.notes[0].archived_at);
    const otherId = uuid(11);
    await user(1, () =>
      first("select public.save_veilboard_note($1,$2,$3,null)", [
        campaign,
        otherId,
        { title: "另一端" },
      ]),
    );
    await user(1, () =>
      first(
        "select public.save_veilboard_edge($1,$2,$3,$4,'关联','#b83227','rope')",
        [campaign, uuid(20), id, otherId],
      ),
    );
    await save(
      1,
      { archived_at: null },
      {
        archived_at: new Date(
          (await visible(1)).data.notes.find((n) => n.id === id).archived_at,
        ).toISOString(),
      },
    );
    assert.equal((await visible(1)).data.edges.length, 1);
    const comments = [
      {
        id: "comments",
        type: "comments",
        enabled: true,
        data: { entries: [] },
      },
    ];
    await user(1, () =>
      first("select public.save_veilboard_note($1,$2,$3,$4)", [
        campaign,
        otherId,
        { capabilities: comments },
        { capabilities: [] },
      ]),
    );
    const comment = (who, body, deletion = null) =>
      user(who, () =>
        first(
          "select public.comment_veilboard_note($1,$2,'comments',$3,$4) data",
          [campaign, otherId, body, deletion],
        ),
      );
    const added = (await comment(2, "玩家自己的批注")).data;
    const entry = added.capabilities[0].data.entries[0];
    assert.equal(entry.authorId, player);
    await assert.rejects(comment(1, "", entry.id), /COMMENT_NOT_EDITABLE/);
    await comment(2, "", entry.id);
    assert.equal(
      (await visible(1)).data.notes.find((n) => n.id === otherId)
        .capabilities[0].data.entries.length,
      0,
    );
    const image = `${campaign}/note-private-image.png`;
    assert.equal(
      (
        await user(2, () =>
          first("select private.veilboard_image_allowed($1,$2) allowed", [
            image,
            uuid(1),
          ]),
        )
      ).allowed,
      false,
    );
    assert.equal(
      (
        await user(1, () =>
          first("select private.veilboard_image_allowed($1,$2) allowed", [
            image,
            uuid(1),
          ]),
        )
      ).allowed,
      true,
    );
    await save(1, { color: "#8a3e35" }, { color: "yellow" });
    assert.equal(
      (await visible(1)).data.notes.find((n) => n.id === id).color,
      "#8a3e35",
    );
    const legacyId = uuid(12);
    await db.query(
      "insert into public.notes(id,campaign_id,author_id,title,x,y) values($1,$2,$3,$4,$5,$6)",
      [legacyId, campaign, gm, "旧版坐标便签", 198, 244],
    );
    await db.query(
      "alter table public.notes disable trigger sync_veilboard_position",
    );
    await db.query(
      "update public.notes set surface_x=null, surface_y=null where id=$1",
      [legacyId],
    );
    await db.query(
      "alter table public.notes enable trigger sync_veilboard_position",
    );
    const jsLegacyX = Math.max(-0.5, Math.min(0.5, (198 - 44) / 2056 - 0.5));
    const jsLegacyY = Math.max(-0.5, Math.min(0.5, (244 - 44) / 1118 - 0.5));
    await user(1, () =>
      first("select public.save_veilboard_note($1,$2,$3,$4) data", [
        campaign,
        legacyId,
        { surface_x: 0.1234567890123456, surface_y: -0.2345678901234567 },
        { surface_x: jsLegacyX, surface_y: jsLegacyY },
      ]),
    );
    await user(1, () =>
      first("select public.save_veilboard_note($1,$2,$3,$4) data", [
        campaign,
        legacyId,
        { surface_x: 0.25, surface_y: -0.15 },
        {
          surface_x: 0.1234567890123456 + 1e-12,
          surface_y: -0.2345678901234567 - 1e-12,
        },
      ]),
    );
    await assert.rejects(
      user(1, () =>
        first("select public.save_veilboard_note($1,$2,$3,$4) data", [
          campaign,
          legacyId,
          { surface_x: 0.3, surface_y: -0.1 },
          { surface_x: 0.25 + 0.001, surface_y: -0.15 },
        ]),
      ),
      /NOTE_CONFLICT/,
    );
    await assert.rejects(
      user(1, () =>
        first("select public.save_veilboard_note($1,$2,$3,$4) data", [
          campaign,
          legacyId,
          { rotation: 2.5 },
          { rotation: "not-a-number" },
        ]),
      ),
      /NOTE_CONFLICT/,
    );
  } finally {
    await db.close();
  }
});

test("角色卡双层隔离、四角色 RLS、并发控制、归档只读与存储配额", async () => {
  const { db, uuid, user, anon, first } = await createMigratedDb();
  try {
    await db.exec("update private.runtime set business_writes=true");
    const profileIds = {};
    for (const actorNum of [1, 2, 3, 4, 5, 6, 7, 8]) {
      await db.query("insert into auth.users(id,email) values($1,$2)", [
        uuid(actorNum),
        `u${actorNum}@gm.local`,
      ]);
      await user(actorNum, () => db.query("select public.ensure_actor()"));
      profileIds[actorNum] = (
        await first("select id from public.profiles where auth_user_id=$1", [
          uuid(actorNum),
        ])
      ).id;
    }
    await user(1, () => db.query("select public.request_gm_access()"));
    await db.query(
      "update public.gm_access set status='approved' where user_id=$1",
      [profileIds[1]],
    );
    const campaignId = (
      await user(1, () =>
        first("select (public.create_campaign('迷雾测试桌','主持人','GM')).id id"),
      )
    ).id;
    for (const playerNum of [2, 3, 4, 5, 6]) {
      await db.query(
        "insert into public.campaign_members(campaign_id,user_id,role,character_name,job_title,profile_text) values($1,$2,'player',$3,'调查员',$4)",
        [
          campaignId,
          profileIds[playerNum],
          `调查员${playerNum}`,
          `来自第${playerNum}街区`,
        ],
      );
    }
    await db.query(
      "insert into public.campaign_members(campaign_id,user_id,role,character_name,job_title) values($1,$2,'observer','旁观者','记录员')",
      [campaignId, profileIds[7]],
    );

    const initialGm = (
      await user(1, () =>
        first("select public.get_campaign_sheets($1) data", [campaignId]),
      )
    ).data;
    assert.equal(initialGm.ruleSystem, "generic");
    const crewSheet = initialGm.sheets.find((s) => s.kind === "crew");
    const p1Sheet = initialGm.sheets.find(
      (s) => s.kind === "pc" && s.ownerUserId === profileIds[2],
    );
    const p2Sheet = initialGm.sheets.find(
      (s) => s.kind === "pc" && s.ownerUserId === profileIds[3],
    );
    assert.ok(crewSheet, "campaign creation seeds crew sheet");
    assert.ok(p1Sheet, "active player insert seeds pc sheet");
    assert.equal(p1Sheet.name, "调查员2");
    assert.equal(p1Sheet.coreData.intro, "来自第2街区");
    assert.equal(
      initialGm.sheets.some((s) => s.ownerUserId === profileIds[7]),
      false,
      "observer does not receive a pc sheet",
    );

    await assert.rejects(
      user(1, () =>
        first(
          "select public.create_campaign_sheet($1,'pc','revealed',$2)",
          [campaignId, "超".repeat(41)],
        ),
      ),
      /INVALID_SHEET_NAME/,
    );
    await assert.rejects(
      user(2, () =>
        first(
          "select public.upsert_campaign_sheet_core($1,$2,null,$3,$4)",
          [p1Sheet.id, "名".repeat(41), { intro: "x" }, p1Sheet.version],
        ),
      ),
      /INVALID_SHEET_NAME/,
    );
    const renamedP1 = (
      await user(2, () =>
        first(
          "select public.upsert_campaign_sheet_core($1,$2,null,$3,$4) data",
          [p1Sheet.id, "林探员", { intro: "雨夜赴约" }, p1Sheet.version],
        ),
      )
    ).data;
    assert.equal(renamedP1.ok, true);
    assert.equal(
      (
        await first(
          "select character_name from public.campaign_members where campaign_id=$1 and user_id=$2",
          [campaignId, profileIds[2]],
        )
      ).character_name,
      "林探员",
    );
    await user(2, () =>
      first("select public.update_member_profile($1,$2,$3,$4)", [
        campaignId,
        "林探员改名",
        "侦探",
        "简介",
      ]),
    );
    const mirroredP1 = (
      await user(2, () =>
        first("select name,version from public.campaign_sheets where id=$1", [
          p1Sheet.id,
        ]),
      )
    );
    assert.equal(mirroredP1.name, "林探员改名");

    const staleCore = (
      await user(2, () =>
        first(
          "select public.upsert_campaign_sheet_core($1,$2,null,$3,$4) data",
          [p1Sheet.id, "旧版本覆盖", { intro: "old" }, renamedP1.sheet.version - 1],
        ),
      )
    ).data;
    assert.equal(staleCore.ok, false);
    assert.equal(staleCore.status, 409);
    assert.equal(staleCore.latestSheet.name, "林探员改名");

    await assert.rejects(
      user(3, () =>
        first(
          "select public.upsert_campaign_sheet_core($1,$2,null,$3,$4)",
          [p1Sheet.id, "篡改队友", {}, mirroredP1.version],
        ),
      ),
      /CAMPAIGN_ROLE_REQUIRED/,
    );
    await assert.rejects(
      user(7, () =>
        first(
          "select public.upsert_campaign_sheet_core($1,$2,null,$3,$4)",
          [crewSheet.id, "旁观篡改", {}, crewSheet.version],
        ),
      ),
      /CAMPAIGN_ROLE_REQUIRED/,
    );
    await assert.rejects(
      user(8, () =>
        first("select public.get_campaign_sheets($1)", [campaignId]),
      ),
      /CAMPAIGN_ROLE_REQUIRED/,
    );
    await assert.rejects(
      anon(() => first("select public.get_campaign_sheets($1)", [campaignId])),
      /permission denied/i,
    );
    await assert.rejects(
      anon(() => first("select * from public.campaign_sheets")),
      /permission denied/i,
    );
    await assert.rejects(
      user(1, () => first("select * from private.campaign_sheet_secrets")),
      /permission denied/i,
    );

    const dangerCreated = (
      await user(1, () =>
        first(
          "select public.create_campaign_sheet($1,'danger','gm_only',$2,$3,$4,$5,$6) data",
          [
            campaignId,
            "迷雾幕后黑手".repeat(8),
            { intro: "真实身份", threatTag: "高危" },
            {
              generic_attributes: {
                items: { hurt: { label: "伤害", value: 4, v: 1 } },
              },
              com_themes: { keepMe: { nested: [1, 2, 3] } },
            },
            { gmNotes: "只有GM可见的秘密" },
            {},
          ],
        ),
      )
    ).data;
    const dangerId = dangerCreated.sheet.id;
    assert.equal(dangerCreated.sheet.name, "未公开档案");
    assert.equal(dangerCreated.sheet.secretOverlay.secretCore.gmNotes, "只有GM可见的秘密");

    await assert.rejects(
      user(1, () =>
        first(
          "select public.upsert_campaign_sheet_core($1,$2,null,$3,$4)",
          [dangerId, "试图公写", {}, dangerCreated.sheet.version],
        ),
      ),
      /SHEET_IS_GM_ONLY/,
    );
    await assert.rejects(
      user(1, () =>
        first("select public.patch_campaign_sheet_module($1,$2,$3)", [
          dangerId,
          "generic_attributes",
          [{ op: "delta_value", itemId: "hurt", delta: 1 }],
        ]),
      ),
      /SHEET_IS_GM_ONLY/,
    );

    const playerRows = (
      await user(2, () =>
        db.query("select id from public.campaign_sheets where campaign_id=$1", [
          campaignId,
        ]),
      )
    ).rows;
    assert.equal(
      playerRows.some((r) => r.id === dangerId),
      false,
      "player RLS hides gm_only sheets",
    );
    const playerSnapshot = (
      await user(2, () =>
        first("select public.get_campaign_sheets($1) data", [campaignId]),
      )
    ).data;
    assert.equal(JSON.stringify(playerSnapshot).includes("只有GM可见"), false);
    assert.equal(
      playerSnapshot.sheets.every((s) => !("secretOverlay" in s)),
      true,
    );

    const secretPortrait = `${campaignId}/sheet-${dangerId}/${uuid(501)}.webp`;
    await user(1, () =>
      db.query(
        "insert into storage.objects(bucket_id,name,owner_id) values('campaign-portraits',$1,$2)",
        [secretPortrait, uuid(1)],
      ),
    );
    await user(1, () =>
      first(
        "select public.upsert_campaign_sheet_secret($1,$2,$3,$4) data",
        [
          dangerId,
          secretPortrait,
          dangerCreated.sheet.secretOverlay.secretCore,
          dangerCreated.sheet.secretOverlay.secretModules,
        ],
      ),
    );
    assert.equal(
      (
        await user(2, () =>
          first(
            "select count(*)::int c from storage.objects where bucket_id='campaign-portraits' and name=$1",
            [secretPortrait],
          ),
        )
      ).c,
      0,
      "player cannot read hidden gm_only portrait",
    );
    assert.equal(
      (
        await anon(() =>
          first(
            "select count(*)::int c from storage.objects where bucket_id='campaign-portraits'",
          ),
        )
      ).c,
      0,
      "anon sees zero portraits",
    );

    const revealed = (
      await user(1, () =>
        first("select public.reveal_campaign_sheet($1,'revealed',$2) data", [
          dangerId,
          ["name", "portrait", "intro", "threatTag", "modules"],
        ]),
      )
    ).data;
    assert.equal(revealed.sheet.visibility, "revealed");
    assert.equal(revealed.sheet.portraitPath, secretPortrait);
    assert.equal("gmNotes" in revealed.sheet.coreData, false);
    assert.equal(
      (
        await user(7, () =>
          first(
            "select count(*)::int c from storage.objects where bucket_id='campaign-portraits' and name=$1",
            [secretPortrait],
          ),
        )
      ).c,
      1,
      "observer can read revealed portrait",
    );

    const beforeSecretTs = (
      await first("select updated_at from public.campaign_sheets where id=$1", [
        dangerId,
      ])
    ).updated_at;
    await user(1, () =>
      first("select public.upsert_campaign_sheet_secret($1,$2,$3,$4)", [
        dangerId,
        secretPortrait,
        { gmNotes: "追加密注" },
        {},
      ]),
    );
    const afterSecretTs = (
      await first("select updated_at from public.campaign_sheets where id=$1", [
        dangerId,
      ])
    ).updated_at;
    assert.equal(
      new Date(beforeSecretTs).getTime(),
      new Date(afterSecretTs).getTime(),
      "secret write on revealed sheet does not bump public updated_at",
    );

    const editedRevealed = (
      await user(1, () =>
        first(
          "select public.upsert_campaign_sheet_core($1,$2,$3,$4,$5) data",
          [
            dangerId,
            "黑手已改名",
            secretPortrait,
            { intro: "公开期间的新线索", threatTag: "极危" },
            revealed.sheet.version,
          ],
        ),
      )
    ).data;
    assert.equal(editedRevealed.ok, true);

    const reHidden = (
      await user(1, () =>
        first("select public.reveal_campaign_sheet($1,'gm_only',$2) data", [
          dangerId,
          [],
        ]),
      )
    ).data;
    assert.equal(reHidden.sheet.visibility, "gm_only");
    assert.equal(reHidden.sheet.name, "未公开档案");
    assert.equal(reHidden.sheet.portraitPath, null);
    assert.equal(reHidden.secretOverlay.secretCore.name, "黑手已改名");
    assert.equal(reHidden.secretOverlay.secretCore.intro, "公开期间的新线索");
    assert.equal(reHidden.secretOverlay.secretCore.gmNotes, "追加密注");
    assert.deepEqual(reHidden.secretOverlay.secretModules.com_themes, {
      keepMe: { nested: [1, 2, 3] },
    });
    assert.equal(
      (
        await user(2, () =>
          first(
            "select count(*)::int c from storage.objects where bucket_id='campaign-portraits' and name=$1",
            [secretPortrait],
          ),
        )
      ).c,
      0,
      "re-hiding immediately revokes non-GM portrait SELECT",
    );

    const p1Portrait = `${campaignId}/sheet-${p1Sheet.id}/${uuid(502)}.webp`;
    await user(2, () =>
      db.query(
        "insert into storage.objects(bucket_id,name,owner_id) values('campaign-portraits',$1,$2)",
        [p1Portrait, uuid(2)],
      ),
    );
    assert.equal(
      (
        await user(2, () =>
          first(
            "select count(*)::int c from storage.objects where bucket_id='campaign-portraits' and name=$1",
            [p1Portrait],
          ),
        )
      ).c,
      1,
      "uploader can read own pre-commit portrait via owner_id",
    );
    await assert.rejects(
      user(2, () =>
        db.query(
          "insert into storage.objects(bucket_id,name,owner_id) values('campaign-portraits',$1,$2)",
          [`${campaignId}/sheet-${p2Sheet.id}/${uuid(503)}.webp`, uuid(2)],
        ),
      ),
      /row-level security/i,
    );
    await assert.rejects(
      user(7, () =>
        db.query(
          "insert into storage.objects(bucket_id,name,owner_id) values('campaign-portraits',$1,$2)",
          [`${campaignId}/sheet-${crewSheet.id}/${uuid(504)}.webp`, uuid(7)],
        ),
      ),
      /row-level security/i,
    );
    await assert.rejects(
      user(7, () =>
        db.query(
          "insert into storage.objects(bucket_id,name,owner_id) values('campaign-media',$1,$2)",
          [`${campaignId}/note-observer-blocked.png`, uuid(7)],
        ),
      ),
      /row-level security/i,
    );
    await user(2, () =>
      db.query(
        "insert into storage.objects(bucket_id,name,owner_id) values('campaign-media',$1,$2)",
        [`${campaignId}/note-player-allowed.png`, uuid(2)],
      ),
    );

    const sparePc = (
      await user(1, () =>
        first(
          "select public.create_campaign_sheet($1,'pc','revealed','备用角色') data",
          [campaignId],
        ),
      )
    ).data.sheet;
    const swapped = (
      await user(1, () =>
        first("select public.assign_campaign_sheet_owner($1,$2) data", [
          sparePc.id,
          profileIds[2],
        ]),
      )
    ).data;
    assert.equal(swapped.ok, true);
    assert.equal(swapped.clearedSheetId, p1Sheet.id);
    assert.equal(swapped.sheet.ownerUserId, profileIds[2]);
    await assert.rejects(
      user(1, () =>
        first("select public.delete_campaign_sheet($1)", [crewSheet.id]),
      ),
      /SHEET_NOT_DELETABLE/,
    );
    await assert.rejects(
      user(1, () =>
        first("select public.delete_campaign_sheet($1)", [sparePc.id]),
      ),
      /SHEET_NOT_DELETABLE/,
    );
    const unassigned = (
      await user(1, () =>
        first("select public.assign_campaign_sheet_owner($1,null) data", [
          sparePc.id,
        ]),
      )
    ).data;
    assert.equal(unassigned.sheet.ownerUserId, null);
    await user(1, () =>
      first("select public.assign_campaign_sheet_owner($1,$2)", [
        p1Sheet.id,
        profileIds[2],
      ]),
    );
    const deletedSpare = (
      await user(1, () =>
        first("select public.delete_campaign_sheet($1) data", [sparePc.id]),
      )
    ).data;
    assert.equal(deletedSpare.ok, true);
    assert.equal(deletedSpare.deletedSheetId, sparePc.id);

    await user(1, () =>
      first("select public.patch_campaign_sheet_module($1,$2,$3)", [
        crewSheet.id,
        "com_themes",
        [{ op: "upsert_item", itemId: "t1", fields: { name: "迷雾主题", value: 2 }, expectedItemVersion: null }],
      ]),
    );
    await user(1, () =>
      first("select public.patch_campaign_sheet_module($1,$2,$3)", [
        crewSheet.id,
        "generic_attributes",
        [{ op: "upsert_item", itemId: "shared_pool", fields: { label: "团队点数", value: 0 }, expectedItemVersion: null }],
      ]),
    );

    const sixActors = [1, 2, 3, 4, 5, 6];
    for (const actorNum of sixActors) {
      const res = (
        await user(actorNum, () =>
          first("select public.patch_campaign_sheet_module($1,$2,$3) data", [
            crewSheet.id,
            "generic_attributes",
            [
              {
                op: "upsert_item",
                itemId: `actor_${actorNum}`,
                fields: { label: `属性${actorNum}`, value: actorNum },
                expectedItemVersion: null,
              },
              { op: "delta_value", itemId: "shared_pool", delta: actorNum },
            ],
          ]),
        )
      ).data;
      assert.equal(res.ok, true);
    }
    for (const actorNum of [...sixActors].reverse()) {
      const res = (
        await user(actorNum, () =>
          first("select public.patch_campaign_sheet_module($1,$2,$3) data", [
            crewSheet.id,
            "generic_attributes",
            [{ op: "delta_value", itemId: "shared_pool", delta: 1 }],
          ]),
        )
      ).data;
      assert.equal(res.ok, true);
    }
    const crewAfterSix = (
      await user(2, () =>
        first("select public.get_campaign_sheets($1) data", [campaignId]),
      )
    ).data.sheets.find((s) => s.id === crewSheet.id);
    const itemsAfterSix = crewAfterSix.modules.generic_attributes.items;
    assert.equal(itemsAfterSix.shared_pool.value, 1 + 2 + 3 + 4 + 5 + 6 + 6);
    assert.equal(itemsAfterSix.shared_pool.v, 1 + 12);
    for (const actorNum of sixActors) {
      assert.equal(itemsAfterSix[`actor_${actorNum}`].value, actorNum);
    }
    assert.deepEqual(crewAfterSix.modules.com_themes, {
      items: { t1: { name: "迷雾主题", value: 2, v: 1 } },
    });

    const itemConflict = (
      await user(2, () =>
        first("select public.patch_campaign_sheet_module($1,$2,$3) data", [
          crewSheet.id,
          "generic_attributes",
          [
            {
              op: "upsert_item",
              itemId: "shared_pool",
              fields: { label: "冲突覆盖" },
              expectedItemVersion: 1,
            },
          ],
        ]),
      )
    ).data;
    assert.equal(itemConflict.ok, false);
    assert.equal(itemConflict.status, 409);
    assert.equal(itemConflict.conflictItemId, "shared_pool");
    assert.equal(itemConflict.latestItem.v, 13);

    const ruleChanged = (
      await user(1, () =>
        first("select public.set_campaign_rule_system($1,'city_of_mist') data", [
          campaignId,
        ]),
      )
    ).data;
    assert.deepEqual(ruleChanged, { ok: true, ruleSystem: "city_of_mist" });
    assert.equal(
      (
        await user(2, () =>
          first("select public.get_campaign_sheets($1) data", [campaignId]),
        )
      ).data.ruleSystem,
      "city_of_mist",
    );

    await db.exec("update private.runtime set business_writes=false");
    await assert.rejects(
      user(1, () =>
        first("select public.set_campaign_rule_system($1,'generic')", [
          campaignId,
        ]),
      ),
      /MAINTENANCE/,
    );
    assert.equal(
      (
        await user(2, () =>
          first("select public.get_campaign_sheets($1) data", [campaignId]),
        )
      ).data.ruleSystem,
      "city_of_mist",
      "reads still succeed during maintenance",
    );
    await db.exec("update private.runtime set business_writes=true");

    const currentSheetCount = (
      await first(
        "select count(*)::int c from public.campaign_sheets where campaign_id=$1",
        [campaignId],
      )
    ).c;
    for (let idx = currentSheetCount + 1; idx <= 60; idx += 1) {
      await user(1, () =>
        first(
          "select public.create_campaign_sheet($1,'npc','revealed',$2)",
          [campaignId, `档案-${idx}`],
        ),
      );
    }
    await assert.rejects(
      user(1, () =>
        first("select public.create_campaign_sheet($1,'npc','revealed','第61张')", [
          campaignId,
        ]),
      ),
      /SHEET_QUOTA_EXCEEDED/,
    );

    const currentPortraits = (
      await first(
        "select count(*)::int c from storage.objects where bucket_id='campaign-portraits' and name like $1",
        [`${campaignId}/%`],
      )
    ).c;
    let lastPortrait = "";
    for (let idx = currentPortraits + 1; idx <= 80; idx += 1) {
      lastPortrait = `${campaignId}/sheet-${crewSheet.id}/${uuid(1000 + idx)}.webp`;
      await user(1, () =>
        db.query(
          "insert into storage.objects(bucket_id,name,owner_id) values('campaign-portraits',$1,$2)",
          [lastPortrait, uuid(1)],
        ),
      );
    }
    await assert.rejects(
      user(1, () =>
        db.query(
          "insert into storage.objects(bucket_id,name,owner_id) values('campaign-portraits',$1,$2)",
          [`${campaignId}/sheet-${crewSheet.id}/${uuid(2081)}.webp`, uuid(1)],
        ),
      ),
      /row-level security/i,
    );
    await user(2, () =>
      db.query(
        "delete from storage.objects where bucket_id='campaign-portraits' and name=$1",
        [lastPortrait],
      ),
    );
    await user(2, () =>
      db.query(
        "insert into storage.objects(bucket_id,name,owner_id) values('campaign-portraits',$1,$2)",
        [`${campaignId}/sheet-${crewSheet.id}/${uuid(2082)}.webp`, uuid(2)],
      ),
    );

    await db.query("update public.campaigns set status='archived' where id=$1", [
      campaignId,
    ]);
    const archivedGm = (
      await user(1, () =>
        first("select public.get_campaign_sheets($1) data", [campaignId]),
      )
    ).data;
    assert.ok(
      archivedGm.sheets.some(
        (s) => s.id === dangerId && s.secretOverlay?.secretCore?.gmNotes === "追加密注",
      ),
      "GM keeps read access to gm_only sheets and secrets in archived room",
    );
    const archivedPlayer = (
      await user(2, () =>
        first("select public.get_campaign_sheets($1) data", [campaignId]),
      )
    ).data;
    assert.equal(
      archivedPlayer.sheets.some((s) => s.id === dangerId),
      false,
      "player still cannot read gm_only sheet in archived room",
    );
    assert.equal(
      (
        await user(1, () =>
          first(
            "select count(*)::int c from storage.objects where bucket_id='campaign-portraits' and name=$1",
            [secretPortrait],
          ),
        )
      ).c,
      1,
      "GM keeps portrait read access in archived room",
    );
    await assert.rejects(
      user(1, () =>
        first("select public.set_campaign_rule_system($1,'generic')", [
          campaignId,
        ]),
      ),
      /CAMPAIGN_NOT_ACTIVE/,
    );
    await user(1, () =>
      db.query(
        "delete from storage.objects where bucket_id='campaign-portraits' and name=$1",
        [secretPortrait],
      ),
    );
    const stillThere = (
      await first(
        "select count(*)::int c from storage.objects where bucket_id='campaign-portraits' and name=$1",
        [secretPortrait],
      )
    ).c;
    assert.equal(stillThere, 1, "archived room blocks portrait DELETE via RLS");
    await assert.rejects(
      user(1, () =>
        db.query(
          "insert into storage.objects(bucket_id,name,owner_id) values('campaign-portraits',$1,$2)",
          [`${campaignId}/sheet-${crewSheet.id}/${uuid(2099)}.webp`, uuid(1)],
        ),
      ),
      /row-level security/i,
    );
  } finally {
    await db.close();
  }
});

test("character_sheets_smoke.sql 在独立数据库中可执行并干净回滚", async () => {
  const { db } = await createMigratedDb();
  try {
    const smokeSql = await readFile(
      new URL("../supabase/tests/character_sheets_smoke.sql", import.meta.url),
      "utf8",
    );
    await db.exec(smokeSql);
  } finally {
    await db.close();
  }
});

test("房间台面模式锁：原子建房、GM 权限切换与 get_veilboard 返回 surfaceMode 且保留 music", async () => {
  const { db, uuid, user, first } = await createMigratedDb();
  try {
    await db.exec("update private.runtime set business_writes=true");
    for (const n of [1, 2, 3]) {
      await db.query("insert into auth.users(id,email) values($1,$2)", [
        uuid(n),
        `surface-${n}@gm.local`,
      ]);
      await user(n, () => db.query("select public.ensure_actor()"));
    }
    const gm = (
      await first("select id from public.profiles where auth_user_id=$1", [
        uuid(1),
      ])
    ).id;
    const player = (
      await first("select id from public.profiles where auth_user_id=$1", [
        uuid(2),
      ])
    ).id;
    const observer = (
      await first("select id from public.profiles where auth_user_id=$1", [
        uuid(3),
      ])
    ).id;
    await user(1, () => db.query("select public.request_gm_access()"));
    await db.query(
      "update public.gm_access set status='approved' where user_id=$1",
      [gm],
    );

    const termRoom = await user(1, () =>
      first(
        "select * from public.create_campaign_with_surface('地铁站控台','站长','主持人','terminal')",
      ),
    );
    assert.equal(termRoom.surface_mode, "terminal");
    assert.ok(termRoom.id && termRoom.join_code);

    await db.query(
      "insert into public.campaign_members(campaign_id,user_id,role,character_name,job_title) values($1,$2,'player','勘探员','调查员'),($1,$3,'observer','记录员','旁观者')",
      [termRoom.id, player, observer],
    );

    const boardTerminal = (
      await user(2, () =>
        first("select public.get_veilboard($1) data", [termRoom.id]),
      )
    ).data;
    assert.equal(boardTerminal.surfaceMode, "terminal");
    assert.ok(
      Object.hasOwn(boardTerminal, "music"),
      "get_veilboard must preserve music key alongside surfaceMode",
    );

    await assert.rejects(
      user(1, () =>
        first(
          "select * from public.create_campaign_with_surface('坏模式','GM','主持人','invalid_mode')",
        ),
      ),
      /INVALID_SURFACE_MODE/,
    );
    await assert.rejects(
      user(2, () =>
        first("select public.set_campaign_surface_mode($1,'physical')", [
          termRoom.id,
        ]),
      ),
      /CAMPAIGN_ROLE_REQUIRED/,
    );
    await assert.rejects(
      user(3, () =>
        first("select public.set_campaign_surface_mode($1,'physical')", [
          termRoom.id,
        ]),
      ),
      /CAMPAIGN_ROLE_REQUIRED/,
    );
    await assert.rejects(
      user(1, () =>
        first("select public.set_campaign_surface_mode($1,'noir_comic')", [
          termRoom.id,
        ]),
      ),
      /INVALID_SURFACE_MODE/,
    );

    const switched = await user(1, () =>
      first("select public.set_campaign_surface_mode($1,'physical') mode", [
        termRoom.id,
      ]),
    );
    assert.equal(switched.mode, "physical");

    const boardPhysical = (
      await user(2, () =>
        first("select public.get_veilboard($1) data", [termRoom.id]),
      )
    ).data;
    assert.equal(boardPhysical.surfaceMode, "physical");

    const legacyRoom = await user(1, () =>
      first("select (public.create_campaign('旧接口桌','GM','主持人')).id id"),
    );
    const legacyBoard = (
      await user(1, () =>
        first("select public.get_veilboard($1) data", [legacyRoom.id]),
      )
    ).data;
    assert.equal(legacyBoard.surfaceMode, "physical");
  } finally {
    await db.close();
  }
});

test("CAD-MAP 蓝图迁移：双层隔离、暗区裁切 JS/SQL 逐字节一致、暗区编辑防侧信道与棋子移动鉴权", async () => {
  const { db, uuid, user, first } = await createMigratedDb();
  try {
    await db.exec("update private.runtime set business_writes=true");
    for (const n of [1, 2, 3, 4]) {
      await db.query("insert into auth.users(id,email) values($1,$2)", [
        uuid(n),
        `${n}@bp.local`,
      ]);
      await user(n, () => db.query("select public.ensure_actor()"));
    }
    const p2 = (
      await first("select id from public.profiles where auth_user_id=$1", [
        uuid(2),
      ])
    ).id;
    const p3 = (
      await first("select id from public.profiles where auth_user_id=$1", [
        uuid(3),
      ])
    ).id;
    const p4 = (
      await first("select id from public.profiles where auth_user_id=$1", [
        uuid(4),
      ])
    ).id;
    const gm = (
      await first("select id from public.profiles where auth_user_id=$1", [
        uuid(1),
      ])
    ).id;
    await user(1, () => db.query("select public.request_gm_access()"));
    await db.query(
      "update public.gm_access set status='approved' where user_id=$1",
      [gm],
    );

    const room = await user(1, () =>
      first(
        "select * from public.create_campaign_with_surface('7号掩体','GM','主持人','terminal')",
      ),
    );
    await db.query(
      "insert into public.campaign_members(campaign_id,user_id,role,character_name,job_title) values($1,$2,'player','阿尔法','工兵'),($1,$3,'player','贝塔','电讯兵'),($1,$4,'observer','记录员','旁观者')",
      [room.id, p2, p3, p4],
    );

    // 1. Direct private table SELECT and public blueprint table DML must be rejected for authenticated
    await assert.rejects(
      user(2, () => db.query("select * from private.blueprint_floor_bodies")),
      /permission denied/i,
    );
    await assert.rejects(
      user(2, () => db.query("select * from private.blueprint_tokens")),
      /permission denied/i,
    );
    await assert.rejects(
      user(1, () =>
        db.query(
          "insert into public.blueprint_maps(campaign_id,title) values($1,'非法直写')",
          [room.id],
        ),
      ),
      /permission denied/i,
    );
    await assert.rejects(
      user(2, () =>
        db.query("delete from public.blueprint_sync where campaign_id=$1", [
          room.id,
        ]),
      ),
      /permission denied/i,
    );

    // 2. GM creates locked map & locked floor -> PL catalog hides them and get_blueprint_floor rejects BLUEPRINT_LOCKED
    const savedMap = (
      await user(1, () =>
        first(
          "select public.save_blueprint_map($1, null, '7 号地铁掩体', 0, false) data",
          [room.id],
        ),
      )
    ).data;
    const mapId = savedMap.map.id;

    const savedFloor = (
      await user(1, () =>
        first(
          "select public.save_blueprint_floor_meta($1, null, 'B1', '站台层', 0, false, 24, 16) data",
          [mapId],
        ),
      )
    ).data;
    const floorId = savedFloor.floorHeader.id;

    const plCatalogLocked = (
      await user(2, () =>
        first("select public.list_blueprint_catalog($1) data", [room.id]),
      )
    ).data;
    assert.equal(plCatalogLocked.maps.length, 0);
    assert.equal(plCatalogLocked.floorHeaders.length, 0);

    await assert.rejects(
      user(2, () =>
        first("select public.get_blueprint_floor($1, false) data", [floorId]),
      ),
      /BLUEPRINT_LOCKED/,
    );

    // 3. Unlock map & floor, save golden body with visible + dark zones, doors, stamps, labels
    await user(1, () =>
      first(
        "select public.save_blueprint_map($1, $2, '7 号地铁掩体', 0, true) data",
        [room.id, mapId],
      ),
    );
    await user(1, () =>
      first(
        "select public.save_blueprint_floor_meta($1, $2, 'B1', '站台层', 0, true, 24, 16) data",
        [mapId, floorId],
      ),
    );

    const gridW = 24;
    const gridH = 16;
    const walkable = createEmptyBitset(gridW, gridH);
    const revealed = createEmptyBitset(gridW, gridH);
    // Visible corridor (2..8, 2..6) and secret dark chamber (14..20, 8..13)
    fillRectBits(walkable, gridW, gridH, 2, 2, 8, 6, true);
    fillRectBits(walkable, gridW, gridH, 14, 8, 20, 13, true);
    fillRectBits(revealed, gridW, gridH, 2, 2, 8, 6, true);

    const goldenBody = {
      walkableBitsB64: encodeBitsetBase64(walkable, gridW, gridH),
      revealedBitsB64: encodeBitsetBase64(revealed, gridW, gridH),
      doors: [
        { id: "d-vis", x: 5, y: 2, orientation: "h", state: "closed" },
        { id: "d-dark", x: 16, y: 8, orientation: "h", state: "locked" },
      ],
      stamps: [
        { id: "s-vis", kind: "elevator", x: 3, y: 3, rotation: 0 },
        { id: "s-dark", kind: "radiation", x: 16, y: 10, rotation: 90 },
      ],
      labels: [
        { id: "l-vis", x: 4, y: 4, text: "站台大厅", size: "md" },
        { id: "l-dark", x: 17, y: 11, text: "机密反应堆", size: "sm" },
      ],
    };

    const bodySaved = (
      await user(1, () =>
        first(
          "select public.save_blueprint_floor_body($1, $2, $3::jsonb) data",
          [floorId, savedFloor.floorHeader.revision, JSON.stringify(goldenBody)],
        ),
      )
    ).data;
    const rev1 = bodySaved.revision;
    assert.equal(rev1, savedFloor.floorHeader.revision + 1);
    const floorRevAfterVisible = bodySaved.floorRev;
    assert.ok(floorRevAfterVisible >= 1);

    // Add tokens: public owned by PL1 (visible), public in dark zone, hidden threat in visible zone
    const tokVis = (
      await user(1, () =>
        first(
          "select public.save_blueprint_token($1, null, $2, 'pc', '阿尔法', 'A', false, 4.5, 4.5) data",
          [floorId, p2],
        ),
      )
    ).data.token;
    const tokDark = (
      await user(1, () =>
        first(
          "select public.save_blueprint_token($1, null, $2, 'npc', '失踪工兵', 'N', false, 16.5, 10.5) data",
          [floorId, p3],
        ),
      )
    ).data.token;
    const tokHidden = (
      await user(1, () =>
        first(
          "select public.save_blueprint_token($1, null, null, 'threat', '潜伏体', 'X', true, 6.5, 4.5) data",
          [floorId],
        ),
      )
    ).data.token;
    assert.equal(tokHidden.isHidden, true);

    // 4. PL get_blueprint_floor redaction matches JS redactFloorForPlayer byte-for-byte
    const gmFull = (
      await user(1, () =>
        first("select public.get_blueprint_floor($1, false) data", [floorId]),
      )
    ).data;
    const plView = (
      await user(2, () =>
        first("select public.get_blueprint_floor($1, false) data", [floorId]),
      )
    ).data;
    const gmPreview = (
      await user(1, () =>
        first("select public.get_blueprint_floor($1, true) data", [floorId]),
      )
    ).data;

    assert.equal(gmFull.tokens.length, 3);
    assert.deepEqual(plView, gmPreview);

    const jsRedacted = redactFloorForPlayer(
      gmFull,
    );
    assert.equal(plView.walkableBitsB64, jsRedacted.walkableBitsB64);
    assert.equal(plView.revealedBitsB64, jsRedacted.revealedBitsB64);
    assert.deepEqual(plView.doors, jsRedacted.doors);
    assert.deepEqual(plView.stamps, jsRedacted.stamps);
    assert.deepEqual(plView.labels, jsRedacted.labels);
    assert.deepEqual(
      plView.tokens.map((t) => t.id),
      [tokVis.id],
    );
    assert.deepEqual(
      jsRedacted.tokens.map((t) => t.id),
      [tokVis.id],
    );
    assert.ok(tokDark.id && tokHidden.id);

    // 5. Dark-zone-only edit must NOT bump blueprint_sync.floor_rev (side-channel protection)
    const syncBeforeDark = (
      await user(1, () =>
        first(
          "select floor_rev from public.blueprint_sync where campaign_id=$1",
          [room.id],
        ),
      )
    ).floor_rev;
    const walkableDarkEdited = createEmptyBitset(gridW, gridH);
    fillRectBits(walkableDarkEdited, gridW, gridH, 2, 2, 8, 6, true);
    fillRectBits(walkableDarkEdited, gridW, gridH, 12, 8, 22, 14, true);
    const darkOnlyBody = {
      ...goldenBody,
      walkableBitsB64: encodeBitsetBase64(walkableDarkEdited, gridW, gridH),
      labels: [
        ...goldenBody.labels,
        { id: "l-dark-2", x: 19, y: 12, text: "暗区备忘", size: "sm" },
      ],
    };
    const darkSave = (
      await user(1, () =>
        first(
          "select public.save_blueprint_floor_body($1, $2, $3::jsonb) data",
          [floorId, rev1, JSON.stringify(darkOnlyBody)],
        ),
      )
    ).data;
    const rev2 = darkSave.revision;
    assert.equal(rev2, rev1 + 1);
    assert.equal(darkSave.floorRev, syncBeforeDark);

    // 6. Conflict, size limit, and malformed body validation
    await assert.rejects(
      user(1, () =>
        first(
          "select public.save_blueprint_floor_body($1, $2, $3::jsonb) data",
          [floorId, rev1, JSON.stringify(darkOnlyBody)],
        ),
      ),
      /BLUEPRINT_CONFLICT/,
    );
    const hugePayload = {
      ...darkOnlyBody,
      labels: Array.from({ length: 160 }, (_, idx) => ({
        id: `lbl-${idx}`,
        x: 3,
        y: 3,
        text: "X".repeat(500),
        size: "sm",
      })),
    };
    await assert.rejects(
      user(1, () =>
        first(
          "select public.save_blueprint_floor_body($1, $2, $3::jsonb) data",
          [floorId, rev2, JSON.stringify(hugePayload)],
        ),
      ),
      /BLUEPRINT_TOO_LARGE/,
    );
    await assert.rejects(
      user(1, () =>
        first(
          "select public.save_blueprint_floor_body($1, $2, $3::jsonb) data",
          [
            floorId,
            rev2,
            JSON.stringify({
              ...darkOnlyBody,
              stamps: [{ id: "bad", kind: "unknown_kind", x: 3, y: 3, rotation: 0 }],
            }),
          ],
        ),
      ),
      /BLUEPRINT_INVALID_BODY/,
    );

    // 7. Token move authorization, bounds, fog/wall checks, conflict & GM hidden move
    // Other player (p3) & observer (p4) cannot move p2's token
    await assert.rejects(
      user(3, () =>
        first("select public.move_blueprint_token($1, 5.5, 4.5, $2) data", [
          tokVis.id,
          tokVis.revision,
        ]),
      ),
      /TOKEN_NOT_OWNED/,
    );
    await assert.rejects(
      user(4, () =>
        first("select public.move_blueprint_token($1, 5.5, 4.5, $2) data", [
          tokVis.id,
          tokVis.revision,
        ]),
      ),
      /TOKEN_NOT_OWNED/,
    );
    // Owner PL cannot move out of bounds, into solid wall, or into dark cell
    await assert.rejects(
      user(2, () =>
        first("select public.move_blueprint_token($1, 99.0, 4.5, $2) data", [
          tokVis.id,
          tokVis.revision,
        ]),
      ),
      /BLUEPRINT_OUT_OF_BOUNDS/,
    );
    await assert.rejects(
      user(2, () =>
        first("select public.move_blueprint_token($1, 0.5, 0.5, $2) data", [
          tokVis.id,
          tokVis.revision,
        ]),
      ),
      /BLUEPRINT_INVALID_MOVE/,
    );
    await assert.rejects(
      user(2, () =>
        first("select public.move_blueprint_token($1, 16.5, 10.5, $2) data", [
          tokVis.id,
          tokVis.revision,
        ]),
      ),
      /BLUEPRINT_INVALID_MOVE/,
    );
    // Owner PL valid move on revealed walkable cell succeeds & bumps revision
    const moved = (
      await user(2, () =>
        first("select public.move_blueprint_token($1, 5.5, 5.5, $2) data", [
          tokVis.id,
          tokVis.revision,
        ]),
      )
    ).data;
    assert.equal(moved.token.revision, tokVis.revision + 1);
    assert.equal(moved.token.x, 5.5);

    // Stale revision rejects TOKEN_CONFLICT
    await assert.rejects(
      user(2, () =>
        first("select public.move_blueprint_token($1, 6.0, 5.5, $2) data", [
          tokVis.id,
          tokVis.revision,
        ]),
      ),
      /TOKEN_CONFLICT/,
    );

    // GM can move hidden token freely without bumping floor_rev
    const revBeforeHiddenMove = moved.floorRev;
    const movedHidden = (
      await user(1, () =>
        first("select public.move_blueprint_token($1, 16.5, 10.5, $2) data", [
          tokHidden.id,
          tokHidden.revision,
        ]),
      )
    ).data;
    assert.equal(movedHidden.token.revision, tokHidden.revision + 1);
    assert.equal(movedHidden.floorRev, revBeforeHiddenMove);

    // Locked floor blocks PL move with BLUEPRINT_LOCKED
    await user(1, () =>
      first(
        "select public.save_blueprint_floor_meta($1, $2, 'B1', '站台层', 0, false, 24, 16) data",
        [mapId, floorId],
      ),
    );
    await assert.rejects(
      user(2, () =>
        first("select public.move_blueprint_token($1, 5.5, 5.5, $2) data", [
          tokVis.id,
          moved.token.revision,
        ]),
      ),
      /BLUEPRINT_LOCKED/,
    );

    // Kicked member cannot move token
    await user(1, () =>
      first(
        "select public.save_blueprint_floor_meta($1, $2, 'B1', '站台层', 0, true, 24, 16) data",
        [mapId, floorId],
      ),
    );
    await db.query(
      "delete from public.campaign_members where campaign_id=$1 and user_id=$2",
      [room.id, p2],
    );
    await assert.rejects(
      user(2, () =>
        first("select public.move_blueprint_token($1, 5.5, 5.5, $2) data", [
          tokVis.id,
          moved.token.revision,
        ]),
      ),
      /TOKEN_NOT_OWNED|CAMPAIGN_MEMBER_REQUIRED/,
    );
  } finally {
    await db.close();
  }
});

test("room_delete_signals：删除触发按房信号自增、跳过 gm_only 角色卡、级联删房无外键错误且受 RLS 隔离", async () => {
  const { db, uuid, user, anon, first } = await createMigratedDb();
  try {
    await db.exec("update private.runtime set business_writes=true");
    for (const num of [1, 2, 3]) {
      await db.query("insert into auth.users(id,email) values($1,$2)", [
        uuid(num),
        `del${num}@test.local`,
      ]);
      await user(num, () => db.query("select public.ensure_actor()"));
    }
    const gmId = (
      await first("select id from public.profiles where auth_user_id=$1", [
        uuid(1),
      ])
    ).id;
    const plId = (
      await first("select id from public.profiles where auth_user_id=$1", [
        uuid(2),
      ])
    ).id;
    await user(1, () => db.query("select public.request_gm_access()"));
    await db.query(
      "update public.gm_access set status='approved' where user_id=$1",
      [gmId],
    );
    const campaignId = (
      await user(1, () =>
        first("select (public.create_campaign('删除信号测试桌','GM','主持人')).id id"),
      )
    ).id;
    await db.query(
      "insert into public.campaign_members(campaign_id,user_id,role,character_name,job_title) values($1,$2,'player','PL','调查员')",
      [campaignId, plId],
    );

    const noteA = uuid(101);
    const noteB = uuid(102);
    await user(1, () =>
      first("select public.save_veilboard_note($1,$2,$3,null) data", [
        campaignId,
        noteA,
        { title: "线索 A", body: "a", surface_x: 0.1, surface_y: 0.1 },
      ]),
    );
    await user(1, () =>
      first("select public.save_veilboard_note($1,$2,$3,null) data", [
        campaignId,
        noteB,
        { title: "线索 B", body: "b", surface_x: 0.2, surface_y: 0.2 },
      ]),
    );
    const linkId = uuid(103);
    await db.query(
      "insert into public.note_links(id,campaign_id,from_note_id,to_note_id) values($1,$2,$3,$4)",
      [linkId, campaignId, noteA, noteB],
    );

    // Deleting a link bumps only links_del_rev
    await db.query("delete from public.note_links where id=$1", [linkId]);
    let signal = await user(2, () =>
      first(
        "select notes_del_rev, links_del_rev, sheets_del_rev from public.room_delete_signals where campaign_id=$1",
        [campaignId],
      ),
    );
    assert.deepEqual(signal, {
      notes_del_rev: 0,
      links_del_rev: 1,
      sheets_del_rev: 0,
    });

    // Deleting a note bumps notes_del_rev
    await db.query("delete from public.notes where id=$1", [noteA]);
    signal = await user(2, () =>
      first(
        "select notes_del_rev, links_del_rev, sheets_del_rev from public.room_delete_signals where campaign_id=$1",
        [campaignId],
      ),
    );
    assert.deepEqual(signal, {
      notes_del_rev: 1,
      links_del_rev: 1,
      sheets_del_rev: 0,
    });

    // Deleting a gm_only sheet must NOT bump sheets_del_rev
    const hiddenSheet = (
      await user(1, () =>
        first(
          "select public.create_campaign_sheet($1,'npc','gm_only','隐秘线人') data",
          [campaignId],
        ),
      )
    ).data.sheet;
    await user(1, () =>
      first("select public.delete_campaign_sheet($1) data", [hiddenSheet.id]),
    );
    signal = await user(2, () =>
      first(
        "select notes_del_rev, links_del_rev, sheets_del_rev from public.room_delete_signals where campaign_id=$1",
        [campaignId],
      ),
    );
    assert.deepEqual(signal, {
      notes_del_rev: 1,
      links_del_rev: 1,
      sheets_del_rev: 0,
    });

    // Deleting a revealed sheet bumps sheets_del_rev
    const revealedSheet = (
      await user(1, () =>
        first(
          "select public.create_campaign_sheet($1,'npc','revealed','公开证人') data",
          [campaignId],
        ),
      )
    ).data.sheet;
    await user(1, () =>
      first("select public.delete_campaign_sheet($1) data", [revealedSheet.id]),
    );
    signal = await user(2, () =>
      first(
        "select notes_del_rev, links_del_rev, sheets_del_rev from public.room_delete_signals where campaign_id=$1",
        [campaignId],
      ),
    );
    assert.deepEqual(signal, {
      notes_del_rev: 1,
      links_del_rev: 1,
      sheets_del_rev: 1,
    });

    // Non-member (user 3) cannot read room_delete_signals via RLS
    const outsiderRows = await user(3, () =>
      db.query(
        "select * from public.room_delete_signals where campaign_id=$1",
        [campaignId],
      ),
    );
    assert.equal(outsiderRows.rows.length, 0);

    // Anonymous role has no SELECT grant on room_delete_signals
    await assert.rejects(
      anon(() =>
        db.query(
          "select * from public.room_delete_signals where campaign_id=$1",
          [campaignId],
        ),
      ),
      /permission denied/,
    );

    // Deleting the entire campaign with remaining sheets cascades cleanly without FK violation
    await db.query("delete from public.notes where id=$1", [noteB]);
    await user(1, () =>
      first(
        "select public.create_campaign_sheet($1,'npc','revealed','级联角色') data",
        [campaignId],
      ),
    );
    await db.query("delete from public.campaigns where id=$1", [campaignId]);
    const afterCascade = await db.query(
      "select * from public.room_delete_signals where campaign_id=$1",
      [campaignId],
    );
    assert.equal(afterCascade.rows.length, 0);
  } finally {
    await db.close();
  }
});

test("物理战术地图双层隔离、迷雾脱敏、行级并发、存储策略、可见性门控与旧数据幂等导入", async () => {
  const { db, uuid, user, anon, first } = await createMigratedDb();
  try {
    await db.exec("update private.runtime set business_writes=true");
    const profileIds = {};
    for (const actorNum of [1, 2, 3, 4]) {
      await db.query("insert into auth.users(id,email) values($1,$2)", [
        uuid(actorNum),
        `tmap${actorNum}@gm.local`,
      ]);
      await user(actorNum, () => db.query("select public.ensure_actor()"));
      profileIds[actorNum] = (
        await first("select id from public.profiles where auth_user_id=$1", [
          uuid(actorNum),
        ])
      ).id;
    }

    await user(1, () => db.query("select public.request_gm_access()"));
    await db.query(
      "update public.gm_access set status='approved' where user_id=$1",
      [profileIds[1]],
    );
    const campaignId = (
      await user(1, () =>
        first("select (public.create_campaign('战术地图测试房','GM','主持人')).id id"),
      )
    ).id;

    // User 2 = player, User 3 = observer, User 4 = non-member outsider
    await db.query(
      "insert into public.campaign_members(campaign_id,user_id,role,character_name,job_title) values($1,$2,'player','PL-A','调查员'),($1,$3,'observer','OBS-A','观战')",
      [campaignId, profileIds[2], profileIds[3]],
    );

    // Verify move_tactical_token does NOT lock campaigns (single-row lock only)
    const moveDef = (
      await first(
        "select pg_get_functiondef('public.move_tactical_token(uuid, real, real, int)'::regprocedure) def",
      )
    ).def;
    assert.equal(moveDef.includes("lock_campaign"), false);
    assert.equal(/for update/i.test(moveDef), true);

    // 1. Create a locked scene first (isUnlocked = false)
    const lockedSceneRes = (
      await user(1, () =>
        first("select public.create_tactical_map_scene($1,$2::jsonb) data", [
          campaignId,
          JSON.stringify({
            title: "密室草稿",
            subtitle: "仅 GM 可见",
            folder: "草稿",
            width: 1000,
            height: 800,
            isUnlocked: false,
          }),
        ]),
      )
    ).data;
    const lockedSceneId = lockedSceneRes.scene.id;

    // PL cannot list or open locked scene
    const plScenesBefore = (
      await user(2, () =>
        first("select public.list_tactical_map_scenes($1,false) data", [
          campaignId,
        ]),
      )
    ).data;
    assert.equal(plScenesBefore.length, 0);
    await assert.rejects(
      user(2, () =>
        first("select public.get_tactical_map_scene($1,false) data", [
          lockedSceneId,
        ]),
      ),
      /SCENE_LOCKED/,
    );

    // Editing a locked scene must NOT bump body_rev or tokens_rev
    const syncBeforeLockedEdit = await user(1, () =>
      first(
        "select catalog_rev, body_rev, tokens_rev from public.tactical_map_sync where campaign_id=$1",
        [campaignId],
      ),
    );
    await user(1, () =>
      first("select public.save_tactical_map_body($1,$2,$3::jsonb) data", [
        lockedSceneId,
        1,
        JSON.stringify({
          fogEnabled: false,
          fogShapes: [],
          drawings: [],
          pins: [
            {
              id: uuid(301),
              kind: "pin",
              layer: "NOTE",
              label: "草稿地标",
              color: "#e6a838",
              x: 120,
              y: 120,
              hidden: false,
            },
          ],
        }),
      ]),
    );
    await user(1, () =>
      first("select public.upsert_tactical_token($1,$2::jsonb) data", [
        lockedSceneId,
        JSON.stringify({
          id: uuid(302),
          label: "密室棋子",
          faction: "player",
          color: "#2b7a9b",
          size: 1,
          x: 100,
          y: 100,
          ownerUserId: profileIds[2],
          hidden: false,
          locked: false,
        }),
      ]),
    );
    const syncAfterLockedEdit = await user(1, () =>
      first(
        "select catalog_rev, body_rev, tokens_rev from public.tactical_map_sync where campaign_id=$1",
        [campaignId],
      ),
    );
    assert.equal(syncBeforeLockedEdit, undefined);
    assert.equal(syncAfterLockedEdit, undefined);

    // PL moving their own token inside a locked scene raises SCENE_LOCKED
    await assert.rejects(
      user(2, () =>
        first("select public.move_tactical_token($1,$2,$3,$4) data", [
          uuid(302),
          150,
          150,
          1,
        ]),
      ),
      /SCENE_LOCKED/,
    );

    // 2. Storage policies on campaign-maps
    const lockedPlayerPath = `${campaignId}/map-${lockedSceneId}/player-${uuid(401)}.webp`;
    const lockedGmPath = `${campaignId}/map-${lockedSceneId}/gm-${uuid(402)}.webp`;

    // Malformed path / wrong extension / non-existent scene / PL insert rejected
    await assert.rejects(
      user(1, () =>
        db.query(
          "insert into storage.objects(bucket_id,name,owner_id) values('campaign-maps',$1,$2)",
          [`${campaignId}/map-${lockedSceneId}/player-${uuid(403)}.png`, uuid(1)],
        ),
      ),
    );
    await assert.rejects(
      user(1, () =>
        db.query(
          "insert into storage.objects(bucket_id,name,owner_id) values('campaign-maps',$1,$2)",
          [`${campaignId}/map-${uuid(999)}/player-${uuid(403)}.webp`, uuid(1)],
        ),
      ),
    );
    await assert.rejects(
      user(2, () =>
        db.query(
          "insert into storage.objects(bucket_id,name,owner_id) values('campaign-maps',$1,$2)",
          [lockedPlayerPath, uuid(2)],
        ),
      ),
    );

    // GM inserts player & gm images for locked scene
    await user(1, () =>
      db.query(
        "insert into storage.objects(bucket_id,name,owner_id) values('campaign-maps',$1,$2)",
        [lockedPlayerPath, uuid(1)],
      ),
    );
    await user(1, () =>
      db.query(
        "insert into storage.objects(bucket_id,name,owner_id) values('campaign-maps',$1,$2)",
        [lockedGmPath, uuid(1)],
      ),
    );

    // Locked scene: PL sees 0, anon sees 0, outsider sees 0, GM sees 2
    assert.equal(
      (
        await user(2, () =>
          first(
            "select count(*)::int c from storage.objects where bucket_id='campaign-maps'",
          ),
        )
      ).c,
      0,
    );
    assert.equal(
      (
        await anon(() =>
          first(
            "select count(*)::int c from storage.objects where bucket_id='campaign-maps'",
          ),
        )
      ).c,
      0,
    );
    assert.equal(
      (
        await user(4, () =>
          first(
            "select count(*)::int c from storage.objects where bucket_id='campaign-maps'",
          ),
        )
      ).c,
      0,
    );
    assert.equal(
      (
        await user(1, () =>
          first(
            "select count(*)::int c from storage.objects where bucket_id='campaign-maps'",
          ),
        )
      ).c,
      2,
    );

    // 3. Create an unlocked tactical scene with fog + sequential reveal/cover + redaction
    const sceneRes = (
      await user(1, () =>
        first("select public.create_tactical_map_scene($1,$2::jsonb) data", [
          campaignId,
          JSON.stringify({
            title: "雾港仓库",
            subtitle: "1000×800",
            folder: "主线",
            width: 1000,
            height: 800,
            isUnlocked: true,
          }),
        ]),
      )
    ).data;
    const sceneId = sceneRes.scene.id;
    const playerImgPath = `${campaignId}/map-${sceneId}/player-${uuid(410)}.webp`;
    const gmImgPath = `${campaignId}/map-${sceneId}/gm-${uuid(411)}.webp`;
    const gmImgPath2 = `${campaignId}/map-${sceneId}/gm-${uuid(412)}.webp`;

    await user(1, () =>
      db.query(
        "insert into storage.objects(bucket_id,name,owner_id) values('campaign-maps',$1,$2),('campaign-maps',$3,$2)",
        [playerImgPath, uuid(1), gmImgPath],
      ),
    );
    // Unlocked scene: PL sees ONLY player-*.webp, NEVER gm-*.webp
    const plVisibleObjects = await user(2, () =>
      db.query(
        "select name from storage.objects where bucket_id='campaign-maps' order by name",
      ),
    );
    assert.deepEqual(
      plVisibleObjects.rows.map((r) => r.name),
      [playerImgPath],
    );

    // Bind player image via update_tactical_map_scene
    await user(1, () =>
      first("select public.update_tactical_map_scene($1,$2::jsonb) data", [
        sceneId,
        JSON.stringify({ playerImagePath: playerImgPath }),
      ]),
    );

    // Save body: fog reveals (0,0)-(500,500), then covers (200,200)-(350,350)
    const fogShapes = [
      {
        id: uuid(501),
        mode: "reveal",
        shape: "rect",
        points: [
          { x: 0, y: 0 },
          { x: 500, y: 500 },
        ],
      },
      {
        id: uuid(502),
        mode: "cover",
        shape: "rect",
        points: [
          { x: 200, y: 200 },
          { x: 350, y: 350 },
        ],
      },
    ];
    const basePins = [
      {
        id: uuid(510),
        kind: "pin",
        layer: "NOTE",
        label: "公开灯塔",
        color: "#e6a838",
        x: 100,
        y: 100,
        hidden: false,
      },
      {
        id: uuid(511),
        kind: "pin",
        layer: "NOTE",
        label: "隐藏陷阱",
        color: "#e04f44",
        x: 120,
        y: 120,
        hidden: true,
      },
      {
        id: uuid(512),
        kind: "pin",
        layer: "NOTE",
        label: "重遮区域钉",
        color: "#3585c4",
        x: 250,
        y: 250,
        hidden: false,
      },
      {
        id: uuid(513),
        kind: "pin",
        layer: "NOTE",
        label: "迷雾深处钉",
        color: "#3585c4",
        x: 800,
        y: 650,
        hidden: false,
      },
    ];
    const baseDrawings = [
      {
        id: uuid(520),
        kind: "drawing",
        layer: "DRAWING",
        tool: "rect",
        color: "#2e9c74",
        strokeWidth: 3,
        x: 80,
        y: 80,
        w: 60,
        h: 60,
        hidden: false,
      },
      {
        id: uuid(521),
        kind: "drawing",
        layer: "DRAWING",
        tool: "rect",
        color: "#e04f44",
        strokeWidth: 3,
        x: 80,
        y: 80,
        w: 60,
        h: 60,
        hidden: true,
      },
      {
        id: uuid(522),
        kind: "drawing",
        layer: "DRAWING",
        tool: "rect",
        color: "#8e5fd1",
        strokeWidth: 3,
        x: 700,
        y: 600,
        w: 80,
        h: 80,
        hidden: false,
      },
    ];

    const bodySave1 = (
      await user(1, () =>
        first("select public.save_tactical_map_body($1,$2,$3::jsonb) data", [
          sceneId,
          1,
          JSON.stringify({
            gmImagePath: gmImgPath,
            fogEnabled: true,
            fogShapes,
            pins: basePins,
            drawings: baseDrawings,
          }),
        ]),
      )
    ).data;
    assert.equal(bodySave1.bodyRevision, 2);

    // Visibility-gated body_rev: changing ONLY gmImagePath or hidden/fog-hidden pins must NOT bump body_rev
    const syncAfterBody1 = await user(1, () =>
      first(
        "select body_rev, tokens_rev, catalog_rev from public.tactical_map_sync where campaign_id=$1",
        [campaignId],
      ),
    );
    const bodySave2 = (
      await user(1, () =>
        first("select public.save_tactical_map_body($1,$2,$3::jsonb) data", [
          sceneId,
          2,
          JSON.stringify({
            gmImagePath: gmImgPath2,
            fogEnabled: true,
            fogShapes,
            pins: [
              ...basePins,
              {
                id: uuid(514),
                kind: "pin",
                layer: "NOTE",
                label: "新增密钉",
                color: "#e04f44",
                x: 90,
                y: 90,
                hidden: true,
              },
              {
                id: uuid(515),
                kind: "pin",
                layer: "NOTE",
                label: "新增雾中钉",
                color: "#3585c4",
                x: 850,
                y: 700,
                hidden: false,
              },
            ],
            drawings: baseDrawings,
          }),
        ]),
      )
    ).data;
    assert.equal(bodySave2.bodyRevision, 3);
    assert.deepEqual(bodySave2.supersededPaths, [gmImgPath]);
    const syncAfterGmOnlyBody = await user(1, () =>
      first(
        "select body_rev from public.tactical_map_sync where campaign_id=$1",
        [campaignId],
      ),
    );
    assert.equal(syncAfterGmOnlyBody.body_rev, syncAfterBody1.body_rev);

    // Stale bodyRevision raises MAP_BODY_CONFLICT
    await assert.rejects(
      user(1, () =>
        first("select public.save_tactical_map_body($1,$2,$3::jsonb) data", [
          sceneId,
          2,
          JSON.stringify({
            gmImagePath: gmImgPath2,
            fogEnabled: true,
            fogShapes,
            pins: basePins,
            drawings: baseDrawings,
          }),
        ]),
      ),
      /MAP_BODY_CONFLICT/,
    );

    // Upsert tokens:
    // tokOwn (revealed, owned by PL-A)
    // tokLocked (revealed, owned by PL-A, locked=true)
    // tokEnemy (revealed, unowned)
    // tokHidden (revealed, hidden=true)
    // tokInFog (owned by PL-A, inside re-covered fog at 250,250)
    const tokOwnId = uuid(601);
    const tokLockedId = uuid(602);
    const tokEnemyId = uuid(603);
    const tokHiddenId = uuid(604);
    const tokInFogId = uuid(605);

    for (const tok of [
      {
        id: tokOwnId,
        label: "调查员",
        faction: "player",
        color: "#2b7a9b",
        size: 1,
        x: 100,
        y: 100,
        ownerUserId: profileIds[2],
        hidden: false,
        locked: false,
      },
      {
        id: tokLockedId,
        label: "锁定雕像",
        faction: "player",
        color: "#2b7a9b",
        size: 1,
        x: 140,
        y: 140,
        ownerUserId: profileIds[2],
        hidden: false,
        locked: true,
      },
      {
        id: tokEnemyId,
        label: "守卫",
        faction: "enemy",
        color: "#c0392b",
        size: 1,
        x: 160,
        y: 120,
        ownerUserId: null,
        hidden: false,
        locked: false,
      },
    ]) {
      await user(1, () =>
        first("select public.upsert_tactical_token($1,$2::jsonb) data", [
          sceneId,
          JSON.stringify(tok),
        ]),
      );
    }

    const syncBeforeHiddenTokens = await user(1, () =>
      first(
        "select tokens_rev from public.tactical_map_sync where campaign_id=$1",
        [campaignId],
      ),
    );
    for (const tok of [
      {
        id: tokHiddenId,
        label: "隐藏伏兵",
        faction: "enemy",
        color: "#c0392b",
        size: 1,
        x: 110,
        y: 110,
        ownerUserId: null,
        hidden: true,
        locked: false,
      },
      {
        id: tokInFogId,
        label: "雾中调查员",
        faction: "player",
        color: "#2b7a9b",
        size: 1,
        x: 250,
        y: 250,
        ownerUserId: profileIds[2],
        hidden: false,
        locked: false,
      },
    ]) {
      await user(1, () =>
        first("select public.upsert_tactical_token($1,$2::jsonb) data", [
          sceneId,
          JSON.stringify(tok),
        ]),
      );
    }
    // Upserting hidden and fog-covered tokens must NOT bump tokens_rev!
    const syncAfterHiddenTokens = await user(1, () =>
      first(
        "select tokens_rev from public.tactical_map_sync where campaign_id=$1",
        [campaignId],
      ),
    );
    assert.equal(
      syncAfterHiddenTokens.tokens_rev,
      syncBeforeHiddenTokens.tokens_rev,
    );

    // Check redaction for PL & GM(p_as_player=true) vs GM(p_as_player=false)
    const plDetail = (
      await user(2, () =>
        first("select public.get_tactical_map_scene($1,false) data", [sceneId]),
      )
    ).data;
    const gmPreviewDetail = (
      await user(1, () =>
        first("select public.get_tactical_map_scene($1,true) data", [sceneId]),
      )
    ).data;
    const gmFullDetail = (
      await user(1, () =>
        first("select public.get_tactical_map_scene($1,false) data", [sceneId]),
      )
    ).data;

    assert.equal(plDetail.body.gmImagePath, null);
    assert.equal(gmPreviewDetail.body.gmImagePath, null);
    assert.equal(gmFullDetail.body.gmImagePath, gmImgPath2);
    assert.deepEqual(
      plDetail.body.pins.map((p) => p.id),
      [uuid(510)],
    );
    assert.deepEqual(
      plDetail.body.drawings.map((d) => d.id),
      [uuid(520)],
    );
    assert.deepEqual(
      plDetail.tokens.map((t) => t.id).sort(),
      [tokOwnId, tokLockedId, tokEnemyId].sort(),
    );
    assert.deepEqual(gmPreviewDetail.tokens, plDetail.tokens);
    assert.equal(gmFullDetail.tokens.length, 5);

    // list_tactical_map_tokens applies identical redaction
    const plTokensOnly = (
      await user(2, () =>
        first("select public.list_tactical_map_tokens($1,false) data", [
          sceneId,
        ]),
      )
    ).data;
    assert.deepEqual(
      plTokensOnly.map((t) => t.id).sort(),
      [tokOwnId, tokLockedId, tokEnemyId].sort(),
    );

    // 4. move_tactical_token security, fog, bounds & optimistic concurrency
    await assert.rejects(
      user(2, () =>
        first("select public.move_tactical_token($1,$2,$3,$4) data", [
          tokEnemyId,
          170,
          130,
          1,
        ]),
      ),
      /TOKEN_NOT_OWNED/,
    );
    await assert.rejects(
      user(2, () =>
        first("select public.move_tactical_token($1,$2,$3,$4) data", [
          tokLockedId,
          150,
          150,
          1,
        ]),
      ),
      /TOKEN_NOT_OWNED/,
    );
    await assert.rejects(
      user(3, () =>
        first("select public.move_tactical_token($1,$2,$3,$4) data", [
          tokOwnId,
          130,
          130,
          1,
        ]),
      ),
      /TOKEN_NOT_OWNED/,
    );
    await assert.rejects(
      user(2, () =>
        first("select public.move_tactical_token($1,$2,$3,$4) data", [
          tokOwnId,
          1200,
          100,
          1,
        ]),
      ),
      /OUT_OF_BOUNDS/,
    );
    // Destination inside re-covered fog -> FOG_BLOCKED
    await assert.rejects(
      user(2, () =>
        first("select public.move_tactical_token($1,$2,$3,$4) data", [
          tokOwnId,
          250,
          250,
          1,
        ]),
      ),
      /FOG_BLOCKED/,
    );
    // Start point inside re-covered fog -> FOG_BLOCKED
    await assert.rejects(
      user(2, () =>
        first("select public.move_tactical_token($1,$2,$3,$4) data", [
          tokInFogId,
          100,
          100,
          1,
        ]),
      ),
      /FOG_BLOCKED/,
    );
    // Stale expectedRevision -> TOKEN_CONFLICT
    await assert.rejects(
      user(2, () =>
        first("select public.move_tactical_token($1,$2,$3,$4) data", [
          tokOwnId,
          150,
          150,
          99,
        ]),
      ),
      /TOKEN_CONFLICT/,
    );

    // Valid PL move inside revealed fog succeeds & increments revision + tokens_rev
    const moved = (
      await user(2, () =>
        first("select public.move_tactical_token($1,$2,$3,$4) data", [
          tokOwnId,
          180,
          190,
          1,
        ]),
      )
    ).data;
    assert.equal(moved.token.x, 180);
    assert.equal(moved.token.y, 190);
    assert.equal(moved.token.revision, 2);
    const syncAfterMove = await user(1, () =>
      first(
        "select tokens_rev from public.tactical_map_sync where campaign_id=$1",
        [campaignId],
      ),
    );
    assert.equal(
      syncAfterMove.tokens_rev,
      syncAfterHiddenTokens.tokens_rev + 1,
    );

    // 5. Storage quota: 30 objects per campaign max (we already inserted 4 -> add 26 more -> 31st fails)
    for (let i = 0; i < 26; i++) {
      await user(1, () =>
        db.query(
          "insert into storage.objects(bucket_id,name,owner_id) values('campaign-maps',$1,$2)",
          [`${campaignId}/map-${sceneId}/player-${uuid(700 + i)}.webp`, uuid(1)],
        ),
      );
    }
    await assert.rejects(
      user(1, () =>
        db.query(
          "insert into storage.objects(bucket_id,name,owner_id) values('campaign-maps',$1,$2)",
          [`${campaignId}/map-${sceneId}/player-${uuid(799)}.webp`, uuid(1)],
        ),
      ),
    );

    // 6. Deleting the LAST unlocked scene still increments catalog_rev
    const catalogRevBeforeDelete = (
      await user(1, () =>
        first(
          "select catalog_rev from public.tactical_map_sync where campaign_id=$1",
          [campaignId],
        ),
      )
    ).catalog_rev;
    const delRes = (
      await user(1, () =>
        first("select public.delete_tactical_map_scene($1) data", [sceneId]),
      )
    ).data;
    assert.deepEqual(delRes.supersededPaths.sort(), [gmImgPath2, playerImgPath].sort());
    const catalogRevAfterDelete = (
      await user(2, () =>
        first(
          "select catalog_rev from public.tactical_map_sync where campaign_id=$1",
          [campaignId],
        ),
      )
    ).catalog_rev;
    assert.equal(catalogRevAfterDelete, catalogRevBeforeDelete + 1);

    // Non-member cannot read tactical_map_sync; anon denied
    const outsiderSync = await user(4, () =>
      db.query(
        "select * from public.tactical_map_sync where campaign_id=$1",
        [campaignId],
      ),
    );
    assert.equal(outsiderSync.rows.length, 0);
    await assert.rejects(
      anon(() =>
        db.query(
          "select * from public.tactical_map_sync where campaign_id=$1",
          [campaignId],
        ),
      ),
      /permission denied/,
    );

    // 7. import_legacy_tactical_maps idempotency + atomic Pin targetMapId rewrite + non-UUID noteId strip
    const validNoteUuid = uuid(850);
    const legacyPayload = {
      scenes: [
        {
          legacyClientId: "legacy-overworld",
          title: "港城总览",
          subtitle: "历史地图",
          folder: "旧档",
          width: 1200,
          height: 900,
          isUnlocked: true,
          fogEnabled: false,
          fogShapes: [],
          drawings: [],
          pins: [
            {
              id: "old-pin-1",
              kind: "pin",
              layer: "NOTE",
              label: "进入地牢",
              color: "#e6a838",
              x: 400,
              y: 300,
              targetMapId: "legacy-dungeon",
              noteId: "legacy-not-a-uuid",
            },
          ],
          tokens: [],
        },
        {
          legacyClientId: "legacy-dungeon",
          title: "地下密道",
          subtitle: "历史地图",
          folder: "旧档",
          width: 900,
          height: 700,
          isUnlocked: true,
          fogEnabled: false,
          fogShapes: [],
          drawings: [],
          pins: [
            {
              id: "old-pin-2",
              kind: "pin",
              layer: "NOTE",
              label: "线索关联",
              color: "#2e9c74",
              x: 200,
              y: 200,
              noteId: validNoteUuid,
            },
          ],
          tokens: [],
        },
      ],
    };
    const import1 = (
      await user(1, () =>
        first("select public.import_legacy_tactical_maps($1,$2::jsonb) data", [
          campaignId,
          JSON.stringify(legacyPayload),
        ]),
      )
    ).data;
    assert.equal(import1.importedCount, 2);
    assert.equal(import1.skippedCount, 0);
    const overworldId = import1.idMap["legacy-overworld"];
    const dungeonId = import1.idMap["legacy-dungeon"];
    assert.ok(overworldId && dungeonId && overworldId !== dungeonId);

    const overworldDetail = (
      await user(1, () =>
        first("select public.get_tactical_map_scene($1,false) data", [
          overworldId,
        ]),
      )
    ).data;
    assert.equal(overworldDetail.body.pins.length, 1);
    assert.equal(overworldDetail.body.pins[0].targetMapId, dungeonId);
    assert.equal(overworldDetail.body.pins[0].noteId ?? null, null);

    const dungeonDetail = (
      await user(1, () =>
        first("select public.get_tactical_map_scene($1,false) data", [
          dungeonId,
        ]),
      )
    ).data;
    assert.equal(dungeonDetail.body.pins[0].noteId, validNoteUuid);

    // Repeat import is strictly idempotent
    const import2 = (
      await user(1, () =>
        first("select public.import_legacy_tactical_maps($1,$2::jsonb) data", [
          campaignId,
          JSON.stringify(legacyPayload),
        ]),
      )
    ).data;
    assert.equal(import2.importedCount, 0);
    assert.equal(import2.skippedCount, 2);
    assert.equal(import2.idMap["legacy-overworld"], overworldId);
    assert.equal(import2.idMap["legacy-dungeon"], dungeonId);
  } finally {
    await db.close();
  }
});
