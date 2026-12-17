export type MapGridType = "none" | "square" | "hex-even-r" | "hex-odd-r";

export type GridMeasurement =
  | "hex"
  | "chebyshev"
  | "alternating"
  | "euclidean";

export interface MapGridConfig {
  type: MapGridType;
  /** Width of one cell in world/image pixels. */
  sizePx: number;
  offsetX: number;
  offsetY: number;
  unitPerCell: number;
  unitLabel: string;
  opacity: number;
  color: string;
  measurement: GridMeasurement;
}

export interface TilePyramidSpec {
  tileSize: number;
  cols: number;
  rows: number;
  /** URL pattern prefix; tiles load at `${basePath}/${tx}_${ty}.jpg` */
  basePath: string;
  /** Optional in-memory tiled canvases for huge locally uploaded PNGs */
  memoryTiles?: Map<string, HTMLCanvasElement>;
}

export type TokenFaction = "player" | "enemy" | "neutral" | "objective";

export interface TokenItem {
  id: string;
  kind: "token";
  layer: "CHARACTER";
  label: string;
  subtitle?: string;
  faction: TokenFaction;
  color: string;
  /** Size in grid cells: 0.5, 1, 2, 3 */
  size: number;
  /** World image pixel coordinates */
  x: number;
  y: number;
  rotation: number;
  hp?: number;
  maxHp?: number;
  ac?: number;
  heat?: number;
  conditions?: string[];
  /** GM-only hidden token (translucent for GM, invisible to Players) */
  hidden?: boolean;
  locked?: boolean;
  /** Optional player user ID that owns and may move this token */
  ownerUserId?: string | null;
  /** Optional link to an OpenVeilBoard Clue Note ID */
  noteId?: string;
  /** Server-side row optimistic lock revision (cloud tactical maps) */
  revision?: number;
}

export type AoEKind = "blast" | "burst" | "cone" | "line";

export type DrawingShapeKind = "freehand" | "rect" | "circle" | "aoe";

export interface DrawingItem {
  id: string;
  kind: "drawing";
  layer: "DRAWING";
  shape: DrawingShapeKind;
  aoeKind?: AoEKind;
  color: string;
  opacity: number;
  strokeWidth: number;
  /** World pixel coordinates */
  x: number;
  y: number;
  x2?: number;
  y2?: number;
  points?: Array<{ x: number; y: number }>;
  label?: string;
  hidden?: boolean;
  locked?: boolean;
}

export interface PinItem {
  id: string;
  kind: "pin";
  layer: "NOTE";
  label: string;
  color: string;
  x: number;
  y: number;
  /** Jump directly to another map scene ID */
  targetMapId?: string;
  /** Or open a Clue Board note ID */
  noteId?: string;
  hidden?: boolean;
  locked?: boolean;
}

export type MapItem = TokenItem | DrawingItem | PinItem;

export interface FogShape {
  id: string;
  mode: "reveal" | "cover";
  shape: "rect" | "circle" | "polygon";
  points: Array<{ x: number; y: number }>;
}

export type DioramaSeasonId =
  | "spring"
  | "summer"
  | "autumn"
  | "winter"
  | "dusk";

export type DioramaRoofStyle =
  | "flat"
  | "gabled"
  | "hipped"
  | "tower"
  | "dome";

export type DioramaTerrainKind =
  | "water"
  | "sand"
  | "quay"
  | "plaza"
  | "road"
  | "grass"
  | "hill"
  | "canal";

export type DioramaTreeKind =
  | "oak"
  | "cypress"
  | "pine"
  | "olive"
  | "blossom";

export interface DioramaPoint2D {
  x: number;
  y: number;
}

export interface DioramaTerrainPatch {
  id: string;
  kind: DioramaTerrainKind;
  ring: DioramaPoint2D[];
  elevation: number;
  thickness?: number;
  color?: string;
  label?: string;
}

export interface DioramaBuilding {
  id: string;
  name?: string;
  kind:
    | "house"
    | "landmark"
    | "church"
    | "tower"
    | "tavern"
    | "dockhouse"
    | "shop";
  ring: DioramaPoint2D[];
  baseZ: number;
  height: number;
  levels: number;
  wallColor: string;
  roofStyle: DioramaRoofStyle;
  roofColor: string;
  roofPitch?: number;
  shutterColor?: string;
  awningColor?: string;
  awningStripeColor?: string;
  arcade?: boolean;
  chimney?: boolean;
  balcony?: boolean;
  roofTexture?: "terracotta" | "slate" | "plaster";
  windowGlow?: boolean;
  spireHeight?: number;
  beacon?: boolean;
}

export interface DioramaTree {
  id: string;
  x: number;
  y: number;
  baseZ: number;
  height: number;
  radius: number;
  kind: DioramaTreeKind;
  color: string;
  altColor?: string;
  deciduous?: boolean;
}

