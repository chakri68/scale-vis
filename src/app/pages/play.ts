// app/pages/play.ts — "Guess the Size": a few rounds of resizing a mystery
// silhouette next to a known reference, scored on how close you land.
import { el, clear } from "../../render/dom";
import { GuessStage, fmtMeters } from "../../render/GuessStage";
import { countUp } from "../../render/anim";
import { stageColor } from "../../render/stage-color";
import {
  askDim,
  askMeters,
  askWord,
  openingGuess,
  pickRounds,
  scoreEmoji,
  scoreGuess,
  verdict,
  type Round,
  type Score,
} from "../../game";
import { GAME_ROUNDS } from "../../config";
import type { SearchIndex } from "../../data/search";
import { compareHash } from "../router";
import { copyText } from "../clipboard";
import type { Page } from "./home";

const BEST_KEY = "scale-vis:guess-best";

interface Result {
  round: Round;
  guess: number;
  score: Score;
}

const word = (r: Round) => askWord(askDim(r.mystery, r.view));
const truthOf = (r: Round) => askMeters(r.mystery, r.view);

function readBest(): number {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0;
  } catch {
    return 0;
  }
}
function writeBest(n: number) {
  try {
    localStorage.setItem(BEST_KEY, String(n));
  } catch {
    /* private mode — the best score just doesn't persist */
  }
}

/** "40% too small" / "25% too big" / "dead on". */
function offBy(ratio: number): string {
  const pct = Math.round(Math.abs(ratio - 1) * 100);
  if (pct === 0) return "dead on";
  return ratio > 1 ? `${pct}% too big` : `${pct}% too small`;
}

