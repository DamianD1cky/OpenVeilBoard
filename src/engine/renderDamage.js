import { Box3, Vector3 } from "./math.js";
import { captureRenderItem, sameRenderInputs } from "./renderInputs.js";

const MAX_DAMAGE_RATIO = 0.6;
const MAX_REGIONS = 8;
const MAX_PARTITION_INPUTS = 256;
const vertex = new Vector3();
const viewBounds = new Box3();

export function canMeasureDamage({ object, material }) {
  if (object.isInstancedMesh) return Boolean(object.instanceDamage);
  const hooks = material.hooks;
  return !material.map?.isVideoTexture && !hooks?.clip &&
    (!hooks?.vertex || hooks.key === "drop-dock-cue");
}

function worldBounds({ object, geometry }) {
  const bounds = new Box3();
  const positions = geometry.attributes.position;
  if (!positions) return bounds;
  if (object.isSkinnedMesh && object.skeleton) {
    for (let index = 0; index < positions.count; index++) {
      object.getVertexPosition(index, vertex).applyMatrix4(object.matrixWorld);
      bounds.expandByPoint(vertex);
    }
    return bounds;
  }
  return bounds.setFromBufferAttribute(positions).applyMatrix4(object.matrixWorld);
}

function itemKey(item) {
  return item.group ? `${item.object.id}:${item.geometry.groups.indexOf(item.group)}` : item.object;
}

export class RenderDamage {
  constructor() {
    this.items = null;
    this.inputs = [];
    this.scratch = [];
    this.projectionRevision = 0;
  }

  reset() {
    if (!this.items) return;
    this.items = null;
    this.inputs = [];
  }

  update(draws, inputs, mode) {
    if (draws.some((item) => !canMeasureDamage(item))) {
      this.reset();
      return null;
    }
    const current = new Map();
    const geometry = [];
    const casters = [];
    const changedBatches = new Set();
    const receivers = new Box3();
    const include = (entry) => {
      if (entry.bounds.isEmpty()) return;
      geometry.push(entry.bounds);
      if (entry.casts) casters.push(entry.bounds);
    };
    for (const item of draws) {
      if (item.object.instanceDamage) {
        for (const [key, instance] of item.object.instanceDamage) {
          const previous = this.items?.get(key);
          let entry = previous;
          if (!entry || entry.instanceVersion !== instance.version) {
            entry = { bounds: instance.bounds, casts: item.object.castShadow, instanceVersion: instance.version, batch: item.object };
            if (!previous) changedBatches.add(item.object);
            if (previous) include(previous);
            include(entry);
          }
          receivers.union(entry.bounds);
          current.set(key, entry);
        }
        continue;
      }
      const key = itemKey(item);
      const previous = this.items?.get(key);
      const values = this.scratch;
      values.length = 0;
      captureRenderItem(values, item, mode);
      let entry = previous;
      if (!previous || !sameRenderInputs(values, previous.values)) {
        entry = { bounds: worldBounds(item), casts: item.object.castShadow, values };
        this.scratch = [];
        if (previous) include(previous);
        include(entry);
      }
      receivers.union(entry.bounds);
      current.set(key, entry);
    }
    for (const [key, entry] of this.items ?? []) {
      if (!current.has(key)) {
        include(entry);
        if (entry.batch) changedBatches.add(entry.batch);
      }
    }
    const reusable = this.items && sameRenderInputs(inputs, this.inputs);
    if (!reusable) this.projectionRevision++;
    this.items = current;
    this.inputs = inputs;
    if (!reusable) return null;
    const appearance = mode === "color" && changedBatches.size
      ? [...current.values()].filter((entry) => changedBatches.has(entry.batch)).map((entry) => entry.bounds)
      : [];
    return { geometry, casters, receivers, appearance };
  }

