/**
 * EVERYBODY WHO IS HERE: finding each other, playing, and coming back.
 *
 * One `Lobby` is the whole server short of the sockets. A player is somebody with a way to
 * be spoken to; everything they send arrives at `hear`.
 */
import { createHash, randomInt, randomUUID } from "node:crypto";
import { START_SHAPES, startsFirst, rulesId } from "../src/engine";
import { WIRE_VERSION } from "../src/platform/online/wire";
import type {
  ChallengeAnswer, Circle, ClientMessage, Entry, Foe, MatchOver, Seat, ServerMessage, TurnedAway,
} from "../src/platform/online/wire";
import { readLoadout } from "../src/platform/online/loadout";
import type { Fighter } from "../src/platform/online/loadout";
import { People } from "./people";
import { Room } from "./room";
import type { Report } from "./stats";

/** How long a friend has to answer: long enough to pick a formation and a colony. */
export const CHALLENGE_MS = 90_000;
/** How often the queue is looked at. */
const PAIR_EVERY_MS = 250;

export interface Line {
  send(message: ServerMessage): void;
  /** Say why, then hang up. */
  close(why: TurnedAway): void;
}

interface Ready { fighter: Fighter; entry: Entry }
interface Player {
  id: string;
  line: Line | null;
  room: Room | null;
  /** Results this player has not said they have banked. */
  unseen: MatchOver[];
}
interface Waiting extends Ready { player: Player; since: number }
interface Challenge extends Ready { id: string; from: Player; to: string; at: number; timer: NodeJS.Timeout }

/** Nobody can work back from an id to the secret that made it. */
const idOf = (token: string): string => createHash("sha256").update(token).digest("hex").slice(0, 24);

/**
 * How far apart two colonies' ratings may be, as a share of the stronger, once the more
 * patient of the two has waited this long. It opens up, because a match against a person
 * is worth a lot; it stops, because one nobody could win is not a match.
 */
export const reachAfter = (waited: number): number => Math.min(0.45, 0.12 + (waited / 1000) * 0.05);

export class Lobby {
  private readonly players = new Map<string, Player>();
  private readonly queue: Waiting[] = [];
  private readonly rooms = new Map<string, Room>();
  private readonly challenges = new Map<string, Challenge>();
  private readonly pairing = setInterval(() => this.pair(), PAIR_EVERY_MS);

  constructor(private readonly people = new People()) {}

  get online(): number { return [...this.players.values()].filter((p) => p.line).length; }
  /** What `page.ts` shows. */
  report(): Report { return this.people.stats.report(); }
  get matches(): number { return this.rooms.size; }

  /* ---------------------------------------------------------------- COMING IN */

  /** Somebody says hello. Null when they were turned away. */
  enter(line: Line, hello: Extract<ClientMessage, { t: "hello" }>): Player | null {
    if (hello.wire !== WIRE_VERSION || hello.rules !== rulesId()) { line.close("outdated"); return null; }
    const id = idOf(hello.token);
    const fighter = readLoadout(hello.loadout, hello.species);
    if (!fighter) { line.close("bad-message"); return null; }
    this.people.save({ id, ...fighter.person, climb: fighter.climb });

    this.people.stats.visit(id, hello.device ?? "web");

    const player = this.players.get(id) ?? { id, line: null, room: null, unseen: [] };
    // The same colony on a second phone: the newer one is the one being held.
    const before = player.line;
    player.line = line;
    this.players.set(id, player);
    this.people.stats.crowd(this.online);
    if (before) { this.unqueue(player); before.close("elsewhere"); }

    line.send({ t: "welcome", id });
    if (player.room) {
      const seat = player.room.seatFor(id);
      player.room.arrive(seat);
      line.send({ t: "start", match: player.room.view(seat) });
    }
    for (const over of player.unseen) line.send({ t: "over", over });
    this.sendCircle(player);
    this.tellFriends(id);
    return player;
  }

  /** Their connection has gone. A newer one may already have taken over. */
  drop(player: Player, line: Line): void {
    if (player.line !== line) return;
    player.line = null;
    this.unqueue(player);
    this.withdraw(player);
    player.room?.leave(player.room.seatFor(player.id));
    this.forget(player);
    this.tellFriends(player.id);
  }

  /** Nobody is kept in memory who is neither here, nor playing, nor owed a result. */
  private forget(player: Player): void {
    if (!player.line && !player.room && !player.unseen.length) this.players.delete(player.id);
  }

