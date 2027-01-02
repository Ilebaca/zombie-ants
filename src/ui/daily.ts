/**
 * THE DAY'S TEN OBJECTIVES — and what it replaced.
 *
 * This screen used to be a SCENARIO: a preset board drawn from a ladder of five scripted
 * positions, played once a day for a reward. It is gone, asked for directly: "daily
 * challenges should not be games you play, it should be things you do in the games you
 * normally play." A scenario is a detour from the game; an objective is a reason to play
 * it, and the second is what a daily list is for.
 *
 * TEN A DAY, FROM A POOL OF FORTY-FIVE (platform/quests.ts). The pool decides what they are
 * and what they pay; this screen shows them, takes the claims, and says when the day
 * turns over. Progress NEVER moves here — it comes from what a match actually did, so
 * opening this screen can never award anything by itself. That rule predates the list
 * and is the whole reason the quest machinery could be pointed at this screen unchanged.
 */
import {
  QUESTS_PER_DAY, QUEST_REFRESH_COST, QUEST_SWEEP_BONUS, isClaimable, msUntilRollover, questDef, weekendAt,
} from "../platform";
import type { ProfileStore, QuestState } from "../platform";
import { el, hudMark, resourceMark, resourcePrice, screenEl, screenHeader } from "./chrome";
import { drawWith, redraw } from "./patch";
import { groupSections } from "./groups";
import { icon } from "./icons";
import { questPicture } from "./quest-art";
import { pressIn, questCard } from "./questcard";
import { openSheet, tell } from "./sheet";
import { timeLeft } from "./weekend";
import "./daily.css";

/** How long one tile takes to go or to come, and how long after the one before it (daily.css). */
export const SWAP_MS = 220, SWAP_STEP_MS = 35;

/** "0h 35m" — the countdown the old scenario screen carried, kept for the same reason. */
export function untilRollover(now: number = Date.now()): string {
  const ms = Math.max(0, msUntilRollover(now));
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  return `${hours}h ${minutes}m`;
}

