/**
 * WHAT TRAVELS BETWEEN A PHONE AND THE SERVER, and nothing else.
 *
 * Both ends import this file, so a message cannot mean two things. Only MOVES and the
 * opening cross the wire, never a board (engine/protocol.ts), and every coordinate is in
 * the first seat's terms (engine/seats.ts).
 *
 * `readClient` is the server's front door: everything a phone sends is a stranger's JSON
 * until it has been through there.
 */
import { MAPS, START_SHAPES, SPECIES } from "../../engine";
import type { Coord, GameOverReason, MatchSetup, Move, ShapeId, SpeciesId } from "../../engine";
import type { Loadout } from "./loadout";
import type { Friend, Person } from "../friends";
import type { Board, Period, RealStandings } from "../standings";

/** Bumped when a message changes shape. Either end refuses the other's old one. */
export const WIRE_VERSION = 2;

/** First seat or second. The first seat is "you" on the server's own board. */
export type Seat = 1 | 2;

/** What a player brings to a match: the colony, its formation, and what it has earned. */
export interface Entry {
  species: SpeciesId;
  shape: ShapeId;
  loadout: Loadout;
}

/** Who is across the board. Everything the versus card and the board draw. */
export interface Foe extends Person {
  power: number;
  level: number;
  /** What their colony is wearing (engine/skins.ts), or null for the look it was born in. */
  look: string | null;
  /** Their ranked points. */
  points?: number;
}

/** Everything needed to open a match, or to walk back into one. */
export interface MatchStart {
  id: string;
  seat: Seat;
  setup: MatchSetup;
  foe: Foe;
  moves: Move[];
  /** Milliseconds left on the turn being played. */
  left: number;
  /** Between friends who set it up themselves (`Party`): nothing is won or lost but the match. */
  friendly: boolean;
  /** Played for ranked points. */
  ranked?: boolean;
  /** Milliseconds before a missing opponent forfeits, or null while they are here. */
  foeAway: number | null;
}

/** How a match between two people ended. */
export type Ending = GameOverReason;

export interface MatchOver {
  id: string;
  winner: Seat;
  why: Ending;
}

/** Somebody has a room open and has asked this player into it. The id is the room's. */
export interface Invite { id: string; from: Person }

/** What the friend across the room is doing about it. */
export type Guest = "invited" | "declined" | "left" | "here";

/** Somebody in a room: who they are, what they are bringing, and whether they are ready. */
export interface Partner extends Person {
  power: number;
  level: number;
  ready: boolean;
}

/**
 * A ROOM TWO FRIENDS MEET IN before a match, and come back to after it. Each picks an ant and a
 * formation, each says when they are ready, and the match starts when both have.
 */
export interface Party {
  id: string;
  /** Whether this player opened it. */
  host: boolean;
  ready: boolean;
  friend: Partner;
  guest: Guest;
}

/** The people this player knows, as the server holds them. */
export interface Circle {
  friends: Friend[];
  /** Asked to be this player's friend, and waiting for an answer. */
  asks: Person[];
  /** This player asked them. */
  asked: Person[];
  invites: Invite[];
}

export type TurnedAway =
  /** Different rules on the two ends: the phone needs an update. */
  | "outdated"
  /** The same account opened somewhere else. */
  | "elsewhere"
  | "busy"
  | "bad-message";

/** What the game is running on, and what is played. Both are only ever counted. */
const DEVICES = ["web", "android", "ios"] as const;
export type Device = (typeof DEVICES)[number];
const MODES = ["board", "weekend", "practice", "infinite", "ranked"] as const;
export type Mode = (typeof MODES)[number];

export type ClientMessage =
  | { t: "hello"; wire: number; rules: string; token: string; loadout: Loadout; species: SpeciesId; device?: Device }
  | { t: "ping" }
  /** Be called this from now on, if nobody else is. */
  | { t: "name"; name: string }
  /** Which of these belong to somebody. The one thing that may be asked before saying hello. */
  | { t: "names"; names: string[] }
  /** The app went off screen, or came back to it. */
  | { t: "away" } | { t: "back" }
  /** A match or a run began on this phone. */
  | { t: "played"; mode: Mode }
  /** `ranked` is a queue of its own, where people are put together by their points. */
  | { t: "find"; entry: Entry; ranked?: boolean } | { t: "cancel" }
  /** The `n`th move of the match, counting from zero. */
  | { t: "move"; match: string; n: number; move: Move }
  | { t: "sync"; match: string }
  | { t: "resign"; match: string }
  /** The result has been banked, so the server can stop offering it. */
  | { t: "seen"; match: string }
  | { t: "people"; q: string }
  /** Who is on a leaderboard, asked with the numbers this player is on it with. */
  | { t: "standings"; board: Board; period: Period; species: SpeciesId; loadout: Loadout }
  | { t: "ask"; to: string } | { t: "answer-ask"; from: string; yes: boolean } | { t: "unfriend"; id: string }
  /** Open a room for a friend, or ask them into the one that is open again. */
  | { t: "invite"; to: string; entry: Entry }
  | { t: "join"; party: string; entry: Entry } | { t: "decline"; party: string }
  /** What this player is bringing, and whether that is final. */
  | { t: "ready"; entry: Entry; ready: boolean }
  | { t: "leave" }
  /** Delete everything the server holds about this player. */
  | { t: "forget" };

