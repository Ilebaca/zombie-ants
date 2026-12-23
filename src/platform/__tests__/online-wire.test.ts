/** What the server will believe about a stranger. */
import { describe, expect, it } from "vitest";
import { combatPower } from "../../engine";
import { loadoutFrom, plainName, readLoadout } from "../online/loadout";
import { MAX_MESSAGE, readClient, readMove } from "../online/wire";
import { defaultProfile, modsFrom } from "../profile";
import type { Profile } from "../profile";

const profile = (over: Partial<Profile> = {}): Profile => ({ ...defaultProfile(), name: "Ada", ...over });
const read = (m: unknown) => readClient(JSON.stringify(m));

describe("messages", () => {
  it("reads a move only if it is on the board", () => {
    expect(readMove({ do: "move", from: { c: 0, r: 0, x: 1 }, to: { c: 1, r: 0 }, extra: 1 }))
      .toEqual({ do: "move", from: { c: 0, r: 0 }, to: { c: 1, r: 0 } });
    for (const bad of [null, 3, {}, { do: "win" }, { do: "move", to: { c: 0, r: 0 } },
      { do: "rally", to: { c: -1, r: 0 } }, { do: "rally", to: { c: 0.5, r: 0 } },
      { do: "rally", to: { c: 99, r: 0 } }, { do: "ability", at: "here" }]) expect(readMove(bad)).toBeNull();
  });

  it("refuses anything it does not know, and anything too long", () => {
    expect(read({ t: "resign", match: "m", winner: 1 })).toEqual({ t: "resign", match: "m" });
    for (const bad of [[], "x", { t: "over" }, { t: "resign" }, { t: "move", match: "m", n: -1, move: { do: "end" } },
      { t: "find", entry: { species: "toString", shape: "wedge", loadout: {} } },
      { t: "find", entry: { species: "fire", shape: "constructor", loadout: {} } }]) expect(read(bad)).toBeNull();
    expect(read({ t: "people", q: "x".repeat(MAX_MESSAGE) })).toBeNull();
    expect(readClient("{")).toBeNull();
  });
});

describe("a loadout", () => {
  it("fights exactly as the save it came from does", () => {
    const mine = profile({ research: { fire: { level: 3, tracks: {} } } as unknown as Profile["research"] });
    const fighter = readLoadout(JSON.parse(JSON.stringify(loadoutFrom(mine, "fire"))), "fire");
    expect(fighter?.mods).toEqual(modsFrom(mine, "fire"));
    expect(fighter?.power).toBe(combatPower("fire", modsFrom(mine, "fire")).total);
  });

  it("cannot claim more than the game has", () => {
    const hill = Object.fromEntries(Object.keys(profile().hill).map((k) => [k, 9999])) as Profile["hill"];
    const research = { fire: { level: 9999, tracks: {} } } as unknown as Profile["research"];
    const mods = readLoadout(loadoutFrom(profile({ hill, research }), "fire"), "fire")!.mods;
    for (const [key, value] of Object.entries(mods)) expect(value, key).toBeLessThanOrEqual(100);
    expect(readLoadout(loadoutFrom(profile(), "demon"), "demon"), "never unlocked").toBeNull();
    expect(readLoadout("rubbish", "fire")).not.toBeNull();
  });

  it("only wears a look it owns", () => {
    expect(readLoadout({ ...loadoutFrom(profile(), "fire"), look: { fire: "nope" }, skins: ["nope"] }, "fire")?.look).toBeNull();
  });

  it("shows a stranger a name fit to be seen", () => {
    expect(plainName("  Ada \u202e\n Ant ")).toBe("Ada Ant");
    for (const bad of ["", "\u200b", "sh1t", "F.U.C.K", "n1gg4"]) expect(plainName(bad)).toBe("Commander");
    expect(plainName("Šećer Ñandú")).toBe("Šećer Ñandú");
    expect(plainName("x".repeat(50))).toHaveLength(18);
  });
});