export function mountPlay(root: HTMLElement, index: SearchIndex): Page {
  clear(root);

  const cancels: Array<() => void> = [];
  let stage: GuessStage | null = null;
  let rounds: Round[] = [];
  let results: Result[] = [];
  let i = 0;
  let phase: "guess" | "revealing" | "result" | "done" = "guess";

  const roundLabel = el("span", { class: "play__meta-v" });
  const scoreLabel = el("span", { class: "play__meta-v", text: "0" });
  const header = el("div", { class: "compare__header play__header" }, [
    el("a", { class: "compare__home", href: "#/", title: "home", text: "SCALE-VIS" }),
    el("span", { class: "play__title", text: "Guess the Size" }),
    el("div", { class: "play__meta" }, [
      el("span", { class: "play__meta-k", text: "round" }),
      roundLabel,
      el("span", { class: "play__meta-k", text: "score" }),
      scoreLabel,
    ]),
  ]);

  const stageHost = el("div", { class: "compare__stage" });
  const main = el("div", { class: "compare__main" }, [header, stageHost]);

  // Bottom bar: the prompt while guessing, the verdict after.
  const prompt = el("div", { class: "play__prompt" });
  const actions = el("div", { class: "play__actions" });
  const bar = el("div", { class: "controlbar play__bar" }, [prompt, actions]);

  const shell = el("div", { class: "compare play" }, [
    el("div", { class: "compare__body" }, [main]),
    bar,
  ]);
  root.appendChild(shell);

  const total = () => results.reduce((s, r) => s + r.score.points, 0);

  const btn = (text: string, cls: string, onClick: () => void) => {
    const b = el("button", { class: `btn ${cls}`, type: "button", text });
    b.addEventListener("click", onClick);
    return b;
  };

  const start = () => {
    rounds = pickRounds(index.all, GAME_ROUNDS);
    results = [];
    i = 0;
    scoreLabel.textContent = "0";
    stage?.destroy();
    clear(stageHost);
    stage = new GuessStage();
    stage.mount(stageHost);
    stage.onGuess = (m) => {
      guessReadout.textContent = fmtMeters(m);
    };
    beginRound();
  };

  const guessReadout = el("span", { class: "play__guess" });

  const beginRound = () => {
    phase = "guess";
    const round = rounds[i];
    const { mystery, reference, view } = round;
    roundLabel.textContent = `${i + 1}/${rounds.length}`;
    const initial = openingGuess(reference, view);
    stage!.setRound(reference, mystery, view, initial);
    guessReadout.textContent = fmtMeters(stage!.getGuess());

    clear(prompt);
    prompt.append(
      el("div", { class: "play__q" }, [
        view === "top"
          ? el("span", { class: "play__view", text: "top-down" })
          : "",
        "How ",
        word(round),
        " is a ",
        el("span", {
          class: "play__name",
          style: `--hue:${stageColor(mystery, { role: 1 })}`,
          text: mystery.name,
        }),
        "?",
      ]),
      el("div", { class: "play__hint" }, [
        "Drag on the stage, scroll, or use ↑/↓ to resize it next to the ",
        el("span", {
          class: "play__name",
          style: `--hue:${stageColor(reference, { role: 0 })}`,
          text: reference.name,
        }),
        ". Your guess: ",
        guessReadout,
      ]),
    );
    clear(actions);
    actions.append(
      btn("−", "play__nudge", () => stage!.nudge(1 / 1.1)),
      btn("+", "play__nudge", () => stage!.nudge(1.1)),
      btn("Lock it in", "primary", submit),
    );
  };

  const submit = async () => {
    if (phase !== "guess" || !stage) return;
    phase = "revealing";
    const round = rounds[i];
    const guess = stage.getGuess();
    const score = scoreGuess(guess, truthOf(round));
    results.push({ round, guess, score });
    clear(actions);
    await stage.reveal();
    if (phase !== "revealing") return; // page left mid-reveal
    phase = "result";

    const before = total() - score.points;
    cancels.push(countUp(scoreLabel, before, total(), 600));

    const pts = el("span", { class: "play__pts", text: "+0" });
    cancels.push(countUp(pts, 0, score.points, 600, (n) => `+${Math.round(n)}`));
    clear(prompt);
    prompt.append(
      el("div", { class: "play__q" }, [
        el("span", { class: "play__verdict", text: verdict(score.points) }),
        " ",
        pts,
      ]),
      el("div", { class: "play__hint" }, [
        `You said ${fmtMeters(guess)}, the ${round.mystery.name} is ${fmtMeters(
          truthOf(round),
        )} ${word(round)}: ${offBy(score.ratio)}.`,
      ]),
    );
    const last = i === rounds.length - 1;
    actions.append(
      el("a", {
        class: "play__link",
        href: compareHash(
          round.reference.id,
          round.mystery.id,
          round.view === "top" ? "top" : undefined,
        ),
        text: "compare these →",
      }),
      btn(last ? "See results" : "Next round →", "primary", next),
    );
  };

  const next = () => {
    if (phase !== "result") return;
    if (i < rounds.length - 1) {
      i++;
      beginRound();
    } else {
      finish();
    }
  };

  const finish = () => {
    phase = "done";
    stage?.destroy();
    stage = null;
    clear(stageHost);

    const max = rounds.length * 100;
    const score = total();
    const prevBest = readBest();
    const isBest = score > prevBest;
    if (isBest) writeBest(score);

    const big = el("div", { class: "play__total", text: "0" });
    cancels.push(countUp(big, 0, score, 900));

    const rows = el("div", { class: "play__rows" });
    for (const r of results) {
      rows.appendChild(
        el("div", { class: "play__row" }, [
          el("span", { text: scoreEmoji(r.score.points) }),
          el("span", { class: "play__row-name", text: r.round.mystery.name }),
          el("span", {
            class: "play__row-detail",
            text: `${fmtMeters(r.guess)} vs ${fmtMeters(truthOf(r.round))} ${word(r.round)}`,
          }),
          el("span", { class: "play__row-pts", text: String(r.score.points) }),
        ]),
      );
    }

    const shareLabel = el("span", { text: "Share score" });
    const shareBtn = el("button", { class: "btn", type: "button" }, [shareLabel]);
    shareBtn.addEventListener("click", async () => {
      const text =
        `Scale-Vis · Guess the Size: ${score}/${max}\n` +
        results.map((r) => scoreEmoji(r.score.points)).join("") +
        `\n${location.origin}${location.pathname}#/play`;
      const ok = await copyText(text);
      shareLabel.textContent = ok ? "Copied!" : "Copy failed";
      setTimeout(() => (shareLabel.textContent = "Share score"), 1500);
    });

    stageHost.appendChild(
      el("div", { class: "stage play__summary" }, [
        el("div", { class: "play__summary-k", text: "final score" }),
        el("div", { class: "play__total-wrap" }, [
          big,
          el("span", { class: "play__total-max", text: `/ ${max}` }),
        ]),
        el("div", {
          class: "play__best",
          text: isBest
            ? prevBest > 0
              ? `New best! (was ${prevBest})`
              : "First game: that's your best so far."
            : `Best: ${prevBest}`,
        }),
        rows,
      ]),
    );

    clear(prompt);
    const avg = Math.round(score / rounds.length);
    prompt.append(
      el("div", { class: "play__q", text: verdict(avg) }),
      el("div", { class: "play__hint", text: `${avg} points a round on average.` }),
    );
    clear(actions);
    actions.append(
      shareBtn,
      el("a", { class: "btn", href: "#/", text: "Home" }),
      btn("Play again", "primary", start),
    );
    roundLabel.textContent = "done";
  };

  // Keyboard: arrows nudge, Enter advances. Ignore typing in inputs.
  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement)?.tagName === "INPUT") return;
    if (phase === "guess" && stage) {
      const f = e.shiftKey ? 1.25 : 1.04;
      if (e.key === "ArrowUp" || e.key === "ArrowRight") {
        e.preventDefault();
        stage.nudge(f);
      } else if (e.key === "ArrowDown" || e.key === "ArrowLeft") {
        e.preventDefault();
        stage.nudge(1 / f);
      } else if (e.key === "Enter") {
        e.preventDefault();
        submit();
      }
    } else if (phase === "result" && e.key === "Enter") {
      e.preventDefault();
      next();
    }
  };
  window.addEventListener("keydown", onKey);

  start();

  return {
    destroy: () => {
      phase = "done";
      window.removeEventListener("keydown", onKey);
      cancels.forEach((c) => c());
      stage?.destroy();
      clear(root);
    },
  };
}
