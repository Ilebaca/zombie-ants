import {
  ARMOUR_DEF, BUD_MIN, BUD_SHARE, FIRE_BITE, FLEE_REACH, FORTIFY_DEF, FORTIFY_GAIN,
  FORTIFY_TURNS, GALLERY_GROWTH, GARDEN_GROWTH, KEEP_TUNNEL, LEAF_TURNS, SWARM_BITE, VENOM_BITE,
  VENOM_TURNS, asPct, sharePct,
} from "./config";
import type { Species, SpeciesId } from "./types";

/**
 * Eight colonies. Attack and defence vary within a narrow range:
 * species should change HOW you win, not guarantee that you do.
 *
 * EVERY NUMBER IN THE COPY IS READ FROM `config.ts`, never typed. These sentences are what
 * a player counts an attack out with, and they used to carry their own hand-written copies:
 * Venom Rain promised "10 troops/turn" while the engine took 7, ported verbatim from the
 * legacy build and wrong in both for as long as either existed. Built from the constants,
 * a balance change cannot leave the game lying about itself — the same rule the manual has
 * followed from the start (`ui/rules.ts`).
 */
export const SPECIES: Record<SpeciesId, Species> = {
  ghost: {
    id: "ghost", name: "Ghost Ant", atk: 1.06, def: 1.0,
    blurb: "Stealth over strength.",
    trait: "Pheromone mask — soldier counts hidden until contact.",
    ability: { name: "Tunnelling", kind: "tunnel", cooldown: 5, startSpent: true,
      desc: `Dig a gallery to any empty tile. The mouth is yours at once with ${KEEP_TUNNEL} workers, grows ${GALLERY_GROWTH} more troops a turn than other ground, and stays linked to the colony even when surrounded. Rally to it or expand from it like any tile. It must always hold ${KEEP_TUNNEL} workers. Digging costs your turn.` },
  },
  pharaoh: {
    id: "pharaoh", name: "Pharaoh Ant", atk: 0.97, def: 1.1,
    blurb: "The supercolony.",
    trait: "Budding — rapid, costless expansion.",
    ability: { name: "Bud", kind: "bud", cooldown: 6,
      desc: `Every tile with ${BUD_MIN}+ troops buds a new colony of ${sharePct(BUD_SHARE)}% its size onto an empty tile beside it, or onto your own trail — for free.` },
  },
  leafcutter: {
    id: "leafcutter", name: "Leafcutter Ant", atk: 1.05, def: 1.13,
    blurb: "Builds living defenses.",
    trait: "Fungal cultivation — terraforms the field.",
    ability: { name: "Fungal Garden", kind: "leaf", cooldown: 6,
      desc: `Grows a leaf wall around your borders that the enemy cannot cross for ${LEAF_TURNS} turns. Behind it, every border tile defends at +${asPct(ARMOUR_DEF)}% and grows ${GARDEN_GROWTH} more troop a turn.` },
  },
  fire: {
    id: "fire", name: "Fire Ant", atk: 1.11, def: 1.08,
    blurb: "Balanced & territorial.",
    trait: "Swarm response — scorched-earth defender.",
    ability: { name: "Wildfire", kind: "fire", cooldown: 8,
      desc: `Your colony's borders ignite for one turn; enemies on fire lose ${sharePct(FIRE_BITE)}% of their troops and any vein caught in it burns away. Detached tiles don't ignite.` },
  },
  army: {
    id: "army", name: "Army Ant", atk: 1.01, def: 0.79,
    blurb: "Nomadic raider.",
    trait: "Bivouac — a devouring column.",
    ability: { name: "Feeding Swarm", kind: "swarm", cooldown: 6,
      desc: `Bordering tiles lose ${sharePct(SWARM_BITE)}% of their troops — devoured and added to your colony. Enemy veins are destroyed, wild garrisons and the Hive are eaten too. Only tiles touching your colony at cast time.` },
  },
  carpenter: {
    id: "carpenter", name: "Carpenter Ant", atk: 0.97, def: 1.09,
    blurb: "The fortress.",
    trait: "Reinforced veins — digs in hard.",
    ability: { name: "Fortify", kind: "fortify", cooldown: 6,
      desc: `Majors muster on the border: every frontline tile gains +${sharePct(FORTIFY_GAIN)}% garrison, and the whole colony defends at +${asPct(FORTIFY_DEF)}% for ${FORTIFY_TURNS} turns.` },
  },
  bullet: {
    id: "bullet", name: "Bullet Ant", atk: 1.12, def: 0.84,
    blurb: "Hits hardest, holds least.",
    trait: "Pain gland — chemical barrage.",
    ability: { name: "Venom Rain", kind: "venom", cooldown: 6,
      desc: `Venom rains across the whole board at random. Enemy tiles caught in it lose ${VENOM_BITE} troops/turn for ${VENOM_TURNS} turns — your tiles and both main bases are immune.` },
  },
  demon: {
    id: "demon", name: "Demon Ant", atk: 1.02, def: 0.94, premium: true,
    blurb: "Breaks the enemy's nerve.",
    trait: "Terror pheromone — panics nearby colonies into flight.",
    ability: { name: "Flee", kind: "flee", cooldown: 8,
      desc: `Fear ripples out: every mobile enemy garrison within ${FLEE_REACH} tiles of your colony flees directly away until it is beyond that reach. Veins, tunnels, resources and the Hive cannot be pushed. Tiles that collide while fleeing merge into one.` },
  },
};

export const speciesOf = (id: SpeciesId): Species => SPECIES[id];