  /* ------------------------------------------------------------------ LISTENING */

  hear(player: Player, m: ClientMessage): void {
    const { id, room } = player;
    const mine = (match: string): Room | null => (room?.id === match ? room : null);
    switch (m.t) {
      case "hello": return;                               // once is enough
      case "ping": player.line?.send({ t: "pong" }); return;
      case "away": room?.leave(room.seatFor(id)); return;
      case "back": room?.arrive(room.seatFor(id)); return;
      case "played": this.people.stats.count(m.mode); return;
      case "find": this.find(player, m.entry); return;
      case "cancel":
        this.unqueue(player);
        this.withdraw(player);
        // Answered, so a phone knows nothing found a moment ago is still on its way.
        player.line?.send({ t: "cancelled" });
        return;
      case "move": case "sync": case "resign": {
        const at = mine(m.match);
        if (!at) { this.missing(player, m.match); return; }
        const seat = at.seatFor(id);
        if (m.t === "move") at.play(seat, m.n, m.move);
        else if (m.t === "resign") at.resign(seat);
        else player.line?.send({ t: "resync", match: at.view(seat) });
        return;
      }
      case "seen": player.unseen = player.unseen.filter((o) => o.id !== m.match); return;
      case "people": player.line?.send({ t: "people", q: m.q, found: this.people.search(m.q, id) }); return;
      case "standings": {
        const fighter = readLoadout(m.loadout, m.species);
        if (!fighter) return;
        this.people.save({ id, ...fighter.person, climb: fighter.climb });
        player.line?.send({ t: "standings", standings: this.people.standings(m.board, id) });
        return;
      }
      case "ask": this.people.ask(id, m.to); this.sendCircles(id, m.to); return;
      case "answer-ask": this.people.answer(id, m.from, m.yes); this.sendCircles(id, m.from); return;
      case "unfriend": this.people.unfriend(id, m.id); this.sendCircles(id, m.id); return;
      case "challenge": this.challenge(player, m.to, m.entry); return;
      case "answer-challenge": this.answer(player, m.id, m.entry); return;
      case "forget": this.erase(player); return;
    }
  }

  /** A match this player is not in: say how it ended if it did, or that it is gone. */
  private missing(player: Player, match: string): void {
    const over = player.unseen.find((o) => o.id === match);
    player.line?.send(over ? { t: "over", over } : { t: "gone", match });
  }

  /* -------------------------------------------------------------------- PAIRING */

  private ready(entry: Entry): Ready | null {
    const fighter = readLoadout(entry.loadout, entry.species);
    return fighter && { fighter, entry };
  }

  private find(player: Player, entry: Entry): void {
    const ready = this.ready(entry);
    if (!ready || player.room) return;
    this.unqueue(player);
    this.queue.push({ ...ready, player, since: Date.now() });
    this.pair();
  }

  private unqueue(player: Player): void {
    const at = this.queue.findIndex((w) => w.player === player);
    if (at >= 0) this.queue.splice(at, 1);
  }

  /** Whoever has waited longest is served first, with the closest match in reach. */
  private pair(): void {
    const now = Date.now();
    for (let i = 0; i < this.queue.length; i++) {
      const one = this.queue[i] as Waiting;
      let best: Waiting | null = null, gap = reachAfter(now - one.since);
      for (const two of this.queue.slice(i + 1)) {
        const [low, high] = [one.fighter.power, two.fighter.power].sort((a, b) => a - b) as [number, number];
        if (1 - low / high <= gap) { best = two; gap = 1 - low / high; }
      }
      if (!best) continue;
      this.unqueue(one.player);
      this.unqueue(best.player);
      this.open(one, best);
      i--;
    }
  }

