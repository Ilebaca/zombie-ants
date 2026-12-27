/** The door, with real sockets: strangers, floods and lines that go dead. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import type { AddressInfo } from "node:net";
import { MAX_MESSAGE } from "../../src/platform/online/wire";
import type { ServerMessage } from "../../src/platform/online/wire";
import { Lobby } from "../lobby";
import { serve } from "../sockets";
import type { Running } from "../sockets";
import { entryOf, helloOf, profileOf } from "./players";

let running: Running, url = "";
const open: WebSocket[] = [];
async function start(heartbeat?: number): Promise<void> {
  running = await serve(new Lobby(), 0, heartbeat);
  url = `127.0.0.1:${(running.server.address() as AddressInfo).port}`;
}
beforeEach(() => start());
afterEach(async () => { for (const s of open.splice(0)) s.terminate(); await running.close(); });

async function call() {
  const socket = new WebSocket(`ws://${url}`);
  open.push(socket);
  const heard: ServerMessage[] = [];
  let shut = false;
  socket.on("message", (d) => heard.push(JSON.parse(String(d)) as ServerMessage));
  socket.on("close", () => { shut = true; });
  await new Promise((ok) => socket.once("open", ok));
  const until = async <T>(what: () => T | undefined | false): Promise<T> => {
    for (let i = 0; i < 300; i++) {
      const got = what();
      if (got) return got;
      await new Promise((ok) => setTimeout(ok, 10));
    }
    throw new Error(`waited too long; heard ${heard.map((m) => m.t).join()}`);
  };
  return {
    socket, heard, until,
    say: (m: unknown) => socket.send(JSON.stringify(m)),
    get: <T extends ServerMessage["t"]>(t: T) =>
      until(() => heard.find((m): m is Extract<ServerMessage, { t: T }> => m.t === t)),
    shut: () => until(() => shut),
  };
}

describe("the door", () => {
  it("lets two phones find each other", async () => {
    const [a, b] = [await call(), await call()];
    a.say(helloOf(profileOf("Ada"))); b.say(helloOf(profileOf("Bo")));
    a.say({ t: "find", entry: entryOf(profileOf("Ada")) });
    b.say({ t: "find", entry: entryOf(profileOf("Bo")) });
    const [one, two] = [await a.get("start"), await b.get("start")];
    expect(one.match.id).toBe(two.match.id);
    const health = await (await fetch(`http://${url}/health`)).json() as { online: number; matches: number };
    expect(health).toMatchObject({ ok: true, online: 2, matches: 1 });
    // A line that simply stops is an opponent who has gone.
    a.socket.terminate();
    expect((await b.get("foe")).away).toBeGreaterThan(0);
  });

  it("says whether a name is taken to somebody who is nobody yet", async () => {
    const a = await call(), b = await call();
    a.say(helloOf(profileOf("Ada")));
    expect((await a.get("welcome")).name).toBe("Ada");
    b.say({ t: "names", names: ["ada", "Bo"] });
    expect((await b.get("names")).taken).toEqual(["ada"]);
    b.say({ t: "names", names: Array(21).fill("x") });
    expect((await b.get("turned-away")).why).toBe("bad-message");
  });

  it.each([
    ["nonsense", "not json"],
    ["a move before hello", JSON.stringify({ t: "ping" })],
    ["a message nobody sends", JSON.stringify({ t: "win", match: "m" })],
  ])("hangs up on %s", async (_what, text) => {
    const a = await call();
    a.socket.send(text);
    expect((await a.get("turned-away")).why).toBe("bad-message");
    await a.shut();
  });

  it("hangs up on something enormous, and on somebody who will not stop talking", async () => {
    const big = await call();
    big.socket.send("x".repeat(MAX_MESSAGE + 1));
    await big.shut();
    const fast = await call();
    fast.say(helloOf(profileOf("Fast")));
    for (let i = 0; i < 60; i++) fast.say({ t: "ping" });
    expect((await fast.get("turned-away")).why).toBe("busy");
    await fast.shut();
  });

  it("drops a line that has stopped answering", async () => {
    await running.close();
    await start(40);
    const a = await call();
    a.say(helloOf(profileOf("Ada")));
    await a.get("welcome");
    a.socket.pause();                       // the phone is gone, and nobody was told
    await a.until(() => running.lobby.online === 0);
  });
});
