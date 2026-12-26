/**
 * The rules as the design document states them (docs/GDD.html).
 *
 * Combat, the defender-bonus table and the special resolutions are what a player counts out
 * before committing (PROJECT_GUIDE.md §4.1), so each row of those tables gets an assertion. Where
 * the GDD summarises and the legacy build is more specific, the legacy build wins — it is
 * the behavioural source of truth, and the wild-garrison bonus is exactly such a case.
 */
import { describe, expect, it } from "vitest";
import { blankGame, put } from "./helpers";
import {
  ARMOUR_DEF, FORTIFY_DEF, addEffect, defenceMultiplier,
  DEF, NEUTRAL_MODS, TRAVEL_RANGE, allTiles, clearBoard, createGame, endTurn, flatDefence,
  guardDefence, moveOrAttack, pruneAllVeins, razeTile, recomputeConnectivity, strike, tile,
  travel,
} from "../index";
import type { GameState, PlayerMods } from "../index";

const ctx = { mods: { you: { ...NEUTRAL_MODS }, ai: { ...NEUTRAL_MODS } } };
const mods: PlayerMods = { ...NEUTRAL_MODS };

describe("the defender bonus table", () => {
  const bonusOn = (s: GameState, c: number, r: number): number =>
    flatDefence(s, tile(s, c, r)!, mods);

  it("matches the GDD row for row", () => {
    const s = blankGame("small");
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 10 });
    put(s, 2, 1, { owner: "you", struct: "stable", soldiers: 3 });
    put(s, 3, 1, { owner: "you", struct: "stable", soldiers: 3, terrain: "resource" });
    put(s, 4, 1, { owner: "you", struct: "vein", soldiers: 1 });

    expect(bonusOn(s, 1, 1)).toBe(DEF.nest);            // nest +6
    expect(bonusOn(s, 2, 1)).toBe(DEF.stable);          // stable +1
    expect(bonusOn(s, 3, 1)).toBe(DEF.resourceOwned);   // stable on a resource +2
    expect(bonusOn(s, 4, 1)).toBe(0);                   // vein: none at all
  });

  it("gives the hive queen and her guards no bonus — they defend with their garrison", () => {
    const s = blankGame("small");
    const mid = Math.floor(s.size / 2);
    expect(bonusOn(s, mid, mid)).toBe(0);
    expect(bonusOn(s, mid + 1, mid)).toBe(0);
  });

  /** A garrison on a resource is the one worth fighting for; open ground is a speed bump. */
  it("digs a wild garrison in harder when it sits on a resource", () => {
    const s = blankGame("small");
    const ground = put(s, 2, 2, { owner: null, guard: 4 });
    const rich = put(s, 3, 2, { owner: null, guard: 4, terrain: "resource" });
    expect(guardDefence(ground)).toBe(2);
    expect(guardDefence(rich)).toBe(5);
    expect(guardDefence(rich)).toBeGreaterThan(guardDefence(ground));
  });

  it("multiplies the nest bonus by Soldier Caste, and only the nest", () => {
    const s = blankGame("small");
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 10 });
    put(s, 2, 1, { owner: "you", struct: "stable", soldiers: 3 });
    const caste: PlayerMods = { ...NEUTRAL_MODS, soldierCaste: 4 };   // +20%
    expect(flatDefence(s, tile(s, 1, 1)!, caste)).toBe(Math.round(DEF.nest * 1.2));
    expect(flatDefence(s, tile(s, 2, 1)!, caste)).toBe(DEF.stable);
  });

  it("counts an ability's defence on the troops, so it is worth what it says", () => {
    const s = blankGame("small");
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 10 });
    put(s, 2, 1, { owner: "you", struct: "stable", soldiers: 100 });
    const def = defenceMultiplier(s, "you", mods);
    s.shield.you = 3;
    expect(flatDefence(s, tile(s, 1, 1), mods)).toBe(Math.round(DEF.nest * FORTIFY_DEF + 10 * def * (FORTIFY_DEF - 1)));
    s.shield.you = 0;
    addEffect(s, 2, 1, "armor", "you", 2);
    const armoured = 100 * def + flatDefence(s, tile(s, 2, 1), mods);
    expect(armoured / (100 * def + DEF.stable)).toBeCloseTo(ARMOUR_DEF, 1);
  });
});

