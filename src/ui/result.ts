/**
 * THE RESULT CARD: what happened, what it PAID, and what the match looked like.
 *
 * In that order, and the order is the point. The old card led with four cramped facts and
 * mentioned XP last, while the two numbers that actually move a player forward — the colony
 * and the mycelium — were not on it at all.
 *
 * It BUILDS an overlay and returns it; it does not mount it, own it, or decide what the
 * buttons do. The shell hands it three callbacks and disposes of it, so the card can be
 * built and asserted on without a running app.
 */
import { SPECIES } from "../engine";
import type { GameOverReason, Player, SpeciesId } from "../engine";
import { WEEKEND_STEPS, compact, exact, placeName, placeOf } from "../platform";
import { clockOf, el, hudMark, RESOURCE_MARKS, resourceMark } from "./chrome";
import { icon } from "./icons";
import { rankBar, rankMask } from "./ranked";

/** What happened in a match, whatever it was played for. */
export interface Played {
  turns: number;
  /** The match clock, in milliseconds — the SCREEN's, never the engine's (PROJECT_GUIDE.md §8a). */
  played: number;
  youArmy: number;
  species: SpeciesId;
  reason: GameOverReason | null;
}

/** Everything the card reports. Assembled by the shell from what the match actually did. */
export interface Recap extends Played {
  xpGained: number;
  colony: number;
  colonyDelta: number;
  mycel: number;
  /**
   * Larva this match paid, or `null` while the lucky hatch is still shut.
   *
   * It is banked either way (settle.ts) — null means "do not put it on the card", because
   * a currency whose only door does not open until chapter 10 is a question this screen
   * cannot answer.
   */
  larva: number | null;
  leveledTo: number | null;
  /** Its ranked points before and after, when it was played for those and not for troops. */
  ranked: { from: number; to: number } | null;
  /** Wins this weekend, after winning one of its matches. */
  weekendWins: number | null;
  /*
   * THERE IS NO CHALLENGE ON A RESULT CARD ANY MORE. The scripted ladder is gone
   * (ui/daily.ts), so a match is a match: "Victory" or "Defeat", never "Challenge
   * complete". What a day asks for is now answered by playing, and the card that
   * reports it is the daily list rather than this one.
   */
}

/** What its buttons do. The card neither knows nor cares how. */
export interface ResultActions {
  onAgain: () => void;
  /** Left out where the way on is also where the ant is chosen. */
  onChangeColony?: () => void;
  /** What the way on is called, when it is not simply another match. */
  again?: string;
  onHome: () => void;
}

/** Practice pays nothing and costs nothing, so its card says how it went and against whom. */
export function buildPracticeResult(winner: Player | null, recap: Played, level: string, act: ResultActions): HTMLElement {
  const against = el("div", "tag", `Practice · ${level}`);
  against.id = "overLevel";
  return resultCard(winner === "you", recap, act, [against]);
}

/** A match between friends is played for the score between them, so that is what its card has on it. */
export function buildFriendlyResult(winner: Player | null, recap: Played, score: string, act: ResultActions): HTMLElement {
  const between = el("div", "tag", score);
  between.id = "overLevel";
  return resultCard(winner === "you", recap, act, [between]);
}

export function buildResultCard(winner: Player | null, recap: Recap, act: ResultActions): HTMLElement {
  return resultCard(winner === "you", recap, act, payouts(recap));
}

/** The card itself: how it ended, whatever goes in the `middle`, the facts, and the ways on. */
function resultCard(won: boolean, recap: Played, act: ResultActions, middle: readonly HTMLElement[]): HTMLElement {
  const ov = el("div", "overlay");
  ov.id = "over";
  const wrap = el("div", "overModalWrap");

  const card = el("div", "card result " + (won ? "win" : "lose"));
  card.id = "overCard";

  const h1 = el("h1", undefined, won ? "Victory" : "Defeat");
  h1.id = "overTitle";
  const tag = el("div", "tag");
  tag.id = "overSub";
  tag.textContent = resultFlavour(won, recap.reason, recap.turns);
  card.append(h1, tag);

  card.append(...middle);

  // WHAT THE MATCH LOOKED LIKE. Quieter, and on a grid: four facts in a row across a
  // phone gave four different column widths and a fifth cell stranded underneath.
  const facts = el("div", "facts");
  facts.id = "overRecap";
  const fact = (k: string, v: string | number): HTMLElement => {
    const d = el("div", "fact");
    d.append(el("span", "fk", k), el("span", "fv", String(v)));
    return d;
  };
  facts.append(
    fact("Turns", recap.turns),
    fact("Colony", SPECIES[recap.species].name.split(" ")[0] ?? ""),
    fact("Your army", recap.youArmy),
    // NOT the enemy's army. By the time this card is up their colony has been overrun —
    // the finale has just washed the whole board in one colour — so a number for what
    // they had is a number for something that is not there. How long it took is the fact
    // the player does not otherwise have.
    fact("Time", clockOf(recap.played)),
  );
  card.appendChild(facts);

  const acts = el("div", "resultacts");
  const again = el("button", "cta begin", act.again ?? "Play again");
  again.id = "again";
  again.onclick = act.onAgain;

  const minor = el("div", "resultminor");
  if (act.onChangeColony) {
    const reSpecies = el("button", "ghostbtn", "Change colony");
    reSpecies.id = "reSpecies";
    reSpecies.onclick = act.onChangeColony;
    minor.appendChild(reSpecies);
  }

  const home = el("button", "ghostbtn", "Home");
  home.id = "overHome";
  home.onclick = act.onHome;

  minor.appendChild(home);
  acts.append(again, minor);
  card.appendChild(acts);

  wrap.appendChild(card);
  ov.appendChild(wrap);
  return ov;
}


