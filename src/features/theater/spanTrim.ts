import {
  defaultAtmosphereForBackdrop,
  type PuppetSlot,
  type StageAction,
  type TheaterScript,
  type TheaterSkit,
} from "./ir.ts";
import {
  computeStageState,
  type CustomBackdropOnStage,
  type ResolvedStageAtmosphere,
} from "./stageReducer.ts";

export interface SpanTrimRequest {
  kind: "actor" | "prop" | "lighting" | "backdrop";
  origStartIdx: number;
  origEndIdx: number;
  nextStartIdx: number;
  nextEndIdx: number;
  castId?: string;
  propId?: string;
  backdropId?: string;
  defaultSlot?: PuppetSlot;
}

function backdropSignature(b?: CustomBackdropOnStage): string {
  if (!b) return "none";
  return `${b.backdropId}|${b.xPct}|${b.yPct}|${b.scale}|${b.rotation}|${b.opacity}`;
}

function toBackdropAction(
  b?: CustomBackdropOnStage,
): Extract<StageAction, { type: "backdrop_enter" | "backdrop_exit" }> {
  if (!b) return { type: "backdrop_exit" };
  return {
    type: "backdrop_enter",
    backdropId: b.backdropId,
    xPct: b.xPct,
    yPct: b.yPct,
    scale: b.scale,
    rotation: b.rotation,
    opacity: b.opacity,
  };
}

function atmosphereSignature(a: ResolvedStageAtmosphere): string {
  return `${a.lightingPreset}|${a.goboPattern}|${a.weather}|${a.intensity}|${JSON.stringify(a.customLighting ?? {})}`;
}

function resolveInitialAtmosphere(skit: TheaterSkit): ResolvedStageAtmosphere {
  const defaults = defaultAtmosphereForBackdrop(skit.backdropId);
  return {
    lightingPreset: skit.atmosphere?.lightingPreset ?? defaults.lightingPreset,
    goboPattern: skit.atmosphere?.goboPattern ?? defaults.goboPattern,
    weather: skit.atmosphere?.weather ?? defaults.weather,
    intensity: skit.atmosphere?.intensity ?? defaults.intensity,
    customLighting: skit.atmosphere?.customLighting
      ? { ...skit.atmosphere.customLighting }
      : undefined,
  };
}

function toAtmosphereAction(
  a: ResolvedStageAtmosphere,
): Extract<StageAction, { type: "atmosphere" }> {
  return {
    type: "atmosphere",
    lightingPreset: a.lightingPreset,
    goboPattern: a.goboPattern,
    weather: a.weather,
    intensity: a.intensity,
    ...(a.customLighting && Object.keys(a.customLighting).length > 0
      ? { customLighting: { ...a.customLighting } }
      : {}),
  };
}

/**
 * Pure After-Effects-style In-Point / Out-Point trimming (and whole-span slip)
 * for multi-beat continuous span bars on the NLE timeline.
 */
