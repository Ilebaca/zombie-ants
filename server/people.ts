/**
 * WHO PLAYS HERE, AND WHO KNOWS WHOM. The one thing the server writes down.
 *
 * A player is a name, a colony and the hash of a secret only their phone has. Nothing in
 * this file is an email, a password or a device.
 */
import { createRequire } from "node:module";
import type { DatabaseSync } from "node:sqlite";
import { FORM, FRIEND_MAX, FRIEND_RESULTS } from "../src/platform/friends";
import type { Person, Rivalry } from "../src/platform/friends";
import { isNamed, nameKey, spareName } from "../src/platform/names";
import { BOARD_SIZE, rivalNames, weekOf } from "../src/platform/standings";
import { seasonOf } from "../src/platform/ranked";
import type { Board, Period, RealStandings } from "../src/platform/standings";
import type { SpeciesId } from "../src/engine";
import type { Scores } from "../src/platform/online/loadout";
import { Stats } from "./stats";

// Asked for by name at run time: the test runner's bundler is older than this module and
// takes the `node:` off the front of an import of it.
const sqlite = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");

const NO_SCORES: Scores = { climb: 0, week: 0, weekColony: 0, weekClimb: 0, season: 0, ranked: 0 };

/** The day somebody first came, in UTC. */
const today = (now = Date.now()): string => new Date(now).toISOString().slice(0, 10);

interface Row { id: string; name: string; colony: number; species: string; avatar: string | null }
const personOf = (row: Row): Person => ({
  id: row.id, name: row.name, colony: row.colony, species: row.species as SpeciesId, avatar: row.avatar,
});

/** Requests one player may have waiting, so nobody can ask the whole server. */
const ASKS_MAX = 30;

export class People {
  private readonly db: DatabaseSync;
  readonly stats: Stats;

