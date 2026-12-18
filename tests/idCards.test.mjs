import test from "node:test";
import assert from "node:assert/strict";
import {
  getIdCardIdentity,
  visibleIdCards,
  ID_CARD_KINDS,
} from "../src/features/sheets/domain/idCard.ts";

function sheet(overrides = {}) {
  return {
    id: "abcd-1234-5678-9012",
    kind: "pc",
    name: "林探员",
    visibility: "revealed",
    portraitUrl: "public.png",
    coreData: { intro: "公开介绍", subtitle: "侦探" },
    modules: {
      generic_attributes: {
        items: {
          mind: { name: "思维", value: 3, max: 5, sortOrder: 1 },
          body: { name: "体能", value: 2, sortOrder: 0 },
        },
      },
    },
    secretOverlay: {
      secretPortraitUrl: "private.png",
      secretCore: { name: "隐秘身份", intro: "秘密介绍", gmNotes: "GM 注释" },
      secretModules: {
        generic_attributes: {
          items: {
            danger: { name: "威胁", value: 7 },
          },
        },
      },
    },
    ...overrides,
  };
}

test("公开 PVC 卡仅使用公开字段，属性排序并保留上限", () => {
  const card = getIdCardIdentity(sheet());
  assert.equal(card.name, "林探员");
  assert.equal(card.portraitUrl, "public.png");
  assert.equal(card.intro, "公开介绍");
  assert.match(card.serial, /^[0-9A-F]{8}$/);
  assert.equal(card.serial, getIdCardIdentity(sheet()).serial);
  assert.notEqual(
    getIdCardIdentity(sheet({ id: "demo-pc-local-demo" })).serial,
    getIdCardIdentity(sheet({ id: "demo-npc-local-demo" })).serial,
  );
  assert.deepEqual(
    card.attributes.map((item) => [item.name, item.value, item.max]),
    [
      ["体能", 2, null],
      ["思维", 3, 5],
    ],
  );
  assert.equal(JSON.stringify(card).includes("秘密"), false);
  assert.equal("gmNotes" in card, false);
});

test("GM 私密 PVC 卡使用私密身份、立绘、属性，不把私密注释印在卡面", () => {
  const card = getIdCardIdentity(
    sheet({ visibility: "gm_only", kind: "danger" }),
  );
  assert.equal(card.name, "隐秘身份");
  assert.equal(card.portraitUrl, "private.png");
  assert.equal(card.intro, "秘密介绍");
  assert.equal(card.code, "RISK");
  assert.deepEqual(
    card.attributes.map((item) => item.name),
    ["威胁"],
  );
  assert.equal("gmNotes" in card, false);
});

test("PL 与观察者的归档盒排除私密卡，GM 保留全队证件", () => {
  const cards = [
    sheet(),
    sheet({ id: "secret", visibility: "gm_only" }),
    sheet({ id: "team", kind: "crew" }),
  ];
  assert.equal(visibleIdCards(cards, "gm").length, 3);
  for (const role of ["player", "observer"]) {
    assert.deepEqual(
      visibleIdCards(cards, role).map((item) => item.id),
      [cards[0].id, "team"],
    );
  }
  assert.equal(cards.length, 3);
});

test("证件适配四类通用卡，兼容无属性及损坏属性数据", () => {
  assert.deepEqual(Object.keys(ID_CARD_KINDS).sort(), [
    "crew",
    "danger",
    "npc",
    "pc",
  ]);
  for (const generic of [
    null,
    [],
    "bad",
    { items: [] },
    { items: { bad: null, missing: {}, nan: { name: "坏值", value: NaN } } },
  ]) {
    assert.deepEqual(
      getIdCardIdentity(sheet({ modules: { generic_attributes: generic } }))
        .attributes,
      [],
    );
  }
  assert.deepEqual(
    getIdCardIdentity(sheet({ visibility: "gm_only", secretOverlay: null }))
      .attributes,
    [],
  );
});

test("支持安全的内置立绘兜底与自定义 XID 编号，且不覆盖已上传立绘", () => {
  const builtinCard = getIdCardIdentity(
    sheet({
      portraitUrl: null,
      coreData: {
        intro: "驱魔人档案",
        xid: "x-6767",
        builtinPortraitUrl: "/portraits/van-helsing.webp",
      },
    }),
  );
  assert.equal(builtinCard.portraitUrl, "/portraits/van-helsing.webp");
  assert.equal(builtinCard.serial, "X-6767");

  const legacyBuiltinCard = getIdCardIdentity(
    sheet({
      portraitUrl: null,
      coreData: {
        intro: "旧版范海辛立绘自动迁移透明切片",
        builtinPortraitUrl: "/portraits/van-helsing.jpg",
      },
    }),
  );
  assert.equal(legacyBuiltinCard.portraitUrl, "/portraits/van-helsing.webp");

  const uploadedCard = getIdCardIdentity(
    sheet({
      portraitUrl: "blob:uploaded-portrait",
      coreData: {
        intro: "已上传新立绘",
        builtinPortraitUrl: "/portraits/van-helsing.webp",
      },
    }),
  );
  assert.equal(uploadedCard.portraitUrl, "blob:uploaded-portrait");

  const rejectedCard = getIdCardIdentity(
    sheet({
      portraitUrl: null,
      coreData: {
        intro: "非法路径与编号",
        xid: "BAD SERIAL WITH SPACES!!",
        builtinPortraitUrl: "https://example.com/evil.jpg",
      },
    }),
  );
  assert.equal(rejectedCard.portraitUrl, null);
  assert.match(rejectedCard.serial, /^[0-9A-F]{8}$/);

  const traversalCard = getIdCardIdentity(
    sheet({
      portraitUrl: null,
      coreData: {
        intro: "路径穿越",
        builtinPortraitUrl: "/portraits/../etc/passwd.jpg",
      },
    }),
  );
  assert.equal(traversalCard.portraitUrl, null);
});
