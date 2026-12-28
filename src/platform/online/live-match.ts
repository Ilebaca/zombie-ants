/**
 * A MATCH AGAINST A PERSON, from this phone's chair.
 *
 * The player's own moves land on their board at once and go to the server; the other
 * player's arrive from it and wait here until the screen is ready to show them. The
 * server's list is the match. Whenever the two disagree the board is rebuilt from that
 * list, so the worst a bad connection can do is redraw.
 *
 * Everything outside this file is in this player's own terms: they are "you", bottom left.
 * The second seat's turning round happens here and nowhere else (engine/seats.ts).
 */
import { boardKey, replayMatch, turnMove, turnSetup } from "../../engine";
import type { GameState, MatchSetup, Move } from "../../engine";
import type { OnlineClient } from "./client";
import type { Ending, Foe, MatchStart, ServerMessage } from "./wire";

/** How the match ended, for the player holding this phone. */
export interface Verdict { won: boolean; why: Ending }

/** What the screen has to be told. */
export interface LiveMatchScreen {
  /** The board was rebuilt: show this one instead. */
  onBoard(state: GameState, moves: Move[]): void;
  onOver(verdict: Verdict): void;
  /** The opponent's absence or our own line changed (`foeAwayUntil`, `reconnecting`). */
  onStatus(): void;
}

const same = (a: Move | undefined, b: Move): boolean => JSON.stringify(a) === JSON.stringify(b);

export class LiveMatch {
  readonly id: string;
  readonly foe: Foe;
  /** Between friends, from a room of their own: nothing is won or lost but the match. */
  readonly friendly: boolean;
  readonly ranked: boolean;
  /** The opening as this player sees it. */
  readonly setup: MatchSetup;
  /** When a missing opponent forfeits, in epoch milliseconds, or null while they are here. */
  foeAwayUntil: number | null = null;
  verdict: Verdict | null = null;
  /** The match as it stands, until a screen takes it over. */
  board: GameState;
  /** The server has no such match: it restarted. Nobody won and nobody pays. */
  gone = false;

  private readonly seat: 1 | 2;
  /** Everything on this phone's board, and the fingerprint after each. */
  private landed: Move[] = [];
  private keys: string[] = [];
  /** The opponent's moves the screen has not shown yet. */
  private coming: Move[] = [];
  private readonly serverKeys = new Map<number, string>();
  private waiting: ((move: Move | null) => void) | null = null;
  private screen: LiveMatchScreen | null = null;
  private resigned = false;
  /** Whether the server has put this phone back in the match since the line came up. */
  private placed = true;
  private readonly drops: Array<() => void>;

  constructor(private readonly client: OnlineClient, start: MatchStart) {
    this.id = start.id;
    this.seat = start.seat;
    this.foe = start.foe;
    this.friendly = start.friendly;
    this.ranked = start.ranked === true;
    this.setup = this.seat === 1 ? start.setup : turnSetup(start.setup);
    this.setAway(start.foeAway);
    this.board = this.rebuild(start.moves.map((m) => this.turn(m)));
    client.urgent = true;
    this.drops = [
      client.listen((m) => this.hear(m)),
      client.watch(() => { this.placed = false; this.screen?.onStatus(); }),
    ];
  }

  /**
   * A screen has opened on `board` and `moves`. Anything that arrived in between is waiting
   * for it, so an opponent who is quick off the mark is still seen to move.
   */
  attach(screen: LiveMatchScreen): void {
    this.screen = screen;
    if (this.verdict) screen.onOver(this.verdict);
    screen.onStatus();
  }

  get moves(): readonly Move[] { return this.landed; }

  get reconnecting(): boolean { return this.client.state !== "up"; }

  /** Hand the match back. Nothing it hears after this reaches a screen. */
  dispose(): void {
    for (const drop of this.drops.splice(0)) drop();
    this.client.urgent = false;
    this.screen = null;
    this.answer(null);
  }

  /* ------------------------------------------------------------------ THIS PLAYER */

  /** A move is on this phone's board. `mine` ones are news to the server. */
  land(move: Move, state: GameState, mine: boolean): void {
    const n = this.landed.push(move) - 1;
    this.keys[n] = boardKey(state);
    if (mine) this.tell(n);
    this.compare(n);
  }

