/**
 * The Colony screen: colony level, daily quests and the streak.
 *
 * Markup mirrors the legacy build (qhero → qstreak → qcard list) because the stylesheet
 * driving it is that build's, verbatim.
 *
 * The screen reads state and claims; it never advances progress. Progress comes from what a
 * match actually did (app.ts), so opening this screen can never award anything by itself.
 */
import { groupSections } from "./groups";
import type { ProfileStore, QuestState } from "../platform";
import { el, levelRewardChip, screenEl, screenHeader } from "./chrome";
import { live, redraw } from "./patch";
import { collecting } from "./collect";
import { icon } from "./icons";

export function buildQuests(
  store: ProfileStore, onBack: () => void, onDaily: () => void = onBack,
): HTMLElement {
  const root = screenEl("quests");

  const render = (): void => redraw(root, (page) => {
    const quests = store.dailyQuests();
    const profile = store.get();
    screenHeader(page, { title: "Colony", onBack });

    const body = el("div", "screenbody sb-top");
    const list = el("div", "antscroll");
    list.id = "questBody";

    /*
     * THE DAY'S OBJECTIVES ARE NOT LISTED HERE ANY MORE.
     *
     * This screen rolled three a day and showed them under the level hero; the Daily
     * screen now rolls TEN from a pool of thirty and is the one place they live
     * (ui/daily.ts). Two daily lists in one app is one of them being ignored, and the
     * one with three on it was always going to be the one.
     *
     * What stays is the LEVEL — this screen is where the XP those objectives pay goes,
     * and a level reward is tapped here. The row below is the way to the list.
     */
    list.append(hero(), streakLine(profile.questStreak), dailyRow(quests));

    body.appendChild(list);
    page.appendChild(body);
    groupSections(page);
  });

  /** Level badge, name, and the XP bar toward the next level. */
  const hero = (): HTMLElement => {
    const profile = store.get();
    const progress = store.level();

    const box = el("div", "qhero");
    const top = el("div", "qtop");
    const badge = el("div", "qbadge");
    badge.append(el("b", undefined, String(progress.level)), el("small", undefined, "LEVEL"));
    const title = el("div", "qti");
    title.append(
      el("div", "n", profile.name),
      el("div", "s", `Colony level ${progress.level}`),
    );
    top.append(badge, title);

    const bar = el("div", "qbar");
    const fill = el("i");
    fill.style.width = `${Math.round(progress.pct * 100)}%`;
    bar.appendChild(fill);

    box.append(top, bar,
      el("div", "qxp", `${progress.into} / ${progress.need} XP to level ${progress.level + 1}`));

    // Level rewards are tapped, not auto-paid: reaching a level should feel like collecting.
    const unclaimed = store.unclaimedLevels();
    if (unclaimed.length) {
      const row = el("div", "claimrow");
      for (const level of unclaimed) {
        const chip = levelRewardChip(level);
        chip.onclick = () => {
          const land = collecting(root, store), at = live(chip).getBoundingClientRect();
          if (store.claimLevel(level)) {
            render();
            land(() => at);
          }
        };
        row.appendChild(chip);
      }
      box.appendChild(row);
    }
    return box;
  };

  const streakLine = (streak: number): HTMLElement =>
    el("div", "qstreak", `Daily streak · ${streak} day${streak === 1 ? "" : "s"}`);

  /** The way into the day's objectives, carrying how many are left. */
  const dailyRow = (quests: readonly QuestState[]): HTMLElement => {
    const left = quests.filter((q) => !q.claimed).length;
    const row = el("button", "pf-row daily-row") as HTMLButtonElement;
    row.type = "button";
    row.id = "toDaily";
    const mark = el("span", "pf-rowic");
    mark.appendChild(icon("trophy", 20));
    const body = el("div", "pf-rowb");
    body.append(
      el("div", "pf-rowt", "Daily challenges"),
      el("div", "pf-rows", left > 0
        ? `${left} of ${quests.length} still to clear`
        : "All ten cleared today"),
    );
    const go = el("span", "pf-rowgo");
    go.appendChild(icon("next", 13));
    row.append(mark, body, go);
    row.onclick = onDaily;
    return row;
  };

  render();
  return root;
}
