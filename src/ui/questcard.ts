/**
 * ONE OBJECTIVE, AS A SQUARE LIGHT TILE — and this is a deliberate deviation (§10).
 *
 * It was the legacy build's `.qcard`: a wide dark ROW, a mark in a box on the left, the
 * text and a bar in the middle, and the progress count in a bordered block of its own on
 * the right. Ten of those is a column of ten wide dark rows, which is a list to scroll
 * rather than a day to look at.
 *
 * Asked for directly: "challenges need to be 2 in a row. Each challenge block needs to be
 * more square. Icon and title next to eachother, 0/5 dont need it's own separate block.
 * Reward needs to be bigger. And let's make inner fill of each challange white and the
 * text black. Make a fully light mode of the block for this challenges."
 *
 * So the classes are OURS (`dqc-*`) rather than the legacy `.q*` ones. A white card
 * wearing the legacy dark-row rules would be a fight at every line, and the point of
 * keeping those names was that the legacy stylesheet styled them — which stops being an
 * argument the moment the design is deliberately not that one.
 */
import { isClaimable, isComplete, questDef, questTroops } from "../platform";
import type { ProfileStore, QuestDef, QuestState } from "../platform";
import { el, resourceMark } from "./chrome";
import { icon } from "./icons";

/**
 * WHAT AN OBJECTIVE PAYS — the loudest thing on the tile after its name.
 *
 * Every one pays XP and exactly one other thing (the pool holds that), so this is one
 * row rather than a list — and the TROOPS are resolved against the colony as it stands,
 * because a share means nothing on a card. A player reading "+0.15 of a win" has been
 * told the arithmetic instead of the reward.
 */
export function rewardLine(def: QuestDef, colony: number): HTMLElement {
  const line = el("div", "dqc-pay");
  const add = (mark: string, text: string): void => {
    const chip = el("span", "dqc-chip");
    chip.append(resourceMark(mark, 20), el("span", undefined, text));
    line.appendChild(chip);
  };
  if (def.reward.mycel) add("mycel", `+${def.reward.mycel}`);
  if (def.reward.pheromone) add("pheromone", `+${def.reward.pheromone}`);
  // LARVA IS A RESOURCE, so it takes the painted mark like the other two (§ A RESOURCE
  // IS ALWAYS THE PAINTED MARK). Drawing it with the flat glyph family instead would be
  // the one currency on this card in a different family — `hud.test.ts` sweeps the whole
  // app for exactly that, and it sweeps the raw text, comments included.
  if (def.reward.larva) add("brood", `+${def.reward.larva}`);
  const troops = questTroops(colony, def.reward.troopShare);
  if (troops > 0) {
    const chip = el("span", "dqc-chip");
    chip.append(icon("swords", 18), el("span", undefined, `+${troops}`));
    line.appendChild(chip);
  }
  // The XP rides at the end, quieter: it is what every objective pays, so it is the part
  // that tells one apart from another least.
  line.appendChild(el("span", "dqc-xp", `+${def.xp} XP`));
  return line;
}

export interface QuestCardOptions {
  store: ProfileStore;
  /** Called after a successful claim, with the objective that paid. */
  onClaimed: (def: QuestDef) => void;
}

/** One objective: its mark and name, how far along it is, and what it pays. */
export function questCard(state: QuestState, opts: QuestCardOptions): HTMLElement {
  const def = questDef(state.id);
  const card = el("div", "dqc");
  if (!def) return card;
  card.dataset.quest = def.id;
  if (state.claimed) card.classList.add("done");

  // THE MARK AND THE NAME ARE ONE LINE, asked for directly. They are one fact — what
  // this objective is — and the mark in a box of its own was a second object beside it.
  const head = el("div", "dqc-head");
  const mark = el("span", "dqc-ic");
  mark.appendChild(icon(def.icon, 18));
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
  track.append(fill, el("span", "dqc-count",
    `${Math.min(state.progress, def.goal)}/${def.goal}`));
  card.appendChild(track);

  card.appendChild(rewardLine(def, opts.store.get().colony));

  // AND THE CLAIM IS THE ONLY BUTTON ON THE TILE. There is nothing to press while an
  // objective is unfinished, so an unfinished tile carries no control at all — the old
  // card used the progress count as a dead button, which is a thing shaped like an
  // action that is not one.
  if (state.claimed) {
    card.appendChild(el("div", "dqc-done", "Claimed"));
  } else if (isClaimable(state) || isComplete(state)) {
    const claim = el("button", "dqc-claim", "Claim") as HTMLButtonElement;
    claim.type = "button";
    claim.onclick = () => { if (opts.store.claimQuest(state.id)) opts.onClaimed(def); };
    card.appendChild(claim);
  }
  return card;
}
