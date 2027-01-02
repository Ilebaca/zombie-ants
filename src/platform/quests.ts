import type { SpeciesId } from "../engine";

/**
 * Daily quests and the colony level, ported from the legacy build.
 *
 * The pool, the goals, the XP and the rewards are that build's QUEST_POOL verbatim, and the
 * level curve is its xpForLevel. What differs deliberately is *how the day's three are
 * chosen*: the legacy build rolls with Math.random and stores the result, this one derives
 * them from the day number (PROJECT_GUIDE.md §11). The player sees the same three all day either
 * way; deriving them means a reload cannot reroll, and a test can ask for any day it likes.
 *
 * Progress is recorded by the app shell from what a match reports. Nothing here watches the
 * engine, and the engine knows nothing about quests.
 */

/**
 * What a quest can ask for.
 *
 * There were four, and three of the six quests in the pool were "play N" or "win N" — so a
 * day's three regularly asked the same thing twice in different numbers. Every kind added
 * here is something the app was ALREADY counting and simply never asked about: queens
 * taken off the Hive, nests cracked, galleries dug, and turns played.
 */
export type QuestKind =
  | "play" | "win" | "conquered" | "ability" | "queen" | "nest" | "tunnel" | "turns"
  // Read off the board the match ENDED on rather than counted as it ran (`matchCredit`).
  | "tiles" | "army" | "seams" | "fast" | "playAs" | "winAs"
  // The other ways there are to play: for points, by the weekend's rule, and in Infinite.
  | "ranked" | "rankedWin" | "wild" | "climb" | "rows" | "climbTiles" | "climbBest"
  | "hatch";

/** Asked for in one go: falling short of it is worth nothing towards it. */
export const IN_ONE_GO: ReadonlySet<QuestKind> = new Set<QuestKind>(["climbBest"]);

export interface QuestReward {
  mycel?: number;
  pheromone?: number;
  /** One lucky hatch, and only ever for winning: no objective a defeat can finish may pay it. */
  larva?: number;
  /**
   * TROOPS, AS A PERCENTAGE OF THE COLONY, and written on the card as one: "put troops
   * reward in challenges to be percentage based".
   */
  troopPct?: number;
}

export interface QuestDef {
  id: string;
  icon: string;
  text: string;
  kind: QuestKind;
  goal: number;
  xp: number;
  reward: QuestReward;
  /** `playAs`/`winAs`: which colony. A day only draws one the player actually owns. */
  species?: SpeciesId;
  /** `fast`: the turn count a win has to come in under. */
  within?: number;
}

/**
 * WHAT A FINISHED MATCH DID, as the quests need to read it.
 *
 * The counting kinds are credited as they happen (`questProgress`) because the app is
 * standing right there when a tile is captured or an ability is cast. The rest are facts
 * about the board the match ENDED on — how much ground was held, how big the army got,
 * how fast the win came — and there is no moment during a match when those are true.
 */
export interface QuestFacts {
  won: boolean;
  /** The turn the match ended on. */
  turns: number;
  /** Tiles the player held at the end, veins included: the ground they finished with. */
  tiles: number;
  /** Soldiers on the board at the end. */
  army: number;
  /** Gem seams held at the end, of the four on the map. */
  seams: number;
  species: SpeciesId;
}

/**
 * HOW MUCH A FINISHED MATCH IS WORTH TO ONE QUEST — the single place that rule lives.
 *
 * Every end-of-match kind is answered here rather than by the settler calling
 * `questProgress` once per kind, because three of them are THRESHOLDS: "win inside 25
 * turns" and "hold 3 seams" are not counters the shell can add to without first knowing
 * what each live quest asked for. Spread across the settler it would be the pool's own
 * rules written somewhere the pool cannot see.
 */
export function matchCredit(def: QuestDef, facts: QuestFacts): number {
  switch (def.kind) {
    case "tiles": return facts.tiles;
    // THE BIGGEST ARMY FIELDED, not a running total: "field an army of 80" is one match
    // reaching eighty, and summing match after match would make it a play-N quest.
    case "army": return facts.army >= def.goal ? def.goal : 0;
    case "seams": return facts.seams >= def.goal ? def.goal : 0;
    case "fast": return facts.won && facts.turns <= (def.within ?? 0) ? 1 : 0;
    case "playAs": return facts.species === def.species ? 1 : 0;
    case "winAs": return facts.won && facts.species === def.species ? 1 : 0;
    default: return 0;
  }
}

export interface QuestState {
  id: string;
  progress: number;
  claimed: boolean;
}

