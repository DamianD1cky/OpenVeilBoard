import test from "node:test";
import assert from "node:assert/strict";
import {
  SCROLL_DICE_SURFACE_OFFSET,
  TableDiceLayer,
  resolveDiceRollSurface,
} from "../src/scene/TableDiceLayer.js";

const COUNTER_STATE = {
  layout: {
    indentWidth: 3.4,
    indentHeight: 2.1,
    indentDepth: 0.059,
  },
  floorY: -0.0574,
  zone: { x: 0.9, z: -0.5, width: 0.6, height: 0.5 },
  slot: { x: 0, z: -1.1 },
};

const SCROLL_BOUNDS = {
  floorY: 0.382,
  width: 3.12,
  height: 1.88,
  centerX: 0,
  centerZ: 0.015,
  screenWidth: 3.3,
  screenHeight: 2.04,
  topZ: -1.0,
  deploy: 1,
};

function makeMockDiceEnv({ active = false, peek = false } = {}) {
  const state = { active, peek };
  const counterListeners = new Set();
  let pulseCount = 0;
  const fakeCard = {
    object: { position: { x: 0, y: COUNTER_STATE.floorY, z: 0 } },
    pulse() {
      pulseCount += 1;
    },
  };
  const ctx = {
    app: {
      size: { width: 1440, height: 900 },
      onFrame() {
        return () => {};
      },
      invalidate() {},
    },
    counter: {
      get: () => COUNTER_STATE,
      subscribe(fn) {
        counterListeners.add(fn);
        return () => counterListeners.delete(fn);
      },
    },
    counterObject: { slotModule: { open() {} } },
    mapProjection: {
      mounted: true,
      getPlaneBounds: () => SCROLL_BOUNDS,
    },
    getMapProjectionState: () => state,
  };
  const field = {
    cards: new Map([["c1", fakeCard]]),
  };
  return {
    ctx,
    field,
    mapState: state,
    getPulseCount: () => pulseCount,
    triggerResize: () => {
      for (const fn of counterListeners) fn();
    },
  };
}

function makeRoll(id, value = 4) {
  return {
    id,
    notation: "1d6",
    label: "检定",
    result: {
      total: value,
      dice: [{ sides: 6, value }],
    },
  };
}

test("resolveDiceRollSurface routes rolls to elevated scroll only when fully unrolled", () => {
  const tabletop = resolveDiceRollSurface({
    counterState: COUNTER_STATE,
    mapProjectionState: { active: false, peek: false },
    mapPlaneBounds: SCROLL_BOUNDS,
    mapMounted: true,
  });
  assert.equal(tabletop.layer, "tabletop");
  assert.equal(tabletop.floorY, COUNTER_STATE.floorY);
  assert.equal(tabletop.width, COUNTER_STATE.layout.indentWidth);
  assert.deepEqual(tabletop.zone, COUNTER_STATE.zone);
  assert.equal(tabletop.pulseCards, true);

  const peeking = resolveDiceRollSurface({
    counterState: COUNTER_STATE,
    mapProjectionState: { active: true, peek: true },
    mapPlaneBounds: SCROLL_BOUNDS,
    mapMounted: true,
  });
  assert.equal(peeking.layer, "tabletop");

  const unmounted = resolveDiceRollSurface({
    counterState: COUNTER_STATE,
    mapProjectionState: { active: true, peek: false },
    mapPlaneBounds: SCROLL_BOUNDS,
    mapMounted: false,
  });
  assert.equal(unmounted.layer, "tabletop");

  const scroll = resolveDiceRollSurface({
    counterState: COUNTER_STATE,
    mapProjectionState: { active: true, peek: false },
    mapPlaneBounds: SCROLL_BOUNDS,
    mapMounted: true,
  });
  assert.equal(scroll.layer, "scroll");
  assert.equal(scroll.floorY, SCROLL_BOUNDS.floorY + SCROLL_DICE_SURFACE_OFFSET);
  assert.equal(scroll.width, SCROLL_BOUNDS.width);
  assert.equal(scroll.height, SCROLL_BOUNDS.height);
  assert.equal(scroll.centerX, SCROLL_BOUNDS.centerX);
  assert.equal(scroll.centerZ, SCROLL_BOUNDS.centerZ);
  assert.equal(scroll.zone, null);
  assert.equal(scroll.pulseCards, false);
});

