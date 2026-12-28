/**
 * HOW MUCH AN OPPONENT'S STRENGTH IS WORTH: one player against the whole of ranked's dial.
 *
 *   npx tsx tools/ranked-sim.ts <shard> <games per step> <the player's skill, 0 to 1>
 *
 * A fourth argument is the steps to play, as "-0.5,1.5". The player is the computer at a fixed skill with the equipment that goes with it, so this says how
 * the odds MOVE from step to step and how long a match runs. It is not a person's win rate: the
 * opponent finds each player's own level as they play (platform/ranked.ts).
 */
import { CHAMBER_MAX, NEUTRAL_MODS, armyOf, createGame, defaultContext, endTurn } from "../src/engine";
import type { PlayerMods, SpeciesId } from "../src/engine";
import { aiTurn } from "../src/ai/search";
import { kitOf } from "../src/platform/ranked";
import { campaignOpponent } from "../src/platform/campaign-ai";
import { combine, slotsOpen, totalsOf, traitsFor } from "../src/platform/traits";
import type { TraitItem, TraitKind, TraitTier } from "../src/platform/traits";

/** What the reference player has by a chapter. */
function chapterLoadout(chapter: number, species: SpeciesId) {
  const at = chapter;
  const progress = (at - 1) / 49;
  const mods: PlayerMods = { ...NEUTRAL_MODS, researchLevel: Math.floor(progress * 10) };
  for (const key of Object.keys(CHAMBER_MAX) as Array<keyof typeof CHAMBER_MAX>) {
    mods[key] = Math.floor(CHAMBER_MAX[key] * progress);
  }
  const count = Math.min(2 * slotsOpen(at), Math.floor(progress * 10));
  const tiers: TraitTier[] = ["common", "uncommon", "rare", "exceptional", "mythic"];
  const tier = tiers[Math.min(4, Math.floor(progress * 4.999))] ?? "common";
  const kinds: TraitKind[] = ["attack", "defence", "cooldown"];
  const traits = { hill: [] as TraitItem[], species: [] as TraitItem[] };
  for (let i = 0; i < count; i++) {
    const scope = i % 2 === 0 ? "hill" : "species";
    const kind = kinds[Math.floor(i / 2) % kinds.length] ?? "attack";
    const pool = traitsFor(scope === "hill" ? "hill" : species);
    const def = pool.find(t => t.kind === kind) ?? pool[0];
    if (def) traits[scope].push({uid:`reference-${scope}-${i}`, def:def.id, tier});
  }
  const totals = combine(totalsOf(traits.hill), totalsOf(traits.species));
  mods.atkPct = totals.atkPct; mods.defPct = totals.defPct; mods.boonPct = totals.luckPct;
  return { species, mods, traits };
}


const [shard, games, skill] = process.argv.slice(2).map(Number) as [number, number, number];
const SPECIES: SpeciesId[] = ["fire", "leafcutter", "carpenter", "army", "ghost"];
for (const strength of process.argv[5]?.split(",").map(Number) ?? [-0.5, 0, 0.5, 1, 1.5]) {
  let won = 0, rounds = 0;
  for (let g = 0; g < games; g++) {
    const seed = shard * 1000 + g, me = SPECIES[seed % 5]!, them = SPECIES[(seed * 3 + 1) % 5]!;
    const mine = chapterLoadout(1 + Math.round(skill * 49), me);
    const foe = campaignOpponent(kitOf(strength).chapter, them, mine, seed * 7919, kitOf(strength).extra);
    const first = g % 2 ? "you" as const : "ai" as const, mods = { you: mine.mods, ai: foe.mods };
    const s = createGame({ map: "small", species: { you: me, ai: them }, mods, seed, first });
    const ctx = { ...defaultContext(), mods };
    while (!s.over && s.turn <= 40) {
      aiTurn(s, s.current, s.current === "you" ? { version: 1, chapter: 1 + Math.round(skill * 49), skill } : foe.control, ctx, []);
      if (!s.over) endTurn(s, mods);
    }
    // Two computers can hold each other off for ever, so whoever has the bigger army by now has it.
    won += Number(s.over ? s.winner === "you" : armyOf(s, "you") > armyOf(s, "ai"));
    rounds += s.turn;
  }
  console.log(JSON.stringify({ skill, strength, games, won, rounds: Math.round(rounds / games) }));
}
