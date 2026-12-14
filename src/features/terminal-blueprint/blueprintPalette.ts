import { resolveSurfaceTheme } from "../../scene/surfacePresets.js";
import type { SurfaceTheme } from "../../domain/types";

export type BlueprintPaletteMode = "green" | "amber" | "ice" | "print";

export interface BlueprintPalette {
  mode: BlueprintPaletteMode;
  bg: string;
  panel: string;
  ink: string;
  dim: string;
  bright: string;
  alert: string;
  gridLine: string;
  fogHatch: string;
}

export const BLUEPRINT_PALETTES: Record<BlueprintPaletteMode, BlueprintPalette> =
  {
    green: {
      mode: "green",
      bg: "#030a05",
      panel: "#06150b",
      ink: "#3dff7f",
      dim: "#27a457",
      bright: "#d4ffe2",
      alert: "#ff6b52",
      gridLine: "#0d2b18",
      fogHatch: "#143d22",
    },
    amber: {
      mode: "amber",
      bg: "#0c0800",
      panel: "#181004",
      ink: "#ffb53b",
      dim: "#b47c22",
      bright: "#fff0cf",
      alert: "#ff6b4a",
      gridLine: "#2a1c06",
      fogHatch: "#3d280a",
    },
    ice: {
      mode: "ice",
      bg: "#020a10",
      panel: "#07151f",
      ink: "#62d8ff",
      dim: "#3192b6",
      bright: "#e2f8ff",
      alert: "#ff725e",
      gridLine: "#0b2435",
      fogHatch: "#11354c",
    },
    print: {
      mode: "print",
      bg: "#ffffff",
      panel: "#f2f4f5",
      ink: "#11161a",
      dim: "#5c6873",
      bright: "#000000",
      alert: "#b91c1c",
      gridLine: "#d9e0e6",
      fogHatch: "#cbd5e1",
    },
  };

export function deriveBlueprintPalette(
  surfaceThemeOrMode?: SurfaceTheme | BlueprintPaletteMode | null,
): BlueprintPalette {
  if (
    surfaceThemeOrMode === "green" ||
    surfaceThemeOrMode === "amber" ||
    surfaceThemeOrMode === "ice" ||
    surfaceThemeOrMode === "print"
  ) {
    return BLUEPRINT_PALETTES[surfaceThemeOrMode];
  }
  if (surfaceThemeOrMode && typeof surfaceThemeOrMode === "object") {
    const resolved = resolveSurfaceTheme(surfaceThemeOrMode);
    const mode: unknown = resolved?.tray?.terminalMode;
    if (mode === "amber" || mode === "ice" || mode === "green") {
      const base = BLUEPRINT_PALETTES[mode];
      const pal = resolved?.tray?.terminalPalette;
      if (pal && typeof pal === "object") {
        return {
          ...base,
          bg: base.bg,
          panel: base.panel,
          ink: base.ink,
          dim: base.dim,
          bright: base.bright,
        };
      }
      return base;
    }
  }
  return BLUEPRINT_PALETTES.green;
}