export function applyTimelineSpanTrim(
  script: TheaterScript,
  skitIndex: number,
  req: SpanTrimRequest,
): TheaterSkit {
  const safeSkitIdx = Math.max(0, Math.min(script.skits.length - 1, skitIndex));
  const skit = script.skits[safeSkitIdx];
  const totalBeats = skit.beats.length;
  if (totalBeats === 0) return skit;

  const origStart = Math.max(0, Math.min(totalBeats - 1, req.origStartIdx));
  const origEnd = Math.max(origStart, Math.min(totalBeats - 1, req.origEndIdx));
  const nextStart = Math.max(0, Math.min(totalBeats - 1, req.nextStartIdx));
  const nextEnd = Math.max(nextStart, Math.min(totalBeats - 1, req.nextEndIdx));

  if (origStart === nextStart && origEnd === nextEnd) {
    return skit;
  }

  const nextBeats = skit.beats.map((b) => ({
    ...b,
    actions: b.actions.map((a) => ({ ...a })),
  }));

  if (req.kind === "actor" && req.castId) {
    const castId = req.castId;
    const origEnter = nextBeats[origStart].actions.find(
      (a): a is Extract<StageAction, { type: "enter" }> =>
        a.type === "enter" && a.castId === castId,
    );
    const enterAction: Extract<StageAction, { type: "enter" }> = origEnter
      ? { ...origEnter }
      : {
          type: "enter",
          castId,
          slot: req.defaultSlot ?? "center",
          style: "pop",
        };

    // Clear old enter at origStart and old exit at origEnd + 1
    nextBeats[origStart].actions = nextBeats[origStart].actions.filter(
      (a) => !(a.type === "enter" && a.castId === castId),
    );
    if (origEnd + 1 < totalBeats) {
      nextBeats[origEnd + 1].actions = nextBeats[origEnd + 1].actions.filter(
        (a) => !(a.type === "exit" && a.castId === castId),
      );
    }

    // Clear any conflicting enter/exit strictly inside [nextStart..nextEnd] so the span is continuous
    for (let i = nextStart; i <= nextEnd; i++) {
      nextBeats[i].actions = nextBeats[i].actions.filter(
        (a) =>
          !((a.type === "enter" || a.type === "exit") && a.castId === castId),
      );
    }

    // Place enter at nextStart (only if not already on stage before nextStart)
    const alreadyOnStageBefore =
      nextStart > 0 &&
      computeStageState(
        {
          ...script,
          skits: script.skits.map((s, idx) =>
            idx === safeSkitIdx ? { ...s, beats: nextBeats } : s,
          ),
        },
        safeSkitIdx,
        nextStart - 1,
      ).puppets.some((p) => p.castId === castId);

    if (!alreadyOnStageBefore) {
      nextBeats[nextStart].actions = [
        enterAction,
        ...nextBeats[nextStart].actions,
      ];
    }

    // Place exit at nextEnd + 1 if not reaching the end of the skit
    if (nextEnd + 1 < totalBeats) {
      const hasEnterAtAfter = nextBeats[nextEnd + 1].actions.some(
        (a) => a.type === "enter" && a.castId === castId,
      );
      const hasExitAtAfter = nextBeats[nextEnd + 1].actions.some(
        (a) => a.type === "exit" && a.castId === castId,
      );
      if (!hasExitAtAfter && !hasEnterAtAfter) {
        nextBeats[nextEnd + 1].actions = [
          ...nextBeats[nextEnd + 1].actions,
          { type: "exit", castId },
        ];
      }
    }

    return { ...skit, beats: nextBeats };
  }

  if (req.kind === "prop" && req.propId) {
    const propId = req.propId;
    const origEnter = nextBeats[origStart].actions.find(
      (a): a is Extract<StageAction, { type: "prop_enter" }> =>
        a.type === "prop_enter" && a.propId === propId,
    );
    const enterAction: Extract<StageAction, { type: "prop_enter" }> = origEnter
      ? { ...origEnter }
      : {
          type: "prop_enter",
          propId,
          slot: "center",
          layer: "front",
          scale: 1,
          rotation: 0,
        };

    nextBeats[origStart].actions = nextBeats[origStart].actions.filter(
      (a) => !(a.type === "prop_enter" && a.propId === propId),
    );
    if (origEnd + 1 < totalBeats) {
      nextBeats[origEnd + 1].actions = nextBeats[origEnd + 1].actions.filter(
        (a) => !(a.type === "prop_exit" && a.propId === propId),
      );
    }

    for (let i = nextStart; i <= nextEnd; i++) {
      nextBeats[i].actions = nextBeats[i].actions.filter(
        (a) =>
          !(
            (a.type === "prop_enter" || a.type === "prop_exit") &&
            a.propId === propId
          ),
      );
    }

    const alreadyOnStageBefore =
      nextStart > 0 &&
      computeStageState(
        {
          ...script,
          skits: script.skits.map((s, idx) =>
            idx === safeSkitIdx ? { ...s, beats: nextBeats } : s,
          ),
        },
        safeSkitIdx,
        nextStart - 1,
      ).propsOnStage.some((p) => p.propId === propId);

    if (!alreadyOnStageBefore) {
      nextBeats[nextStart].actions = [
        enterAction,
        ...nextBeats[nextStart].actions,
      ];
    }

    if (nextEnd + 1 < totalBeats) {
      const hasEnterAtAfter = nextBeats[nextEnd + 1].actions.some(
        (a) => a.type === "prop_enter" && a.propId === propId,
      );
      const hasExitAtAfter = nextBeats[nextEnd + 1].actions.some(
        (a) => a.type === "prop_exit" && a.propId === propId,
      );
      if (!hasExitAtAfter && !hasEnterAtAfter) {
        nextBeats[nextEnd + 1].actions = [
          ...nextBeats[nextEnd + 1].actions,
          { type: "prop_exit", propId },
        ];
      }
    }

    return { ...skit, beats: nextBeats };
  }

  if (req.kind === "lighting") {
    const snapshots = skit.beats.map((_, idx) =>
      computeStageState(script, safeSkitIdx, idx),
    );
    const initialAtmo = resolveInitialAtmosphere(skit);
    const spanAtmo = snapshots[origStart].atmosphere;
    const prevAtmo =
      origStart > 0
        ? snapshots[origStart - 1].atmosphere
        : origEnd + 1 < totalBeats
          ? snapshots[origEnd + 1].atmosphere
          : initialAtmo;
    const afterAtmo =
      origEnd + 1 < totalBeats
        ? snapshots[origEnd + 1].atmosphere
        : origStart > 0
          ? snapshots[origStart - 1].atmosphere
          : initialAtmo;

    const targetAtmos: ResolvedStageAtmosphere[] = snapshots.map(
      (s) => s.atmosphere,
    );

    // Release beats that were in [origStart..origEnd] and are now outside [nextStart..nextEnd]
    for (let i = origStart; i <= origEnd; i++) {
      if (i < nextStart) {
        targetAtmos[i] = prevAtmo;
      } else if (i > nextEnd) {
        targetAtmos[i] = afterAtmo;
      }
    }

    // Apply spanAtmo across the entire desired [nextStart..nextEnd]
    for (let i = nextStart; i <= nextEnd; i++) {
      targetAtmos[i] = spanAtmo;
    }

    // Re-synthesize minimal transition atmosphere actions across beats 0..N-1
    let currentAtmo = initialAtmo;
    for (let i = 0; i < totalBeats; i++) {
      nextBeats[i].actions = nextBeats[i].actions.filter(
        (a) => a.type !== "atmosphere",
      );
      if (atmosphereSignature(targetAtmos[i]) !== atmosphereSignature(currentAtmo)) {
        nextBeats[i].actions = [
          ...nextBeats[i].actions,
          toAtmosphereAction(targetAtmos[i]),
        ];
        currentAtmo = targetAtmos[i];
      }
    }

    return { ...skit, beats: nextBeats };
  }

  if (req.kind === "backdrop") {
    const snapshots = skit.beats.map((_, idx) =>
      computeStageState(script, safeSkitIdx, idx),
    );
    const spanBackdrop = snapshots[origStart]?.customBackdrop;
    if (!spanBackdrop) return skit;
    const prevBackdrop =
      origStart > 0 ? snapshots[origStart - 1]?.customBackdrop : undefined;
    const afterBackdrop =
      origEnd + 1 < totalBeats
        ? snapshots[origEnd + 1]?.customBackdrop
        : undefined;

    const targetBackdrops: Array<CustomBackdropOnStage | undefined> =
      snapshots.map((s) => s.customBackdrop);

    for (let i = origStart; i <= origEnd; i++) {
      if (i < nextStart) {
        targetBackdrops[i] = prevBackdrop;
      } else if (i > nextEnd) {
        targetBackdrops[i] = afterBackdrop;
      }
    }
    for (let i = nextStart; i <= nextEnd; i++) {
      targetBackdrops[i] = spanBackdrop;
    }

    let currentBg: CustomBackdropOnStage | undefined = undefined;
    for (let i = 0; i < totalBeats; i++) {
      nextBeats[i].actions = nextBeats[i].actions.filter(
        (a) => a.type !== "backdrop_enter" && a.type !== "backdrop_exit",
      );
      if (backdropSignature(targetBackdrops[i]) !== backdropSignature(currentBg)) {
        nextBeats[i].actions = [
          ...nextBeats[i].actions,
          toBackdropAction(targetBackdrops[i]),
        ];
        currentBg = targetBackdrops[i];
      }
    }

    return { ...skit, beats: nextBeats };
  }

  return skit;
}

