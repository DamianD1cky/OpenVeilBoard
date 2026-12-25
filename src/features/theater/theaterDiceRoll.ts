import type { DiceCardSpec, DiceOutcomeBadge } from "./ir.ts";

export interface TheaterPhysicalDieSpec {
  sides: 4 | 6 | 8 | 10 | 12 | 20 | 100 | "F";
  value: number;
}

export interface TheaterDiceRollPayload {
  id: string;
  notation: string;
  preset: "ivory" | "obsidian" | "brass" | "jade";
  result: {
    total: number;
    dice: TheaterPhysicalDieSpec[];
  };
}

const SUPPORTED_SIDES = new Set([4, 6, 8, 10, 12, 20, 100]);

function hashString(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function makeRng(seedInput: string): () => number {
  let state = hashString(seedInput) || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function dicePresetForBadge(
  badge: DiceOutcomeBadge,
): "ivory" | "obsidian" | "brass" | "jade" {
  switch (badge) {
    case "crit":
      return "brass";
    case "success":
      return "jade";
    default:
      // Warm ivory contrasts crisply against dark moonlit / stormy tabletop felt
      return "ivory";
  }
}

/**
 * Parses a TRPG dice notation string (e.g. "1d100", "2d6+3", "1d20", "4dF")
 * and synthesizes deterministic physical die face results that sum to `total`
 * so OpenVeilBoard's cannon-es TableDiceLayer rolls and lands on the exact outcome.
 */
export function buildPhysicalDiceForCard(
  card: DiceCardSpec,
  seedKey: string,
): TheaterPhysicalDieSpec[] {
  const raw = (card.notation || "1d100").trim().toLowerCase();
  const fateMatch = raw.match(/^(\d*)df\s*([+-]\s*\d+)?$/i);
  const rand = makeRng(`${seedKey}|${card.actorId}|${card.notation}|${card.total}`);

  if (fateMatch) {
    const count = Math.max(1, Math.min(8, Number(fateMatch[1] || "4")));
    const mod = fateMatch[2] ? Number(fateMatch[2].replace(/\s+/g, "")) : 0;
    const targetSum = Math.max(-count, Math.min(count, Math.round(card.total - mod)));
    const vals = new Array<number>(count).fill(0);
    let current = 0;
    for (let guard = 0; guard < count * 4 && current !== targetSum; guard += 1) {
      const idx = Math.floor(rand() * count);
      if (current < targetSum && vals[idx] < 1) {
        vals[idx] += 1;
        current += 1;
      } else if (current > targetSum && vals[idx] > -1) {
        vals[idx] -= 1;
        current -= 1;
      }
    }
    return vals.map((value) => ({ sides: "F", value }));
  }

  const match = raw.match(/(\d*)d(\d+)\s*([+-]\s*\d+)?/i);
  const count = Math.max(1, Math.min(8, Number(match?.[1] || "1")));
  const parsedSides = Number(match?.[2] || "100");
  const mod = match?.[3] ? Number(match[3].replace(/\s+/g, "")) : 0;

  let sides: 4 | 6 | 8 | 10 | 12 | 20 | 100 = 100;
  if (SUPPORTED_SIDES.has(parsedSides)) {
    sides = parsedSides as 4 | 6 | 8 | 10 | 12 | 20 | 100;
  } else if (parsedSides <= 4) {
    sides = 4;
  } else if (parsedSides <= 6) {
    sides = 6;
  } else if (parsedSides <= 8) {
    sides = 8;
  } else if (parsedSides <= 10) {
    sides = 10;
  } else if (parsedSides <= 12) {
    sides = 12;
  } else if (parsedSides <= 20) {
    sides = 20;
  } else {
    sides = 100;
  }

  if (count === 1) {
    const val = Math.max(1, Math.min(sides, Math.round(card.total - mod)));
    return [{ sides, value: val }];
  }

  // Distribute `desiredSum` across `count` dice cleanly within [1..sides]
  const desiredSum = Math.max(
    count,
    Math.min(count * sides, Math.round(card.total - mod)),
  );
  const diceVals: number[] = [];
  let remaining = desiredSum;
  for (let i = 0; i < count; i += 1) {
    const left = count - 1 - i;
    const minVal = Math.max(1, remaining - left * sides);
    const maxVal = Math.min(sides, remaining - left);
    const span = Math.max(0, maxVal - minVal);
    const pick = minVal + Math.round(rand() * span);
    diceVals.push(pick);
    remaining -= pick;
  }
  return diceVals.map((value) => ({ sides, value }));
}

export function buildTheaterDiceRollPayload(
  rollId: string,
  cards: DiceCardSpec[],
): TheaterDiceRollPayload | null {
  if (!cards.length) return null;
  const dice = cards.flatMap((card, idx) =>
    buildPhysicalDiceForCard(card, `${rollId}#${idx}`),
  );
  if (!dice.length) return null;
  const primary = cards[0];
  return {
    id: rollId,
    notation:
      cards.length === 1
        ? primary.notation
        : cards.map((c) => c.notation).join(" + "),
    preset: dicePresetForBadge(primary.badge),
    result: {
      total: primary.total,
      dice,
    },
  };
}
