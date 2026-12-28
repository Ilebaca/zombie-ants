/** Everybody together: being found, being challenged, going away and coming back. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { boardKey, seeded } from "../../src/engine";
import type { ClientMessage } from "../../src/platform/online/wire";
import type { Profile } from "../../src/platform/profile";
import { seasonOf } from "../../src/platform/ranked";
import { DISCONNECT_MS } from "../../src/platform/suspend";
import { PARTY_GRACE_MS, Lobby, reachAfter } from "../lobby";
import type { Player } from "../lobby";
import { People } from "../people";
import { Phone, entryOf, helloOf, profileOf } from "./players";

let lobby: Lobby;
beforeEach(() => { vi.useFakeTimers(); lobby = new Lobby(new People()); });
afterEach(() => { lobby.close(); vi.useRealTimers(); });

class Guest extends Phone {
  player!: Player;
  constructor(readonly profile: Profile) { super(); this.enter(); }
  get id(): string { return this.player.id; }
  enter(): this { this.player = lobby.enter(this, helloOf(this.profile)) as Player; return this; }
  say(message: ClientMessage): void { lobby.hear(this.player, message); }
  find(): void { this.say({ t: "find", entry: entryOf(this.profile) }); }
  leave(): void { lobby.drop(this.player, this); }
}
const guest = (name: string, over: Partial<Profile> = {}): Guest => new Guest(profileOf(name, over));
/** Better equipped than a new colony, by a lot. */
const strong: Partial<Profile> = { research: { fire: { level: 10, tracks: {} } } as unknown as Profile["research"] };

const befriend = (a: Guest, b: Guest): void => {
  a.say({ t: "ask", to: b.id });
  b.say({ t: "answer-ask", from: a.id, yes: true });
};
const pair = (): [Guest, Guest] => {
  const a = guest("Ada"), b = guest("Bo");
  a.find(); b.find();
  return [a, b];
};

describe("finding somebody", () => {
  it("seats two people opposite each other, each shown the other", () => {
    const [a, b] = pair();
    expect(a.match?.id).toBe(b.match?.id);
    expect(new Set([a.match?.seat, b.match?.seat])).toEqual(new Set([1, 2]));
    expect(a.match?.foe).toMatchObject({ id: b.id, name: "Bo", species: "fire" });
    expect(b.match?.foe.name).toBe("Ada");
    expect(boardKey(a.board!)).toBe(boardKey(b.board!));
    expect(lobby.matches).toBe(1);
  });

  it("shows the name that is theirs, whatever the phone says", () => {
    const a = guest("Ada"), b = new Guest({ ...profileOf("Bo") });
    b.say({ t: "find", entry: entryOf(profileOf("Ada")) });
    a.find();
    expect(a.match?.foe).toMatchObject({ id: b.id, name: "Bo" });
    b.say({ t: "name", name: "sh1t" });
    expect(b.last("named")).toMatchObject({ ok: false });
  });

  it("plays one of those matches to its end and hands both the same result", () => {
    for (let round = 0; round < 6; round++) {
      const [a, b] = pair();
      const rand = seeded(round + 5);
      for (let i = 0; i < 500 && a.player.room; i++) {
        const now = a.myTurn ? a : b;
        for (const m of now.turn(rand)) if (now.player.room) now.say(m);
      }
      if (a.player.room) a.say({ t: "resign", match: a.match!.id });
      expect(a.last("over")?.over).toEqual(b.last("over")?.over);
      expect(a.drifted + b.drifted).toBe(0);
      expect(lobby.matches).toBe(0);
      a.leave(); b.leave();
    }
  });

  it("does not seat a new colony against one it could not beat, and opens up as they wait", () => {
    expect(reachAfter(0)).toBeCloseTo(0.12);
    expect(reachAfter(60_000)).toBe(0.45);
    const a = guest("Ada"), b = guest("Bo", { hill: Object.fromEntries(Object.keys(profileOf("x").hill).map((k) => [k, 10])) as Profile["hill"], ...strong });
    a.find(); b.find();
    expect(a.match).toBeNull();
    // Somebody nearer comes along, and is preferred to whoever had waited.
    const c = guest("Cy");
    c.find();
    expect(c.match?.foe.name).toBe("Ada");
    expect(b.match).toBeNull();
  });

  it("forgets somebody who stopped looking or left", () => {
    const a = guest("Ada"), b = guest("Bo"), c = guest("Cy");
    a.find(); a.say({ t: "cancel" });
    expect(a.last("cancelled")).toBeDefined();
    b.find(); b.leave();
    c.find();
    vi.advanceTimersByTime(10_000);
    expect(c.match).toBeNull();
  });

  it("never seats a player opposite themselves", () => {
    const a = guest("Ada");
    a.find(); a.find();
    vi.advanceTimersByTime(10_000);
    expect(a.match).toBeNull();
  });

  it("will not field a colony that was never unlocked", () => {
    const a = guest("Ada"), b = guest("Bo");
    a.say({ t: "find", entry: entryOf(a.profile, "demon") });
    b.find();
    vi.advanceTimersByTime(10_000);
    expect(b.match).toBeNull();
  });
});

