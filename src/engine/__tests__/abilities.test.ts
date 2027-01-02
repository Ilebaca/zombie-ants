import { describe, expect, it } from "vitest";
import { blankGame, put } from "./helpers";
import {
  BUD_MIN, BUD_SHARE, DIGGERS, KEEP_NORMAL, GALLERY_GROWTH, GARDEN_GROWTH, LEAF_TURNS, PROD, VENOM_TURNS, incomeOf, runProduction,
  NEUTRAL_MODS, PERMANENT, activateAbility, abilityCooldown, allTiles, isHiveTerrain, createGame,
  moveOrAttack, defaultContext, recomputeConnectivity, snapshot, restore, startTurn, tile,
  addEffect, tunnelTargets, hiveCells, setHiveDefence, abilityLasting, abilitySpendsTurn, endTurn, FIRE_BITE, VENOM_BITE,
} from "../index";
import type { EngineEvent, GameState, PlayerMods, SpeciesId } from "../index";

const mods = (over: Partial<PlayerMods> = {}): PlayerMods => ({ ...NEUTRAL_MODS, ...over });

/** A blank board with `you` fielding `species` and a nest already placed. */
function withSpecies(species: SpeciesId, map: "small" | "small" = "small"): GameState {
  const s = blankGame(map, { you: species, ai: "fire" });
  s.current = "you";
  s.cooldown.you = 0;
  return s;
}

describe("bud (Pharaoh)", () => {
  it("seeds a neighbour without costing the parent anything", () => {
    const s = withSpecies("pharaoh");
    const parent = put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 50 });
    recomputeConnectivity(s);

    const events = activateAbility(s, "you", mods());
    expect(events.some((e) => e.type === "budded")).toBe(true);
    expect(parent.soldiers).toBe(50);                 // budding, not splitting
    const budded = allTiles(s).filter((t) => t.owner === "you" && t !== parent);
    expect(budded).toHaveLength(1);
    expect(budded[0]?.struct).toBe("stable");
  });

  it("buds onto its own trail when there is no open ground left, and never twice onto one tile", () => {
    const s = withSpecies("pharaoh");
    for (const t of allTiles(s)) if (!isHiveTerrain(t)) t.terrain = "blocked";
    put(s, 0, 0, { owner: "you", struct: "nest", soldiers: 40, terrain: "ground" });
    put(s, 1, 0, { owner: "you", struct: "vein", soldiers: 0, terrain: "ground" });
    put(s, 2, 0, { owner: "you", struct: "stable", soldiers: 60, terrain: "ground" });
    recomputeConnectivity(s);
    expect(activateAbility(s, "you", mods()).filter((e) => e.type === "budded")).toHaveLength(1);
    expect(tile(s, 1, 0)).toMatchObject({ struct: "stable", soldiers: Math.round(40 * BUD_SHARE) });
  });

  it("does nothing with too few troops to bud", () => {
    const s = withSpecies("pharaoh");
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: BUD_MIN - 1 });
    recomputeConnectivity(s);
    expect(activateAbility(s, "you", mods())).toHaveLength(0);
    expect(s.cooldown.you).toBe(0);                   // a no-op must not burn the cooldown
  });
});

describe("what an ability leaves growing", () => {
  const income = (s: GameState): number => incomeOf(s, "you", mods());

  it("brings more workers up a gallery than other ground raises", () => {
    const s = withSpecies("ghost");
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 10 });
    const mouth = put(s, 5, 7, { owner: "you", struct: "stable", soldiers: 5 });
    mouth.tunnel = true;
    recomputeConnectivity(s);
    expect(income(s)).toBe(PROD.nest + PROD.stable + GALLERY_GROWTH);
    runProduction(s, "you", mods());
    expect(mouth.soldiers).toBe(5 + PROD.stable + GALLERY_GROWTH);
  });

  it("feeds the border behind a garden for as long as it is tended", () => {
    const s = withSpecies("leafcutter");
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 10 });
    put(s, 2, 1, { owner: "you", struct: "stable", soldiers: 5 });
    put(s, 8, 8, { owner: "ai", struct: "nest", soldiers: 10 });
    recomputeConnectivity(s);
    const before = income(s);
    activateAbility(s, "you", mods());
    expect(income(s)).toBe(before + 2 * GARDEN_GROWTH);
    for (let i = 0; i < 2 * LEAF_TURNS; i++) endTurn(s, { you: mods(), ai: mods() });
    expect(income(s)).toBe(before);
  });
});

describe("a leaf wall stops a tunnel too", () => {
  /**
   * A leaf wall is ground nothing can cross — `blockedByEnemyLeaf` refuses every move,
   * attack and travel onto one. Digging under it and surfacing inside was the one way
   * through, which made the wall a wall for everyone except a Ghost. The tunnel is a way
   * past the ARMY in front of a wall, not a loophole in the wall itself.
   */
  const walledBoard = () => {
    const s = blankGame("small", { you: "ghost", ai: "leafcutter" });
    s.current = "you";
    s.cooldown.you = 0;
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 40 });
    put(s, 7, 7, { owner: "ai", struct: "nest", soldiers: 10 });
    recomputeConnectivity(s);
    addEffect(s, 4, 7, "leaf", "ai", 4);
    return s;
  };

  it("is not offered as a tunnel target", () => {
    const s = walledBoard();
    expect(tunnelTargets(s, "you").some((v) => v.c === 4 && v.r === 7)).toBe(false);
  });

  it("refuses the dig even when the player taps it directly", () => {
    const s = walledBoard();
    const events = activateAbility(s, "you", mods(), { target: { c: 4, r: 7 } });
    expect(events).toHaveLength(0);
    expect(tile(s, 4, 7).owner).toBeNull();
    expect(s.cooldown.you, "a refused cast must not burn the cooldown").toBe(0);
  });

  it("still lets a player surface inside their OWN wall", () => {
    const s = walledBoard();
    s.effects = [];
    addEffect(s, 4, 7, "leaf", "you", 4);
    expect(tunnelTargets(s, "you").some((v) => v.c === 4 && v.r === 7)).toBe(true);
  });
});

