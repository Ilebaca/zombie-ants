/**
 * THE DOOR: sockets in, `Lobby` behind it.
 *
 * Everything here is about strangers. A message is read or refused before the lobby hears
 * it, nobody may talk faster than a game needs, and a line that has gone quiet is dropped
 * so the person across the board is not left waiting on it.
 */
import { createServer } from "node:http";
import type { Server } from "node:http";
import { WebSocketServer } from "ws";
import type { WebSocket } from "ws";
import { MAX_MESSAGE, readClient } from "../src/platform/online/wire";
import type { ServerMessage } from "../src/platform/online/wire";
import { rulesId } from "../src/engine";
import { Lobby } from "./lobby";
import type { Line, Player } from "./lobby";
import { mayLook, statsPage } from "./page";

/** A line that has not answered one of these by the next is gone. */
const HEARTBEAT_MS = 10_000;
/** Long enough for a slow phone to introduce itself. */
const HELLO_MS = 10_000;
/** Messages in a burst, and how many a second after that. A turn needs three. */
const BURST = 40, PER_SECOND = 10;
/** Lines from one address: a household and a school, not a farm. */
const PER_ADDRESS = 60;
/** And altogether, which is what one small machine should be asked to hold. */
const EVERYBODY = 5000;

export interface Running { server: Server; lobby: Lobby; close(): Promise<void> }

export function serve(lobby: Lobby, port: number, heartbeat = HEARTBEAT_MS, statsKey?: string): Promise<Running> {
  const server = createServer((req, res) => {
    // Without a password there is no such page.
    if (req.url === "/stats" && statsKey) {
      if (!mayLook(req.headers.authorization, statsKey)) {
        res.writeHead(401, { "www-authenticate": 'Basic realm="Zombie Ants", charset="UTF-8"', "cache-control": "no-store" });
        res.end();
        return;
      }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(statsPage(lobby.report(), lobby));
      return;
    }
    const ok = req.url === "/health";
    res.writeHead(ok ? 200 : 404, { "content-type": "application/json" });
    res.end(JSON.stringify(ok
      ? { ok: true, rules: rulesId(), online: lobby.online, matches: lobby.matches } : { ok: false }));
  });
  const sockets = new WebSocketServer({ server, maxPayload: MAX_MESSAGE });
  const alive = new WeakSet<WebSocket>();
  const from = new Map<string, number>();
  let closing = false;

  sockets.on("connection", (socket, req) => {
    // Hosts put a proxy in front, and it says who is really calling. The first name in that
    // list can be made up, so this slows a careless flood and `EVERYBODY` stops the rest.
    const address = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress).split(",")[0]?.trim() ?? "";
    const already = from.get(address) ?? 0;
    from.set(address, already + 1);
    socket.on("error", () => socket.terminate());

    const line: Line = {
      send: (m: ServerMessage) => { if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(m)); },
      close: (why) => { line.send({ t: "turned-away", why }); socket.close(1000, why); },
    };
    let player: Player | null = null;
    let allowance = BURST, counted = Date.now();
    const shy = setTimeout(() => { if (!player) line.close("bad-message"); }, HELLO_MS);

    alive.add(socket);
    socket.on("pong", () => alive.add(socket));
    socket.on("close", () => {
      clearTimeout(shy);
      const left = (from.get(address) ?? 1) - 1;
      if (left > 0) from.set(address, left); else from.delete(address);
      if (player && !closing) lobby.drop(player, line);
    });
    if (already >= PER_ADDRESS || sockets.clients.size > EVERYBODY) { line.close("busy"); return; }

    socket.on("message", (data) => {
      alive.add(socket);
      const now = Date.now();
      allowance = Math.min(BURST, allowance + ((now - counted) / 1000) * PER_SECOND);
      counted = now;
      if (--allowance < 0) { line.close("busy"); return; }
      const message = readClient(String(data));
      if (!message || (!player && message.t !== "hello" && message.t !== "names")) { line.close("bad-message"); return; }
      try {
        if (!player && message.t === "hello") player = lobby.enter(line, message);
        else if (player) lobby.hear(player, message);
        else if (message.t === "names") lobby.names(line, message.names);
      } catch (error) {
        // One player's message must never take everybody else's match down with it.
        console.error("message failed", message.t, error);
        line.close("bad-message");
      }
    });
  });

  const beat = setInterval(() => {
    for (const socket of sockets.clients) {
      if (!alive.has(socket)) { socket.terminate(); continue; }
      alive.delete(socket);
      socket.ping();
    }
  }, heartbeat);

  const close = (): Promise<void> => new Promise((done) => {
    clearInterval(beat);
    closing = true;                         // everybody has left at once; nobody is told
    for (const socket of sockets.clients) socket.terminate();
    sockets.close();
    server.close(() => { lobby.close(); done(); });
  });
  return new Promise((ready, failed) => {
    server.once("error", failed);
    server.listen(port, () => ready({ server, lobby, close }));
  });
}
