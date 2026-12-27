/** How many people play, and who may see it. */
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Lobby } from "../lobby";
import { mayLook, statsPage } from "../page";
import { People } from "../people";
import { serve } from "../sockets";
import { Phone, entryOf, helloOf, profileOf } from "./players";

const DAY = 86_400_000, START = Date.UTC(2027, 0, 10, 12), KEY = "a-long-enough-password";
const person = (id: string) => ({ id, name: id, colony: 100, species: "fire" as const, avatar: null });
const basic = (word: string): string => `Basic ${Buffer.from(`me:${word}`).toString("base64")}`;

describe("the numbers", () => {
  let people: People;
  beforeEach(() => { vi.useFakeTimers({ now: START }); people = new People(); });
  afterEach(() => { people.close(); vi.useRealTimers(); });
  const comes = (id: string, on: number, device: "web" | "android" | "ios" = "web"): void => {
    vi.setSystemTime(START + on * DAY);
    people.save(person(id));
    people.stats.visit(id, device);
  };

  it("count each player once a day, and once altogether", () => {
    comes("a", 0); comes("a", 0); comes("b", 0, "android"); comes("a", 3); comes("c", 9, "ios");
    const now = people.stats.report();
    expect(now.players).toBe(3);
    expect(now.active).toEqual({ day: 1, week: 2, month: 3 });
    expect(now.joined).toEqual({ day: 1, week: 1, month: 3 });
    expect(now.devices).toEqual({ web: 1, android: 1, ios: 1 });
    expect(now.days).toHaveLength(30);
    expect(now.days[0]).toMatchObject({ day: "2027-01-19", active: 1, joined: 1 });
    expect(now.days[9]).toMatchObject({ day: "2027-01-10", active: 2, joined: 2 });
  });

  it("say how many came back, out of those who have had the time to", () => {
    comes("a", 0); comes("b", 0); comes("a", 1); comes("b", 2);
    expect(people.stats.report().kept).toEqual({ d1: 0.5, d7: null, d30: null });
    comes("a", 7); comes("c", 8);
    expect(people.stats.report().kept.d7, "that day is not over").toBe(0.5);
    // Somebody who came yesterday could still come back today, so they are not a no yet.
    comes("a", 9);
    expect(people.stats.report().kept.d1).toBe(0.5);
  });

  it("keep the day's busiest moment, and what was played", () => {
    people.stats.crowd(3); people.stats.crowd(8); people.stats.crowd(2);
    people.stats.count("board"); people.stats.count("board"); people.stats.count("infinite");
    const now = people.stats.report();
    expect(now.days[0]).toMatchObject({ peak: 8, played: 3 });
    expect(now.played).toEqual({ board: 2, infinite: 1 });
  });

  it("forget somebody who deletes their account, and any day a year old", () => {
    comes("a", 0); comes("b", 0); people.forget("a");
    expect(people.stats.report()).toMatchObject({ players: 1, active: { day: 1 } });
    comes("b", 364); people.prune(Date.now());
    expect(people.stats.report(START).days[0]!.active).toBe(1);
    comes("b", 366); people.prune(Date.now());
    expect(people.stats.report(START).days[0]!.active).toBe(0);
  });

  it("are filled in by people playing, and by nobody else", () => {
    const lobby = new Lobby(people), ada = new Phone(), bo = new Phone();
    const a = lobby.enter(ada, helloOf(profileOf("Ada")))!, b = lobby.enter(bo, { ...helloOf(profileOf("Bo")), device: "ios" })!;
    lobby.hear(a, { t: "played", mode: "practice" });
    lobby.hear(a, { t: "find", entry: entryOf(profileOf("Ada")) });
    lobby.hear(b, { t: "find", entry: entryOf(profileOf("Bo")) });
    const now = lobby.report();
    expect(now).toMatchObject({ players: 2, active: { day: 2 }, devices: { web: 1, ios: 1 }, played: { practice: 1, together: 1 } });
    expect(now.days[0]!.peak).toBe(2);
    lobby.close();
    people = new People();
  });

  it("can be copied while the game goes on", () => {
    const dir = mkdtempSync(join(tmpdir(), "ants-"));
    try {
      comes("a", 0);
      people.copyTo(join(dir, "copy.db"));
      const copy = new People(join(dir, "copy.db"));
      expect(copy.stats.report()).toMatchObject({ players: 1, active: { day: 1 } });
      copy.close();
    } finally { rmSync(dir, { recursive: true }); }
  });

  it("are written on the page", () => {
    comes("a", 0);
    const page = statsPage(people.stats.report(), { online: 1234, matches: 5 });
    expect(page).toContain("<b>1,234</b><span>online</span>");
    expect(page).toContain("<td>2027-01-10</td>");
  });
});

describe("the page", () => {
  it("opens for the password and nothing else", () => {
    expect(mayLook(basic(KEY), KEY)).toBe(true);
    for (const wrong of [undefined, "", basic("no"), basic(""), `Bearer ${KEY}`]) expect(mayLook(wrong, KEY)).toBe(false);
    expect(mayLook(basic("short"), "short"), "a password anybody could guess").toBe(false);
    expect(mayLook(basic(""), ""), "no password at all").toBe(false);
  });

  it("is not there at all unless it was given one", async () => {
    for (const key of [undefined, KEY]) {
      const running = await serve(new Lobby(), 0, undefined, key);
      const at = `http://127.0.0.1:${(running.server.address() as AddressInfo).port}/stats`;
      try {
        expect((await fetch(at)).status).toBe(key ? 401 : 404);
        const let_in = await fetch(at, { headers: { authorization: basic(KEY) } });
        expect(let_in.status).toBe(key ? 200 : 404);
        if (key) expect(await let_in.text()).toContain("Real players only");
      } finally { await running.close(); }
    }
  });
});