describe("the ranked queue", () => {
  const on = (name: string, points: number): Guest => guest(name, { ranked: { season: seasonOf(), points, games: 5, wins: 2, strength: null, ended: null } });
  const find = (g: Guest, ranked = true): void => g.say({ t: "find", entry: entryOf(g.profile), ranked });

  it("puts together the two who are nearest, tells each what the other has, and says it is ranked", () => {
    const a = on("Ada", 5000), b = on("Bo", 5450), c = on("Cy", 5100);
    find(b); find(a);
    expect(a.match?.foe).toMatchObject({ name: "Bo", points: 5450 });
    expect([a.match?.ranked, b.match?.ranked]).toEqual([true, true]);
    const d = on("Di", 5050);
    find(c); find(d);
    expect(c.match?.foe).toMatchObject({ name: "Di", points: 5050 });
  });

  it("waits before it goes further afield, and never mixes with the ordinary one", () => {
    const a = on("Ada", 5000), b = on("Bo", 6500), c = on("Cy", 5000);
    find(a); find(b); find(c, false);
    expect([a.match, b.match, c.match]).toEqual([null, null, null]);
    vi.advanceTimersByTime(5000);
    expect(a.match?.foe.name).toBe("Bo");
    expect(c.match).toBeNull();
    const far = on("Far", 12_000), low = on("Low", 0);
    find(far); find(low);
    vi.advanceTimersByTime(20_000);
    expect(far.match).toBeNull();
  });
});

describe("coming and going", () => {
  it("puts a player who reconnects straight back on their board", () => {
    const [a, b] = pair();
    a.leave();
    expect(b.last("foe")?.away).toBe(DISCONNECT_MS);
    vi.advanceTimersByTime(DISCONNECT_MS - 1000);
    a.match = null;
    a.enter();
    expect(a.match).toMatchObject({ id: b.match!.id });
    expect(b.last("foe")?.away).toBeNull();
    vi.advanceTimersByTime(5000);
    expect(b.last("over")).toBeUndefined();
  });

  it("keeps the result for somebody who missed it, until they say they have it", () => {
    const [a, b] = pair();
    a.leave();
    vi.advanceTimersByTime(DISCONNECT_MS);
    expect(b.last("over")?.over.why).toBe("left");
    a.enter();
    expect(a.last("over")?.over).toEqual(b.last("over")?.over);
    a.say({ t: "seen", match: a.match!.id });
    a.leave();
    a.heard.length = 0;
    a.enter();
    expect(a.last("over")).toBeUndefined();
  });

  it("says a match it has never heard of is gone", () => {
    const a = guest("Ada");
    a.say({ t: "sync", match: "nothing" });
    expect(a.last("gone")).toEqual({ t: "gone", match: "nothing" });
  });

  it("treats an app that is off screen as one that has left", () => {
    const [a, b] = pair();
    a.say({ t: "away" });
    expect(b.last("foe")?.away).toBe(DISCONNECT_MS);
    a.say({ t: "back" });
    expect(b.last("foe")?.away).toBeNull();
  });

  it("hands the match to the newer of two phones on one colony", () => {
    const [a, b] = pair();
    const second = new Phone();
    lobby.enter(second, helloOf(a.profile));
    expect(a.closed).toBe("elsewhere");
    expect(second.match?.id).toBe(b.match?.id);
    lobby.drop(a.player, a);
    vi.advanceTimersByTime(DISCONNECT_MS + 1);
    expect(b.last("over")?.over.why).not.toBe("left");
  });

  it("turns away a build that plays by other rules", () => {
    const old = new Phone();
    expect(lobby.enter(old, { ...helloOf(profileOf("Old")), rules: "older" })).toBeNull();
    expect(old.closed).toBe("outdated");
  });

  it("holds nobody in memory who has gone", () => {
    const [a, b] = pair();
    a.say({ t: "resign", match: a.match!.id });
    for (const p of [a, b]) { p.say({ t: "seen", match: p.match!.id }); p.leave(); }
    expect((lobby as unknown as { players: Map<string, Player> }).players.size).toBe(0);
  });
});

