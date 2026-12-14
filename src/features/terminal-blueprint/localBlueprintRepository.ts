import { redactFloorForPlayer } from "./autoTileKernel.ts";
import {
  createEmptyBitset,
  decodeBitsetBase64,
  encodeBitsetBase64,
  getGridBit,
} from "./bitset.ts";
import {
  createDemoBlueprintBundle,
  type DemoBlueprintBundle,
} from "./demoFixtures.ts";
import {
  BLUEPRINT_ERROR_CODES,
  BLUEPRINT_GRID_MAX_H,
  BLUEPRINT_GRID_MAX_W,
  BLUEPRINT_GRID_MIN_H,
  BLUEPRINT_GRID_MIN_W,
  BLUEPRINT_MAX_DOORS,
  BLUEPRINT_MAX_FLOORS_PER_MAP,
  BLUEPRINT_MAX_LABELS,
  BLUEPRINT_MAX_MAPS,
  BLUEPRINT_MAX_STAMPS,
  BLUEPRINT_MAX_TOKENS,
  type BlueprintCatalog,
  type BlueprintFloorBodyPayload,
  type BlueprintFloorHeader,
  type BlueprintFloorSnapshot,
  type BlueprintMap,
  type BlueprintRepository,
  type BlueprintToken,
  type SaveBlueprintFloorMetaInput,
  type SaveBlueprintMapInput,
  type SaveBlueprintTokenInput,
} from "./types.ts";

function isQuotaError(cause: unknown): boolean {
  if (!cause || typeof cause !== "object") return false;
  const err = cause as { name?: string; code?: number; message?: string };
  return (
    err.name === "QuotaExceededError" ||
    err.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    err.code === 22 ||
    err.code === 1014 ||
    /quota/i.test(String(err.message ?? ""))
  );
}