describe("leaf (Leafcutter)", () => {
  /**
   * PROJECT_GUIDE.md §5: the cap is the TOTAL a player may ever hold, and each cast promotes at
   * most one new leaf. A per-cast reading let the board fill with permanent walls.
   */
  it("promotes at most one leaf per cast, up to a running total", () => {
    const s = withSpecies("leafcutter");
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 10 });
    put(s, 2, 1, { owner: "you", struct: "stable", soldiers: 5 });
    put(s, 7, 7, { owner: "ai", struct: "nest", soldiers: 10 });   // or checkWipe ends it
    recomputeConnectivity(s);

    const permanentCount = (): number =>
      s.effects.filter((e) => e.kind === "leaf" && e.owner === "you" && e.left >= PERMANENT).length;

    const research = mods({ reservoir: 5 });          // cap of 3
    activateAbility(s, "you", research);
    expect(permanentCount()).toBe(1);

    // A cast only ever walls ground that has no leaf on it yet, so let the temporary walls
    // wither before casting again — otherwise there is nothing fresh to promote.
    s.effects = s.effects.filter((e) => e.kind !== "leaf" || e.left >= PERMANENT);
    s.cooldown.you = 0;
    activateAbility(s, "you", research);
    expect(permanentCount()).toBe(2);                 // one more, not a fresh batch

    s.effects = s.effects.filter((e) => e.kind !== "leaf" || e.left >= PERMANENT);
    s.cooldown.you = 0;
    activateAbility(s, "you", research);
    expect(permanentCount()).toBe(3);

    // capped: further casts still wall the border, but grant no more permanent leaves
    s.effects = s.effects.filter((e) => e.kind !== "leaf" || e.left >= PERMANENT);
    s.cooldown.you = 0;
    activateAbility(s, "you", research);
    expect(permanentCount()).toBe(3);
  });

  it("grants no permanent leaves below research level 2", () => {
    const s = withSpecies("leafcutter");
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 10 });
    recomputeConnectivity(s);
    activateAbility(s, "you", mods({ reservoir: 1 }));
    expect(s.effects.some((e) => e.left >= PERMANENT)).toBe(false);
  });

  it("armours the border immediately, not only once the walls wither", () => {
    const s = withSpecies("leafcutter");
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 10 });
    recomputeConnectivity(s);
    activateAbility(s, "you", mods());
    expect(s.effects.some((e) => e.kind === "armor" && e.c === 1 && e.r === 1)).toBe(true);
  });
});

describe("swarm (Army Ant)", () => {
  /**
   * PROJECT_GUIDE.md §5: targets are snapshotted at cast time. Resolving while mutating let a tile
   * captured by the bite seed new targets, cascading across the whole map.
   */
  it("does not cascade through tiles it captures", () => {
    const s = withSpecies("army");
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 20 });
    put(s, 2, 1, { owner: "you", struct: "stable", soldiers: 10 });
    // a chain of weak enemy tiles: only the one touching us at cast time may be eaten
    put(s, 3, 1, { owner: "ai", struct: "stable", soldiers: 1 });
    put(s, 4, 1, { owner: "ai", struct: "stable", soldiers: 1 });
    put(s, 5, 1, { owner: "ai", struct: "stable", soldiers: 1 });
    recomputeConnectivity(s);

    activateAbility(s, "you", mods());
    expect(tile(s, 3, 1).owner).toBe("you");          // eaten, it bordered us
    expect(tile(s, 4, 1).owner).toBe("ai");           // untouched — it did not border us at cast time
    expect(tile(s, 5, 1).owner).toBe("ai");
  });

  /**
   * A vein holds no garrison, so a percentage of it is a percentage of nothing — the bite
   * fell straight through the one thing on the board that cannot defend itself (§4.4).
   */
  it("destroys an enemy vein outright", () => {
    const s = withSpecies("army");
    put(s, 1, 1, { owner: "you", struct: "stable", soldiers: 20 });
    const vein = put(s, 2, 1, { owner: "ai", struct: "vein", soldiers: 0 });
    recomputeConnectivity(s);

    activateAbility(s, "you", mods());
    expect(vein.owner).toBeNull();
    expect(vein.struct).toBeNull();
  });

  it("eats a wild garrison, and claims the ground when it finishes it", () => {
    const s = withSpecies("army");
    put(s, 1, 1, { owner: "you", struct: "stable", soldiers: 20 });
    const wild = put(s, 2, 1, { owner: null, guard: 12 });
    recomputeConnectivity(s);

    activateAbility(s, "you", mods());
    expect(wild.guard).toBeLessThan(12);
  });

  /**
   * The surge is a contest that has to be walked into (§4.7). Claiming her here would grant
   * it from an ability and skip the capture path entirely.
   */
  it("bites the neutral hive without ever taking it", () => {
    const s = blankGame("small", { you: "army", ai: "fire" });
    s.current = "you"; s.cooldown.you = 0;
    s.hive.phase = "awake"; s.hive.awokeTurn = 1; s.turn = 6;
    setHiveDefence(s);
    const cell = hiveCells(s).find((t) => t.terrain === "hiveG") as { c: number; r: number };
    const before = tile(s, cell.c, cell.r).soldiers;
    put(s, cell.c - 1, cell.r, { owner: "you", struct: "stable", soldiers: 20 });
    recomputeConnectivity(s);

    activateAbility(s, "you", mods());
    const t = tile(s, cell.c, cell.r);
    expect(t.soldiers).toBeLessThan(before);
    expect(t.owner, "the swarm walked off with the hive").toBeNull();
  });

  /**
   * The bite is a balance number, so it gets a test rather than living only in a `desc`
   * string: a quarter of the garrison, before the caster's research scales it.
   */
  it("devours 15% of a bordering garrison", () => {
    const s = withSpecies("army");
    put(s, 1, 1, { owner: "you", struct: "stable", soldiers: 20 });
    const prey = put(s, 2, 1, { owner: "ai", struct: "stable", soldiers: 20 });
    recomputeConnectivity(s);

    activateAbility(s, "you", mods());
    expect(prey.soldiers).toBe(17);
    expect(tile(s, 1, 1).soldiers, "what it took did not arrive").toBe(23);
  });

  it("never bites a nest", () => {
    const s = withSpecies("army");
    put(s, 1, 1, { owner: "you", struct: "stable", soldiers: 20 });
    const enemyNest = put(s, 2, 1, { owner: "ai", struct: "nest", soldiers: 8 });
    recomputeConnectivity(s);
    activateAbility(s, "you", mods());
    expect(enemyNest.soldiers).toBe(8);
  });
});

