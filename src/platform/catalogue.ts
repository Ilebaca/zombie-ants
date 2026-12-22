/**
 * The progression catalogue: what the Anthill and Antarium sell, and what it says on the tin.
 *
 * This is meta-layer data, not rules. The engine owns the *effect* of a chamber or research
 * level (PlayerMods); this file owns the price, the icon and the sentence the player reads.
 *
 * `icon` names a mark in src/ui/icons.ts. These were emoji, which meant a crown, an egg and
 * a pair of swords from three different illustrators sitting in one list.
 * Keeping the wording here means a copy change never touches combat maths.
 *
 * The effect strings must stay in step with the engine — each one names the file that
 * implements it, so a balance change has a paper trail back to the text the player sees.
 */
import { CHAMBER_MAX, SPECIES_LEVEL_MAX, SPECIES, TIERS as TIER_DEFS, chamberGain } from "../engine";
import type { SpeciesId, TierId } from "../engine";
import type { ChamberId } from "./profile";

export interface ChamberDef {
  id: ChamberId;
  icon: string;
  name: string;
  desc: string;
  max: number;
  /** What the chamber moves, and by how much — see `GainDef`. */
  gain: GainDef;
}

/**
 * WHAT A LEVEL IS WORTH: the stat, what it reads NOW, and what the next one adds.
 *
 * Three parts, because the band shows three things on one strip — a mark, the figure a
 * player has, and in green the figure they would gain. `at` and `step` are written out
 * per chamber rather than derived from a single number, because the units are not the
 * same shape: one is a count, one is a count per turn, two are percentages and one of
 * those counts DOWNWARD.
 */
export interface GainDef {
  /** The mark for the thing this moves. A name in src/ui/icons.ts. */
  icon: string;
  /** What the figure is OF, in two or three words. */
  label: string;
  /** What the stat reads at this level, written for the player. */
  at: (level: number) => string;
  /** What the NEXT level would add, or null at the cap. */
  step: (level: number, max: number) => string | null;
}

/**
 * Anthill chambers. The order and the names are the legacy build's CHAMBERS table
 * verbatim; THE EFFECT LINES ARE NOT, any more.
 *
 * They were sentences — "Base hatches +1 soldier per turn" — written for a panel that
 * opened on its own and had a column to itself. They sit on a soil band now, beside a
 * name, a row of level squares and a price, and a sentence there is the longest thing on
 * a line that is mostly numbers. Asked for directly: "remove soldier from sentances.
 * Make it shorter showing how much. For example 1/turn -> 2/turn."
 *
 * So each one is the FIGURE and what it is a figure of, and nothing else — and the
 * names are SHORT, because the strip is a mark, two figures, a name and a price on one
 * line, and a 320-wide phone has 50 pixels for the name. "Base defence" was cut to
 * "Base defe…" there; the shield beside it was already saying "defence", so the word
 * that went is the one the mark repeats. The word that
 * went first is "soldier", because every number in this game is soldiers — the colony is
 * counted in them and the board is played in them — so naming them says nothing a player
 * did not already know.
 *
 * ...AND THEN THE WORDS WENT TOO. "Under it should be dedicated full width area for what
 * is actually increased. We need a bold simple icon on the left and nmbered value next to
 * it", and then a reference picture: a stat ROW — a bold mark in a coloured tile, the
 * stat's name over the figure the player has, and the figure the next level adds beside
 * it in green.
 *
 * So each chamber carries a `GainDef` instead of a sentence: the mark, the name, what it
 * reads now, and what one more level is worth. The green figure is the INCREASE, never
 * the total — it is the only number on the screen that answers "what does this button
 * actually buy me".
 *
 * TWO CHAMBERS SHARE THE SWORDS, and that is right: both of them add soldiers. What tells
 * them apart is the NAME over the figure — one pays once at the start, the other every
 * turn.
 */
/**
 * THE NEST IS READ AS SOIL HORIZONS, and each upgrade is one of them.
 *
 * Asked for directly: "it needs to be like we are looking at the layers of dirt ... they
 * have a name for each layer of the dirt. I want anthill to be represented in a similar
 * way. Each layer is a different upgrade type we have."
 *
 * These are the real ones, in the order a soil scientist reads them top to bottom — O, A,
 * E, B, C, R — and there are exactly six, which is exactly how many upgrades the nest
 * has. The pairing is not arbitrary either: the granary is the litter layer where food is
 * stored, the queen's chamber is the topsoil she lays in, and the fungus is cut into the
 * bedrock at the bottom.
 */
