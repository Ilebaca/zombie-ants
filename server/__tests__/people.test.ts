/** The one thing the server writes down. */
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FORM, FRIEND_MAX } from "../../src/platform/friends";
import { weekOf } from "../../src/platform/standings";
import { People } from "../people";

const person = (id: string, name = id, colony = 100) => ({ id, name, colony, species: "fire" as const, avatar: null });
const stocked = (...ids: string[]): People => {
  const people = new People();
  for (const id of ids) people.save(person(id));
  return people;
};

describe("people", () => {
  it("keeps everybody and their friends through a restart", () => {
    const dir = mkdtempSync(join(tmpdir(), "ants-"));
    try {
      const before = new People(join(dir, "people.db"));
      before.save(person("a")); before.save(person("b", "Bo", 700));
      before.ask("a", "b"); before.answer("b", "a", true);
      before.close();
      const after = new People(join(dir, "people.db"));
      expect(after.friendsOf("a")).toEqual([expect.objectContaining({ id: "b", name: "Bo", colony: 700 })]);
      after.close();
    } finally { rmSync(dir, { recursive: true }); }
  });

  it("leaves nothing behind of somebody who deleted their account", () => {
    const people = stocked("a", "b", "c");
    people.ask("a", "b"); people.answer("b", "a", true); people.ask("c", "a"); people.ask("a", "c");
    people.ask("a", "c");
    people.forget("a");
    expect(people.get("a")).toBeNull();
    expect([...people.friendsOf("b"), ...people.asksTo("c"), ...people.asksFrom("c")]).toEqual([]);
  });

  it("lets go of somebody who has not played for a year, and nobody sooner", () => {
    const people = stocked("a");
    people.prune(Date.now() + 364 * 86_400_000);
    expect(people.get("a")).not.toBeNull();
    people.prune(Date.now() + 366 * 86_400_000);
    expect(people.get("a")).toBeNull();
  });

  it("reads a search as text, never as a pattern, and never offers yourself", () => {
    const people = stocked("Ada", "Adam", "100%");
    expect(people.search("ada", "Ada").map((p) => p.id)).toEqual(["Adam"]);
    expect(people.search("%", "Ada").map((p) => p.id)).toEqual(["100%"]);
    expect(people.search("'; DROP TABLE people; --", "Ada")).toEqual([]);
    expect(people.get("Ada")).not.toBeNull();
  });

  it("only makes friends of two people who both said so", () => {
    const people = stocked("a", "b");
    people.answer("b", "a", true);
    expect(people.areFriends("a", "b"), "nobody had asked").toBe(false);
    people.ask("a", "b");
    people.answer("a", "b", true);
    expect(people.areFriends("a", "b"), "they answered their own request").toBe(false);
    people.answer("b", "a", false);
    expect(people.asksTo("b")).toEqual([]);
    expect(people.areFriends("a", "b")).toBe(false);
    // Asking somebody who has asked you is agreeing.
    people.ask("a", "b"); people.ask("b", "a");
    expect(people.areFriends("a", "b") && people.areFriends("b", "a")).toBe(true);
    expect(people.asksTo("a").concat(people.asksTo("b"))).toEqual([]);
    people.unfriend("b", "a");
    expect(people.areFriends("a", "b") || people.areFriends("b", "a")).toBe(false);
  });

  it("holds a list to its length, and nobody can ask everybody", () => {
    const ids = Array.from({ length: FRIEND_MAX + 2 }, (_, i) => `p${i}`);
    const people = stocked("me", ...ids);
    for (const id of ids) people.ask("me", id);
    expect(people.asksFrom("me")).toHaveLength(30);
    for (const id of ids) { people.ask(id, "me"); people.answer("me", id, true); }
    expect(people.friendsOf("me")).toHaveLength(FRIEND_MAX);
    people.ask("me", "nobody"); people.ask("me", "me");
    expect(people.asksFrom("me").every((p) => ids.includes(p.id))).toBe(true);
  });
});

