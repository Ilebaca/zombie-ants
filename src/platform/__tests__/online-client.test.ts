/** The line to the server, and one match seen from a phone, with a pretend server. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { START_SHAPES, NEUTRAL_MODS, applyMove, boardKey, openingBoard, turnMove, turnSetup } from "../../engine";
import type { GameState, MatchSetup, Move } from "../../engine";
import { OnlineClient } from "../online/client";
import type { Socket } from "../online/client";
import { LiveMatch } from "../online/live-match";
import { loadoutFrom } from "../online/loadout";
import type { ClientMessage, MatchStart, ServerMessage } from "../online/wire";
import { defaultProfile } from "../profile";

class Line implements Socket {
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  sent: ClientMessage[] = [];
  shut = false;
  send(text: string): void { this.sent.push(JSON.parse(text) as ClientMessage); }
  close(): void { this.shut = true; }
  say(m: ServerMessage): void { this.onmessage?.({ data: JSON.stringify(m) }); }
  welcome(): void { this.onopen?.(); this.say({ t: "welcome", id: "me" }); }
}

let lines: Line[] = [];
const now = (): Line => lines.at(-1) as Line;
const client = (url = "ws://x"): OnlineClient => new OnlineClient({
  url, me: () => ({ token: "t", species: "fire", loadout: loadoutFrom(defaultProfile(), "fire") }),
  open: () => { lines.push(new Line()); return now(); },
});
beforeEach(() => { vi.useFakeTimers(); lines = []; });
afterEach(() => { vi.useRealTimers(); });

describe("the line", () => {
  it("says hello, and is up once it is answered", async () => {
    const c = client();
    c.start();
    const ready = c.ready(1000);
    now().welcome();
    expect(now().sent[0]).toMatchObject({ t: "hello", token: "t" });
    expect(await ready).toBe(true);
    expect(c.id).toBe("me");
  });

  it("never tries in a build with no server, and says so at once", async () => {
    const c = client("");
    c.start();
    expect(await c.ready(60_000)).toBe(false);
    expect(lines).toHaveLength(0);
  });

  /** Drop the line and time how long it is before another is tried. */
  const retryAfter = (): number => {
    const before = lines.length;
    now().onclose?.();
    let ms = 0;
    while (lines.length === before && ms < 120_000) { vi.advanceTimersByTime(100); ms += 100; }
    return ms;
  };

  it("puts a dropped line back, waiting longer each time but never long in a match", () => {
    const c = client();
    c.start(); now().welcome();
    const waits = Array.from({ length: 10 }, retryAfter);
    expect(waits[0]).toBeLessThan(1200);
    expect(waits[9]).toBeGreaterThan(20_000);
    expect(Math.max(...waits)).toBeLessThan(40_000);
    c.urgent = true;
    expect(Math.max(...Array.from({ length: 10 }, retryAfter))).toBeLessThan(3400);
    now().welcome();
    expect(c.state).toBe("up");
  });

  it("notices a line that has gone quiet", () => {
    const c = client();
    c.start(); now().welcome();
    vi.advanceTimersByTime(8000);
    expect(now().sent.at(-1)).toEqual({ t: "ping" });
    now().say({ t: "pong" });
    vi.advanceTimersByTime(8000);
    expect(c.state).toBe("up");
    vi.advanceTimersByTime(8000);
    expect(c.state).toBe("off");
  });

  it("asks only now and then once it is told it is out of date", async () => {
    const c = client();
    c.start();
    now().onopen?.();
    now().say({ t: "turned-away", why: "outdated" });
    now().onclose?.();
    vi.advanceTimersByTime(30_000);
    expect(lines).toHaveLength(1);
    expect(await c.ready(1000)).toBe(false);
    for (let s = 0; s < 60 && lines.length < 2; s++) vi.advanceTimersByTime(1000);
    now().welcome();
    expect(await c.ready(1000), "still turned away by a server that has caught up").toBe(true);
  });

  it("does not fight another phone for the same colony", () => {
    const c = client();
    c.start(); now().welcome();
    now().say({ t: "turned-away", why: "elsewhere" });
    now().onclose?.();
    vi.advanceTimersByTime(600_000);
    expect(lines).toHaveLength(1);
  });
});

