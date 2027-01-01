import { MAPS, START_SOLDIERS, chamberGain } from "./config";
import { CURRENT_RULES_VERSION } from "./record-rules";
import type { MapId } from "./config";
import {
  isHiveTerrain, makeGrid, nestTile, otherPlayer, razeTile, tileAt,
} from "./board";
import { pruneAllVeins, recomputeConnectivity } from "./connectivity";
import { setHiveDefence, hiveTick } from "./hive";
import { runProduction } from "./production";
import { tickEffects } from "./effects";
import { nextRandom, seeded } from "./random";
import { cooldownChance } from "./research";
import { speciesOf } from "./species";
import { NEUTRAL_MODS } from "./types";
import { turned } from "./weekend-rules";
import type {
  EngineEvent, GameState, Grid, Player, PlayerMods, SpeciesId, Tile, WeekendRule,
} from "./types";

export interface NewGameOptions {
  /** Explicit only for archived records; live matches use current rules. */
  rulesVersion?: 1 | 2;
  map: MapId;
  species: Record<Player, SpeciesId>;
  /** Five-tile starting shape, as offsets from the corner anchor. */
  shape?: ReadonlyArray<readonly [number, number]>;
  /** The enemy's formation. Defaults to yours, so a mirrored start stays available. */
  aiShape?: ReadonlyArray<readonly [number, number]>;
  mods?: Record<Player, PlayerMods>;
  /** Seeds ability scatter. The same seed and moves replay identically. */
  seed?: number;
  /**
   * Who moves first. Omitted, it is DRAWN — see `startsFirst`.
   *
   * Set it where the answer is not a fair coin: the tutorial has to open on the player's
   * turn because the walkthrough's first instruction is a move, and the measurement tools
   * cancel the first-move advantage by swapping SIDES, which a random starter would turn
   * back into noise.
   */
  first?: Player;
  /** Who holds the first seat (`GameState.host`). The player, unless a server said otherwise. */
  host?: Player;
  /** The weekend event it is played under, if it is part of one. */
  rule?: WeekendRule;
}

/**
 * WHO MOVES FIRST, DRAWN FROM THE SEED.
 *
 * Moving first is worth roughly two to one (PROJECT_GUIDE.md §8), and for the whole life of this
 * game the player has had it in every single match. Against a bot that is merely a habit;
 * between two people it is the match decided before either of them touches the board, so
 * it has to be a coin.
 *
 * DERIVED FROM THE SEED RATHER THAN DRAWN OFF `state.rng`, and that is the whole reason
 * this is a function and not two lines inside `createGame`. The board's own stream is
 * consumed by ability scatter, and taking one number out of it here would shift every
 * later draw — so every match already recorded, suspended or replayable would come back
 * a different game. A pure function of the seed changes nothing that has already been
 * played, and still replays identically because the seed travels with the record.
 *
 * The seed is offset before it is used: the board's stream starts from the same number, so
 * without it the flip would be correlated with the first thing an ability scatters.
 */
export function startsFirst(seed: number): Player {
  return seeded(seed ^ 0x5f356495)() < 0.5 ? "you" : "ai";
}

/** The 12 starting formations. Every one is exactly five tiles (PROJECT_GUIDE.md §5). */
export const START_SHAPES = {
  wedge:  [[0, 0], [1, 0], [0, 1], [1, 1], [2, 0]],
  line:   [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]],
  hook:   [[0, 0], [0, 1], [0, 2], [1, 0], [2, 0]],
  arrow:  [[0, 0], [1, 0], [2, 0], [1, 1], [1, 2]],
  zigzag: [[0, 0], [1, 0], [1, 1], [2, 1], [2, 2]],
  column: [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]],
  corner: [[0, 0], [0, 1], [0, 2], [1, 2], [2, 2]],
  tower:  [[0, 0], [0, 1], [0, 2], [0, 3], [1, 0]],
  fan:    [[0, 0], [1, 0], [0, 1], [0, 2], [1, 2]],
  step:   [[0, 0], [1, 0], [2, 0], [2, 1], [1, 1]],
  claw:   [[0, 0], [1, 0], [2, 0], [0, 1], [2, 1]],
  spire:  [[0, 0], [1, 0], [2, 0], [3, 0], [1, 1]],
} as const satisfies Record<string, ReadonlyArray<readonly [number, number]>>;

export type ShapeId = keyof typeof START_SHAPES;

