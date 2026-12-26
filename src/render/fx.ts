/**
 * Transient combat/movement flourishes: a travelling comet trail, a clash burst, a capture pop.
 *
 * Time-based and read-only — they never touch game state. Positions are stored as board
 * coordinates and resolved to pixels at draw time, so an effect mid-flight survives a resize.
 */
import type { Coord, Player } from "../engine";
import type { Layout } from "./layout";
import { COL, hexA, ownerCol } from "./palette";
import { frontEase, revealStepMs } from "./reveal";
import { boardNow } from "./clock";
import { rrect } from "./shapes";

type Fx =
  | { type: "flow"; path: Coord[]; owner: Player; t: number; dur: number }
  | { type: "clash"; at: Coord; t: number; dur: number }
  | { type: "pop"; at: Coord; owner: Player; t: number; dur: number }
  | { type: "crumble"; at: Coord; owner: Player | null; vein: boolean; t: number; dur: number }
  | { type: "wave"; at: Coord; owner: Player; reach: number; t: number; dur: number }
  | { type: "blink"; at: Coord; owner: Player | null; t: number; dur: number };

const TAU = 6.283;

/**
 * Milliseconds the streak takes to cross one tile.
 *
 * Read off `revealStepMs` rather than restated, which is not tidiness: that function
 * SHORTENS the step past six tiles so a long send lands inside a second and a half, and a
 * copy of the constant here did not — so on a ten-step Travel the comet was still crawling
 * a second after the ground it was supposed to be laying had finished filling.
 */
const flowStepMs = (steps: number): number => revealStepMs(steps);

/**
 * How long a destroyed tile takes to go.
 *
 * The engine removes it the instant it dies, so this is the ONLY thing that says it was
 * ever there — losing ground has to be as visible as taking it, or a trail eaten by venom
 * simply is not there any more the next time you look at the board.
 */
export const CRUMBLE_MS = 520;
/** The share of that spent going white-hot, before it breaks up. */
const FLASH = 0.42;

/**
 * How long a tile changing hands blanks out for.
 *
 * The same white-out a destroyed tile gets, without the shatter — what was there is beaten,
 * and the colony that beat it is filling the ground underneath while the flash fades off.
 * Matched to one reveal slot so the flash clears as the fill lands.
 */
const BLINK_MS = 280;
/** Where the flash peaks. Quick in, slow out, so the new colour emerges rather than pops. */
const BLINK_PEAK = 0.34;

export class FxLayer {
  private items: Fx[] = [];

  reduced = typeof matchMedia === "function"
    ? matchMedia("(prefers-reduced-motion: reduce)").matches
    : false;

  flow(path: Coord[], owner: Player, delay = 0): void {
    if (this.reduced || path.length < 2) return;
    // The streak keeps pace with the fill front (reveal.ts): same tiles-per-second, so the
    // comet arrives exactly as the ground it crossed finishes filling.
    const steps = Math.max(1, path.length - 1);
    this.items.push({
      type: "flow", path: path.slice(), owner, t: boardNow() + delay,
      dur: this.reduced ? 1 : flowStepMs(steps) * steps,
    });
  }

  clash(at: Coord, delay = 0): void {
    this.items.push({ type: "clash", at, t: boardNow() + delay, dur: this.reduced ? 1 : 520 });
  }

  pop(at: Coord, owner: Player, delay = 0): void {
    this.items.push({
      type: "pop", at, owner, t: boardNow() + delay, dur: this.reduced ? 1 : 380,
    });
  }

  /**
   * A tile being destroyed: it holds for a moment, whites out, then shatters.
   *
   * Drawn over ground the engine has already cleared, which is what gives the tile its stay
   * of execution without any of that living on the tile itself (PROJECT_GUIDE.md §5).
   */
  crumble(at: Coord, owner: Player | null, vein = false, delay = 0): void {
    this.items.push({
      type: "crumble", at, owner, vein,
      t: boardNow() + delay, dur: this.reduced ? 1 : CRUMBLE_MS,
    });
  }

  /**
   * A tile changing hands: it whites out and the new owner is underneath when it clears.
   *
   * Only for ground that had to be BEATEN — an enemy tile or a wild garrison. Walking onto
   * empty ground destroys nothing, so it just fills.
   */
  blink(at: Coord, owner: Player | null, delay = 0): void {
    this.items.push({
      type: "blink", at, owner, t: boardNow() + delay, dur: this.reduced ? 1 : BLINK_MS,
    });
  }

  /** A ring rolling out over the board from something that mattered. `reach` is in tiles. */
  wave(at: Coord, owner: Player, reach: number, delay = 0): void {
    if (this.reduced) return;
    this.items.push({ type: "wave", at, owner, reach, t: boardNow() + delay, dur: 720 });
  }

  clear(): void { this.items.length = 0; }