export type ServerMessage =
  /** The name is the one this player HAS, which is not always the one their phone said. */
  | { t: "welcome"; id: string; name?: string; ranked?: true }
  | { t: "named"; asked: string; ok: boolean }
  | { t: "names"; names: string[]; taken: string[] }
  | { t: "turned-away"; why: TurnedAway }
  | { t: "pong" }
  | { t: "start"; match: MatchStart }
  /** Nobody was found in time, and nobody will be: the search is off. */
  | { t: "cancelled" }
  | { t: "moved"; match: string; n: number; by: Seat; move: Move; key: string; left: number }
  /** The phone's board has drifted, or its move was not legal: start again from this. */
  | { t: "resync"; match: MatchStart }
  | { t: "foe"; match: string; away: number | null }
  | { t: "over"; over: MatchOver }
  /** No such match: the server restarted under it. */
  | { t: "gone"; match: string }
  | { t: "people"; q: string; found: Person[] }
  | { t: "standings"; standings: RealStandings }
  | { t: "circle"; circle: Circle }
  /** The room this player is in, or null when it has closed or never opened. */
  | { t: "party"; party: Party | null };

/* ------------------------------------------------------------- READING A STRANGER */

/** The longest message a phone has any reason to send. */
export const MAX_MESSAGE = 16_384;
/** The most names one question may be about. */
export const NAMES_MAX = 20;

type Raw = Record<string, unknown>;
const isObject = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 1e6;

const readCoord = (v: unknown): Coord | null => {
  if (!isObject(v)) return null;
  const size = MAPS.small.size;
  const on = (n: unknown): n is number => isCount(n) && n < size;
  return on(v.c) && on(v.r) ? { c: v.c, r: v.r } : null;
};

export function readMove(v: unknown): Move | null {
  if (!isObject(v)) return null;
  if (v.do === "end") return { do: "end" };
  if (v.do === "ability") {
    if (v.at === undefined) return { do: "ability" };
    const at = readCoord(v.at);
    return at && { do: "ability", at };
  }
  const to = readCoord(v.to);
  if (!to) return null;
  if (v.do === "rally") return { do: "rally", to };
  if (v.do !== "move" && v.do !== "travel") return null;
  const from = readCoord(v.from);
  return from && { do: v.do, from, to };
}

const isSpecies = (v: unknown): v is SpeciesId => typeof v === "string" && Object.hasOwn(SPECIES, v);

/** The loadout stays a stranger's until `readLoadout` has been over it (loadout.ts). */
function readEntry(v: unknown): Entry | null {
  if (!isObject(v) || !isSpecies(v.species) || !isObject(v.loadout)) return null;
  if (typeof v.shape !== "string" || !Object.hasOwn(START_SHAPES, v.shape)) return null;
  return { species: v.species, shape: v.shape as ShapeId, loadout: v.loadout as unknown as Loadout };
}

/** One message from a phone, or null if it is not one. Nothing extra survives the trip. */
export function readClient(text: string): ClientMessage | null {
  if (text.length > MAX_MESSAGE) return null;
  let m: unknown;
  try { m = JSON.parse(text); } catch { return null; }
  if (!isObject(m)) return null;

  const match = isText(m.match, 40) ? m.match : null;
  switch (m.t) {
    case "ping": case "away": case "back": case "cancel": case "leave": case "forget": return { t: m.t };
    case "hello":
      return isCount(m.wire) && isText(m.rules, 40) && isText(m.token, 80) && isObject(m.loadout) && isSpecies(m.species)
        ? { t: "hello", wire: m.wire, rules: m.rules, token: m.token, species: m.species,
          loadout: m.loadout as unknown as Loadout, device: DEVICES.find((d) => d === m.device) ?? "web" }
        : null;
    case "name": return isText(m.name, 40) ? { t: "name", name: m.name } : null;
    case "names":
      return Array.isArray(m.names) && m.names.length <= NAMES_MAX && m.names.every((n) => isText(n, 40))
        ? { t: "names", names: m.names as string[] } : null;
    case "played": {
      const mode = MODES.find((one) => one === m.mode);
      return mode ? { t: "played", mode } : null;
    }
    case "find": {
      const entry = readEntry(m.entry);
      return entry && { t: "find", entry, ranked: m.ranked === true };
    }
    case "move": {
      const move = readMove(m.move);
      return match && move && isCount(m.n) ? { t: "move", match, n: m.n, move } : null;
    }
    case "sync": case "resign": case "seen": return match === null ? null : { t: m.t, match };
    case "people": return typeof m.q === "string" ? { t: "people", q: m.q.slice(0, 18) } : null;
    case "standings":
      return (m.board === "colony" || m.board === "climb" || m.board === "ranked") && (m.period === "all" || m.period === "week") && isSpecies(m.species) && isObject(m.loadout)
        ? { t: "standings", board: m.board, period: m.period, species: m.species, loadout: m.loadout as unknown as Loadout } : null;
    case "ask": return isText(m.to, 40) ? { t: "ask", to: m.to } : null;
    case "answer-ask":
      return isText(m.from, 40) && typeof m.yes === "boolean" ? { t: "answer-ask", from: m.from, yes: m.yes } : null;
    case "unfriend": return isText(m.id, 40) ? { t: "unfriend", id: m.id } : null;
    case "invite": {
      const entry = readEntry(m.entry);
      return entry && isText(m.to, 40) ? { t: "invite", to: m.to, entry } : null;
    }
    case "join": {
      const entry = readEntry(m.entry);
      return entry && isText(m.party, 40) ? { t: "join", party: m.party, entry } : null;
    }
    case "decline": return isText(m.party, 40) ? { t: "decline", party: m.party } : null;
    case "ready": {
      const entry = readEntry(m.entry);
      return entry && typeof m.ready === "boolean" ? { t: "ready", entry, ready: m.ready } : null;
    }
    default: return null;
  }
}
