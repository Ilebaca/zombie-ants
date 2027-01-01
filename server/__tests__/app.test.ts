/**
 * TWO PEOPLE, TWO PHONES, ONE SERVER: the real app on both ends and the real lobby between
 * them, driven by pressing what a player presses. Only the wire is missing; the sockets have
 * tests of their own.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryStore, OnlineClient, ProfileStore, TOUR_VERSION, WIN_LARVA, liveKey, suspendKey } from "../../src/platform";
import type { Socket } from "../../src/platform/online/client";
import { readClient } from "../../src/platform/online/wire";
import { rivalNames } from "../../src/platform/standings";
import { DISCONNECT_MS } from "../../src/platform/suspend";
import { App } from "../../src/ui/app";
import { avatarArt } from "../../src/ui/avatars";
import { Lobby, PARTY_GRACE_MS } from "../lobby";
import type { Line, Player } from "../lobby";

HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];

let lobby: Lobby;
const phones: Phone[] = [];
/** The server is from before names were anybody's, and hangs up on a question about one. */
let olderServer = false;
beforeEach(() => {
  vi.useFakeTimers();
  document.body.replaceChildren();
  lobby = new Lobby();
  olderServer = false;
});
afterEach(() => {
  for (const p of phones.splice(0)) p.app.destroy();
  lobby.close();
  vi.useRealTimers();
});
const wait = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);

class Phone {
  readonly store = new MemoryStore();
  readonly profile: ProfileStore;
  app!: App;
  host!: HTMLElement;
  /** Whether this phone has any signal. */
  signal = true;
  private hang: (() => void) | null = null;

  constructor(name: string, avatar = "av46") {
    this.profile = new ProfileStore(this.store);
    this.profile.update((p) => { p.name = name; p.tourSeen = TOUR_VERSION; p.newsSeen = 9e15; p.avatars = [avatar]; p.avatar = avatar; });
    phones.push(this);
    this.launch();
  }

  launch(): void {
    this.host = document.createElement("div");
    document.body.appendChild(this.host);
    this.app = new App(this.host, new ProfileStore(this.store));
    this.app.start();
    this.app.enableOnline(new OnlineClient({
      url: "ws://lobby", open: () => this.dial(),
      me: () => (this.app as unknown as { me(): ReturnType<ConstructorParameters<typeof OnlineClient>[0]["me"]> }).me(),
    }));
  }

  /** Killed by the phone: nothing gets to say goodbye. */
  kill(): void { this.hang?.(); this.app.destroy(); this.host.remove(); }
  /** Out of signal, or back in it. */
  lose(): void { this.signal = false; this.hang?.(); }

  private dial(): Socket {
    const socket: Socket = { send: () => {}, close: () => {}, onopen: null, onmessage: null, onclose: null };
    const at = lobby;
    let player: Player | null = null, open = true;
    const line: Line = {
      send: (said) => {
        const m = olderServer && said.t === "welcome" ? { t: said.t, id: said.id } : said;
        if (open) setTimeout(() => { if (open) socket.onmessage?.({ data: JSON.stringify(m) }); }, 20);
      },
      close: (why) => { line.send({ t: "turned-away", why }); setTimeout(hang, 30); },
    };
    const hang = (): void => {
      if (!open) return;
      open = false;
      if (player && at === lobby) lobby.drop(player, line);
      socket.onclose?.();
    };
    socket.close = hang;
    socket.send = (text) => setTimeout(() => {
      const m = readClient(text);
      if (olderServer && (m?.t === "name" || m?.t === "names" || (m?.t === "played" && m.mode === "ranked") || (m?.t === "find" && m.ranked))) { line.close("bad-message"); return; }
      if (!open || !m || at !== lobby) return;
      if (m.t === "hello") player = lobby.enter(line, m); else if (player) lobby.hear(player, m);
      else if (m.t === "names") lobby.names(line, m.names);
    }, 20);
    this.hang = hang;
    setTimeout(() => { if (this.signal) socket.onopen?.(); else hang(); }, 10);
    return socket;
  }

