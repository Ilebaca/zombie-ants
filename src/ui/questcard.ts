/**
 * ONE OBJECTIVE, AS A SQUARE TILE — and this is a deliberate deviation (§10).
 *
 * It was the legacy build's `.qcard`: a wide dark ROW, a mark in a box on the left, the
 * text and a bar in the middle, and the progress count in a bordered block of its own on
 * the right. Ten of those is a column of ten wide dark rows, which is a list to scroll
 * rather than a day to look at.
 *
 * Asked for directly: "challenges need to be 2 in a row. Each challenge block needs to be
 * more square. Icon and title next to eachother, 0/5 dont need it's own separate block.
 * Reward needs to be bigger."
 *
 * And since there are pictures: "images and title with vertical alignment instead of horizontal."
 *
 * THREE STATES, AND THE TILE ITSELF IS THE CONTROL.
 *   - RUNNING: the app's ordinary dark card. (It was white for one build and came
 *     straight back — "I don't like it being entirely white, make it gray as usual.")
 *   - EARNED: the tile keeps its ordinary face and wears a red exclamation, juggling on
 *     the same clock as the home screen's "New" sticker, and its progress bar says CLAIM
 *     instead of the count. There is no Claim BUTTON — "no need for claim button" —
 *     because a button inside a tile that is entirely about one action is a smaller
 *     target than the thing it sits in, and the whole tile IS the button.
 *   - CLAIMED: the whole tile greys out and the reward line is replaced by when the day
 *     resets, which is the only thing left to say about it.
 *
 * The classes are OURS (`dqc-*`) rather than the legacy `.q*` ones: keeping those names
 * was only worth it while the legacy stylesheet was what styled them, and that stops
 * being an argument the moment the design is deliberately not that one.
 */
import { collecting } from "./collect";
import { isClaimable, isComplete, msUntilRollover, questDef } from "../platform";
import type { ProfileStore, QuestDef, QuestReward, QuestState } from "../platform";
import { el, resourceMark } from "./chrome";
import { icon } from "./icons";
import { live } from "./patch";
import { questPicture } from "./quest-art";

/**
 * WHAT AN OBJECTIVE PAYS — the loudest thing on the tile after its name.
 *
 * Every one pays XP and exactly one other thing (the pool holds that), so this is one row
 * rather than a list. Troops are the percentage they are paid as.
 */
export function rewardLine(def: QuestDef): HTMLElement {
  const line = el("div", "dqc-pay");
  // The XP rides at the end, quieter: it is what every objective pays, so it is the part
  // that tells one apart from another least.
  line.append(...rewardChips(def.reward), el("span", "dqc-xp", `+${def.xp} XP`));
  return line;
}

/** What a reward is, a chip for each thing in it. */
export function rewardChips(reward: QuestReward): HTMLElement[] {
  const chips: HTMLElement[] = [];
  const add = (mark: Node, text: string): void => {
    const chip = el("span", "dqc-chip");
    chip.append(mark, el("span", undefined, text));
    chips.push(chip);
  };
  if (reward.mycel) add(resourceMark("mycel", 20), `+${reward.mycel}`);
  if (reward.pheromone) add(resourceMark("pheromone", 20), `+${reward.pheromone}`);
  // LARVA IS A RESOURCE, so it takes the painted mark like the other two (§ A RESOURCE
  // IS ALWAYS THE PAINTED MARK). Drawing it with the flat glyph family instead would be
  // the one currency on this card in a different family — `hud.test.ts` sweeps the whole
  // app for exactly that, and it sweeps the raw text, comments included.
  if (reward.larva) add(resourceMark("brood", 20), `+${reward.larva}`);
  if (reward.troopPct) add(icon("swords", 18), `+${reward.troopPct}%`);
  return chips;
}

export interface QuestCardOptions {
  store: ProfileStore;
  /** Called after a successful claim, with the objective that paid and how far down its tile was. */
  onClaimed: (def: QuestDef, down: string) => void;
}

