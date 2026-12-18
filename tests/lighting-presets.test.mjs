import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_LIGHTING_STATE,
  GOBO_PATTERNS,
  LIGHTING_PRESETS,
  computeLightingRig,
  kelvinToKeyHex,
  resolveLightingState,
} from "../src/scene/lightingPresets.js";
import {
  buildTabletopLightLut,
  computeHorizontalIrradiance,
  computeTabletopLightingTokens,
  goboFadeFactor,
  goboProjectUv,
  hexToLinearRgb,
  solveAffine2x3,
} from "../src/scene/tabletopLighting.js";

test("默认午后树影预设还原出厂光位与树影参数", () => {
  const rig = computeLightingRig(DEFAULT_LIGHTING_STATE);
  assert.equal(rig.gobo.pattern, "flora");
  assert.equal(rig.gobo.enabled, true);
  assert.equal(rig.gobo.opacity, 0.75);
  assert.ok(Math.abs(rig.key.x - 3.4) < 0.15);
  assert.ok(Math.abs(rig.key.y - 6.0) < 0.15);
  assert.ok(Math.abs(rig.key.z - -4.5) < 0.15);
  assert.equal(rig.key.color, "#fff1df");
});

test("仰角、色温与滑块越界会被安全钳制", () => {
  const state = resolveLightingState({
    presetId: "custom",
    azimuth: 410,
    elevation: 5,
    warmth: 99999,
    brightness: 9,
    contrast: 0.1,
    goboPattern: "invalid_pattern",
    goboOpacity: 2,
    goboSoft: 12,
    goboSway: -3,
  });
  assert.equal(state.azimuth, 50);
  assert.equal(state.elevation, 24);
  assert.equal(state.warmth, 8200);
  assert.equal(state.brightness, 1.45);
  assert.equal(state.contrast, 0.55);
  assert.equal(state.goboPattern, "flora");
  assert.equal(state.goboOpacity, 1);
  assert.equal(state.goboSoft, 3.6);
  assert.equal(state.goboSway, 0);
});

test("非植物窗影自动关闭微风扭曲，避免窗框变形", () => {
  for (const pattern of ["blinds", "window", "lamp", "none"]) {
    const rig = computeLightingRig({
      ...DEFAULT_LIGHTING_STATE,
      goboPattern: pattern,
      goboSway: 0.9,
      goboOpacity: 0.8,
    });
    assert.equal(rig.gobo.sway, 0, `${pattern} should zero out breeze sway`);
    assert.equal(rig.gobo.downOpacity, 0, `${pattern} should disable secondary leaf layer`);
  }
});