  intersects(item, camera, width, height, region) {
    if (item.object.instanceDamage) {
      for (const key of item.object.instanceDamage.keys()) {
        if (this.intersectsEntry(key, camera, width, height, region)) return true;
      }
      return false;
    }
    return this.intersectsEntry(itemKey(item), camera, width, height, region);
  }

  intersectsEntry(key, camera, width, height, region) {
    const entry = this.items?.get(key);
    if (!entry) return true;
    if (entry.revision !== this.projectionRevision) {
      entry.revision = this.projectionRevision;
      entry.rectangles = new Map();
    }
    const size = `${width}x${height}`;
    if (!entry.rectangles.has(size)) {
      entry.rectangles.set(size, projectDamage(entry.bounds, camera, width, height, 3));
    }
    const bounds = entry.rectangles.get(size);
    if (bounds === null) return true;
    return Boolean(bounds.length && overlaps(bounds, region));
  }
}

export function projectDamage(bounds, camera, width, height, paddingX = 0, paddingY = paddingX) {
  if (bounds.isEmpty()) return [];
  viewBounds.copy(bounds).applyMatrix4(camera.matrixWorldInverse);
  if (camera.isPerspectiveCamera && -viewBounds.max.z <= camera.near) return null;
  viewBounds.applyMatrix4(camera.projectionMatrix);
  const minX = Math.max(0, Math.floor((viewBounds.min.x + 1) * width / 2 - paddingX));
  const maxX = Math.min(width, Math.ceil((viewBounds.max.x + 1) * width / 2 + paddingX));
  const minY = Math.max(0, Math.floor((1 - viewBounds.max.y) * height / 2 - paddingY));
  const maxY = Math.min(height, Math.ceil((1 - viewBounds.min.y) * height / 2 + paddingY));
  if (![minX, minY, maxX, maxY].every(Number.isFinite)) return null;
  if (maxX <= minX || maxY <= minY) return [];
  return [minX, minY, maxX - minX, maxY - minY];
}

function inflateRegion(region, width, height, paddingX, paddingY) {
  if (!region.length) return region;
  const [x, y, regionWidth, regionHeight] = region;
  const left = Math.max(0, Math.floor(x - paddingX));
  const top = Math.max(0, Math.floor(y - paddingY));
  const right = Math.min(width, Math.ceil(x + regionWidth + paddingX));
  const bottom = Math.min(height, Math.ceil(y + regionHeight + paddingY));
  return [left, top, right - left, bottom - top];
}

function unionRegions(first, second) {
  const left = Math.min(first[0], second[0]);
  const top = Math.min(first[1], second[1]);
  const right = Math.max(first[0] + first[2], second[0] + second[2]);
  const bottom = Math.max(first[1] + first[3], second[1] + second[3]);
  return [left, top, right - left, bottom - top];
}

function overlaps(first, second) {
  return first[0] < second[0] + second[2] && first[0] + first[2] > second[0] &&
    first[1] < second[1] + second[3] && first[1] + first[3] > second[1];
}

function rectangleArea(rect) {
  return rect[2] * rect[3];
}

export function regionArea(regions) {
  return regions.reduce((area, rect) => area + rectangleArea(rect), 0);
}

function overlapArea(first, second) {
  const width = Math.min(first[0] + first[2], second[0] + second[2]) - Math.max(first[0], second[0]);
  const height = Math.min(first[1] + first[3], second[1] + second[3]) - Math.max(first[1], second[1]);
  return Math.max(0, width) * Math.max(0, height);
}