export function createGame(opts: NewGameOptions): GameState {
  const def = MAPS[opts.map];
  const grid: Grid = makeGrid(def.size);

  const state: GameState = {
    rulesVersion: opts.rulesVersion ?? CURRENT_RULES_VERSION,
    host: opts.host ?? "you",
    grid,
    size: def.size,
    turn: 1,
    current: opts.first ?? startsFirst(opts.seed ?? 0x9e3779b9),
    over: false,
    winner: null,
    hive: { phase: "awake", level: 1, owner: null, buffLeft: 0, coolLeft: 0, banked: 0, awokeTurn: 1 },
    effects: [],
    species: { ...opts.species },
    cooldown: {
      you: speciesOf(opts.species.you).ability.startSpent ? speciesOf(opts.species.you).ability.cooldown : 0,
      ai: speciesOf(opts.species.ai).ability.startSpent ? speciesOf(opts.species.ai).ability.cooldown : 0,
    },
    shield: { you: 0, ai: 0 },
    cloak: { you: 0, ai: 0 },
    conn: { you: new Set(), ai: new Set() },
    limits: { turnLimit: def.turnLimit, buffTurns: def.buffTurns },
    rng: (opts.seed ?? 0x9e3779b9) | 0,
    boon: { you: 0, ai: 0 },
  };

  const shape = opts.shape ?? START_SHAPES.wedge;
  const aiShape = opts.aiShape ?? shape;
  buildMap(state, reservedCells(state.size, shape, aiShape));
  const mods = opts.mods ?? { you: { ...NEUTRAL_MODS }, ai: { ...NEUTRAL_MODS } };
  // ONCE PER MATCH, off the seeded stream, and BEFORE anything else may draw from it —
  // so the roll depends on the seed alone and not on how the map happened to be built.
  const guest = otherPlayer(state.host);
  state.boon[state.host] = rollBoon(state, mods[state.host].boonPct);
  state.boon[guest] = rollBoon(state, mods[guest].boonPct);
  placeStart(state, "you", shape, mods.you);
  placeStart(state, "ai", aiShape, mods.ai);

  if (opts.rule) {
    state.rule = opts.rule;
    for (const p of ["you", "ai"] as const) state.cooldown[p] = Math.ceil(state.cooldown[p] / turned(opts.rule).recharge);
    for (const row of grid) for (const t of row) if (t.owner) t.soldiers *= turned(opts.rule).start;
  }

  setHiveDefence(state);
  recomputeConnectivity(state);
  return state;
}

/**
 * Does this colony's ability come back a turn sooner, for this whole match?
 *
 * A trait gives a CHANCE rather than a certainty, and the draw happens here: once, at the
 * board's creation, from the seeded generator. Rolling it per cast would make the same
 * ability return at a different speed each time, which reads as a bug rather than as
 * luck — and rolling it outside the engine would put a real random number into a game
 * that has to replay identically from its seed (PROJECT_GUIDE.md §4.1).
 *
 * The stream is ALWAYS advanced, whether or not there is a chance to roll: a colony with
 * no cooldown traits must not shift every later scatter draw by having skipped a number.
 */
function rollBoon(state: GameState, chance: number): number {
  const roll = nextRandom(state);
  return roll * 100 < Math.max(0, chance) ? 1 : 0;
}

/**
 * Cells both colonies will start on. Terrain generation must leave these alone, or a
 * rock can swallow a starting tile and a colony begins a tile short (PROJECT_GUIDE.md §5).
 */
function reservedCells(
  size: number,
  shape: ReadonlyArray<readonly [number, number]>,
  aiShape: ReadonlyArray<readonly [number, number]>,
): Set<string> {
  const out = new Set<string>();
  for (const [dc, dr] of shape) {
    const you = startCell(size, "you", dc, dr);
    out.add(`${you.c},${you.r}`);
  }
  for (const [dc, dr] of aiShape) {
    const ai = startCell(size, "ai", dc, dr);
    out.add(`${ai.c},${ai.r}`);
  }
  return out;
}

/**
 * Where a formation cell lands for each colony.
 *
 * YOU hold the BOTTOM-LEFT corner and the enemy the TOP-RIGHT — the two ends of the
 * board's leading diagonal. Every map is symmetric under a 180° rotation about the centre
 * ((c,r) → (N-1-c, N-1-r)), which maps one corner exactly onto the other, so neither side
 * gets better ground.
 */
function startCell(
  size: number, p: Player, dc: number, dr: number,
): { c: number; r: number } {
  return p === "you"
    ? { c: dc, r: size - 1 - dr }
    : { c: size - 1 - dc, r: dr };
}

/**
 * THE BOARD, laid out cell by cell exactly as the legacy build authors it.
 *
 * Hand-placed rather than generated: it is a specific piece of level design — where the
 * lanes are, which resource is worth fighting for, where the wild garrisons sit — and a
 * generator produced bland, samey boards instead. There were three (config.ts); this is
 * the one that survived, and a second one is another block here.
 */