  see(sel: string): HTMLElement | null {
    return Array.from(this.host.querySelectorAll<HTMLElement>(sel)).find((e) => !e.closest(".hidden")) ?? null;
  }
  read(sel: string): string { return this.see(sel)?.textContent ?? ""; }
  async press(sel: string): Promise<void> {
    const at = this.see(sel);
    if (!at) throw new Error(`${this.profile.get().name} has nothing to press at ${sel}`);
    at.click();
    await wait(60);
  }
  async friends(tab = "list"): Promise<void> {
    if (!this.see("#friends")) { await this.press(".settingsfab"); await this.press('.menuitem[data-go="friends"]'); }
    if (tab === "find") { await this.press(".fradd"); return; }
    // Adding somebody is a page of its own, with the lists behind it.
    if (this.see("#frQuery")) await this.press("#friends .backbtn");
    await this.press(`.frfold[data-tab="${tab}"]`);
  }
  /** Formation, then colony, then off. */
  async setUp(): Promise<void> { await this.press("#setupGo"); await this.press("#setupGo"); }
  async play(): Promise<void> { await this.press(".playbtn"); await this.press("#modeBoard"); await this.setUp(); }
  get myTurn(): boolean { return this.read("#timeLabel").startsWith("Your turn"); }
  get moves(): number { return (JSON.parse(this.store.get(suspendKey(liveKey(this.profile.slot.key))) ?? "{}") as { moves?: unknown[] }).moves?.length ?? 0; }
  get saved(): ReturnType<ProfileStore["get"]> { return new ProfileStore(this.store).get(); }
}

/** Two phones on the same board, past the opening. */
async function matched(): Promise<[Phone, Phone]> {
  const a = new Phone("Ada"), b = new Phone("Bo", "av83");
  await wait(100);
  await a.play(); await b.play();
  await wait(8000);
  return [a, b];
}
const turn = ([a, b]: readonly Phone[]): [Phone, Phone] => (a!.myTurn ? [a!, b!] : [b!, a!]);
/** Give up, the way a player does it: twice, on their own turn. */
const surrender = async (p: Phone): Promise<void> => { await p.press("#bSurr"); await p.press("#bSurr"); await wait(5000); };