  resign(): void {
    this.resigned = true;
    this.client.send({ t: "resign", match: this.id });
  }

  private tell(n: number): void {
    const move = this.landed[n];
    if (move) this.client.send({ t: "move", match: this.id, n, move: this.turn(move) });
  }

  /* ------------------------------------------------------------------ THE OTHER ONE */

  /** The opponent's next move, whenever it comes. Null if the match went away first. */
  next(signal: AbortSignal): Promise<Move | null> {
    const ready = this.coming.shift();
    if (ready) return Promise.resolve(ready);
    if (signal.aborted) return Promise.resolve(null);
    return new Promise((resolve) => {
      this.waiting = resolve;
      signal.addEventListener("abort", () => this.answer(null), { once: true });
    });
  }

  private answer(move: Move | null): void {
    const waiting = this.waiting;
    this.waiting = null;
    waiting?.(move);
  }

  /* ---------------------------------------------------------------------- THE SERVER */

  private hear(m: ServerMessage): void {
    switch (m.t) {
      case "moved": if (m.match === this.id) this.moved(m.n, m.by === this.seat, this.turn(m.move), m.key); return;
      case "start": if (m.match.id === this.id) { this.placed = true; this.rejoin(m.match); } return;
      // The last thing said to a phone coming back in. A server that was still holding the
      // match would have opened with it, so ask what became of it.
      case "circle": if (!this.placed && !this.verdict) { this.placed = true; this.sync(); } return;
      case "resync": if (m.match.id === this.id) this.adopt(m.match); return;
      case "foe": if (m.match === this.id) { this.setAway(m.away); this.screen?.onStatus(); } return;
      case "over":
        if (m.over.id !== this.id) return;
        this.verdict = { won: m.over.winner === this.seat, why: m.over.why };
        this.screen?.onOver(this.verdict);
        return;
      case "gone":
        if (m.match !== this.id) return;
        this.gone = true;
        this.screen?.onStatus();
        return;
      default: return;
    }
  }

  private moved(n: number, mine: boolean, move: Move, key: string): void {
    this.serverKeys.set(n, key);
    if (n < this.landed.length) {
      if (same(this.landed[n], move)) this.compare(n); else this.sync();
      return;
    }
    // A move of our own we never made is the server ending a turn we were too late with.
    if (mine || n !== this.landed.length + this.coming.length) { this.sync(); return; }
    if (this.waiting) this.answer(move); else this.coming.push(move);
  }

  /** Both boards after the same move, side by side. */
  private compare(n: number): void {
    const theirs = this.serverKeys.get(n);
    if (theirs && this.keys[n] && theirs !== this.keys[n]) this.sync();
  }

  /** Ask for the whole match again: this phone's board is not the server's. */
  sync(): void { this.client.send({ t: "sync", match: this.id }); }

  /** The line came back. Say whatever was not heard, or catch up on what was missed. */
  private rejoin(start: MatchStart): void {
    if (this.resigned) { this.resign(); return; }
    this.setAway(start.foeAway);
    const said = start.moves.map((m) => this.turn(m));
    const heard = said.every((m, i) => i >= this.landed.length || same(this.landed[i], m));
    if (heard && said.length <= this.landed.length) {
      this.coming = [];
      for (let n = said.length; n < this.landed.length; n++) this.tell(n);
      this.screen?.onStatus();
      return;
    }
    this.adopt(start);
  }

  private adopt(start: MatchStart): void {
    this.setAway(start.foeAway);
    this.coming = [];
    this.board = this.rebuild(start.moves.map((m) => this.turn(m)));
    this.screen?.onBoard(this.board, [...this.landed]);
  }

  /** Play a list onto a fresh opening and make it this phone's own. */
  private rebuild(moves: Move[]): GameState {
    this.landed = [...moves];
    this.keys = [];
    this.serverKeys.clear();
    const { state } = replayMatch({ setup: this.setup, moves });
    if (moves.length) this.keys[moves.length - 1] = boardKey(state);
    return state;
  }

  private setAway(ms: number | null): void { this.foeAwayUntil = ms === null ? null : Date.now() + ms; }

  private turn(move: Move): Move { return this.seat === 1 ? move : turnMove(move, "small"); }
}
