import type { BlueprintPalette } from "./blueprintPalette.ts";
import type { Holo3DCamera } from "./holo3dEngine.ts";
import type {
  BlueprintDoor,
  BlueprintFloorSnapshot,
  BlueprintLabel,
  BlueprintRadarPing,
  BlueprintSelection,
  BlueprintToken,
  BlueprintTokenDragPreview,
} from "./types.ts";

export type Solid3DStyleMode = "industrial" | "terminal";
export type Solid3DQualityMode = "high" | "balanced";
export type Solid3DStackMode = "below" | "all" | "off";

export interface Solid3DOverlayLabel {
  kind: "label" | "token" | "floor_tab" | "note_pin";
  id: string;
  text: string;
  subtext?: string;
  sx: number;
  sy: number;
  active?: boolean;
  color?: string;
  size?: "sm" | "md";
}

export interface Solid3DSyncInput {
  activeFloor: BlueprintFloorSnapshot;
  stackFloors: BlueprintFloorSnapshot[];
  stackMode: Solid3DStackMode;
  fogEnforced: boolean;
  styleMode: Solid3DStyleMode;
  palette: BlueprintPalette;
  selection: BlueprintSelection;
  selectedTokenId: string | null;
  dragPreviews: Record<string, BlueprintTokenDragPreview>;
  pings: BlueprintRadarPing[];
  alertNotePinIds?: string[];
}

export interface Solid3DHoverInput {
  hoveredDoorId: string | null;
  hoveredNotePinId?: string | null;
  hoveredCell: { x: number; y: number } | null;
  selectedTokenId: string | null;
  fogEnforced: boolean;
  dragPreviews: Record<string, BlueprintTokenDragPreview>;
}

export type Solid3DHit =
  | { kind: "token"; token: BlueprintToken; floorId: string }
  | { kind: "note_pin"; label: BlueprintLabel; floorId: string }
  | { kind: "door"; door: BlueprintDoor; floorId: string }
  | { kind: "cell"; x: number; y: number; walkable: boolean; revealed: boolean }
  | null;

export interface Solid3DController {
  resize(width: number, height: number, dpr: number): void;
  setQuality(mode: Solid3DQualityMode): void;
  syncScene(input: Solid3DSyncInput): void;
  setHoverState(input: Solid3DHoverInput): void;
  setCamera(camera: Holo3DCamera): void;
  render(nowMs: number): boolean;
  hitTest(sx: number, sy: number): Solid3DHit;
  getOverlayItems(): Solid3DOverlayLabel[];
  dispose(): void;
}

export function createSolid3DController(
  canvas: HTMLCanvasElement,
): Promise<Solid3DController>;
