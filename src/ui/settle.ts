/**
 * WHAT A FINISHED MATCH DOES TO THE SAVE.
 *
 * This was a hundred and twenty lines inside `App.startMatch`'s `onExit` handler — the
 * career, the match record, four kinds of quest progress and the challenge reward, all
 * written out in the middle of the router. `app.ts` is meant to be the shell and the
 * router and nothing else (PROJECT_GUIDE.md §3), and this is the one subject that had grown
 * inside it: "what a match PAYS" is a thing in its own right, and it is also the least
 * tested path in the game despite being the one that moves every number a player has.
 *
 * It is one function because the order matters and is not obvious. The colony, the
 * mycelium and the XP all move inside `recordResult`, so the figures the result card
 * reports have to be read BEFORE it and again after — a card that reported the totals
 * rather than the deltas would say "18K troops" where it means "+40".
 */
import { armyOf, tilesOwnedBy } from "../engine";
import type { GameOverReason, MapId, Player, SpeciesId } from "../engine";
import type { GameState, MatchRecord } from "../engine";
import { WIN_LARVA } from "../platform";
import type { ProfileStore } from "../platform";
import type { Recap } from "./result";

export interface Settlement {
  store: ProfileStore;
  /** The board as it stood when the match was decided. */
  state: GameState;
  winner: Player | null;
  reason: GameOverReason | null;
  /** The SCREEN's clock, never the engine's (PROJECT_GUIDE.md §8a). */
  playedMs: number;
  /** Hive queens taken, counted as they happened rather than read off the end. */
  queens: number;
  map: MapId;
  species: SpeciesId;
  foe: { species: SpeciesId; name: string; human: boolean };
  /** It was played for points, against somebody on this many. */
  ranked?: { theirs: number | null } | undefined;
  /** The setup and the moves, so the match can be watched back (platform/history.ts). */
  record: MatchRecord;
  /*
   * THERE IS NO CHALLENGE TO PAY ANY MORE. The scripted ladder and its once-a-day draw
   * are gone (ui/daily.ts); what a day pays is its objectives, and those are credited
   * through `questProgress`/`questMatch` above like everything else a match does.
   */
}

export function settleMatch(s: Settlement): Recap {
  const { store } = s;
  const won = s.winner === "you";

  // Read BEFORE anything moves: the card reports what this match paid, not what is held.
  const before = store.get();
  const beforeXp = before.xp;
  const beforeColony = before.colony;
  const beforeMycel = before.mycel;
  // Scalars, not the object: `update` mutates the profile in place, so a field read
  // off `before` afterwards is the AFTER value and every delta comes out zero.
  const beforeLarva = before.larva;
  const beforeLevel = store.level().level;
  const beforePoints = store.ranked().points;

  store.recordResult(won, s.species, s.state.turn, {
    playedMs: s.playedMs,
    queens: s.queens,
    byNest: s.reason === "nest",
    ...(s.ranked ? { ranked: s.ranked } : {}),
  });
  const points = s.ranked ? { from: beforePoints, to: store.ranked().points } : null;

  // REMEMBER THE MATCH ITSELF, not just what it added up to. The career counts games and
  // wins; this is which ones. The record travels with it where it fits.
  store.rememberMatch({
    id: `m:${Date.now()}:${s.record.setup.seed}`,
    at: Date.now(),
    map: s.map,
    you: s.species,
    foe: s.foe.species,
    foeName: s.foe.name,
    human: s.foe.human,
    winner: s.winner,
    reason: s.reason,
    turns: s.state.turn,
    playedMs: s.playedMs,
    colonyBefore: beforeColony,
    colonyAfter: store.get().colony,
    ...(points ? { points: points.to - points.from } : {}),
    record: s.record,
  });

  /*
   * EVERY KIND THE POOL CAN ASK FOR IS FED FROM HERE.
   *
   * Queens, nests and turns were already being counted for the career record and simply
   * never credited to a quest, which is most of why the pool only had four kinds in it.
   * Tunnels are credited at the cast, because that is where the ability's kind is known.
   */
  store.questProgress("play");
  store.questProgress("turns", s.state.turn);
  if (s.queens > 0) store.questProgress("queen", s.queens);
  if (s.ranked) store.questProgress("ranked");
  if (won) {
    store.questProgress("win");
    if (s.ranked) store.questProgress("rankedWin");
    if (s.record.setup.rule) store.questProgress("wild");
    if (s.reason === "nest") store.questProgress("nest");
  }
  /*
   * AND THE REST ARE FACTS ABOUT THE BOARD THIS MATCH ENDED ON, in one call.
   *
   * Ground held, how big the army got, how many seams were still held, which colony was
   * fielded, how fast the win came — none of them is true at any moment DURING a match,
   * so none can be counted as it runs. How much each is worth to each objective belongs
   * to the pool rather than here (`matchCredit`), because three of them are thresholds:
   * "win inside 25 turns" is not something this file can add to without first reading
   * what every live objective asked for.
   */
  const mine = tilesOwnedBy(s.state, "you");
  store.questMatch({
    won,
    turns: s.state.turn,
    tiles: mine.length,
    army: armyOf(s.state, "you"),
    seams: mine.filter((t) => t.terrain === "resource").length,
    species: s.species,
  });

  /*
   * A WIN PAYS A LARVA, WHICH IS ONE LUCKY HATCH.
   *
   * The hatch is the only source of a trait and larva was the only thing that could open
   * it, so until this line a player who never bought any had the whole collection closed
   * to them. It is paid at EVERY chapter and only SHOWN once the hatch is open (below):
   * banking it is right, because the player who arrives at chapter 10 should arrive with
   * something to open, and a reward the app cannot yet explain is a question it does not
   * answer.
   */
  if (won) store.update((p) => { p.larva += WIN_LARVA; });
  if (won && s.record.setup.rule) store.weekendWon(s.record.setup.rule);


  const after = store.get(), rule = s.record.setup.rule;
  const level = store.level().level;
  return {
    turns: s.state.turn,
    played: s.playedMs,
    youArmy: armyOf(s.state, "you"),
    species: s.species,
    xpGained: after.xp - beforeXp,
    colony: after.colony,
    colonyDelta: after.colony - beforeColony,
    mycel: after.mycel - beforeMycel,
    larva: store.hatchOpen() ? after.larva - beforeLarva : null,
    leveledTo: level > beforeLevel ? level : null,
    weekendWins: won && rule ? after.weekend.wins : null,
    ranked: points,
    reason: s.reason,
  };
}

