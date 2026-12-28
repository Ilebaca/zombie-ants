/**
 * THE LINE TO THE SERVER.
 *
 * One of these for as long as the app is open. It keeps a socket up, puts it back when it
 * drops, and says hello each time with whatever the colony is wearing now. It knows
 * nothing about matches or friends: it hands messages on and sends what it is given.
 *
 * Nothing in the game waits for it. With no server address, no network or an old build it
 * simply never becomes `up`, and every caller has an offline answer.
 */
import type { SpeciesId } from "../../engine";
import { RULES } from "../build";
import { deviceKind } from "../native";
import type { Loadout } from "./loadout";
import { WIRE_VERSION } from "./wire";
import type { ClientMessage, ServerMessage, TurnedAway } from "./wire";

/** Where the server is. Empty in a build that has none, which is a game against the AI. */
export const SERVER_URL: string = import.meta.env.VITE_SERVER_URL ?? "";

/** What a browser's WebSocket is, as far as this file is concerned. */
export interface Socket {
  send(text: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
}

export interface ClientOptions {
  url?: string;
  /** Who is playing, asked afresh on every connection. Null while nobody is signed in. */
  me: () => { token: string; species: SpeciesId; loadout: Loadout } | null;
  open?: (url: string) => Socket;
}

export type LineState = "off" | "connecting" | "up";

/** Silence longer than this is asked about, and unanswered for as long again is a dead line. */
const PING_MS = 8_000;
/** How long to leave it before trying again, doubling to the longer one. */
const RETRY_MS = 800, RETRY_MAX_MS = 30_000;
/** Different rules on the two ends. One of them is mid-update, so ask again in a while. */
const RETRY_OUTDATED_MS = 60_000;
/** While a match is on, somebody is waiting: never leave it longer than this. */
const RETRY_PLAYING_MS = 2_500;

export class OnlineClient {
  state: LineState = "off";
  /** This player's id on the server, once it has said hello back. */
  id: string | null = null;
  /** What the server calls this player. Null until it has said, and from one too old to. */
  name: string | null = null;
  /** Whether the server has a ranked queue and board. One too old would hang up on the question. */
  ranked = false;
  /** Why the server will not have this phone, if it will not. */
  refused: TurnedAway | null = null;
  /** A match is on, so a dropped line is put back as fast as it can be. */
  urgent = false;

  private socket: Socket | null = null;
  private running = false;
  private tries = 0;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private pulse: ReturnType<typeof setTimeout> | null = null;
  private readonly listeners = new Set<(message: ServerMessage) => void>();
  private readonly watchers = new Set<() => void>();
  private readonly url: string;

  constructor(private readonly opts: ClientOptions) { this.url = opts.url ?? SERVER_URL; }

  /** Whether this build has anybody to talk to at all. */
  get possible(): boolean { return !!this.url; }

  start(): void {
    if (this.running || !this.possible) return;
    this.running = true;
    this.connect();
  }

  stop(): void {
    this.running = false;
    this.hangUp();
    this.set("off");
  }

  /** Say hello again: another colony was signed in, or a refusal may no longer hold. */
  restart(): void {
    if (!this.possible) return;
    this.stop();
    this.refused = null;
    this.id = null;
    this.name = null;
    this.tries = 0;
    this.start();
  }

  send(message: ClientMessage): boolean {
    if (this.state !== "up") return false;
    this.socket?.send(JSON.stringify(message));
    return true;
  }