export interface Horizon {
  /** The horizon's letter, as soil science writes it. */
  code: string;
  /** What that layer is called. */
  name: string;
  /** The upgrade dug into it — a ChamberId, or "granary". */
  upgrade: string;
}

export const HORIZONS: readonly Horizon[] = [
  { code: "O", name: "Organic", upgrade: "granary" },
  { code: "A", name: "Topsoil", upgrade: "royal" },
  { code: "E", name: "Eluviated", upgrade: "brood" },
  { code: "B", name: "Subsoil", upgrade: "soldierCaste" },
  { code: "C", name: "Parent material", upgrade: "gland" },
  { code: "R", name: "Bedrock", upgrade: "cultivate" },
];

/**
 * HOW FAR THE ONE ABOVE HAS TO BE DUG before this one opens — asked for directly: "first
 * one is unlocked from the start, second only unlocks when you upgrade first one to level
 * 3, third one unlock when you upgrade second to level 3, and so on."
 */
export const CHAMBER_UNLOCK_AT = 3;

/**
 * The green figure for a room that counts whole soldiers: what the NEXT level adds, or
 * nothing at all when it adds nothing. At the cap there is no next level; between two
 * levels that share a figure there is no gain to promise.
 */
const stepOf = (gain: (level: number) => number, level: number, max: number): string | null => {
  if (level >= max) return null;
  const by = gain(level + 1) - gain(level);
  return by > 0 ? `+${by}` : null;
};

export const CHAMBERS: readonly ChamberDef[] = [
  {
    id: "royal", icon: "crown", name: "Royal Chamber", max: CHAMBER_MAX.royal,
    desc: "A deeper chamber lets the queen lay a slightly larger brood before the war begins.",
    gain: {
      // TEN LEVELS PAYING WHAT FIVE DID: a soldier every OTHER level (chamberGain), so
      // the room ends up near where it ended before. "It's ok that some level give 0 so
      // we keep the balance" — and a level that adds nothing shows no green figure,
      // because a green "+0" is worse than silence.
      icon: "swords", label: "At start",
      at: (l) => `${chamberGain.royal(l)}`, step: (l, max) => stepOf(chamberGain.royal, l, max),
    },
  },
  {
    id: "brood", icon: "brood", name: "Brood Nursery", max: CHAMBER_MAX.brood,
    desc: "Nurse workers tend eggs around the clock, hatching replacements.",
    gain: {
      icon: "swords", label: "Per turn",
      at: (l) => `${chamberGain.brood(l)}`, step: (l, max) => stepOf(chamberGain.brood, l, max),
    },
  },
  {
    id: "soldierCaste", icon: "attack", name: "Soldier Caste", max: CHAMBER_MAX.soldierCaste,
    desc: "Major workers with oversized heads plug the nest entrance.",
    gain: {
      // TEN LEVELS AT HALF A STEP each, so the room ends exactly where five whole ones
      // ended: 2.5% a level to the same 25%. The ladder got longer, not stronger.
      icon: "defence", label: "Defence",
      at: (l) => `${l * 2.5}%`, step: (l, max) => (l >= max ? null : "+2.5%"),
    },
  },
  {
    id: "gland", icon: "flask", name: "Metapleural Gland", max: CHAMBER_MAX.gland,
    desc: "Secretes antibiotics that suppress fungal and chemical attack.",
    gain: {
      // It counts DOWNWARD and the step is still a gain: less damage taken is the thing
      // bought, so the green figure reads "−5%" and means "better by five".
      icon: "flask", label: "Damage",
      at: (l) => `−${l * 2.5}%`, step: (l, max) => (l >= max ? null : "−2.5%"),
    },
  },
  {
    id: "cultivate", icon: "leaf", name: "Fungal Cultivation", max: CHAMBER_MAX.cultivate,
    desc: "Research lets the colony cultivate captured resource tiles — each upgrade makes every resource yield more.",
    gain: {
      icon: "leaf", label: "Per tile",
      at: (l) => `${chamberGain.cultivate(l)}`,
      step: (l, max) => stepOf(chamberGain.cultivate, l, max),
    },
  },
];

/**
 * Mycelium price of each species, paced against a few daily matches at an even record.
 * Zero means a starter colony — the three the player already has (profile.ts
 * STARTER_SPECIES). Demon is premium: only the shop sells it, for money, so its figure here
 * is never shown and never charged (`productForSpecies` is where its price lives).
 */
export const SPECIES_UNLOCK: Record<SpeciesId, number> = {
  ghost: 600, pharaoh: 800, leafcutter: 0, fire: 0, army: 1400,
  carpenter: 0, bullet: 2000, demon: 700,
};