export function createLocalBlueprintRepository(
  campaignId: string,
  actorId = "demo",
  storage?: Storage,
): BlueprintRepository {
  const key = `veilboard:demo-blueprints:${campaignId}`;
  const getStore = (): Storage | null =>
    storage ?? (typeof localStorage !== "undefined" ? localStorage : null);

  const read = (): DemoBlueprintBundle => {
    const store = getStore();
    if (store) {
      try {
        const raw = store.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw) as DemoBlueprintBundle;
          if (parsed && Array.isArray(parsed.maps) && parsed.floors) {
            return parsed;
          }
        }
      } catch {}
    }
    const seeded = createDemoBlueprintBundle(campaignId, actorId);
    if (store) {
      try {
        store.setItem(key, JSON.stringify(seeded));
      } catch {}
    }
    return seeded;
  };

  const write = (bundle: DemoBlueprintBundle) => {
    const store = getStore();
    if (!store) return;
    try {
      store.setItem(key, JSON.stringify(bundle));
    } catch (cause) {
      if (isQuotaError(cause)) {
        const err = new Error(BLUEPRINT_ERROR_CODES.STORAGE_QUOTA_EXCEEDED);
        (err as Error & { code?: string }).code =
          BLUEPRINT_ERROR_CODES.STORAGE_QUOTA_EXCEEDED;
        throw err;
      }
      throw cause;
    }
  };

  return {
    async listCatalog(): Promise<BlueprintCatalog> {
      const bundle = read();
      return {
        catalogRev: bundle.catalogRev,
        maps: [...bundle.maps].sort((a, b) => a.sortOrder - b.sortOrder),
        floorHeaders: [...bundle.floorHeaders].sort(
          (a, b) => a.sortOrder - b.sortOrder,
        ),
      };
    },

    async getFloor(
      floorId: string,
      asPlayer = false,
    ): Promise<BlueprintFloorSnapshot> {
      const bundle = read();
      const floor = bundle.floors[floorId];
      if (!floor) throw new Error(BLUEPRINT_ERROR_CODES.NOT_FOUND);
      const clone: BlueprintFloorSnapshot = JSON.parse(JSON.stringify(floor));
      clone.floorRev = bundle.floorRev;
      return asPlayer ? redactFloorForPlayer(clone) : clone;
    },

    async saveMap(input: SaveBlueprintMapInput) {
      const bundle = read();
      const title = input.title.trim();
      if (!title || title.length > 60) {
        throw new Error(BLUEPRINT_ERROR_CODES.INVALID_BODY);
      }
      const now = new Date().toISOString();
      let saved: BlueprintMap;
      if (!input.mapId) {
        if (bundle.maps.length >= BLUEPRINT_MAX_MAPS) {
          throw new Error(BLUEPRINT_ERROR_CODES.TOO_LARGE);
        }
        saved = {
          id: crypto.randomUUID(),
          campaignId,
          title,
          sortOrder: input.sortOrder ?? bundle.maps.length,
          isUnlocked: input.isUnlocked ?? false,
          updatedAt: now,
        };
        bundle.maps.push(saved);
      } else {
        const existing = bundle.maps.find((m) => m.id === input.mapId);
        if (!existing) throw new Error(BLUEPRINT_ERROR_CODES.NOT_FOUND);
        existing.title = title;
        if (typeof input.sortOrder === "number") existing.sortOrder = input.sortOrder;
        if (typeof input.isUnlocked === "boolean") existing.isUnlocked = input.isUnlocked;
        existing.updatedAt = now;
        saved = { ...existing };
      }
      bundle.catalogRev += 1;
      write(bundle);
      return { map: saved, catalogRev: bundle.catalogRev };
    },

    async deleteMap(mapId: string) {
      const bundle = read();
      const idx = bundle.maps.findIndex((m) => m.id === mapId);
      if (idx < 0) throw new Error(BLUEPRINT_ERROR_CODES.NOT_FOUND);
      bundle.maps.splice(idx, 1);
      const removedFloorIds = new Set(
        bundle.floorHeaders.filter((f) => f.mapId === mapId).map((f) => f.id),
      );
      bundle.floorHeaders = bundle.floorHeaders.filter((f) => f.mapId !== mapId);
      for (const fid of removedFloorIds) delete bundle.floors[fid];
      bundle.catalogRev += 1;
      write(bundle);
      return { deletedMapId: mapId, catalogRev: bundle.catalogRev };
    },

    async saveFloorMeta(input: SaveBlueprintFloorMetaInput) {
      const bundle = read();
      const map = bundle.maps.find((m) => m.id === input.mapId);
      if (!map) throw new Error(BLUEPRINT_ERROR_CODES.NOT_FOUND);
      const code = input.code.trim().toUpperCase();
      const title = input.title.trim();
      if (!code || code.length > 12 || !title || title.length > 60) {
        throw new Error(BLUEPRINT_ERROR_CODES.INVALID_BODY);
      }
      const now = new Date().toISOString();
      let saved: BlueprintFloorHeader;
      if (!input.floorId) {
        const gridW = input.gridW ?? 64;
        const gridH = input.gridH ?? 48;
        if (
          gridW < BLUEPRINT_GRID_MIN_W ||
          gridW > BLUEPRINT_GRID_MAX_W ||
          gridH < BLUEPRINT_GRID_MIN_H ||
          gridH > BLUEPRINT_GRID_MAX_H
        ) {
          throw new Error(BLUEPRINT_ERROR_CODES.TOO_LARGE);
        }
        const siblings = bundle.floorHeaders.filter((f) => f.mapId === input.mapId);
        if (siblings.length >= BLUEPRINT_MAX_FLOORS_PER_MAP) {
          throw new Error(BLUEPRINT_ERROR_CODES.TOO_LARGE);
        }
        if (siblings.some((f) => f.code === code)) {
          throw new Error(BLUEPRINT_ERROR_CODES.DUPLICATE_CODE);
        }
        saved = {
          id: crypto.randomUUID(),
          mapId: input.mapId,
          campaignId,
          code,
          title,
          sortOrder: input.sortOrder ?? siblings.length,
          isUnlocked: input.isUnlocked ?? false,
          gridW,
          gridH,
          revision: 1,
          updatedAt: now,
        };
        bundle.floorHeaders.push(saved);
        const zero = encodeBitsetBase64(createEmptyBitset(gridW, gridH), gridW, gridH);
        bundle.floors[saved.id] = {
          floorRev: bundle.floorRev,
          header: { ...saved },
          walkableBitsB64: zero,
          revealedBitsB64: zero,
          doors: [],
          stamps: [],
          labels: [],
          tokens: [],
        };
      } else {
        const existing = bundle.floorHeaders.find(
          (f) => f.id === input.floorId && f.mapId === input.mapId,
        );
        if (!existing) throw new Error(BLUEPRINT_ERROR_CODES.NOT_FOUND);
        if (
          bundle.floorHeaders.some(
            (f) =>
              f.mapId === input.mapId &&
              f.id !== input.floorId &&
              f.code === code,
          )
        ) {
          throw new Error(BLUEPRINT_ERROR_CODES.DUPLICATE_CODE);
        }
        existing.code = code;
        existing.title = title;
        if (typeof input.sortOrder === "number") existing.sortOrder = input.sortOrder;
        if (typeof input.isUnlocked === "boolean") existing.isUnlocked = input.isUnlocked;
        existing.updatedAt = now;
        saved = { ...existing };
        if (bundle.floors[saved.id]) {
          bundle.floors[saved.id].header = { ...saved };
        }
      }
      bundle.catalogRev += 1;
      write(bundle);
      return { floorHeader: saved, catalogRev: bundle.catalogRev };
    },

    async deleteFloor(floorId: string) {
      const bundle = read();
      const idx = bundle.floorHeaders.findIndex((f) => f.id === floorId);
      if (idx < 0) throw new Error(BLUEPRINT_ERROR_CODES.NOT_FOUND);
      bundle.floorHeaders.splice(idx, 1);
      delete bundle.floors[floorId];
      bundle.catalogRev += 1;
      write(bundle);
      return { deletedFloorId: floorId, catalogRev: bundle.catalogRev };
    },

    async saveFloorBody(
      floorId: string,
      expectedRevision: number,
      body: BlueprintFloorBodyPayload,
    ) {
      const bundle = read();
      const header = bundle.floorHeaders.find((f) => f.id === floorId);
      const floor = bundle.floors[floorId];
      if (!header || !floor) throw new Error(BLUEPRINT_ERROR_CODES.NOT_FOUND);
      if (header.revision !== expectedRevision) {
        throw new Error(BLUEPRINT_ERROR_CODES.CONFLICT);
      }
      if (
        body.doors.length > BLUEPRINT_MAX_DOORS ||
        body.stamps.length > BLUEPRINT_MAX_STAMPS ||
        body.labels.length > BLUEPRINT_MAX_LABELS
      ) {
        throw new Error(BLUEPRINT_ERROR_CODES.TOO_LARGE);
      }
      // Validate bitset lengths
      decodeBitsetBase64(body.walkableBitsB64, header.gridW, header.gridH);
      decodeBitsetBase64(body.revealedBitsB64, header.gridW, header.gridH);

      header.revision += 1;
      header.updatedAt = new Date().toISOString();
      floor.header = { ...header };
      floor.walkableBitsB64 = body.walkableBitsB64;
      floor.revealedBitsB64 = body.revealedBitsB64;
      floor.doors = body.doors;
      floor.stamps = body.stamps;
      floor.labels = body.labels;
      bundle.floorRev += 1;
      floor.floorRev = bundle.floorRev;
      write(bundle);
      return {
        floorId,
        revision: header.revision,
        floorRev: bundle.floorRev,
      };
    },

    async saveToken(input: SaveBlueprintTokenInput) {
      const bundle = read();
      const floor = bundle.floors[input.floorId];
      if (!floor) throw new Error(BLUEPRINT_ERROR_CODES.NOT_FOUND);
      const { gridW, gridH } = floor.header;
      if (
        !Number.isFinite(input.x) ||
        !Number.isFinite(input.y) ||
        input.x < 0 ||
        input.x > gridW ||
        input.y < 0 ||
        input.y > gridH
      ) {
        throw new Error(BLUEPRINT_ERROR_CODES.OUT_OF_BOUNDS);
      }
      let saved: BlueprintToken;
      if (!input.tokenId) {
        if (floor.tokens.length >= BLUEPRINT_MAX_TOKENS) {
          throw new Error(BLUEPRINT_ERROR_CODES.TOO_LARGE);
        }
        saved = {
          id: crypto.randomUUID(),
          floorId: input.floorId,
          ownerUserId: input.ownerUserId ?? null,
          kind: input.kind,
          label: input.label.trim(),
          glyph: input.glyph.trim().slice(0, 4),
          isHidden: input.isHidden ?? false,
          x: input.x,
          y: input.y,
          revision: 1,
        };
        floor.tokens.push(saved);
      } else {
        const existing = floor.tokens.find((t) => t.id === input.tokenId);
        if (!existing) throw new Error(BLUEPRINT_ERROR_CODES.NOT_FOUND);
        existing.ownerUserId = input.ownerUserId ?? null;
        existing.kind = input.kind;
        existing.label = input.label.trim();
        existing.glyph = input.glyph.trim().slice(0, 4);
        existing.isHidden = input.isHidden ?? false;
        existing.x = input.x;
        existing.y = input.y;
        existing.revision += 1;
        saved = { ...existing };
      }
      bundle.floorRev += 1;
      floor.floorRev = bundle.floorRev;
      write(bundle);
      return { token: saved, floorRev: bundle.floorRev };
    },

    async deleteToken(tokenId: string) {
      const bundle = read();
      for (const floor of Object.values(bundle.floors)) {
        const idx = floor.tokens.findIndex((t) => t.id === tokenId);
        if (idx >= 0) {
          floor.tokens.splice(idx, 1);
          bundle.floorRev += 1;
          floor.floorRev = bundle.floorRev;
          write(bundle);
          return { deletedTokenId: tokenId, floorRev: bundle.floorRev };
        }
      }
      throw new Error(BLUEPRINT_ERROR_CODES.NOT_FOUND);
    },

    async moveToken(
      tokenId: string,
      x: number,
      y: number,
      expectedRevision: number,
    ) {
      const bundle = read();
      for (const floor of Object.values(bundle.floors)) {
        const token = floor.tokens.find((t) => t.id === tokenId);
        if (!token) continue;
        const { gridW, gridH } = floor.header;
        if (
          !Number.isFinite(x) ||
          !Number.isFinite(y) ||
          x < 0 ||
          x > gridW ||
          y < 0 ||
          y > gridH
        ) {
          throw new Error(BLUEPRINT_ERROR_CODES.OUT_OF_BOUNDS);
        }
        if (token.revision !== expectedRevision) {
          throw new Error(BLUEPRINT_ERROR_CODES.TOKEN_CONFLICT);
        }
        // Keep demo validation light for GM; validate cell if needed
        void getGridBit;
        token.x = x;
        token.y = y;
        token.revision += 1;
        bundle.floorRev += 1;
        floor.floorRev = bundle.floorRev;
        write(bundle);
        return { token: { ...token }, floorRev: bundle.floorRev };
      }
      throw new Error(BLUEPRINT_ERROR_CODES.NOT_FOUND);
    },

    subscribeLocal(onExternalChange: () => void) {
      if (typeof window === "undefined") return () => {};
      const handler = (event: StorageEvent) => {
        if (event.key === key) onExternalChange();
      };
      window.addEventListener("storage", handler);
      return () => window.removeEventListener("storage", handler);
    },
  };
}
