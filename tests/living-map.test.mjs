import { test } from "node:test";
import assert from "node:assert/strict";
import {
  analyzeMapImageForLiving,
  exportLivingLayerJson,
  parseLivingLayerJson,
} from "../src/features/map/livingLayer.ts";

test("analyzeMapImageForLiving detects coastal water clusters and warm light highlights", () => {
  const sampleW = 40;
  const sampleH = 24;
  const rgba = new Uint8ClampedArray(sampleW * sampleH * 4);
  for (let sy = 0; sy < sampleH; sy += 1) {
    for (let sx = 0; sx < sampleW; sx += 1) {
      const idx = (sy * sampleW + sx) * 4;
      if (sx >= 26) {
        // Blue-teal sea on the right side
        rgba[idx] = 92;
        rgba[idx + 1] = 156;
        rgba[idx + 2] = 186;
        rgba[idx + 3] = 255;
      } else if (sx >= 10 && sx <= 14 && sy >= 9 && sy <= 13) {
        // Warm tavern roof / hearth patch
        rgba[idx] = 232;
        rgba[idx + 1] = 165;
        rgba[idx + 2] = 92;
        rgba[idx + 3] = 255;
      } else {
        // Neutral parchment ground
        rgba[idx] = 212;
        rgba[idx + 1] = 204;
        rgba[idx + 2] = 188;
        rgba[idx + 3] = 255;
      }
    }
  }

  const result = analyzeMapImageForLiving(
    rgba,
    sampleW,
    sampleH,
    2000,
    1200,
    "测试海湾图",
  );
  assert.equal(result.enabled, true);
  assert.ok(result.waterZones.length >= 1);
  assert.ok(result.lights.length >= 1);
  assert.equal(result.place, "测试海湾图");
});

test("living layer JSON export and parse round-trip preserves lights and zones", () => {
  const raw = exportLivingLayerJson({
    enabled: true,
    style: "pocket-paper",
    atmosphere: "dusk",
    playing: true,
    sheetCode: "TEST 01",
    region: "测试区域",
    place: "港湾",
    lights: [
      {
        id: "lt-1",
        x: 500,
        y: 300,
        radius: 180,
        color: "#ffbe6b",
        intensity: 0.9,
        flicker: true,
        label: "码头灯笼",
      },
    ],
    waterZones: [
      {
        id: "wz-1",
        points: [
          { x: 0, y: 0 },
          { x: 400, y: 0 },
          { x: 400, y: 300 },
        ],
      },
    ],
    walkers: [],
  });

  const parsed = parseLivingLayerJson(raw);
  assert.ok(parsed);
  assert.equal(parsed.style, "pocket-paper");
  assert.equal(parsed.atmosphere, "dusk");
  assert.equal(parsed.lights.length, 1);
  assert.equal(parsed.waterZones.length, 1);
  assert.equal(parsed.lights[0].label, "码头灯笼");
});
