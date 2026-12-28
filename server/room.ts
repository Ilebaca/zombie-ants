/**
 * ONE MATCH BETWEEN TWO PEOPLE.
 *
 * The room owns the board. A phone never says what happened, only what it wants to do:
 * the room plays the move by the game's own rules (`applyMove`), and either everybody
 * sees it or nobody does. The clock, the forfeits and the result are its as well.
 *
 * It knows nothing about sockets. It is handed a way to speak to each seat, so a test can
 * sit in both.
 */
import {
  abilitySpendsTurn, applyMove, boardKey, openingBoard, speciesOf, surrender,
} from "../src/engine";
import type { GameState, MatchSetup, Move, Player, PlayerMods } from "../src/engine";
import type { Ending, Foe, MatchOver, MatchStart, Seat, ServerMessage } from "../src/platform/online/wire";
import { DISCONNECT_MS } from "../src/platform/suspend";

/** What a player gets to think, which is what their own clock counts down from. */
export const TURN_MS = 15_000;
/**
 * What the room allows on top, because a turn starts late on a phone: the last move is
 * still being shown, an ability card may be up, and the message has to arrive. A phone
 * ends its own turn at zero, so this is only ever used up by one that stopped answering.
 */
export const SLACK_MS = 8_000;
/** The versus card and the opening play before the first turn can be taken. */
export const OPENING_MS = 9_000;
/** What an ability card adds: it holds the clock still while it is on screen. */
export const CARD_MS = 4_000;
/** Turns in a row a player may let run out before the match is given to the other. */
export const IDLE_TURNS = 3;

export interface Chair {
  id: string;
  foe: Foe;
  send(message: ServerMessage): void;
}

const other = (seat: Seat): Seat => (seat === 1 ? 2 : 1);
/** The room's board is the first seat's own, so the first seat is "you" on it. */
const sideOf = (seat: Seat): Player => (seat === 1 ? "you" : "ai");
const seatOf = (side: Player): Seat => (side === "you" ? 1 : 2);

export class Room {
  readonly state: GameState;
  readonly moves: Move[] = [];
  over: MatchOver | null = null;

  private readonly mods: Record<Player, PlayerMods>;
  private turnTimer: NodeJS.Timeout | null = null;
  private deadline = 0;
  private turnBegan = 0;
  private readonly leaving = new Map<Seat, { timer: NodeJS.Timeout; at: number }>();
  private readonly idle: Record<Seat, number> = { 1: 0, 2: 0 };
  /** Whether the seat to play has done anything with this turn. */
  private acted = false;
  /**
   * Whether it has done the ONE thing a turn allows. The engine lets a caller go on, and
   * the screen is what hands the turn over after a march; nobody may take that on trust.
   */
  private spent = false;

  constructor(
    readonly id: string,
    private readonly setup: MatchSetup & { mods: Record<Player, PlayerMods> },
    private readonly chairs: Record<Seat, Chair>,
    private readonly onOver: (room: Room) => void,
    private readonly friendly = false,
    private readonly ranked = false,
  ) {
    this.mods = setup.mods;
    this.state = openingBoard(setup);
    this.startClock(OPENING_MS);
  }

  /** Tell both players the match is on. */
  begin(): void {
    for (const seat of [1, 2] as const) this.chairs[seat].send({ t: "start", match: this.view(seat) });
  }

  seatFor(playerId: string): Seat {
    return this.chairs[1].id === playerId ? 1 : 2;
  }

  /** The whole match as this seat needs it: to open it, or to walk back into it. */
  view(seat: Seat): MatchStart {
    const gone = this.leaving.get(other(seat));
    return {
      id: this.id, seat, setup: this.setup, foe: this.chairs[seat].foe, moves: [...this.moves], friendly: this.friendly, ranked: this.ranked,
      left: this.thinkingTime(), foeAway: gone ? Math.max(0, gone.at - Date.now()) : null,
    };
  }

  /* ----------------------------------------------------------------------- MOVES */

