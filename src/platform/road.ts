/**
 * The Colony Road: a ladder of rewards paid out as the colony grows.
 *
 * It used to be a Trophy Road — a hundred stops two hundred and fifty trophies apart,
 * running to twenty-five thousand and stopping. That shape belongs to a rating, which is a
 * number about the player. The colony is a number about the COLONY, and a colony compounds
 * (colony.ts), so the road has to compound with it: every stop is a fixed MULTIPLE of the
 * one before, and a hundred of them carry it from a few dozen troops to past a trillion.
 *
 * A reward keeps its original index as a stable id rather than using a rounded colony
 * size. Its displayed checkpoint can move: roadKey maps the new position to that id,
 * while rewardFor always resolves the original payout. Paid claims survive reordering.
 *
 * Pure functions — no storage, no DOM. The screen renders whatever `roadStops()` returns,
 * and `ProfileStore.claimRoad` is the only thing that pays out, so the table can be retuned
 * without touching either.
 *
 * Two tracks, as in the legacy build. Both pay at every checkpoint now — a chapter's purse
 * split five ways — but the PASS half only to players who hold the Colony Pass. The pass is the RevenueCat integration point
 * (roadmap step 5) — `ProfileStore.grantPass()` is what a purchase calls.
 */
import { roadAvatar } from "./avatars";
import { COLONY_START } from "./colony";
import { TRAIT_TIERS } from "./traits";
import type { TraitTier } from "./traits";

/**
 * A chapter is TWO checkpoints wide, and the second is the one that closes it.
 *
 * IT WAS FIVE, AND FIVE MADE THE REWARDS MEANINGLESS AT THE BOTTOM. The whole ladder is a
 * fixed ratio from a young colony to five million, so the number of rungs IS the size of
 * the step between them: two hundred and fifty rungs is 4.4% each, which at a starting
 * colony of a hundred is a checkpoint every four troops. "Should be a bigger gap between
 * rewards, at least a double."
 *
 * Two rungs a chapter is a hundred of them and an 11.4% step — two and a half times the
 * gap, and the same fifty chapters, fifty regions and fifty avatars on the other side of
 * it. The rewards do not shrink either: a chapter has a PURSE (`freePurse`/`passPurse`)
 * and its checkpoints divide it, so fewer checkpoints means BIGGER ones and the road's
 * lifetime income is exactly what it was — the band `economy.test.ts` holds mycelium to
 * never moves.
 *
 * THE OPENER PAYS THE PICTURE AND THE CLOSER PAYS THE PURSE. With five rungs the middle
 * one was the avatar and the last was the biggest share; with two there is one of each,
 * which is the same shape with nothing in between.
 */
export const ROAD_CHAPTER_STOPS = 2;
export const ROAD_CHAPTERS = 50;
export const ROAD_STOPS = ROAD_CHAPTERS * ROAD_CHAPTER_STOPS;

/**
 * The last rung, and the ladder that reaches it: from a brand-new colony to five million.
 *
 * The last rung used to be two trillion, which is what a flat compounding win rate reaches
 * — and a chapter-50 victory paid a hundred and thirty-six billion troops, a number that
 * has stopped meaning anything. The win share tapers now (colony.ts), and the road's top
 * comes down to meet it: five million is about two hundred wins of climbing, and a victory
 * there pays a hundred and fifty thousand.
 */
export const ROAD_LAST = 5e6;

/**
 * What each rung multiplies the one before it by.
 *
 * Solved from the two ends rather than picked, so retuning either end keeps the ladder
 * evenly spaced instead of bunching at one of them.
 *
 * AND IT IS ANCHORED AT THE STARTING COLONY, not at the first rung. "Then next reward
 * should be as close to a starting unit count as the one reward it to another. Same
 * ratio." The first checkpoint used to be typed in — a hundred troops, two and a half
 * times a new colony — so the first step of the road was nothing like any of the two
 * hundred and forty-nine after it. Now every step is the same multiple, the first one
 * included: a new colony is already standing on the ladder, one rung below the first
 * reward.
 */
export const ROAD_GROWTH = (ROAD_LAST / COLONY_START) ** (1 / ROAD_STOPS);

/** The first rung — one ordinary step above a colony that has never won anything. */
export const ROAD_FIRST = COLONY_START * ROAD_GROWTH;

export type RoadTrack = "free" | "pass";

export interface RoadReward {
  mycel?: number;
  pheromone?: number;
  /** On a few stops of the free track (`HONEY_CHAPTERS`). The only other honey for nothing is a cleared day's. */
  honey?: number;
  /** An avatar id (`platform/avatars.ts`). One checkpoint a chapter pays one of these. */
  avatar?: string;
  /** Guaranteed rarity; the trait definition is randomly chosen once at claim time. */
  trait?: TraitTier;
}