function buildMap(state: GameState, reserved: Set<string>): void {

  const set = (c: number, r: number, fn: (t: Tile) => void): void => {
    const t = tileAt(state, c, r);
    if (t) fn(t);
  };
  const setFree = (c: number, r: number, fn: (t: Tile) => void): void => {
    if (reserved.has(`${c},${r}`)) return;    // never overwrite a starting cell
    set(c, r, fn);
  };
  const hive = (c: number, r: number): void => {
    set(c, r, (t) => { t.terrain = "hiveQ"; });
    for (const [dc, dr] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
      set(c + dc, r + dr, (t) => { t.terrain = "hiveG"; });
    }
  };
  const resource = (c: number, r: number, guard: number): void => {
    setFree(c, r, (t) => { t.terrain = "resource"; t.guard = guard; });
  };
  const wild = (c: number, r: number, guard: number): void => {
    setFree(c, r, (t) => { t.guard = guard; });
  };
  const rock = (c: number, r: number): void => {
    setFree(c, r, (t) => { t.terrain = "blocked"; });
  };

  // Corridor (9×9) — the one board (config.ts).
  hive(4, 4);
  rock(2, 3); rock(6, 5); rock(6, 3); rock(2, 5);
  resource(1, 3, 6); resource(7, 5, 6);            // the defended pair
  resource(5, 1, 0); resource(3, 7, 0);            // and two open ones
  wild(5, 3, 4); wild(3, 5, 4);                    // wild ant colonies
}

/**
 * Place a colony's five starting tiles: a nest plus four stables.
 * ALWAYS exactly five — no upgrade may add more (PROJECT_GUIDE.md §5), so the cells are forced to
 * open ground rather than skipped when terrain got there first.
 */
function placeStart(
  state: GameState, p: Player,
  shape: ReadonlyArray<readonly [number, number]>,
  mods: PlayerMods,
): void {
  const n = state.size;
  let placed = 0;

  shape.forEach(([dc, dr], i) => {
    const { c, r } = startCell(n, p, dc, dr);
    const t = tileAt(state, c, r);
    if (!t) return;
    t.terrain = "ground";
    t.owner = p;
    t.guard = 0;
    if (i === 0) {
      t.struct = "nest";
      t.soldiers = START_SOLDIERS.nest + chamberGain.royal(mods.royal);  // Royal Chamber
    } else {
      t.struct = "stable";
      t.soldiers = START_SOLDIERS.stable;
    }
    placed++;
  });

  if (placed === 0) throw new Error(`could not place starting colony for ${p}`);
}

/* --------------------------------------------------------------------- TURN FLOW */

/** Begin `state.current`'s turn: effects, cooldowns, hive, then production. */
export function startTurn(state: GameState, mods: Record<Player, PlayerMods>): EngineEvent[] {
  const events: EngineEvent[] = [];
  const p = state.current;

  tickEffects(state, p, mods[p], events);
  // Effects break structure — venom eats a trail, fire wipes a tile — so the colony has to
  // be re-examined before anything else in the turn reads it. Trails that lost an anchor
  // prune, then supply lines are rebuilt, so a colony severed by the barrage goes inactive
  // in the same tick it was cut rather than on the next action (PROJECT_GUIDE.md §4.2).
  if (events.length) {
    pruneAllVeins(state, events);
    recomputeConnectivity(state);
  }
  if (state.cooldown[p] > 0) {
    state.cooldown[p]--;
    const chance = cooldownChance(mods[p].researchLevel ?? 0);
    // Only recharge gets a roll, once on the owner's turn. No draw at level zero:
    // legacy replay streams therefore retain their exact sequence.
    if (state.cooldown[p] > 0 && chance > 0 && nextRandom(state) * 100 < chance) {
      state.cooldown[p]--;
    }
  }
  if (state.shield[p] > 0) state.shield[p]--;
  if (state.cloak[p] > 0) state.cloak[p]--;
  const settled = events.length;
  hiveTick(state, p, events, mods);
  // The hive hands five tiles over and takes them back again — a surge lapsing, a queen
  // growing back, a camp losing a tile she stormed — so the colony has to be re-examined
  // before production reads it. A colony that reached its nest only through captured hive
  // ground is cut off the moment she takes it back, and used to keep producing until
  // somebody happened to move.
  //
  // AND IT PRUNES, not just recomputes. Those five tiles are ordinary ANCHORS while a
  // colony holds them, so a trail running up to the hive loses its end the moment she
  // takes them back — a stub left standing on the board for the rest of the turn, with
  // nothing to explain it. Same reason the tick above prunes after effects (§4.2).
  if (events.length > settled) {
    pruneAllVeins(state, events);
    recomputeConnectivity(state);
  }
  runProduction(state, p, mods[p], events);
  return events;
}