const signed = (n: number): string => (n >= 0 ? `+${n}` : String(n));

function resultFlavour(won: boolean, reason: GameOverReason | null, turns: number): string {
  switch (reason) {
    case "surrender": return won
      ? `The enemy surrendered on turn ${turns}.`
      : `You surrendered on turn ${turns}. The hollow falls silent.`;
    case "left": return won
      ? `The enemy left the match on turn ${turns}.`
      : `You left the match on turn ${turns}.`;
    case "idle": return won
      ? `The enemy stopped playing on turn ${turns}.`
      : `You missed too many turns and lost on turn ${turns}.`;
    default: return won
      ? `Enemy nest captured on turn ${turns}. The fungus spreads.`
      : `The enemy reached your queen on turn ${turns}.`;
  }
}

/** What ranked paid or cost, where that leaves them, and whether it moved them up or down. */
function rankLine({ from, to }: { from: number; to: number }): HTMLElement {
  const was = placeOf(from), now = placeOf(to), by = to - from;
  const line = el("div", "rkresult"), words = el("b", undefined, now.from > was.from ? `Up to ${placeName(now)}`
    : now.from < was.from ? `Down to ${placeName(now)}` : placeName(now));
  line.id = "overRanked";
  words.appendChild(el("span", undefined, `${by >= 0 ? "+" : "−"}${Math.abs(by)} · ${exact(to)}`));
  line.append(rankMask(now), words, rankBar(to));
  return line;
}

function payouts(recap: Recap): HTMLElement[] {
  // WHAT IT PAID. Three cells, equal width, each one a currency the player recognises
  // from the top bar — the same marks, so the card reads as the bar being fed.
  const rewards = el("div", "payouts");
  rewards.id = "overRewards";
  const reward = (mark: string, value: string, note: string, kind: string): HTMLElement => {
    const cell = el("div", `payout pay-${kind}`);
    const head = el("div", "payv");
    // Units use the same crossed swords as the home troop count. Resources keep their
    // official currency marks; XP keeps its drawn star.
    head.append(
      mark === "swords" ? hudMark(mark, 17)
        : (RESOURCE_MARKS as readonly string[]).includes(mark) ? resourceMark(mark, 17) : icon(mark, 17),
      el("b", undefined, value),
    );
    cell.append(head, el("small", undefined, note));
    return cell;
  };
  rewards.append(
    // The colony leads the card, because it is what the match was played for. A loss is
    // marked as one: the figure carries the colony's own green only when it went UP.
    ...(recap.ranked ? [] : [reward("swords", `${recap.colonyDelta >= 0 ? "+" : "−"}${compact(Math.abs(recap.colonyDelta))}`,
      `${compact(recap.colony)} troops`, recap.colonyDelta >= 0 ? "colony" : "colony down")]),
    reward("mycel", signed(recap.mycel), "mycelium", "mycel"),
    reward("star", `+${recap.xpGained}`, "colony XP", "xp"),
  );
  const all: HTMLElement[] = recap.ranked ? [rankLine(recap.ranked), rewards] : [rewards];
  rewards.classList.toggle("two", !!recap.ranked);

  /*
   * THE LARVA IS ITS OWN LINE, not a fourth payout cell.
   *
   * A win pays one hatch, and that is a different KIND of thing from the three figures
   * above it: those are numbers going up, this is a door opening. It also cannot join
   * them — `.payouts` is three columns and a fourth cell would re-column the row on a
   * phone. Only shown once the hatch is open (Recap.larva).
   */
  if (recap.larva !== null && recap.larva > 0) {
    const line = el("div", "larvawon");
    line.id = "overLarva";
    line.append(
      resourceMark("brood", 16),
      el("b", undefined, `+${recap.larva} larva`),
      el("span", undefined, recap.larva === 1 ? "one lucky hatch" : "lucky hatches"),
    );
    all.push(line);
  }

  // A level-up is the one thing worth its own line — it is why the XP cell matters.
  if (recap.leveledTo !== null) {
    const banner = el("div", "levelup");
    banner.append(icon("star", 16), el("b", undefined, `Colony level ${recap.leveledTo}`));
    all.push(banner);
  }

  if (recap.weekendWins !== null) {
    const line = el("div", "levelup");
    line.id = "overWeekend";
    line.append(icon("crown", 16), el("b", undefined, `Wild Weekend: ${recap.weekendWins} of ${WEEKEND_STEPS.length} wins`));
    all.push(line);
  }
  return all;
}