  draw(ctx: CanvasRenderingContext2D, layout: Layout): void {
    const now = boardNow();
    const ts = layout.ts;
    this.items = this.items.filter((f) => now - f.t < f.dur);

    for (const f of this.items) {
      const k = (now - f.t) / f.dur;
      if (k < 0 && f.type !== "crumble") continue;   // still waiting for its turn in the run

      if (f.type === "flow") {
        const pts = f.path.map((p) => ({ x: layout.cx(p.c), y: layout.cy(p.r) }));
        const glow = ownerCol(f.owner, "glow");
        ctx.save();
        ctx.shadowColor = glow; ctx.shadowBlur = 12; ctx.fillStyle = glow;
        // four trailing dots, each lagging the head slightly, make a comet tail
        for (let d = 0; d < 4; d++) {
          const lag = Math.max(0, k - d * 0.08);
          // The head rides the fill front's own curve — away fast, settling at the end —
          // or the comet and the ground it is laying would be moving at different speeds.
          const seg = (pts.length - 1) * frontEase(lag);
          const i = Math.min(pts.length - 2, Math.floor(seg));
          const lt = seg - i;
          const a = pts[i] as { x: number; y: number };
          const b = pts[i + 1] as { x: number; y: number };
          ctx.globalAlpha = (1 - k) * (1 - d * 0.2);
          ctx.beginPath();
          ctx.arc(a.x + (b.x - a.x) * lt, a.y + (b.y - a.y) * lt, ts * 0.07, 0, TAU);
          ctx.fill();
        }
        ctx.restore();

      } else if (f.type === "clash") {
        const x = layout.cx(f.at.c), y = layout.cy(f.at.r);
        ctx.save();
        ctx.globalAlpha = 1 - k; ctx.strokeStyle = "#fff"; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(x, y, ts * 0.2 + ts * 0.4 * k, 0, TAU); ctx.stroke();
        ctx.fillStyle = hexA(COL.gold ?? "#ffd23f", 1 - k);
        for (let i = 0; i < 6; i++) {
          const a = i * 1.05 + k * 3, rr = ts * 0.3 * k;
          ctx.beginPath();
          ctx.arc(x + Math.cos(a) * rr, y + Math.sin(a) * rr, ts * 0.05 * (1 - k), 0, TAU);
          ctx.fill();
        }
        ctx.restore();

      } else if (f.type === "wave") {
        const x = layout.cx(f.at.c), y = layout.cy(f.at.r);
        const out = 1 - (1 - k) ** 3, r = ts * (0.4 + f.reach * out);
        ctx.save();
        ctx.globalAlpha = (1 - k) ** 1.5;
        ctx.strokeStyle = ownerCol(f.owner, "glow"); ctx.lineWidth = ts * 0.5 * (1 - out) + 2;
        ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
        ctx.strokeStyle = "#fff"; ctx.lineWidth = Math.max(1.5, ts * 0.07 * (1 - k));
        ctx.beginPath(); ctx.arc(x, y, r + ts * 0.12, 0, TAU); ctx.stroke();
        ctx.restore();

      } else if (f.type === "blink") {
        const a = k < BLINK_PEAK ? k / BLINK_PEAK : 1 - (k - BLINK_PEAK) / (1 - BLINK_PEAK);
        const x = layout.x0(f.at.c), y = layout.y0(f.at.r);
        ctx.save();
        // The loser's colour under the flash, so the tile is still theirs as it goes.
        if (f.owner) {
          ctx.globalAlpha = Math.max(0, 1 - k / BLINK_PEAK);
          ctx.fillStyle = ownerCol(f.owner);
          rrect(ctx, x, y, ts, ts, ts * 0.2); ctx.fill();
        }
        ctx.globalAlpha = 1;
        ctx.fillStyle = `rgba(255,255,255,${a.toFixed(3)})`;
        rrect(ctx, x, y, ts, ts, ts * 0.2); ctx.fill();
        ctx.restore();

      } else if (f.type === "crumble") {
        const x = layout.cx(f.at.c), y = layout.cy(f.at.r);
        const base = f.owner ? ownerCol(f.owner) : "#8b98ad";
        ctx.save();

        if (k < FLASH) {
          // Still standing, and going white. The rim lights first so the tile reads as
          // being burned out from its edge rather than simply fading.
          const heat = Math.max(0, k / FLASH);      // before its turn it simply stands
          const half = f.vein ? ts * 0.17 : ts * 0.5;
          rrect(ctx, x - half, y - half, half * 2, half * 2, ts * 0.2);
          ctx.fillStyle = base;
          ctx.fill();
          if (k < 0) { ctx.restore(); continue; }
          ctx.fillStyle = `rgba(255,255,255,${(0.15 + 0.85 * heat).toFixed(3)})`;
          ctx.fill();
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = Math.max(2, ts * 0.06) * (0.4 + heat);
          ctx.stroke();

        } else {
          // Gone. What is left is the blast: a ring pushing out and the pieces flying.
          const b = (k - FLASH) / (1 - FLASH);
          ctx.globalAlpha = 1 - b;
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = Math.max(1.5, ts * 0.05) * (1 - b);
          ctx.beginPath(); ctx.arc(x, y, ts * (0.18 + 0.55 * b), 0, TAU); ctx.stroke();

          ctx.fillStyle = base;
          for (let i = 0; i < 7; i++) {
            const a = i * (TAU / 7) + f.at.c * 0.7 + f.at.r * 1.3;   // seeded by the tile
            const d = ts * (0.1 + 0.5 * b);
            const s = ts * 0.08 * (1 - b);
            ctx.beginPath();
            ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d + ts * 0.25 * b * b, s, 0, TAU);
            ctx.fill();
          }
        }
        ctx.restore();

      } else {
        const x = layout.cx(f.at.c), y = layout.cy(f.at.r);
        ctx.save();
        ctx.globalAlpha = 1 - k; ctx.strokeStyle = ownerCol(f.owner, "glow"); ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(x, y, ts * 0.1 + ts * 0.35 * k, 0, TAU); ctx.stroke();
        ctx.restore();
      }
    }
  }
}