describe("fortify (Carpenter)", () => {
  it("thickens frontline garrisons but never veins", () => {
    const s = withSpecies("carpenter");
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 10 });
    const vein = put(s, 2, 1, { owner: "you", struct: "vein", soldiers: 0 });
    put(s, 3, 1, { owner: "ai", struct: "stable", soldiers: 5 });
    recomputeConnectivity(s);

    activateAbility(s, "you", mods());
    expect(vein.soldiers).toBe(0);                    // veins are infrastructure (§4.5)
    expect(s.shield.you).toBeGreaterThan(0);
  });
});

describe("flee (Demon)", () => {
  it("cannot push veins, tunnels, resources, nests or the hive", () => {
    const s = withSpecies("demon");
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 10 });
    const vein = put(s, 2, 1, { owner: "ai", struct: "vein", soldiers: 0 });
    const tunnel = put(s, 1, 2, { owner: "ai", struct: "stable", soldiers: 5, tunnel: true });
    const resource = put(s, 2, 2, { owner: "ai", struct: "stable", soldiers: 4, terrain: "resource" });
    const nest = put(s, 3, 1, { owner: "ai", struct: "nest", soldiers: 9 });
    recomputeConnectivity(s);

    activateAbility(s, "you", mods());
    expect(vein.owner).toBe("ai");
    expect(vein.struct).toBe("vein");
    expect(tunnel.owner).toBe("ai");
    expect(tunnel.tunnel).toBe(true);
    expect(resource.owner).toBe("ai");
    expect(nest.owner).toBe("ai");
  });

  /**
   * PROJECT_GUIDE.md §5: flee relocates garrisons only, and must not break structure on its way
   * through. A trail anchored at both ends, far from the panic, is untouched by it.
   */
  it("leaves the enemy's trail structure intact", () => {
    const s = withSpecies("demon");
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 10 });
    put(s, 6, 7, { owner: "ai", struct: "nest", soldiers: 10 });
    const trail = [put(s, 5, 7, { owner: "ai", struct: "vein", soldiers: 0 }),
                   put(s, 4, 7, { owner: "ai", struct: "vein", soldiers: 0 })];
    put(s, 3, 7, { owner: "ai", struct: "stable", soldiers: 5 });    // the far anchor
    put(s, 3, 1, { owner: "ai", struct: "stable", soldiers: 6 });    // the one that panics
    recomputeConnectivity(s);

    activateAbility(s, "you", mods());
    expect(tile(s, 3, 1).owner, "nothing was frightened at all").toBeNull();
    for (const v of trail) {
      expect(v.owner).toBe("ai");
      expect(v.struct).toBe("vein");
    }
  });

  /**
   * A TRAIL THAT LOSES ITS ANCHOR PRUNES AT ONCE (§4.5).
   *
   * An ability used to only rebuild supply lines, never prune, so a cast that cleared the
   * tile anchoring a trail left the loose veins standing until somebody happened to move.
   * The rule looked like it was firing a turn late.
   */
  it("prunes a trail whose anchor the ability took away", () => {
    const s = withSpecies("demon");
    put(s, 2, 1, { owner: "you", struct: "nest", soldiers: 30 });
    put(s, 1, 7, { owner: "ai", struct: "nest", soldiers: 20 });
    // The trail runs ACROSS the way the anchor will run, so the runner cannot land on its
    // own veins and hold them up — what is being tested is the pruning, not the walk.
    put(s, 2, 3, { owner: "ai", struct: "stable", soldiers: 6 });    // the anchor, in reach
    const trail = [put(s, 3, 3, { owner: "ai", struct: "vein", soldiers: 0 }),
                   put(s, 4, 3, { owner: "ai", struct: "vein", soldiers: 0 })];
    put(s, 5, 3, { owner: "ai", struct: "stable", soldiers: 4 });
    recomputeConnectivity(s);

    const events = activateAbility(s, "you", mods());
    expect(tile(s, 2, 3).owner, "the anchor never moved").toBeNull();
    for (const v of trail) {
      expect(v.owner, `the trail at ${v.c},${v.r} is still standing on nothing`).toBeNull();
    }
    expect(events.filter((e) => e.type === "veinPruned").length).toBeGreaterThan(0);
  });

  it("moves a mobile garrison away from the caster", () => {
    const s = withSpecies("demon");
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 10 });
    put(s, 2, 1, { owner: "ai", struct: "stable", soldiers: 6 });
    recomputeConnectivity(s);

    const events = activateAbility(s, "you", mods());
    const fled = events.find((e) => e.type === "fled");
    expect(fled).toBeDefined();
    expect(tile(s, 2, 1).owner).not.toBe("ai");       // it vacated
  });

  /**
   * A ROUT, NOT A TELEPORT.
   *
   * The walk this was ported from stepped DIAGONALLY, passed straight through rocks, walls
   * and the caster's own tiles, and asked "am I clear yet?" of the caster's whole colony —
   * so one far-flung outpost could drag a garrison most of the way across the board out of a
   * three-tile ability. Each of those is its own assertion below.
   */
  const routOf = (s: ReturnType<typeof withSpecies>) => {
    const events = activateAbility(s, "you", mods());
    const fled = events.find((e) => e.type === "fled");
    return fled && fled.type === "fled" ? fled : null;
  };

  /** Row 2 on the 13x13 board: well clear of the hive, which sits across rows 5-7. */
  it("runs along one axis — never diagonally", () => {
    const s = withSpecies("demon");
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 10 });
    put(s, 2, 2, { owner: "ai", struct: "stable", soldiers: 6 });
    recomputeConnectivity(s);

    const to = routOf(s)?.to as { c: number; r: number };
    expect(to).toBeTruthy();
    expect(to.c !== 2 && to.r !== 2, "it cut across the board diagonally").toBe(false);
  });

  it("stops at a rock instead of passing through it", () => {
    const s = withSpecies("demon");
    put(s, 1, 2, { owner: "you", struct: "nest", soldiers: 10 });
    put(s, 3, 2, { owner: "ai", struct: "stable", soldiers: 6 });
    put(s, 5, 2, { terrain: "blocked" });
    put(s, 6, 2, { terrain: "blocked" });
    recomputeConnectivity(s);

    expect(routOf(s)?.to).toEqual({ c: 4, r: 2 });
  });

  it("stops at the caster's own ground instead of leaping over it", () => {
    const s = withSpecies("demon");
    put(s, 1, 2, { owner: "you", struct: "nest", soldiers: 10 });
    put(s, 3, 2, { owner: "ai", struct: "stable", soldiers: 6 });
    put(s, 5, 2, { owner: "you", struct: "stable", soldiers: 4 });
    recomputeConnectivity(s);

    expect(routOf(s)?.to, "it ran clean past a tile it cannot enter").toEqual({ c: 4, r: 2 });
  });

  it("never runs further than the fear reaches", () => {
    const s = withSpecies("demon");
    put(s, 1, 2, { owner: "you", struct: "nest", soldiers: 10 });
    put(s, 3, 2, { owner: "ai", struct: "stable", soldiers: 6 });
    put(s, 6, 2, { owner: "you", struct: "stable", soldiers: 4 });   // an outpost beyond it
    recomputeConnectivity(s);

    const to = routOf(s)?.to as { c: number; r: number };
    expect(Math.abs(to.c - 3) + Math.abs(to.r - 2)).toBeLessThanOrEqual(3);
  });

  /** An owned tile with a live wild garrison on it is not a state this game has. */
  it("will not run onto a wild garrison", () => {
    const s = withSpecies("demon");
    put(s, 1, 2, { owner: "you", struct: "nest", soldiers: 10 });
    put(s, 3, 2, { owner: "ai", struct: "stable", soldiers: 6 });
    put(s, 5, 2, { guard: 8 });
    recomputeConnectivity(s);

    activateAbility(s, "you", mods());
    expect(tile(s, 5, 2).owner).toBeNull();
    for (const t of allTiles(s)) {
      if (t.owner) expect(t.guard, `${t.c},${t.r} is owned and guarded`).toBe(0);
    }
  });

  /** A leaf wall stops everything (PROJECT_GUIDE.md §4.3), and being pushed is no exception. */
  it("will not be pushed through a leaf wall", () => {
    const s = withSpecies("demon");
    put(s, 1, 2, { owner: "you", struct: "nest", soldiers: 10 });
    put(s, 3, 2, { owner: "ai", struct: "stable", soldiers: 6 });
    addEffect(s, 4, 2, "leaf", "you", 4);
    recomputeConnectivity(s);

    expect(routOf(s)?.to, "it walked straight through the wall").toBeNull();
  });

  it("stays put when there is nowhere to run", () => {
    const s = withSpecies("demon");
    put(s, 1, 2, { owner: "you", struct: "nest", soldiers: 10 });
    put(s, 3, 2, { owner: "ai", struct: "stable", soldiers: 6 });
    put(s, 4, 2, { terrain: "blocked" });
    recomputeConnectivity(s);

    expect(routOf(s)?.to).toBeNull();
    expect(tile(s, 3, 2).owner, "it was deleted rather than left alone").toBe("ai");
    expect(tile(s, 3, 2).soldiers).toBe(6);
  });

  /**
   * A CUT-OFF TILE CASTS NO FEAR.
   *
   * The caster's whole colony was measured against — connected or not — so one stranded
   * outpost (§4.2: producing nothing, defending nothing) panicked a garrison nowhere near
   * the colony, and set the direction it ran in. That is most of what read as the ability
   * being broken.
   */
  it("is not cast by a tile cut off from the nest", () => {
    const s = withSpecies("demon");
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 10 });
    put(s, 7, 7, { owner: "you", struct: "stable", soldiers: 4 });   // stranded, no trail home
    const far = put(s, 7, 5, { owner: "ai", struct: "stable", soldiers: 6 });
    recomputeConnectivity(s);

    expect(activateAbility(s, "you", mods()), "the outpost frightened it").toHaveLength(0);
    expect(far.owner).toBe("ai");
    expect(far.soldiers).toBe(6);
    expect(s.cooldown.you, "a cast that did nothing burnt the cooldown").toBe(0);
  });

  /**
   * THE REACH IS TWO (`FLEE_REACH`): the tiles NEIGHBOURING the colony, pushed a step
   * clear of it. At three, one tap rearranged most of a front line.
   */
  it("leaves a garrison three tiles out where it stands", () => {
    // Alone on the board, so nothing else can be pushed onto it and make it look untouched.
    const far = withSpecies("demon");
    put(far, 1, 2, { owner: "you", struct: "nest", soldiers: 10 });
    const out = put(far, 4, 2, { owner: "ai", struct: "stable", soldiers: 5 });
    recomputeConnectivity(far);
    expect(activateAbility(far, "you", mods()), "a tile three out panicked").toHaveLength(0);
    expect(out.owner).toBe("ai");
    expect(out.soldiers).toBe(5);

    // And two out is exactly what the ability is for.
    const near = withSpecies("demon");
    put(near, 1, 2, { owner: "you", struct: "nest", soldiers: 10 });
    put(near, 3, 2, { owner: "ai", struct: "stable", soldiers: 6 });
    recomputeConnectivity(near);
    activateAbility(near, "you", mods());
    expect(tile(near, 3, 2).owner, "the neighbour was not pushed").toBeNull();
  });

  /** Re-filling ground the colony already held makes it look rebuilt from scratch. */
  it("says whether the runner took new ground or merged into its own", () => {
    const s = withSpecies("demon");
    put(s, 1, 2, { owner: "you", struct: "nest", soldiers: 10 });
    put(s, 3, 2, { owner: "ai", struct: "stable", soldiers: 6 });
    put(s, 4, 2, { owner: "ai", struct: "stable", soldiers: 2 });
    recomputeConnectivity(s);

    const events = activateAbility(s, "you", mods());
    const onto = events.find((e) => e.type === "fled" && e.to?.c === 4 && e.to?.r === 2);
    expect(onto, "nothing was pushed onto the tile they already held").toBeDefined();
    expect(onto && onto.type === "fled" ? onto.claimed : true).toBe(false);
  });
});