/**
 * THE POOL — FORTY-FIVE OBJECTIVES, TEN A DAY.
 *
 * Asked for directly, and the sentence that decides every line of it: "daily challenges
 * should not be games you play, it should be things you do in the games you normally
 * play." Every one of these is satisfied by playing the game the way a player already
 * plays it — nothing here is a scenario or a detour. Ranked, Infinite, Wild Weekend and the
 * hatch came after it and were asked into it: "Update with all the new things we added."
 *
 * It was FIFTEEN with three drawn a day. Thirty with ten drawn is a day that asks for
 * most of what the game can do rather than a sample of it, and it is the number that
 * makes the list feel like a day's work instead of a chore to clear in one match.
 *
 * EACH PAYS XP AND EXACTLY ONE OTHER THING. Mycelium is the common one, pheromone the
 * next, and a handful pay the two that are not currencies you grind: LARVA (the rarest thing
 * a day can pay) and TROOPS, as a percentage of the colony.
 *
 * DOUBLED ONCE, asked for directly. `npm run economy` says what that does to the pacing.
 */
export const QUEST_POOL: readonly QuestDef[] = [
  // ---------------------------------------------------------------- TURN UP
  // The floor: cleared by playing at all. Something to tick on the way to the rest.
  { id: "play3", icon: "flag", text: "Play 3 matches", kind: "play", goal: 3, xp: 48, reward: { mycel: 14 } },
  { id: "play5", icon: "flag", text: "Play 5 matches", kind: "play", goal: 5, xp: 72, reward: { pheromone: 12 } },
  { id: "turns80", icon: "clock", text: "Play 80 turns", kind: "turns", goal: 80, xp: 44, reward: { pheromone: 8 } },
  { id: "turns120", icon: "clock", text: "Play 120 turns", kind: "turns", goal: 120, xp: 60, reward: { mycel: 16 } },
  { id: "abil5", icon: "spark", text: "Use 5 abilities", kind: "ability", goal: 5, xp: 40, reward: { mycel: 10 } },
  { id: "abil8", icon: "spark", text: "Use 8 abilities", kind: "ability", goal: 8, xp: 60, reward: { pheromone: 10 } },

  // Every win pays a larva, so there is always a way to one.
  { id: "hatch1", icon: "brood", text: "Hatch a larva", kind: "hatch", goal: 1, xp: 44, reward: { mycel: 14 } },
  { id: "hatch3", icon: "brood", text: "Hatch 3 larvae", kind: "hatch", goal: 3, xp: 60, reward: { pheromone: 14 } },

  // ------------------------------------------------------------------- WIN
  // A result rather than time at the board, and the only bucket that can be refused.
  { id: "win1", icon: "trophy", text: "Win a match", kind: "win", goal: 1, xp: 44, reward: { pheromone: 8 } },
  { id: "win2", icon: "trophy", text: "Win 2 matches", kind: "win", goal: 2, xp: 60, reward: { mycel: 16 } },
  { id: "win3", icon: "trophy", text: "Win 3 matches", kind: "win", goal: 3, xp: 80, reward: { larva: 2 } },
  { id: "win5", icon: "trophy", text: "Win 5 matches", kind: "win", goal: 5, xp: 110, reward: { troopPct: 5 } },
  { id: "nest1", icon: "anthill", text: "Win by taking the enemy nest", kind: "nest", goal: 1, xp: 68, reward: { mycel: 18 } },
  { id: "fast35", icon: "clock", text: "Win a match in 35 turns or fewer", kind: "fast", goal: 1, within: 35, xp: 76, reward: { troopPct: 3 } },

  // ---------------------------------------------------- RANKED, AND THE WEEKEND
  // The weekend's are only drawn while it is on.
  { id: "ranked2", icon: "trophy", text: "Play 2 Ranked matches", kind: "ranked", goal: 2, xp: 56, reward: { pheromone: 16 } },
  { id: "ranked3", icon: "trophy", text: "Play 3 Ranked matches", kind: "ranked", goal: 3, xp: 68, reward: { pheromone: 18 } },
  { id: "rankedWin1", icon: "trophy", text: "Win a Ranked match", kind: "rankedWin", goal: 1, xp: 68, reward: { mycel: 22 } },
  { id: "rankedWin2", icon: "trophy", text: "Win 2 Ranked matches", kind: "rankedWin", goal: 2, xp: 90, reward: { larva: 1 } },
  { id: "wild1", icon: "crown", text: "Win a Wild Weekend match", kind: "wild", goal: 1, xp: 68, reward: { pheromone: 18 } },
  { id: "wild2", icon: "crown", text: "Win 2 Wild Weekend matches", kind: "wild", goal: 2, xp: 84, reward: { mycel: 26 } },

  // -------------------------------------------------------------- INFINITE
  // A run that only ever goes up is about forty rows and fifty tiles (`tools/infinite.ts`), and
  // all but one of these add up over as many runs as it takes.
  { id: "climb2", icon: "play", text: "Play 2 runs of Infinite", kind: "climb", goal: 2, xp: 44, reward: { pheromone: 14 } },
  { id: "rows60", icon: "arrow-up", text: "Climb 60 rows in Infinite", kind: "rows", goal: 60, xp: 60, reward: { mycel: 22 } },
  { id: "rows120", icon: "arrow-up", text: "Climb 120 rows in Infinite", kind: "rows", goal: 120, xp: 80, reward: { pheromone: 20 } },
  { id: "climbTiles100", icon: "board", text: "Take 100 tiles in Infinite", kind: "climbTiles", goal: 100, xp: 68, reward: { pheromone: 16 } },
  { id: "climb40", icon: "arrow-up", text: "Climb 40 rows in one run of Infinite", kind: "climbBest", goal: 40, xp: 76, reward: { mycel: 24 } },

  // ---------------------------------------------------------------- GROUND
  // What the game is actually played for: tiles taken, tiles held, and what stands on them.
  { id: "conq25", icon: "antarium", text: "Conquer 25 enemy tiles", kind: "conquered", goal: 25, xp: 44, reward: { mycel: 12 } },
  { id: "conq35", icon: "antarium", text: "Conquer 35 enemy tiles", kind: "conquered", goal: 35, xp: 60, reward: { pheromone: 10 } },
  { id: "conq50", icon: "antarium", text: "Conquer 50 enemy tiles", kind: "conquered", goal: 50, xp: 80, reward: { mycel: 20 } },
  { id: "tiles45", icon: "board", text: "Control 45 tiles across your matches", kind: "tiles", goal: 45, xp: 44, reward: { pheromone: 8 } },
  { id: "tiles90", icon: "board", text: "Control 90 tiles across your matches", kind: "tiles", goal: 90, xp: 68, reward: { mycel: 18 } },
  { id: "army70", icon: "swords", text: "Finish a match with an army of 70", kind: "army", goal: 70, xp: 56, reward: { mycel: 14 } },
  { id: "seams2", icon: "mycel", text: "Finish a match holding 2 gem seams", kind: "seams", goal: 2, xp: 52, reward: { pheromone: 10 } },

  // ------------------------------------------------------------------ HIVE
  // The wild queen in the middle. The one thing on the board both colonies want.
  { id: "queen1", icon: "crown", text: "Take the Hive queen", kind: "queen", goal: 1, xp: 56, reward: { mycel: 14 } },
  { id: "queen2", icon: "crown", text: "Take 2 Hive queens", kind: "queen", goal: 2, xp: 76, reward: { pheromone: 14 } },
  { id: "queen3", icon: "crown", text: "Take 3 Hive queens", kind: "queen", goal: 3, xp: 100, reward: { troopPct: 5 } },

  // --------------------------------------------------------------- TUNNELS
  // Only rolled for a colony that can dig, or it is a day's objective nobody can clear.
  { id: "tunnel2", icon: "granary", text: "Dig 2 galleries", kind: "tunnel", goal: 2, xp: 52, reward: { mycel: 14 } },
  { id: "tunnel3", icon: "granary", text: "Dig 3 galleries", kind: "tunnel", goal: 3, xp: 68, reward: { pheromone: 10 } },

  // -------------------------------------------------------------- COLONIES
  // "Play 5 matches with <race name>", asked for by name. Only ever drawn for a colony
  // the player OWNS — an objective naming a colony they cannot field is one they cannot
  // clear, which is the one thing a daily list must never contain.
  { id: "asGhost", icon: "antarium", text: "Play 3 matches as the Ghost Ant", kind: "playAs", species: "ghost", goal: 3, xp: 60, reward: { mycel: 16 } },
  { id: "asPharaoh", icon: "antarium", text: "Play 3 matches as the Pharaoh Ant", kind: "playAs", species: "pharaoh", goal: 3, xp: 60, reward: { pheromone: 10 } },
  { id: "asLeaf", icon: "antarium", text: "Play 3 matches as the Leafcutter Ant", kind: "playAs", species: "leafcutter", goal: 3, xp: 60, reward: { mycel: 16 } },
  { id: "asFire", icon: "antarium", text: "Play 3 matches as the Fire Ant", kind: "playAs", species: "fire", goal: 3, xp: 60, reward: { pheromone: 10 } },
  { id: "winArmy", icon: "trophy", text: "Win a match as the Army Ant", kind: "winAs", species: "army", goal: 1, xp: 68, reward: { mycel: 18 } },
  { id: "winCarpenter", icon: "trophy", text: "Win a match as the Carpenter Ant", kind: "winAs", species: "carpenter", goal: 1, xp: 68, reward: { troopPct: 3 } },
  { id: "asBullet", icon: "antarium", text: "Play 3 matches as the Bullet Ant", kind: "playAs", species: "bullet", goal: 3, xp: 60, reward: { pheromone: 12 } },
  { id: "winDemon", icon: "trophy", text: "Win a match as the Demon Ant", kind: "winAs", species: "demon", goal: 1, xp: 68, reward: { mycel: 18 } },
];

