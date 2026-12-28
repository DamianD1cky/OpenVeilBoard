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

test("上线前存储与性能迁移：索引 RLS、单次 INSERT、窄列拖拽、无损掷骰归档与四桶 GC 队列", async () => {
  const { db, uuid, user, anon, first } = await createMigratedDb();
  try {
    await db.exec("update private.runtime set business_writes=true");
    for (const n of [1, 2, 3]) {
      await db.query("insert into auth.users(id,email) values($1,$2)", [
        uuid(n),
        `${n}@perf.local`,
      ]);
      await user(n, () => db.query("select public.ensure_actor()"));
    }
    const gm = (
      await first("select id from public.profiles where auth_user_id=$1", [uuid(1)])
    ).id;
    const player = (
      await first("select id from public.profiles where auth_user_id=$1", [uuid(2)])
    ).id;

    // 1. Low-frequency create_campaign still writes event_log
    await user(1, () => db.query("select public.request_gm_access()"));
    await db.query("update public.gm_access set status='approved' where user_id=$1", [gm]);
    const roomId = (
      await user(1, () =>
        first("select (public.create_campaign('性能测试房','GM','主持人')).id id"),
      )
    ).id;
    await db.query(
      "insert into public.campaign_members(campaign_id,user_id,role,character_name,job_title) values($1,$2,'player','玩家','调查员')",
      [roomId, player],
    );
    const eventCountAfterCreate = Number(
      (await first("select count(*)::int c from public.event_log where campaign_id=$1", [roomId])).c,
    );
    assert.ok(eventCountAfterCreate >= 1, "低频建房仍应记录 event_log");

    // 2. save_veilboard_note single INSERT (surface_version = 1) & zero high-freq event_log writes
    const publicImgPath = `${roomId}/note-public.webp`;
    const secretImgPath = `${roomId}/note-secret.webp`;
    const publicNoteId = uuid(401);
    const secretNoteId = uuid(402);
    const savedPublic = (
      await user(1, () =>
        first(
          "select public.save_veilboard_note($1,$2,$3,$4) data",
          [
            roomId,
            publicNoteId,
            {
              title: "公开图片便签",
              body: "公开线索正文",
              card_style: "polaroid",
              image_path: publicImgPath,
              surface_x: 0.125,
              surface_y: -0.25,
              rotation: 3.5,
              capabilities: [],
            },
            null,
          ],
        ),
      )
    ).data;
    const savedSecret = (
      await user(1, () =>
        first(
          "select public.save_veilboard_note($1,$2,$3,$4) data",
          [
            roomId,
            secretNoteId,
            {
              title: "GM 机密便签",
              body: "仅 GM 可见的真相",
              card_style: "dossier",
              image_path: secretImgPath,
              surface_x: 0.4,
              surface_y: 0.1,
              rotation: 0,
              capabilities: [
                {
                  id: "seal",
                  type: "secret",
                  enabled: true,
                  data: { scope: "gm", users: [] },
                },
              ],
            },
            null,
          ],
        ),
      )
    ).data;

    const pubRow = await first(
      "select surface_version, surface_x, surface_y from public.notes where id=$1",
      [savedPublic.id],
    );
    assert.equal(pubRow.surface_version, 1, "新建便签应单次 INSERT 使 surface_version=1");
    const eventCountAfterNotes = Number(
      (await first("select count(*)::int c from public.event_log where campaign_id=$1", [roomId])).c,
    );
    assert.equal(
      eventCountAfterNotes,
      eventCountAfterCreate,
      "高频便签写入不应再追加 event_log 死日志",
    );

    // 3. Indexed private.veilboard_image_allowed enforces secret isolation & anon public room access
    await db.query(
      "insert into storage.objects(bucket_id, name, owner_id) values('campaign-media', $1, $3), ('campaign-media', $2, $3)",
      [publicImgPath, secretImgPath, uuid(1)],
    );
    assert.equal(
      Number((await user(2, () => first("select count(*)::int c from storage.objects where bucket_id='campaign-media' and name=$1", [publicImgPath]))).c),
      1,
    );
    assert.equal(
      Number((await user(2, () => first("select count(*)::int c from storage.objects where bucket_id='campaign-media' and name=$1", [secretImgPath]))).c),
      0,
      "玩家不可访问未揭露机密图片",
    );
    assert.equal(
      Number((await user(1, () => first("select count(*)::int c from storage.objects where bucket_id='campaign-media' and name=$1", [secretImgPath]))).c),
      1,
      "GM 可访问机密图片",
    );
    assert.equal(
      Number((await anon(() => first("select count(*)::int c from storage.objects where bucket_id='campaign-media' and name=$1", [publicImgPath]))).c),
      0,
      "未公开房间 anon 不可读图",
    );
    await user(1, () => db.query("select public.set_campaign_public($1, true)", [roomId]));
    assert.equal(
      Number((await anon(() => first("select count(*)::int c from storage.objects where bucket_id='campaign-media' and name=$1", [publicImgPath]))).c),
      1,
      "公开房间 anon 应保留只读公开图片权限",
    );
    assert.equal(
      Number((await anon(() => first("select count(*)::int c from storage.objects where bucket_id='campaign-media' and name=$1", [secretImgPath]))).c),
      0,
      "公开房间 anon 仍不可读机密图片",
    );

    // 4. Set-based get_veilboard & single-row get_veilboard_note preserve contract and secret redaction
    const boardAsPlayer = (
      await user(2, () => first("select public.get_veilboard($1) data", [roomId]))
    ).data;
    const secretAsPlayer = boardAsPlayer.notes.find((n) => n.id === savedSecret.id);
    assert.equal(secretAsPlayer.body, "");
    assert.equal(secretAsPlayer.image_path, null);

    const singleAsGm = (
      await user(1, () =>
        first("select public.get_veilboard_note($1,$2) data", [roomId, savedSecret.id]),
      )
    ).data;
    assert.equal(singleAsGm.body, "仅 GM 可见的真相");
    assert.equal(singleAsGm.image_path, secretImgPath);

    // 5. Narrow-column move_veilboard_note with 1e-9 float tolerance & conflict detection
    await assert.rejects(
      user(2, () =>
        first(
          "select public.move_veilboard_note($1,$2,$3,$4,$5,$6,$7,$8) data",
          [roomId, savedPublic.id, 0.35, -0.1, 4.0, 0.125, -0.25, 3.5],
        ),
      ),
      /NOTE_NOT_EDITABLE/,
    );
    const moved = (
      await user(1, () =>
        first(
          "select public.move_veilboard_note($1,$2,$3,$4,$5,$6,$7,$8) data",
          [roomId, savedPublic.id, 0.35, -0.1, 4.0, 0.125 + 1e-10, -0.25 - 1e-10, 3.5],
        ),
      )
    ).data;
    assert.equal(moved.surface_x, 0.35);
    assert.equal(moved.surface_y, -0.1);
    await assert.rejects(
      user(1, () =>
        first(
          "select public.move_veilboard_note($1,$2,$3,$4,$5,$6,$7,$8) data",
          [roomId, savedPublic.id, 0.5, 0.5, 0, 0.125, -0.25, 3.5],
        ),
      ),
      /CONFLICT|POSITION_CHANGED|冲突|已被修改/i,
    );

    // 6. Dice roll cold archiving (zero deleted records, ON DELETE SET NULL parent_id, dice_visible enforced)
    const oldDate = new Date(Date.now() - 45 * 24 * 3600 * 1000).toISOString();
    const parentRollId = uuid(501);
    const hotChildRollId = uuid(502);
    const secretOldRollId = uuid(503);
    await db.query(
      `insert into public.dice_rolls
         (id, campaign_id, actor_id, actor_name, notation, visibility, status, result, created_at)
       values
         ($1, $4, $5, 'Player', '1d20', 'public', 'complete', '{"total":18}'::jsonb, $6),
         ($2, $4, $5, 'Player', '1d20', 'public', 'complete', '{"total":12}'::jsonb, now()),
         ($3, $4, $7, 'GM', '1d100', 'gm', 'complete', '{"total":99}'::jsonb, $6)`,
      [parentRollId, hotChildRollId, secretOldRollId, roomId, player, oldDate, gm],
    );
    await db.query("update public.dice_rolls set parent_id=$1 where id=$2", [
      parentRollId,
      hotChildRollId,
    ]);
    const archiveSummary = (
      await first("select private.archive_old_dice_rolls(30, 100) data")
    ).data;
    assert.equal(archiveSummary.archivedRows, 2);
    const childAfterArchive = await first(
      "select parent_id from public.dice_rolls where id=$1",
      [hotChildRollId],
    );
    assert.equal(childAfterArchive.parent_id, null, "归档父掷骰时子行 parent_id 应安全置空");

    const diceStatePlayer = (
      await user(2, () => first("select public.get_dice_state($1) data", [roomId]))
    ).data;
    const playerIds = diceStatePlayer.rolls.map((r) => r.id);
    assert.ok(playerIds.includes(hotChildRollId), "热表掷骰应可见");
    assert.ok(playerIds.includes(parentRollId), "冷归档公开掷骰应对玩家透明可见");
    assert.ok(!playerIds.includes(secretOldRollId), "冷归档 GM 暗骰仍须严格隔离");

    const diceStateGm = (
      await user(1, () => first("select public.get_dice_state($1) data", [roomId]))
    ).data;
    assert.ok(
      diceStateGm.rolls.some((r) => r.id === secretOldRollId),
      "GM 可完整翻阅冷归档暗骰",
    );

    // 7. Music external_url & builtin validation
    const audioPath = `${roomId}/audio-theme.mp3`;
    const updatedMusic = (
      await user(1, () =>
        first("select public.update_campaign_music($1,$2) data", [
          roomId,
          JSON.stringify({
            activeTrackId: "ext-1",
            playing: false,
            loop: true,
            tracks: [
              { id: "up-1", name: "上传曲", sourceKind: "uploaded", path: audioPath },
              { id: "bi-1", name: "雨夜壁炉", sourceKind: "builtin", path: "builtin://rain-hearth" },
              {
                id: "ext-1",
                name: "外链氛围",
                sourceKind: "external_url",
                externalUrl: "https://cdn.example.com/ambient.mp3",
              },
            ],
          }),
        ]),
      )
    ).data;
    assert.equal(updatedMusic.tracks.length, 3);
    await assert.rejects(
      user(1, () =>
        first("select public.update_campaign_music($1,$2) data", [
          roomId,
          JSON.stringify({
            activeTrackId: "",
            playing: false,
            loop: true,
            tracks: [
              {
                id: "bad-1",
                name: "非法协议",
                sourceKind: "external_url",
                externalUrl: "javascript:alert(1)",
              },
            ],
          }),
        ]),
      ),
      /INVALID_CAMPAIGN_MUSIC|https|外链|音频/i,
    );

    // 8. Storage GC queue on note delete & campaign BEFORE DELETE cascade across 4 buckets
    await user(1, () =>
      db.query("select public.delete_veilboard_note($1,$2)", [roomId, savedPublic.id]),
    );
    const queuedAfterNoteDel = await db.query(
      "select bucket_id, object_path from private.storage_gc_queue where object_path=$1",
      [publicImgPath],
    );
    assert.equal(queuedAfterNoteDel.rows.length, 1);
    assert.equal(queuedAfterNoteDel.rows[0].bucket_id, "campaign-media");
    assert.equal(
      (await first("select private.is_storage_object_referenced('campaign-media',$1) ref", [publicImgPath])).ref,
      false,
    );
    assert.equal(
      (await first("select private.is_storage_object_referenced('campaign-media',$1) ref", [secretImgPath])).ref,
      true,
    );

    // Seed portrait & tactical map paths to verify 4-bucket BEFORE DELETE campaign cascade
    const portraitPath = `${roomId}/portrait-1.webp`;
    const mapPath = `${roomId}/map-1.webp`;
    await db.query(
      "insert into public.campaign_sheets(id, campaign_id, kind, owner_user_id, visibility, name, portrait_path) values($1,$2,'npc',null,'revealed','港口证人',$3)",
      [uuid(601), roomId, portraitPath],
    );
    await db.query(
      "insert into public.tactical_map_scenes(id, campaign_id, title, width, height, player_image_path, grid) values($1,$2,'港口战图',1024,1024,$3,'{}'::jsonb)",
      [uuid(602), roomId, mapPath],
    );
    await db.query("delete from public.campaigns where id=$1", [roomId]);

    const gcBuckets = new Set(
      (
        await db.query(
          "select bucket_id, object_path from private.storage_gc_queue where campaign_id=$1",
          [roomId],
        )
      ).rows.map((r) => `${r.bucket_id}:${r.object_path}`),
    );
    assert.ok(gcBuckets.has(`campaign-media:${secretImgPath}`));
    assert.ok(gcBuckets.has(`campaign-audio:${audioPath}`));
    assert.ok(gcBuckets.has(`campaign-portraits:${portraitPath}`));
    assert.ok(gcBuckets.has(`campaign-maps:${mapPath}`));

    // Grace period check & complete_storage_gc
    const dueTooEarly = (await first("select public.list_due_storage_gc(24, 50) data")).data;
    assert.equal(dueTooEarly.length, 0, "未满 24 小时宽限期不应被回收");
    await db.query("update private.storage_gc_queue set enqueued_at = now() - interval '25 hours'");
    const dueNow = (await first("select public.list_due_storage_gc(24, 50) data")).data;
    assert.ok(dueNow.length >= 4);
    const doneIds = dueNow.map((row) => row.id);
    const completed = (
      await first("select public.complete_storage_gc($1::bigint[], '[]'::jsonb) data", [doneIds])
    ).data;
    assert.equal(completed.removedFromQueue, doneIds.length);
  } finally {
    await db.close();
  }
});

