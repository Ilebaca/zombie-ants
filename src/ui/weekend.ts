/**
 * WILD WEEKEND: this week's rule, how long is left, and what each win pays.
 *
 * It shows and it pays; the wins come from matches (settle.ts). Between weekends it is the
 * next one's poster, with anything still owed from the last.
 */
import { WEEKEND_STEPS, weekendAt, weekendOwed } from "../platform";
import type { ProfileStore } from "../platform";
import { el, hudMark, redraw, screenEl, screenHeader } from "./chrome";
import { collecting } from "./collect";
import { icon } from "./icons";
import { rewardChips } from "./questcard";
import "./weekend.css";

/** "1d 6h", "3h 20m", "12m": the two biggest parts of it. */
export function timeLeft(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  const days = Math.floor(minutes / 1440), hours = Math.floor(minutes / 60) % 24;
  if (days) return `${days}d ${hours}h`;
  return hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}

export interface WeekendOptions { onBack: () => void; onPlay: () => void }

export function buildWeekend(store: ProfileStore, opts: WeekendOptions): HTMLElement {
  const root = screenEl("weekend");

  const render = (): void => {
    const held = store.weekend(), event = weekendAt(), owed = weekendOwed(held);
    redraw(root);
    screenHeader(root, { title: "Wild Weekend", onBack: opts.onBack });
    const body = el("div", "screenbody sb-top"), list = el("div", "antscroll");

    const poster = el("div", "panel-group wk-poster");
    const face = el("span", "wk-face");
    face.appendChild(hudMark(event.icon, 44, 34));
    const words = el("div", "wk-words");
    words.append(
      el("h2", "wk-name", event.name),
      el("p", "wk-says", event.says),
      el("span", "wk-clock", `${event.live ? "Ends" : "Starts"} in ${timeLeft(event.left)}`),
    );
    const top = el("div", "wk-top");
    top.append(face, words);
    poster.appendChild(top);
    list.appendChild(poster);

    // Between weekends the ladder belongs to the last one for as long as it owes anything.
    const wins = event.live || owed.length ? held.wins : 0;
    const steps = el("div", "panel-group wk-steps");
    WEEKEND_STEPS.forEach((reward, i) => {
      const ready = owed.includes(i), done = i < wins && !ready;
      const row = el(ready ? "button" : "div", `wk-step${ready ? " ready" : ""}${done ? " done" : ""}`);
      row.dataset.groupRow = "";
      const pay = el("span", "wk-pay");
      pay.append(...rewardChips(reward));
      if (i === WEEKEND_STEPS.length - 1) {
        const crown = el("span", "dqc-chip wk-crown");
        crown.append(icon("crown", 18), el("span", undefined, "+1"));
        pay.appendChild(crown);
      }
      row.append(el("b", "wk-n", String(i + 1)), el("span", "wk-what", i ? `Win ${i + 1} matches` : "Win a match"), pay);
      const state = el("span", "wk-state");
      if (done) state.appendChild(icon("check", 18));
      else if (ready) state.appendChild(el("span", "wk-claim", "CLAIM"));
      row.appendChild(state);
      if (row instanceof HTMLButtonElement) {
        row.type = "button";
        row.onclick = () => {
          const land = collecting(root, store), at = pay.getBoundingClientRect();
          if (!store.claimWeekend(i)) return;
          render();
          land(() => at);
        };
      }
      steps.appendChild(row);
    });
    list.appendChild(steps);

    const play = el("button", "cta begin", event.live ? "Play" : `Starts in ${timeLeft(event.left)}`);
    play.id = "weekendPlay";
    play.disabled = !event.live;
    play.onclick = opts.onPlay;

    body.append(list, play);
    root.appendChild(body);
  };

  render();
  return root;
}
