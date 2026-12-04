import { describe, it, expect } from "vitest";
import {
  askDim,
  boxAt,
  fitPPM,
  openingGuess,
  pickRounds,
  primaryDim,
  scoreGuess,
  viewReady,
  verdict,
  withinRatio,
} from "../../src/game";
import { GAME_ZERO_RATIO } from "../../src/config";

// Deterministic rng: a fixed cycle is enough to exercise the picks.
const seq = (...xs: number[]) => {
  let i = 0;
  return () => xs[i++ % xs.length];
};

// Art aspects default to matching the numbers exactly (perfect art).
const it_ = (
  id: string,
  length: number,
  height: number,
  width = height / 2,
  topAspect = length / width,
) => ({
  id,
  length,
  height,
  width,
  anchor: undefined,
  bboxAspect: length / height,
  topAspect,
});

const inv = [
  it_("trex", 12, 4.7, 2.25),
  it_("human", 0.43, 1.8, 0.58),
  it_("bus", 11, 4, 3.2),
  it_("elephant", 6, 4.25, 3.14),
  it_("chicken", 0.4, 0.35, 0.14),
  it_("banana", 0.2, 0.175, 0.04),
  it_("whale", 30, 6, 9.15),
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

  it("asks width from above on top rounds, and only with top-ready art", () => {
    const badTop = [
      ...inv,
      it_("brachio", 22, 12, 4.5, 3.17), // top art 35% off its numbers
    ];
    for (let s = 0; s < 20; s++) {
      const rng = seq((s * 0.173) % 1, 0.2, 0.8, 0.05, 0.55);
      for (const r of pickRounds(badTop, 8, rng, 1)) {
        if (r.mystery.id === "brachio") expect(r.view).toBe("side");
        if (r.view === "top") {
          expect(viewReady(r.mystery, "top")).toBe(true);
          expect(viewReady(r.reference, "top")).toBe(true);
          expect(askDim(r.mystery, r.view)).toBe("width");
        }
      }
    }
  });

  it("leaves an item out of side rounds when its side art disagrees", () => {
    const badSide = [...inv, { ...it_("tank", 9.77, 2.44, 3.66), bboxAspect: 3.05 }];
    for (let s = 0; s < 20; s++) {
      const rng = seq((s * 0.191) % 1, 0.4, 0.75, 0.15);
      for (const r of pickRounds(badSide, 8, rng, 0)) {
        expect(r.mystery.id).not.toBe("tank");
        expect(r.reference.id).not.toBe("tank");
      }
    }
  });

  it("lets an item play when the drawing spans the asked dimension, appendages aside", () => {
    // Antennas push the art 25% over the roof height, but length spans it.
    const tank = { ...it_("tank", 9.77, 2.44, 3.66), bboxAspect: 3.05, artExtent: { side: "length" as const } };
    expect(viewReady(tank, "side")).toBe(true);
    // A raised-neck pterosaur: only the wingspan spans the top drawing.
    const quetz = { ...it_("quetz", 5.5, 5.0, 10.5), topAspect: 0.85, artExtent: { top: "width" as const } };
    expect(viewReady(quetz, "top")).toBe(true);
    // Declared spanning dim isn't the asked one: no "how wide?" round.
    const spino = { ...it_("spino", 14, 4.6, 2.0), topAspect: 4.0, artExtent: { top: "length" as const } };
    expect(viewReady(spino, "top")).toBe(false);
  });

  it("never asks from above when the top chance is 0", () => {
    const rounds = pickRounds(inv, 5, seq(0.3, 0.7, 0.1, 0.9), 0);
    expect(rounds.every((r) => r.view === "side")).toBe(true);
  });

  it("skips items with no fair partner instead of forcing a lopsided round", () => {
    const lonely = [it_("whale", 30, 6), it_("banana", 0.2, 0.175)];
    expect(pickRounds(lonely, 5)).toEqual([]);
  });
});

describe("openingGuess", () => {
  it("depends only on the reference, within [½, 2]×", () => {
    const human = inv[1];
    expect(openingGuess(human, "side", () => 0)).toBeCloseTo(0.9);
    expect(openingGuess(human, "side", () => 0.5)).toBeCloseTo(1.8);
    expect(openingGuess(human, "side", () => 1)).toBeCloseTo(3.6);
    // top rounds start from the reference's width
    expect(openingGuess(human, "top", () => 0.5)).toBeCloseTo(0.58);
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

describe("viewReady without a declared extent", () => {
  it("trusts art only when both axes agree with the numbers", () => {
    expect(viewReady(it_("trex", 12, 4.7, 2.25, 5.32), "top")).toBe(true);
    expect(viewReady(it_("brachio", 22, 12, 4.5, 3.17), "top")).toBe(false);
    expect(viewReady(it_("blob", 1, 1, 1, NaN), "top")).toBe(false);
  });
});

describe("boxAt", () => {
  const shape = { width: 1, topAspect: 4 };
  it("scales uniformly from the asked dim using the side art aspect", () => {
    const trex = { length: 12, height: 4.7, bboxAspect: 2.5, ...shape };
    expect(boxAt(trex, "side", 6)).toEqual({ w: 6, h: 6 / 2.5 });
    const human = { length: 0.43, height: 1.8, bboxAspect: 0.25, ...shape };
    expect(boxAt(human, "side", 2)).toEqual({ w: 0.5, h: 2 });
  });

  it("top view: width runs up the screen, length along, via the top aspect", () => {
    const bus = { length: 11, height: 4, bboxAspect: 2.75, width: 3.2, topAspect: 3.4 };
    expect(boxAt(bus, "top", 2)).toEqual({ w: 2 * 3.4, h: 2 });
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