export interface RoadStop {
  /** Displayed checkpoint, counting from one. Reward ids are supplied by roadKey. */
  index: number;
  /** Troops needed to reach it. */
  colony: number;
  chapter: number;
  free: RoadReward | null;
  pass: RoadReward | null;
}

/** The colony size that reaches rung `index` (1-based). */
export function stopColony(index: number): number {
  if (index < 1) return COLONY_START;
  const raw = COLONY_START * ROAD_GROWTH ** index;
  // Rounded to something a player would read: three significant figures is as much as the
  // compact label can show anyway, and a rung of "1,047,382" is a number nobody wants.
  return roundish(raw);
}

/**
 * Round to three significant figures, so every rung reads as a round-ish number.
 *
 * THREE EVERYWHERE, including under a thousand — that case used to round to the nearest
 * TEN, which is only two figures at a hundred. With two rungs to a chapter the step there
 * was 15%, so it never showed; at five checkpoints a chapter the step is 4.4%, which is
 * four troops at the first rung — and the nearest ten put rungs one and two BOTH on 100.
 * Two checkpoints asking for the same colony is one the player can never be short of, and
 * `stopReached(100)` answered 2.
 */
function roundish(n: number): number {
  const mag = Math.max(1, 10 ** (Math.floor(Math.log10(n)) - 2));
  return Math.round(n / mag) * mag;
}

/** Stable original reward id at a displayed stop, used for persisted claims. */
export const roadKey = (track: RoadTrack, index: number): string =>
  `${track === "pass" ? "p" : "f"}${rewardIndex(track, index)}`;

/**
 * Reorder existing rewards within neighboring chapter pairs. This swap is its own
 * inverse: it maps a displayed stop to its original reward id and that id back to
 * its new stop. Saved keys continue to identify exactly the reward already paid.
 */
function rewardIndex(track: RoadTrack, index: number): number {
  if (index < 1 || index > ROAD_STOPS) return index;
  const rung = rungOfChapter(index);
  // The free track shuffles its PURSE rung and the pass track its PICTURE rung, so the
  // two cards at one checkpoint are never both the neighbouring chapter's.
  const swap = track === "free" ? rung === ROAD_CHAPTER_STOPS : rung === 1;
  if (!swap) return index;
  const paired = index + (chapterAt(index) % 2 === 1 ? ROAD_CHAPTER_STOPS : -ROAD_CHAPTER_STOPS);
  return paired <= ROAD_STOPS ? paired : index;
}

/**
 * Reward tables, ported from the legacy build's roadFree/roadPass — but PRICED, not copied.
 *
 * Legacy pays some stops in larva, the lucky-hatch currency, which is not ported; those
 * stops pay pheromone instead. The conversion was fifty, chosen so the numbers looked like
 * the legacy ones, and nobody checked it against what pheromone actually BUYS. A research
 * level costs forty to a hundred and eighty, so a single ten-larva stop was paying for
 * five of them, and the whole research economy — every track on all eight colonies — was
 * covered three times over before the road was half walked.
 *
 * Four is the rate that makes a larva worth about a tenth of a research level, so a stop
 * that pays ten of them buys one. The mycelium numbers came down with it: the free track
 * alone used to pay more mycelium than everything in the game costs.
 */
const LARVA_IN_PHEROMONE = 4;

/** Which chapter a rung belongs to, 1-based. The one answer, so nothing derives it twice. */
export const chapterAt = (index: number): number => Math.ceil(index / ROAD_CHAPTER_STOPS);

/** Which checkpoint of its chapter a rung is, 1..ROAD_CHAPTER_STOPS. */
export const rungOfChapter = (index: number): number =>
  ((index - 1) % ROAD_CHAPTER_STOPS) + 1;

/** The rung that closes a chapter — the one paying the big share of its purse. */
export const isChapterEnd = (index: number): boolean =>
  rungOfChapter(index) === ROAD_CHAPTER_STOPS;

/**
 * WHAT A WHOLE CHAPTER PAYS, per track. The checkpoints inside it divide this up.
 *
 * These original purses remain the source of truth for saved reward ids. The display
 * order mixes their resource rewards across neighboring chapters without changing any
 * original payout or the road's total currency supply.
 *
 * Both are the totals the two-rung road paid, carried over exactly: the free track's
 * per-chapter reward is the number it always was, and the pass track's is its old
 * per-chapter average (155 mycelium and 28 pheromone a chapter, 7,750 and 1,400 over the
 * fifty). Retuning the road is retuning these two lines and nothing else.
 */
const freePurse = (chapter: number): RoadReward =>
  chapter % 2 === 0 ? { pheromone: 10 * LARVA_IN_PHEROMONE } : { mycel: 100 + chapter * 5 };