/**
 * Removes a custom backdrop span segment cleanly, restoring adjacent beats.
 */
export function removeBackdropSpan(
  script: TheaterScript,
  skitIndex: number,
  startIdx: number,
  endIdx: number,
): TheaterSkit {
  const safeSkitIdx = Math.max(0, Math.min(script.skits.length - 1, skitIndex));
  const skit = script.skits[safeSkitIdx];
  const totalBeats = skit.beats.length;
  if (totalBeats === 0) return skit;

  const s = Math.max(0, Math.min(totalBeats - 1, startIdx));
  const e = Math.max(s, Math.min(totalBeats - 1, endIdx));
  const snapshots = skit.beats.map((_, idx) =>
    computeStageState(script, safeSkitIdx, idx),
  );
  const targetBackdrops = snapshots.map((snap, idx) =>
    idx >= s && idx <= e ? undefined : snap.customBackdrop,
  );

  const nextBeats = skit.beats.map((b) => ({
    ...b,
    actions: b.actions.map((a) => ({ ...a })),
  }));
  let currentBg: CustomBackdropOnStage | undefined = undefined;
  for (let i = 0; i < totalBeats; i++) {
    nextBeats[i].actions = nextBeats[i].actions.filter(
      (a) => a.type !== "backdrop_enter" && a.type !== "backdrop_exit",
    );
    if (backdropSignature(targetBackdrops[i]) !== backdropSignature(currentBg)) {
      nextBeats[i].actions = [
        ...nextBeats[i].actions,
        toBackdropAction(targetBackdrops[i]),
      ];
      currentBg = targetBackdrops[i];
    }
  }
  return { ...skit, beats: nextBeats };
}