/**
 * Rarity tiers. These are what the Antarium colours a colony by, and what orders the
 * species picker — a player reads the collection as founding castes first, mythic last.
 */
export interface Tier {
  k: TierId;
  name: string;
  col: string;
  glow: string;
  /** The rung painted as a whole surface rather than as ink — see `TierDef.fill`. */
  fill: string;
}

/**
 * A COLONY'S RARITY IS THE GAME'S RARITY, not a second ladder that happens to have four
 * rungs. It used to be its own table — "Founding castes / Rare colonies / Elite castes /
 * Mythic" in green, blue, purple and GOLD — so the same rung had two names on two screens
 * and the top rung had two colours: a player who learned that red is the best thing in the
 * hatch met a gold Mythic colony and had to learn it twice.
 *
 * COMMON IS HELD OPEN. There is no grey colony yet and there will be, so the three a
 * player starts with are Uncommon and the rung below them is left empty rather than the
 * ladder renumbered — renumbering is how a rung ends up meaning two things again.
 */
const RANKS: readonly TierId[] = ["uncommon", "rare", "exceptional", "mythic"];

export const TIERS: readonly Tier[] = RANKS.map((id) => ({
  k: id,
  name: TIER_DEFS[id].name,
  col: TIER_DEFS[id].colour,
  // The glow is the tier's own colour at low alpha, derived rather than typed out: two
  // places spelling one colour is two chances for a retune to move only one of them.
  glow: `${TIER_DEFS[id].colour}55`,
  fill: TIER_DEFS[id].fill,
}));

/** Prices can be balanced without silently changing rarity, colours or collection order. */
const SPECIES_RARITY: Record<SpeciesId, TierId> = {
  leafcutter: "uncommon", fire: "uncommon", carpenter: "uncommon",
  ghost: "rare", pharaoh: "rare", army: "exceptional", bullet: "exceptional",
  demon: "mythic",
};

export function tierOf(id: SpeciesId): Tier {
  return TIERS[RANKS.indexOf(SPECIES_RARITY[id])] as Tier;
}

const tierRank = (id: SpeciesId): number => TIERS.findIndex((t) => t.k === tierOf(id).k);

/** Total upgrades a single species can hold. */
export const RESEARCH_TOTAL_MAX = SPECIES_LEVEL_MAX;

/**
 * Field notes shown on a species' Antarium page — the real biology behind the abilities.
 * Copied from the legacy build's ANT_BIO so both builds read identically.
 */
export const SPECIES_NOTES: Record<SpeciesId, string> = {
  ghost:
    "Tapinoma-like tramp ants run tiny, fast-moving colonies. Their cuticle is so thin light passes through it, and they navigate almost entirely by trail pheromone rather than sight.",
  pharaoh:
    "Monomorium pharaonis reproduces by budding: a queen simply walks away with workers and brood and starts again. That is why an infestation is nearly impossible to eradicate.",
  leafcutter:
    "Atta cut leaves not to eat, but to compost. Underground gardens of Leucoagaricus fungus feed the colony — the oldest agriculture on Earth, roughly 50 million years old.",
  fire:
    "Solenopsis invicta swarms any disturbance within seconds and stings in unison on a chemical cue. Flooded colonies link legs and mandibles into a living raft.",
  army:
    "Eciton burchellii never builds a nest. The colony forms a living bivouac from its own bodies and moves in raiding columns that strip the forest floor.",
  carpenter:
    "Camponotus excavate galleries in dead wood rather than eating it. Majors have armoured heads shaped to plug the nest entrance like a living door.",
  bullet:
    "Paraponera clavata delivers the most painful recorded insect sting — poneratoxin, a paralysing neurotoxin. Small colonies, enormous individual threat.",
  demon:
    "Ophiocordyceps rewrites the host's behaviour, not its body: infected ants abandon the colony, climb, and lock their mandibles onto a leaf vein before the fruiting body erupts.",
};

/**
 * Display order: by rarity tier, stable within a tier so the declaration order in
 * species.ts breaks ties. Same list the legacy build shows (speciesByRarity).
 */
export const SPECIES_ORDER: readonly SpeciesId[] = (Object.keys(SPECIES) as SpeciesId[])
  .slice()
  .sort((a, b) => tierRank(a) - tierRank(b));

/** The colony a brand-new profile opens on: the first of the founding castes. */
export const DEFAULT_SPECIES: SpeciesId = SPECIES_ORDER[0] as SpeciesId;
