/**
 * ONE OBJECTIVE, AS A ROW — the card the daily list is made of.
 *
 * It was a closure inside the Colony screen, which is where the day's quests used to be
 * listed. They are the Daily screen's now, and the Colony screen still shows the level
 * the XP pays into, so the card belongs to neither of them: two copies of a row that
 * carries a reward is two places to fix the day a reward gains a kind, and the last one
 * gained two at once (§7).
 */
import { isClaimable, isComplete, questDef, questTroops } from "../platform";
import type { ProfileStore, QuestDef, QuestState } from "../platform";
import { el, resourceMark } from "./chrome";
import { icon } from "./icons";

/**
 * WHAT AN OBJECTIVE PAYS, in words.
 *
 * Every one pays XP and exactly one other thing (the pool holds that), so this is one
 * line rather than a list — and the TROOPS are resolved against the colony as it stands,
 * because a share means nothing on a card. A player reading "+0.15 of a win" has been
 * told the arithmetic instead of the reward.
 */
export function rewardLine(def: QuestDef, colony: number): HTMLElement {
  const line = el("div", "qmeta");
  line.append(el("span", "qxp-chip", `+${def.xp} XP`));
  const add = (mark: string, text: string): void => {
    const chip = el("span", "qpay");
    chip.append(resourceMark(mark, 13), el("span", undefined, text));
    line.appendChild(chip);
  };
  if (def.reward.mycel) add("mycel", `+${def.reward.mycel}`);
  if (def.reward.pheromone) add("pheromone", `+${def.reward.pheromone}`);
  // LARVA IS A RESOURCE, so it takes the painted mark like the other two (§ A RESOURCE
  // IS ALWAYS THE PAINTED MARK). Drawing it with the flat glyph family instead would be
  // the one currency on this card in a different family — `hud.test.ts` sweeps the whole
  // app for exactly that, and it sweeps the raw text, comments included.
  if (def.reward.larva) add("brood", `+${def.reward.larva} larva`);
  const troops = questTroops(colony, def.reward.troopShare);
  if (troops > 0) {
    const chip = el("span", "qpay");
    chip.append(icon("swords", 13), el("span", undefined, `+${troops} troops`));
    line.appendChild(chip);
  }
  return line;
}

export interface QuestCardOptions {
  store: ProfileStore;
  /** Called after a successful claim, with the objective that paid. */
  onClaimed: (def: QuestDef) => void;
}

/** One objective: its mark, what it asks, how far along it is, and what it pays. */
export function questCard(state: QuestState, opts: QuestCardOptions): HTMLElement {
  const def = questDef(state.id);
  const card = el("div", "qcard");
  if (!def) return card;
  card.dataset.quest = def.id;
  if (state.claimed) card.classList.add("done");

  const qmark = el("span", "qic");
  qmark.appendChild(icon(def.icon, 22));
  card.appendChild(qmark);

  const info = el("div", "qb");
  info.appendChild(el("div", "qn", def.text));

  const bar = el("div", "qp");
  const fill = el("i");
  fill.style.width = `${Math.round(Math.min(1, state.progress / def.goal) * 100)}%`;
  bar.appendChild(fill);
  info.appendChild(bar);
  info.appendChild(rewardLine(def, opts.store.get().colony));
  card.appendChild(info);

  const act = el("div", "qact");
  if (state.claimed) {
    act.appendChild(el("button", "qbtn claimed", "Claimed"));
  } else if (isClaimable(state)) {
    const claim = el("button", "qbtn ready", "Claim") as HTMLButtonElement;
    claim.type = "button";
    claim.onclick = () => { if (opts.store.claimQuest(state.id)) opts.onClaimed(def); };
    act.appendChild(claim);
  } else {
    // Progress doubles as the button label while an objective is unfinished.
    act.appendChild(el("button", "qbtn wip",
      isComplete(state) ? "Claim" : `${Math.min(state.progress, def.goal)}/${def.goal}`));
  }
  card.appendChild(act);
  return card;
}