/**
 * Removes a lighting span segment by merging it back into its adjacent
 * lighting regime. Refuses to delete if it is the sole lighting span covering
 * the entire skit (the 3D tabletop must always retain continuous lighting).
 */
export function removeLightingSpan(
  script: TheaterScript,
  skitIndex: number,
  startIdx: number,
  endIdx: number,
): { skit: TheaterSkit; removed: boolean } {
  const safeSkitIdx = Math.max(0, Math.min(script.skits.length - 1, skitIndex));
  const skit = script.skits[safeSkitIdx];
  const totalBeats = skit.beats.length;
  if (totalBeats === 0) return { skit, removed: false };

  const s = Math.max(0, Math.min(totalBeats - 1, startIdx));
  const e = Math.max(s, Math.min(totalBeats - 1, endIdx));
  if (s === 0 && e === totalBeats - 1) {
    // Sole lighting span covering the entire skit: must always retain base lighting
    return { skit, removed: false };
  }

  const snapshots = skit.beats.map((_, idx) =>
    computeStageState(script, safeSkitIdx, idx),
  );
  const initialAtmo = resolveInitialAtmosphere(skit);
  const replacement =
    s > 0
      ? snapshots[s - 1].atmosphere
      : e + 1 < totalBeats
        ? snapshots[e + 1].atmosphere
        : initialAtmo;

  const targetAtmos = snapshots.map((snap, idx) =>
    idx >= s && idx <= e ? replacement : snap.atmosphere,
  );

  const nextBeats = skit.beats.map((b) => ({
    ...b,
    actions: b.actions.map((a) => ({ ...a })),
  }));
  let currentAtmo = initialAtmo;
  for (let i = 0; i < totalBeats; i++) {
    nextBeats[i].actions = nextBeats[i].actions.filter(
      (a) => a.type !== "atmosphere",
    );
    if (atmosphereSignature(targetAtmos[i]) !== atmosphereSignature(currentAtmo)) {
      nextBeats[i].actions = [
        ...nextBeats[i].actions,
        toAtmosphereAction(targetAtmos[i]),
      ];
      currentAtmo = targetAtmos[i];
    }
  }

  return { skit: { ...skit, beats: nextBeats }, removed: true };
}

