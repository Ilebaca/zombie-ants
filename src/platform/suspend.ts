/**
 * THE MATCH THAT WAS INTERRUPTED.
 *
 * A phone call, a low battery, a swipe away from the app — and twenty minutes of play was
 * gone, with the colony unpaid for it. That was the single worst thing the game could do
 * to somebody, and it was doing it silently: nothing anywhere kept a match that had not
 * finished.
 *
 * IT IS NEARLY FREE, AND ONLY BECAUSE THE ENGINE IS PURE AND SEEDED (PROJECT_GUIDE.md §4.1). A
 * match in progress is the same twenty bytes a finished one is remembered as: the SETUP
 * and the MOVES so far (engine/protocol.ts). `resume()` hands them to `replayMatch` and
 * gets the exact board back — no board is ever stored, so nothing here can go stale
 * against a balance change, and a saved match is a saved match on any device.
 *
 * WHAT ELSE IT HAS TO CARRY is the small amount that is NOT in the engine, because it is a
 * fact about the SCREEN rather than about the game: the wall clock the result card
 * reports, how many queens have fallen (the surge lapses, so the board can no longer say),
 * who is across the board, and which challenge is being attempted. Every one of those is
 * something the match would have counted as it ran and cannot recount from the position.
 *
 * IT SITS BESIDE THE SAVE, NEVER INSIDE IT. A record runs to hundreds of moves, and the
 * backup code is a string a person copies into a message — that is exactly why the history
 * records were taken out of it (platform/backup.ts). Its key is the profile's key with a
 * suffix, so each account suspends its own match and two colonies on one phone can never
 * resume into each other.
 */
import type { Difficulty, MatchRecord, MatchSetup, Move, SpeciesId } from "../engine";
import { DIFFICULTIES, replayMatch } from "../engine";
import type { GameState } from "../engine";
import type { KeyValueStore } from "./storage";

/** Saved matches use the shared difficulty identifiers. */
export type SuspendDifficulty = Difficulty;

/** Who was across the board. Absent for a match with nobody found. */
export interface SuspendFoe {
  name: string;
  species: SpeciesId;
  colony: number;
  human: boolean;
  /** Identity portrait, retained independently from their fielded species. */
  avatar?: string | null;
  /** The skin their colony was wearing. */
  look?: string | null;
}

/** A match that was left unfinished, as data. */
export interface Suspended {
  setup: MatchSetup;
  moves: Move[];
  /** Wall time already played, in milliseconds. The clock carries on from here. */
  playedMs: number;
  /** Hive queens the player has taken. Counted as it happened; the board forgets. */
  queens: number;
  difficulty: SuspendDifficulty;
  foe?: SuspendFoe;
  /**
   * Which turn it was left on, read off the live board rather than counted from the moves.
   *
   * The home screen offers a waiting match without rebuilding it (`peek`), so there is no
   * board there to ask — and deriving it from the record would be this file keeping its own
   * copy of a rule the engine owns (a round is one hand-over each, and the counter moves
   * when the PLAYER's turn begins). Two answers to "which turn is it" is one too many.
   */
  turn: number;
  /**
   * The server's name for it, when it was against a person. Such a match is not resumed
   * from here: the server says whether it is still on, and how it ended if it is not. What
   * this holds is what that needs, for a result nobody was there to see.
   */
  live?: string;
  /** It was between friends, and pays nobody. */
  friendly?: boolean;
  /** It was for ranked points, against somebody on this many. */
  ranked?: { theirs: number | null };
  /** When it was put down. Rewritten after every move, so it is the last move's time. */
  at: number;
  /**
   * WHEN THE PLAYER WENT AWAY, and the whole disconnect rule turns on it.
   *
   * Stamped when the app goes off screen with a match live, and ABSENT the rest of the
   * time because every move rewrites the record without it — so "is there a leave stamp
   * on this" is also "did they leave rather than play on", with nothing to clear.
   *
   * A record with no stamp cannot be judged: the app was killed without the browser
   * reporting it, or it was written by the build before this rule, where leaving a match
   * cost nothing. Those are DROPPED rather than forfeited — a colony must never shrink
   * for a rule that did not exist when the match was put down.
   */
  leftAt?: number;
}

