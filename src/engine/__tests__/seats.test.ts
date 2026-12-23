/**
 * THE SAME MATCH FROM BOTH CHAIRS.
 *
 * This is what a match between two people stands on: each phone plays its own view of the
 * board, and only moves are exchanged. So whole matches of random legal moves are played
 * on both views at once, for every pair of colonies, and compared after every move.
 */
import { describe, expect, it } from "vitest";
import {
  NEUTRAL_MODS, SPECIES, START_SHAPES, applyMove, boardKey, openingBoard, otherPlayer,
  replayMatch, restore, seeded, snapshot, turnCoord, turnMove, turnSetup,
} from "../index";
import { anyMove } from "./helpers";
import type { MatchSetup, Move, PlayerMods, ShapeId, SpeciesId } from "../index";

const ALL = Object.keys(SPECIES) as SpeciesId[];
const SHAPES = Object.keys(START_SHAPES) as ShapeId[];

const strong = (rand: () => number): PlayerMods => ({
  ...NEUTRAL_MODS, royal: Math.floor(rand() * 11), brood: Math.floor(rand() * 11),
  soldierCaste: Math.floor(rand() * 11), gland: Math.floor(rand() * 11),
  cultivate: Math.floor(rand() * 11), researchLevel: Math.floor(rand() * 11),
  atkPct: rand() * 20, defPct: rand() * 20, boonPct: rand() * 100,
});

const setupFor = (seed: number): MatchSetup => {
  const rand = seeded(seed * 7919 + 13);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(rand() * from.length)] as T;
  return {
    rulesVersion: 2, map: "small", seed: seed * 104729,
    species: { you: ALL[seed % ALL.length] as SpeciesId, ai: ALL[Math.floor(seed / ALL.length) % ALL.length] as SpeciesId },
    shape: START_SHAPES[pick(SHAPES)], aiShape: START_SHAPES[pick(SHAPES)],
    mods: { you: strong(rand), ai: strong(rand) },
    first: rand() < 0.5 ? "you" : "ai",
  };
};

describe("two chairs, one match", () => {
  it("stays the same board after every move, for every pair of colonies", () => {
    let played = 0, finished = 0, casts = 0;
    for (let seed = 0; seed < 192; seed++) {
      const setup = setupFor(seed);
      const theirs = turnSetup(setup);
      const a = openingBoard(setup), b = openingBoard(theirs);
      const rand = seeded(seed + 1);
      const moves: Move[] = [];
      expect(boardKey(b), `seed ${seed}: the openings differ`).toBe(boardKey(a));
      for (let i = 0; i < 160 && !a.over; i++) {
        const move: Move = i % 3 === 2 ? { do: "end" } : anyMove(a, rand);
        const p = a.current;
        const before = boardKey(a);
        const first = applyMove(a, p, move, setup.mods);
        if (!first.ok) {
          expect(boardKey(a), `seed ${seed}: a refused ${JSON.stringify(move)} (${setup.species[p]}) changed the board`).toBe(before);
        }
        const second = applyMove(b, otherPlayer(p), turnMove(move, "small"), theirs.mods);
        expect(second.ok, `seed ${seed}, move ${i}: one chair refused ${JSON.stringify(move)}`).toBe(first.ok);
        if (!first.ok || !second.ok) continue;
        expect(second.events.map((e) => e.type)).toEqual(first.events.map((e) => e.type));
        expect(boardKey(b), `seed ${seed}, move ${i}: ${JSON.stringify(move)} split the boards`).toBe(boardKey(a));
        moves.push(move);
        played++;
        if (move.do === "ability") casts++;
      }
      if (a.over) { finished++; expect(b.winner).toBe(otherPlayer(a.winner!)); }
      // And a phone that lost its board can rebuild it from the moves alone.
      expect(boardKey(replayMatch({ setup: theirs, moves: moves.map((m) => turnMove(m, "small")) }).state))
        .toBe(boardKey(a));
    }
    // The comparison is only worth something if real matches were played.
    expect(played).toBeGreaterThan(15_000);
    expect(casts).toBeGreaterThan(500);
    expect(finished).toBeGreaterThan(10);
  }, 60_000);

  it("turns back to where it started", () => {
    const setup = setupFor(5);
    expect(turnCoord(turnCoord({ c: 2, r: 7 }, "small"), "small")).toEqual({ c: 2, r: 7 });
    expect(turnSetup(turnSetup(setup))).toEqual({ ...setup, host: "you" });
  });

  it("restores the second chair's board exactly", () => {
    const b = openingBoard(turnSetup(setupFor(9)));
    const before = boardKey(b);
    const snap = snapshot(b);
    applyMove(b, b.current, { do: "end" });
    expect(boardKey(b)).not.toBe(before);
    restore(b, snap);
    expect(boardKey(b)).toBe(before);
  });
});