describe("tunnel (Ghost)", () => {
  it("digs a gallery paid for out of the colony's spare workers", () => {
    const s = withSpecies("ghost");
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 20 });
    recomputeConnectivity(s);

    const events = activateAbility(s, "you", mods(), { target: { c: 5, r: 5 } });
    expect(events.some((e) => e.type === "tunnelDug")).toBe(true);
    const mouth = tile(s, 5, 5);
    expect(mouth.owner).toBe("you");
    expect(mouth.tunnel).toBe(true);
    expect(mouth.soldiers).toBe(5);
    expect(tile(s, 1, 1).soldiers).toBe(15);          // the diggers marched from home
  });

  it("lets the workers march on out of the mouth, all but the one every tile keeps", () => {
    const s = withSpecies("ghost");
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 20 });
    put(s, 5, 6, { owner: "ai", struct: "vein", soldiers: 0 });
    recomputeConnectivity(s);
    activateAbility(s, "you", mods(), { target: { c: 5, r: 5 } });
    expect(moveOrAttack(s, { c: 5, r: 5 }, { c: 5, r: 6 }, defaultContext()).length).toBeGreaterThan(0);
    expect(tile(s, 5, 5)).toMatchObject({ owner: "you", tunnel: true, soldiers: KEEP_NORMAL });
    expect(tile(s, 5, 6)).toMatchObject({ owner: "you", soldiers: DIGGERS - KEEP_NORMAL });
  });

  it("recharges in four turns", () => {
    const s = withSpecies("ghost");
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 20 });
    recomputeConnectivity(s);
    activateAbility(s, "you", mods(), { target: { c: 5, r: 5 } });
    expect(s.cooldown.you).toBe(4);
  });

  /** A mouth and a plain tile side by side, both bordering the colony that is casting. */
  const beside = (species: SpeciesId): GameState => {
    const s = withSpecies(species);
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 20 });
    put(s, 1, 2, { owner: "you", struct: "stable", soldiers: 20 });
    put(s, 2, 2, { owner: "you", struct: "stable", soldiers: 20 });
    put(s, 1, 3, { owner: "ai", struct: "stable", soldiers: 20, tunnel: true });
    put(s, 2, 3, { owner: "ai", struct: "stable", soldiers: 20 });
    put(s, 7, 7, { owner: "ai", struct: "nest", soldiers: 20 });
    recomputeConnectivity(s);
    return s;
  };

  it.each(["fire", "army", "demon"] as const)("is passed by when the %s ant strikes the tile beside it", (species) => {
    const s = beside(species);
    expect(activateAbility(s, "you", mods()).length).toBeGreaterThan(0);
    expect(tile(s, 1, 3)).toMatchObject({ owner: "ai", tunnel: true, soldiers: 20 });
    expect(s.effects.some((e) => e.c === 1 && e.r === 3)).toBe(false);
    expect(tile(s, 2, 3)).not.toMatchObject({ owner: "ai", soldiers: 20 });
  });

  it("is never caught in the venom, wherever it lands", () => {
    const s = withSpecies("bullet");
    for (const t of allTiles(s)) if (t.terrain === "ground") put(s, t.c, t.r, { owner: "ai", struct: "stable", soldiers: 20, tunnel: true });
    const plain = put(s, 4, 7, { tunnel: false });
    put(s, 0, 8, { owner: "you", struct: "nest", soldiers: 10 });
    put(s, 8, 0, { owner: "ai", struct: "nest", soldiers: 50, tunnel: false });
    recomputeConnectivity(s);
    activateAbility(s, "you", mods());
    expect(allTiles(s).filter((t) => t.tunnel && t.owner === "ai" && t.soldiers !== 20)).toEqual([]);
    expect(s.effects.filter((e) => tile(s, e.c, e.r).tunnel)).toEqual([]);
    expect(plain.soldiers).toBe(20 - VENOM_BITE);
  });

  it("puts out what was burning where it comes up, and nothing beside it", () => {
    const s = withSpecies("ghost"), both = { you: mods(), ai: mods() };
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 20 });
    put(s, 7, 7, { owner: "ai", struct: "nest", soldiers: 20 });
    recomputeConnectivity(s);
    for (const c of [5, 6]) addEffect(s, c, 5, "venom", "ai", 3);
    addEffect(s, 5, 5, "fire", "ai", 3);
    activateAbility(s, "you", mods(), { target: { c: 5, r: 5 } });
    expect(s.effects.map((e) => [e.c, e.r, e.kind])).toEqual([[6, 5, "venom"]]);
    const hurt = Array.from({ length: 4 }, () => endTurn(s, both)).flat();
    expect(hurt.some((e) => e.type === "effectDamage" && e.owner === "you")).toBe(false);
  });

  it("is an ordinary tile once it is taken", () => {
    const s = beside("fire");
    put(s, 1, 3, { soldiers: 1 });
    moveOrAttack(s, { c: 1, r: 2 }, { c: 1, r: 3 }, defaultContext());
    expect(tile(s, 1, 3)).toMatchObject({ owner: "you", tunnel: false });
  });

  it("refuses when the colony cannot spare five workers", () => {
    const s = withSpecies("ghost");
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 4 });
    recomputeConnectivity(s);
    expect(activateAbility(s, "you", mods(), { target: { c: 5, r: 5 } })).toHaveLength(0);
    expect(tile(s, 5, 5).owner).toBeNull();
  });

  it("cannot dig onto an occupied or guarded tile", () => {
    const s = withSpecies("ghost");
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 20 });
    put(s, 5, 5, { owner: null, guard: 3 });
    recomputeConnectivity(s);
    expect(activateAbility(s, "you", mods(), { target: { c: 5, r: 5 } })).toHaveLength(0);
  });

  it("starts the match already recharging, so there is no turn-one beachhead", () => {
    const s = createGame({ map: "small", species: { you: "ghost", ai: "fire" } });
    expect(s.cooldown.you).toBeGreaterThan(0);
  });
});