describe("a match between two people", () => {
  it("shows each the other, then passes turns between them", async () => {
    const a = new Phone("Ada"), b = new Phone("Bo", "av83");
    await wait(100);
    await a.play(); await b.play();
    await wait(300);
    expect(a.read(".mmk-found .mmk-name")).toBe("Bo");
    expect(b.read(".mmk-found .mmk-name")).toBe("Ada");
    expect(a.see(".mmk-found .mmk-head img")?.getAttribute("src")).toBe(avatarArt("av83"));
    await wait(8000);
    expect(a.myTurn).not.toBe(b.myTurn);
    for (let i = 0; i < 6; i++) {
      const [now, next] = turn([a, b]);
      await now.press("#bEnd");
      await wait(1500);
      expect(next.myTurn && !now.myTurn, `turn ${i} did not pass`).toBe(true);
    }
    expect([a.moves, b.moves]).toEqual([6, 6]);
  });

  it("pays the winner, costs the loser, and says how it ended to both", async () => {
    const both = await matched();
    const [quits, wins] = turn(both);
    const before = both.map((p) => p.saved.colony);
    await surrender(quits);
    expect(quits.read(".result, #resultCard, .overlay")).toContain("You surrendered");
    expect(wins.read(".result, #resultCard, .overlay")).toContain("The enemy surrendered");
    expect(wins.saved.larva).toBe(WIN_LARVA);
    expect(quits.saved.larva).toBe(0);
    expect(quits.saved.colony).toBeLessThan(before[both.indexOf(quits)]!);
    expect(wins.saved.colony).toBeGreaterThan(before[both.indexOf(wins)]!);
    expect(wins.saved.history[0]).toMatchObject({ human: true, winner: "you" });
    expect(lobby.matches).toBe(0);
    // Both have said they have it, so the server owes nobody a result.
    const { players } = lobby as unknown as { players: Map<string, Player> };
    expect([...players.values()].map((p) => p.unseen)).toEqual([[], []]);
    // And both can go straight into another.
    expect(both.map((p) => p.moves)).toEqual([0, 0]);
  });

  it("ends a turn nobody takes, and the match after three", async () => {
    const both = await matched();
    const [idle, plays] = turn(both);
    for (let i = 0; i < 3; i++) {
      await wait(16_500);
      if (i < 2) { expect(plays.myTurn).toBe(true); await plays.press("#bEnd"); await wait(1500); }
    }
    await wait(5000);
    expect(idle.read(".overlay, #resultCard")).toContain("missed too many turns");
    expect(plays.read(".overlay, #resultCard")).toContain("stopped playing");
  });

  it("holds a match through a lost signal, and plays on", async () => {
    const both = await matched();
    const [drops, stays] = turn(both);
    drops.lose();
    await wait(1200);
    expect(drops.read("#timeLabel")).toBe("Reconnecting…");
    expect(stays.read("#timeLabel")).toMatch(/^Opponent left · \d+s$/);
    await drops.press("#bEnd");                       // played with nobody listening
    drops.signal = true;
    await wait(6000);
    expect(stays.read("#timeLabel")).toMatch(/^Your turn/);
    await stays.press("#bEnd");
    await wait(1500);
    expect(drops.myTurn).toBe(true);
  });

  it("opens straight back onto the board when the app is reopened in time", async () => {
    const both = await matched();
    const [one, two] = turn(both);
    await one.press("#bEnd");
    await wait(1500);
    one.kill();
    await wait(4000);
    one.launch();
    await wait(1000);
    expect(one.read("#timeLabel")).toMatch(/turn/);
    expect(one.moves).toBe(1);
    await two.press("#bEnd");
    await wait(1500);
    expect(one.myTurn).toBe(true);
  });

  it("gives the match to whoever stayed, and tells the other when they come back", async () => {
    const both = await matched();
    const [goes, stays] = turn(both);
    const had = goes.saved.colony;
    goes.kill();
    await wait(DISCONNECT_MS + 6000);
    expect(stays.read(".overlay, #resultCard")).toContain("left the match");
    expect(stays.saved.larva).toBe(WIN_LARVA);
    expect(goes.saved.colony, "charged before anybody knew").toBe(had);
    goes.launch();
    await wait(6000);
    expect(goes.read(".overlay, #resultCard")).toContain("You left the match");
    expect(goes.saved.colony).toBeLessThan(had);
    const after = goes.saved.colony;
    goes.kill(); goes.launch();
    await wait(6000);
    expect(goes.saved.colony, "the same defeat was charged twice").toBe(after);
  });

  it("costs nobody anything when the server goes down under a match", async () => {
    const both = await matched();
    const had = both.map((p) => p.saved.colony);
    lobby.close();
    lobby = new Lobby();
    for (const p of both) p.lose();
    for (const p of both) p.signal = true;
    await wait(8000);
    for (const p of both) expect(p.see("#home"), "still at a board that no longer exists").toBeTruthy();
    expect(both.map((p) => p.saved.colony)).toEqual(had);
    expect(both.map((p) => p.moves)).toEqual([0, 0]);
  });
});

describe("when there is nobody", () => {
  it("gives a player the AI, with or without a signal", async () => {
    const alone = new Phone("Ada"), offline = new Phone("Bo");
    offline.lose();
    await wait(100);
    await alone.play(); await offline.play();
    await wait(6000);
    expect(offline.see(".mmk-found.on") ?? offline.see("#timeLabel")).toBeTruthy();
    expect(alone.see(".mmk-found.on")).toBeNull();
    await wait(9000);
    expect(alone.see("#timeLabel")).toBeTruthy();
    expect(lobby.matches).toBe(0);
    // Their search is over: somebody arriving now must not be seated against an empty chair.
    const late = new Phone("Cy");
    await wait(100);
    await late.play();
    await wait(4000);
    expect(late.see(".mmk-found.on")).toBeNull();
  });
});

