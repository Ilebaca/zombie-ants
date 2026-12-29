/** Infinite's rules (engine/infinite.ts): the board it makes, what a turn costs, and what ends it. */
import { describe, expect, it } from "vitest";
import {
  CHAMBER_MAX, CLIMB_ABILITY, INFINITE, NEUTRAL_MODS, SPECIES, canBeat, canClimb, climb, climbMoves, climbReady, climbScore,
  climbSeconds, climbTile, copyClimb, grow, hostile, idle, startClimb, useClimbAbility,
} from "..";
import type { ClimbEvent, ClimbKind, ClimbState, SpeciesId } from "..";

const W = INFINITE.width;
const begin = (species: SpeciesId = "fire", seed = 3): ClimbState => startClimb(species, NEUTRAL_MODS, seed);
/** A run on bare ground, for one thing at a time to be put on. */
const bare = (species: SpeciesId = "fire"): ClimbState => {
  const s = begin(species);
  for (const row of s.rows.values()) for (const t of row) Object.assign(t, { kind: "open", troops: 0, gain: 0 });
  s.cooldown = 0;
  return s;
};
const put = (s: ClimbState, c: number, r: number, kind: ClimbKind, troops = 0, gain = 0): void => {
  Object.assign(climbTile(s, { c, r })!, { kind, troops, gain });
};
const types = (events: readonly { type: string }[] | null): string[] => (events ?? []).map((e) => e.type);

describe("the board", () => {
  it("is the same run from the same seed, and another one from another", () => {
    const rows = (seed: number): string => { const s = begin("fire", seed); grow(s, 300); return JSON.stringify([...s.rows]); };
    expect(rows(8)).toBe(rows(8));
    expect(rows(8)).not.toBe(rows(9));
  });

  it("always has a way up, straight ahead or one tile to the side, from everywhere", () => {
    for (let seed = 1; seed <= 25; seed++) {
      const s = begin("fire", seed);
      grow(s, 500);
      const open = (c: number, r: number): boolean => (climbTile(s, { c, r })?.kind ?? "rock") !== "rock";
      for (let r = 0; r < 500; r++) {
        for (let c = 0; c < W; c++) {
          if (!open(c, r)) continue;
          const up = [c, c - 1, c + 1].some((at) => open(at, r) && open(at, r + 1));
          expect(up, `seed ${seed}, row ${r}, column ${c}`).toBe(true);
        }
      }
    }
  });

  it("puts a queen in the way every dozen rows or so, with a way round her", () => {
    const s = begin("fire", 4);
    grow(s, 600);
    const queens = [...s.rows].filter(([, row]) => row.some((t) => t.kind === "queen")).map(([r]) => r);
    expect(queens.length).toBeGreaterThan(35);
    for (const [i, r] of queens.entries()) {
      if (i) expect(r - queens[i - 1]!).toBeLessThanOrEqual(16);
      const row = s.rows.get(r)!, queen = row.find((t) => t.kind === "queen")!;
      expect(Math.min(...row.filter((t) => t.kind !== "rock").map((t) => t.troops))).toBeLessThan(queen.troops / 3);
    }
  });

  it("never lays a bad surprise anywhere else than in plain sight, and none at the very start", () => {
    const s = begin("fire", 6);
    grow(s, 400);
    const kinds = new Set([...s.rows].flatMap(([, row]) => row.map((t) => t.kind)));
    for (const k of ["storm", "quake", "cool", "double", "food", "nest", "guard"] as const) expect(kinds.has(k), k).toBe(true);
    for (let r = 0; r <= 8; r++) expect(s.rows.get(r)!.some((t) => t.kind === "storm" || t.kind === "quake")).toBe(false);
  });

  it("makes everything bigger the higher it goes, and enemies faster than food", () => {
    const s = begin("fire", 5);
    grow(s, 420);
    const mean = (from: number, kind: ClimbKind, of: "troops" | "gain"): number => {
      const list = [...s.rows].filter(([r]) => r >= from && r < from + 100).flatMap(([, row]) => row).filter((t) => t.kind === kind);
      return list.reduce((n, t) => n + t[of], 0) / list.length;
    };
    const foes = mean(300, "ants", "troops") / mean(10, "ants", "troops"), food = mean(300, "food", "gain") / mean(10, "food", "gain");
    expect(food).toBeGreaterThan(10);
    expect(foes).toBeGreaterThan(food * 2);
  });
});