describe("special resolutions", () => {
  it("takes an enemy vein instantly, with no losses, and makes it a stable", () => {
    const s = blankGame("small");
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 9 });
    put(s, 2, 1, { owner: "ai", struct: "vein", soldiers: 40 });   // no defence whatsoever
    recomputeConnectivity(s);
    s.current = "you";

    moveOrAttack(s, { c: 1, r: 1 }, { c: 2, r: 1 }, ctx);
    const taken = tile(s, 2, 1)!;
    expect(taken.owner).toBe("you");
    expect(taken.struct).toBe("stable");
    expect(taken.soldiers).toBe(8);          // the whole committed force arrives intact
    expect(tile(s, 1, 1)!.soldiers).toBe(1); // and the source keeps its floor
  });

  it("claims empty ground directly and promotes it to a stable", () => {
    const s = blankGame("small");
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 5 });
    recomputeConnectivity(s);
    s.current = "you";
    moveOrAttack(s, { c: 1, r: 1 }, { c: 2, r: 1 }, ctx);
    expect(tile(s, 2, 1)!.struct).toBe("stable");
    expect(tile(s, 2, 1)!.owner).toBe("you");
  });

  it("leaves a beaten wild garrison weakened, never regenerated", () => {
    const s = blankGame("small");
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 4 });
    put(s, 2, 1, { owner: null, guard: 20 });
    recomputeConnectivity(s);
    s.current = "you";
    moveOrAttack(s, { c: 1, r: 1 }, { c: 2, r: 1 }, ctx);
    const held = tile(s, 2, 1)!;
    expect(held.owner).toBeNull();
    expect(held.guard).toBeGreaterThan(0);
    expect(held.guard).toBeLessThan(20);
  });
});

describe("long sends", () => {
  it("reaches exactly the range the GDD states, and no further", () => {
    const s = blankGame("small");
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 30 });
    recomputeConnectivity(s);
    s.current = "you";
    const far = { c: 1 + TRAVEL_RANGE, r: 1 };
    const tooFar = { c: 1 + TRAVEL_RANGE + 1, r: 1 };
    expect(travel(s, { c: 1, r: 1 }, tooFar)).toEqual([]);
    expect(travel(s, { c: 1, r: 1 }, far).length).toBeGreaterThan(0);
    expect(tile(s, far.c, far.r)!.owner).toBe("you");
  });

  it("lays the trail behind it as veins, not as territory", () => {
    const s = blankGame("small");
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 30 });
    recomputeConnectivity(s);
    s.current = "you";
    travel(s, { c: 1, r: 1 }, { c: 4, r: 1 });
    expect(tile(s, 2, 1)!.struct).toBe("vein");
    expect(tile(s, 3, 1)!.struct).toBe("vein");
    expect(tile(s, 4, 1)!.struct).toBe("stable");     // only the destination is territory
    const veins = allTiles(s).filter((t) => t.struct === "vein");
    for (const v of veins) expect(flatDefence(s, v, mods)).toBe(0);
  });
});

/**
 * THE MATCH ENDS WHEN A QUEEN FALLS, AND ONLY THEN (PROJECT_GUIDE.md §4.8).
 *
 * The clock used to run out and award the match to whoever held more ground. That decided
 * games nobody had won: a player ahead on territory could simply stop playing, and one
 * behind had no route back however the position stood. `limits.turnLimit` survives as the
 * length a match is EXPECTED to run — the AI prices income against it and the measurement
 * tools adjudicate there — but it is not a rule of the game.
 */
