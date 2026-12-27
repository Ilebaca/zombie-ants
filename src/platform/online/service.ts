/**
 * PLAYING OTHER PEOPLE, as the app sees it: find somebody, challenge a friend, know who is
 * around. The sockets are `client.ts`, one match is `live-match.ts`, and this is the desk
 * between them and the screens.
 *
 * Every question has an answer when there is no server: nobody was found, nobody is there.
 */
import { FRIEND_RESULTS } from "../friends";
import type { Person } from "../friends";
import type { Board, Period, RealStandings } from "../standings";
import type { SpeciesId } from "../../engine";
import type { OnlineClient } from "./client";
import type { Loadout } from "./loadout";
import { LiveMatch } from "./live-match";
import type {
  ChallengeAnswer, Circle, ClientMessage, Entry, MatchOver, MatchStart, Mode, ServerMessage,
} from "./wire";

/** How long to look for a person before the search is given to the AI. */
export const FIND_MS = 10_000;
/** How long the line gets to come up when a player is already waiting on it. */
const LINE_MS = 3000;
/** How long the server gets to answer something it answers at once. */
const REPLY_MS = 3000;

/** Why a challenge came to nothing. "away" is this phone's own line being down. */
export type ChallengeFailure = Exclude<ChallengeAnswer, "accepted"> | "away";

const NOBODY: Circle = { friends: [], asks: [], asked: [], invites: [] };

export interface Strays {
  /** A match this player is in and no screen is showing: the app was closed on it. */
  onMatch(live: LiveMatch): void;
  /** The end of a match no screen was showing. */
  onOver(over: MatchOver, won: (seat: 1 | 2) => boolean): void;
  /** A match the server knows nothing about: it restarted, and nobody lost anything. */
  onGone(match: string): void;
}

export class Online {
  circle: Circle = NOBODY;
  /** The match a screen is showing, or about to. */
  current: LiveMatch | null = null;
  private seat: ((start: MatchStart) => void) | null = null;
  private readonly watchers = new Set<() => void>();

  constructor(readonly client: OnlineClient, private readonly strays: Strays) {
    client.listen((m) => this.hear(m));
    client.watch(() => { this.changed(); });
  }

  get up(): boolean { return this.client.state === "up"; }

  private hear(m: ServerMessage): void {
    switch (m.t) {
      case "circle": this.circle = m.circle; this.changed(); return;
      case "start": {
        if (this.current?.id === m.match.id) return;           // it is listening for itself
        const seat = this.seat;
        if (seat) { seat(m.match); return; }
        this.strays.onMatch(this.take(m.match));
        return;
      }
      case "over":
        if (this.current?.id !== m.over.id) this.strays.onOver(m.over, (seat) => m.over.winner === seat);
        return;
      case "gone": if (this.current?.id !== m.match) this.strays.onGone(m.match); return;
      default: return;
    }
  }

  /** Friends, requests or invitations changed, or the line went up or down. */
  subscribe(fn: () => void): () => void {
    this.watchers.add(fn);
    return () => { this.watchers.delete(fn); };
  }

  private changed(): void { for (const fn of [...this.watchers]) fn(); }

  /** What became of a match this phone was playing when it was closed. */
  askAfter(match: string): void { this.client.send({ t: "sync", match }); }

  private take(start: MatchStart): LiveMatch {
    this.current = new LiveMatch(this.client, start);
    return this.current;
  }

  /** The result has been banked, so the server can stop offering it. */
  seen(match: string): void {
    this.client.send({ t: "seen", match });
    if (this.current?.id === match) this.current = null;
  }

  /** Walk out of a match that was found and never opened. */
  abandon(live: LiveMatch): void {
    live.resign();
    live.dispose();
    this.seen(live.id);
  }

  /* ----------------------------------------------------------------- FINDING SOMEBODY */

  /** A match against a person, or null when there is nobody to be had. */
  async find(entry: Entry, signal: AbortSignal): Promise<LiveMatch | null> {
    if (!(await this.client.ready(LINE_MS)) || signal.aborted) return null;
    const start = await this.wait({ t: "find", entry }, FIND_MS, signal, () => null);
    return start instanceof LiveMatch ? start : null;
  }

  /** Ask a friend for a match, and wait for them to pick their colony. */
  challenge(to: string, entry: Entry, signal: AbortSignal): Promise<LiveMatch | ChallengeFailure | null> {
    return this.invite({ t: "challenge", to, entry }, 95_000, signal);
  }

  /** Take somebody up on theirs. */
  accept(invite: string, entry: Entry, signal: AbortSignal): Promise<LiveMatch | ChallengeFailure | null> {
    return this.invite({ t: "answer-challenge", id: invite, entry }, REPLY_MS * 2, signal);
  }

