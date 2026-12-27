/**
 * TWO PEOPLE, TWO PHONES, ONE SERVER: the real app on both ends and the real lobby between
 * them, driven by pressing what a player presses. Only the wire is missing; the sockets have
 * tests of their own.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryStore, OnlineClient, ProfileStore, TOUR_VERSION, WIN_LARVA, liveKey, suspendKey } from "../../src/platform";
import type { Socket } from "../../src/platform/online/client";
import { readClient } from "../../src/platform/online/wire";
import { DISCONNECT_MS } from "../../src/platform/suspend";
import { App } from "../../src/ui/app";
import { avatarArt } from "../../src/ui/avatars";
import { Lobby } from "../lobby";
import type { Line, Player } from "../lobby";

HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];

let lobby: Lobby;
const phones: Phone[] = [];
beforeEach(() => {
  vi.useFakeTimers();
  document.body.replaceChildren();
  lobby = new Lobby();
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
      send: (m) => { if (open) setTimeout(() => { if (open) socket.onmessage?.({ data: JSON.stringify(m) }); }, 20); },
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
      if (!open || !m || at !== lobby) return;
      if (m.t === "hello") player = lobby.enter(line, m); else if (player) lobby.hear(player, m);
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
    await this.press(`.frtab[data-tab="${tab}"]`);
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
    await b.press(".frpair .frbtn");
    await a.friends("list");
    expect(a.read(".frname")).toBe("Bobby");
    expect(a.read(".frsub")).toContain("online");
    return [a, b];
  }

  it("are found, asked, accepted, challenged and played", async () => {
    const [a, b] = await friends();
    await a.press(".frfight");
    await a.setUp();
    expect(a.read(".mmk-status")).toBe("Waiting for Bobby…");
    expect(b.read(".invwho")).toBe("Ada");
    await b.press(".invbtn");
    expect(b.see(".invbar")).toBeNull();
    await b.setUp();
    await wait(8000);
    expect(a.myTurn).not.toBe(b.myTurn);
    await surrender(turn([a, b])[0]);
    expect(a.see(".mmk")).toBeNull();
  });

  it("can say no, and the one who asked is told", async () => {
    const [a, b] = await friends();
    await a.press(".frfight");
    await a.setUp();
    await b.press(".invghost");
    await wait(50);
    expect(a.see(".mmk")).toBeNull();
    expect(a.read(".screentoast")).toContain("Bobby said no");
    expect(b.see(".invbar")).toBeNull();
  });

  it("are not left with an invitation nobody is behind any more", async () => {
    const [a, b] = await friends();
    await a.press(".frfight");
    await a.setUp();
    await a.press(".mmk-cancel");
    expect(b.see(".invbar")).toBeNull();
    expect(a.see("#friends")).toBeTruthy();
    // Backing out of a challenge leaves the ordinary PLAY looking for a stranger.
    await a.press(".backbtn");
    await a.play();
    expect(a.read(".mmk-status")).not.toContain("Bobby");
  });

  it("are asked about before one is removed, and gone from both lists after", async () => {
    const [a, b] = await friends();
    await a.press(".frdrop");
    await a.press(".frkeep");
    expect(a.read(".frname")).toBe("Bobby");
    await a.press(".frdrop");
    await a.press(".frdrop.armed");
    expect(a.read(".frhint")).toContain("No friends yet");
    await b.friends("list");
    expect(b.read(".frhint")).toContain("No friends yet");
  });

  it("cannot be challenged while they are away, and the page says when there is no line", async () => {
    const [a, b] = await friends();
    b.lose();
    await wait(100);
    await a.press(".frfight");
    expect(a.see("#formation")).toBeNull();
    a.lose();
    await wait(100);
    expect(a.read(".frhint")).toContain("Connecting");
    expect(a.see(".frrow")).toBeNull();
  });
});

describe("the leaderboard", () => {
  it("has each player on the other's, with what they have now and not when they came", async () => {
    const a = new Phone("Ada"), b = new Phone("Bo", "av83");
    await wait(100);
    for (const [p, best] of [[a, 9_000], [b, 8_000]] as const) {
      (p.app as unknown as { profile: ProfileStore }).profile.recordClimb(best, 300);
      await p.press(".boardfab");
      await p.press('[data-board="climb"]');
    }
    await a.press('[data-board="climb"]');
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
