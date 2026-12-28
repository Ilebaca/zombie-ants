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
  Circle, ClientMessage, Entry, Foe, Guest, MatchOver, Seat, ServerMessage, TurnedAway,
} from "../src/platform/online/wire";
import { plainName, readLoadout } from "../src/platform/online/loadout";
import type { Status } from "../src/platform/friends";
import type { Fighter } from "../src/platform/online/loadout";
import { People } from "./people";
import { Room } from "./room";
import type { Report } from "./stats";

/** How long a room waits for somebody whose phone has gone quiet. */
export const PARTY_GRACE_MS = 20_000;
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
  party: Party | null;
  /** Results this player has not said they have banked. */
  unseen: MatchOver[];
}
interface Waiting extends Ready { player: Player; since: number; ranked: boolean }

/** One of the two in a room, with what they would play this minute. */
interface Member extends Ready { player: Player; ready: boolean }
/** A room two friends meet in: `Party` in online/wire.ts is what each of them is shown of it. */
interface Party {
  id: string;
  host: Member;
  /** Who was asked in. They need not be here, and they need not come. */
  asked: string;
  guest: Member | null;
  answer: Guest;
  /** Counting down on somebody whose line has dropped. */
  gone: Map<Player, NodeJS.Timeout>;
}

/** Nobody can work back from an id to the secret that made it. */
const idOf = (token: string): string => createHash("sha256").update(token).digest("hex").slice(0, 24);

/**
 * How far apart two colonies' ratings may be, as a share of the stronger, once the more
 * patient of the two has waited this long. It opens up, because a match against a person
 * is worth a lot; it stops, because one nobody could win is not a match.
 */
export const reachAfter = (waited: number): number => Math.min(0.45, 0.12 + (waited / 1000) * 0.05);

/** And how many ranked points: a division or so at first, and a league and more before they give up. */
export const pointsAfter = (waited: number): number => Math.min(2400, 500 + (waited / 1000) * 250);

export class Lobby {
  private readonly players = new Map<string, Player>();
  private readonly queue: Waiting[] = [];
  private readonly rooms = new Map<string, Room>();
  private readonly parties = new Map<string, Party>();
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
    const name = this.people.save({ id, ...fighter.person }, fighter.scores);

    this.people.stats.visit(id, hello.device ?? "web");

    const player = this.players.get(id) ?? { id, line: null, room: null, party: null, unseen: [] };
    // The same colony on a second phone: the newer one is the one being held.
    const before = player.line;
    player.line = line;
    this.players.set(id, player);
    this.people.stats.crowd(this.online);
    if (before) { this.unqueue(player); before.close("elsewhere"); }