describe.each([1, 2] as const)("a match from seat %i", (seat) => {
  const setup: MatchSetup & { mods: NonNullable<MatchSetup["mods"]> } = {
    rulesVersion: 2, map: "small", seed: 4, first: seat === 1 ? "you" : "ai",
    species: { you: "fire", ai: "leafcutter" }, shape: START_SHAPES.wedge, aiShape: START_SHAPES.line,
    mods: { you: NEUTRAL_MODS, ai: NEUTRAL_MODS },
  };
  const mySetup = seat === 1 ? setup : turnSetup(setup);
  const mine = (m: Move): Move => (seat === 1 ? m : turnMove(m, "small"));
  const start = (moves: Move[]): MatchStart => ({
    id: "m", seat, setup, moves, friendly: false, left: 15_000, foeAway: null,
    foe: { id: "f", name: "Bo", colony: 1, species: "fire", power: 1, level: 0, look: null },
  });
  const END: Move = { do: "end" };

  function sitDown() {
    const c = client();
    c.start(); now().welcome();
    const live = new LiveMatch(c, start([]));
    const screen = { onBoard: vi.fn(), onOver: vi.fn(), onStatus: vi.fn() };
    let board: GameState = live.board;
    live.attach(screen);
    screen.onBoard.mockImplementation((s: GameState) => { board = s; });
    const server = openingBoard(setup), log: Move[] = [];
    /** The server plays a move and tells this phone. */
    const serve = (move: Move, spoil = false): void => {
      const by = server.current === "you" ? 1 : 2;
      if (!applyMove(server, server.current, move, setup.mods).ok) throw new Error("illegal");
      log.push(move);
      now().say({ t: "moved", match: "m", n: log.length - 1, by, move, key: spoil ? "other" : boardKey(server), left: 1 });
    };
    /** This phone plays one of its own. */
    const play = (move: Move): void => {
      const by = board.current;
      if (!applyMove(board, by, move, mySetup.mods).ok) throw new Error("illegal");
      live.land(move, board, by === "you");
    };
    return { live, screen, serve, play, log, server, get board() { return board; } };
  }
  const said = (t: string): ClientMessage[] => now().sent.filter((m) => m.t === t);
  /** A march for whoever holds this seat, in their own terms. */
  const march = (b: GameState): Move => {
    for (const row of b.grid) for (const t of row) for (const [dc, dr] of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) {
      const move: Move = { do: "move", from: { c: t.c, r: t.r }, to: { c: t.c + dc, r: t.r + dr } };
      if (t.owner === "you" && applyMove(structuredClone(b), "you", move, mySetup.mods).ok) return move;
    }
    throw new Error("nowhere to go");
  };

  it("sends its own moves in the server's terms and hears them back without a fuss", () => {
    const m = sitDown();
    expect(m.board.current).toBe("you");
    const move = march(m.board);
    m.play(move); m.play(END);
    expect(said("move")).toEqual([
      { t: "move", match: "m", n: 0, move: mine(move) }, { t: "move", match: "m", n: 1, move: END }]);
    m.serve(mine(move)); m.serve(END);
    expect(said("sync")).toEqual([]);
    expect(boardKey(m.board)).toBe(boardKey(m.server));
  });

  it("holds the opponent's moves until they are asked for, one at a time", async () => {
    const m = sitDown();
    const signal = new AbortController();
    m.play(END); m.serve(END);
    const waited = m.live.next(signal.signal);
    m.serve(END);
    expect(await waited).toEqual(END);
    m.play(END);
    expect(said("move"), "their move was sent back as ours").toHaveLength(1);
    m.play(END); m.serve(END); m.serve(END);
    expect(await m.live.next(signal.signal)).toEqual(END);
    const never = m.live.next(signal.signal);
    signal.abort();
    expect(await never).toBeNull();
  });

  it("asks where things stand when the boards differ, and takes the answer", () => {
    const m = sitDown();
    m.play(END); m.serve(END, true);
    expect(said("sync")).toHaveLength(1);
    now().say({ t: "resync", match: start(m.log) });
    expect(m.screen.onBoard).toHaveBeenCalledTimes(1);
    expect(boardKey(m.board)).toBe(boardKey(m.server));
  });

  it("asks again when the server ended a turn it was late with", () => {
    const m = sitDown();
    m.serve(END);
    expect(said("sync")).toHaveLength(1);
  });

  it("repeats what was lost with the line, and catches up on what was missed", () => {
    const m = sitDown();
    const move = march(m.board);
    now().onclose?.();
    expect(m.live.reconnecting).toBe(true);
    m.play(move); m.play(END);
    vi.advanceTimersByTime(3500);
    now().welcome();
    now().say({ t: "start", match: start([]) });
    expect(said("move")).toHaveLength(2);
    expect(m.screen.onBoard).not.toHaveBeenCalled();
    m.serve(mine(move)); m.serve(END);
    now().onclose?.();
    vi.advanceTimersByTime(3500);
    applyMove(m.server, m.server.current, END, setup.mods);
    now().welcome();
    now().say({ t: "start", match: start([...m.log, END]) });
    expect(m.board.current).toBe("you");
    expect(boardKey(m.board)).toBe(boardKey(m.server));
  });

  it("knows who won, who is missing and whether the match still exists", () => {
    const m = sitDown();
    now().say({ t: "foe", match: "m", away: 30_000 });
    expect(m.live.foeAwayUntil).toBe(Date.now() + 30_000);
    now().say({ t: "over", over: { id: "m", winner: seat, why: "left" } });
    expect(m.screen.onOver).toHaveBeenCalledWith({ won: true, why: "left" });
    now().say({ t: "gone", match: "m" });
    expect(m.live.gone).toBe(true);
    now().say({ t: "gone", match: "another" });
    m.live.dispose();
    now().say({ t: "over", over: { id: "m", winner: seat, why: "left" } });
    expect(m.screen.onOver).toHaveBeenCalledTimes(1);
  });

  it("gives up even if the line was down when it did", () => {
    const m = sitDown();
    now().onclose?.();
    m.live.resign();
    vi.advanceTimersByTime(3500);
    now().welcome();
    now().say({ t: "start", match: start([]) });
    expect(said("resign")).toHaveLength(1);
  });
});