describe("a move", () => {
  const to = (s: ClimbState): string[] => climbMoves(s).map((m) => `${m.to.c},${m.to.r}`).sort();

  it("goes round corners, four steps over free ground, as on the 9x9", () => {
    const s = bare(), all = climbMoves(s);
    expect(all.every((m) => Math.abs(m.to.c - 3) + Math.abs(m.to.r) <= 4 && m.path.length === Math.abs(m.to.c - 3) + Math.abs(m.to.r))).toBe(true);
    for (const at of ["5,2", "1,1", "3,4", "0,0", "2,-1"]) expect(to(s)).toContain(at);
    expect(climb(s, { c: 3, r: 5 })).toBeNull();
    climb(s, { c: 5, r: 2 });
    expect([s.c, s.r]).toEqual([5, 2]);
  });

  it("walks round a rock, and only when there is room to", () => {
    const s = bare();
    put(s, 3, 1, "rock");
    expect(to(s)).not.toContain("3,1");
    expect(climbMoves(s).find((m) => m.to.c === 3 && m.to.r === 2)!.path).toHaveLength(4);
    for (const c of [0, 1, 2, 4, 5, 6]) put(s, c, 1, "rock");
    expect(to(s).filter((at) => Number(at.split(",")[1]) > 0)).toEqual([]);
  });

  it("fights only what is beside them, and cannot pass through it", () => {
    const s = bare();
    for (let c = 0; c < W; c++) put(s, c, 1, "ants", 5);
    expect(to(s).filter((at) => Number(at.split(",")[1]) > 0)).toEqual(["3,1"]);
  });

  it("runs over a bad surprise on a long move, which sets it off on the way", () => {
    for (const kind of ["storm", "quake"] as const) {
      const s = bare();
      for (let c = 0; c < W; c++) put(s, c, 1, c === 3 ? kind : "rock");
      expect(to(s)).toContain("3,3");
      expect(types(climb(s, { c: 3, r: 3 }))).toContain("surprise");
      expect(s.r).toBe(3);
      expect(s[kind], kind).toBeGreaterThan(0);
    }
  });

  it("goes round one when that is no further, even for food", () => {
    const s = bare();
    put(s, 3, 1, "storm");
    expect(climbMoves(s).find((m) => m.to.c === 4 && m.to.r === 1)!.path[0]).toEqual({ c: 4, r: 0 });
    put(s, 3, 1, "open"); put(s, 4, 0, "quake"); put(s, 5, 0, "food", 0, 9);
    const way = climbMoves(s).find((m) => m.to.c === 5 && m.to.r === 1)!;
    expect(way.path[0]).toEqual({ c: 3, r: 1 });
    expect(way.left).toBe(INFINITE.start);
  });

  it("takes whichever of the short ways leaves most of them", () => {
    const s = bare();
    put(s, 4, 0, "food", 0, 9);
    expect(climbMoves(s).find((m) => m.to.c === 4 && m.to.r === 1)!.path[0]).toEqual({ c: 4, r: 0 });
    put(s, 4, 0, "open"); put(s, 3, 1, "food", 0, 9);
    expect(climbMoves(s).find((m) => m.to.c === 4 && m.to.r === 1)!.path[0]).toEqual({ c: 3, r: 1 });
  });

  it("goes back down, and not onto a row the lava is about to have", () => {
    const s = bare();
    expect(Math.min(...climbMoves(s).map((m) => m.to.r))).toBe(-3);
    s.quake = 1;
    expect(Math.min(...climbMoves(s).map((m) => m.to.r))).toBe(-2);
  });

  it("says beforehand exactly what will be left on arriving", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const s = begin("bullet", seed);
      for (let i = 0; i < 12 && !s.over; i++) {
        for (const m of climbMoves(s)) {
          if (!m.left) continue;
          const events = climb(copyClimb(s), m.to)!;
          const last = events.filter((e) => e.type === "step" || e.type === "fight" || e.type === "gain").pop();
          expect(last && "troops" in last ? last.troops : -1).toBe(m.left);
        }
        const next = climbMoves(s).filter((m) => m.left).sort((a, b) => b.to.r - a.to.r || b.left - a.left)[0];
        if (!next) break;
        climb(s, next.to);
      }
    }
  });

  it("costs nothing, however far it goes", () => {
    const s = bare();
    expect(climbMoves(s).every((m) => m.left === INFINITE.start)).toBe(true);
    climb(s, { c: 5, r: 2 });
    expect(s.troops).toBe(INFINITE.start);
  });

  it("spends troops on a fight and brings back what a nest holds", () => {
    const s = bare();
    put(s, 3, 1, "nest", 10, 20);
    const events = climb(s, { c: 3, r: 1 });
    expect(types(events)).toEqual(["fight", "gain", "lava"]);
    expect(s.troops).toBe(Math.round(40 * (1 - 10 * s.ants.armour / (40 * SPECIES.fire.atk))) + 20);
    expect(climbTile(s, { c: 3, r: 1 })!.kind).toBe("mine");
  });

  it("will not let a slip of the thumb end a run, but will let a last stand", () => {
    const s = bare();
    put(s, 3, 1, "ants", 900);
    expect(canBeat(s, climbTile(s, { c: 3, r: 1 })!)).toBe(false);
    expect(climb(s, { c: 3, r: 1 })).toBeNull();
    expect(s.turn).toBe(1);
    put(s, 2, 0, "rock");
    put(s, 4, 0, "rock");
    put(s, 3, -1, "rock");
    expect(canClimb(s)).toBe(false);
    expect(types(climb(s, { c: 3, r: 1 }))).toEqual(["fight", "over"]);
    expect(s.over).toBe(true);
  });
});

