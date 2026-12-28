/**
 * WHAT A COMPUTER OPPONENT HAS BOUGHT AND FOUND.
 *
 * "Enemy AI should have close to my power level… traits similar to mine but also random…
 * upgrades for species and for anthill just like me." So it is equipped the way somebody else
 * at the player's own point in the game would be: about as much research, about as many
 * rooms dug, traits of about the same rarity, never the same ones, and worth about as much
 * power altogether. All of it is what a player could own, and all of it is played with.
 *
 * WHAT IS MATCHED IS WHAT EACH HAS EARNED, not the totals. The colonies start at different
 * power and win equally often, so an Army Ant brought up to a Fire Ant's total had to be given
 * more than the player had, and the player lost for it. The colony shows in the number instead.
 */
import { CHAMBER_MAX, NEUTRAL_MODS, SPECIES_LEVEL_MAX, combatPower, seeded } from "../engine";
import type { AdaptiveControl, PlayerMods, PowerRating, SpeciesId } from "../engine";
import { TRAIT_TIERS, combine, slotsOpen, totalsOf, traitDef, traitsFor } from "./traits";
import type { TraitItem, TraitKind } from "./traits";

type Room = keyof typeof CHAMBER_MAX;
type Bench = "hill" | "species";
const ROOMS = Object.keys(CHAMBER_MAX) as Room[];
const BENCHES: readonly Bench[] = ["hill", "species"];
const KINDS: readonly TraitKind[] = ["attack", "defence", "cooldown"];

/** One side of a match: a colony and everything it takes into the fight. */
export interface Fielded {
  species: SpeciesId;
  mods: PlayerMods;
  traits: Record<Bench, readonly TraitItem[]>;
}

export interface CampaignOpponent {
  control: AdaptiveControl;
  mods: PlayerMods;
  traits: Record<Bench, TraitItem[]>;
  power: PowerRating;
  playerPower: PowerRating;
}

export const campaignChapter = (chapter: number): number =>
  Number.isFinite(chapter) ? Math.max(1, Math.min(50, Math.floor(chapter))) : 1;

/**
 * How much of what the player has earned it has earned, in chapter 1 and in chapter 50: less
 * at first, because a new player is still learning, and either side of them by the end.
 */
const LEAST = [0.6, 0.9] as const, MOST = [0.9, 1.1] as const;
/** As close to what was drawn as it has to come, in power. */
const CLOSE = 6;
/** The rarest anybody at this chapter is likely to have found, as a place in `TRAIT_TIERS`. */
const rarestAt = (chapter: number): number => (chapter < 5 ? 1 : chapter < 10 ? 2 : chapter < 20 ? 3 : 4);

interface Worn { kind: TraitKind; tier: number }
interface Kit { level: number; rooms: Record<Room, number>; worn: Record<Bench, Worn[]> }

const itemsOf = (kit: Kit, bench: Bench, species: SpeciesId): TraitItem[] => kit.worn[bench].flatMap((w, i) => {
  const def = traitsFor(bench === "hill" ? "hill" : species).find((t) => t.kind === w.kind), tier = TRAIT_TIERS[w.tier];
  return def && tier ? [{ uid: `opponent-${bench}-${i}`, def: def.id, tier }] : [];
});

function modsOf(kit: Kit, species: SpeciesId): PlayerMods {
  const totals = combine(totalsOf(itemsOf(kit, "hill", species)), totalsOf(itemsOf(kit, "species", species)));
  return {
    ...NEUTRAL_MODS, ...kit.rooms, researchLevel: kit.level,
    atkPct: totals.atkPct, defPct: totals.defPct, boonPct: totals.luckPct,
  };
}

/**
 * Everything it could have bought or found one more of, or have done without. Nothing goes far
 * past what the player has of the same thing while there is anything else left to change.
 */
