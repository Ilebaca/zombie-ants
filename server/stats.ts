/**
 * HOW MANY PEOPLE PLAY, for whoever runs the game and nobody else (`page.ts`).
 *
 * Counts, kept beside the players they are counts of and gone when a player is. Nobody is
 * followed: one line says somebody was here on a day, and what they were holding. Computer
 * opponents and the leaderboard's rivals never connect, so they are never in here.
 */
import type { DatabaseSync } from "node:sqlite";
import type { Device, Mode } from "../src/platform/online/wire";

const DAY = 86_400_000;
/** The calendar day in UTC, `back` days ago. */
const dayOf = (now: number, back = 0): string => new Date(now - back * DAY).toISOString().slice(0, 10);

/** Things that are counted, as they are called in the table. */
export type Counted = Mode | "together";

export interface DayCount {
  day: string;
  active: number;
  joined: number;
  /** The most people here at once. */
  peak: number;
  played: number;
}

export interface Report {
  players: number;
  active: { day: number; week: number; month: number };
  joined: { day: number; week: number; month: number };
  /** Of everybody who joined long enough ago, the share who came back that many days later, or null. */
  kept: { d1: number | null; d7: number | null; d30: number | null };
  devices: Record<string, number>;
  /** Matches and runs started in the last thirty days, by kind. */
  played: Partial<Record<Counted, number>>;
  days: DayCount[];
}

export class Stats {
  constructor(private readonly db: DatabaseSync) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS visits (
        day TEXT NOT NULL, id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
        device TEXT NOT NULL, PRIMARY KEY (day, id)
      );
      CREATE INDEX IF NOT EXISTS visits_id ON visits (id);
      CREATE TABLE IF NOT EXISTS counts (day TEXT NOT NULL, what TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, what));
    `);
  }

  /** Somebody is here today. */
  visit(id: string, device: Device, now = Date.now()): void {
    this.db.prepare("INSERT INTO visits (day, id, device) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET device = excluded.device")
      .run(dayOf(now), id, device);
  }

  /** One more of these today. */
  count(what: Counted, now = Date.now()): void {
    this.db.prepare("INSERT INTO counts (day, what, n) VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1").run(dayOf(now), what);
  }

  /** This many are here at once. Only the day's most is kept. */
  crowd(online: number, now = Date.now()): void {
    this.db.prepare("INSERT INTO counts (day, what, n) VALUES (?, 'peak', ?) ON CONFLICT DO UPDATE SET n = MAX(n, excluded.n)")
      .run(dayOf(now), online);
  }

  prune(now: number): void { this.db.prepare("DELETE FROM visits WHERE day < ?").run(dayOf(now, 365)); }

  report(now = Date.now()): Report {
    const one = (sql: string, ...args: string[]): number => (this.db.prepare(sql).get(...args) as { n: number | null }).n ?? 0;
    // The last so many days, today included.
    const active = (days: number): number => one("SELECT COUNT(DISTINCT id) AS n FROM visits WHERE day >= ?", dayOf(now, days - 1));
    const joined = (days: number): number => one("SELECT COUNT(*) AS n FROM people WHERE joined >= ?", dayOf(now, days - 1));
    const kept = (days: number): number | null => {
      // A day that is not over yet has not had its chance to bring anybody back.
      const until = dayOf(now, days + 1);
      const could = one("SELECT COUNT(*) AS n FROM people WHERE joined <> '' AND joined <= ?", until);
      return could ? one(`SELECT COUNT(*) AS n FROM people p JOIN visits v ON v.id = p.id AND v.day = date(p.joined, '+${days} days')
        WHERE p.joined <> '' AND p.joined <= ?`, until) / could : null;
    };
    const from = dayOf(now, 29);
    const table = (sql: string): Record<string, number> => Object.fromEntries(
      (this.db.prepare(sql).all(from) as unknown as Array<{ k: string; n: number }>).map(({ k, n }) => [k, n]));
    const perDay = {
      active: table("SELECT day AS k, COUNT(*) AS n FROM visits WHERE day >= ? GROUP BY day"),
      joined: table("SELECT joined AS k, COUNT(*) AS n FROM people WHERE joined >= ? GROUP BY joined"),
      peak: table("SELECT day AS k, n FROM counts WHERE day >= ? AND what = 'peak'"),
      played: table("SELECT day AS k, SUM(n) AS n FROM counts WHERE day >= ? AND what <> 'peak' GROUP BY day"),
    };
    return {
      players: one("SELECT COUNT(*) AS n FROM people"),
      active: { day: active(1), week: active(7), month: active(30) },
      joined: { day: joined(1), week: joined(7), month: joined(30) },
      kept: { d1: kept(1), d7: kept(7), d30: kept(30) },
      devices: table("SELECT device AS k, COUNT(DISTINCT id) AS n FROM visits WHERE day >= ? GROUP BY device ORDER BY n DESC"),
      played: table("SELECT what AS k, SUM(n) AS n FROM counts WHERE day >= ? AND what <> 'peak' GROUP BY what ORDER BY n DESC"),
      days: Array.from({ length: 30 }, (_, i) => dayOf(now, i)).map((day) => ({
        day, active: perDay.active[day] ?? 0, joined: perDay.joined[day] ?? 0, peak: perDay.peak[day] ?? 0, played: perDay.played[day] ?? 0,
      })),
    };
  }
}
