import test from "node:test";
import assert from "node:assert/strict";
import * as library from "@dice-roller/rpg-dice-roller";
import {
  evaluateDice,
  validateDiceNotation,
} from "../src/features/dice/engine.ts";
import { DICE_FORMULA_EXAMPLES } from "../src/features/dice/formulaExamples.ts";

const examples = [
  { notation: "2d20kh1", values: [4, 18], kept: [18], total: 18 },
  { notation: "2d20kl1", values: [4, 18], kept: [4], total: 4 },
  { notation: "3d6kh1", values: [2, 6, 4], kept: [6], total: 6 },
  { notation: "3d6kl1", values: [2, 6, 4], kept: [2], total: 2 },
  { notation: "4d6kh3", values: [1, 3, 5, 6], kept: [3, 5, 6], total: 14 },
  { notation: "5d10kl2", values: [9, 2, 7, 1, 5], kept: [1, 2], total: 3 },
  { notation: "2d20kh1+5", values: [4, 18], kept: [18], total: 23 },
  { notation: "4d6dl1", values: [1, 3, 5, 6], kept: [3, 5, 6], total: 14 },
];

function fixedRoll(context, notation, values) {
  let draws = 0;
  context.mock.method(crypto, "getRandomValues", (buffer) => {
    assert.ok(draws < values.length, "unexpected extra random draw");
    buffer[0] = values[draws++] - 1;
    return buffer;
  });
  const previous = library.NumberGenerator.generator.engine;
  const outcome = evaluateDice(notation, library);
  assert.equal(library.NumberGenerator.generator.engine, previous);
  assert.equal(draws, values.length);
  assert.deepEqual(
    outcome.dice.map((die) => die.value),
    values,
  );
  return outcome;
}

test("all selectable formula examples have regression fixtures", () => {
  assert.deepEqual(
    DICE_FORMULA_EXAMPLES.map((example) => example.notation),
    examples.map((example) => example.notation),
  );
});

for (const example of examples) {
  test(`${example.notation} keeps the right dice and total`, (context) => {
    assert.equal(validateDiceNotation(example.notation), example.notation);
    library.Parser.parse(example.notation);
    const outcome = fixedRoll(context, example.notation, example.values);
    assert.equal(outcome.total, example.total);
    assert.deepEqual(
      outcome.dice
        .filter((die) => die.kept)
        .map((die) => die.value)
        .sort((left, right) => left - right),
      example.kept,
    );
    for (const die of outcome.dice) {
      assert.equal(die.flags.includes("d"), !die.kept);
    }
    assert.ok(outcome.detail.length > 0);
  });
}

for (const notation of ["4d6kh2", "4d6kl2"]) {
  test(`${notation} keeps exactly two dice when values tie`, (context) => {
    const outcome = fixedRoll(context, notation, [5, 5, 5, 5]);
    assert.equal(outcome.total, 10);
    assert.equal(outcome.dice.filter((die) => die.kept).length, 2);
  });
}

test("selection works across dice groups with a negative modifier", (context) => {
  const outcome = fixedRoll(context, "2d20kl1+3d6kh2-2", [4, 18, 1, 3, 6]);
  assert.equal(outcome.total, 11);
  assert.deepEqual(
    outcome.dice.map((die) => die.sides),
    [20, 20, 6, 6, 6],
  );
  assert.deepEqual(
    outcome.dice.map((die) => die.kept),
    [true, false, false, true, true],
  );
});

test("selection formulas retain quantity and length safety limits", () => {
  assert.equal(validateDiceNotation(" 2d20 kl1 + 5 "), "2d20kl1+5");
  for (const notation of [
    "0d20kh1",
    "101d6kl1",
    "60d6kh1+60d6kl1",
    "2d1001kh1",
  ]) {
    assert.throws(() => validateDiceNotation(notation));
  }
});