describe("friends", () => {
  async function friends(): Promise<[Phone, Phone]> {
    const a = new Phone("Ada"), b = new Phone("Bobby", "av83");
    await wait(100);
    await a.friends("find");
    const field = a.see("#frQuery") as HTMLInputElement;
    field.value = "obb"; field.oninput?.(new Event("input") as InputEvent);
    await a.press("#frSearch");
    await a.press(".frrow .frbtn");
    expect(a.read(".frrow .frbtn")).toBe("Asked");
    await b.friends("requests");
    expect(b.read(".frbadge")).toBe("1");
    await b.press(".frrow .frbtn");
    await a.friends("list");
    // The player is not a friend of their own.
    expect(Array.from(a.host.querySelectorAll("#friends .frname"), (e) => e.textContent)).toEqual(["Bobby"]);
    expect(a.see("#friends .secthead")).toBeNull();
    expect([a.read(".frtitle"), a.read(".frhere"), a.see(".frrow .frsquare")!.getAttribute("aria-label")]).toEqual(["1 friend", "1 online", "Challenge Bobby"]);
    expect(a.see(".frrow .frsquare")!.childElementCount, "the swords are the label").toBe(1);
    return [a, b];
  }

  /** The two of them in one room, neither of them ready. */
  async function room(): Promise<[Phone, Phone]> {
    const [a, b] = await friends();
    await b.friends("list");
    await a.press(".frrow .frbtn");
    await b.press(".frinvite .frbtn");
    return [a, b];
  }
  const state = (p: Phone): (string | null)[] => Array.from(p.host.querySelectorAll("#room .rm-state"), (e) => e.textContent);
  const play = async (a: Phone, b: Phone): Promise<void> => {
    await a.press("#roomGo"); await b.press("#roomGo");
    await wait(4000);
  };

  it("meet in a room, start when both are ready, and are back in it afterwards with the score", async () => {
    const [a, b] = await friends();
    await a.press(".frrow .frbtn");
    expect([a.read(".rm-seat.away .rm-who"), a.see("#roomGo")!.matches(":disabled")]).toEqual(["Bobby", true]);
    await b.friends("list");
    expect(b.read(".frinvite .frname")).toBe("Ada");
    // Under its own title, first, and not in the list below as well.
    expect(Array.from(b.host.querySelectorAll("#friends .secthead, #friends .frname"), (e) => e.textContent)).toEqual(["Challenges", "Ada"]);
    await b.press(".frinvite .frbtn");
    expect([state(a), state(b)]).toEqual([["Choosing", "Choosing"], ["Choosing", "Choosing"]]);
    await a.press("#roomGo");
    expect([state(a), state(b)]).toEqual([["Ready", "Choosing"], ["Choosing", "Ready"]]);
    expect(b.see("#timeLabel"), "it started with one of them ready").toBeNull();
    const before = [a, b].map((p) => ({ colony: p.saved.colony, larva: p.saved.larva, games: p.saved.stats.games }));
    await b.press("#roomGo");
    await wait(4000);
    expect(a.myTurn).not.toBe(b.myTurn);
    const [loser, winner] = turn([a, b]);
    await surrender(loser);
    const name = (p: Phone): string => p.saved.name;
    expect(winner.read("#overLevel")).toBe(`You 1 – 0 ${name(loser)}`);
    expect(loser.read("#overLevel")).toBe(`You 0 – 1 ${name(winner)}`);
    expect([a, b].map((p) => ({ colony: p.saved.colony, larva: p.saved.larva, games: p.saved.stats.games })), "it paid somebody").toEqual(before);
    await winner.press("#again"); await loser.press("#again");
    expect([state(a), state(b)]).toEqual([["Choosing", "Choosing"], ["Choosing", "Choosing"]]);
    await play(a, b);
    await surrender(turn([a, b])[0]);
    expect([a.read("#overLevel"), b.read("#overLevel")].join()).toMatch(/2 – 0|1 – 1/);
  });

  it("see what the other is bringing, and change their own until they are ready", async () => {
    const [a, b] = await room();
    const ants = (p: Phone): (string | null)[] => Array.from(p.host.querySelectorAll("#room .rm-species"), (e) => e.textContent);
    const was = ants(a)[0];
    await a.press("#rmAnt button:last-child");
    expect(ants(a)[0]).not.toBe(was);
    expect(ants(b)[1]).toBe(ants(a)[0]);
    await a.press("#roomGo");
    expect(a.see("#rmAnt button:first-child")!.matches(":disabled"), "it was changed after saying ready").toBe(true);
    await a.press("#roomGo");
    expect(state(b)).toEqual(["Choosing", "Choosing"]);
  });

  it("can say not now, and be asked again", async () => {
    const [a, b] = await friends();
    await a.press(".frrow .frbtn");
    await b.friends("list");
    await b.press(".frno");
    expect(b.see(".frinvite")).toBeNull();
    expect([state(a)[1], a.read("#roomGo")]).toEqual(["Not now", "Invite again"]);
    await a.press("#roomGo");
    expect(b.read(".frinvite .frname")).toBe("Ada");
  });

  it("are never interrupted by an invitation: it is a number on the way to Friends", async () => {
    const [a, b] = await friends();
    await b.press(".backbtn");
    await a.press(".frrow .frbtn");
    expect(b.read(".settingsfab .frwaiting")).toBe("1");
    await b.press(".settingsfab");
    expect(b.read('.menuitem[data-go="friends"] .menudot')).toBe("1");
    b.app.goBack();
    expect(b.see("#home")).toBeTruthy();
    expect(b.host.querySelectorAll('[role="status"]:not(.hidden *), .overlay')).toHaveLength(0);
    await a.press(".backbtn");
    await wait(400);
    expect(b.see(".settingsfab .frwaiting:not(.tagout)")).toBeNull();
  });

  it("are told when whoever opened the room leaves it, and a guest who leaves can be asked back", async () => {
    const [a, b] = await room();
    await b.press("#room .backbtn");
    expect([state(a)[1], a.read("#roomGo")]).toEqual(["Away", "Invite again"]);
    await a.press("#roomGo");
    await b.friends("list");
    await b.press(".frinvite .frbtn");
    await a.press("#room .backbtn");
    expect(b.see("#room")).toBeNull();
    expect(b.see("#friends")).toBeTruthy();
    // ...and the ordinary PLAY still looks for a stranger.
    await a.press(".backbtn");
    await a.press(".playbtn");
    expect(a.see("#modes")).toBeTruthy();
  });

  it("are both still there after a moment without signal, and not after a long one", async () => {
    const [a, b] = await room();
    b.lose(); await wait(1000);
    expect(b.read(".rm-says")).toContain("No connection");
    b.signal = true; await wait(8000);
    expect([state(a)[1], state(b)[1]]).toEqual(["Choosing", "Choosing"]);
    b.lose(); await wait(PARTY_GRACE_MS + 1000);
    expect([state(a)[1], a.read("#roomGo")]).toEqual(["Away", "Invite again"]);
  });

  it("have a page each, with the score and how the last ones went", async () => {
    const [a, b] = await room();
    await play(a, b);
    const [loser] = turn([a, b]);
    await surrender(loser);
    for (const p of [a, b]) { await p.press("#overHome"); await p.friends("list"); await p.press(".fropen"); }
    expect(a.read("#friends .screenh")).toBe("Bobby");
    expect(loser.read(".frversus > .frside b")).toBe("0");
    await loser.press("#friends .backbtn");
    // The row says the same: none won, one lost.
    expect(Array.from(loser.host.querySelectorAll(".frscored .frtally"), (e) => e.textContent))
      .toEqual(["Won0", "Lost1"]);
    await loser.press(".fropen");
    expect(loser.read(".frform")).toBe("L");
    expect(a.see("#frInvite")!.matches(":disabled")).toBe(false);
    b.lose(); await wait(100);
    expect(a.read("#frInvite")).toBe("Offline");
    expect(a.see("#frInvite")!.matches(":disabled")).toBe(true);
  });

  it("are asked about before one is removed, and gone from both lists after", async () => {
    const [a, b] = await friends();
    await a.press(".fropen");
    await a.press(".frremove");
    await a.press(".frkeep");
    expect(a.read("#friends .screenh")).toBe("Bobby");
    await a.press(".frremove");
    await a.press(".frdrop.armed");
    expect(a.read(".frhint")).toContain("No friends yet");
    await b.friends("list");
    expect(b.read(".frhint")).toContain("No friends yet");
  });

  it("who have challenged you stand apart from the rest of the list", async () => {
    const [, b] = await friends();
    const c = new Phone("Cleo");
    await wait(100);
    await c.friends("find");
    const field = c.see("#frQuery") as HTMLInputElement;
    field.value = "Bobby"; field.oninput?.(new Event("input") as InputEvent);
    await c.press("#frSearch");
    await c.press(".frrow .frbtn");
    await b.friends("requests");
    await b.press(".frrow .frbtn");
    await b.friends("list");
    await c.friends("list");
    await c.press(".frrow .frsquare");
    expect(Array.from(b.host.querySelectorAll("#friends .secthead, #friends .frname"), (e) => e.textContent))
      .toEqual(["Challenges", "Cleo", "Your friends", "Ada"]);
  });

  it("send the game's link, by the phone's own sheet or by copying it", async () => {
    const [a] = await friends();
    const sent: { url?: string; text?: string }[] = [], copied: string[] = [];
    const link = location.origin + location.pathname;
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t: string) => { copied.push(t); } } });
    await a.press(".frshare");
    expect([copied, a.read(".frshare")]).toEqual([[link], "Link copied"]);
    Object.defineProperty(navigator, "share", { configurable: true, value: async (d: { url?: string; text?: string }) => { sent.push(d); } });
    try {
      await a.press(".frshare");
      expect([sent[0]?.url, sent[0]?.text?.includes("Ada"), copied.length]).toEqual([link, true, 1]);
    } finally {
      delete (navigator as { share?: unknown }).share;
      delete (navigator as { clipboard?: unknown }).clipboard;
    }
  });

  it("cannot be asked while they are away, and the page says when there is no line", async () => {
    const [a, b] = await friends();
    b.lose();
    await wait(100);
    expect([a.read(".frhere"), a.read(".frrow .frsquare")]).toEqual(["0 online", "Info"]);
    expect(a.see(".fropen")!.getAttribute("aria-label")).toBe("Bobby, Here just now");
    a.lose();
    await wait(100);
    expect(a.read(".frhint")).toContain("Connecting");
    expect(a.see(".frrow")).toBeNull();
  });
});