function findSplit(rectangles, bounds) {
  if (rectangles.length < 2) return null;
  let best = null;
  const area = rectangleArea(bounds);
  for (const axis of [0, 1]) {
    const across = 1 - axis;
    const extent = axis + 2;
    const crossExtent = across + 2;
    const edge = (rect) => rect[axis] + rect[extent];
    const starts = [...rectangles].sort((first, second) => first[axis] - second[axis]);
    const ends = [...rectangles].sort((first, second) => edge(first) - edge(second));
    const cuts = [...new Set(rectangles.flatMap((rect) => [rect[axis], edge(rect)]))].sort((first, second) => first - second);
    const suffix = new Array(ends.length + 1);
    suffix[ends.length] = [Infinity, Infinity, -Infinity];
    for (let index = ends.length - 1; index >= 0; index--) {
      const rect = ends[index];
      const [minStart, minAcross, maxAcross] = suffix[index + 1];
      suffix[index] = [Math.min(rect[axis], minStart), Math.min(rect[across], minAcross),
        Math.max(rect[across] + rect[crossExtent], maxAcross)];
    }
    let startIndex = 0;
    let endIndex = 0;
    let leftEnd = -Infinity;
    let leftAcrossMin = Infinity;
    let leftAcrossMax = -Infinity;
    for (const cut of cuts) {
      while (startIndex < starts.length && starts[startIndex][axis] < cut) {
        const rect = starts[startIndex++];
        leftEnd = Math.max(leftEnd, edge(rect));
        leftAcrossMin = Math.min(leftAcrossMin, rect[across]);
        leftAcrossMax = Math.max(leftAcrossMax, rect[across] + rect[crossExtent]);
      }
      while (endIndex < ends.length && edge(ends[endIndex]) <= cut) endIndex++;
      if (!startIndex || endIndex === ends.length) continue;
      const [rightStart, rightAcrossMin, rightAcrossMax] = suffix[endIndex];
      const leftArea = (Math.min(cut, leftEnd) - bounds[axis]) * (leftAcrossMax - leftAcrossMin);
      const rightArea = (edge(bounds) - Math.max(cut, rightStart)) * (rightAcrossMax - rightAcrossMin);
      const saving = area - leftArea - rightArea;
      const largestChild = Math.max(leftArea, rightArea);
      if (saving > (best?.saving ?? 0) ||
        (best && saving === best.saving && largestChild < best.largestChild)) {
        best = { axis, cut, saving, largestChild };
      }
    }
  }
  return best;
}

function partitionDamage(rectangles, splitCost) {
  const makeLeaf = (items) => {
    const bounds = items.reduce(unionRegions);
    return { items, bounds, split: findSplit(items, bounds) };
  };
  const leaves = [makeLeaf(rectangles)];
  while (leaves.length < MAX_REGIONS) {
    let bestIndex = -1;
    let bestSaving = splitCost;
    for (let index = 0; index < leaves.length; index++) {
      const saving = leaves[index].split?.saving ?? 0;
      if (saving > bestSaving) {
        bestIndex = index;
        bestSaving = saving;
      }
    }
    if (bestIndex < 0) break;
    const { items, split: { axis, cut } } = leaves[bestIndex];
    const extent = axis + 2;
    const left = [];
    const right = [];
    for (const rect of items) {
      const start = rect[axis];
      const end = start + rect[extent];
      if (end <= cut) left.push(rect);
      else if (start >= cut) right.push(rect);
      else {
        const before = [...rect];
        const after = [...rect];
        before[extent] = cut - start;
        after[axis] = cut;
        after[extent] = end - cut;
        left.push(before);
        right.push(after);
      }
    }
    leaves.splice(bestIndex, 1, makeLeaf(left), makeLeaf(right));
  }
  return leaves.map(({ bounds }) => bounds);
}

