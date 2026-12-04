// game/ — PURE logic for the "guess the size" mode: who faces whom, how a guess
// scores, how the stage frames it. Same contract as scale/: no DOM, imports
// nothing but config (+ type-only shapes), so it's unit-testable in node.
import { ASPECT_TOLERANCE, GAME_MAX_RATIO, GAME_ZERO_RATIO } from "../config";
import type { Category, Item } from "../data/schema";

export type Rng = () => number;
// Rounds are always side-on and ask the item's primary dim (length or height).
export type AskDim = "length" | "height";

type Sized = Pick<Item, "length" | "height" | "anchor">;
type Gameable = Sized & Pick<Item, "bboxAspect" | "artExtent">;

export interface Round<T = Item> {
  mystery: T; // the one you resize
  reference: T; // the one drawn at its true size, labelled
}

/** The dimension a round asks about: the item's anchor, else its bigger side. */
export const askDim = (i: Sized): AskDim =>
  i.anchor ?? (i.length >= i.height ? "length" : "height");

export const askMeters = (i: Sized): number => i[askDim(i)];

/** Words for the prompt: "how long / tall". */
export const askWord = (dim: AskDim): string => (dim === "length" ? "long" : "tall");

/** Largest drawn extent: what makes an item a smudge or a giant. */
const extent = (i: Sized) => Math.max(i.length, i.height);

/** Fair pairing: neither item more than GAME_MAX_RATIO× the other. */
export function withinRatio(a: Sized, b: Sized): boolean {
  const r = extent(a) / extent(b);
  return r <= GAME_MAX_RATIO && r >= 1 / GAME_MAX_RATIO;
}

const artMatches = (art: number, data: number) =>
  Number.isFinite(art) && Math.abs(art - data) / data <= ASPECT_TOLERANCE;

/**
 * Whether an item makes a fair round. A round draws the item scaled by the
 * dimension it asks about, so that dimension has to run edge to edge in the
 * side drawing; the other axis is free to include antennas, tails or a
 * different pose (scale/view.ts).
 *   - artExtent.side declared: fair iff it names the asked dimension
 *   - otherwise: both axes must agree with the numbers (no spanning dim is
 *     known, so we only trust a drawing that matches them all)
 */
export function gameReady(i: Gameable): boolean {
  const declared = i.artExtent?.side;
  if (declared) return declared === askDim(i);
  return artMatches(i.bboxAspect, i.length / i.height);
}

/** Items in the chosen themes; an empty selection means every theme. */
export function inThemes<T extends { category: Category }>(
  items: readonly T[],
  themes: ReadonlySet<Category>,
): T[] {
  return themes.size === 0 ? items.slice() : items.filter((i) => themes.has(i.category));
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
 * and fall back to any fair partner otherwise. Items with no fair partner, or
 * whose art can't be trusted (gameReady), are skipped, so the result can be
 * shorter than `n` on a tiny inventory.
 */
export function pickRounds<T extends Gameable & { id: string }>(
  items: readonly T[],
  n: number,
  rng: Rng = Math.random,
): Round<T>[] {
  const rounds: Round<T>[] = [];
  const used = new Set<string>();
  const ready = items.filter(gameReady);
  for (const mystery of shuffle(ready, rng)) {
    if (rounds.length >= n) break;
    const fair = ready.filter((r) => r.id !== mystery.id && withinRatio(r, mystery));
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
 * answer: the reference's own asked size, times a random factor in [½, 2].
 */
export function openingGuess(reference: Sized, rng: Rng = Math.random): number {
  return askMeters(reference) * Math.pow(2, rng() * 2 - 1);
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
 * Real-world drawn box (meters) of an item when its asked dimension measures
 * `meters`. Uniform scale only: the other axis comes from the side art's
 * aspect, so nothing stretches.
 */
export function boxAt(
  item: Gameable,
  meters: number,
): { w: number; h: number } {
  const aspect = item.bboxAspect;
  return askDim(item) === "length"
    ? { w: meters, h: meters / aspect }
    : { w: meters * aspect, h: meters };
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