describe("ranked", () => {
  const points = (p: Phone): number => p.saved.ranked.points;
  /** All of them are in Crimson, where a person is looked for every time. */
  const start = async (p: Phone): Promise<void> => {
    if (!p.see("#ranked")) await p.press(".rankedfab");
    await p.press(".rkplay"); await p.setUp();
  };
  const phone = (name: string, at: number, avatar?: string): Phone => {
    const p = new Phone(name, avatar);
    (p.app as unknown as { profile: ProfileStore }).profile.update((s) => { s.ranked = { ...s.ranked, points: at, games: 9 }; });
    return p;
  };
  it("is a match for points and nothing off the colony, and pays what any match does", async () => {
    const both = [phone("Ada", 5000), phone("Bo", 5400, "av83")] as [Phone, Phone];
    await wait(100);
    for (const p of both) await start(p);
    await wait(300);
    expect(both[0].read(".mmk-found .mmk-name")).toBe("Bo");
    expect(both[0].read(".mmk-found .mmk-colony")).toBe("5,400");
    await wait(8000);
    const [quits, wins] = turn(both), before = both.map((p) => ({ colony: p.saved.colony, at: points(p) }));
    const was = (p: Phone): number => before[both.indexOf(p)]!.at;
    await surrender(quits);
    // Who was above whom moves it by eight, and Crimson takes 56 for a defeat.
    const gap = Math.sign(was(quits) - was(wins)) * 8;
    expect([points(wins) - was(wins), points(quits) - was(quits)]).toEqual([80 + gap, -56 - gap]);
    expect(both.map((p) => p.saved.colony), "it touched the colony").toEqual(before.map((b) => b.colony));
    expect(wins.saved.larva).toBe(WIN_LARVA);
    expect(wins.read("#overRanked")).toContain("Crimson");
    expect(wins.read("#overRewards")).not.toContain("troops");
    expect(wins.saved.history[0]!.points).toBe(80 + gap);
    // Another one is another ranked one, and the board has them both as they are now.
    await wins.press("#overHome");
    await wins.press(".rankedfab"); await wins.press(".rkboard");
    await quits.press("#overHome");
    await quits.press(".rankedfab"); await quits.press(".rkboard");
    expect(quits.read(".lb-list")).toContain(points(wins).toLocaleString("en-US"));
    await quits.press("#leaderboard .backbtn");
    expect(quits.see("#ranked"), "back is where it was opened from").not.toBeNull();
  });

  it("never seats somebody who is looking for an ordinary match", async () => {
    const a = phone("Ada", 5000), b = phone("Bo", 5000);
    await wait(100);
    await start(a); await b.play();
    await wait(1000);
    expect([a.see(".mmk-found.on"), b.see(".mmk-found.on")]).toEqual([null, null]);
  });

  it("is still ranked after the app was closed on it", async () => {
    const both = [phone("Ada", 5000), phone("Bo", 5000, "av83")] as [Phone, Phone];
    await wait(100);
    for (const p of both) await start(p);
    await wait(8000);
    const [goes, stays] = turn(both);
    goes.kill();
    await wait(DISCONNECT_MS + 3000);
    expect(points(stays)).toBe(5080);
    goes.launch();
    await wait(4000);
    expect([points(goes), goes.saved.colony]).toEqual([4950, 100]);
  });

  it("is played against the computer on a server that has no ranked yet, or with none at all", async () => {
    olderServer = true;
    const a = phone("Ada", 5000);
    await wait(100);
    await start(a);
    await wait(16_000);
    const saved = a.store.get(suspendKey(a.profile.slot.key)) ?? "";
    expect(saved).toContain('"human":false');
    expect(saved).toContain('"ranked":{"theirs":');
    await a.press("#bSurr"); await a.press("#bSurr"); await wait(5000);
    expect(points(a)).toBeLessThan(5000);
    expect((a.app as unknown as { online: { up: boolean } }).online.up, "the server hung up").toBe(true);
    await a.press("#again");
    await wait(300);
    expect(a.see(".mmk-you .rkmask"), "the next one was not ranked").not.toBeNull();
  });
});

