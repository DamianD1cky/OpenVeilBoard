import test from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "../src/engine/math.js";
import { RopeLinkLayer } from "../src/scene/RopeLinkLayer.js";

function createFixture() {
  const notes = [{ id: "first" }, { id: "middle" }, { id: "last" }];
  const cards = new Map(
    notes.map((note, index) => [
      note.id,
      {
        anchor: () => new Vector3(index, 0, 0),
      },
    ]),
  );
  let stops = 0;
  const rope = new RopeLinkLayer(
    {
      app: { onFrame: () => () => stops++ },
    },
    { cards },
  );
  const edges = [
    {
      id: "first-edge",
      fromNoteId: "first",
      toNoteId: "middle",
      style: "rope",
    },
    {
      id: "second-edge",
      fromNoteId: "middle",
      toNoteId: "last",
      style: "rope",
    },
  ];
  return { rope, notes, edges, stops: () => stops };
}

test("绳索层销毁后重复销毁、迟到的场景同步均不重复释放或重建资源", () => {
  const { rope, notes, edges, stops } = createFixture();
  rope.sync(notes, edges);
  let disposals = 0;
  rope.links
    .get(edges[0].id)
    .mesh.material.addEventListener("dispose", () => disposals++);
  rope.dispose();
  assert.equal(rope.links.size, 0);
  assert.doesNotThrow(() => rope.dispose());
  assert.doesNotThrow(() => rope.sync([], []));
  rope.sync(notes, edges);
  rope.beginPreview(notes[0].id);
  assert.equal(rope.links.size, 0);
  assert.equal(rope.stringMaterials.size, 0);
  assert.equal(rope.active.size, 0);
  assert.equal(rope.byNote.size, 0);
  assert.equal(rope.preview ?? null, null);
  assert.equal(disposals, 1);
  assert.equal(stops(), 1);
});

test("单根绳索重复销毁不会提前释放其他绳索共享的材质", () => {
  const { rope, notes, edges } = createFixture();
  rope.sync(notes, edges);
  const first = rope.links.get(edges[0].id);
  const second = rope.links.get(edges[1].id);
  let materialDisposals = 0;
  let geometryDisposals = 0;
  first.mesh.material.addEventListener("dispose", () => materialDisposals++);
  first.mesh.geometry.addEventListener("dispose", () => geometryDisposals++);
  rope.destroy(first);
  rope.destroy(first);
  assert.equal(rope.links.size, 1);
  assert.equal(rope.stringMaterials.get(second.materialKey).users, 1);
  assert.equal(materialDisposals, 0);
  assert.equal(geometryDisposals, 1);
  rope.dispose();
  assert.equal(materialDisposals, 1);
  assert.equal(rope.stringMaterials.size, 0);
});

test("同编号绳索重建后，旧引用的迟到销毁不能移除新绳索", () => {
  const { rope, notes, edges } = createFixture();
  rope.sync(notes, [edges[0]]);
  const previous = rope.links.get(edges[0].id);
  rope.sync(notes, []);
  rope.sync(notes, [edges[0]]);
  const current = rope.links.get(edges[0].id);
  rope.destroy(previous);
  assert.equal(rope.links.get(edges[0].id), current);
  assert.equal(rope.stringMaterials.get(current.materialKey).users, 1);
  rope.dispose();
});

test("销毁混合的普通绳索、回缩绳索和预览时共享材质只释放一次", () => {
  const { rope, notes, edges } = createFixture();
  rope.sync(notes, edges);
  let disposals = 0;
  rope.links
    .get(edges[0].id)
    .mesh.material.addEventListener("dispose", () => disposals++);
  rope.snapNote("first", { ember: false });
  rope.beginPreview("last");
  assert.equal(rope.links.size, 1);
  assert.equal(rope.snapping.size, 1);
  assert.equal(rope.stringMaterials.values().next().value.users, 3);
  rope.dispose();
  assert.doesNotThrow(() => rope.dispose());
  assert.equal(rope.links.size, 0);
  assert.equal(rope.snapping.size, 0);
  assert.equal(rope.snappedEdgeIds.size, 0);
  assert.equal(rope.byNote.size, 0);
  assert.equal(rope.stats.awake, 0);
  assert.equal(rope.stringMaterials.size, 0);
  assert.equal(disposals, 1);
});
