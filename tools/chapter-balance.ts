/** Seeded, paired-side campaign audit. No human win-rate claims are inferred from self-play. */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import {
  CHAMBER_MAX, NEUTRAL_MODS, createGame, defaultContext, endTurn, replayMatch, seeded, snapshot,
} from "../src/engine";
import type { AdaptiveControl, MatchSetup, Move, Player, PlayerMods, SpeciesId } from "../src/engine";
import { aiTurn } from "../src/ai/search";
import { campaignChapter, campaignOpponent } from "../src/platform/campaign-ai";
import { combine, slotsOpen, totalsOf, traitsFor } from "../src/platform/traits";
import type { TraitItem, TraitKind, TraitTier } from "../src/platform/traits";
import { fieldOdds, makeRival } from "../src/platform/matchmaking";
import { ROAD_CHAPTER_STOPS, stopColony } from "../src/platform/road";

/** What the reference player has by a chapter. */
function chapterLoadout(chapter: number, species: SpeciesId) {
  const at = campaignChapter(chapter);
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

interface Agent { species:SpeciesId; mods:PlayerMods; control:AdaptiveControl }
const control = (skill:number):AdaptiveControl => ({version:1,chapter:1+Math.round(skill*49),skill});
function game(player:Agent, enemy:Agent, seed:number, playerSide:Player) {
  const agents = playerSide === "you" ? {you:player,ai:enemy} : {you:enemy,ai:player};
  const setup:MatchSetup={map:"small",species:{you:agents.you.species,ai:agents.ai.species},
    mods:{you:agents.you.mods,ai:agents.ai.mods},seed,first:"you"};
  const state=createGame(setup),ctx={...defaultContext(),mods:setup.mods ?? defaultContext().mods};
  const moves:Move[]=[];
  let turns=0, maxThinkMs=0;
  while(!state.over && state.turn<=80 && turns++<500) {
    const before=performance.now(),p=state.current;
    aiTurn(state,p,agents[p].control,ctx,moves);
    maxThinkMs=Math.max(maxThinkMs,performance.now()-before);
    if(!state.over) {endTurn(state,ctx.mods);moves.push({do:"end"});}
  }
  const replay=replayMatch({setup,moves});
  assert.equal(replay.refused,null,"illegal recorded turn");
  assert.deepEqual(snapshot(replay.state),snapshot(state),"record diverged");
  return {score:state.over?(state.winner===playerSide?1:0):.5,
    decisive:state.over, rounds:state.turn, maxThinkMs:Math.round(maxThinkMs)};
}

const from=Number(process.argv[2]??1);
const to=Math.min(50,from+4);
const realClock=Date.now;
// Default to the shipped clock/node limits. --nodes isolates search quality at full
// node budgets for repeatable diagnostics, but is intentionally much more expensive.
if(process.argv.includes("--nodes"))Date.now=()=>0;
const began=performance.now();
const chapters=[];
try {
  for(let chapter=from;chapter<=to;chapter++){
    const p=(chapter-1)/49;
    const available=Object.keys(fieldOdds(chapter)) as SpeciesId[];
    const results=[];
    for(let sample=0;sample<2;sample++){
      const species=available[(chapter+sample*3)%available.length]??"fire";
      const rival=makeRival(stopColony((chapter-1)*ROAD_CHAPTER_STOPS+2),[],seeded(chapter*31+sample));
      const kit=chapterLoadout(chapter,species),playerMods=kit.mods;
      const bot=campaignOpponent(chapter,rival.species,kit,chapter*31+sample);
      const player:Agent={species,mods:playerMods,control:control(.12+.80*p)};
      const enemy:Agent={species:rival.species,mods:bot.mods,control:bot.control};
      for(const side of ["you","ai"] as const) {
        results.push({...game(player,enemy,180000+chapter*97+sample*199,side),sample,side,
          playerSpecies:species,enemySpecies:rival.species,playerPower:bot.playerPower.total,
          enemyPower:bot.power.total,skill:bot.control.skill,
          traitCount:bot.traits.hill.length+bot.traits.species.length});
      }
    }
    chapters.push({chapter,results});
  }
  const shard=Math.floor((from-1)/5),pair=Math.floor(shard/2),side:Player=shard%2?"ai":"you";
  const species:SpeciesId=(["fire","leafcutter","carpenter","ghost","army"] as const)[pair]??"fire";
  const neutral={...NEUTRAL_MODS,researchLevel:0};
  const skill=game({species,mods:neutral,control:control(1)},{species,mods:neutral,control:control(0)},700000+pair,side);
  const gear=game({species,mods:chapterLoadout(50,species).mods,control:control(.55)},
    {species,mods:neutral,control:control(.55)},800000+pair,side);
  const report={from,to,chapters,skillAblation:{...skill,species,side},gearAblation:{...gear,species,side},
    elapsedSeconds:Math.round((performance.now()-began)/1000)};
  mkdirSync("reports",{recursive:true});
  writeFileSync(`reports/chapter-${from}.json`,JSON.stringify(report,null,2));
  console.log(JSON.stringify({from,to,seconds:report.elapsedSeconds,
    chapters:chapters.map(c=>({chapter:c.chapter,playerScore:c.results.reduce((n,r)=>n+r.score,0)/c.results.length,
      draws:c.results.filter(r=>!r.decisive).length})),skillScore:skill.score,gearScore:gear.score}));
} finally {Date.now=realClock;}
