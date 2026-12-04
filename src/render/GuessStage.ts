// render/GuessStage.ts — the "guess the size" scene. A reference item stands at
// its true size; the mystery item stands beside it on the same ground at the
// SAME ppm, sized by the player instead of by the data.
//
// Honesty rules carried over from the spatial scene (§7):
//   - one ppm for everything on stage; uniform scale only (art aspect, no stretch)
//   - framing never reads the answer: until reveal(), the camera fits the
//     reference + the player's guess with headroom, nothing else
//   - zoom lives in ppm, recomputed into geometry each frame; no CSS scale()
import { el, clear } from "./dom";
import { stageColor } from "./stage-color";
import { tween } from "./anim";
import { niceGridMeters } from "./SpatialStage";
import { askDim, askMeters, askWord, boxAt, fitPPM, type View } from "../game";
import {
  GAME_HEADROOM,
  GAME_MIN_GLYPH_PX,
  GAME_REFIT_MS,
  GAME_REVEAL_MS,
  ITEM_GAP,
} from "../config";
import type { Item } from "../data/schema";

const GROUND_FRAC = 0.84; // ground line, as a fraction of stage height
const TOP_PAD = 44; // px kept clear above the tallest box for its tag
const SIDE_PAD = 28; // px kept clear at each side
const EDGE = 6; // px a drag may come to the stage edge

interface Figure {
  root: HTMLElement;
  silhouette: HTMLElement;
  tag: HTMLElement; // size label riding above the figure
  caption?: HTMLElement; // name under the foot
}

export const fmtMeters = (m: number): string =>
  `${m >= 10 ? m.toFixed(0) : m.toFixed(m < 1 ? 2 : 1)} m`;

export class GuessStage {
  private container!: HTMLElement;
  private scene!: HTMLElement;
  private ground!: HTMLElement;
  private handle!: HTMLElement;
  private ref!: Figure;
  private guessFig!: Figure;
  private truthFig!: Figure;

  private reference!: Item;
  private mystery!: Item;
  private view: View = "side";
  private guess = 1; // meters along the dimension this round asks (length, height or width)
  private truthShown = 0; // tweened asked size of the revealed truth
  private revealed = false;

  private ppm = 1;
  private originX = 0; // left edge of the reference, fixed between refits

  private ro?: ResizeObserver;
  private ac?: AbortController;
  private cancelAnim: () => void = () => {};
  private wheelTimer = 0;

  /** Fired whenever the player changes the guess (drag, wheel, nudge). */
  onGuess?: (meters: number) => void;

  mount(container: HTMLElement) {
    this.container = container;
    container.classList.add("stage", "stage--spatial", "stage--guess");
    this.ground = el("div", { class: "stage__ground" });
    this.scene = el("div", { class: "stage__scene" });
    container.append(this.ground, this.scene);
    this.bindInput();
    this.ro = new ResizeObserver(() => {
      if (this.reference) this.refit(false);
    });
    this.ro.observe(container);
  }

  setRound(reference: Item, mystery: Item, view: View, initialGuess: number) {
    this.cancelAnim();
    this.reference = reference;
    this.mystery = mystery;
    this.view = view;
    this.container.classList.toggle("is-top", view === "top");
    this.revealed = false;
    this.container.classList.remove("is-revealed");
    this.buildNodes();
    this.guess = initialGuess;
    this.refit(false);
    this.guess = this.clampGuess(initialGuess);
    this.render();
  }

  getGuess(): number {
    return this.guess;
  }

  /** Multiply the guess (keyboard / buttons), then reframe. */
  nudge(factor: number) {
    if (this.revealed) return;
    this.setGuess(this.guess * factor);
    this.refit(true);
  }

  /** Grow the truth out of the guess and reframe around both. */
  reveal(): Promise<void> {
    this.cancelAnim();
    this.revealed = true;
    this.container.classList.add("is-revealed");
    const truth = askMeters(this.mystery, this.view);
    const fromPPM = this.ppm;
    const fromX = this.originX;
    const from = this.guess;
    const { ppm, originX } = this.frame([Math.max(this.guess, truth)]);
    this.truthShown = from;
    return new Promise((resolve) => {
      this.cancelAnim = tween(
        GAME_REVEAL_MS,
        (t) => {
          this.ppm = fromPPM + (ppm - fromPPM) * t;
          this.originX = fromX + (originX - fromX) * t;
          // Grow in log space so a 10× miss doesn't spend the whole tween tiny.
          this.truthShown = from * Math.pow(truth / from, t);
          this.render();
        },
        resolve,
      );
    });
  }

