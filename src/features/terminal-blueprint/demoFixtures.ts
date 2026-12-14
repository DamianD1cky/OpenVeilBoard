import { isValidDoorSlot } from "./autoTileKernel.ts";
import {
  createEmptyBitset,
  encodeBitsetBase64,
  fillRectBits,
  setGridBit,
} from "./bitset.ts";
import type {
  BlueprintDoor,
  BlueprintFloorHeader,
  BlueprintFloorSnapshot,
  BlueprintLabel,
  BlueprintMap,
  BlueprintStamp,
  BlueprintToken,
} from "./types.ts";

export interface DemoBlueprintBundle {
  catalogRev: number;
  floorRev: number;
  maps: BlueprintMap[];
  floorHeaders: BlueprintFloorHeader[];
  floors: Record<string, BlueprintFloorSnapshot>;
}

export function createDemoBlueprintBundle(
  campaignId: string,
  actorId = "demo",
): DemoBlueprintBundle {
  const now = new Date().toISOString();
  const mapId = `demo-bp-map-${campaignId}`;
  const floorB1Id = `demo-bp-b1-${campaignId}`;
  const floorB2Id = `demo-bp-b2-${campaignId}`;

  // B1: 48x32 Cold War Subway Concourse & Airlock Sector
  const w1 = 48;
  const h1 = 32;
  const walk1 = createEmptyBitset(w1, h1);
  const rev1 = createEmptyBitset(w1, h1);

  // Main symmetrical concourse
  fillRectBits(walk1, w1, h1, 16, 11, 31, 20, 1);
  // Two structural pillars inside concourse
  fillRectBits(walk1, w1, h1, 19, 14, 20, 17, 0);
  fillRectBits(walk1, w1, h1, 27, 14, 28, 17, 0);
  // West airlock & entrance corridor
  fillRectBits(walk1, w1, h1, 5, 13, 14, 18, 1);
  // East security room (separated by 1-cell door wall at x=32)
  fillRectBits(walk1, w1, h1, 33, 12, 42, 19, 1);
  // North subway tunnel + track bay (separated by 1-cell wall at y=10)
  fillRectBits(walk1, w1, h1, 6, 4, 41, 9, 1);
  // South generator vault (separated by 1-cell wall at y=21)
  fillRectBits(walk1, w1, h1, 19, 22, 28, 27, 1);
  // North-south connecting shaft slots at y=10 and y=21 (leaving door cells at (23,10), (23,21), (15,15), (32,15))
  // Ensure clean 1-cell doorway slots:
  // West door (15, 15): left (14,15)=1, right (16,15)=1, up (15,14)=0, down (15,16)=0
  setGridBit(walk1, w1, h1, 15, 15, 0);
  // East door (32, 15): left (31,15)=1, right (33,15)=1
  setGridBit(walk1, w1, h1, 32, 15, 0);
  // North door (23, 10): up (23,9)=1, down (23,11)=1
  setGridBit(walk1, w1, h1, 23, 10, 0);
  // South door (23, 21): up (23,20)=1, down (23,22)=1
  setGridBit(walk1, w1, h1, 23, 21, 0);

  // Reveal entrance + main concourse + border walls, keep east security & south vault under fog
  fillRectBits(rev1, w1, h1, 4, 10, 32, 21, 1);
  fillRectBits(rev1, w1, h1, 15, 8, 32, 11, 1);

  const rawDoors1: Array<{ id: string; x: number; y: number; state: BlueprintDoor["state"] }> = [
    { id: "demo-door-w", x: 15, y: 15, state: "open" },
    { id: "demo-door-e", x: 32, y: 15, state: "locked" },
    { id: "demo-door-n", x: 23, y: 10, state: "closed" },
    { id: "demo-door-s", x: 23, y: 21, state: "locked" },
  ];
  const doors1: BlueprintDoor[] = rawDoors1
    .map((item) => {
      const orient = isValidDoorSlot(w1, h1, walk1, item.x, item.y);
      return orient
        ? { id: item.id, x: item.x, y: item.y, orientation: orient, state: item.state }
        : null;
    })
    .filter((d): d is BlueprintDoor => Boolean(d));

  const stamps1: BlueprintStamp[] = [
    { id: "st-rail-1", kind: "rail", x: 12, y: 6, rotation: 0 },
    { id: "st-rail-2", kind: "rail", x: 16, y: 6, rotation: 0 },
    { id: "st-rail-3", kind: "rail", x: 20, y: 6, rotation: 0 },
    { id: "st-rail-4", kind: "rail", x: 24, y: 6, rotation: 0 },
    { id: "st-rail-5", kind: "rail", x: 28, y: 6, rotation: 0 },
    { id: "st-rail-6", kind: "rail", x: 32, y: 6, rotation: 0 },
    { id: "st-elev-1", kind: "elevator", x: 8, y: 15, rotation: 0 },
    { id: "st-stairs-1", kind: "stairs", x: 24, y: 18, rotation: 90 },
    { id: "st-cam-1", kind: "camera", x: 17, y: 12, rotation: 0 },
    { id: "st-vent-1", kind: "vent", x: 30, y: 12, rotation: 0 },
    { id: "st-gen-1", kind: "generator", x: 24, y: 25, rotation: 0 },
    { id: "st-rad-1", kind: "radiation", x: 38, y: 15, rotation: 0 },
    { id: "st-alarm-1", kind: "alarm", x: 31, y: 15, rotation: 0 },
    { id: "st-crate-1", kind: "crate", x: 12, y: 17, rotation: 0 },
  ];

  const labels1: BlueprintLabel[] = [
    { id: "lbl-1", text: "7号站厅 · CONCOURSE", x: 24, y: 13.5, size: "md" },
    { id: "lbl-2", text: "西气闸 AIRLOCK", x: 9.5, y: 14, size: "sm" },
    { id: "lbl-3", text: "3号轨道 LINE-3", x: 23.5, y: 5, size: "sm" },
    { id: "lbl-4", text: "防辐射封锁室", x: 37.5, y: 13.5, size: "sm" },
    { id: "lbl-5", text: "备用发电机房", x: 23.5, y: 23.5, size: "sm" },
  ];

  const tokens1: BlueprintToken[] = [
    {
      id: "demo-tok-pc-1",
      floorId: floorB1Id,
      ownerUserId: actorId,
      kind: "pc",
      label: "勘探员-01",
      glyph: "A1",
      isHidden: false,
      x: 11.5,
      y: 15.5,
      revision: 1,
    },
    {
      id: "demo-tok-obj-1",
      floorId: floorB1Id,
      ownerUserId: null,
      kind: "objective",
      label: "控台终端",
      glyph: "TX",
      isHidden: false,
      x: 24.5,
      y: 15.5,
      revision: 1,
    },
    {
      id: "demo-tok-threat-1",
      floorId: floorB1Id,
      ownerUserId: null,
      kind: "threat",
      label: "潜伏哨兵",
      glyph: "!!",
      isHidden: true,
      x: 36.5,
      y: 16.5,
      revision: 1,
    },
  ];

  // B2: 48x32 Deep Bunker Core (locked by default for PL)
  const w2 = 48;
  const h2 = 32;
  const walk2 = createEmptyBitset(w2, h2);
  const rev2 = createEmptyBitset(w2, h2);
  fillRectBits(walk2, w2, h2, 14, 8, 33, 23, 1);
  fillRectBits(walk2, w2, h2, 20, 13, 27, 18, 0);
  fillRectBits(walk2, w2, h2, 6, 13, 12, 18, 1);
  fillRectBits(walk2, w2, h2, 35, 13, 41, 18, 1);
  fillRectBits(rev2, w2, h2, 13, 7, 34, 24, 1);

  const doors2: BlueprintDoor[] = [
    { id: "demo-b2-d1", x: 13, y: 15, orientation: "v", state: "locked" },
    { id: "demo-b2-d2", x: 34, y: 15, orientation: "v", state: "closed" },
  ];
  const stamps2: BlueprintStamp[] = [
    { id: "b2-st-1", kind: "elevator", x: 16, y: 15, rotation: 0 },
    { id: "b2-st-2", kind: "generator", x: 23, y: 10, rotation: 0 },
    { id: "b2-st-3", kind: "radiation", x: 24, y: 21, rotation: 0 },
    { id: "b2-st-4", kind: "alarm", x: 32, y: 15, rotation: 0 },
  ];
  const labels2: BlueprintLabel[] = [
    { id: "b2-lbl-1", text: "B2 反应堆环廊", x: 24, y: 9.2, size: "md" },
    { id: "b2-lbl-2", text: "冷战档案库", x: 38, y: 15.5, size: "sm" },
  ];
  const tokens2: BlueprintToken[] = [
    {
      id: "demo-tok-b2-1",
      floorId: floorB2Id,
      ownerUserId: null,
      kind: "threat",
      label: "异常体-07",
      glyph: "X7",
      isHidden: true,
      x: 24.5,
      y: 20.5,
      revision: 1,
    },
  ];

  const map: BlueprintMap = {
    id: mapId,
    campaignId,
    title: "7 号地铁掩体",
    sortOrder: 0,
    isUnlocked: true,
    updatedAt: now,
  };
  const headerB1: BlueprintFloorHeader = {
    id: floorB1Id,
    mapId,
    campaignId,
    code: "B1",
    title: "站厅与气闸扇区",
    sortOrder: 0,
    isUnlocked: true,
    gridW: w1,
    gridH: h1,
    revision: 1,
    updatedAt: now,
  };
  const headerB2: BlueprintFloorHeader = {
    id: floorB2Id,
    mapId,
    campaignId,
    code: "B2",
    title: "深层反应堆环廊",
    sortOrder: 1,
    isUnlocked: false,
    gridW: w2,
    gridH: h2,
    revision: 1,
    updatedAt: now,
  };

  return {
    catalogRev: 1,
    floorRev: 1,
    maps: [map],
    floorHeaders: [headerB1, headerB2],
    floors: {
      [floorB1Id]: {
        floorRev: 1,
        header: headerB1,
        walkableBitsB64: encodeBitsetBase64(walk1, w1, h1),
        revealedBitsB64: encodeBitsetBase64(rev1, w1, h1),
        doors: doors1,
        stamps: stamps1,
        labels: labels1,
        tokens: tokens1,
      },
      [floorB2Id]: {
        floorRev: 1,
        header: headerB2,
        walkableBitsB64: encodeBitsetBase64(walk2, w2, h2),
        revealedBitsB64: encodeBitsetBase64(rev2, w2, h2),
        doors: doors2,
        stamps: stamps2,
        labels: labels2,
        tokens: tokens2,
      },
    },
  };
}
