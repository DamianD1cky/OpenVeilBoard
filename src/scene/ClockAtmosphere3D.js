import { Color } from "../engine/index.js";
import {
  computeCardPhysicalMotion,
  computePhysicalAtmosphereFrame,
  normalizePhysicalPreset,
  resolvePhysicalTargetLevel,
} from "./physicalClockFx.ts";

const CALMING_DURATION_SEC = 3.0;

function hashString(input) {
  const text = String(input ?? "");
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967295;
}

export class ClockAtmosphere3D {
  constructor(ctx) {
    this.ctx = ctx;
    this.clock = null;
    this.presetId = "storm";
    this.enabled = true;
    this.phase = "idle";
    this.calmingElapsed = 0;
    this.impulse = 0;
    this.lastImpulseNonce = 0;
    this.currentLevel = 0;
    this.timeSec = 0;
    this.wasActive = false;
    this.cameraWasOffset = false;
    this.allowDuringRoute = false;
    this.frameState = computePhysicalAtmosphereFrame({
      presetId: "storm",
      severity: "idle",
      intensity: 0,
      effectiveLevel: 0,
      impulse: 0,
      timeSec: 0,
    });
    this._tmpColor = new Color();
    this._baseColor = new Color();
    this._goboMod = {
      swayAdd: 0,
      speedMult: 1,
      opacityAdd: 0,
      cloudBoost: 0,
      cloudDepth: 0.52,
      cloudSpeedMult: 1,
      lightOffsetX: 0,
      lightOffsetY: 0,
      lightOffsetZ: 0,
    };
  }

  setState({
    clock = this.clock,
    presetId = this.presetId,
    enabled = this.enabled,
    phase = this.phase,
    impulseNonce = this.lastImpulseNonce,
    allowDuringRoute = false,
  } = {}) {
    this.clock = clock ?? null;
    this.presetId = normalizePhysicalPreset(presetId, "storm");
    this.enabled = Boolean(enabled);
    this.allowDuringRoute = Boolean(allowDuringRoute);
    const nextPhase =
      phase === "panicking" || phase === "calming" || phase === "active"
        ? phase
        : "idle";
    if (nextPhase === "calming" && this.phase !== "calming") {
      this.calmingElapsed = 0;
    } else if (nextPhase !== "calming") {
      this.calmingElapsed = 0;
    }
    this.phase = nextPhase;

    if (
      typeof impulseNonce === "number" &&
      impulseNonce !== this.lastImpulseNonce
    ) {
      this.lastImpulseNonce = impulseNonce;
      if (this.enabled && !this.isSuspended()) {
        this.impulse = 1;
      }
    }

    if (!this.enabled || !this.clock) {
      this.impulse = 0;
    }
    this.ctx.app?.invalidate?.();
  }

  isSuspended() {
    const scene = this.ctx.scene;
    if (!scene) return true;
    if (scene.terminalOsMode) return true;
    if (scene.routeActive && !this.allowDuringRoute) return true;
    if (scene.mapProjectionState?.active) return true;
    if (scene.motionPreference?.matches) return true;
    return false;
  }

  isAnimating() {
    if (this.isSuspended()) return false;
    return (
      this.frameState.active ||
      this.currentLevel > 0.004 ||
      this.impulse > 0.004 ||
      this.phase === "panicking" ||
      this.phase === "calming"
    );
  }

  getClockInkPulse() {
    return this.frameState.active ? this.frameState.clockInkPulse : 0;
  }

  getCameraOffset(out) {
    if (!this.frameState.active || this.isSuspended()) {
      out.active = false;
      out.offsetX = 0;
      out.offsetY = 0;
      out.offsetZ = 0;
      out.lookOffsetX = 0;
      out.lookOffsetZ = 0;
      return out;
    }
    const cam = this.frameState.camera;
    const active =
      Math.abs(cam.offsetX) > 1e-5 ||
      Math.abs(cam.offsetY) > 1e-5 ||
      Math.abs(cam.offsetZ) > 1e-5 ||
      Math.abs(cam.lookOffsetX) > 1e-5 ||
      Math.abs(cam.lookOffsetZ) > 1e-5;
    out.active = active;
    out.offsetX = cam.offsetX;
    out.offsetY = cam.offsetY;
    out.offsetZ = cam.offsetZ;
    out.lookOffsetX = cam.lookOffsetX;
    out.lookOffsetZ = cam.lookOffsetZ;
    return out;
  }