  /** Every message, in the order it arrived. */
  listen(fn: (message: ServerMessage) => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  /** The line went up or down. */
  watch(fn: () => void): () => void {
    this.watchers.add(fn);
    return () => { this.watchers.delete(fn); };
  }

  /** True as soon as the line is up, false if it is not by then. */
  ready(ms: number): Promise<boolean> {
    if (this.state === "up") return Promise.resolve(true);
    if (!this.possible || this.refused === "outdated") return Promise.resolve(false);
    if (this.refused || !this.running) this.restart(); else this.hurry();
    return new Promise((resolve) => {
      const done = (ok: boolean): void => { clearTimeout(timer); drop(); resolve(ok); };
      const timer = setTimeout(() => done(false), ms);
      const drop = this.watch(() => {
        if (this.state === "up") done(true); else if (this.refused) done(false);
      });
    });
  }

  /** The app has come back on screen, or somebody is waiting: do not sit out a long retry. */
  hurry(): void {
    if (!this.running || this.state !== "off" || this.refused) return;
    this.tries = 0;
    this.connect();
  }

  /**
   * One question before there is a colony to say hello with, on a line of its own. Null when
   * there is no answer: no signal, no server, or one that does not know the question.
   */
  askFirst(question: ClientMessage, ms: number): Promise<ServerMessage | null> {
    if (!this.possible) return Promise.resolve(null);
    return new Promise((resolve) => {
      let socket: Socket | null = null;
      const done = (answer: ServerMessage | null): void => {
        clearTimeout(timer);
        resolve(answer);
        const open = socket;
        socket = null;
        open?.close();
      };
      const timer = setTimeout(() => done(null), ms);
      try { socket = this.dial(); } catch { done(null); return; }
      const line = socket;
      line.onopen = () => line.send(JSON.stringify(question));
      line.onclose = () => { if (socket) done(null); };
      line.onmessage = (event) => {
        let answer: ServerMessage;
        try { answer = JSON.parse(String(event.data)) as ServerMessage; } catch { return; }
        done(answer.t === "turned-away" ? null : answer);
      };
    });
  }

  /* --------------------------------------------------------------------- THE SOCKET */

  private dial(): Socket { return this.opts.open?.(this.url) ?? (new WebSocket(this.url) as unknown as Socket); }

  private connect(): void {
    this.clearTimers();
    const me = this.opts.me();
    if (!me) { this.set("off"); return; }
    this.set("connecting");
    let socket: Socket;
    try {
      socket = this.dial();
    } catch { this.dropped(); return; }
    this.socket = socket;
    socket.onopen = () => {
      socket.send(JSON.stringify({ t: "hello", wire: WIRE_VERSION, rules: RULES, device: deviceKind(), ...me } satisfies ClientMessage));
    };
    socket.onmessage = (event) => { if (this.socket === socket) this.hear(String(event.data)); };
    socket.onclose = () => { if (this.socket === socket) this.dropped(); };
    this.listenForLife();
  }

  private hear(text: string): void {
    let message: ServerMessage;
    try { message = JSON.parse(text) as ServerMessage; } catch { return; }
    this.listenForLife();
    if (message.t === "welcome") { this.id = message.id; this.name = message.name ?? null; this.ranked = message.ranked === true; this.tries = 0; this.refused = null; this.set("up"); return; }
    if (message.t === "turned-away") {
      // "Busy" is a matter of time, and so is an update. Nothing else is.
      if (message.why !== "busy") this.refused = message.why;
      return;
    }
    if (message.t === "pong") return;
    for (const fn of [...this.listeners]) fn(message);
  }

  /** A phone that lost its signal is told nothing, so a quiet line is asked. */
  private listenForLife(): void {
    if (this.pulse) clearTimeout(this.pulse);
    this.pulse = setTimeout(() => {
      this.send({ t: "ping" });
      this.pulse = setTimeout(() => this.dropped(), PING_MS);
    }, PING_MS);
  }

  private dropped(): void {
    this.hangUp();
    this.set("off");
    const old = this.refused === "outdated";
    if (!this.running || (this.refused && !old)) return;
    const wait = old ? RETRY_OUTDATED_MS
      : Math.min(RETRY_MS * 2 ** this.tries++, this.urgent ? RETRY_PLAYING_MS : RETRY_MAX_MS);
    // Spread out, or a server coming back meets everybody in the same second.
    this.retry = setTimeout(() => this.connect(), wait * (0.7 + Math.random() * 0.6));
  }

  private hangUp(): void {
    this.clearTimers();
    const socket = this.socket;
    this.socket = null;
    socket?.close();
  }

  private clearTimers(): void {
    if (this.retry) clearTimeout(this.retry);
    if (this.pulse) clearTimeout(this.pulse);
    this.retry = this.pulse = null;
  }

  private set(state: LineState): void {
    if (this.state === state) return;
    this.state = state;
    for (const fn of [...this.watchers]) fn();
  }
}
