/** One match, with a test in both chairs. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NEUTRAL_MODS, START_SHAPES, boardKey, seeded } from "../../src/engine";
import type { Move } from "../../src/engine";
import type { Foe, Seat } from "../../src/platform/online/wire";
import { DISCONNECT_MS } from "../../src/platform/suspend";
import { CARD_MS, OPENING_MS, Room, SLACK_MS, TURN_MS } from "../room";
import { Phone } from "./players";

const foe = (name: string): Foe =>
  ({ id: name, name, colony: 100, species: "fire", power: 1, level: 0, look: null });

function sitDown(seed = 7, first: "you" | "ai" = "you") {
  const one = new Phone(), two = new Phone();
  const onOver = vi.fn();
  const room = new Room("m1", {
    rulesVersion: 2, map: "small", seed, first, species: { you: "fire", ai: "leafcutter" },
    shape: START_SHAPES.wedge, aiShape: START_SHAPES.wedge, mods: { you: NEUTRAL_MODS, ai: NEUTRAL_MODS },
  }, {
    1: { id: "a", foe: foe("b"), send: one.send }, 2: { id: "b", foe: foe("a"), send: two.send },
  }, onOver);
  room.begin();
  const phones = { 1: one, 2: two } as const;
  /** Whoever is to play takes a turn. */
  const turn = (rand: () => number): void => {
    const seat: Seat = room.state.current === "you" ? 1 : 2;
    for (const m of phones[seat].turn(rand)) if (m.t === "move" && !room.over) room.play(seat, m.n, m.move);
  };
  return { room, one, two, turn, onOver };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("playing", () => {
  it("plays whole matches with both phones on the same board throughout", () => {
    let finished = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const { room, one, two, turn, onOver } = sitDown(seed);
      const rand = seeded(seed);
      for (let i = 0; i < 400 && !room.over; i++) turn(rand);
      expect(one.drifted + two.drifted).toBe(0);
      expect(boardKey(one.board!)).toBe(boardKey(room.state));
      expect(boardKey(two.board!)).toBe(boardKey(room.state));
      if (!room.over) { room.stop(); continue; }
      finished++;
      expect(onOver).toHaveBeenCalledTimes(1);
      expect(one.last("over")).toEqual(two.last("over"));
      expect(room.over.winner).toBe(room.state.winner === "you" ? 1 : 2);
      expect(vi.getTimerCount(), "a timer outlived the match").toBe(0);
    }
    expect(finished).toBeGreaterThan(5);
  });

  it("refuses a move out of turn, an impossible one and a second one, and says where things stand", () => {
    const { room, one, two } = sitDown();
    room.play(2, 0, { do: "end" });
    expect(two.last("resync")?.match.moves).toEqual([]);
    room.play(1, 0, { do: "move", from: { c: 0, r: 0 }, to: { c: 9, r: 9 } });
    expect(one.last("resync")).toBeDefined();
    expect(room.moves).toEqual([]);

    // Marching is the whole turn: a phone that goes on marching is not a phone.
    const march = one.turn(() => 0.5).find((m) => m.t === "move" && m.move.do !== "ability");
    if (march?.t !== "move") throw new Error("nothing to march");
    room.play(1, 0, march.move);
    expect(room.moves).toHaveLength(1);
    const again = one.turn(() => 0.5)[0];
    if (again?.t !== "move") throw new Error("nothing to march");
    expect(again.move.do).not.toBe("end");
    room.play(1, 1, again.move);
    expect(room.moves).toHaveLength(1);
    room.play(1, 1, { do: "end" });
    expect(room.moves).toHaveLength(2);
  });

  it("takes a move sent twice once", () => {
    const { room, one, two } = sitDown();
    room.play(1, 0, { do: "end" });
    room.play(1, 0, { do: "end" });
    expect(room.moves).toHaveLength(1);
    expect(one.last("resync")).toBeUndefined();
    expect(two.heard.filter((m) => m.t === "moved")).toHaveLength(1);
  });

  it("lets a player give up on either turn", () => {
    const { room } = sitDown();
    room.resign(2);
    expect(room.over).toEqual({ id: "m1", winner: 1, why: "surrender" });
  });
});

describe("the clock", () => {
  const all = TURN_MS + SLACK_MS;

  it("passes the turn of somebody who has stopped answering", () => {
    const { room, two } = sitDown();
    vi.advanceTimersByTime(OPENING_MS + all - 1);
    expect(room.moves).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(room.moves).toEqual([{ do: "end" }]);
    expect(two.myTurn).toBe(true);
    expect(two.last("moved")?.left).toBe(TURN_MS);
  });

  it("gives the match away after three turns nobody took", () => {
    const { room } = sitDown();
    const both: Move = { do: "end" };
    vi.advanceTimersByTime(OPENING_MS + all);
    for (let i = 0; i < 2; i++) { room.play(2, room.moves.length, both); vi.advanceTimersByTime(all); }
    expect(room.over).toEqual({ id: "m1", winner: 2, why: "idle" });
  });

  it("counts a turn the phone ran out by itself, and not one that was passed", () => {
    const timed = sitDown().room;
    for (let i = 0; i < 5 && !timed.over; i++) {
      if (i % 2 === 0) vi.advanceTimersByTime(TURN_MS + (i ? 0 : OPENING_MS));
      timed.play(i % 2 ? 2 : 1, timed.moves.length, { do: "end" });
    }
    expect(timed.over?.why).toBe("idle");

    const passed = sitDown().room;
    for (let i = 0; i < 12; i++) passed.play(i % 2 ? 2 : 1, i, { do: "end" });
    expect(passed.over).toBeNull();
  });

  it("holds still for an ability card, and only by the length of one", () => {
    const { room, one } = sitDown();
    room.play(1, 0, { do: "end" });
    room.play(2, 1, { do: "end" });
    vi.advanceTimersByTime(5000);
    room.play(1, 2, { do: "ability" });
    expect(one.last("moved")).toMatchObject({ n: 2, left: TURN_MS - 5000 + CARD_MS });
    vi.advanceTimersByTime(all - 5000 + CARD_MS - 1);
    expect(room.moves).toHaveLength(3);
    vi.advanceTimersByTime(1);
    expect(room.moves).toHaveLength(4);
  });
});

describe("leaving", () => {
  it("waits thirty seconds, tells the other player, and then the match is theirs", () => {
    const { room, one, two } = sitDown();
    room.leave(2);
    expect(one.last("foe")).toEqual({ t: "foe", match: "m1", away: DISCONNECT_MS });
    expect(two.last("foe")).toBeUndefined();
    vi.advanceTimersByTime(DISCONNECT_MS);
    expect(room.over).toEqual({ id: "m1", winner: 1, why: "left" });
  });

  it("forgives somebody who comes back, and shows them the board as it is now", () => {
    const { room, one } = sitDown();
    room.leave(2);
    room.leave(2);
    room.play(1, 0, { do: "end" });
    vi.advanceTimersByTime(DISCONNECT_MS - 1);
    expect(room.over).toBeNull();
    expect(room.view(1).foeAway).toBe(1);
    room.arrive(2);
    expect(one.last("foe")).toMatchObject({ away: null });
    vi.advanceTimersByTime(20_000);
    expect(room.over).toBeNull();
    expect(room.view(2).moves.length).toBeGreaterThan(0);
  });
});