  constructor(path = ":memory:") {
    this.db = new sqlite.DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS people (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, colony INTEGER NOT NULL,
        species TEXT NOT NULL, avatar TEXT, seen INTEGER NOT NULL,
        climb INTEGER NOT NULL DEFAULT 0, joined TEXT NOT NULL DEFAULT '',
        week INTEGER NOT NULL DEFAULT 0, week_colony INTEGER NOT NULL DEFAULT 0, week_climb INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS people_name ON people (name COLLATE NOCASE);
      CREATE TABLE IF NOT EXISTS friends (
        a TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
        b TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
        since INTEGER NOT NULL, PRIMARY KEY (a, b)
      );
      CREATE TABLE IF NOT EXISTS asks (
        "from" TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
        "to" TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
        at INTEGER NOT NULL, PRIMARY KEY ("from", "to")
      );
      CREATE TABLE IF NOT EXISTS battles (
        at INTEGER NOT NULL,
        winner TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
        loser TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS battles_between ON battles (winner, loser, at);
      CREATE INDEX IF NOT EXISTS battles_lost ON battles (loser);
      CREATE INDEX IF NOT EXISTS asks_to ON asks ("to");
    `);
    // An older database has everybody in it, and none of what has been kept since.
    const columns = this.db.prepare("PRAGMA table_info(people)").all() as unknown as Array<{ name: string }>;
    for (const [name, kind] of [
      ["climb", "INTEGER NOT NULL DEFAULT 0"], ["joined", "TEXT NOT NULL DEFAULT ''"], ["week", "INTEGER NOT NULL DEFAULT 0"],
      ["week_colony", "INTEGER NOT NULL DEFAULT 0"], ["week_climb", "INTEGER NOT NULL DEFAULT 0"],
      ["season", "INTEGER NOT NULL DEFAULT 0"], ["ranked", "INTEGER NOT NULL DEFAULT 0"],
    ] as const) {
      if (!columns.some((c) => c.name === name)) this.db.exec(`ALTER TABLE people ADD COLUMN ${name} ${kind}`);
    }
    this.db.exec(`
      CREATE INDEX IF NOT EXISTS people_colony ON people (colony);
      CREATE INDEX IF NOT EXISTS people_climb ON people (climb);
      CREATE INDEX IF NOT EXISTS people_joined ON people (joined);
      CREATE INDEX IF NOT EXISTS people_week ON people (week);
      CREATE INDEX IF NOT EXISTS people_ranked ON people (season, ranked);
    `);
    if (!columns.some((c) => c.name === "name_key")) this.settleNames();
    this.db.exec("CREATE UNIQUE INDEX IF NOT EXISTS people_name_key ON people (name_key)");
    this.stats = new Stats(this.db);
  }

  /** From before names were anybody's: whoever was here first keeps theirs, and the rest get a number. */
  private settleNames(): void {
    this.db.exec("BEGIN; ALTER TABLE people ADD COLUMN name_key TEXT");
    const rows = this.db.prepare("SELECT id, name FROM people ORDER BY rowid").all() as unknown as Array<{ id: string; name: string }>;
    const everybody = new Set(rows.map((r) => nameKey(r.name))), given = new Set<string>();
    const set = this.db.prepare("UPDATE people SET name = ?, name_key = ? WHERE id = ?");
    for (const row of rows) {
      const theirs = isNamed(row.name) && !given.has(nameKey(row.name));
      // Not one that somebody further down the list is about to keep.
      const name = theirs ? row.name : spareName(row.name, (n) => given.has(nameKey(n)) || everybody.has(nameKey(n)));
      given.add(nameKey(name));
      set.run(name, nameKey(name), row.id);
    }
    this.db.exec("COMMIT");
  }

  /** Whose name it is, or null while it is nobody's. */
  private holder(name: string): string | null {
    return (this.db.prepare("SELECT id FROM people WHERE name_key = ?").get(nameKey(name)) as { id: string } | undefined)?.id ?? null;
  }

  /** What `id` is called when they would like to be `wanted`: that, or what they were, or near it. */
  private nameFor(id: string, wanted: string): string {
    const holder = this.holder(wanted);
    if (isNamed(wanted) && (holder === null || holder === id)) return wanted;
    return this.get(id)?.name ?? spareName(wanted, (n) => this.holder(n) !== null);
  }

  /** Call them this from now on. False when somebody else is. */
  rename(id: string, name: string): boolean {
    if (this.nameFor(id, name) !== name) return false;
    this.db.prepare("UPDATE people SET name = ?, name_key = ? WHERE id = ?").run(name, nameKey(name), id);
    return true;
  }

  /** The ones of these that cannot be had, because somebody has them. */
  taken(names: readonly string[]): string[] { return names.filter((n) => !isNamed(n) || this.holder(n) !== null); }

  /** Everything about them, today. Gives back the name they have, which may not be the one they asked for. */
  save(person: Person, scores: Scores = NO_SCORES): string {
    const name = this.nameFor(person.id, person.name);
    this.db.prepare(`
      INSERT INTO people (id, name, name_key, colony, species, avatar, climb, week, week_colony, week_climb, season, ranked, seen, joined)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET name = excluded.name, name_key = excluded.name_key, colony = excluded.colony,
        species = excluded.species, avatar = excluded.avatar, climb = excluded.climb, week = excluded.week,
        week_colony = excluded.week_colony, week_climb = excluded.week_climb,
        season = excluded.season, ranked = excluded.ranked, seen = excluded.seen
    `).run(person.id, name, nameKey(name), person.colony, person.species, person.avatar ?? null,
      scores.climb, scores.week, scores.weekColony, scores.weekClimb, scores.season, scores.ranked, Date.now(), today());
    return name;
  }

  get(id: string): Person | null {
    const row = this.db.prepare("SELECT * FROM people WHERE id = ?").get(id) as Row | undefined;
    return row ? personOf(row) : null;
  }

  /** Anybody whose name has this in it, most recently here first. Never yourself. */
  search(q: string, me: string): Person[] {
    const like = `%${q.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const rows = this.db.prepare(
      "SELECT * FROM people WHERE id <> ? AND name LIKE ? ESCAPE '\\' ORDER BY seen DESC LIMIT ?",
    ).all(me, like, FRIEND_RESULTS) as unknown as Row[];
    return rows.map(personOf);
  }

  /** One leaderboard: the best on it, how many there are, and how many are above `me`. */
  standings(board: Board, period: Period, me: string): RealStandings {
    // The column is one of five names of our own, never anything a phone sent.
    const score = board === "ranked" ? "ranked" : period === "week" ? (board === "climb" ? "week_climb" : "week_colony") : board === "climb" ? "climb" : "colony";
    // Nobody's last week is on this week's board.
    const on = `${score} > ?` + (board === "ranked" ? ` AND season = ${seasonOf()}` : period === "week" ? ` AND week = ${weekOf()}` : "");
    const count = (above: number): number =>
      (this.db.prepare(`SELECT COUNT(*) AS n FROM people WHERE ${on}`).get(above) as { n: number }).n;
    const rows = this.db.prepare(
      `SELECT *, ${score} AS score FROM people WHERE ${on} ORDER BY ${score} DESC, id LIMIT ?`,
    ).all(0, BOARD_SIZE) as unknown as Array<Row & { score: number }>;
    const mine = this.db.prepare(`SELECT ${score} AS score FROM people WHERE id = ? AND ${on}`).get(me, 0) as { score: number } | undefined;
    return {
      board, period, total: count(0), above: count(mine?.score ?? 0), taken: this.taken(rivalNames()),
      top: rows.map((r) => ({ id: r.id, name: r.name, species: r.species as SpeciesId, avatar: r.avatar, score: r.score })),
    };
  }

  friendsOf(id: string): Array<Person & Rivalry & { since: number; seen: number }> {
    const rows = this.db.prepare(
      "SELECT p.*, f.since FROM friends f JOIN people p ON p.id = f.b WHERE f.a = ? ORDER BY p.colony DESC",
    ).all(id) as unknown as Array<Row & { since: number; seen: number }>;
    return rows.map((row) => ({ ...personOf(row), ...this.between(id, row.id), since: row.since, seen: row.seen }));
  }

  /** Who this player's friends are, and nothing else about them. */
  friendIds(id: string): string[] {
    return (this.db.prepare("SELECT b FROM friends WHERE a = ?").all(id) as unknown as Array<{ b: string }>).map((row) => row.b);
  }

  /** One player has beaten another. */
  beat(winner: string, loser: string, now = Date.now()): void {
    if (this.get(winner) && this.get(loser)) this.db.prepare("INSERT INTO battles (at, winner, loser) VALUES (?, ?, ?)").run(now, winner, loser);
  }

  /** Everything `me` and `them` have done to each other. */
  between(me: string, them: string): Rivalry {
    const count = this.db.prepare("SELECT COUNT(*) AS n FROM battles WHERE winner = ? AND loser = ?");
    const wins = (a: string, b: string): number => (count.get(a, b) as { n: number }).n;
    const last = this.db.prepare(
      `SELECT at, winner = ? AS won FROM battles WHERE (winner = ? AND loser = ?) OR (winner = ? AND loser = ?)
       ORDER BY at DESC, rowid DESC LIMIT ?`,
    ).all(me, me, them, them, me, FORM) as unknown as Array<{ at: number; won: number }>;
    return { won: wins(me, them), lost: wins(them, me), form: last.map((b) => b.won === 1), last: last[0]?.at ?? null };
  }

  /** They were here until now. */
  left(id: string): void { this.db.prepare("UPDATE people SET seen = ? WHERE id = ?").run(Date.now(), id); }

  asksTo(id: string): Person[] {
    return (this.db.prepare(
      `SELECT p.* FROM asks a JOIN people p ON p.id = a."from" WHERE a."to" = ? ORDER BY a.at DESC`,
    ).all(id) as unknown as Row[]).map(personOf);
  }

  asksFrom(id: string): Person[] {
    return (this.db.prepare(
      `SELECT p.* FROM asks a JOIN people p ON p.id = a."to" WHERE a."from" = ? ORDER BY a.at DESC`,
    ).all(id) as unknown as Row[]).map(personOf);
  }

  areFriends(a: string, b: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM friends WHERE a = ? AND b = ?").get(a, b);
  }

  /** Ask somebody. If they had already asked, that is two people who agree. */
  ask(from: string, to: string): void {
    if (from === to || !this.get(to) || this.areFriends(from, to)) return;
    if (this.db.prepare(`SELECT 1 FROM asks WHERE "from" = ? AND "to" = ?`).get(to, from)) {
      this.answer(from, to, true);
      return;
    }
    if (this.asksFrom(from).length >= ASKS_MAX) return;
    this.db.prepare(`INSERT OR IGNORE INTO asks ("from", "to", at) VALUES (?, ?, ?)`).run(from, to, Date.now());
  }

  /** `me` answers a request `from` somebody. Nothing happens unless there is one. */
  answer(me: string, from: string, yes: boolean): void {
    const had = this.db.prepare(`DELETE FROM asks WHERE "from" = ? AND "to" = ?`).run(from, me);
    if (!had.changes || !yes) return;
    const full = (id: string): boolean => this.friendIds(id).length >= FRIEND_MAX;
    if (full(me) || full(from)) return;
    const add = this.db.prepare("INSERT OR IGNORE INTO friends (a, b, since) VALUES (?, ?, ?)");
    const now = Date.now();
    add.run(me, from, now);
    add.run(from, me, now);
  }

  /** Let somebody go, or take back a request to them. */
  unfriend(a: string, b: string): void {
    this.db.prepare(`DELETE FROM asks WHERE "from" = ? AND "to" = ?`).run(a, b);
    this.db.prepare("DELETE FROM friends WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)").run(a, b, b, a);
  }

  /** Let go of everybody who has not been here for a year, which is what the policy promises. */
  prune(now = Date.now()): void {
    this.db.prepare("DELETE FROM people WHERE seen < ?").run(now - 365 * 86_400_000);
    this.stats.prune(now);
  }

  /** Their name, their friends and their requests, all of it. */
  forget(id: string): void { this.db.prepare("DELETE FROM people WHERE id = ?").run(id); }

  /** A whole copy of everything, in a file of its own. It must not exist yet. */
  copyTo(path: string): void { this.db.prepare("VACUUM INTO ?").run(path); }

  close(): void { this.db.close(); }
}