  sampleCardMotion(card, out) {
    if (!this.frameState.active || this.isSuspended()) {
      out.active = false;
      out.dx = 0;
      out.dy = 0;
      out.dz = 0;
      out.tiltX = 0;
      out.tiltZ = 0;
      out.dyaw = 0;
      return out;
    }
    if (card.crisisSeed === undefined) {
      card.crisisSeed = hashString(card.note?.id) * 97.31 + 1.1;
    }
    return computeCardPhysicalMotion(
      this.presetId,
      this.currentLevel,
      this.impulse,
      this.timeSec,
      card.crisisSeed,
      out,
    );
  }

  restoreBaseline() {
    const scene = this.ctx.scene;
    if (!scene) return;
    this.ctx.gobo?.setCrisisModifier?.(null);
    scene.dust?.setCrisisModifier?.(null);
    if (scene.baseLightingRig) {
      this.applyRigWithModifier(scene, scene.baseLightingRig, null);
    }
  }

  applyRigWithModifier(scene, rig, lightingMod) {
    if (!rig) return;
    const { app, ctx } = scene;
    const hasMod = Boolean(lightingMod);

    if (scene.keyLight) {
      const ox = hasMod ? lightingMod.keyOrbitX : 0;
      const oy = hasMod ? (lightingMod.keyOrbitY ?? 0) : 0;
      const oz = hasMod ? lightingMod.keyOrbitZ : 0;
      scene.keyLight.position.set(
        rig.key.x + ox,
        Math.max(1.6, rig.key.y + oy),
        rig.key.z + oz,
      );
      this._baseColor.set(rig.key.color);
      if (hasMod && lightingMod.keyTintMix > 0.001) {
        this._tmpColor.set(lightingMod.keyTint);
        this._baseColor.lerp(this._tmpColor, lightingMod.keyTintMix);
      }
      scene.keyLight.color.copy(this._baseColor);
      scene.keyLight.intensity =
        rig.key.intensity *
        (hasMod ? lightingMod.keyIntensityScale : 1);
    }

    if (scene.fillLight) {
      scene.fillLight.position.set(rig.fill.x, rig.fill.y, rig.fill.z);
      scene.fillLight.color.set(rig.fill.color);
      scene.fillLight.intensity =
        rig.fill.intensity *
        (hasMod ? lightingMod.fillIntensityScale : 1);
    }

    if (scene.ambientLight) {
      this._baseColor.set(rig.ambient.color);
      if (hasMod && lightingMod.ambientTintMix > 0.001) {
        this._tmpColor.set(lightingMod.ambientTint);
        this._baseColor.lerp(this._tmpColor, lightingMod.ambientTintMix);
      }
      scene.ambientLight.color.copy(this._baseColor);
      scene.ambientLight.intensity =
        rig.ambient.intensity *
        (hasMod ? lightingMod.ambientIntensityScale : 1);
    }

    app.scene.environmentIntensity =
      rig.environment.intensity *
      (hasMod ? lightingMod.envIntensityScale : 1);
    const exposureScale = hasMod ? lightingMod.exposureScale : 1;
    app.renderer.exposure =
      scene.baseExposure * scene.surfaceExposure.scale * exposureScale;
    const bloomStrength =
      rig.post.bloomStrength + (hasMod ? lightingMod.bloomAdd : 0);
    ctx.post.bloomSettings.strength = bloomStrength;
    if (ctx.post.bloom) ctx.post.bloom.strength = bloomStrength;
  }

