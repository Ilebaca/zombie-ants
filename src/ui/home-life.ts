/**
 * HOME IS ALIVE. Over the painting behind Home there is weather, or whatever else is in that area's
 * air (`life/air.ts`). It is measured by the screen and not by the painting, so it is right on any.
 *
 * It is one canvas under everything that can be pressed. It draws only while Home is really being
 * looked at, and holds still the moment it is not. Somebody who has asked their phone for less
 * movement gets the painting as it always was.
 */
import { regionOf } from "../platform";
import { AIRS, VOLCANO, quake } from "./life/air";
import "./home-life.css";

/** About thirty pictures a second, which is what this needs and half what a phone would do. */
const FRAME_MS = 30;
/** How often to look again while there is nobody to draw for. */
const IDLE_MS = 400;
/** A phone's width in the units everything is drawn in, and how big a unit may get on anything wider. */
const PHONE = 842, BIGGEST = 0.55;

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

    let wide = -1, high = -1, unit = 0, dots = 1, region = 0;
    /** Seconds this area has been watched for: a pause in the watching is not a jump in the weather. */
    let t = 0, last = 0, shaken = false;
    /** The painting only: what there is to press stays where it is. */
    const shake = ([x, y]: readonly [number, number]): void => {
      const moved = x !== 0 || y !== 0;
      if (!moved && !shaken) return;
      shaken = moved;
      home.classList.toggle("quaking", moved);
      for (const [name, by] of [["--quake-x", x], ["--quake-y", y]] as const) if (moved) home.style.setProperty(name, `${by.toFixed(1)}px`); else home.style.removeProperty(name);
    };
    const draw = (seconds: number): void => {
      const now = regionOf(Number(home.dataset.chapter) || 1);
      if (now !== region) { region = now; t = 0; }
      if (home.clientWidth !== wide || home.clientHeight !== high) {
        wide = home.clientWidth; high = home.clientHeight;
        unit = Math.min(wide / PHONE, BIGGEST);
        dots = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(wide * dots);
        canvas.height = Math.round(high * dots);
      }
      t += seconds;
      shake(region === VOLCANO ? quake(t) : [0, 0]);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (!unit) return;
      ctx.setTransform(unit * dots, 0, 0, unit * dots, 0, 0);
      AIRS[region - 1]?.(ctx, t, { wide: wide / unit, high: high / unit });
    };

    let frameId = 0, timer: ReturnType<typeof setTimeout> | undefined;
    const tick = (now: number): void => {
      if (!home.isConnected) { this.stop(); return; }
      const seen = visible();
      canvas.classList.toggle("on", seen);
      if (!seen) { shake([0, 0]); timer = setTimeout(() => { frameId = requestAnimationFrame(tick); }, IDLE_MS); return; }
      // A tenth of a second at the most: a pause is not something that happened in the picture.
      if (!last || now - last >= FRAME_MS) { draw(last ? Math.min(0.1, (now - last) / 1000) : 0); last = now; }
      frameId = requestAnimationFrame(tick);
    };
    this.stopping = () => { cancelAnimationFrame(frameId); clearTimeout(timer); shake([0, 0]); canvas.remove(); };
    // Not until whoever is building Home has finished.
    timer = setTimeout(() => { frameId = requestAnimationFrame(tick); }, 0);
  }

  stop(): void {
    this.stopping?.();
    this.stopping = null;
  }
}
