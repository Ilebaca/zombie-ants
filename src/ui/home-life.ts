/**
 * HOME IS ALIVE. The painting behind Home has weather, an animal that blinks, and now and then a
 * little story of its own (`life/`): one at a time, with a good pause after it, and every one of
 * the area's before any comes round again.
 *
 * It is one canvas laid over the painting and under everything that can be pressed. It draws only
 * while Home is really being looked at, and holds still the moment it is not. Somebody who has
 * asked their phone for less movement gets the painting as it always was.
 */
import { REGION_CHAPTERS, regionOf } from "../platform";
import { layout } from "./arrival";
import { backdropFor } from "./backdrops";
import { areaAt, blink, lids } from "./life/areas";
import type { Area } from "./life/areas";
import type { Act } from "./life/acts";
import "./home-life.css";

/** About thirty pictures a second, which is what a painting needs and half what a phone would do. */
const FRAME_MS = 30;
/** How often to look again while there is nobody to draw for. */
const IDLE_MS = 400;
/** Seconds before the first story, and the least and most there can be between two of them. */
export const FIRST = 2.5, REST = [6, 13] as const;
/** What the painting is drawn in, whatever size a phone shows it at. */
const ART = { width: 842, height: 1871 } as const;

/** How many rounds in a hundred have the rare ones in them. */
export const RARELY = 22;

/** Whose turn it is. Every story once in an order of its own, and the same one twice running only if it is alone. */
export class Programme {
  private left: Act[] = [];
  private last: Act | null = null;
  constructor(private readonly acts: readonly Act[], private readonly random: () => number = Math.random) {}

  /** The next that could start `t` seconds into this area's day, if any could. */
  next(t: number): Act | null {
    if (!this.left.length) this.left = this.acts.filter((act) => !act.rare || this.random() * 100 < RARELY);
    const ready = this.left.filter((act) => act.when?.(t) ?? true);
    const fresh = ready.filter((act) => act !== this.last);
    const from = fresh.length ? fresh : ready;
    const act = from[Math.floor(this.random() * from.length)] ?? null;
    if (act) { this.left = this.left.filter((one) => one !== act); this.last = act; }
    return act;
  }
}

export class HomeLife {
  private stopping: (() => void) | null = null;

  /** Home has been built again: this is the one to live in now. */
  start(home: HTMLElement, visible: () => boolean): void {
    this.stop();
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    canvas.className = "home-life";
    canvas.setAttribute("aria-hidden", "true");
    home.prepend(canvas);

    let wide = 0, high = 0, fit = { scale: 1, left: 0, top: 0 };
    const measure = (): void => {
      wide = home.clientWidth; high = home.clientHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2), { art, drop } = layout(home, wide), scale = art / ART.width;
      canvas.width = Math.round(wide * dpr);
      canvas.height = Math.round(high * dpr);
      fit = { scale: scale * dpr, left: ((wide - art) / 2) * dpr, top: (high - ART.height * scale + drop) * dpr };
    };

    let chapter = 0, area: Area | null = null, programme = new Programme([]), picture = new Image();
    /** Seconds this area has been watched for: a pause in the watching is not a jump in the story. */
    let t = 0, act: Act | null = null, began = 0, due = FIRST, seed = 0, last = 0;
    const settle = (now: number): void => {
      const region = regionOf(now), was = chapter;
      chapter = now;
      area = areaAt(region, ((now - 1) % REGION_CHAPTERS) + 1);
      programme = new Programme(area.acts);
      picture = new Image();
      if (area.ground) picture.src = backdropFor(now);
      act = null;
      // The next mound along is the same place and the same day. Another area is not.
      if (!was || regionOf(was) !== region) t = 0;
      due = t + FIRST;
    };

    const draw = (seconds: number): void => {
      const now = Number(home.dataset.chapter) || 1;
      if (now !== chapter) settle(now);
      if (home.clientWidth !== wide || home.clientHeight !== high) measure();
      if (!area) return;
      t += seconds;
      if (act && t - began >= act.seconds) { act = null; due = t + REST[0] + Math.random() * (REST[1] - REST[0]); }
      if (!act && t >= due) {
        act = programme.next(t);
        began = t; seed = Math.random();
        if (!act) due = t + 2;
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(fit.scale, 0, 0, fit.scale, fit.left, fit.top);
      const at = t - began;
      area.ground?.(ctx, t, picture);
      lids(ctx, area, Math.max(blink(t), act?.shut?.(at) ?? 0));
      act?.draw(ctx, at, seed);
      area.air(ctx, t);
    };

    let frameId = 0, timer: ReturnType<typeof setTimeout> | undefined;
    const tick = (now: number): void => {
      if (!home.isConnected) { this.stop(); return; }
      const seen = visible();
      canvas.classList.toggle("on", seen);
      if (!seen) { timer = setTimeout(() => { frameId = requestAnimationFrame(tick); }, IDLE_MS); return; }
      // A tenth of a second at the most: a pause is not something that happened in the picture.
      if (!last || now - last >= FRAME_MS) { draw(last ? Math.min(0.1, (now - last) / 1000) : 0); last = now; }
      frameId = requestAnimationFrame(tick);
    };
    this.stopping = () => { cancelAnimationFrame(frameId); clearTimeout(timer); canvas.remove(); };
    // Not until whoever is building Home has finished.
    timer = setTimeout(() => { frameId = requestAnimationFrame(tick); }, 0);
  }

  stop(): void {
    this.stopping?.();
    this.stopping = null;
  }
}