    line.send({ t: "welcome", id, name, ranked: true });
    if (player.room) {
      const seat = player.room.seatFor(id);
      player.room.arrive(seat);
      line.send({ t: "start", match: player.room.view(seat) });
    }
    for (const over of player.unseen) line.send({ t: "over", over });
    if (player.party) this.back(player.party, player); else this.sendParty(player);
    this.sendCircle(player);
    this.tellFriends(id);
    return player;
  }

  /** Which of these names somebody has. Anybody may ask, even before they are anybody. */
  names(line: Line, names: string[]): void { line.send({ t: "names", names, taken: this.people.taken(names) }); }

  /** Their connection has gone. A newer one may already have taken over. */
  drop(player: Player, line: Line): void {
    if (player.line !== line) return;
    player.line = null;
    this.unqueue(player);
    this.people.left(player.id);
    if (player.party) this.quiet(player.party, player);
    player.room?.leave(player.room.seatFor(player.id));
    this.forget(player);
    this.tellFriends(player.id);
  }

  /** Nobody is kept in memory who is neither here, nor playing, nor owed a result. */
  private forget(player: Player): void {
    if (!player.line && !player.room && !player.party && !player.unseen.length) this.players.delete(player.id);
  }

  /* ------------------------------------------------------------------ LISTENING */

  hear(player: Player, m: ClientMessage): void {
    const { id, room } = player;
    const mine = (match: string): Room | null => (room?.id === match ? room : null);
    switch (m.t) {
      case "hello": return;                               // once is enough
      case "ping": player.line?.send({ t: "pong" }); return;
      case "name": {
        // A name nobody should have to read is not theirs to take either.
        const ok = plainName(m.name) === m.name && this.people.rename(id, m.name);
        player.line?.send({ t: "named", asked: m.name, ok });
        if (ok) this.tellFriends(id);
        return;
      }
      case "names": if (player.line) this.names(player.line, m.names); return;
      case "away": room?.leave(room.seatFor(id)); return;
      case "back": room?.arrive(room.seatFor(id)); return;
      case "played": this.people.stats.count(m.mode); return;
      case "find": this.find(player, m.entry, m.ranked === true); return;
      case "cancel":
        this.unqueue(player);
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
        this.people.save({ id, ...fighter.person }, fighter.scores);
        player.line?.send({ t: "standings", standings: this.people.standings(m.board, m.period, id) });
        return;
      }
      case "ask": this.people.ask(id, m.to); this.sendCircles(id, m.to); return;
      case "answer-ask": this.people.answer(id, m.from, m.yes); this.sendCircles(id, m.from); return;
      case "unfriend": this.part(player, m.id); return;
      case "invite": this.invite(player, m.to, m.entry); return;
      case "join": this.join(player, m.party, m.entry); return;
      case "decline": this.decline(player, m.party); return;
      case "ready": this.setReady(player, m.entry, m.ready); return;
      case "leave": this.leaveParty(player); return;
      case "forget": this.erase(player); return;
    }
  }

  /** A match this player is not in: say how it ended if it did, or that it is gone. */
  private missing(player: Player, match: string): void {
    const over = player.unseen.find((o) => o.id === match);
    player.line?.send(over ? { t: "over", over } : { t: "gone", match });
  }

  /* -------------------------------------------------------------------- PAIRING */

  private ready(player: Player, entry: Entry): Ready | null {
    const fighter = readLoadout(entry.loadout, entry.species);
    if (!fighter) return null;
    // The name on the plate is the one that is theirs, whatever their phone says it is.
    fighter.person.name = this.people.get(player.id)?.name ?? fighter.person.name;
    return { fighter, entry };
  }

  private find(player: Player, entry: Entry, ranked: boolean): void {
    const ready = this.ready(player, entry);
    if (!ready || player.room) return;
    this.leaveParty(player);
    this.unqueue(player);
    this.queue.push({ ...ready, player, since: Date.now(), ranked });
    this.pair();
  }

  private unqueue(player: Player): void {
    const at = this.queue.findIndex((w) => w.player === player);
    if (at >= 0) this.queue.splice(at, 1);
  }

  /**
   * How far apart two people waiting are, as a share of how far they may be: past 1 they may not
   * meet. Ranked goes by points first, and lets the ratings be a little further apart for it.
   */
  private apart(one: Waiting, two: Waiting, waited: number): number {
    if (one.ranked !== two.ranked) return Infinity;
    const [low, high] = [one.fighter.power, two.fighter.power].sort((a, b) => a - b) as [number, number];
    const power = (1 - low / high) / (reachAfter(waited) + (one.ranked ? 0.1 : 0));
    if (!one.ranked || power > 1) return power;
    return Math.abs(one.fighter.points - two.fighter.points) / pointsAfter(waited);
  }

  /** Whoever has waited longest is served first, with the closest match in reach. */
  private pair(): void {
    const now = Date.now();
    for (let i = 0; i < this.queue.length; i++) {
      const one = this.queue[i] as Waiting;
      let best: Waiting | null = null, gap = 1;
      for (const two of this.queue.slice(i + 1)) {
        const apart = this.apart(one, two, now - one.since);
        if (apart <= gap) { best = two; gap = apart; }
      }
      if (!best) continue;
      this.unqueue(one.player);
      this.unqueue(best.player);
      this.open(one, best, null, one.ranked);
      i--;
    }
  }

  private open(one: Ready & { player: Player }, two: Ready & { player: Player }, party: Party | null = null, ranked = false): void {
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
      ...(ranked ? { points: who.fighter.points } : {}),
    });
    const chair = (me: typeof one, them: typeof one) => ({
      id: me.player.id, foe: foe(them), send: (m: ServerMessage) => me.player.line?.send(m),
    });
    const room = new Room(id, setup, { 1: chair(a, b), 2: chair(b, a) }, (done) => {
      this.rooms.delete(id);
      for (const { player } of [a, b]) {
        player.room = null;
        player.unseen = [...player.unseen, done.over as MatchOver].slice(-5);
        this.forget(player);
      }
      const { winner } = done.over as MatchOver;
      this.people.beat((winner === 1 ? a : b).player.id, (winner === 1 ? b : a).player.id);
      if (party) this.settle(party);
      for (const { player } of [a, b]) { this.sendCircle(player); this.tellFriends(player.id); }
    }, !!party, ranked);
    this.rooms.set(id, room);
    this.people.stats.count("together");
    for (const { player } of [a, b]) player.room = room;
    room.begin();
    for (const { player } of [a, b]) this.tellFriends(player.id);
    // Somebody whose phone vanished in the instant they were paired.
    for (const { player } of [a, b]) if (!player.line) room.leave(room.seatFor(player.id));
  }

  /* ---------------------------------------------------------------- MATCH ROOMS */

  private memberOf(party: Party, player: Player): Member | null {
    return party.host.player === player ? party.host : party.guest?.player === player ? party.guest : null;
  }

  /** Open a room and ask a friend in, or ask again from the room already open. */
  private invite(from: Player, to: string, entry: Entry): void {
    const mine = this.ready(from, entry);
    const them = this.players.get(to);
    if (!mine || from.room || !this.people.areFriends(from.id, to) || !them?.line) { this.sendParty(from); return; }
    const open = from.party;
    if (open?.host.player === from && open.asked === to) {
      if (!open.guest) { open.answer = "invited"; Object.assign(open.host, mine); }
    } else {
      this.leaveParty(from);
      const party: Party = {
        id: randomUUID(), host: { ...mine, player: from, ready: false }, asked: to, guest: null, answer: "invited", gone: new Map(),
      };
      this.parties.set(party.id, party);
      from.party = party;
    }
    this.unqueue(from);
    this.sendParty(from);
    this.sendCircle(them);
  }

  private join(player: Player, id: string, entry: Entry): void {
    const party = this.parties.get(id), mine = this.ready(player, entry);
    if (!party || party.asked !== player.id || party.answer !== "invited" || !mine || player.room) { this.sendParty(player); return; }
    this.leaveParty(player);
    this.unqueue(player);
    party.guest = { ...mine, player, ready: false };
    party.answer = "here";
    player.party = party;
    this.sendPartyTo(party);
    this.sendCircle(player);
  }

  private decline(player: Player, id: string): void {
    const party = this.parties.get(id);
    if (party?.asked === player.id && party.answer === "invited") {
      party.answer = "declined";
      this.sendPartyTo(party);
    }
    this.sendCircle(player);
  }

  /** What somebody is bringing. With both of them sure of it, the match begins. */
  private setReady(player: Player, entry: Entry, ready: boolean): void {
    const { party } = player, mine = this.ready(player, entry);
    const me = party && this.memberOf(party, player);
    if (!party || !me || !mine || player.room) return;
    Object.assign(me, mine, { ready });
    const { host, guest } = party;
    if (guest && host.ready && guest.ready && host.player.line && guest.player.line && !host.player.room && !guest.player.room) {
      host.ready = guest.ready = false;
      this.open(host, guest, party);
      return;
    }
    this.sendPartyTo(party);
  }

  /** Whoever opened a room takes it with them. A guest leaves it standing. */
  private leaveParty(player: Player): void {
    const { party } = player;
    if (!party) return;
    clearTimeout(party.gone.get(player));
    party.gone.delete(player);
    player.party = null;
    if (party.host.player === player) {
      this.parties.delete(party.id);
      for (const timer of party.gone.values()) clearTimeout(timer);
      const other = party.guest?.player;
      if (other) { other.party = null; this.sendParty(other); this.forget(other); }
      const asked = this.players.get(party.asked);
      if (asked) this.sendCircle(asked);
    } else {
      party.guest = null;
      party.answer = "left";
      party.host.ready = false;
      this.sendPartyTo(party);
    }
    this.sendParty(player);
    this.forget(player);
  }

  /** Somebody's line has dropped. It is often back in a moment, so the room waits one. */
  private quiet(party: Party, player: Player): void {
    const me = this.memberOf(party, player);
    if (me) me.ready = false;
    clearTimeout(party.gone.get(player));
    // During a match the match decides, and the room is still here afterwards.
    if (!player.room) party.gone.set(player, setTimeout(() => this.leaveParty(player), PARTY_GRACE_MS));
    this.sendPartyTo(party);
  }

  private back(party: Party, player: Player): void {
    clearTimeout(party.gone.get(player));
    party.gone.delete(player);
    this.sendPartyTo(party);
  }

  /** Their match is over. Whoever did not see the end of it has the usual moment to come back. */
  private settle(party: Party): void {
    for (const member of [party.host, party.guest]) if (member && !member.player.line) this.quiet(party, member.player);
    if (this.parties.has(party.id)) this.sendPartyTo(party);
  }

  private sendPartyTo(party: Party): void {
    this.sendParty(party.host.player);
    if (party.guest) this.sendParty(party.guest.player);
  }

  /** The room as this player sees it. */
  private sendParty(player: Player): void {
    if (!player.line) return;
    const { party } = player;
    if (!party) { player.line.send({ t: "party", party: null }); return; }
    const host = party.host.player === player;
    const me = host ? party.host : party.guest, them = host ? party.guest : party.host;
    const known = them ? null : this.people.get(party.asked);
    const friend = them
      ? { id: them.player.id, ...them.fighter.person, power: them.fighter.power, level: them.fighter.level, ready: them.ready }
      : known && { ...known, power: 0, level: 0, ready: false };
    if (!friend) return;
    // Somebody whose line has dropped is on their way back, or on their way out.
    const guest: Guest = them && !them.player.line ? "left" : host ? party.answer : "here";
    player.line.send({ t: "party", party: { id: party.id, host, ready: !!me?.ready, friend, guest } });
  }

  /** They are friends no longer, and no room is left standing between them. */
  private part(player: Player, id: string): void {
    this.people.unfriend(player.id, id);
    const { party } = player, them = this.players.get(id);
    if (party && (party.asked === id || party.host.player.id === id)) this.leaveParty(player);
    if (them?.party?.asked === player.id) this.leaveParty(them);
    this.sendCircles(player.id, id);
  }

  /** An account was deleted. The match being played is conceded, and nothing is kept. */
  private erase(player: Player): void {
    const friends = this.people.friendIds(player.id);
    this.leaveParty(player);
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
      friends: this.people.friendsOf(player.id).map((f) => ({ ...f, status: this.statusOf(f.id) })),
      asks: this.people.asksTo(player.id),
      asked: this.people.asksFrom(player.id),
      invites: [...this.parties.values()].filter((p) => p.asked === player.id && p.answer === "invited")
        .map((p) => ({ id: p.id, from: { id: p.host.player.id, ...p.host.fighter.person } })),
    };
    player.line.send({ t: "circle", circle });
  }

  private statusOf(id: string): Status {
    const player = this.players.get(id);
    return !player?.line ? "offline" : player.room ? "playing" : "online";
  }

  private sendCircles(...ids: string[]): void {
    for (const id of ids) {
      const player = this.players.get(id);
      if (player) this.sendCircle(player);
    }
  }

  /** Somebody came, went, or started or finished a match, which their friends can see. */
  private tellFriends(id: string): void {
    this.sendCircles(...this.people.friendIds(id));
  }

  /* --------------------------------------------------------------------- CLOSING */

  close(): void {
    clearInterval(this.pairing);
    for (const room of this.rooms.values()) room.stop();
    for (const party of this.parties.values()) for (const timer of party.gone.values()) clearTimeout(timer);
    this.people.close();
  }
}

export type { Player, Seat };