/**
 * HOW LONG A MATCH WAITS FOR SOMEBODY WHO HAS LEFT IT.
 *
 * Thirty seconds, asked for directly. Long enough to take a call, read a message or have
 * the OS kill the app and get back into it; short enough that the person across the board
 * is not sitting there. It is the number this whole feature is, so it is one constant.
 */
export const DISCONNECT_MS = 30_000;

/** What should happen to the match that is waiting. */
export type MatchStanding =
  /** Nothing waiting at all. */
  | { kind: "none" }
  /** A record that cannot be judged. The caller drops it; the player owes nothing. */
  | { kind: "stale" }
  /** They are back inside the window: put them straight back on the board. */
  | { kind: "live"; left: number }
  /** They did not come back: the match is forfeited to the enemy. */
  | { kind: "lost"; left: number };

/** A suspended match, rebuilt: the board it left off on, plus what the screen must know. */
export interface Resumed extends Suspended {
  state: GameState;
}

/** The key a suspension sits at, given the save it belongs to. */
export function suspendKey(profileKey: string): string {
  return `${profileKey}.match`;
}

/** Where a match against a PERSON is held, beside the one against the AI. */
export const liveKey = (profileKey: string): string => `${profileKey}.online`;

export class SuspendStore {
  private readonly key: string;

  constructor(private store: KeyValueStore, profileKey: string) {
    this.key = suspendKey(profileKey);
  }

  /**
   * The match that is waiting, REBUILT — or null.
   *
   * The replay is the validation, and there is no cheaper one: a record that will not
   * replay cannot be resumed onto anything, so it is dropped rather than half-applied.
   * Playing on from a board the match never actually reached is worse than losing it,
   * because the player cannot tell that is what happened. This is the same rule the
   * history replay follows when a move is refused (platform/history.ts): stop, do not
   * skip. Here there is nothing to show, so it stops by giving nothing back.
   */
  resume(): Resumed | null {
    const saved = this.read();
    if (!saved) return null;
    const record: MatchRecord = { setup: saved.setup, moves: saved.moves };
    let replay;
    try {
      replay = replayMatch(record);
    } catch {
      this.clear();
      return null;
    }
    // A finished match is not a suspended one: it was settled when it ended, and offering
    // it again would pay for it twice.
    if (replay.refused !== null || replay.state.over) {
      this.clear();
      return null;
    }
    if (replay.state.rulesVersion === 1) {
      const setup: MatchSetup = {...saved.setup, ruleChanges:[...(Array.isArray(saved.setup.ruleChanges) ? saved.setup.ruleChanges : []),
        {after:saved.moves.length,rulesVersion:2}]};
      replay.state.rulesVersion = 2;
      this.save({...saved,setup});
      return {...saved,setup,state:replay.state};
    }
    return { ...saved, state: replay.state };
  }

  /** What is waiting, WITHOUT rebuilding it. */
  peek(): Suspended | null {
    return this.read();
  }

  /**
   * THE PLAYER HAS GONE OFF SCREEN WITH A MATCH LIVE. Start the clock.
   *
   * Only the stamp is written, onto the record the last move left — the moves, the clock
   * and everything else are already there and must not be re-derived here. Leaving twice
   * without playing in between keeps the FIRST stamp, or backgrounding an app the OS is
   * waking and sleeping would hold the window open for ever.
   */
  leave(now = Date.now()): void {
    const held = this.read();
    if (!held || held.leftAt) return;
    this.save({ ...held, leftAt: now });
  }

  /**
   * THE PLAYER IS BACK. Stop the clock.
   *
   * Explicit, because the stamp CANNOT be cleared by playing on: a backgrounded app is
   * still running, so the opponent takes its turn while nobody is watching and the
   * per-move save would wipe the stamp the player is being timed against. The match
   * would then never be forfeited however long they stayed away — the feature quietly
   * doing nothing, which is the worst way for it to fail.
   */
  arrive(): void {
    const held = this.read();
    if (!held?.leftAt) return;
    const { leftAt: _gone, ...rest } = held;
    // STRAIGHT TO THE STORE, not through `save`: that one carries an existing stamp
    // FORWARD, which is exactly what this is trying to remove. Written the other way the
    // clock could never be stopped and every resumed match stayed disconnected.
    this.write(rest);
  }

