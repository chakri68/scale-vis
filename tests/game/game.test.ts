import { describe, it, expect } from "vitest";
import {
  boxAt,
  fitPPM,
  openingGuess,
  pickRounds,
  primaryDim,
  scoreGuess,
  verdict,
  withinRatio,
} from "../../src/game";
import { GAME_ZERO_RATIO } from "../../src/config";

// Deterministic rng: a fixed cycle is enough to exercise the picks.
const seq = (...xs: number[]) => {
  let i = 0;
  return () => xs[i++ % xs.length];
};

const it_ = (id: string, length: number, height: number) => ({
  id,
  length,
  height,
  anchor: undefined,
});

const inv = [
  it_("trex", 12, 4.7),
  it_("human", 0.43, 1.8),
  it_("bus", 11, 4),
  it_("elephant", 6, 4.25),
  it_("chicken", 0.4, 0.35),
  it_("banana", 0.2, 0.175),
  it_("whale", 30, 6),
];

describe("primaryDim", () => {
  it("uses the anchor, else the bigger side", () => {
    expect(primaryDim({ length: 0.43, height: 1.8 })).toBe("height");
    expect(primaryDim({ length: 12, height: 4.7 })).toBe("length");
    expect(primaryDim({ length: 22, height: 12, anchor: "height" })).toBe("height");
  });
});

describe("pickRounds", () => {
  it("never pairs an item with itself and keeps every pair fair", () => {
    for (let s = 0; s < 20; s++) {
      const rng = seq((s * 0.137) % 1, 0.42, 0.9, 0.05, 0.61);
      for (const r of pickRounds(inv, 5, rng)) {
        expect(r.mystery.id).not.toBe(r.reference.id);
        expect(withinRatio(r.mystery, r.reference)).toBe(true);
      }
    }
  });

  it("never repeats a mystery", () => {
    const rounds = pickRounds(inv, 5, seq(0.3, 0.7, 0.1, 0.9));
    const ids = rounds.map((r) => r.mystery.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("skips items with no fair partner instead of forcing a lopsided round", () => {
    const lonely = [it_("whale", 30, 6), it_("banana", 0.2, 0.175)];
    expect(pickRounds(lonely, 5)).toEqual([]);
  });
});

describe("openingGuess", () => {
  it("depends only on the reference, within [½, 2]×", () => {
    const human = inv[1];
    expect(openingGuess(human, () => 0)).toBeCloseTo(0.9);
    expect(openingGuess(human, () => 0.5)).toBeCloseTo(1.8);
    expect(openingGuess(human, () => 1)).toBeCloseTo(3.6);
  });
});

describe("scoreGuess", () => {
  it("is 100 for an exact guess", () => {
    expect(scoreGuess(12, 12).points).toBe(100);
  });

  it("is symmetric in log space: 2× too big costs the same as half", () => {
    expect(scoreGuess(24, 12).points).toBe(scoreGuess(6, 12).points);
  });

  it("hits 0 at the zero ratio and stays there", () => {
    expect(scoreGuess(12 * GAME_ZERO_RATIO, 12).points).toBe(0);
    expect(scoreGuess(12 / (GAME_ZERO_RATIO * 4), 12).points).toBe(0);
  });

  it("gets worse the further off you are", () => {
    const a = scoreGuess(13, 12).points;
    const b = scoreGuess(16, 12).points;
    const c = scoreGuess(20, 12).points;
    expect(a).toBeGreaterThan(b);
    expect(b).toBeGreaterThan(c);
  });

  it("reports the raw ratio for the readout", () => {
    expect(scoreGuess(9, 12).ratio).toBeCloseTo(0.75);
  });
});

describe("verdict", () => {
  it("tiers by points", () => {
    expect(verdict(100)).toBe("Bullseye!");
    expect(verdict(0)).toBe("Not even close");
  });
});

describe("boxAt", () => {
  it("scales uniformly from the primary dim using the art aspect", () => {
    const trex = { length: 12, height: 4.7, bboxAspect: 2.5 };
    expect(boxAt(trex, 6)).toEqual({ w: 6, h: 6 / 2.5 });
    const human = { length: 0.43, height: 1.8, bboxAspect: 0.25 };
    expect(boxAt(human, 2)).toEqual({ w: 0.5, h: 2 });
  });
});

describe("fitPPM", () => {
  it("is limited by whichever axis runs out first", () => {
    // wide: 20 m across 1000 px minus one 50 px gap -> 47.5 ppm; tall: 400/2 = 200
    expect(fitPPM([{ w: 10, h: 2 }, { w: 10, h: 1 }], { w: 1000, h: 400 }, 50)).toBeCloseTo(47.5);
    // tall: 400 / 8 = 50; wide: 1000 / 2 = 500
    expect(fitPPM([{ w: 1, h: 8 }, { w: 1, h: 1 }], { w: 1050, h: 400 }, 50)).toBeCloseTo(50);
  });
});