it("leaves a trail that follows the way they went, and nothing where they went underground", () => {
  const s = bare("ghost"), sides = (c: number, r: number): string[] => Object.keys(climbTile(s, { c, r })!.sides ?? {}).sort();
  climb(s, { c: 3, r: 2 });
  climb(s, { c: 4, r: 2 });
  expect([sides(3, 0), sides(3, 1), sides(3, 2), sides(4, 2)]).toEqual([["up"], ["down", "up"], ["down", "right"], ["left"]]);
  climb(s, { c: 4, r: 1 });
  expect([sides(4, 2), sides(4, 1)]).toEqual([["down", "left"], ["up"]]);
  climb(s, { c: 4, r: 2 });
  s.cooldown = 0;
  useClimbAbility(s);
  climb(s, { c: 0, r: 4 });
  expect([sides(4, 2), sides(0, 4)]).toEqual([["down", "left"], []]);
});

describe("the end of a turn", () => {
  it("brings the lava up a row, whether they moved or not", () => {
    const s = bare(), from = s.lava;
    idle(s);
    expect(s.lava).toBe(from + 1);
    climb(s, { c: 2, r: 0 });
    expect(s.lava).toBe(from + 2);
    expect(s.turn).toBe(3);
  });

  it("ends the run when it reaches them, and not a row before", () => {
    const s = bare();
    for (let i = 0; i < INFINITE.lead; i++) idle(s);
    expect(s.over).toBe(false);
    expect(s.lava).toBe(s.r - 1);
    expect(types(idle(s))).toContain("over");
    expect(climbMoves(s)).toEqual([]);
  });

  it("never lets them get further ahead than the board can show", () => {
    const s = bare();
    for (let i = 0; i < 4; i++) climb(s, { c: s.c, r: s.r + 4 });
    expect(s.r - 1 - s.lava).toBe(INFINITE.leadMax);
  });

  it("never costs a troop that was not spent on a fight", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const s = begin("army", seed);
      for (let i = 0; i < 40 && !s.over; i++) {
        const best = climbMoves(s).filter((m) => m.left).sort((a, b) => b.to.r - a.to.r || b.left - a.left)[0];
        const before = s.troops, events = best ? climb(s, best.to)! : idle(s);
        if (!types(events).includes("fight")) expect(s.troops, `seed ${seed}, turn ${s.turn}`).toBeGreaterThanOrEqual(before);
      }
    }
    const s = bare();
    for (const [c, r] of [[2, 0], [4, 0], [3, 1], [3, -1]] as const) put(s, c, r, "guard", 30);
    idle(s);
    expect(s.troops, "guards on every side").toBe(INFINITE.start);
  });
});