/** How long until the day turns over and a fresh ten is drawn. */
function resetsIn(now: number = Date.now()): string {
  const ms = Math.max(0, msUntilRollover(now));
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  return hours > 0 ? `Resets in ${hours}h ${minutes}m` : `Resets in ${minutes}m`;
}

/**
 * THE PRESS, ON THE TILE THAT WAS JUST CLAIMED. The list is drawn again by a claim, so the new tile
 * starts from as far down as the finger had pushed the old one, and goes the rest of the way.
 */
export function pressIn(tile: HTMLElement | null, down: string): void {
  if (!tile) return;
  tile.classList.add("fresh");
  tile.style.transition = "none";
  tile.style.setProperty("--down", down);
  void tile.offsetWidth;
  tile.classList.remove("fresh");
  tile.style.removeProperty("transition");
  tile.style.removeProperty("--down");
}

/** One objective: its mark and name, how far along it is, and what it pays. */
export function questCard(state: QuestState, opts: QuestCardOptions): HTMLElement {
  const def = questDef(state.id);
  if (!def) return el("div", "dqc");
  const earned = !state.claimed && (isClaimable(state) || isComplete(state));

  /*
   * THE WHOLE TILE IS THE BUTTON once there is something to take, asked for directly.
   * A `<button>` only then: an unfinished tile is not a control, and a disabled one is
   * still announced as a button to anybody listening to the screen.
   */
  const card = el(earned ? "button" : "div", "dqc");
  card.dataset.quest = def.id;
  if (earned) {
    card.classList.add("ready");
    (card as HTMLButtonElement).type = "button";
    card.setAttribute("aria-label", `Claim: ${def.text}`);
    card.onclick = () => {
      const tile = live(card), land = collecting(tile, opts.store);
      const at = tile.querySelector(".dqc-chip")?.getBoundingClientRect() ?? null;
      const down = (getComputedStyle(tile).translate || "").split(" ")[1] ?? "0px";
      if (!opts.store.claimQuest(state.id)) return;
      opts.onClaimed(def, down);
      land(() => at);
    };
  }
  if (state.claimed) card.classList.add("done");

  // The picture, and its name under it.
  const head = el("div", "dqc-head");
  const picture = questPicture(def), mark = picture ?? el("span", "dqc-ic");
  if (!picture) mark.appendChild(icon(def.icon, 18));
  head.append(mark, el("h3", "dqc-name", def.text));
  card.appendChild(head);

  /*
   * THE COUNT RIDES ON THE BAR, asked for directly: "0/5 dont need it's own separate
   * block." It is a reading OF the bar, so it belongs on it — in its own bordered box it
   * was a third column, and a third column is what made the tile a wide row.
   */
  const track = el("div", "dqc-bar");
  const fill = el("i");
  fill.style.width = `${Math.round(Math.min(1, state.progress / def.goal) * 100)}%`;
  /*
   * AND ON AN EARNED TILE THE BAR SAYS "CLAIM", asked for directly. A full bar reading
   * "3/3" is arithmetic about a thing that is finished; the only fact left on a finished
   * objective is that there is something to take, so the count makes way for it.
   */
  track.append(fill, el("span", "dqc-count", earned
    ? "CLAIM"
    : `${Math.min(state.progress, def.goal)}/${def.goal}`));
  card.appendChild(track);

  /*
   * A CLAIMED TILE SAYS WHEN IT COMES BACK, not what it paid.
   *
   * The reward is spent — printing it on a tile that has already handed it over is the
   * screen offering something it has no more of. What is still true about it is that the
   * day turns over, which is also the answer to "why is this one grey".
   */
  card.appendChild(state.claimed
    ? el("div", "dqc-reset", resetsIn())
    : rewardLine(def));

  /*
   * AND THE RED EXCLAMATION IS THE WHOLE "there is something here".
   *
   * Same mark, same juggle and same clock as the home screen's "New" sticker, asked for
   * by name — so the one thing in this app that means "you have not taken this yet"
   * looks the same wherever it turns up.
   */
  if (earned) {
    const bang = el("span", "newtag dqc-bang", "!");
    bang.setAttribute("aria-hidden", "true");   // the tile's own name already says it
    card.appendChild(bang);
  }
  return card;
}