  destroy() {
    this.cancelAnim();
    clearTimeout(this.wheelTimer);
    this.ro?.disconnect();
    this.ac?.abort();
    clear(this.container);
    this.container.classList.remove(
      "stage",
      "stage--spatial",
      "stage--guess",
      "is-revealed",
      "is-top",
    );
  }

  // --- layout -------------------------------------------------------------

  private viewport() {
    return { w: this.container.clientWidth, h: this.container.clientHeight };
  }

  /**
   * The ppm + left origin that frame the reference beside a mystery of each
   * given asked size (overlaid at one anchor, so only the widest counts).
   */
  private frame(mysterySizes: number[]) {
    const { w, h } = this.viewport();
    const groundY = h * GROUND_FRAC;
    const refBox = boxAt(this.reference, this.view, askMeters(this.reference, this.view));
    const boxes = mysterySizes.map((m) => boxAt(this.mystery, this.view, m));
    const mysBox = {
      w: Math.max(...boxes.map((b) => b.w)),
      h: Math.max(...boxes.map((b) => b.h)),
    };
    const ppm = fitPPM(
      [refBox, mysBox],
      { w: w - 2 * SIDE_PAD, h: groundY - TOP_PAD },
      ITEM_GAP,
    );
    const total = (refBox.w + mysBox.w) * ppm + ITEM_GAP;
    return { ppm, originX: (w - total) / 2 };
  }

  /** Reframe around the reference + the current guess with headroom. */
  private refit(animate: boolean) {
    this.cancelAnim();
    const sizes = this.revealed
      ? [Math.max(this.guess, askMeters(this.mystery, this.view))]
      : [this.guess * GAME_HEADROOM];
    const target = this.frame(sizes);
    if (!animate) {
      this.ppm = target.ppm;
      this.originX = target.originX;
      this.render();
      return;
    }
    const fromPPM = this.ppm;
    const fromX = this.originX;
    this.cancelAnim = tween(GAME_REFIT_MS, (t) => {
      this.ppm = fromPPM + (target.ppm - fromPPM) * t;
      this.originX = fromX + (target.originX - fromX) * t;
      this.render();
    });
  }

  private anchorX() {
    const refW = boxAt(this.reference, this.view, askMeters(this.reference, this.view)).w * this.ppm;
    return this.originX + refW + ITEM_GAP;
  }

  /** Keep the guess drawable: above the glyph floor, inside the stage. */
  private clampGuess(m: number): number {
    const { w, h } = this.viewport();
    const groundY = h * GROUND_FRAC;
    const unit = boxAt(this.mystery, this.view, 1); // meters of box per meter asked
    const maxByW = (w - EDGE - this.anchorX()) / (unit.w * this.ppm);
    const maxByH = (groundY - EDGE) / (unit.h * this.ppm);
    const min = GAME_MIN_GLYPH_PX / (Math.max(unit.w, unit.h) * this.ppm);
    const max = Math.max(min, Math.min(maxByW, maxByH));
    return Math.min(max, Math.max(min, m));
  }

  private setGuess(m: number) {
    this.guess = this.clampGuess(m);
    this.render();
    this.onGuess?.(this.guess);
  }

  private render() {
    if (!this.reference) return;
    const { h } = this.viewport();
    const groundY = h * GROUND_FRAC;
    const ppm = this.ppm;
    this.ground.style.top = `${groundY}px`;

    const majorPx = niceGridMeters(ppm) * ppm;
    const cs = this.container.style;
    cs.setProperty("--grid-major", `${majorPx}px`);
    cs.setProperty("--grid-minor", `${majorPx / 5}px`);
    cs.setProperty("--grid-ox", `${this.originX}px`);
    cs.setProperty("--grid-oy", `${groundY}px`);

    // Reference: true size, labelled.
    const refBox = boxAt(this.reference, this.view, askMeters(this.reference, this.view));
    this.place(this.ref, this.originX, groundY, refBox.w * ppm, refBox.h * ppm);

    // Guess (and, after reveal, the truth) share one anchor: bottom-left.
    const ax = this.anchorX();
    const g = boxAt(this.mystery, this.view, this.guess);
    this.place(this.guessFig, ax, groundY, g.w * ppm, g.h * ppm);
    this.guessFig.tag.textContent = this.revealed
      ? `guess ${fmtMeters(this.guess)}`
      : `${fmtMeters(this.guess)}?`;

    if (this.revealed) {
      const t = boxAt(this.mystery, this.view, this.truthShown);
      this.place(this.truthFig, ax, groundY, t.w * ppm, t.h * ppm);
      this.truthFig.tag.textContent = `actual ${fmtMeters(this.truthShown)}`;
      // Two tags at one anchor collide when the guess is close; push the
      // shorter figure's tag below the taller one's.
      const close = Math.abs(g.h - t.h) * ppm < 22;
      this.guessFig.tag.classList.toggle("is-tucked", close && g.h <= t.h);
      this.truthFig.tag.classList.toggle("is-tucked", close && t.h < g.h);
    }

    // Drag handle on the guess's top-right corner.
    this.handle.style.left = `${ax + g.w * ppm}px`;
    this.handle.style.top = `${groundY - g.h * ppm}px`;
  }