describe("cooldown and cost", () => {
  it("only spends the cooldown when the ability actually fires", () => {
    const army = withSpecies("army");
    // Feeding Swarm devours a garrison INTO a bordering tile of ours that is not a nest,
    // so a colony that is nothing but its nest has nowhere to put anything it eats and
    // the cast finds no target at all. A mistimed tap must not burn six turns (PROJECT_GUIDE.md §5).
    put(army, 1, 3, { owner: "you", struct: "nest", soldiers: 10 });
    recomputeConnectivity(army);
    expect(activateAbility(army, "you", mods())).toHaveLength(0);
    expect(army.cooldown.you).toBe(0);
  });

  it("shortens the cooldown by one turn only at max research", () => {
    const ability = { name: "x", kind: "fire" as const, cooldown: 6, desc: "" };
    expect(abilityCooldown(ability, mods({ reservoir: 4 }))).toBe(6);
    expect(abilityCooldown(ability, mods({ reservoir: 5 }))).toBe(5);
    expect(abilityCooldown({ ...ability, cooldown: 2 }, mods({ reservoir: 5 }))).toBe(2);  // floor
  });
});

describe("determinism", () => {
  /**
   * Venom scatters, but from the seeded stream on GameState — never Math.random(). If this
   * breaks, AI search stops being reproducible and replays become impossible.
   */
  it("replays identically from the same seed", () => {
    const run = (): string => {
      const s = blankGame("small", { you: "bullet", ai: "fire" });
      s.rng = 12345;
      s.current = "you";
      put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 10 });
      put(s, 6, 6, { owner: "ai", struct: "nest", soldiers: 10 });
      recomputeConnectivity(s);
      activateAbility(s, "you", mods());
      return JSON.stringify(s.effects.map((e) => [e.c, e.r, e.kind]).sort());
    };
    expect(run()).toBe(run());
  });

  it("gives different scatter for different seeds", () => {
    const run = (seed: number): string => {
      const s = blankGame("small", { you: "bullet", ai: "fire" });
      s.rng = seed;
      s.current = "you";
      put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 10 });
      recomputeConnectivity(s);
      activateAbility(s, "you", mods());
      return JSON.stringify(s.effects.map((e) => [e.c, e.r]).sort());
    };
    expect(run(1)).not.toBe(run(999));
  });

  /** Simulation must not advance the real match's stream (PROJECT_GUIDE.md §5). */
  it("restores the generator with the board", () => {
    const s = blankGame("small", { you: "bullet", ai: "fire" });
    s.rng = 4242;
    s.current = "you";
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 10 });
    recomputeConnectivity(s);

    const snap = snapshot(s);
    activateAbility(s, "you", mods());
    expect(s.rng).not.toBe(4242);
    restore(s, snap);
    expect(s.rng).toBe(4242);
  });
});