  private open(one: Ready & { player: Player }, two: Ready & { player: Player }): void {
    const id = randomUUID();
    const seed = randomInt(2 ** 31);
    // Which chair is which is a coin of its own: neither player ever learns or needs to.
    const [a, b] = randomInt(2) ? [one, two] : [two, one];
    const setup = {
      rulesVersion: 2 as const, map: "small" as const, seed, first: startsFirst(seed),
      species: { you: a.entry.species, ai: b.entry.species },
      shape: START_SHAPES[a.entry.shape], aiShape: START_SHAPES[b.entry.shape],
      mods: { you: a.fighter.mods, ai: b.fighter.mods },
    };
    const foe = (who: typeof one): Foe => ({
      id: who.player.id, ...who.fighter.person, power: who.fighter.power,
      level: who.fighter.level, look: who.fighter.look,
    });
    const chair = (me: typeof one, them: typeof one) => ({
      id: me.player.id, foe: foe(them), send: (m: ServerMessage) => me.player.line?.send(m),
    });
    const room = new Room(id, setup, { 1: chair(a, b), 2: chair(b, a) }, (done) => {
      this.rooms.delete(id);
      for (const { player } of [a, b]) {
        player.room = null;
        player.unseen = [...player.unseen, done.over as MatchOver].slice(-5);
      }
    });
    this.rooms.set(id, room);
    this.people.stats.count("together");
    for (const { player } of [a, b]) { this.withdraw(player); player.room = room; }
    room.begin();
    // Somebody whose phone vanished in the instant they were paired.
    for (const { player } of [a, b]) if (!player.line) room.leave(room.seatFor(player.id));
  }

  /* ----------------------------------------------------------------- CHALLENGES */

  private challenge(from: Player, to: string, entry: Entry): void {
    const say = (answer: ChallengeAnswer): void => from.line?.send({ t: "challenge", answer });
    const ready = this.ready(entry);
    const them = this.players.get(to);
    if (!ready || from.room || !this.people.areFriends(from.id, to) || !them?.line) { say("offline"); return; }
    if (them.room) { say("busy"); return; }
    this.unqueue(from);
    this.withdraw(from);
    const id = randomUUID();
    const timer = setTimeout(() => this.settle(id, "timeout"), CHALLENGE_MS);
    this.challenges.set(id, { ...ready, id, from, to, at: Date.now(), timer });
    this.sendCircle(them);
  }

  private answer(player: Player, id: string, entry: Entry | null): void {
    const c = this.challenges.get(id);
    if (!c || c.to !== player.id) {
      if (entry) player.line?.send({ t: "challenge", answer: "timeout" });
      this.sendCircle(player);
      return;
    }
    if (!entry) { this.settle(id, "declined"); return; }
    const ready = this.ready(entry);
    if (!ready || player.room) return;
    this.unqueue(player);
    this.settle(id, "accepted");
    this.open({ ...c, player: c.from }, { ...ready, player });
  }

  /** A challenge is over, one way or another, and both people know it. */
  private settle(id: string, answer: ChallengeAnswer | null): void {
    const c = this.challenges.get(id);
    if (!c) return;
    clearTimeout(c.timer);
    this.challenges.delete(id);
    if (answer) c.from.line?.send({ t: "challenge", answer });
    const them = this.players.get(c.to);
    if (them) this.sendCircle(them);
  }

  /** Take back whatever this player had asked, because they left or started something else. */
  private withdraw(player: Player): void {
    for (const c of [...this.challenges.values()]) if (c.from === player) this.settle(c.id, null);
  }

  /** An account was deleted. The match being played is conceded, and nothing is kept. */
  private erase(player: Player): void {
    const friends = this.people.friendsOf(player.id).map((f) => f.id);
    player.room?.resign(player.room.seatFor(player.id));
    player.unseen = [];
    this.people.forget(player.id);
    this.sendCircles(...friends);
    player.line?.close("elsewhere");
  }

  /* --------------------------------------------------------------------- CIRCLES */

  private sendCircle(player: Player): void {
    if (!player.line) return;
    const circle: Circle = {
      friends: this.people.friendsOf(player.id).map((f) => ({ ...f, online: !!this.players.get(f.id)?.line })),
      asks: this.people.asksTo(player.id),
      asked: this.people.asksFrom(player.id),
      invites: [...this.challenges.values()].filter((c) => c.to === player.id)
        .map((c) => ({ id: c.id, from: { id: c.from.id, ...c.fighter.person }, at: c.at })),
    };
    player.line.send({ t: "circle", circle });
  }

  private sendCircles(...ids: string[]): void {
    for (const id of ids) {
      const player = this.players.get(id);
      if (player) this.sendCircle(player);
    }
  }

  /** Somebody came or went, which their friends can see. */
  private tellFriends(id: string): void {
    this.sendCircles(...this.people.friendsOf(id).map((f) => f.id));
  }

  /* --------------------------------------------------------------------- CLOSING */

  close(): void {
    clearInterval(this.pairing);
    for (const room of this.rooms.values()) room.stop();
    for (const c of this.challenges.values()) clearTimeout(c.timer);
    this.people.close();
  }
}

export type { Player, Seat };
