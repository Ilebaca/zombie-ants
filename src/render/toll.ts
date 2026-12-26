/**
 * TROOPS LOST ON A TILE THAT HELD: the number goes red and counts down to what is left.
 *
 * "When any troops are damaged, not destroyed completely, troop numbers should go red and
 * reduce with an animation instead of just snapping to the next number. This should include
 * abilities damage." The engine has finished by the time anything is drawn, so the counts the
 * board was last showing are kept here, and each one falls when the blow that cost it lands.
 * Troops sent away are not lost, and a tile that fell has a crumble or a white-out instead.
 */
import { garrisonOf, isHiveTerrain, key, tileAt } from "../engine";
import type { Coord, GameState, Player, Tile } from "../engine";
import { boardNow } from "./clock";

/** How long a number takes to come down, and then to lose its red. */
export const FALL_MS = 620;
export const COOL_MS = 420;

/** One blow: how long until it lands, and what it took, or what it left, whichever is known. */
export type Blow = { after: number } & ({ lost: number } | { left?: number });
interface Step { at: number; from: number; to: number }
interface Fall { owner: Player | null; steps: Step[]; last: number }

export class Toll {
  private seen = new Map<string, { owner: Player | null; count: number }>();
  private blows = new Map<string, { at: Coord; blows: Blow[] }>();
  private falls = new Map<string, Fall>();

  constructor(private reduced: boolean) {}

  clear(): void { this.seen.clear(); this.blows.clear(); this.falls.clear(); }

  /** What every tile is holding, as the board has just been showing it. */
  remember(state: GameState): void {
    for (const row of state.grid) for (const t of row) this.seen.set(key(t.c, t.r), { owner: t.owner, count: garrisonOf(t) });
  }

  hit(at: Coord, blow: Blow): void {
    const k = key(at.c, at.r), known = this.blows.get(k);
    if (known) known.blows.push(blow); else this.blows.set(k, { at, blows: [blow] });
  }

  /** The blows are all in, and the board is as they left it. */
  settle(state: GameState): void {
    const now = boardNow();
    for (const [k, { at, blows }] of this.blows) {
      const t = tileAt(state, at.c, at.r), was = this.seen.get(k);
      if (!t || !was || was.owner !== t.owner) continue;
      const left = garrisonOf(t);
      if (left <= 0 && !isHiveTerrain(t)) continue;
      blows.sort((a, b) => a.after - b.after);
      // A colony grows as its turn starts, in the same breath as it burns: what was lost is
      // still seen to go when the new troops have already covered it.
      const known = blows.reduce((n, b) => n + ("lost" in b ? b.lost : 0), 0);
      let count = was.count > left ? was.count : left + known;
      const steps = blows.map((blow, i): Step => {
        const to = i === blows.length - 1 ? left
          : Math.max(left, "lost" in blow ? count - blow.lost : blow.left ?? count);
        const step = { at: now + blow.after, from: count, to };
        count = to;
        return step;
      }).filter((s) => s.from > s.to);
      if (steps.length) this.falls.set(k, { owner: t.owner, steps, last: left });
    }
    this.blows.clear();
    this.remember(state);
  }

  /** What to write on a tile now, and how red, from 1 to 0. Null when it is simply its count. */
  shown(t: Tile): { count: number; hurt: number } | null {
    const k = key(t.c, t.r), fall = this.falls.get(k);
    if (!fall) return null;
    const now = boardNow(), end = (fall.steps[fall.steps.length - 1] as Step).at + FALL_MS + COOL_MS;
    if (t.owner !== fall.owner || now >= end) { this.falls.delete(k); return null; }
    let count = (fall.steps[0] as Step).from, hurt = 0;
    for (const { at, from, to } of fall.steps) {
      if (now < at) break;
      const p = this.reduced ? 1 : Math.min(1, (now - at) / FALL_MS);
      count = Math.round(from + (to - from) * (1 - (1 - p) ** 2));
      hurt = Math.max(0, Math.min(1, (at + FALL_MS + COOL_MS - now) / COOL_MS));
    }
    // Anything that has joined or left it since is counted straight away.
    return { count: Math.max(0, count + garrisonOf(t) - fall.last), hurt };
  }
}
