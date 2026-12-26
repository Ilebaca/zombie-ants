/** The big moments: a slowed clock, a shake, a push in, and what earns them. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { boardNow, slowDown } from "../clock";
import { Impact } from "../impact";
import { Layout } from "../layout";

let now = 0;
beforeEach(() => { now += 100_000; vi.spyOn(performance, "now").mockImplementation(() => now); });
afterEach(() => { vi.restoreAllMocks(); });

const layout = (): Layout => Object.assign(new Layout(9), { width: 390, height: 560, ts: 39, ox: 19, oy: 104 });

describe("the board's clock", () => {
  it("runs slowly for as long as it is told, and never jumps", () => {
    const start = boardNow();
    slowDown(0.25, 1000);
    expect(boardNow()).toBe(start);
    now += 400;
    expect(boardNow() - start).toBeCloseTo(100);
    now += 600;
    expect(boardNow() - start).toBeCloseTo(250);
    now += 500;
    expect(boardNow() - start, "it caught up").toBeCloseTo(750);
  });

  it("can be slowed again before it has recovered", () => {
    const start = boardNow();
    slowDown(0.5, 1000);
    now += 500;
    slowDown(0.5, 1000);
    expect(boardNow() - start).toBeCloseTo(250);
    now += 1000;
    expect(boardNow() - start).toBeCloseTo(750);
  });
});

describe("a blow", () => {
  it("leans in on its tile, lets go, and is over", () => {
    const at = { c: 8, r: 0 }, l = layout(), impact = new Impact(false);
    impact.push(at, 1.7, 1000);
    now += 400;
    const held = impact.frame(l)!;
    expect(held.zoom).toBeCloseTo(1.7);
    expect(l.cx(at.c) * held.zoom + held.x, "the tile slid away").toBeCloseTo(l.cx(at.c));
    expect(l.cy(at.r) * held.zoom + held.y).toBeCloseTo(l.cy(at.r));
    now += 601;
    expect(impact.frame(l)).toBeNull();
  });

  it("shakes less and less, and never shows the edge of the picture", () => {
    const l = layout(), impact = new Impact(false);
    impact.shake(0.17, 600);
    let early = 0, late = 0;
    for (let t = 0; t < 600; t += 10) {
      const f = impact.frame(l);
      if (f) {
        expect(f.x).toBeLessThanOrEqual(0.001);
        expect(f.y).toBeLessThanOrEqual(0.001);
        expect(f.x + l.width * f.zoom).toBeGreaterThanOrEqual(l.width - 0.001);
        expect(f.y + l.height * f.zoom).toBeGreaterThanOrEqual(l.height - 0.001);
        const off = Math.abs(f.x + (l.width * (f.zoom - 1)) / 2);
        if (t < 200) early = Math.max(early, off); else if (t > 400) late = Math.max(late, off);
      }
      now += 10;
    }
    expect(early).toBeGreaterThan(3);
    expect(late).toBeLessThan(early / 4);
  });

  it("lets a heavier shake finish, and never moves for somebody who asked for less motion", () => {
    const l = layout(), impact = new Impact(false);
    impact.shake(0.17, 600);
    now += 40;
    const heavy = impact.frame(l)!.zoom;
    impact.shake(0.02, 600);
    expect(impact.frame(l)!.zoom).toBe(heavy);
    const still = new Impact(true);
    still.shake(0.2, 600); still.push({ c: 1, r: 1 }, 2, 600);
    now += 100;
    expect(still.frame(l)).toBeNull();
  });
});