  play(seat: Seat, n: number, move: Move): void {
    if (this.over) return;
    // A repeat of something already played: the answer was lost, not the move.
    if (n < this.moves.length && JSON.stringify(this.moves[n]) === JSON.stringify(move)) return;
    const legal = n === this.moves.length && this.apply(seat, move);
    if (!legal) this.chairs[seat].send({ t: "resync", match: this.view(seat) });
  }

  private apply(seat: Seat, move: Move): boolean {
    if (this.spent && move.do !== "end") return false;
    // A phone ends its own turn when its clock runs out, so an untouched turn handed over
    // after a whole clock's worth of time was missed rather than passed.
    const missed = move.do === "end" && !this.acted && Date.now() - this.turnBegan > TURN_MS - 1000;
    const result = applyMove(this.state, sideOf(seat), move, this.mods);
    if (!result.ok) return false;
    const n = this.moves.push(move) - 1;
    if (move.do === "end") {
      this.idle[seat] = missed ? this.idle[seat] + 1 : 0;
      this.acted = this.spent = false;
      if (!this.state.over) this.startClock();
    } else {
      this.acted = true;
      const cast = move.do === "ability";
      this.spent = !cast || abilitySpendsTurn(speciesOf(this.state.species[sideOf(seat)]).ability.kind);
      if (cast && !this.spent) this.runClock(this.deadline - Date.now() + CARD_MS);
    }
    const key = boardKey(this.state);
    this.tell({ t: "moved", match: this.id, n, by: seat, move, key, left: this.thinkingTime() });
    const ended = result.events.find((e) => e.type === "gameOver");
    if (ended) this.finish(seatOf(ended.winner), ended.reason === "wipe" ? "wipe" : "nest");
    else if (this.idle[seat] >= IDLE_TURNS) this.concede(seat, "idle");
    return true;
  }

  resign(seat: Seat): void { this.concede(seat, "surrender"); }

  /* ----------------------------------------------------------------------- CLOCK */

  private startClock(extra = 0): void {
    this.turnBegan = Date.now();
    this.runClock(TURN_MS + SLACK_MS + extra);
  }

  private runClock(ms: number): void {
    if (this.turnTimer) clearTimeout(this.turnTimer);
    this.deadline = Date.now() + ms;
    this.turnTimer = setTimeout(() => this.runOut(), ms);
  }

  /** What the clock on a phone should read. The allowance is never shown. */
  private thinkingTime(): number {
    return Math.max(0, Math.min(TURN_MS, this.deadline - Date.now() - SLACK_MS));
  }

  /** The seat to play said nothing in time: its turn passes. */
  private runOut(): void {
    if (!this.over) this.apply(seatOf(this.state.current), { do: "end" });
  }

  /* ------------------------------------------------------------- COMING AND GOING */

  /** This player's phone has gone. They have thirty seconds, and the other one is told. */
  leave(seat: Seat): void {
    if (this.over || this.leaving.has(seat)) return;
    this.leaving.set(seat, {
      at: Date.now() + DISCONNECT_MS,
      timer: setTimeout(() => this.concede(seat, "left"), DISCONNECT_MS),
    });
    this.chairs[other(seat)].send({ t: "foe", match: this.id, away: DISCONNECT_MS });
  }

  arrive(seat: Seat): void {
    const gone = this.leaving.get(seat);
    if (!gone) return;
    clearTimeout(gone.timer);
    this.leaving.delete(seat);
    this.chairs[other(seat)].send({ t: "foe", match: this.id, away: null });
  }

  /* ------------------------------------------------------------------------- END */

  private concede(seat: Seat, why: Ending): void {
    if (this.over) return;
    surrender(this.state, sideOf(seat));
    this.finish(other(seat), why);
  }

  private finish(winner: Seat, why: Ending): void {
    this.over = { id: this.id, winner, why };
    this.stop();
    this.tell({ t: "over", over: this.over });
    this.onOver(this);
  }

  /** No timer outlives the match. */
  stop(): void {
    if (this.turnTimer) clearTimeout(this.turnTimer);
    this.turnTimer = null;
    for (const { timer } of this.leaving.values()) clearTimeout(timer);
    this.leaving.clear();
  }

  private tell(message: ServerMessage): void {
    this.chairs[1].send(message);
    this.chairs[2].send(message);
  }
}