/**
 * The buckets a day is drawn from, in the order the list reads.
 *
 * Seven of them, each contributing its share of the ten, so a day asks for seven different
 * SORTS of thing rather than ten numbers of one. Drawing ten at random from one pile is
 * how a day ends up being four tile counts — which is the fault the three-bucket version
 * of this already existed to prevent, at a scale where it matters three times as much.
 */
const BUCKETS: readonly { kinds: readonly QuestKind[]; take: number }[] = [
  { kinds: ["play", "turns", "ability", "hatch"], take: 2 },
  { kinds: ["win", "nest", "fast"], take: 2 },
  { kinds: ["ranked", "rankedWin", "wild"], take: 1 },
  { kinds: ["climb", "rows", "climbTiles", "climbBest"], take: 1 },
  { kinds: ["conquered", "tiles", "army", "seams"], take: 2 },
  { kinds: ["queen", "tunnel"], take: 1 },
  { kinds: ["playAs", "winAs"], take: 1 },
];

/**
 * Paid on top when every one of a day's objectives is claimed.
 *
 * FIVE HONEY, every day, asked for directly. It is the one thing in the game that is hard to come
 * by for nothing, so it is the one thing worth clearing all ten for.
 */
export const QUEST_SWEEP_BONUS = { honey: 5 } as const;

