export interface SurfaceEventClockRecord {
  key: string;
  noteId: string;
  capId?: string;
  noteTitle?: string;
  name: string;
  segments: number;
  value: number;
  consequence?: string;
  primary?: boolean;
}

export type CainClockKind = "pressure" | "tension" | "generic";

export interface CainSurfaceClockLayout {
  mode: "frame-only" | "idle" | "clock";
  mainClock: SurfaceEventClockRecord | null;
  mainKind: CainClockKind | null;
  tensionClock: SurfaceEventClockRecord | null;
  showCainRules: boolean;
}

const CAIN_TENSION_RE =
  /(?:^|[\s/·\-:：()（）\[\]【】])tension(?:$|[\s/·\-:：()（）\[\]【】])|紧张/i;
const CAIN_PRESSURE_RE =
  /(?:^|[\s/·\-:：()（）\[\]【】])pressure(?:$|[\s/·\-:：()（）\[\]【】])|压迫/i;

function normalizeSegments(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.round(num));
}

function clockTitleSource(
  clock: SurfaceEventClockRecord | null | undefined,
): string {
  return String(clock?.name ?? "").trim();
}

export function isCainTensionClock(
  clock: SurfaceEventClockRecord | null | undefined,
): boolean {
  if (!clock) return false;
  if (normalizeSegments(clock.segments) !== 3) return false;
  return CAIN_TENSION_RE.test(clockTitleSource(clock));
}

export function isCainPressureClock(
  clock: SurfaceEventClockRecord | null | undefined,
): boolean {
  if (!clock) return false;
  if (normalizeSegments(clock.segments) !== 6) return false;
  const title = clockTitleSource(clock);
  return CAIN_PRESSURE_RE.test(title) && !CAIN_TENSION_RE.test(title);
}

export function extractCainClockSubtitle(
  clock: SurfaceEventClockRecord | null | undefined,
  kind: CainClockKind,
): string {
  if (!clock) return "";
  const rawName = String(clock.name ?? "").trim();
  const rawNoteTitle = String(clock.noteTitle ?? "").trim();
  if (kind === "pressure" || kind === "tension") {
    const baseLabel = kind === "pressure" ? "压  迫" : "紧  张";
    const stripped = rawName
      .replace(/\b(?:pressure|tension)\b/gi, "")
      .replace(/压迫|紧张/g, "")
      .replace(/^[\s/·\-—:：|]+|[\s/·\-—:：|]+$/g, "")
      .trim();
    return stripped ? `${baseLabel} · ${stripped}` : baseLabel;
  }
  if (
    rawNoteTitle &&
    rawNoteTitle !== rawName &&
    !rawName.includes(rawNoteTitle) &&
    !rawNoteTitle.includes(rawName)
  ) {
    return rawNoteTitle;
  }
  return "";
}

export function resolveCainSurfaceClockLayout({
  activeClock = null,
  clocks = [],
  suppressed = false,
  explicitSelection = false,
}: {
  activeClock?: SurfaceEventClockRecord | null;
  clocks?: readonly SurfaceEventClockRecord[];
  suppressed?: boolean;
  explicitSelection?: boolean;
}): CainSurfaceClockLayout {
  if (suppressed) {
    return {
      mode: "frame-only",
      mainClock: null,
      mainKind: null,
      tensionClock: null,
      showCainRules: false,
    };
  }
  if (!activeClock) {
    return {
      mode: "idle",
      mainClock: null,
      mainKind: null,
      tensionClock: null,
      showCainRules: false,
    };
  }

  const list = Array.isArray(clocks) ? clocks : [];
  const findCompanionTension = (excludeKey: string) =>
    list.find((item) => item.key !== excludeKey && isCainTensionClock(item)) ??
    null;

  if (isCainPressureClock(activeClock)) {
    return {
      mode: "clock",
      mainClock: activeClock,
      mainKind: "pressure",
      tensionClock: findCompanionTension(activeClock.key),
      showCainRules: true,
    };
  }

  if (isCainTensionClock(activeClock)) {
    const companionPressure = !explicitSelection
      ? list.find(
          (item) => item.key !== activeClock.key && isCainPressureClock(item),
        ) ?? null
      : null;
    if (companionPressure) {
      return {
        mode: "clock",
        mainClock: companionPressure,
        mainKind: "pressure",
        tensionClock: activeClock,
        showCainRules: true,
      };
    }
    return {
      mode: "clock",
      mainClock: activeClock,
      mainKind: "tension",
      tensionClock: null,
      showCainRules: true,
    };
  }

  return {
    mode: "clock",
    mainClock: activeClock,
    mainKind: "generic",
    tensionClock: findCompanionTension(activeClock.key),
    showCainRules: false,
  };
}
