import type { BlueprintPalette } from "./blueprintPalette.ts";
import type { Holo3DCamera } from "./holo3dEngine.ts";
import type {
  BlueprintDoor,
  BlueprintFloorSnapshot,
  BlueprintRadarPing,
  BlueprintSelection,
  BlueprintToken,
  BlueprintTokenDragPreview,
} from "./types.ts";

export type Solid3DStyleMode = "industrial" | "terminal";

export interface Solid3DOverlayLabel {
  kind: "label" | "token" | "floor_tab";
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
  multiFloorXray: boolean;
  fogEnforced: boolean;
  styleMode: Solid3DStyleMode;
  palette: BlueprintPalette;
  selection: BlueprintSelection;
  selectedTokenId: string | null;
  hoveredDoorId: string | null;
  hoveredCell: { x: number; y: number } | null;
  dragPreviews: Record<string, BlueprintTokenDragPreview>;
  pings: BlueprintRadarPing[];
}

export type Solid3DHit =
  | { kind: "token"; token: BlueprintToken; floorId: string }
  | { kind: "door"; door: BlueprintDoor; floorId: string }
  | { kind: "cell"; x: number; y: number; walkable: boolean; revealed: boolean }
  | null;

export interface Solid3DController {
  resize(width: number, height: number, dpr: number): void;
  syncScene(input: Solid3DSyncInput): void;
  setCamera(camera: Holo3DCamera): void;
  render(nowMs: number): boolean;
  hitTest(sx: number, sy: number): Solid3DHit;
  getOverlayItems(): Solid3DOverlayLabel[];
  dispose(): void;
}

export function createSolid3DController(
  canvas: HTMLCanvasElement,
): Promise<Solid3DController>;
