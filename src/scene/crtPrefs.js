const CRT_PREFS_KEY = "veilboard:crt:prefs";
const CRT_EVENT = "veilboard:crt-change";
const PHYSICAL_PRESETS = new Set(["auto", "storm", "ember", "void", "quake"]);

export const DEFAULT_CRT_PREFS = Object.freeze({
  glow: true,
  glitch: true,
  physicalPreset: "auto",
});

function normalizeCrtPrefs(raw) {
  return Object.freeze({
    glow: typeof raw?.glow === "boolean" ? raw.glow : DEFAULT_CRT_PREFS.glow,
    glitch:
      typeof raw?.glitch === "boolean" ? raw.glitch : DEFAULT_CRT_PREFS.glitch,
    physicalPreset: PHYSICAL_PRESETS.has(raw?.physicalPreset)
      ? raw.physicalPreset
      : DEFAULT_CRT_PREFS.physicalPreset,
  });
}

let cached = DEFAULT_CRT_PREFS;
let hydrated = false;

export function loadCrtPrefs() {
  if (hydrated) return cached;
  hydrated = true;
  if (typeof window === "undefined") return cached;
  try {
    const raw = window.localStorage.getItem(CRT_PREFS_KEY);
    if (raw) cached = normalizeCrtPrefs(JSON.parse(raw));
  } catch {}
  return cached;
}

export function applyCrtPrefs(prefs = loadCrtPrefs()) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.crtGlow = prefs.glow ? "on" : "off";
  root.dataset.crtGlitch = prefs.glitch ? "on" : "off";
  delete root.dataset.crtScanlines;
  delete root.dataset.crtFlicker;
}

export function saveCrtPrefs(patch) {
  const next = normalizeCrtPrefs({ ...loadCrtPrefs(), ...patch });
  cached = next;
  hydrated = true;
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(CRT_PREFS_KEY, JSON.stringify(next));
      window.dispatchEvent(new Event(CRT_EVENT));
    }
  } catch {}
  applyCrtPrefs(next);
  return next;
}

export function subscribeCrtPrefs(listener) {
  if (typeof window === "undefined") return () => {};
  const onEvent = () => listener();
  window.addEventListener(CRT_EVENT, onEvent);
  return () => window.removeEventListener(CRT_EVENT, onEvent);
}