export interface DioramaBoat {
  id: string;
  x: number;
  y: number;
  angleDeg: number;
  length: number;
  width: number;
  hullColor: string;
  stripeColor: string;
  kind: "sailboat" | "skiff" | "barge";
  phase: number;
}

export interface DioramaProp {
  id: string;
  kind:
    | "lamp"
    | "umbrella"
    | "pier"
    | "bridge"
    | "fountain"
    | "crates"
    | "stairs"
    | "bollard";
  x: number;
  y: number;
  baseZ: number;
  angleDeg?: number;
  width?: number;
  length?: number;
  height?: number;
  steps?: number;
  color?: string;
  accentColor?: string;
}

export interface DioramaWalkerRoute {
  id: string;
  points: Array<{ x: number; y: number; z: number }>;
  speed: number;
  phase: number;
  coatColor: string;
  hatColor?: string;
  lantern?: boolean;
}

export interface DioramaCameraPreset {
  id: string;
  label: string;
  yaw: number;
  pitch: number;
  zoom: number;
  targetX: number;
  targetY: number;
  targetZ: number;
}

export interface DioramaSeasonConfig {
  id: DioramaSeasonId;
  label: string;
  note: string;
  paperTint: string;
  inkColor: string;
  waterColor: string;
  grassColor: string;
  sunAzimuthDeg: number;
  sunElevationDeg: number;
  ambientTint: string;
  ambientStrength: number;
  nightMode?: boolean;
  snowCover?: number;
  foliageShift?: string;
  particleKind?: "none" | "petals" | "leaves" | "snow" | "fog" | "fireflies";
}

export interface DioramaLegendEntry {
  id: string;
  label: string;
  detail: string;
  count: number;
  swatch: string;
  cameraId?: string;
}

export interface DioramaSceneData {
  code: string;
  region: string;
  place: string;
  coordinates: string;
  plotSize: number;
  slabDepth: number;
  northAngleDeg: number;
  defaultSeason: DioramaSeasonId;
  palette: {
    paper: string;
    ink: string;
    slabTop: string;
    slabSide: string;
    water: string;
    sand: string;
    quay: string;
    plaza: string;
    road: string;
    grass: string;
    hill: string;
  };
  terrains: DioramaTerrainPatch[];
  buildings: DioramaBuilding[];
  trees: DioramaTree[];
  boats: DioramaBoat[];
  props: DioramaProp[];
  walkers: DioramaWalkerRoute[];
  seasons: DioramaSeasonConfig[];
  cameras: DioramaCameraPreset[];
  legend: DioramaLegendEntry[];
}

export interface MapScene {
  id: string;
  sortOrder?: number;
  folder: string;
  title: string;
  subtitle: string;
  systemTag: string;
  width: number;
  height: number;
  renderMode?: "2d" | "diorama";
  diorama?: DioramaSceneData;
  playerSrc: string;
  gmSrc?: string;
  /** Persistent storage object path for cloud maps (keyed stably in LRU cache) */
  playerImagePath?: string;
  /** Persistent GM-only storage object path for cloud maps */
  gmImagePath?: string | null;
  /** Whether players can view this map scene */
  isUnlocked?: boolean;
  /** Optimistic lock revision for scene body (fog/drawings/pins/gmImagePath) */
  bodyRevision?: number;
  /** Original localStorage scene id for idempotent legacy import */
  legacyClientId?: string | null;
  /** Whether cloud body & tokens have been fetched for this scene */
  bodyLoaded?: boolean;
  tiles?: TilePyramidSpec;
  grid: MapGridConfig;
  fogEnabled: boolean;
  fogShapes: FogShape[];
  items: MapItem[];
}

export type MapTool =
  | "select"
  | "orbit"
  | "pan"
  | "ruler"
  | "ping"
  | "draw-freehand"
  | "draw-rect"
  | "draw-circle"
  | "aoe-blast"
  | "aoe-burst"
  | "aoe-cone"
  | "aoe-line"
  | "fog-reveal"
  | "fog-cover"
  | "pin"
  | "grid-calibrate";

export interface MapPing {
  id: string;
  x: number;
  y: number;
  color: string;
  sender: string;
  createdAt: number;
}

export interface TacticalMapSnapshot {
  scenes: MapScene[];
  activeSceneId: string;
  canUndo: boolean;
  canRedo: boolean;
  pings: MapPing[];
  repositoryMode: "supabase" | "local";
  loading: boolean;
  error: string | null;
  legacyImportAvailable: boolean;
  legacyImportCount: number;
  legacyImporting: boolean;
}