describe("surprises", () => {
  const onto = (kind: ClimbKind): ClimbState => { const s = bare(); put(s, 3, 1, kind); climb(s, { c: 3, r: 1 }); return s; };

  it("doubles the troops", () => expect(onto("double").troops).toBe(80));

  it("rests the lava for three turns, counting the one it was found on", () => {
    const s = onto("cool"), at = s.lava;
    idle(s); idle(s);
    expect(s.lava).toBe(at);
    idle(s);
    expect(s.lava).toBe(at + 1);
  });

  it("brings the lava up two at a time for two turns", () => {
    const calm = bare(); climb(calm, { c: 3, r: 1 });
    const s = onto("quake");
    expect(s.lava).toBe(calm.lava + 1);
    idle(s);
    expect(s.lava).toBe(calm.lava + 3);
    idle(s);
    expect(s.lava).toBe(calm.lava + 4);
  });

  it("gives less time for the next four turns", () => {
    const s = onto("storm");
    for (let i = 0; i < INFINITE.stormTurns; i++) { expect(climbSeconds(s)).toBe(INFINITE.stormSeconds); climb(s, { c: s.c, r: s.r + 1 }); }
    expect(climbSeconds(s)).toBe(INFINITE.seconds);
  });
});

describe("abilities", () => {
  it("has one for every ant, that does something and costs no turn", () => {
    for (const id of Object.keys(SPECIES) as SpeciesId[]) {
      const s = bare(id);
      for (let c = 0; c < W; c++) for (const r of [1, 2]) put(s, c, r, "ants", 12);
      const before = JSON.stringify(copyClimb(s), (_k, v: unknown) => (v instanceof Map ? [...v] : v)), { turn, lava } = s;
      expect(CLIMB_ABILITY[SPECIES[id].ability.kind].length).toBeGreaterThan(20);
      expect(useClimbAbility(s), id).not.toBeNull();
      expect(JSON.stringify({ ...s, cooldown: 0 }, (_k, v: unknown) => (v instanceof Map ? [...v] : v)), id).not.toBe(before);
      expect([s.turn, s.lava]).toEqual([turn, lava]);
      expect(climbReady(s), id).toBe(false);
      expect(useClimbAbility(s), id).toBeNull();
      for (let i = 0; i < s.ants.cooldown; i++) { s.lava = s.r - 4; idle(s); }
      expect(s.cooldown, id).toBe(0);
    }
  });

  it("takes the ghosts under a wall, once", () => {
    const s = bare("ghost");
    for (let c = 0; c < W; c++) put(s, c, 1, "rock");
    put(s, 6, 2, "food", 0, 9);
    useClimbAbility(s);
    expect(new Set(climbMoves(s).map((m) => m.to.r))).toEqual(new Set([2, 3, 4]));
    expect(climbMoves(s)).toHaveLength(W * 3);
    climb(s, { c: 6, r: 2 });
    expect([s.c, s.r, s.troops]).toEqual([6, 2, 49]);
    expect(s.dug).toBe(false);
  });

  it("brings the ghosts up under an enemy of any size without losing one of them, and only that once", () => {
    for (const kind of ["ants", "guard", "nest", "queen"] as const) {
      const s = bare("ghost"), gain = kind === "nest" || kind === "queen" ? 30 : 0;
      put(s, 5, 4, kind, 9000, gain);
      put(s, 5, 5, "ants", 10);
      expect(canBeat(s, climbTile(s, { c: 5, r: 4 })!)).toBe(false);
      useClimbAbility(s);
      expect(canBeat(s, climbTile(s, { c: 5, r: 4 })!)).toBe(true);
      const { troops } = s, got = Math.round(gain * s.ants.forage);
      expect(climbMoves(s).find((m) => m.to.c === 5 && m.to.r === 4)!.left).toBe(troops + got);
      expect(climb(s, { c: 5, r: 4 })!.find((e) => e.type === "fight")).toMatchObject({ kind, enemy: 9000, troops });
      expect([s.troops, s.queens]).toEqual([troops + got, Number(kind === "queen")]);
      climb(s, { c: 5, r: 5 });
      expect(s.troops, "still underground").toBeLessThan(troops + got);
    }
  });

  it("carries the carpenters' shield with them", () => {
    const hit = (shielded: boolean): number => {
      const s = bare("carpenter");
      if (shielded) useClimbAbility(s);
      climb(s, { c: 3, r: 1 });
      put(s, 3, 2, "ants", 20);
      climb(s, { c: 3, r: 2 });
      return s.troops;
    };
    expect(hit(true)).toBeGreaterThan(hit(false) + 5);
  });

  it("holds the lava behind the leafcutters' wall and feeds them", () => {
    const s = bare("leafcutter"), { lava, troops } = s;
    useClimbAbility(s);
    for (let i = 0; i < INFINITE.holdTurns; i++) idle(s);
    expect(s.lava).toBe(lava);
    expect(s.troops).toBeGreaterThan(troops);
    idle(s);
    expect(s.lava).toBe(lava + 1);
  });

  it("burns the rows ahead and nothing past them", () => {
    const s = bare("fire");
    for (let r = 1; r <= 4; r++) put(s, 0, r, "ants", 20);
    useClimbAbility(s);
    expect([1, 2, 3, 4].map((r) => climbTile(s, { c: 0, r })!.troops)).toEqual([10, 10, 10, 20]);
  });

  it("gives the bullet ants whatever was on a tile their venom hits, whoever was standing on it", () => {
    const only = (kind: ClimbKind, troops = 0, gain = 0): { s: ClimbState; events: ClimbEvent[]; before: number } => {
      const s = bare("bullet"), before = s.troops;
      for (let r = s.lava + 1; r < s.next; r++) for (let c = 0; c < W; c++) put(s, c, r, "mine");
      // Six of them, of which it can only hit one.
      for (let c = 0; c < 6; c++) put(s, c, 3, kind, troops, gain);
      return { s, before, events: useClimbAbility(s)! };
    };
    const nest = only("nest", 90_000, 30), much = Math.round(30 * nest.s.ants.forage);
    expect(nest.events).toMatchObject([{ type: "razed", lost: 90_000 }, { type: "gain", kind: "nest", amount: much, troops: nest.before + much }]);
    expect(nest.s.troops).toBe(nest.before + much);
    const queen = only("queen", 90_000, 30);
    expect([queen.s.troops, queen.s.queens]).toEqual([queen.before + much, 1]);
    expect(only("food", 0, 30).s.troops).toBe(nest.before + much);
    expect(only("double").s.troops).toBe(nest.before * 2);
    expect(only("cool").s.cool).toBe(INFINITE.coolTurns);
    // The bad ones are washed away without going off.
    for (const kind of ["storm", "quake"] as const) { const { s, events } = only(kind); expect([s.storm, s.quake, events.length]).toEqual([0, 0, 1]); }
    const ants = only("ants", 50);
    expect([ants.s.troops, ants.events.length]).toEqual([ants.before, 1]);
  });

  it("rains venom at random over the whole screen, and wipes out every tile it hits", () => {
    const TOP = 9, hits = new Map<string, number>();
    for (let seed = 1; seed <= 400; seed++) {
      const s = bare("bullet");
      s.rng = seed * 7919;
      for (let r = s.lava + 1; r <= TOP + 3; r++) for (let c = 0; c < W; c++) put(s, c, r, (["ants", "guard", "nest", "rock", "storm", "queen", "open"] as const)[(c + r + 70) % 7]!, 50, 9);
      put(s, 0, 2, "double"); put(s, 1, 2, "food", 0, 9); put(s, 2, 2, "cool"); put(s, 3, -1, "mine"); put(s, 3, 0, "mine");
      const was = copyClimb(s), events = useClimbAbility(s, TOP)!.filter((e) => e.type === "razed");
      const razed = new Set<string>();
      for (const e of events) {
        if (e.type !== "razed") continue;
        expect(climbTile(s, e.at)).toEqual({ kind: "open", troops: 0, gain: 0 });
        expect(e.lost).toBe(climbTile(was, e.at)!.troops);
        razed.add(`${e.at.c},${e.at.r}`);
      }
      expect(razed.size, "one tile hit twice").toBe(events.length);
      // A fifth of the screen, and nothing else is touched.
      expect(events.length / ((TOP - s.lava) * W)).toBeGreaterThan(0.17);
      expect(events.length / ((TOP - s.lava) * W)).toBeLessThanOrEqual(0.2);
      for (const [r, row] of s.rows) row.forEach((t, c) => { if (!razed.has(`${c},${r}`)) expect(t).toMatchObject({ kind: climbTile(was, { c, r })!.kind, troops: climbTile(was, { c, r })!.troops }); });
      for (const at of razed) hits.set(at, (hits.get(at) ?? 0) + 1);
    }
    // Anywhere: behind them, in front of them, both sides, the top row of the screen, and never past it.
    const rows = [...hits.keys()].map((at) => Number(at.split(",")[1]));
    expect([Math.min(...rows), Math.max(...rows)]).toEqual([bare("bullet").lava + 1, TOP]);
    for (const spared of ["3,0", "3,-1"]) expect(hits.has(spared), spared).toBe(false);
    expect(hits.size).toBe((TOP - bare("bullet").lava) * W - 2);
    for (const n of hits.values()) expect(n).toBeGreaterThan(40);
  });

  it("scares off ants and guards, and not a queen", () => {
    const s = bare("demon");
    put(s, 2, 1, "guard", 9); put(s, 3, 1, "queen", 40, 50); put(s, 3, 2, "ants", 9);
    useClimbAbility(s);
    expect(hostile(climbTile(s, { c: 2, r: 1 })!)).toBe(false);
    expect(hostile(climbTile(s, { c: 3, r: 2 })!)).toBe(false);
    expect(climbTile(s, { c: 3, r: 1 })!.troops).toBe(40);
  });
});