export function buildDaily(store: ProfileStore, onHoney: () => void, onWeekend: () => void): HTMLElement {
  /*
   * THE SCREEN IS `challenges`, WHICH IS THE TAB IT IS.
   *
   * It was `daily`, and that quietly cost it the bottom-bar reservation: the deck's five
   * slides reserve room for the tray by ID (`#shop, #anthill, #antarium, #challenges`),
   * so a screen under a different name scrolled its last element behind the tiles.
   * Measured in a browser — the sweep note ended 42px under the top of the tray.
   */
  const root = screenEl("challenges");

  const render = (): void => redraw(root, (page) => {
    const quests = [...store.dailyQuests()];
    // No way back, like the other four tabs: what is at the top left is ten new ones.
    screenHeader(page, { title: "Daily challenges" });
    page.querySelector(".screentop")?.prepend(refresh());

    const body = el("div", "screenbody sb-top");
    const list = el("div", "antscroll");
    list.id = "dailyBody";

    list.append(weekendRow(onWeekend), banner(quests));
    // TWO IN A ROW, asked for directly — which is also what lets a tile be square.
    const grid = el("div", "dqgrid");
    quests.forEach((q, n) => {
      const card = questCard(q, {
        store,
        onClaimed: (def, down) => { render(); pressIn(root.querySelector(`[data-quest="${def.id}"]`), down); },
      });
      card.style.setProperty("--n", String(n));
      grid.appendChild(card);
    });
    list.append(grid, sweepNote(quests));

    body.appendChild(list);
    page.appendChild(body);
    groupSections(page);
  });

  const refresh = (): HTMLElement => {
    const b = el("button", "action-button secondary dqnew");
    b.type = "button";
    // What it costs is said where it is asked, not here.
    b.append(icon("refresh", 20));
    b.setAttribute("aria-label", `New challenges for ${QUEST_REFRESH_COST} honey`);
    b.onclick = ask;
    return b;
  };

  /** Asked first, because ten honey and whatever was under way both go with one tap. */
  const ask = (): void => {
    const stop = store.refreshStop(), go = el("button", "cta buyask-yes");
    if (stop === "claim") { tell(root, "Collect your finished challenges first"); return; }
    if (stop) go.textContent = "Get honey";
    else go.append(el("span", undefined, "Refresh"), hudMark("honey", 24), el("span", undefined, String(QUEST_REFRESH_COST)));
    const begun = store.dailyQuests().some((q) => !q.claimed && q.progress > 0);
    const inner = begun ? [el("p", "buyask-p", "Progress on the ones you have not finished is lost.")] : [];
    if (stop) {
      const price = el("p", "buyask-p dqcost");
      price.append(hudMark("honey", 24), resourcePrice(QUEST_REFRESH_COST, true));
      inner.unshift(price);
    }
    const close = openSheet(root, `Get ${QUESTS_PER_DAY} new challenges?`, inner, go);
    go.onclick = () => {
      // A second tap on a button that is already gone must not pay twice.
      go.onclick = null;
      close();
      if (stop) { onHoney(); return; }
      if (store.refreshQuests()) swap();
    };
  };

  /**
   * THE TEN SHRINK AWAY AND THE NEW TEN GROW IN THEIR PLACES, one just after the other. They are
   * paid for and written down before any of it, so leaving in the middle loses nothing.
   */
  const swap = (): void => {
    const grid = root.querySelector(".dqgrid"), again = root.querySelector<HTMLButtonElement>(".dqnew");
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!grid || still) { render(); return; }
    // Fetched while the old ones go, so the new ones come with their pictures on.
    for (const q of store.dailyQuests()) {
      const def = questDef(q.id);
      if (def) questPicture(def);
    }
    if (again) again.disabled = true;
    grid.classList.add("going");
    const lasts = SWAP_MS + SWAP_STEP_MS * (grid.childElementCount - 1);
    setTimeout(() => {
      render();
      grid.classList.replace("going", "coming");
      if (again) again.disabled = false;
      // There, they are tiles like any: nothing is left on them to play again with the screen.
      setTimeout(() => grid.classList.remove("coming"), lasts);
    }, lasts);
  };

  /**
   * HOW MANY ARE DONE, AND HOW LONG IS LEFT — as TEXT, not as a card.
   *
   * Asked for directly: "0 of 10 done and the time dont need block like that, it can
   * just be text." It is a caption for the grid under it rather than an object in its
   * own right, and a plate around it made it compete with the ten tiles it introduces.
   * The progress bar went with the plate: ten tiles that each say where they stand are
   * already the progress, and an eleventh bar summarising them is the same fact twice.
   */
  const banner = (quests: readonly QuestState[]): HTMLElement => {
    const done = quests.filter((q) => q.claimed).length;
    const box = el("div", "dqhead");
    box.append(
      el("b", "dqn", `${done} of ${quests.length} done`),
      el("span", "dqclock", untilRollover()),
    );
    const streak = store.get().questStreak;
    if (streak > 0) {
      box.appendChild(el("span", "dqstreak",
        `${streak} day${streak === 1 ? "" : "s"} in a row`));
    }
    return box;
  };

  /**
   * WHAT CLEARING ALL TEN PAYS, stated rather than discovered.
   *
   * It was three objectives and a quiet bonus; ten is a real day's play, so the thing a
   * player is working toward has to be written down. It says CLAIMED once taken, because
   * a note that still offers a bonus already banked is the screen lying about the day.
   */
  const sweepNote = (quests: readonly QuestState[]): HTMLElement => {
    const swept = quests.length > 0 && quests.every((q) => q.claimed);
    const note = el("div", "dqsweep" + (swept ? " got" : ""));
    note.append(icon(swept ? "check" : "trophy", 15), el("span", undefined,
      swept ? "All ten cleared — bonus banked" : `Clear all ${QUESTS_PER_DAY} for`));
    if (!swept) {
      // The tiles' own reward chip, so the mark and the figure sit on one line here
      // too — `.qpay` was the old dark card's class and its rule went with the card.
      const pay = el("span", "dqc-chip");
      pay.append(resourceMark("honey", 20), el("span", undefined, `+${QUEST_SWEEP_BONUS.honey}`));
      note.appendChild(pay);
    }
    return note;
  };

  drawWith(root, render);
  return root;
}

/** The weekend event, on every day of the week: it is on, or it is this long away. */
function weekendRow(onOpen: () => void): HTMLElement {
  const event = weekendAt();
  const row = el("button", "pf-row wk-row");
  row.type = "button";
  row.id = "toWeekend";
  const mark = el("span", "pf-rowic");
  mark.appendChild(icon("crown", 20));
  const words = el("div", "pf-rowb");
  words.append(
    el("div", "pf-rowt", `Wild Weekend: ${event.name}`),
    el("div", "pf-rows", `${event.live ? "Ends" : "Starts"} in ${timeLeft(event.left)}`),
  );
  const go = el("span", "pf-rowgo");
  go.appendChild(icon("next", 13));
  row.append(mark, words, go);
  row.onclick = onOpen;
  return row;
}

/** Whether anything on today's list is sitting there finished and unclaimed. */
export const dailyWaiting = (store: ProfileStore): boolean =>
  store.dailyQuests().some((q) => isClaimable(q));