export function packDamageRegions(rectangles, width, height) {
  const packed = [];
  const source = [];
  let addedArea = false;
  for (let rectangle of rectangles) {
    if (!rectangle) return null;
    if (!rectangle.length) continue;
    source.push(rectangle);
    for (let index = 0; index < packed.length;) {
      if (overlaps(rectangle, packed[index])) {
        const merged = unionRegions(rectangle, packed[index]);
        if (rectangleArea(merged) > rectangleArea(rectangle) + rectangleArea(packed[index]) - overlapArea(rectangle, packed[index])) {
          addedArea = true;
        }
        rectangle = merged;
        packed.splice(index, 1);
        index = 0;
      } else {
        index++;
      }
    }
    packed.push(rectangle);
  }
  const limit = width * height * MAX_DAMAGE_RATIO;
  const packedArea = regionArea(packed);
  const baseline = packed.length <= MAX_REGIONS && packedArea <= limit ? packed : null;
  const needsPartition = (addedArea || packed.length > MAX_REGIONS) && source.length <= MAX_PARTITION_INPUTS;
  if (!needsPartition) return baseline;
  const splitCost = Math.max(1, width * height * 0.003);
  const partitioned = partitionDamage(source, splitCost);
  const partitionedArea = regionArea(partitioned);
  if (partitionedArea > limit) return baseline;
  return !baseline || partitionedArea + partitioned.length * splitCost < packedArea + packed.length * splitCost
    ? partitioned : baseline;
}

function shadowBounds(casters, minimumY, lamp) {
  if (casters.isEmpty() || !lamp) return new Box3();
  const direction = new Vector3().setFromMatrixPosition(lamp.target.matrixWorld)
    .sub(new Vector3().setFromMatrixPosition(lamp.matrixWorld)).normalize();
  if (direction.y >= -0.001) return null;
  const { camera, mapSize, normalBias, bias } = lamp.shadow;
  const filter = 4 * Math.max((camera.right - camera.left) / mapSize.x, (camera.top - camera.bottom) / mapSize.y);
  const padding = filter + Math.abs(normalBias) + Math.abs(bias) * (camera.far - camera.near);
  const volume = casters.clone().expandByScalar(padding);
  const distance = Math.max(0, volume.max.y - minimumY + padding) / -direction.y;
  return volume.union(volume.clone().translate(direction.multiplyScalar(distance)));
}

export function interactionRegions(changes, camera, lamp, width, height, prepass, aoRadius) {
  if (!changes) return null;
  const { geometry, casters, receivers, appearance = [] } = changes;
  const screenDamage = [...geometry, ...appearance].map((bounds) => projectDamage(bounds, camera, width, height, 3));
  for (const bounds of casters) {
    const shadow = shadowBounds(bounds, receivers.min.y, lamp);
    if (!shadow) return null;
    screenDamage.push(projectDamage(shadow, camera, width, height, 3));
  }
  let depth = [];
  let ao = [];
  if (prepass && geometry.length) {
    if (!Number.isFinite(aoRadius) || aoRadius < 0) return null;
    const depthDamage = geometry.map((bounds) => projectDamage(bounds, camera, prepass.width, prepass.height, 2));
    if (depthDamage.some((bounds) => bounds === null)) return null;
    const nearest = -viewBounds.copy(receivers).applyMatrix4(camera.matrixWorldInverse).max.z;
    if (nearest <= camera.near || !camera.isPerspectiveCamera) return null;
    const projection = camera.projectionMatrix.elements;
    const padX = Math.abs(projection[0]) * prepass.width * aoRadius / (2 * nearest) + 2;
    const padY = Math.abs(projection[5]) * prepass.height * aoRadius / (2 * nearest) + 2;
    const aoDamage = depthDamage.map((rect) => inflateRegion(rect, prepass.width, prepass.height, padX, padY));
    const scaleX = width / prepass.width;
    const scaleY = height / prepass.height;
    for (const rect of aoDamage) {
      if (!rect.length) continue;
      const mapped = [rect[0] * scaleX, rect[1] * scaleY, rect[2] * scaleX, rect[3] * scaleY];
      screenDamage.push(inflateRegion(mapped, width, height, 2 * scaleX, 2 * scaleY));
    }
    depth = packDamageRegions(depthDamage, prepass.width, prepass.height);
    ao = packDamageRegions(aoDamage, prepass.width, prepass.height);
  }
  const beauty = packDamageRegions(screenDamage, width, height);
  return beauty ? { beauty, depth, ao } : null;
}