describe("a colony's name", () => {
  const rename = async (p: Phone, name: string, ms = 200): Promise<string> => {
    if (!p.see("#setName")) (p.app as unknown as { show(id: string): void }).show("settings");
    const field = p.see("#setName") as HTMLInputElement;
    field.value = name; field.dispatchEvent(new Event("blur"));
    await wait(ms);
    expect(field.value, "the field says one thing and the save another").toBe(p.saved.name);
    return p.saved.name;
  };

  it("cannot be another player's, and is free once they give it up", async () => {
    const a = new Phone("Ada"), b = new Phone("Bobby");
    await wait(100);
    expect(await rename(b, "ada")).toBe("Bobby");
    expect(b.read("#setNameRow .setrow-t")).toBe("ada is taken");
    expect(await rename(b, "sh1t")).toBe("Bobby");
    expect(await rename(a, "Zed")).toBe("Zed");
    expect(await rename(b, "Ada")).toBe("Ada");
    a.lose();
    await wait(100);
    expect(await rename(a, "Nobody has this", 3500), "given out with nobody to ask").toBe("Zed");
    expect(a.read("#setNameRow .setrow-t")).toBe("You are offline");
  });

  it("can still be changed, and everything else still works, on a server that has not been updated", async () => {
    olderServer = true;
    const a = new Phone("Ada");
    await wait(100);
    expect(await rename(a, "Zed")).toBe("Zed");
    (a.app as unknown as { show(id: string): void }).show("home");
    await a.play();
    await wait(16_000);
    expect(a.store.get(suspendKey(a.profile.slot.key)), "no opponent sat down").toContain('"human":false');
    expect((a.app as unknown as { online: { up: boolean } }).online.up, "the server hung up").toBe(true);
  });

  it("gets a number when the phone turns up with one that is taken, and the player is told", async () => {
    const a = new Phone("Ada"), b = new Phone("ada");
    await wait(200);
    expect(a.saved.name).toBe("Ada");
    expect(b.saved.name).toMatch(/^ada\d{3}$/);
    expect(b.read(".sheet")).toContain("ada is taken");
  });

  it("is refused before the colony is started", async () => {
    new Phone("Ada");
    localStorage.clear();
    const c = new Phone("Cleo");
    await wait(100);
    const host = document.body.appendChild(document.createElement("div"));
    const app = new App(host);
    const online = (c.app as unknown as { online: { client: OnlineClient } }).online.client;
    (app as unknown as { online: unknown }).online = (c.app as unknown as { online: unknown }).online;
    expect(online.possible).toBe(true);
    app.start();
    const field = (): HTMLInputElement => host.querySelector("#signinName")!, go = (): void => host.querySelector<HTMLElement>("#signinGo")!.click();
    field().value = "ADA"; go();
    await wait(200);
    expect(host.querySelector(".si-taken")!.textContent).toContain("ADA is taken");
    expect([host.querySelector(".si-taken")!.matches("[hidden]"), field().disabled]).toEqual([false, false]);
    field().value = "Dora"; go();
    await wait(200);
    expect(host.querySelector("#signinName")).toBeNull();
    expect((app as unknown as { profile: ProfileStore }).profile.get().name).toBe("Dora");
    app.destroy();
    localStorage.clear();
  });

  it("is a new default one after a reset, and the server is told", async () => {
    const a = new Phone("Ada");
    await wait(100);
    (a.app as unknown as { show(id: string): void }).show("settings");
    await a.press("#setReset"); await a.press("#setReset");
    await wait(300);
    expect(a.saved.name).toMatch(/^Commander\d{5}$/);
    const b = new Phone("Bobby");
    await wait(100);
    expect(await rename(b, "Ada")).toBe("Ada");
  });

  it("is asked about before a computer opponent sits down with it", async () => {
    const a = new Phone("Ada");
    await wait(100);
    const asked = vi.spyOn(lobby, "names").mockImplementation((line, names) => line.send({ t: "names", names, taken: names.slice(0, -1) }));
    await a.play();
    await wait(16_000);
    const names = asked.mock.calls[0]![1];
    expect(names).toHaveLength(8);
    const saved = a.store.get(suspendKey(a.profile.slot.key)) ?? "";
    expect(saved).toContain(`"${names.at(-1)}"`);
    expect(saved).not.toContain(`"${names[0]}"`);
  });

  it("is never the computer's when it is a player's", async () => {
    const rival = rivalNames()[0]!;
    const a = new Phone("Ada");
    await wait(100);
    await a.press(".settingsfab"); await a.press(".menuitem[data-go=leaderboard]");
    const names = (): string[] => Array.from(a.host.querySelectorAll(".lb-name"), (e) => e.textContent!.toLowerCase());
    expect(names()).toContain(rival.toLowerCase());
    const b = new Phone("Bobby");
    await wait(100);
    expect(await rename(b, rival)).toBe(rival);
    b.kill();
    await a.press('[data-tab="all"]');
    await wait(200);
    expect(names().filter((n) => n === rival.toLowerCase())).toHaveLength(1);
  });
});