  private place(f: Figure, x: number, groundY: number, wPx: number, hPx: number) {
    f.silhouette.style.left = `${x}px`;
    f.silhouette.style.top = `${groundY - hPx}px`;
    f.silhouette.style.width = `${wPx}px`;
    f.silhouette.style.height = `${hPx}px`;
    f.tag.style.left = `${x + wPx / 2}px`;
    f.tag.style.top = `${groundY - hPx}px`;
    if (f.caption) {
      f.caption.style.left = `${x + wPx / 2}px`;
      f.caption.style.top = `${groundY + 8}px`;
    }
  }

  private buildNodes() {
    clear(this.scene);
    const mk = (item: Item, role: number, flip: boolean, extra: string, name: boolean): Figure => {
      const root = el("div", {
        class: `stage__item is-silhouette ${extra}`,
        style: `--hue:${stageColor(item, { role })}`,
      });
      const silhouette = el("div", { class: "stage__silhouette" });
      const mask = this.view === "top" ? item.maskTop : item.maskSide;
      silhouette.style.setProperty("--src", `url("${mask}")`);
      silhouette.style.setProperty("--flip", flip ? "-1" : "1");
      const tag = el("div", { class: "guess__tag" });
      const fig: Figure = { root, silhouette, tag };
      root.append(silhouette, tag);
      if (name) {
        fig.caption = el("div", { class: "stage__caption", text: item.name });
        root.appendChild(fig.caption);
      }
      this.scene.appendChild(root);
      return fig;
    };

    this.ref = mk(this.reference, 0, false, "guess__ref", true);
    const dim = askWord(askDim(this.reference, this.view));
    this.ref.tag.textContent = `${fmtMeters(askMeters(this.reference, this.view))} ${dim}`;
    // Truth first so the guess paints over it; the guess goes ghostly on reveal.
    this.truthFig = mk(this.mystery, 1, true, "guess__truth", false);
    this.guessFig = mk(this.mystery, 1, true, "guess__guess", true);

    this.handle = el("div", {
      class: "guess__handle",
      style: `--hue:${stageColor(this.mystery, { role: 1 })}`,
    });
    this.scene.appendChild(this.handle);
  }

  // --- input --------------------------------------------------------------

  /**
   * Anywhere on the stage is a drag surface: the guess's top-right corner
   * follows the pointer, projected onto the art's diagonal so the shape keeps
   * its aspect. The direction is the art aspect — nothing about the answer.
   */
  private guessFromPointer(e: PointerEvent): number {
    const rect = this.container.getBoundingClientRect();
    const groundY = rect.height * GROUND_FRAC;
    const dx = e.clientX - rect.left - this.anchorX();
    const up = groundY - (e.clientY - rect.top);
    const unit = boxAt(this.mystery, this.view, 1); // box per meter asked
    // Least-squares fit of (dx, up) to k·(unit.w, unit.h) in px, then to meters.
    const k =
      (dx * unit.w + up * unit.h) / ((unit.w * unit.w + unit.h * unit.h) * this.ppm);
    return k;
  }

  private bindInput() {
    const c = this.container;
    this.ac = new AbortController();
    const { signal } = this.ac;
    let dragging = false;

    c.addEventListener(
      "pointerdown",
      (e) => {
        if (this.revealed || !this.reference) return;
        e.preventDefault();
        this.cancelAnim();
        dragging = true;
        c.setPointerCapture(e.pointerId);
        c.classList.add("is-dragging");
        this.setGuess(this.guessFromPointer(e));
      },
      { signal },
    );
    c.addEventListener(
      "pointermove",
      (e) => {
        if (dragging) this.setGuess(this.guessFromPointer(e));
      },
      { signal },
    );
    const end = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      c.releasePointerCapture?.(e.pointerId);
      c.classList.remove("is-dragging");
      this.refit(true); // pull the camera back so there's room to grow again
    };
    c.addEventListener("pointerup", end, { signal });
    c.addEventListener("pointercancel", end, { signal });

    c.addEventListener(
      "wheel",
      (e) => {
        if (this.revealed || !this.reference) return;
        e.preventDefault();
        this.cancelAnim();
        this.setGuess(this.guess * Math.exp(-e.deltaY * 0.0015));
        clearTimeout(this.wheelTimer);
        this.wheelTimer = window.setTimeout(() => this.refit(true), 180);
      },
      { passive: false, signal },
    );
  }
}