test("所有氛围预设与窗影图案都能生成有效 6 层光影参数", () => {
  assert.equal(LIGHTING_PRESETS.length, 6);
  assert.equal(GOBO_PATTERNS.length, 5);
  for (const preset of LIGHTING_PRESETS) {
    const rig = computeLightingRig(preset.state);
    assert.ok(rig.key.intensity > 0);
    assert.ok(rig.ambient.intensity > 0);
    assert.ok(rig.post.exposure >= 0.7 && rig.post.exposure <= 1.35);
    assert.match(kelvinToKeyHex(preset.state.warmth), /^#[0-9a-f]{6}$/);
  }
});

test("tabletopLighting 256 级 ACES/sRGB LUT 单调衰减且色温与台面预设一致", () => {
  const deskRig = computeLightingRig(
    LIGHTING_PRESETS.find((p) => p.id === "desk_lamp").state,
  );
  const moonRig = computeLightingRig(
    LIGHTING_PRESETS.find((p) => p.id === "moonlit").state,
  );

  const buildLutFor = (rig) => {
    const irr = computeHorizontalIrradiance({
      keyPos: rig.key,
      keyColorLin: hexToLinearRgb(rig.key.color),
      keyIntensity: rig.key.intensity,
      fillPos: rig.fill,
      fillColorLin: hexToLinearRgb(rig.fill.color),
      fillIntensity: rig.fill.intensity,
      ambientColorLin: hexToLinearRgb(rig.ambient.color),
      ambientIntensity: rig.ambient.intensity,
      envIntensity: rig.environment.intensity,
    });
    return buildTabletopLightLut(irr, hexToLinearRgb(rig.gobo.color), rig.post.exposure);
  };

  const deskLut = buildLutFor(deskRig);
  const moonLut = buildLutFor(moonRig);

  // Warm desk lamp has R > G > B; cool moonlit has B > G > R
  assert.ok(deskLut[0] > deskLut[1] && deskLut[1] > deskLut[2]);
  assert.ok(moonLut[2] > moonLut[1] && moonLut[1] > moonLut[0]);

  // Shadow veil increases monotonically darkening each channel
  for (let i = 1; i < 256; i++) {
    assert.ok(deskLut[i * 3] <= deskLut[(i - 1) * 3]);
    assert.ok(moonLut[i * 3 + 2] <= moonLut[(i - 1) * 3 + 2]);
  }
  // Mid-penumbra (veil=0.5) stays strictly brighter than naive linear sRGB midpoint
  const linearMid = (deskLut[0] + deskLut[255 * 3]) * 0.5;
  assert.ok(deskLut[128 * 3] > linearMid + 15);
});

test("tabletopLighting 方向性阴影始终落在主光反方向，且仿射矩阵与 Gobo UV 精确", () => {
  const afternoon = computeTabletopLightingTokens(
    LIGHTING_PRESETS.find((p) => p.id === "afternoon").state,
  );
  const moonlit = computeTabletopLightingTokens(
    LIGHTING_PRESETS.find((p) => p.id === "moonlit").state,
  );
  const forensic = computeTabletopLightingTokens(
    LIGHTING_PRESETS.find((p) => p.id === "forensic").state,
  );

  // afternoon key is top-right (+x, -z) -> shadow falls bottom-left (-x, +y)
  assert.ok(afternoon.shadowX < 0 && afternoon.shadowY > 0);
  // moonlit key is top-left (-x, -z) -> shadow falls bottom-right (+x, +y)
  assert.ok(moonlit.shadowX > 0 && moonlit.shadowY > 0);
  // forensic overhead light casts shorter shadow than low moonlit
  assert.ok(
    Math.hypot(forensic.shadowX, forensic.shadowY) <
      Math.hypot(moonlit.shadowX, moonlit.shadowY),
  );

  // solveAffine2x3 exact inversion check
  const src00 = [12, 20];
  const src10 = [88, 34];
  const src01 = [4, 72];
  const dstW = 96;
  const dstH = 60;
  const m = solveAffine2x3(src00, src10, src01, dstW, dstH);
  assert.ok(m);
  const mapPt = ([sx, sy]) => [
    m[0] * sx + m[2] * sy + m[4],
    m[1] * sx + m[3] * sy + m[5],
  ];
  const p00 = mapPt(src00);
  const p10 = mapPt(src10);
  const p01 = mapPt(src01);
  assert.ok(Math.hypot(p00[0] - 0, p00[1] - 0) < 1e-6);
  assert.ok(Math.hypot(p10[0] - dstW, p10[1] - 0) < 1e-6);
  assert.ok(Math.hypot(p01[0] - 0, p01[1] - dstH) < 1e-6);

  // Gobo UV & border fade check
  const uv = goboProjectUv(1, 0, 2, {
    origin: { x: 0, y: 0, z: 0 },
    u: { x: 1, y: 0, z: 0 },
    v: { x: 0, y: 0, z: 1 },
    size: { x: 4, y: 4 },
  });
  assert.deepEqual(uv, [0.75, 1.0]);
  assert.equal(goboFadeFactor(0.5, 0.5), 1);
  assert.equal(goboFadeFactor(0, 0.5), 0);
  assert.equal(goboFadeFactor(1, 0.5), 0);
});
