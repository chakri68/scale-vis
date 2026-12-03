// game/ — PURE logic for the "guess the size" mode: who faces whom, how a guess
// scores, how the stage frames it. Same contract as scale/: no DOM, imports
// nothing but config (+ type-only shapes), so it's unit-testable in node.
import {
  GAME_MAX_RATIO,
  GAME_ZERO_RATIO,
} from "../config";
import type { Item } from "../data/schema";

export type Rng = () => number;
export type PrimaryDim = "length" | "height";

type Sized = Pick<Item, "length" | "height" | "anchor">;
type Shaped = Sized & Pick<Item, "bboxAspect">;

export interface Round<T = Item> {
  mystery: T; // the one you resize
  reference: T; // the one drawn at its true size, labelled
}

/** The dimension a round asks about: the item's anchor, else its bigger side. */
export const primaryDim = (i: Sized): PrimaryDim =>
  i.anchor ?? (i.length >= i.height ? "length" : "height");

export const primaryMeters = (i: Sized): number => i[primaryDim(i)];

const extent = (i: Sized) => Math.max(i.length, i.height);

/** Fair pairing: neither item more than GAME_MAX_RATIO× the other. */
export function withinRatio(a: Sized, b: Sized): boolean {
  const r = extent(a) / extent(b);
  return r <= GAME_MAX_RATIO && r >= 1 / GAME_MAX_RATIO;
}

function shuffle<T>(xs: readonly T[], rng: Rng): T[] {
  const out = xs.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Up to `n` rounds. Every mystery is distinct; references are fresh where the
 * inventory allows (never an earlier mystery, whose size you've just been told)
 * and fall back to any fair partner otherwise. Items with no fair partner are
 * skipped, so the result can be shorter than `n` on a tiny inventory.
 */
export function pickRounds<T extends Sized & { id: string }>(
  items: readonly T[],
  n: number,
  rng: Rng = Math.random,
): Round<T>[] {
  const rounds: Round<T>[] = [];
  const used = new Set<string>();
  for (const mystery of shuffle(items, rng)) {
    if (rounds.length >= n) break;
    const fair = items.filter(
      (r) => r.id !== mystery.id && withinRatio(r, mystery),
    );
    if (fair.length === 0) continue;
    const fresh = fair.filter((r) => !used.has(r.id));
    const pool = fresh.length > 0 ? fresh : fair;
    const reference = pool[Math.floor(rng() * pool.length)];
    used.add(mystery.id).add(reference.id);
    rounds.push({ mystery, reference });
  }
  return rounds;
}

/**
 * A starting size for the mystery that carries no information about the
 * answer: the reference's own primary size, times a random factor in [½, 2].
 */
export function openingGuess(reference: Sized, rng: Rng = Math.random): number {
  return primaryMeters(reference) * Math.pow(2, rng() * 2 - 1);
}

export interface Score {
  ratio: number; // guess / truth
  points: number; // 0..100
}

/** Log-error score: 100 when exact, 0 at GAME_ZERO_RATIO× off either way. */
export function scoreGuess(guess: number, truth: number): Score {
  const ratio = guess / truth;
  const err = Math.abs(Math.log(ratio)) / Math.log(GAME_ZERO_RATIO);
  return { ratio, points: Math.round(100 * Math.max(0, 1 - err)) };
}

export function verdict(points: number): string {
  if (points >= 95) return "Bullseye!";
  if (points >= 85) return "Spot on";
  if (points >= 70) return "Close";
  if (points >= 45) return "In the ballpark";
  if (points > 0) return "Way off";
  return "Not even close";
}

/** One emoji per round for the share string. */
export function scoreEmoji(points: number): string {
  return points >= 85 ? "🟩" : points >= 45 ? "🟨" : "🟥";
}

/**
 * Real-world drawn box (meters) of an item at a given primary size. Uniform
 * scale only: the other axis comes from the ART aspect, so nothing stretches.
 */
export function boxAt(item: Shaped, primary: number): { w: number; h: number } {
  return primaryDim(item) === "length"
    ? { w: primary, h: primary / item.bboxAspect }
    : { w: primary * item.bboxAspect, h: primary };
}

/**
 * One ppm that fits every box side by side (fixed px gaps) inside `avail`.
 * Same min-of-both-axes reasoning as scale/basePPM.
 */
export function fitPPM(
  boxes: { w: number; h: number }[],
  avail: { w: number; h: number },
  gapPx: number,
): number {
  if (boxes.length === 0) return 1;
  const sumW = boxes.reduce((s, b) => s + b.w, 0);
  const maxH = Math.max(...boxes.map((b) => b.h));
  const gaps = (boxes.length - 1) * gapPx;
  return Math.min(Math.max(avail.w - gaps, 1) / sumW, Math.max(avail.h, 1) / maxH);
}