const passPurse = (chapter: number): RoadReward =>
  chapter % 2 === 0 ? { pheromone: 56 } : { mycel: 310 };

/**
 * HOW ONE CHAPTER'S PURSE IS SHARED OUT ACROSS ITS FIVE CHECKPOINTS.
 *
 * The fifth marks the end of the chapter, so it has to be worth visibly more than the four
 * before it: each of those takes an eighth, and the last takes WHAT IS LEFT rather than a
 * fraction of its own — four times an eighth, and a chapter that pays exactly its purse
 * however the eighths round. Computed as its own half it would drift by a troop or two per
 * chapter, which over fifty of them is the road quietly paying something else.
 */
const STEP_SHARE = 1 / 8;

/**
 * THE ONE CHECKPOINT A CHAPTER THAT PAYS A FACE INSTEAD OF A PURSE.
 *
 * Fifty avatars, one per chapter, asked for directly — "50 best ones available in colony
 * road, one per each chapter, somewhere instead of the resources". It was the middle of
 * five; with two rungs to a chapter it is the OPENER, because the closer has to stay the
 * visibly biggest currency payout. So a chapter is a picture and then a purse.
 *
 * It is the FREE track, so the whole set is walked to rather than bought.
 */
const AVATAR_RUNG = 1;

/**
 * HOW ONE CHAPTER'S PURSE IS SHARED OUT ACROSS THE CHECKPOINTS THAT PAY CURRENCY.
 *
 * AND THE CHAPTER STILL PAYS EXACTLY ITS PURSE, which is the entire care here. The free
 * track's avatar rung pays no currency, so letting its eighth simply fall on the floor
 * would quietly cut the road's lifetime income by an eighth of every chapter — straight
 * through the band `economy.test.ts` holds mycelium and pheromone to (§8c), for a change
 * that is supposed to be about pictures.
 *
 * So `paying` is how many checkpoints of this track's chapter take a share, and it is
 * FOUR on both: the middle rung pays a free avatar or a premium trait instead of currency.
 * The separate track cards retain this existing distribution. Each ordinary stop
 * takes an eighth and the CLOSER takes WHAT IS LEFT rather than a fraction of its own —
 * so the sum is the purse to the troop. Computed as its own eighth the closer would
 * drift by a troop or two per chapter, which over fifty of them is the road quietly
 * paying something other than what it says.
 */
function splitPurse(purse: RoadReward, rung: number, paying: number): RoadReward {
  // A floor of one, so a purse small enough to round an eighth to nothing still pays
  // something at every checkpoint: a reward of zero is a checkpoint that lied.
  const share = (total: number): number => {
    const step = Math.max(1, Math.round(total * STEP_SHARE));
    if (rung !== ROAD_CHAPTER_STOPS) return step;
    return Math.max(1, total - step * (paying - 1));
  };
  const out: RoadReward = {};
  if (purse.mycel) out.mycel = share(purse.mycel);
  if (purse.pheromone) out.pheromone = share(purse.pheromone);
  return out;
}

/** The free track pays currency at every checkpoint but the avatar one. */
const FREE_PAYING = ROAD_CHAPTER_STOPS - 1;

/**
 * Free track: a share of the chapter's purse at four of its five checkpoints, and the
 * chapter's avatar at the middle checkpoint.
 */
function originalFreeReward(index: number): RoadReward | null {
  if (index < 1 || index > ROAD_STOPS) return null;
  const chapter = chapterAt(index);
  const rung = rungOfChapter(index);
  if (rung === AVATAR_RUNG) {
    const id = roadAvatar(chapter);
    // A chapter with no avatar left in the table falls back to an ordinary share rather
    // than paying nothing: a checkpoint that hands over nothing at all is the one thing
    // this road may not have, and the table is shorter than the road the day somebody
    // retunes `ROAD_CHAPTERS` without painting more faces. It over-pays that chapter by
    // an eighth, which is the right way round — the alternative is a dead rung.
    return id ? { avatar: id } : splitPurse(freePurse(chapter), 1, FREE_PAYING);
  }
  return splitPurse(freePurse(chapter), rung, FREE_PAYING);
}

/** Rarity advances through five equal stages of the road, without a rarity roll. */
export function roadTraitTier(chapter: number): TraitTier {
  const stage = Math.floor((chapter - 1) * TRAIT_TIERS.length / ROAD_CHAPTERS);
  return TRAIT_TIERS[stage] ?? "common";
}

/** The premium middle checkpoint pays a random trait of the chapter's guaranteed tier. */
function originalPassReward(index: number): RoadReward | null {
  if (index < 1 || index > ROAD_STOPS) return null;
  const rung = rungOfChapter(index);
  if (rung === AVATAR_RUNG) return { trait: roadTraitTier(chapterAt(index)) };
  return splitPurse(passPurse(chapterAt(index)), rung, FREE_PAYING);
}