  /**
   * WHAT TO DO WITH THE MATCH THAT IS WAITING — the one answer, so the boot path and the
   * come-back-to-the-tab path cannot disagree about whether a match is still alive.
   *
   * It reads the record only: no replay, because this is asked on every return to the
   * app and rebuilding a board to find out whether to rebuild it is work for nothing.
   * Whether the record will actually replay is `resume`'s business, and it drops one
   * that will not.
   */
  standing(now = Date.now()): MatchStanding {
    const held = this.read();
    if (!held) return { kind: "none" };
    // No stamp: killed without the browser saying so, or written before this rule
    // existed. Not judged, and not kept either — there is no way back into it now.
    //
    // IT IS REPORTED RATHER THAN CLEARED HERE, because this is a QUESTION and a question
    // that quietly deletes the thing it was asked about is one nobody can ask twice. It
    // was written the other way and the first test of it failed: asking "is anything
    // waiting" before going off screen threw the match away.
    if (!held.leftAt) return { kind: "stale" };
    // A stamp in the FUTURE is a device clock that moved backwards, which must read as
    // "they are here" rather than as a match lost to a timezone (platform/granary.ts
    // settles the same two readings the same way).
    const since = Math.max(0, now - held.leftAt);
    return since <= DISCONNECT_MS
      ? { kind: "live", left: DISCONNECT_MS - since }
      : { kind: "lost", left: 0 };
  }

  /**
   * Put the match down. One at a time, by design: a second suspension would be a list, and
   * a list of half-played matches is a screen this game does not have.
   */
  save(match: Suspended): void {
    // AND A SAVE KEEPS THE LEAVE STAMP. Every move rewrites this record, including the
    // opponent's — and a backgrounded app goes on taking turns, so a save that dropped
    // the stamp would be the away clock being reset by the very absence it is timing.
    // `arrive()` is the one thing that clears it.
    const held = !match.leftAt ? this.read() : null;
    this.write(held?.leftAt ? { ...match, leftAt: held.leftAt } : match);
  }

  /** The actual write. The one place the record's shape is spelled out. */
  private write(match: Suspended): void {
    try {
      this.store.set(this.key, JSON.stringify({...match,setup:{...match.setup,rulesVersion:match.setup.rulesVersion ?? 2}}));
    } catch {
      // A quota error must never take the match down with it — the player is mid-turn.
    }
  }

  clear(): void {
    this.store.remove(this.key);
  }

  private read(): Suspended | null {
    const raw = this.store.get(this.key);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as Partial<Suspended> | null;
      if (!parsed || typeof parsed !== "object") return null;
      if (!parsed.setup || !Array.isArray(parsed.moves)) return null;
      return {
        setup: {...parsed.setup, rulesVersion:parsed.setup.rulesVersion ?? 1},
        moves: parsed.moves,
        playedMs: Number(parsed.playedMs) || 0,
        queens: Number(parsed.queens) || 0,
        difficulty: DIFFICULTIES.includes(parsed.difficulty as SuspendDifficulty)
          ? parsed.difficulty as SuspendDifficulty
          : "normal",
        ...(parsed.foe ? { foe: parsed.foe } : {}),
        ...(typeof parsed.live === "string" ? { live: parsed.live } : {}),
        ...(parsed.friendly === true ? { friendly: true } : {}),
        ...(parsed.ranked ? { ranked: { theirs: Number.isFinite(parsed.ranked.theirs) ? parsed.ranked.theirs : null } } : {}),
        turn: Number(parsed.turn) || 1,
        at: Number(parsed.at) || 0,
        ...(Number(parsed.leftAt) ? { leftAt: Number(parsed.leftAt) } : {}),
      };
    } catch {
      // A save outlives the code that wrote it, so a record from a build that spelled this
      // differently is refused rather than trusted (PROJECT_GUIDE.md §12).
      return null;
    }
  }
}