test("TableDiceLayer lands, docks, and clears dice on the white scroll plane without disturbing tabletop cards", () => {
  const prevMatchMedia = globalThis.window?.matchMedia;
  const prevWindow = globalThis.window;
  globalThis.window = {
    ...(prevWindow ?? {}),
    matchMedia: () => ({ matches: true }),
  };
  try {
    const env = makeMockDiceEnv({ active: true, peek: false });
    const settledRolls = [];
    const layer = new TableDiceLayer(env.ctx, env.field, (roll) =>
      settledRolls.push(roll.id),
    );

    layer.throw(makeRoll("scroll-roll-1", 5), "ivory");
    assert.equal(layer.surfaceLayer, "scroll");
    assert.equal(layer.state, "settled");
    assert.equal(layer.dice.length, 1);

    const die = layer.dice[0];
    const expectedFloor = SCROLL_BOUNDS.floorY + SCROLL_DICE_SURFACE_OFFSET;
    assert.ok(
      die.group.position.y > expectedFloor,
      `expected die on scroll (${die.group.position.y}) > ${expectedFloor}`,
    );
    assert.ok(
      die.group.position.y < expectedFloor + 0.35,
      `expected die settled near scroll floor, got ${die.group.position.y}`,
    );
    assert.equal(env.getPulseCount(), 0, "scroll dice must not pulse clue cards underneath");

    // Docking keeps dice elevated on the white scroll corner
    layer.tidyToCorner();
    assert.equal(layer.state, "docked");
    assert.ok(
      die.dockPos.y > expectedFloor,
      `expected docked die on scroll (${die.dockPos.y}) > ${expectedFloor}`,
    );
    assert.ok(
      die.dockPos.x >= SCROLL_BOUNDS.centerX - SCROLL_BOUNDS.width / 2 &&
        die.dockPos.x <= SCROLL_BOUNDS.centerX + SCROLL_BOUNDS.width / 2,
    );
    assert.ok(
      die.dockPos.z >= SCROLL_BOUNDS.centerZ - SCROLL_BOUNDS.height / 2 &&
        die.dockPos.z <= SCROLL_BOUNDS.centerZ + SCROLL_BOUNDS.height / 2,
    );

    // Re-rolling on the same scroll layer reuses the die in place on the scroll
    layer.throw(makeRoll("scroll-roll-2", 2), "ivory");
    assert.equal(layer.surfaceLayer, "scroll");
    assert.equal(layer.dice[0], die);
    assert.ok(die.group.position.y > expectedFloor);

    // Retracting the scroll clears scroll-layer dice cleanly
    layer.clearLayer("scroll", true);
    assert.equal(layer.dice.length, 0);
    assert.equal(layer.state, "idle");
    assert.equal(layer.surfaceLayer, "tabletop");

    // Rolling while retracted lands on the lower tabletop plane
    env.mapState.active = false;
    layer.throw(makeRoll("table-roll-1", 6), "ivory");
    assert.equal(layer.surfaceLayer, "tabletop");
    assert.equal(layer.dice.length, 1);
    const tableDie = layer.dice[0];
    assert.ok(
      tableDie.group.position.y > COUNTER_STATE.floorY &&
        tableDie.group.position.y < SCROLL_BOUNDS.floorY,
      `expected tabletop die between ${COUNTER_STATE.floorY} and ${SCROLL_BOUNDS.floorY}, got ${tableDie.group.position.y}`,
    );

    // clearLayer("scroll") must NOT touch tabletop dice
    layer.clearLayer("scroll", true);
    assert.equal(layer.dice.length, 1);
    assert.equal(layer.dice[0], tableDie);

    // Pulling down scroll and rolling again must NOT scoop-reuse tabletop dice; launches fresh on scroll
    env.mapState.active = true;
    env.mapState.peek = false;
    layer.throw(makeRoll("scroll-roll-3", 3), "ivory");
    assert.equal(layer.surfaceLayer, "scroll");
    assert.equal(layer.dice.length, 1);
    assert.notEqual(layer.dice[0], tableDie);
    assert.ok(layer.dice[0].group.position.y > expectedFloor);

    layer.dispose();
  } finally {
    if (prevWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = prevWindow;
      if (prevMatchMedia !== undefined) {
        globalThis.window.matchMedia = prevMatchMedia;
      }
    }
  }
});