describe("friends", () => {
  it("finds a real player by part of their name, asks, and is accepted", () => {
    const a = guest("Ada"), b = guest("Bobby");
    a.say({ t: "people", q: "obb" });
    expect(a.last("people")?.found).toEqual([expect.objectContaining({ id: b.id, name: "Bobby" })]);
    a.say({ t: "ask", to: b.id });
    expect(b.last("circle")?.circle.asks.map((p) => p.name)).toEqual(["Ada"]);
    expect(a.last("circle")?.circle.asked.map((p) => p.name)).toEqual(["Bobby"]);
    b.say({ t: "answer-ask", from: a.id, yes: true });
    expect(a.last("circle")?.circle).toMatchObject({ asked: [], friends: [{ name: "Bobby", status: "online" }] });
    b.leave();
    expect(a.last("circle")?.circle.friends[0]?.status).toBe("offline");
    a.say({ t: "unfriend", id: b.id });
    expect(a.last("circle")?.circle.friends).toEqual([]);
  });

  /** The two of them in a room of `a`'s. */
  const together = (a: Guest, b: Guest): void => {
    a.say({ t: "invite", to: b.id, entry: entryOf(a.profile, "leafcutter") });
    b.say({ t: "join", party: b.last("circle")!.circle.invites[0]!.id, entry: entryOf(b.profile, "carpenter") });
  };
  const ready = (who: Guest, sure = true): void => who.say({ t: "ready", entry: entryOf(who.profile, who.profile.name === "Ada" ? "leafcutter" : "carpenter"), ready: sure });

  it("starts a match when both in a room are ready, each with what they chose, and keeps the score", () => {
    const a = guest("Ada"), b = guest("Bo");
    befriend(a, b);
    together(a, b);
    expect(b.last("circle")?.circle.invites).toEqual([]);
    expect(a.last("party")?.party).toMatchObject({ host: true, guest: "here", ready: false, friend: { name: "Bo", species: "carpenter", ready: false } });
    expect(b.last("party")?.party).toMatchObject({ host: false, friend: { name: "Ada", species: "leafcutter" } });
    ready(a); ready(a, false); ready(b);
    expect(a.match, "one of them had changed their mind").toBeNull();
    ready(a);
    expect([a.match?.foe.species, b.match?.foe.species, a.match?.friendly]).toEqual(["carpenter", "leafcutter", true]);
    expect(a.last("circle")?.circle.friends[0]?.status).toBe("playing");
    b.say({ t: "resign", match: b.match!.id });
    expect(a.last("party")?.party).toMatchObject({ ready: false, guest: "here", friend: { ready: false } });
    expect(a.last("circle")?.circle.friends[0]).toMatchObject({ status: "online", won: 1, lost: 0, form: [true] });
    expect(b.last("circle")?.circle.friends[0]).toMatchObject({ won: 0, lost: 1, form: [false] });
  });

  it("lets nobody into a room who was not asked, and asks nobody who is not a friend or not here", () => {
    const a = guest("Ada"), b = guest("Bo"), c = guest("Cy");
    a.say({ t: "invite", to: b.id, entry: entryOf(a.profile) });
    expect(a.last("party")?.party, "a stranger was asked").toBeNull();
    befriend(a, b);
    a.say({ t: "invite", to: b.id, entry: entryOf(a.profile) });
    const { id } = b.last("circle")!.circle.invites[0]!;
    c.say({ t: "join", party: id, entry: entryOf(c.profile) });
    expect(a.last("party")?.party?.guest).toBe("invited");
    a.say({ t: "leave" });
    b.say({ t: "join", party: id, entry: entryOf(b.profile) });
    expect(b.last("party")?.party, "it had closed").toBeNull();
    b.leave();
    a.say({ t: "invite", to: b.id, entry: entryOf(a.profile) });
    expect(a.last("party")?.party).toBeNull();
  });

  it("closes the room between two who stop being friends, and for somebody who goes looking for a stranger", () => {
    const a = guest("Ada"), b = guest("Bo");
    befriend(a, b);
    together(a, b);
    b.say({ t: "unfriend", id: a.id });
    expect([a.last("party")?.party, b.last("party")?.party]).toEqual([null, null]);
    befriend(a, b);
    together(a, b);
    a.say({ t: "unfriend", id: b.id });
    expect([a.last("party")?.party, b.last("party")?.party], "the other one ended it").toEqual([null, null]);
    befriend(a, b);
    together(a, b);
    b.find();
    expect(a.last("party")?.party?.guest).toBe("left");
    expect(b.last("party")?.party).toBeNull();
  });

  it("deletes a player who asks to be deleted", () => {
    const [a, b] = pair();
    befriend(a, b);
    a.say({ t: "forget" });
    expect(b.last("over")?.over.why).toBe("surrender");
    expect(b.last("circle")?.circle.friends).toEqual([]);
    b.say({ t: "people", q: "Ada" });
    expect(b.last("people")?.found).toEqual([]);
  });

  it("takes an invitation back when whoever sent it has been gone a while", () => {
    const a = guest("Ada"), b = guest("Bo");
    befriend(a, b);
    a.say({ t: "invite", to: b.id, entry: entryOf(a.profile) });
    a.leave();
    vi.advanceTimersByTime(PARTY_GRACE_MS);
    expect(b.last("circle")?.circle.invites).toEqual([]);
    expect((lobby as unknown as { parties: Map<string, unknown>; players: Map<string, unknown> }).parties.size).toBe(0);
    expect((lobby as unknown as { players: Map<string, unknown> }).players.has(a.id)).toBe(false);
  });
});