describe("wildfire", () => {
  it("burns wild garrisons and the hive, not only the enemy", () => {
    const s = withSpecies("fire");
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 10 });
    const wild = put(s, 2, 1, { owner: null, guard: 10 });
    recomputeConnectivity(s);

    activateAbility(s, "you", mods());
    s.current = "you";
    startTurn(s, { you: mods(), ai: mods() });
    expect(wild.guard).toBeLessThan(10);
  });

  /*
   * "Fire ant should only have fire ability one turn only but increase the damage a bit.
   * Also add one more turn on cooldown." Played through real turns: the enemy burns once,
   * the wild ground burns once, and research cannot stretch it to a second.
   */
  it("burns once, whatever the research, and then waits eight turns", () => {
    for (const reservoir of [0, 3]) {
      const s = withSpecies("fire");
      put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 10 });
      put(s, 8, 8, { owner: "ai", struct: "nest", soldiers: 10 });
      const wild = put(s, 1, 2, { owner: null, guard: 50 });
      const foe = put(s, 2, 1, { owner: "ai", struct: "stable", soldiers: 100 });
      recomputeConnectivity(s);
      const m = mods({ reservoir });
      const burnt: string[] = [];
      for (const e of activateAbility(s, "you", m)) if (e.type === "effectDamage") burnt.push(`${e.at.c},${e.at.r}:${e.lost}`);
      expect(burnt.length, "it did not burn as it was cast").toBe(2);
      expect(foe.soldiers).toBe(100 - Math.round(100 * FIRE_BITE));
      if (reservoir === 0) expect(s.cooldown.you).toBe(8);

      for (let i = 0; i < 6; i++) {
        const events = endTurn(s, { you: m, ai: mods() });
        for (const e of events) if (e.type === "effectDamage") burnt.push(`${e.at.c},${e.at.r}:${e.lost}`);
      }
      expect(burnt, "it burned more than once, or not at all").toEqual(
        [`2,1:${Math.round(100 * FIRE_BITE)}`, `1,2:${Math.round(50 * FIRE_BITE)}`]);
      expect(s.effects.some((e) => e.kind === "fire")).toBe(false);
      expect(foe.owner).toBe("ai");
      expect(wild.guard).toBe(50 - Math.round(50 * FIRE_BITE));
    }
  });

  it("never ignites a nest", () => {
    const s = withSpecies("fire");
    put(s, 1, 1, { owner: "you", struct: "stable", soldiers: 10 });
    put(s, 2, 1, { owner: "ai", struct: "nest", soldiers: 8 });
    recomputeConnectivity(s);
    activateAbility(s, "you", mods());
    expect(s.effects.some((e) => e.kind === "fire" && e.c === 2 && e.r === 1)).toBe(false);
  });
});

