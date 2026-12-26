/**
 * THE BOARD TAKING A BLOW: a shake, or a push in on one tile.
 *
 * It moves the picture and nothing else. Both are over in about a second, which is too short
 * to be tapping through, and neither happens for somebody who has asked for less motion.
 */
import type { Coord } from "../engine";
import type { Layout } from "./layout";

interface Shake { from: number; ms: number; reach: number }
interface Push { at: Coord; from: number; ms: number; zoom: number }

/** How far into a push the picture begins to let go. */
export const LET_GO = 0.66;

const smooth = (t: number): number => t * t * (3 - 2 * t);
const unit = (t: number): number => Math.max(0, Math.min(1, t));

export class Impact {
  private jolt: Shake | null = null;
  private lean: Push | null = null;

  constructor(private reduced: boolean) {}

  clear(): void { this.jolt = this.lean = null; }

  /** `reach` is in tiles. A lighter one never cuts a heavier one short. */
  shake(reach: number, ms: number, after = 0): void {
    if (this.reduced) return;
    const now = performance.now() + after;
    if (this.jolt && now < this.jolt.from + this.jolt.ms && this.jolt.reach > reach) return;
    this.jolt = { from: now, ms, reach };
  }

  /** Lean in on a tile, hold there, and let go over the last third. */
  push(at: Coord, zoom: number, ms: number): void {
    if (!this.reduced) this.lean = { at, from: performance.now(), ms, zoom };
  }

  /** What the picture is moved by now, or null when it is standing still. */
  frame(layout: Layout): { x: number; y: number; zoom: number } | null {
    const now = performance.now();
    let x = 0, y = 0, zoom = 1;
    const push = this.lean;
    if (push) {
      const t = (now - push.from) / push.ms;
      if (t >= 1) this.lean = null;
      else {
        const depth = smooth(unit(t / 0.22)) * smooth(unit((1 - t) / (1 - LET_GO)));
        zoom += (push.zoom - 1) * depth;
        // About the tile, held inside the picture so its edge never shows.
        x += layout.cx(push.at.c) * (1 - zoom);
        y += layout.cy(push.at.r) * (1 - zoom);
      }
    }
    const jolt = this.jolt;
    if (jolt) {
      const t = (now - jolt.from) / jolt.ms;
      if (t >= 1) this.jolt = null;
      else if (t >= 0) {
        const left = (1 - t) ** 2 * jolt.reach * layout.ts, beat = (now - jolt.from) / 1000;
        // Just enough closer that a shaken picture still covers its frame.
        const cover = 1 + (2.4 * left) / Math.max(1, Math.min(layout.width, layout.height));
        x = (x - layout.width / 2) * cover + layout.width / 2 + Math.sin(beat * 71) * left;
        y = (y - layout.height / 2) * cover + layout.height / 2 + Math.sin(beat * 93 + 1) * left;
        zoom *= cover;
      }
    }
    return zoom === 1 && !x && !y ? null : { x, y, zoom };
  }
}