describe("the score between two players", () => {
  it("is each one's own way round, newest first, and goes with whoever deletes their account", () => {
    const people = stocked("a", "b", "c");
    expect(people.between("a", "b")).toEqual({ won: 0, lost: 0, form: [], last: null });
    for (let i = 0; i < 12; i++) people.beat("a", "b", 1000 + i);
    people.beat("b", "a", 2000);
    people.beat("c", "a", 3000);
    expect(people.between("a", "b")).toEqual({ won: 12, lost: 1, form: [false, ...Array(FORM - 1).fill(true)], last: 2000 });
    expect(people.between("b", "a")).toMatchObject({ won: 1, lost: 12 });
    people.ask("a", "b"); people.answer("b", "a", true);
    expect(people.friendsOf("a")[0]).toMatchObject({ id: "b", won: 12, lost: 1 });
    people.forget("b");
    people.save(person("b"));
    expect(people.between("a", "b").won).toBe(0);
    people.beat("a", "nobody");
  });
});

describe("the leaderboards", () => {
  it("are best first, count everybody, and leave out whoever has no score", () => {
    const people = new People();
    for (const [id, colony, climb] of [["a", 300, 0], ["b", 900, 50], ["c", 500, 80]] as const) people.save(person(id, id, colony), { climb, week: 0, weekColony: 0, weekClimb: 0 });
    const colony = people.standings("colony", "all", "c"), climb = people.standings("climb", "all", "a");
    expect(colony.top.map((p) => [p.id, p.score])).toEqual([["b", 900], ["c", 500], ["a", 300]]);
    expect([colony.total, colony.above]).toEqual([3, 1]);
    expect(climb.top.map((p) => [p.id, p.score])).toEqual([["c", 80], ["b", 50]]);
    expect([climb.total, climb.above]).toEqual([2, 2]);
    people.save(person("a", "a", 300), { climb: 200, week: 0, weekColony: 0, weekClimb: 0 });
    expect(people.standings("climb", "all", "a").top[0]!.id).toBe("a");
  });

  it("of this week have only this week on them", () => {
    const people = new People(), now = weekOf();
    people.save(person("a", "a", 9000), { climb: 900, week: now, weekColony: 50, weekClimb: 0 });
    people.save(person("b", "b", 100), { climb: 90, week: now, weekColony: 80, weekClimb: 70 });
    people.save(person("c", "c", 100), { climb: 90, week: now - 7 * 86_400_000, weekColony: 5000, weekClimb: 800 });
    const colony = people.standings("colony", "week", "a"), climb = people.standings("climb", "week", "c");
    expect(colony.top.map((p) => [p.id, p.score])).toEqual([["b", 80], ["a", 50]]);
    expect([colony.total, colony.above]).toEqual([2, 1]);
    expect(climb.top.map((p) => [p.id, p.score])).toEqual([["b", 70]]);
    expect([climb.total, climb.above]).toEqual([1, 1]);
  });

  it("open a database from before there were any", () => {
    const dir = mkdtempSync(join(tmpdir(), "ants-")), at = join(dir, "people.db");
    try {
      const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
      const old = new DatabaseSync(at);
      old.exec("CREATE TABLE people (id TEXT PRIMARY KEY, name TEXT NOT NULL, colony INTEGER NOT NULL, species TEXT NOT NULL, avatar TEXT, seen INTEGER NOT NULL)");
      old.exec("INSERT INTO people VALUES ('a', 'Ana', 700, 'fire', NULL, 1)");
      old.close();
      const people = new People(at);
      expect(people.standings("colony", "all", "a").top.map((p) => p.name)).toEqual(["Ana"]);
      expect(people.standings("climb", "all", "a").total).toBe(0);
      people.close();
    } finally { rmSync(dir, { recursive: true }); }
  });
});