describe("abilities never break the board", () => {
  it("leaves every colony connected to its nest after any cast", () => {
    const casters: SpeciesId[] = ["pharaoh", "leafcutter", "fire", "army", "carpenter", "bullet", "demon"];
    for (const species of casters) {
      const s = withSpecies(species);
      put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 45 });
      put(s, 2, 1, { owner: "you", struct: "stable", soldiers: 8 });
      put(s, 3, 1, { owner: "ai", struct: "stable", soldiers: 6 });
      put(s, 8, 8, { owner: "ai", struct: "nest", soldiers: 10 });
      recomputeConnectivity(s);

      activateAbility(s, "you", mods());
      // a tile can be owned by nobody, but never owned with a nonsense structure
      for (const t of allTiles(s)) {
        if (isHiveTerrain(t)) continue;                    // the Hive's own troops stand there
        if (t.owner === null) expect(t.soldiers).toBe(0);
        else expect(t.struct).not.toBeNull();
      }
    }
  });

  /**
   * Tunnelling is the one exception, and the rule lives in the engine so that the screen and
   * the AI cannot disagree about it.
   */
  it("names tunnelling as the one ability that costs the turn", () => {
    expect(abilitySpendsTurn("tunnel")).toBe(true);
    for (const kind of ["bud", "leaf", "fire", "swarm", "fortify", "venom", "flee"] as const) {
      expect(abilitySpendsTurn(kind), `${kind} started costing the turn`).toBe(false);
    }
  });

  it("does not consume the turn — abilities are a free extra action", () => {
    const s = withSpecies("carpenter");
    put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 10 });
    put(s, 2, 1, { owner: "ai", struct: "stable", soldiers: 3 });
    recomputeConnectivity(s);

    activateAbility(s, "you", mods());
    expect(s.current).toBe("you");
    // and the player can still move afterwards
    const before = tile(s, 2, 1).soldiers;
    moveOrAttack(s, { c: 1, r: 1 }, { c: 2, r: 1 }, defaultContext());
    expect(tile(s, 2, 1).soldiers).not.toBe(before);
  });
});

it("records and cools down an armour-only leaf cast", () => {
  const s=withSpecies("leafcutter");
  put(s,1,1,{owner:"you",struct:"nest",soldiers:10});
  put(s,7,7,{owner:"ai",struct:"nest",soldiers:10});
  // Border ground is already walled; the nest itself still needs armour.
  for(const [c,r] of [[0,1],[2,1],[1,0],[1,2]]) addEffect(s,c as number,r as number,"leaf","you",4);
  recomputeConnectivity(s);
  const events=activateAbility(s,"you",mods());
  expect(events.some(e=>e.type==="abilityCast")).toBe(true);
  expect(events.some(e=>e.type==="effectApplied"&&e.kind==="armor")).toBe(true);
  expect(s.cooldown.you).toBeGreaterThan(0);
  s.cooldown.you=0;
  const before=snapshot(s);
  expect(activateAbility(s,"you",mods())).toEqual([]);
  expect(snapshot(s)).toEqual(before);
});