export const QUESTS_PER_DAY = 10;

/** What ten new ones cost in honey, as often in a day as anybody likes. Asked for directly. */
export const QUEST_REFRESH_COST = 10;

export const questDef = (id: string): QuestDef | undefined =>
  QUEST_POOL.find((q) => q.id === id);

/** What a percentage of a colony this size comes to. At least one: the card promised something. */
export function questTroops(colony: number, pct: number | undefined): number {
  return pct && pct > 0 ? Math.max(1, Math.round((colony * pct) / 100)) : 0;
}

/** Local-day index. Local, not UTC: the player's midnight is the one they experience. */
export function dayIndex(now: number = Date.now()): number {
  const d = new Date(now);
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
}

/** Milliseconds until the next local midnight — the countdown the screen shows. */
export function msUntilRollover(now: number = Date.now()): number {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() - now;
}

/**
 * A day's ten objectives, derived from the day number.
 *
 * DERIVED, never rolled and stored (§11) — a reload cannot reroll (paying for new ones can), and a test can ask for
 * any day it likes. Taken a few from each bucket rather than ten off the pile, because
 * ten independent draws regularly produce four tile counts and no win.
 *
 * WHAT THE PLAYER CAN ACTUALLY DO decides what is eligible, never what the list looks
 * like: a tunnelling objective needs a colony that digs, and "play 3 matches as the Fire
 * Ant" needs the Fire Ant. An objective nobody can clear is the one thing a daily list
 * must not contain, and it would sit there all day being uncleared.
 *
 * Eligibility affects only a NEW roll; the profile keeps the day's selection for the
 * whole day, so buying a colony at noon does not rewrite the morning's list.
 *
 * A bucket short of its share is made up from the rest of the pool, so the day always has
 * its ten however the eligibility falls.
 */
export interface QuestEligibility {
  /** Colonies the player owns. A `playAs`/`winAs` objective is drawn only for these. */
  owned?: readonly SpeciesId[];
  canTunnel?: boolean;
  /** Whether it is a Wild Weekend, which starts and ends with the day. */
  weekend?: boolean;
  /** How many times today's have been swapped already, and what the new ones must not be. */
  round?: number;
  besides?: readonly string[];
}