  decline(invite: string): void { this.client.send({ t: "answer-challenge", id: invite, entry: null }); }

  private async invite(ask: ClientMessage, ms: number, signal: AbortSignal): Promise<LiveMatch | ChallengeFailure | null> {
    if (!(await this.client.ready(LINE_MS))) return "away";
    if (signal.aborted) return null;
    return this.wait(ask, ms, signal, (m) =>
      (m.t === "challenge" && m.answer !== "accepted" ? m.answer : null));
  }

  /**
   * Ask, and wait to be seated.
   *
   * Giving up is a question as well: the server may be seating this player at that very
   * moment, so the search is called off and only its answer ends the wait.
   */
  private wait<F extends string>(
    ask: ClientMessage, ms: number, signal: AbortSignal, refusal: (m: ServerMessage) => F | null,
  ): Promise<LiveMatch | F | "timeout" | null> {
    return new Promise((resolve) => {
      const done = (answer: LiveMatch | F | "timeout" | null): void => {
        clearTimeout(timer);
        for (const drop of drops) drop();
        this.seat = null;
        resolve(answer);
      };
      const give = (): void => {
        clearTimeout(timer);
        // The line is down: the server has already taken this player out of the queue.
        if (!this.client.send({ t: "cancel" })) { done(signal.aborted ? null : "timeout"); return; }
        timer = setTimeout(() => done(signal.aborted ? null : "timeout"), REPLY_MS);
      };
      let timer = setTimeout(give, ms);
      const drops = [
        this.client.listen((m) => {
          if (m.t === "cancelled") { done(signal.aborted ? null : "timeout"); return; }
          const no = refusal(m);
          if (no) done(no);
        }),
        this.client.watch(() => { if (this.up) this.client.send(ask); }),
        () => signal.removeEventListener("abort", give),
      ];
      signal.addEventListener("abort", give, { once: true });
      this.seat = (start) => {
        const live = this.take(start);
        // Seated just as they walked away. The other player is told, not left waiting.
        if (signal.aborted) { this.abandon(live); done(null); return; }
        done(live);
      };
      this.client.send(ask);
    });
  }

  /* ---------------------------------------------------------------------- FRIENDS */

  /** Players whose name has this in it, or null when the server cannot be asked. */
  search(q: string): Promise<Person[] | null> {
    return new Promise((resolve) => {
      const done = (found: Person[] | null): void => { clearTimeout(timer); drop(); resolve(found); };
      const timer = setTimeout(() => done(null), REPLY_MS);
      const drop = this.client.listen((m) => {
        if (m.t === "people" && m.q === q) done(m.found.slice(0, FRIEND_RESULTS));
      });
      if (!this.client.send({ t: "people", q })) done(null);
    });
  }

  /** The real players on a leaderboard, or null when the server cannot be asked. */
  standings(board: Board, period: Period, as: { species: SpeciesId; loadout: Loadout }): Promise<RealStandings | null> {
    return new Promise((resolve) => {
      const done = (found: RealStandings | null): void => { clearTimeout(timer); drop(); resolve(found); };
      const timer = setTimeout(() => done(null), REPLY_MS);
      const drop = this.client.listen((m) => { if (m.t === "standings" && m.standings.board === board && m.standings.period === period) done(m.standings); });
      if (!this.client.send({ t: "standings", board, period, ...as })) done(null);
    });
  }

  ask(to: string): boolean { return this.client.send({ t: "ask", to }); }
  answerAsk(from: string, yes: boolean): boolean { return this.client.send({ t: "answer-ask", from, yes }); }
  unfriend(id: string): boolean { return this.client.send({ t: "unfriend", id }); }

  /** Where this person stands with the player, which is what the button on their row says. */
  standing(id: string): "none" | "friend" | "asked" | "asks" {
    const { friends, asked, asks } = this.circle;
    const has = (list: readonly Person[]): boolean => list.some((p) => p.id === id);
    return has(friends) ? "friend" : has(asks) ? "asks" : has(asked) ? "asked" : "none";
  }

  /** Requests and invitations waiting on an answer from this player. */
  get waiting(): number { return this.circle.asks.length + this.circle.invites.length; }

  /* ---------------------------------------------------------------------- THE LINE */

  /** Another colony was signed in, or this one was renamed out of all recognition. */
  signedIn(): void {
    this.circle = NOBODY;
    this.client.restart();
  }

  signedOut(): void {
    this.circle = NOBODY;
    this.client.stop();
  }

  /** Something was started. The server counts how many a day, and not whose. */
  played(mode: Mode): void { this.client.send({ t: "played", mode }); }

  /** Delete what the server holds about this player. */
  forget(): void { this.client.send({ t: "forget" }); }

  awake(awake: boolean): void {
    if (awake) this.client.hurry();
    this.client.send({ t: awake ? "back" : "away" });
  }
}
