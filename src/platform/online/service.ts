/**
 * PLAYING OTHER PEOPLE, as the app sees it: find somebody, meet a friend in a room, know who
 * is around. The sockets are `client.ts`, one match is `live-match.ts`, and this is the desk
 * between them and the screens.
 *
 * Every question has an answer when there is no server: nobody was found, nobody is there.
 */
import { FRIEND_RESULTS } from "../friends";
import type { Person } from "../friends";
import { nameKey } from "../names";
import type { Board, Period, RealStandings } from "../standings";
import type { SpeciesId } from "../../engine";
import type { OnlineClient } from "./client";
import type { Loadout } from "./loadout";
import { LiveMatch } from "./live-match";
import type {
  Circle, ClientMessage, Entry, MatchOver, MatchStart, Mode, Party, ServerMessage,
} from "./wire";

/** How long to look for a person before the search is given to the AI. */
export const FIND_MS = 10_000;
/** How long the line gets to come up when a player is already waiting on it. */
const LINE_MS = 3000;
/** How long the server gets to answer something it answers at once. */
const REPLY_MS = 3000;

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
  /**
   * The room this player and a friend are in, if there is one. A dropped line does not close it:
   * the server says whether it is still there as soon as the line is back.
   */
  party: Party | null = null;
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
      case "party": this.party = m.party; this.changed(); return;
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

  /** Friends, requests, invitations or the room changed, or the line went up or down. */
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
  async find(entry: Entry, signal: AbortSignal, ranked = false): Promise<LiveMatch | null> {
    if (!(await this.client.ready(LINE_MS)) || signal.aborted) return null;
    if (ranked && !this.client.ranked) return null;
    return this.wait({ t: "find", entry, ...(ranked ? { ranked } : {}) }, FIND_MS, signal);
  }

  /**
   * Ask, and wait to be seated.
   *
   * Giving up is a question as well: the server may be seating this player at that very
   * moment, so the search is called off and only its answer ends the wait.
   */
  private wait(ask: ClientMessage, ms: number, signal: AbortSignal): Promise<LiveMatch | null> {
    return new Promise((resolve) => {
      const done = (answer: LiveMatch | null): void => {
        clearTimeout(timer);
        for (const drop of drops) drop();
        this.seat = null;
        resolve(answer);
      };
      const give = (): void => {
        clearTimeout(timer);
        // The line is down: the server has already taken this player out of the queue.
        if (!this.client.send({ t: "cancel" })) { done(null); return; }
        timer = setTimeout(() => done(null), REPLY_MS);
      };
      let timer = setTimeout(give, ms);
      const drops = [
        this.client.listen((m) => {
          if (m.t === "cancelled") { done(null); return; }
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

  /* ---------------------------------------------------------------- A ROOM WITH A FRIEND */

  /** Open one and ask them in, or ask again. What comes of it is `party`. */
  invite(to: string, entry: Entry): boolean { return this.client.send({ t: "invite", to, entry }); }
  join(party: string, entry: Entry): boolean { return this.client.send({ t: "join", party, entry }); }
  decline(party: string): void { this.client.send({ t: "decline", party }); }
  /** What this player would play, and whether they are sure. */
  bring(entry: Entry, ready: boolean): void { this.client.send({ t: "ready", entry, ready }); }
  leaveParty(): void {
    if (!this.party) return;
    this.party = null;
    this.client.send({ t: "leave" });
  }

  /* ------------------------------------------------------------------------ NAMES */

  /**
   * Take a name. "offline" is an answer too: nobody else can be asked whose it is, so it is not
   * given out. A build with no server has nobody to share names with.
   */
  async rename(name: string): Promise<"ok" | "taken" | "offline"> {
    if (!this.client.possible) return "ok";
    if (!(await this.client.ready(LINE_MS))) return "offline";
    // A server from before names were anybody's. It would hang up on the question.
    if (this.client.name === null) return "ok";
    const answer = await this.reply({ t: "name", name }, (m) => m.t === "named" && m.asked === name ? m : null);
    if (answer?.ok) this.client.name = name;
    return answer ? (answer.ok ? "ok" : "taken") : "offline";
  }

  /** Whether somebody has this name, asked before there is a colony to be. False if nobody can say. */
  async nameTaken(name: string): Promise<boolean> {
    const answer = await this.client.askFirst({ t: "names", names: [name] }, REPLY_MS);
    return answer?.t === "names" && answer.taken.length > 0;
  }

  /** Which of these names belong to real players, as far as anybody can say. */
  async taken(names: string[]): Promise<string[]> {
    if (this.client.name === null) return [];
    const asked = names.map(nameKey).join();
    return (await this.reply({ t: "names", names }, (m) => m.t === "names" && m.names.map(nameKey).join() === asked ? m : null))?.taken ?? [];
  }

  /** Ask, and wait a moment for the one message that answers. */
  private reply<T>(ask: ClientMessage, read: (m: ServerMessage) => T | null): Promise<T | null> {
    return new Promise((resolve) => {
      const done = (answer: T | null): void => { clearTimeout(timer); drop(); resolve(answer); };
      const timer = setTimeout(() => done(null), REPLY_MS);
      const drop = this.client.listen((m) => { const answer = read(m); if (answer) done(answer); });
      if (!this.client.send(ask)) done(null);
    });
  }

  /* ---------------------------------------------------------------------- FRIENDS */

  /** Players whose name has this in it, or null when the server cannot be asked. */
  search(q: string): Promise<Person[] | null> {
    return this.reply({ t: "people", q }, (m) => m.t === "people" && m.q === q ? m.found.slice(0, FRIEND_RESULTS) : null);
  }

  /** The real players on a leaderboard, or null when the server cannot be asked. */
  standings(board: Board, period: Period, as: { species: SpeciesId; loadout: Loadout }): Promise<RealStandings | null> {
    if (board === "ranked" && !this.client.ranked) return Promise.resolve(null);
    return this.reply({ t: "standings", board, period, ...as },
      (m) => m.t === "standings" && m.standings.board === board && m.standings.period === period ? m.standings : null);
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
    this.party = null;
    this.client.restart();
  }

  signedOut(): void {
    this.circle = NOBODY;
    this.party = null;
    this.client.stop();
  }

  /** Something was started. The server counts how many a day, and not whose. */
  played(mode: Mode): void { if (mode !== "ranked" || this.client.ranked) this.client.send({ t: "played", mode }); }

  /** Delete what the server holds about this player. */
  forget(): void { this.client.send({ t: "forget" }); }

  awake(awake: boolean): void {
    if (awake) this.client.hurry();
    this.client.send({ t: awake ? "back" : "away" });
  }
}