describe("what a player brings, and what they get", () => {
  it("has the Soldier Caste make a guard cheaper to beat, and nobody else", () => {
    const cost = (kind: ClimbKind, soldierCaste: number): number => {
      const s = startClimb("fire", { ...NEUTRAL_MODS, soldierCaste }, 3);
      put(s, 3, 1, kind, 20);
      return s.troops - climbMoves(s).find((m) => m.to.r === 1 && m.to.c === 3)!.left;
    };
    expect(cost("guard", 10)).toBeLessThan(cost("guard", 0));
    expect(cost("ants", 10)).toBe(cost("ants", 0));
  });

  it("uses every upgrade there is", () => {
    const plain = startClimb("fire", NEUTRAL_MODS, 1).ants;
    const with_ = (mods: object): typeof plain => startClimb("fire", { ...NEUTRAL_MODS, ...mods }, 1).ants;
    expect(with_({ royal: CHAMBER_MAX.royal }).start).toBeGreaterThan(plain.start);
    expect(with_({ brood: 1 }).hatch).toBeGreaterThan(plain.hatch);
    expect(with_({ cultivate: 1 }).forage).toBeGreaterThan(plain.forage);
    expect(with_({ soldierCaste: 1 }).thick).toBeLessThan(plain.thick);
    expect(with_({ gland: 1 }).armour).toBeLessThan(plain.armour);
    expect(with_({ defPct: 5 }).armour).toBeLessThan(plain.armour);
    expect(with_({ researchLevel: 1 }).attack).toBeGreaterThan(plain.attack);
    expect(with_({ atkPct: 5 }).attack).toBeGreaterThan(plain.attack);
    expect(with_({ boonPct: 50 }).cooldown).toBeLessThanOrEqual(plain.cooldown);
    expect(Array.from({ length: 30 }, (_, i) => startClimb("fire", { ...NEUTRAL_MODS, boonPct: 50 }, i).ants.cooldown)).toContain(plain.cooldown - 1);
  });

  it("scores the height, then the ground, then the queens", () => {
    const s = bare();
    put(s, 3, 1, "queen", 5, 0);
    climb(s, { c: 3, r: 1 });
    climb(s, { c: 1, r: 1 });
    expect(climbScore(s)).toBe(1 * INFINITE.rowPoints + 3 * INFINITE.tilePoints + INFINITE.queenPoints);
    climb(s, { c: 3, r: 1 });
    expect(climbScore(s), "covered twice, paid twice").toBe(63);
  });
});
