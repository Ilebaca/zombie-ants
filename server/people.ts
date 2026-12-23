/**
 * WHO PLAYS HERE, AND WHO KNOWS WHOM. The one thing the server writes down.
 *
 * A player is a name, a colony and the hash of a secret only their phone has. Nothing in
 * this file is an email, a password or a device.
 */
import { createRequire } from "node:module";
import type { DatabaseSync } from "node:sqlite";
import { FRIEND_MAX, FRIEND_RESULTS } from "../src/platform/friends";
import type { Person } from "../src/platform/friends";
import type { SpeciesId } from "../src/engine";

// Asked for by name at run time: the test runner's bundler is older than this module and
// takes the `node:` off the front of an import of it.
const sqlite = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");

interface Row { id: string; name: string; colony: number; species: string; avatar: string | null }
const personOf = (row: Row): Person => ({
  id: row.id, name: row.name, colony: row.colony, species: row.species as SpeciesId, avatar: row.avatar,
});

/** Requests one player may have waiting, so nobody can ask the whole server. */
const ASKS_MAX = 30;

export class People {
  private readonly db: DatabaseSync;

  constructor(path = ":memory:") {
    this.db = new sqlite.DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS people (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, colony INTEGER NOT NULL,
        species TEXT NOT NULL, avatar TEXT, seen INTEGER NOT NULL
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
      CREATE INDEX IF NOT EXISTS asks_to ON asks ("to");
    `);
  }

  save(person: Person): void {
    this.db.prepare(`
      INSERT INTO people (id, name, colony, species, avatar, seen) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET name = excluded.name, colony = excluded.colony,
        species = excluded.species, avatar = excluded.avatar, seen = excluded.seen
    `).run(person.id, person.name, person.colony, person.species, person.avatar ?? null, Date.now());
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

  friendsOf(id: string): Array<Person & { since: number }> {
    const rows = this.db.prepare(
      "SELECT p.*, f.since FROM friends f JOIN people p ON p.id = f.b WHERE f.a = ? ORDER BY p.colony DESC",
    ).all(id) as unknown as Array<Row & { since: number }>;
    return rows.map((row) => ({ ...personOf(row), since: row.since }));
  }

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
    const full = (id: string): boolean => this.friendsOf(id).length >= FRIEND_MAX;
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
  }

  /** Their name, their friends and their requests, all of it. */
  forget(id: string): void { this.db.prepare("DELETE FROM people WHERE id = ?").run(id); }

  close(): void { this.db.close(); }
}