export interface TacticalMapSceneHeader {
  id: string;
  campaignId: string;
  sortOrder: number;
  folder: string;
  title: string;
  subtitle: string;
  systemTag: string;
  width: number;
  height: number;
  playerImagePath: string;
  grid: MapGridConfig;
  isUnlocked: boolean;
  bodyRevision: number;
  legacyClientId: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface TacticalMapSceneBody {
  gmImagePath: string | null;
  fogEnabled: boolean;
  fogShapes: FogShape[];
  drawings: DrawingItem[];
  pins: PinItem[];
}

export interface TacticalMapSceneDetail {
  scene: TacticalMapSceneHeader;
  body: TacticalMapSceneBody;
  tokens: TokenItem[];
}

export interface CreateTacticalMapSceneInput {
  title: string;
  subtitle?: string;
  folder?: string;
  systemTag?: string;
  width: number;
  height: number;
  grid?: MapGridConfig;
  isUnlocked?: boolean;
  sortOrder?: number;
  fogEnabled?: boolean;
  legacyClientId?: string | null;
}

export interface UpdateTacticalMapScenePatch {
  sortOrder?: number;
  folder?: string;
  title?: string;
  subtitle?: string;
  systemTag?: string;
  width?: number;
  height?: number;
  playerImagePath?: string;
  grid?: MapGridConfig;
  isUnlocked?: boolean;
}

export interface SaveTacticalMapBodyInput {
  gmImagePath?: string | null;
  fogEnabled: boolean;
  fogShapes: FogShape[];
  drawings: DrawingItem[];
  pins: PinItem[];
}

export interface TacticalMapSyncEvent {
  catalogRev: number;
  updatedSceneId: string | null;
  bodyRev: number;
  tokensRev: number;
}

export interface TacticalTokenDragPayload {
  sceneId: string;
  tokenId: string;
  x: number;
  y: number;
  senderId: string;
}

export interface TacticalPingPayload {
  sceneId: string;
  x: number;
  y: number;
  color: string;
  sender: string;
  senderId?: string;
}

export interface TacticalMapSubscriptionHandlers {
  onSync?: (event: TacticalMapSyncEvent) => void;
  onTokenDrag?: (payload: TacticalTokenDragPayload) => void;
  onPing?: (payload: TacticalPingPayload) => void;
  onReconnect?: () => void;
}

export interface LegacyTacticalMapSceneInput {
  legacyClientId: string;
  title: string;
  subtitle: string;
  folder: string;
  systemTag: string;
  width: number;
  height: number;
  grid: MapGridConfig;
  isUnlocked: boolean;
  fogEnabled: boolean;
  fogShapes: FogShape[];
  drawings: DrawingItem[];
  pins: PinItem[];
  tokens: TokenItem[];
}

export interface TacticalMapImportResult {
  idMap: Record<string, string>;
  importedCount: number;
  skippedCount: number;
}

export interface TacticalMapRepository {
  readonly mode: "supabase" | "local";
  listScenes(asPlayer?: boolean): Promise<TacticalMapSceneHeader[]>;
  getSceneDetail(
    sceneId: string,
    asPlayer?: boolean,
  ): Promise<TacticalMapSceneDetail | null>;
  listTokens(sceneId: string, asPlayer?: boolean): Promise<TokenItem[]>;
  createScene(
    meta: CreateTacticalMapSceneInput,
  ): Promise<TacticalMapSceneHeader>;
  updateScene(
    sceneId: string,
    patch: UpdateTacticalMapScenePatch,
  ): Promise<{ scene: TacticalMapSceneHeader; supersededPaths: string[] }>;
  deleteScene(
    sceneId: string,
  ): Promise<{ deletedSceneId: string; supersededPaths: string[] }>;
  saveSceneBody(
    sceneId: string,
    expectedBodyRev: number,
    body: SaveTacticalMapBodyInput,
  ): Promise<{ bodyRevision: number; supersededPaths: string[] }>;
  upsertToken(
    sceneId: string,
    token: Partial<TokenItem> & { id?: string },
  ): Promise<TokenItem>;
  deleteToken(tokenId: string): Promise<void>;
  moveToken(
    tokenId: string,
    x: number,
    y: number,
    expectedRevision: number,
  ): Promise<TokenItem>;
  uploadMapImage(
    sceneId: string,
    kind: "player" | "gm",
    file: Blob,
  ): Promise<{ storagePath: string; width: number; height: number }>;
  removeStoragePaths(paths: readonly string[]): Promise<void>;
  resolveImageUrl(path: string): Promise<string>;
  evictImageUrl(path: string): void;
  importLegacyMaps(
    scenes: LegacyTacticalMapSceneInput[],
  ): Promise<TacticalMapImportResult>;
  subscribe(handlers: TacticalMapSubscriptionHandlers): () => void;
  broadcastTokenDrag(payload: TacticalTokenDragPayload): void;
  broadcastPing(payload: TacticalPingPayload): void;
  getSyncRevisions(): {
    catalogRev: number;
    bodyRev: number;
    tokensRev: number;
  };
  dispose(): void;
}