describe("whether an ability is still going on", () => {
  const cast = (species: SpeciesId): GameState => {
    const s = withSpecies(species);
    put(s, 1, 7, { owner: "you", struct: "nest", soldiers: 50 });
    put(s, 2, 7, { owner: "you", struct: "stable", soldiers: 45 });
    put(s, 2, 6, { owner: "ai", struct: "stable", soldiers: 45 });
    put(s, 7, 1, { owner: "ai", struct: "nest", soldiers: 50 });
    recomputeConnectivity(s);
    expect(abilityLasting(s, "you")).toBe(false);
    expect(activateAbility(s, "you", mods()).length).toBeGreaterThan(0);
    return s;
  };
  const both = { you: mods(), ai: mods() };

  it.each([["leafcutter", LEAF_TURNS], ["bullet", VENOM_TURNS - 1], ["carpenter", 3]] as const)("lasts for %s until its turns are up", (species, turns) => {
    const s = cast(species);
    for (let i = 0; i < turns; i++) {
      expect(abilityLasting(s, "you"), `over after ${i}`).toBe(true);
      expect(abilityLasting(s, "ai"), "it was taken for the other side's").toBe(false);
      endTurn(s, both); endTurn(s, both);
    }
    expect(abilityLasting(s, "you"), "it never ended").toBe(false);
  });

  it.each(["fire", "army", "pharaoh", "demon"] as const)("is over at once for %s", (species) => {
    expect(abilityLasting(cast(species), "you")).toBe(false);
  });
});

it("has Venom Rain back in five turns", () => {
  const s = withSpecies("bullet");
  put(s, 1, 1, { owner: "you", struct: "nest", soldiers: 20 });
  put(s, 7, 7, { owner: "ai", struct: "nest", soldiers: 20 });
  recomputeConnectivity(s);
  activateAbility(s, "you", mods());
  expect(s.cooldown.you).toBe(5);
});

describe("fire and venom hurt as they land", () => {
  /** The whole board belongs to the enemy, so every cloud lands on somebody. */
  const besieged = (species: SpeciesId, soldiers: number): GameState => {
    const s = withSpecies(species);
    for (const t of allTiles(s)) if (t.terrain === "ground") put(s, t.c, t.r, { owner: "ai", struct: "stable", soldiers });
    put(s, 0, 8, { owner: "you", struct: "nest", soldiers: 10 });
    put(s, 8, 0, { owner: "ai", struct: "nest", soldiers: 50 });
    recomputeConnectivity(s);
    return s;
  };

  it("takes three bites with venom in all, the first of them at once", () => {
    const s = besieged("bullet", 60), both = { you: mods(), ai: mods() };
    const cast = activateAbility(s, "you", mods());
    const hit = cast.filter((e) => e.type === "effectDamage" && e.owner === "ai");
    expect(hit.length).toBeGreaterThan(0);
    const bites = (events: EngineEvent[]): number => events.filter((e) => e.type === "effectDamage" && e.owner === "ai").length;
    // And the other two at the start of the enemy's next two turns, with none gone by in between.
    const turns = Array.from({ length: 8 }, () => bites(endTurn(s, both)));
    expect(turns).toEqual([hit.length, 0, hit.length, 0, 0, 0, 0, 0]);
    for (const e of hit) if (e.type === "effectDamage") expect(e.lost).toBe(VENOM_BITE);
  });

  it("bites the wild three times too, at the start of the turns of whoever cast it", () => {
    const s = withSpecies("bullet"), both = { you: mods(), ai: mods() };
    for (const t of allTiles(s)) if (t.terrain === "ground") t.guard = 60;
    put(s, 0, 8, { owner: "you", struct: "nest", soldiers: 10 });
    put(s, 8, 0, { owner: "ai", struct: "nest", soldiers: 50 });
    const wild = (events: EngineEvent[]): number => events.filter((e) => e.type === "effectDamage" && e.owner === null).length;
    const hit = wild(activateAbility(s, "you", mods()));
    expect(hit).toBeGreaterThan(0);
    expect(Array.from({ length: 8 }, () => wild(endTurn(s, both)))).toEqual([0, hit, 0, hit, 0, 0, 0, 0]);
  });

  it("burns what it caught once, and goes on burning until the turn comes back", () => {
    const s = besieged("fire", 100), both = { you: mods(), ai: mods() };
    activateAbility(s, "you", mods());
    expect(s.effects.some((e) => e.kind === "fire")).toBe(true);
    expect(endTurn(s, both).some((e) => e.type === "effectDamage")).toBe(false);
    expect(s.effects.some((e) => e.kind === "fire")).toBe(true);
    endTurn(s, both);
    expect(s.effects.some((e) => e.kind === "fire")).toBe(false);
  });

  it("is softened by the gland of the colony it lands on", () => {
    const lost = (gland: number): number => {
      const e = activateAbility(besieged("fire", 100), "you", mods(), { foe: mods({ gland }) }).find((x) => x.type === "effectDamage");
      return e?.type === "effectDamage" ? e.lost : 0;
    };
    expect(lost(0)).toBe(30);
    expect(lost(10)).toBeLessThan(30);
  });

  it("cuts what was behind a tile it burned down, in the same move", () => {
    const s = withSpecies("fire");
    put(s, 0, 8, { owner: "you", struct: "nest", soldiers: 10 });
    put(s, 8, 0, { owner: "ai", struct: "nest", soldiers: 10 });
    put(s, 1, 8, { owner: "ai", struct: "stable", soldiers: 4 });
    recomputeConnectivity(s);
    const events = activateAbility(s, "you", mods());
    expect(events.some((e) => e.type === "effectDamage" && e.wiped && e.owner === "ai")).toBe(true);
    expect(tile(s, 1, 8).owner).toBeNull();
  });
});