/**
 * A little honey every now and then, on a card of its own: 5 at the end of these chapters, and two of
 * them make a Worker Chest (chests.ts). Each stands where 40 crystals were, which it is worth more than.
 */
export const HONEY_CHAPTERS: readonly number[] = [5, 11, 17, 23, 29, 35, 41, 47];
export const HONEY_STOP = 5;

/** It goes by where a stop IS, and not by which purse was moved there. */
const sweetened = (reward: RoadReward | null, index: number): RoadReward | null =>
  reward && isChapterEnd(index) && HONEY_CHAPTERS.includes(chapterAt(index)) ? { honey: HONEY_STOP } : reward;

/** Rewards at a displayed stop; their original ids and amounts are preserved. */
export function freeReward(index: number): RoadReward | null {
  return sweetened(originalFreeReward(rewardIndex("free", index)), index);
}

export function passReward(index: number): RoadReward | null {
  return originalPassReward(rewardIndex("pass", index));
}

export function roadStops(): RoadStop[] {
  const out: RoadStop[] = [];
  for (let i = 1; i <= ROAD_STOPS; i++) {
    out.push({
      index: i,
      colony: stopColony(i),
      chapter: chapterAt(i),
      free: freeReward(i),
      pass: passReward(i),
    });
  }
  return out;
}

/** Look a reward back up from its claim key. Returns null for a key that pays nothing. */
export function rewardFor(key: string): RoadReward | null {
  if (!/^[fp][1-9]\d*$/.test(key)) return null;
  const track = key[0];
  const index = Number(key.slice(1));
  if (!Number.isSafeInteger(index) || index <= 0) return null;
  if (track === "f") return sweetened(originalFreeReward(index), rewardIndex("free", index));
  if (track === "p") return originalPassReward(index);
  return null;
}

/** The colony size a claim key asks for, so the store can refuse one not yet reached. */
export const roadColony = (key: string): number =>
  stopColony(rewardIndex(key[0] === "p" ? "pass" : "free", Number(key.slice(1))));
export const isPassKey = (key: string): boolean => key[0] === "p";

/** The rung the colony is standing on, 0 before the first one. */
export function stopReached(colony: number): number {
  let reached = 0;
  for (let i = 1; i <= ROAD_STOPS; i++) {
    if (colony >= stopColony(i)) reached = i; else break;
  }
  return reached;
}

/**
 * THE ROAD RUNS THROUGH TEN PLACES, five chapters each.
 *
 * A region is what the board LOOKS like — the ground a match is played on is painted per
 * region rather than per chapter (`ui/regions.ts`), so climbing the road changes the world
 * every five chapters instead of every one. Ten pictures is a set somebody can actually
 * paint; fifty is not.
 *
 * It lives beside `chapterOf` for the same reason that does: it is a fact about the road,
 * and the screen that draws the ground and anything that ever NAMES the place have to get
 * the same answer. The width is derived, never written twice — `road.test.ts` holds that
 * the ten of them cover the fifty chapters exactly.
 */
export const REGIONS = [
  "Forest floor", "Desert", "Volcano", "Rainforest canopy", "Mangrove wetland",
  "Savanna grassland", "Cave system", "Permafrost tundra", "Amber deposit", "Fungal bloom",
] as const;

/** How many chapters one region spans. */
export const REGION_CHAPTERS = ROAD_CHAPTERS / REGIONS.length;

/** Which region a chapter is played in, 1-based. Clamped, so a broken save still draws. */
export const regionOf = (chapter: number): number =>
  Math.min(REGIONS.length, Math.max(1, Math.ceil(Math.round(chapter) / REGION_CHAPTERS)));

/** Its name, for anything that says where the player is. */
export const regionName = (region: number): string =>
  REGIONS[Math.min(REGIONS.length, Math.max(1, Math.round(region))) - 1] ?? REGIONS[0];

/**
 * Which chapter of the road a colony this size is playing through.
 *
 * It lives here rather than beside the thing that first needed it (the opponent search):
 * it is a fact about the road, and the granary asks the same question to decide which of
 * its levels are open. Two copies of this arithmetic would be two answers on one screen.
 */
export const chapterOf = (colony: number): number =>
  Math.min(ROAD_CHAPTERS, Math.max(1, chapterAt(stopReached(colony) + 1)));

export function rewardText(r: RoadReward): string {
  return [
    r.honey ? `+${r.honey} honey` : "",
    r.mycel ? `+${r.mycel} mycelium` : "",
    r.pheromone ? `+${r.pheromone} pheromone crystal${r.pheromone === 1 ? "" : "s"}` : "",
    r.avatar ? "A new avatar" : "",
    r.trait ? `A random ${r.trait} trait` : "",
  ].filter(Boolean).join("  ");
}