function changes(kit: Kit, up: boolean, player: Kit, slots: number, rarest: number, kind: () => TraitKind): Array<() => void> {
  const near: Array<() => void> = [], far: Array<() => void> = [];
  const by = up ? 1 : -1;
  const offer = (now: number, theirs: number, max: number, change: () => void): void => {
    if (up ? now >= max : now <= 0) return;
    ((now - theirs) * by < 2 ? near : far).push(change);
  };
  offer(kit.level, player.level, SPECIES_LEVEL_MAX, () => { kit.level += by; });
  for (const room of ROOMS) offer(kit.rooms[room], player.rooms[room], CHAMBER_MAX[room], () => { kit.rooms[room] += by; });
  for (const bench of BENCHES) {
    const worn = kit.worn[bench], theirs = player.worn[bench];
    offer(worn.length, theirs.length, slots, up
      ? () => { worn.push({ kind: kind(), tier: 0 }); }
      : () => { worn.splice(worn.indexOf(worn.reduce((a, b) => (b.tier < a.tier ? b : a))), 1); });
    worn.forEach((w, i) => offer(w.tier, theirs[i]?.tier ?? 0, rarest, () => { w.tier += by; }));
  }
  return near.length ? near : far;
}

/**
 * The opponent this player meets. `seed` is who it is: the same one has the same things
 * however often it is asked about, and the next one has others. Chapter drives how well it
 * plays, and nothing changes once the match has started. `extra` is how much more it has earned
 * than that, as a share of what the player has: ranked asks for it at the very top.
 */
export function campaignOpponent(chapter: number, species: SpeciesId, player: Fielded, seed: number, extra = 0): CampaignOpponent {
  const at = campaignChapter(chapter), progress = (at - 1) / 49, rand = seeded(seed);
  for (let i = 0; i < 5; i++) rand();                    // neighbouring seeds start alike
  const playerPower = combatPower(player.species, player.mods);
  const done = (kit: Kit): CampaignOpponent => {
    const mods = modsOf(kit, species);
    return {
      mods, traits: { hill: itemsOf(kit, "hill", species), species: itemsOf(kit, "species", species) },
      power: combatPower(species, mods), playerPower, control: { version: 1, chapter: at, skill: progress },
    };
  };

  const wornBy = (bench: Bench): Worn[] => player.traits[bench].map((item) => ({
    kind: traitDef(item.def)?.kind ?? "attack", tier: Math.max(0, TRAIT_TIERS.indexOf(item.tier)),
  }));
  const theirs: Kit = {
    level: player.mods.researchLevel ?? 0,
    rooms: Object.fromEntries(ROOMS.map((room) => [room, player.mods[room]])) as Record<Room, number>,
    worn: { hill: wornBy("hill"), species: wornBy("species") },
  };
  const bare: Kit = {
    level: 0, rooms: Object.fromEntries(ROOMS.map((room) => [room, 0])) as Record<Room, number>, worn: { hill: [], species: [] },
  };
  // Somebody with nothing yet meets somebody else with nothing yet.
  const start = (of: SpeciesId): number => combatPower(of, modsOf(bare, of)).total;
  const earned = playerPower.total - start(player.species);
  if (earned <= 0) return done(bare);

  const slots = slotsOpen(at);
  const rarest = Math.max(rarestAt(at), ...BENCHES.flatMap((bench) => theirs.worn[bench].map((w) => w.tier)));
  const about = (n: number, max: number): number => Math.max(0, Math.min(max, n + Math.floor(rand() * 3) - 1));
  const anyKind = (): TraitKind => KINDS[Math.floor(rand() * KINDS.length)] ?? "attack";
  const wearing = (bench: Bench): Worn[] => theirs.worn[bench].slice(0, slots).map((w) => ({
    kind: rand() < 0.4 ? w.kind : anyKind(), tier: about(w.tier, rarest),
  }));
  let kit: Kit = {
    level: about(theirs.level, SPECIES_LEVEL_MAX),
    rooms: Object.fromEntries(ROOMS.map((room) => [room, about(theirs.rooms[room], CHAMBER_MAX[room])])) as Record<Room, number>,
    worn: { hill: wearing("hill"), species: wearing("species") },
  };

  // Then a little more of this and less of that, until it comes out about level.
  const between = ([from, to]: readonly [number, number]): number => from + (to - from) * progress;
  const target = start(species) + earned * (extra + between(LEAST) + (between(MOST) - between(LEAST)) * rand());
  let best = kit, off = Infinity;
  for (let i = 0; i < 240; i++) {
    const gap = target - combatPower(species, modsOf(kit, species)).total;
    if (Math.abs(gap) < off) { off = Math.abs(gap); best = structuredClone(kit); }
    if (off <= CLOSE) break;
    const could = changes(kit, gap > 0, theirs, slots, rarest, anyKind);
    if (!could.length) break;
    could[Math.floor(rand() * could.length)]?.();
  }
  kit = best;
  return done(kit);
}