describe("the leaderboard", () => {
  it("has each player on the other's, with what they have now and not when they came", async () => {
    const a = new Phone("Ada"), b = new Phone("Bo", "av83");
    await wait(100);
    for (const [p, best] of [[a, 9_000], [b, 8_000]] as const) {
      (p.app as unknown as { profile: ProfileStore }).profile.recordClimb(best, 300);
      await p.press(".settingsfab"); await p.press(".menuitem[data-go=leaderboard]");
      await p.press('[data-tab="climb"]');
    }
    await a.press('[data-tab="colony"]');
    await a.press('[data-tab="climb"]');
    for (const p of [a, b]) expect(p.read(".lb-list")).toMatch(/^Ada9,000Bo8,000/);
    expect(b.read(".lb-mine .lb-rank")).toBe("");
    expect(b.see(".lb-mine .lb-rank")!.getAttribute("aria-label")).toBe("2");
  });
});

describe("what the server counts", () => {
  it("is every kind of game that is started, once", async () => {
    const a = new Phone("Ada");
    await wait(100);
    await a.press(".playbtn"); await a.press("#modeInfinite"); await a.press("#modesNext"); await a.press("#setupGo");
    a.app.goBack(); await a.press("#infLeave .buyask-yes"); await a.press("#overHome");
    await a.press(".playbtn"); await a.press("#modePractice"); await a.press("#modesNext"); await a.setUp();
    await wait(200);
    expect(lobby.report().played).toEqual({ infinite: 1, practice: 1 });
    (a.app as unknown as { show(id: string): void }).show("home");
    await a.play(); await wait(20_000);
    expect(lobby.report().played).toEqual({ infinite: 1, practice: 1, board: 1 });
  });
});