  applyLightingToScene() {
    const scene = this.ctx.scene;
    if (!scene?.baseLightingRig) return;
    if (this.frameState.active && !this.isSuspended()) {
      this.applyRigWithModifier(scene, scene.baseLightingRig, this.frameState.lighting);
    } else {
      this.applyRigWithModifier(scene, scene.baseLightingRig, null);
    }
  }

  frame(delta) {
    const dt = Math.min(Math.max(delta || 0.016, 0), 0.05);
    const suspended = this.isSuspended();

    if (suspended || !this.enabled || !this.clock) {
      this.currentLevel = 0;
      this.impulse = 0;
      if (this.wasActive) {
        this.wasActive = false;
        this.frameState = computePhysicalAtmosphereFrame({
          presetId: this.presetId,
          severity: "idle",
          intensity: 0,
          effectiveLevel: 0,
          impulse: 0,
          timeSec: this.timeSec,
        });
        this.restoreBaseline();
      }
      return;
    }

    if (this.phase === "calming") {
      this.calmingElapsed = Math.min(
        CALMING_DURATION_SEC,
        this.calmingElapsed + dt,
      );
    }

    const calmingProgress =
      this.phase === "calming" ? this.calmingElapsed / CALMING_DURATION_SEC : 0;
    const resolved = resolvePhysicalTargetLevel(
      this.clock,
      this.phase,
      calmingProgress,
      this.enabled,
    );

    const rate =
      this.phase === "calming"
        ? 2.2
        : resolved.targetLevel > this.currentLevel
          ? 5.2
          : 3.4;
    this.currentLevel +=
      (resolved.targetLevel - this.currentLevel) * (1 - Math.exp(-rate * dt));
    if (Math.abs(this.currentLevel - resolved.targetLevel) < 0.002) {
      this.currentLevel = resolved.targetLevel;
    }

    if (this.impulse > 0) {
      this.impulse *= Math.exp(-2.8 * dt);
      if (this.impulse < 0.004) this.impulse = 0;
    }

    this.timeSec += dt;

    const nextState = computePhysicalAtmosphereFrame({
      presetId: this.presetId,
      severity: resolved.severity,
      intensity: resolved.intensity,
      effectiveLevel: this.currentLevel,
      impulse: this.impulse,
      timeSec: this.timeSec,
    });
    this.frameState = nextState;

    const scene = this.ctx.scene;
    if (!scene) return;

    if (nextState.active) {
      if (!this.wasActive) {
        for (const card of this.ctx.field?.cards?.values?.() ?? []) {
          card?.wakeWiggle?.();
        }
      }
      this.wasActive = true;
      if (scene.baseLightingRig) {
        this.applyRigWithModifier(scene, scene.baseLightingRig, nextState.lighting);
      }
      const goboMod = this._goboMod;
      goboMod.swayAdd = nextState.gobo.swayAdd;
      goboMod.speedMult = nextState.gobo.speedMult;
      goboMod.opacityAdd = nextState.gobo.opacityAdd;
      goboMod.cloudBoost = nextState.gobo.cloudBoost;
      goboMod.cloudDepth = nextState.gobo.cloudDepth;
      goboMod.cloudSpeedMult = nextState.gobo.cloudSpeedMult;
      goboMod.lightOffsetX = nextState.lighting.keyOrbitX;
      goboMod.lightOffsetY = nextState.lighting.keyOrbitY ?? 0;
      goboMod.lightOffsetZ = nextState.lighting.keyOrbitZ;
      this.ctx.gobo?.setCrisisModifier?.(goboMod);
      scene.dust?.setCrisisModifier?.(nextState.dust);
    } else if (this.wasActive) {
      this.wasActive = false;
      this.restoreBaseline();
    }
  }

  diagnostics() {
    return {
      presetId: this.presetId,
      enabled: this.enabled,
      phase: this.phase,
      active: this.frameState.active,
      level: Number(this.currentLevel.toFixed(3)),
      impulse: Number(this.impulse.toFixed(3)),
    };
  }

  dispose() {
    if (this.wasActive) {
      this.wasActive = false;
      this.restoreBaseline();
    }
  }
}