/** Hand over to the other player. A full round = both players moved. */
export function endTurn(state: GameState, mods: Record<Player, PlayerMods>): EngineEvent[] {
  if (state.over) return [];
  state.current = otherPlayer(state.current);
  if (state.current === state.host) state.turn++;

  /*
   * NO TURN LIMIT (PROJECT_GUIDE.md §4.8).
   *
   * The clock used to run out and hand the match to whoever held more ground. That decided
   * games nobody had won — a player ahead on territory could simply stop playing, and one
   * behind had no way back however the position stood. A match ends when a queen falls and
   * only then, so `limits.turnLimit` is now just the length a match is EXPECTED to run:
   * the AI prices income against it, and the measurement tools adjudicate there so their
   * numbers stay comparable. Neither is a rule of the game.
   */
  return startTurn(state, mods);
}

export function surrender(state: GameState, p: Player): EngineEvent[] {
  state.over = true;
  state.winner = otherPlayer(p);
  return [{ type: "gameOver", winner: state.winner, reason: "surrender" }];
}

/* ----------------------------------------------------- SNAPSHOT / RESTORE (for AI) */

export interface Snapshot {
  rulesVersion: 1 | 2;
  tiles: Tile[];
  turn: number;
  current: Player;
  over: boolean;
  winner: Player | null;
  hive: GameState["hive"];
  effects: GameState["effects"];
  cooldown: GameState["cooldown"];
  shield: GameState["shield"];
  cloak: GameState["cloak"];
  conn: { you: Set<string>; ai: Set<string> };
  /** Without this, a simulated ability would advance the real match's scatter stream. */
  rng: number;
  /** Rolled once per match, so search must see the roll the real match is playing on. */
  boon: GameState["boon"];
}

/**
 * Cheap deep copy of everything an action can mutate. The AI applies a move, scores the
 * result, then restores — so search never leaks into the real game.
 */
export function snapshot(state: GameState): Snapshot {
  return {
    rulesVersion: state.rulesVersion ?? CURRENT_RULES_VERSION,
    // GRID order, because `restore` writes them back in it. `allTiles` turns with the seat.
    tiles: state.grid.flat().map((t) => ({ ...t })),
    turn: state.turn,
    current: state.current,
    over: state.over,
    winner: state.winner,
    hive: { ...state.hive },
    effects: state.effects.map((e) => ({ ...e })),
    cooldown: { ...state.cooldown },
    shield: { ...state.shield },
    cloak: { ...state.cloak },
    conn: { ...state.conn },          // the sets are replaced, never written to
    rng: state.rng,
    boon: { ...state.boon },
  };
}

/** The board as it is now, on its own: nothing that happens to the other one reaches it. */
export function boardCopy(state: GameState): GameState {
  const copy = { ...state, grid: state.grid.map((row) => [...row]) };
  restore(copy, snapshot(state));
  return copy;
}

export function restore(state: GameState, snap: Snapshot): void {
  let i = 0;
  for (const row of state.grid) {
    for (let c = 0; c < row.length; c++) {
      const saved = snap.tiles[i++];
      if (saved) row[c] = { ...saved };
    }
  }
  state.rulesVersion = snap.rulesVersion;
  state.turn = snap.turn;
  state.current = snap.current;
  state.over = snap.over;
  state.winner = snap.winner;
  state.hive = { ...snap.hive };
  state.effects = snap.effects.map((e) => ({ ...e }));
  state.cooldown = { ...snap.cooldown };
  state.shield = { ...snap.shield };
  state.cloak = { ...snap.cloak };
  state.conn = { ...snap.conn };
  state.rng = snap.rng;
  state.boon = { ...snap.boon };
}

export { nestTile };

/**
 * Strip a board back to bare ground: no colonies, no wild garrisons, no effects.
 *
 * For arranging a POSITION rather than playing one — the manual's figures (ui/rules.ts) and
 * the rule tests both want a board they can place four tiles on and reason about exactly.
 * `arrangeTutorial` is the same idea with a script attached.
 *
 * The hive's terrain is cleared with everything else unless it is asked for. It sits in the
 * middle of every map, so a figure about supply lines would otherwise have five purple
 * squares in it that the figure is not about.
 */
export function clearBoard(state: GameState, keepHive = false): GameState {
  for (const row of state.grid) {
    for (const t of row) {
      razeTile(t);
      t.guard = 0;
      t.prodAcc = 0;
      if (!keepHive || !isHiveTerrain(t)) t.terrain = "ground";
    }
  }
  state.effects = [];
  if (keepHive) setHiveDefence(state);              // she is still standing on her ground
  recomputeConnectivity(state);
  return state;
}
