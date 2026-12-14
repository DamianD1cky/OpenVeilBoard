import test from "node:test";
import assert from "node:assert/strict";
import {
  calibrateSquareGrid,
  normalizeCalibrationCells,
} from "../src/features/map/gridCalibration.ts";

const grid = {
  type: "square",
  sizePx: 60,
  offsetX: 0,
  offsetY: 0,
  unitPerCell: 5,
  unitLabel: "ft",
  opacity: 0.28,
  color: "#2b241c",
  measurement: "alternating",
};

test("两点定格保留非整数精度、比例尺与起点网格相位，不修改原配置", () => {
  const original = structuredClone(grid);
  const result = calibrateSquareGrid(
    { x: 103.25, y: 87.5 },
    { x: 354.5, y: 87.5 },
    5,
    grid,
  );
  assert.equal(result.error, null);
  assert.equal(result.grid.sizePx, 50.25);
  assert.equal(result.grid.offsetX, 2.75);
  assert.equal(result.grid.offsetY, 37.25);
  assert.equal(result.grid.measurement, "alternating");
  assert.equal(result.grid.unitPerCell, 5);
  assert.deepEqual(grid, original);
});

test("反向取点与负坐标相位归一化，跨格数可重新计算", () => {
  const forward = calibrateSquareGrid(
    { x: 35, y: 25 },
    { x: 335, y: 25 },
    5,
    grid,
  );
  const reverse = calibrateSquareGrid(
    { x: 335, y: 25 },
    { x: 35, y: 25 },
    5,
    grid,
  );
  assert.deepEqual(forward.grid, reverse.grid);
  const negative = calibrateSquareGrid(
    { x: -5, y: -15 },
    { x: 295, y: -15 },
    5,
    grid,
  );
  assert.equal(negative.grid.offsetX, 55);
  assert.equal(negative.grid.offsetY, 45);
  assert.equal(
    calibrateSquareGrid({ x: 35, y: 25 }, { x: 335, y: 25 }, 10, grid).grid
      .sizePx,
    30,
  );
});

test("拒绝过近、非同一横线及无效坐标，允许少量取点误差", () => {
  assert.match(
    calibrateSquareGrid({ x: 0, y: 0 }, { x: 10, y: 0 }, 5, grid).error,
    /太近/,
  );
  assert.match(
    calibrateSquareGrid({ x: 0, y: 0 }, { x: 250, y: 90 }, 5, grid).error,
    /同一横线/,
  );
  assert.equal(
    calibrateSquareGrid({ x: 0, y: 0 }, { x: 250, y: 4 }, 5, grid).error,
    null,
  );
  assert.match(
    calibrateSquareGrid({ x: NaN, y: 0 }, { x: 250, y: 0 }, 5, grid).error,
    /无效/,
  );
  assert.match(
    calibrateSquareGrid({ x: 0, y: 0 }, { x: Infinity, y: 0 }, 5, grid).error,
    /无效/,
  );
});

test("跨格数边界与无网格/六边形转方格安全处理", () => {
  assert.equal(normalizeCalibrationCells(0), 1);
  assert.equal(normalizeCalibrationCells(101), 100);
  assert.equal(normalizeCalibrationCells(2.6), 3);
  assert.equal(normalizeCalibrationCells(NaN), 5);
  for (const type of ["none", "hex-even-r"]) {
    const result = calibrateSquareGrid({ x: 0, y: 0 }, { x: 250, y: 0 }, 5, {
      ...grid,
      type,
      measurement: "hex",
    });
    assert.equal(result.grid.type, "square");
    assert.equal(result.grid.measurement, "chebyshev");
  }
});
