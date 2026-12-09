import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeCameraBasis,
  ensureCCW,
  pointInRing2D,
  projectBoundsToScreen,
  projectWorldToScreen,
  signedArea2D,
  sortVolumesTopological,
  unprojectScreenToPlane,
} from "../src/features/map/dioramaProjection.ts";
import { DIORAMA_MAP_SCENES } from "../src/features/map/dioramaPresets.ts";

test("diorama projection and plane unprojection round-trip accurately", () => {
  const basis = computeCameraBasis(
    { yaw: 44, pitch: 36, zoom: 1.2, targetX: -6, targetY: 8, targetZ: 4 },
    1280,
    800,
    200,
  );
  const worldPoints = [
    { x: 0, y: 0, z: 0 },
    { x: -45, y: 32, z: 2.2 },
    { x: 60, y: -28, z: 7.2 },
  ];
  for (const pt of worldPoints) {
    const screen = projectWorldToScreen(basis, pt.x, pt.y, pt.z);
    const recovered = unprojectScreenToPlane(basis, screen.x, screen.y, pt.z);
    assert.ok(Math.abs(recovered.x - pt.x) < 1e-4);
    assert.ok(Math.abs(recovered.y - pt.y) < 1e-4);
  }
});

test("diorama polygon utilities enforce CCW orientation and point hit-testing", () => {
  const cwSquare = [
    { x: 0, y: 0 },
    { x: 0, y: 10 },
    { x: 10, y: 10 },
    { x: 10, y: 0 },
  ];
  assert.ok(signedArea2D(cwSquare) < 0);
  const ccwSquare = ensureCCW(cwSquare);
  assert.ok(signedArea2D(ccwSquare) > 0);
  assert.equal(pointInRing2D(5, 5, ccwSquare), true);
  assert.equal(pointInRing2D(15, 5, ccwSquare), false);
});

test("built-in diorama presets include complete seasons, cameras, and tabletop items", () => {
  assert.equal(DIORAMA_MAP_SCENES.length, 2);
  for (const scene of DIORAMA_MAP_SCENES) {
    assert.equal(scene.renderMode, "diorama");
    assert.ok(scene.diorama);
    assert.ok(scene.diorama.buildings.length >= 35);
    assert.ok(scene.diorama.seasons.length >= 4);
    assert.ok(scene.diorama.cameras.length >= 3);
    assert.ok(scene.items.some((item) => item.kind === "token"));
    assert.ok(scene.items.some((item) => item.kind === "pin"));
  }
});

test("topological volume sort orders overlapping dense row buildings back-to-front", () => {
  const basis = computeCameraBasis(
    { yaw: 45, pitch: 35, zoom: 1.1, targetX: 0, targetY: 0, targetZ: 4 },
    1280,
    800,
    200,
  );
  const backBox = { minX: -20, maxX: 0, minY: -20, maxY: 0, minZ: 0, maxZ: 20 };
  const frontBox = { minX: 2, maxX: 16, minY: 2, maxY: 16, minZ: 0, maxZ: 14 };
  const volumes = [
    {
      id: "front",
      depth: projectWorldToScreen(basis, 9, 9, 7).depth,
      bounds: frontBox,
      screen: projectBoundsToScreen(basis, frontBox),
    },
    {
      id: "back",
      depth: projectWorldToScreen(basis, -10, -10, 10).depth,
      bounds: backBox,
      screen: projectBoundsToScreen(basis, backBox),
    },
  ];
  const ordered = sortVolumesTopological(volumes, basis);
  assert.equal(ordered[0].id, "back");
  assert.equal(ordered[1].id, "front");
});
