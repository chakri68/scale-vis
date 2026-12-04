// game/ — PURE logic for the "guess the size" mode: who faces whom, how a guess
// scores, how the stage frames it. Same contract as scale/: no DOM, imports
// nothing but config (+ type-only shapes), so it's unit-testable in node.
import {
  ASPECT_TOLERANCE,
  GAME_MAX_RATIO,
  GAME_TOP_CHANCE,
  GAME_ZERO_RATIO,
} from "../config";
import type { Item } from "../data/schema";

export type Rng = () => number;
export type PrimaryDim = "length" | "height";
// side: side elevation, asks the item's primary dim (length or height)
// top:  plan view, asks width — both items drawn from above
export type View = "side" | "top";
export type AskDim = PrimaryDim | "width";

type Sized = Pick<Item, "length" | "height" | "anchor">;
type Gameable = Sized & Pick<Item, "width" | "bboxAspect" | "topAspect">;

export interface Round<T = Item> {
  mystery: T; // the one you resize
  reference: T; // the one drawn at its true size, labelled
  view: View;
}

/** The dimension a round asks about: the item's anchor, else its bigger side. */
export const primaryDim = (i: Sized): PrimaryDim =>
  i.anchor ?? (i.length >= i.height ? "length" : "height");

export const primaryMeters = (i: Sized): number => i[primaryDim(i)];

/** The dimension a round in this view asks about. */
export const askDim = (i: Sized, view: View): AskDim =>
  view === "top" ? "width" : primaryDim(i);

export const askMeters = (i: Gameable, view: View): number => i[askDim(i, view)];

/** Words for the prompt: "how long / tall / wide". */
export const askWord = (dim: AskDim): string =>
  dim === "length" ? "long" : dim === "height" ? "tall" : "wide";

/** Largest drawn extent in a view: what makes an item a smudge or a giant. */
const extent = (i: Gameable, view: View) =>
  Math.max(i.length, view === "top" ? i.width : i.height);

/** Fair pairing: neither item more than GAME_MAX_RATIO× the other. */
export function withinRatio(a: Gameable, b: Gameable, view: View = "side"): boolean {
  const r = extent(a, view) / extent(b, view);
  return r <= GAME_MAX_RATIO && r >= 1 / GAME_MAX_RATIO;
}

const artMatches = (art: number, data: number) =>
  Number.isFinite(art) && Math.abs(art - data) / data <= ASPECT_TOLERANCE;

/**
 * Whether an item's art can be trusted in a view: its measured aspect matches
 * the numbers within the load-time tolerance. A drawing that disagrees with
 * its data would make the right answer look wrong, so the item sits out that
 * view's rounds until the art is fixed (compare still shows it, with the dev
 * warning).
 */
export function sideReady(i: Pick<Item, "length" | "height" | "bboxAspect">): boolean {
  return artMatches(i.bboxAspect, i.length / i.height);
}

export function topReady(i: Pick<Item, "length" | "width" | "topAspect">): boolean {
  return artMatches(i.topAspect, i.length / i.width);
}

const ready = (i: Gameable, view: View) =>
  view === "top" ? topReady(i) : sideReady(i);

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
 *
 * Each round is top-down with probability `topChance` when the mystery's top
 * art is trustworthy and a fair top-ready reference exists; otherwise side-on.
 * Both items must have trustworthy art in the round's view.
 */
export function pickRounds<T extends Gameable & { id: string }>(
  items: readonly T[],
  n: number,
  rng: Rng = Math.random,
  topChance: number = GAME_TOP_CHANCE,
): Round<T>[] {
  const rounds: Round<T>[] = [];
  const used = new Set<string>();
  const partners = (mystery: T, view: View) =>
    items.filter(
      (r) => r.id !== mystery.id && ready(r, view) && withinRatio(r, mystery, view),
    );
  for (const mystery of shuffle(items, rng)) {
    if (rounds.length >= n) break;
    const views: View[] = [];
    if (topReady(mystery) && rng() < topChance) views.push("top");
    if (sideReady(mystery)) views.push("side");
    let view: View | undefined;
    let fair: T[] = [];
    for (const v of views) {
      fair = partners(mystery, v);
      if (fair.length > 0) {
        view = v;
        break;
      }
    }
    if (!view) continue;
    const fresh = fair.filter((r) => !used.has(r.id));
    const pool = fresh.length > 0 ? fresh : fair;
    const reference = pool[Math.floor(rng() * pool.length)];
    used.add(mystery.id).add(reference.id);
    rounds.push({ mystery, reference, view });
  }
  return rounds;
}

/**
 * A starting size for the mystery that carries no information about the
 * answer: the reference's own asked size, times a random factor in [½, 2].
 */
export function openingGuess(
  reference: Gameable,
  view: View,
  rng: Rng = Math.random,
): number {
  return askMeters(reference, view) * Math.pow(2, rng() * 2 - 1);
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
 * Real-world drawn box (meters) of an item in a view, when its asked dimension
 * measures `meters`. Uniform scale only: the other axis comes from the ART
 * aspect of that view's silhouette, so nothing stretches. Length always runs
 * along the ground; height (side) and width (top) run up the screen.
 */
export function boxAt(
  item: Gameable,
  view: View,
  meters: number,
): { w: number; h: number } {
  const aspect = view === "top" ? item.topAspect : item.bboxAspect;
  return askDim(item, view) === "length"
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