export function rollQuests(day: number, eligibility: QuestEligibility | boolean = true): QuestState[] {
  // The old signature was a bare `canTunnel` boolean and several callers still read best
  // as one, so it is still accepted rather than every call site growing an object.
  const rules: QuestEligibility = typeof eligibility === "boolean"
    ? { canTunnel: eligibility } : eligibility;
  const canTunnel = rules.canTunnel ?? true;
  const owned = rules.owned;
  const allowed = (q: QuestDef): boolean => {
    if (q.kind === "tunnel" && !canTunnel) return false;
    if (q.kind === "wild" && rules.weekend === false) return false;
    if (q.species && owned && !owned.includes(q.species)) return false;
    return true;
  };
  const fresh = (q: QuestDef): boolean => allowed(q) && !rules.besides?.includes(q.id);
  const rng = mulberry32(hash(day + (rules.round ?? 0) * 1_000_003));
  const picked: QuestDef[] = [];
  /*
   * A BUCKET SPENDS ITS SHARE ON DIFFERENT KINDS FIRST.
   *
   * The ground bucket takes three out of four kinds, so drawn flat it regularly handed
   * out three tile counts in a row — the fault the buckets exist to prevent, reappearing
   * inside one of them. Kinds already taken are set aside and only come back if the
   * bucket runs out of fresh ones, which is what keeps the day at ten.
   */
  const draw = (from: QuestDef[], count: number): void => {
    let bag = [...from];
    const used = new Set<QuestKind>();
    for (let n = 0; n < count && bag.length && picked.length < QUESTS_PER_DAY; n++) {
      const unused = bag.filter((q) => !used.has(q.kind));
      const pool = unused.length ? unused : bag;
      const q = pool[Math.floor(rng() * pool.length)];
      if (!q) break;
      picked.push(q);
      used.add(q.kind);
      bag = bag.filter((x) => x !== q);
    }
  };
  for (const bucket of BUCKETS) {
    draw(QUEST_POOL.filter((q) => bucket.kinds.includes(q.kind) && fresh(q)), bucket.take);
  }
  // Backstop: never hand back fewer than ten, whatever the eligibility happens to leave.
  for (const may of [fresh, allowed]) draw(QUEST_POOL.filter((q) => !picked.includes(q) && may(q)), QUESTS_PER_DAY);
  return picked.map((q) => ({ id: q.id, progress: 0, claimed: false }));
}

export const isComplete = (state: QuestState): boolean => {
  const def = questDef(state.id);
  return !!def && state.progress >= def.goal;
};

export const isClaimable = (state: QuestState): boolean => !state.claimed && isComplete(state);

/* ------------------------------------------------------------- COLONY LEVEL */

/** XP to go from level L to L+1. Gentle early, steepens — the legacy curve exactly. */
export const xpForLevel = (level: number): number =>
  Math.round(80 + (level - 1) * 45 + Math.pow(level - 1, 1.6) * 8);

export interface LevelProgress {
  level: number;
  /** XP banked inside the current level, and what the level costs. */
  into: number;
  need: number;
  pct: number;
}

export function levelProgress(totalXp: number): LevelProgress {
  let level = 1;
  let xp = Math.max(0, Math.floor(totalXp));
  while (xp >= xpForLevel(level)) {
    xp -= xpForLevel(level);
    level++;
  }
  const need = xpForLevel(level);
  return { level, into: xp, need, pct: xp / need };
}

/** Every few levels pays something the player must tap to claim. */
export function levelReward(level: number): QuestReward & { label: string } {
  if (level % 10 === 0) return { mycel: 90, pheromone: 200, label: "90 mycelium + 200 pheromone crystals" };
  if (level % 5 === 0) return { mycel: 60, label: "60 mycelium" };
  if (level % 2 === 0) return { pheromone: 200, label: "200 pheromone crystals" };
  return { mycel: 25, label: "25 mycelium" };
}

/** Levels reached but not yet claimed. Level 1 is free, so claims start once level 2 lands. */
export function unclaimedLevels(totalXp: number, claimed: readonly number[]): number[] {
  const current = levelProgress(totalXp).level;
  const out: number[] = [];
  for (let l = 1; l < current; l++) if (!claimed.includes(l)) out.push(l);
  return out;
}

/* ------------------------------------------------------------------ RANDOM */

/** A day number is a small integer; spread it before use or consecutive days correlate. */
function hash(n: number): number {
  let x = (n | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