describe("how a match ends", () => {
  const both = { you: { ...NEUTRAL_MODS }, ai: { ...NEUTRAL_MODS } };

  it("keeps playing past the map's expected length", () => {
    const s = createGame({ map: "small", species: { you: "fire", ai: "fire" } });
    s.turn = s.limits.turnLimit;
    s.current = "ai";
    endTurn(s, both);                       // rolls the counter past the limit
    expect(s.turn).toBeGreaterThan(s.limits.turnLimit);
    expect(s.over, "the clock is not a result").toBe(false);
    expect(s.winner).toBeNull();
  });

  it("still runs turns long after it", () => {
    const s = createGame({ map: "small", species: { you: "fire", ai: "fire" } });
    for (let i = 0; i < s.limits.turnLimit * 4; i++) endTurn(s, both);
    expect(s.over).toBe(false);
    expect(s.turn).toBeGreaterThan(s.limits.turnLimit * 1.5);
  });

  it("ends the moment a nest changes hands", () => {
    const s = blankGame("small");
    s.turn = s.limits.turnLimit + 20;       // well past the old limit: irrelevant either way
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 400 });
    put(s, 2, 1, { owner: "ai", struct: "nest", soldiers: 1 });
    recomputeConnectivity(s);
    s.current = "you";
    const events = moveOrAttack(s, { c: 1, r: 1 }, { c: 2, r: 1 }, ctx);
    expect(s.over).toBe(true);
    expect(s.winner).toBe("you");
    expect(events.find((e) => e.type === "gameOver")).toMatchObject({ reason: "nest" });
  });
});

/**
 * WHAT "RAZED" MEANS, in one place.
 *
 * A venom hit, a burnt vein and a pruned trail all clear a tile, and all three used to
 * write out what that clears by hand. Three copies of a rule are three chances for one of
 * them to leave something behind — the gallery flag being the expensive one, because a
 * tile with a stale `tunnel` is a root that can never be cut off (§4.2).
 */
describe("a razed tile", () => {
  it("keeps its terrain and loses everything else", () => {
    const s = blankGame();
    const t = put(s, 3, 3, {
      owner: "you", struct: "stable", soldiers: 9, terrain: "resource",
    });
    t.tunnel = true;
    razeTile(t);

    expect(t.owner).toBeNull();
    expect(t.struct).toBeNull();
    expect(t.soldiers).toBe(0);
    expect(t.tunnel, "a razed tile kept its gallery").toBe(false);
    // Ground, gem seams and hive squares outlive whoever held them (§5a).
    expect(t.terrain).toBe("resource");
  });

  /** And the three callers all go through it, so none can drift from the other two. */
  it("is what a pruned vein and a burnt vein both leave behind", () => {
    const s = blankGame();
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 10 });
    const vein = put(s, 2, 1, { owner: "you", struct: "vein" });
    vein.tunnel = true;
    recomputeConnectivity(s);
    pruneAllVeins(s);
    expect(vein.owner).toBeNull();
    expect(vein.tunnel, "the pruner left a gallery standing").toBe(false);

    const burnt = put(s, 4, 4, { owner: "ai", struct: "vein" });
    burnt.tunnel = true;
    strike(burnt, 3);
    expect(burnt.owner).toBeNull();
    expect(burnt.tunnel, "a burnt vein left a gallery standing").toBe(false);
  });
});

/**
 * A BLANK BOARD is bare ground. The manual's figures and these tests both arrange a
 * position on one, so it has to leave nothing of the map behind but the map.
 */
describe("clearing a board", () => {
  it("strips the colonies, the wild garrisons and the effects", () => {
    const played = createGame({ map: "small", species: { you: "fire", ai: "fire" }, seed: 1 });
    played.effects.push({ c: 0, r: 0, kind: "leaf", owner: "you", left: 3 });
    clearBoard(played);

    expect(allTiles(played).some((t) => t.owner)).toBe(false);
    expect(allTiles(played).some((t) => t.guard > 0)).toBe(false);
    expect(allTiles(played).every((t) => t.terrain === "ground")).toBe(true);
    expect(played.effects.length).toBe(0);
  });

  /** The hive is in the middle of every map, so a figure that is not about it says so. */
  it("keeps the hive only when it is asked to", () => {
    const hive = (s: GameState): number =>
      allTiles(s).filter((t) => t.terrain === "hiveQ" || t.terrain === "hiveG").length;
    const fresh = (): GameState =>
      createGame({ map: "small", species: { you: "fire", ai: "fire" }, seed: 1 });
    expect(hive(clearBoard(fresh(), true))).toBe(5);
    expect(hive(clearBoard(fresh()))).toBe(0);
  });
});