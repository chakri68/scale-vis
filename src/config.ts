// config.ts — every tunable constant, one place (design §16).
// These are guesses until tuned against real assets; that's exactly why they
// live here and nowhere else.

// --- Spatial scene ---
export const MIN_GLYPH_PX = 24; // below this: silhouette -> marker
export const FIT_FRACTION = 0.8; // opening-frame padding
export const MAX_ZOOM = 40; // usability cap on spatial zoom
export const RATIO_COUNT_SUGGEST = 150; // above this: offer count view
export const MARKER_HATCH_MS = 250; // marker <-> silhouette crossfade
export const ITEM_GAP = 48; // px between footprints
// Load-time warn threshold for silhouette-vs-data aspect drift. Auto-crop (§10)
// removes padding as a cause, so this now only flags GENUINE art proportion
// mismatch; 8% tolerates natural hand-drawn variance (a drooping tail, a raised
// frill) while still catching a shape that's plain wrong.
export const ASPECT_TOLERANCE = 0.08;
export const GRID_TARGET_PX = 100; // desired on-screen spacing of a major grid cell

// --- Count scene ---
export const MAX_TILES = 12; // count scene glyphs before "× N"
export const MAX_EQUIVALENCES = 3;
export const NICE_COUNT_MIN = 5;
export const NICE_COUNT_MAX = 2000;

// Count scene is composition, not scale (§9) — kept separate on purpose so a
// count-tile size can never be mistaken for a to-scale size.
export const HERO_FIT_FRACTION = 0.55; // hero fills this much of stage height
export const TILE_MIN_PX = 28; // count-tile edge floor
export const TILE_MAX_PX = 96; // count-tile edge cap

// --- Guess game ---
export const GAME_ROUNDS = 5;
// Reference and mystery must be within this factor of each other (by largest
// extent), or one of them is a smudge and the round is unfair.
export const GAME_MAX_RATIO = 10;
// A guess this many times off (either way) scores 0. Scored on log error, so
// "2× too big" and "half the size" cost the same.
export const GAME_ZERO_RATIO = 3;
// Room the camera leaves past the current guess after each refit, so there is
// always space to keep dragging bigger. Never derived from the answer.
export const GAME_HEADROOM = 1.6;
export const GAME_MIN_GLYPH_PX = 14; // smallest a guess can be dragged to
export const GAME_REFIT_MS = 260; // camera pull-back after a drag
export const GAME_REVEAL_MS = 900; // guess -> truth grow on submit
// Chance a round is asked from above ("how wide?") instead of side-on. Only
// items whose top art matches their numbers (within ASPECT_TOLERANCE) qualify.
export const GAME_TOP_CHANCE = 0.35;