test("全房便签缩放：GM 权限写入、边界校验与 get_veilboard 同步返回 noteScale", async () => {
  const { db, uuid, user, first } = await createMigratedDb();
  try {
    await db.exec("update private.runtime set business_writes=true");
    for (const n of [1, 2, 3]) {
      await db.query("insert into auth.users(id,email) values($1,$2)", [
        uuid(n),
        `scale-${n}@gm.local`,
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

    const room = await user(1, () =>
      first("select (public.create_campaign('缩放同步桌','GM','主持人')).id id"),
    );
    await db.query(
      "insert into public.campaign_members(campaign_id,user_id,role,character_name,job_title) values($1,$2,'player','调查员','PL'),($1,$3,'observer','记录员','旁观')",
      [room.id, player, observer],
    );

    const initialBoard = (
      await user(2, () =>
        first("select public.get_veilboard($1) data", [room.id]),
      )
    ).data;
    assert.equal(Number(initialBoard.noteScale), 1);

    await assert.rejects(
      user(2, () =>
        first("select public.set_campaign_note_scale($1, 0.62)", [room.id]),
      ),
      /CAMPAIGN_ROLE_REQUIRED/,
    );
    await assert.rejects(
      user(3, () =>
        first("select public.set_campaign_note_scale($1, 0.62)", [room.id]),
      ),
      /CAMPAIGN_ROLE_REQUIRED/,
    );
    await assert.rejects(
      user(1, () =>
        first("select public.set_campaign_note_scale($1, 0.40)", [room.id]),
      ),
      /INVALID_NOTE_SCALE/,
    );
    await assert.rejects(
      user(1, () =>
        first("select public.set_campaign_note_scale($1, 1.50)", [room.id]),
      ),
      /INVALID_NOTE_SCALE/,
    );
    await assert.rejects(
      user(1, () =>
        first("select public.set_campaign_note_scale($1, null)", [room.id]),
      ),
      /INVALID_NOTE_SCALE/,
    );

    const updated = await user(1, () =>
      first("select public.set_campaign_note_scale($1, 0.62) scale", [room.id]),
    );
    assert.equal(Number(updated.scale), 0.62);

    const syncedBoard = (
      await user(2, () =>
        first("select public.get_veilboard($1) data", [room.id]),
      )
    ).data;
    assert.equal(Number(syncedBoard.noteScale), 0.62);
    assert.equal(syncedBoard.surfaceMode, "physical");
    assert.ok(Object.hasOwn(syncedBoard, "music"));
  } finally {
    await db.close();
  }
});

test("开放建房：免人工审批建房、单账号 3 房上限、归档释放与站长豁免", async () => {
  const { db, uuid, user, first } = await createMigratedDb();
  try {
    await db.exec("update private.runtime set business_writes=true");
    for (const actorNum of [1, 2, 3]) {
      await db.query("insert into auth.users(id,email) values($1,$2)", [
        uuid(actorNum),
        `open-gm-${actorNum}@gm.local`,
      ]);
      await user(actorNum, () => db.query("select public.ensure_actor()"));
    }
    const regularProfile = (
      await first("select id from public.profiles where auth_user_id=$1", [
        uuid(1),
      ])
    ).id;
    const adminProfile = (
      await first("select id from public.profiles where auth_user_id=$1", [
        uuid(2),
      ])
    ).id;
    const revokedProfile = (
      await first("select id from public.profiles where auth_user_id=$1", [
        uuid(3),
      ])
    ).id;

    const room1 = await user(1, () =>
      first(
        "select * from public.create_campaign_with_surface('开放桌一','主持人甲','主持人','physical')",
      ),
    );
    const room2 = await user(1, () =>
      first(
        "select * from public.create_campaign_with_surface('开放桌二','主持人甲','主持人','terminal')",
      ),
    );
    const room3 = await user(1, () =>
      first("select (public.create_campaign('开放桌三','主持人甲','主持人')).id id"),
    );
    assert.ok(room1.id && room2.id && room3.id);
    assert.equal(room2.surface_mode, "terminal");

    const gmSheet = (
      await user(1, () =>
        first(
          "select public.create_campaign_sheet($1,'danger','gm_only','秘密卷宗') data",
          [room1.id],
        ),
      )
    ).data.sheet;
    assert.equal(gmSheet.visibility, "gm_only");
    const sheetList = (
      await user(1, () =>
        first("select public.get_campaign_sheets($1) data", [room1.id]),
      )
    ).data;
    assert.ok(sheetList.sheets.some((sheet) => sheet.id === gmSheet.id));

    await assert.rejects(
      user(1, () =>
        first(
          "select * from public.create_campaign_with_surface('开放桌四','主持人甲','主持人','physical')",
        ),
      ),
      /CAMPAIGN_LIMIT_REACHED/,
    );

    await user(1, () =>
      first("select (public.archive_campaign($1)).status status", [room1.id]),
    );
    const archiveRows = await user(1, () =>
      first(
        "select count(*)::int c from public.campaign_archives where campaign_id=$1",
        [room1.id],
      ),
    );
    assert.equal(archiveRows.c, 1);

    const room4 = await user(1, () =>
      first(
        "select * from public.create_campaign_with_surface('归档后新桌','主持人甲','主持人','physical')",
      ),
    );
    assert.ok(room4.id);

    await db.query("insert into private.site_admins(user_id) values($1)", [
      adminProfile,
    ]);
    for (let idx = 1; idx <= 4; idx += 1) {
      const adminRoom = await user(2, () =>
        first("select (public.create_campaign($1,'站长','主持人')).id id", [
          `站长桌-${idx}`,
        ]),
      );
      assert.ok(adminRoom.id);
    }

    await db.query(
      "insert into public.gm_access(user_id,account_name,display_name,status) values($1,'revoked','被撤权','revoked')",
      [revokedProfile],
    );
    await assert.rejects(
      user(3, () =>
        first("select (public.create_campaign('禁建桌','主持人','主持人')).id id"),
      ),
      /GM_ACCESS_REVOKED/,
    );
    assert.ok(regularProfile);
  } finally {
    await db.close();
  }
});
