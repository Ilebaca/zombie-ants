/** THE SMALL ONES: what passes through the air and the water behind Home. */
import { INK, dot, eyes, figure, line, put } from "./kit";
import type { Ctx } from "./kit";

/** Hanging on its thread, feeling about a little with its legs. */
export function spider(ctx: Ctx, s: { x: number; y: number; time: number; look?: number; shut?: number; size?: number }): void {
  const { x, y, time, look = 0, shut = 0, size = 1 } = s, body = "#33222b";
  put(ctx, x, y, { size }, () => {
    figure(ctx, (pen) => {
      for (const side of [-1, 1]) for (let i = 0; i < 4; i++) {
        const spread = (i - 1.5) * 9, move = Math.sin(time * 2.2 + i + side * 0.6) * 2.4;
        pen.line([side * 8, spread * 0.45, side * (27 + move * 0.4), spread * 0.9 - 8 + move * 0.5, side * (31 + Math.abs(spread) * 0.12 + move * 0.5), spread * 1.5 + 7 + move], 2.6, body);
      }
      pen.dot(0, -5, 15, 14, body);
      pen.dot(0, 7, 10.5, 9.5, body);
    }, 1.6);
    dot(ctx, -5, -10, 5, 3.4, "rgba(255,255,255,.2)", -0.5);
    eyes(ctx, 0, 7, 4.6, 4, look, shut, "#ffffff");
  });
}

/** A shape against the sky. `flap` is where its wings are in the beat. */
export function bird(ctx: Ctx, x: number, y: number, size: number, flap: number, colour: string): void {
  const up = Math.sin(flap) * 9;
  put(ctx, x, y, { size }, () => {
    line(ctx, [-18, -up, -8, -up * 0.2 - 4, 0, 0], 3.4, colour);
    line(ctx, [18, -up, 8, -up * 0.2 - 4, 0, 0], 3.4, colour);
    dot(ctx, 0, 1, 4, 2.6, colour);
  });
}

export function fish(ctx: Ctx, x: number, y: number, size: number, turn: number, wag: number): void {
  put(ctx, x, y, { size, turn }, () => {
    figure(ctx, (pen) => {
      pen.line([-15, 0, -24, wag * 3, -30, -9 + wag * 5], 5, "#ff9b3d");
      pen.line([-15, 0, -24, wag * 3, -30, 9 + wag * 5], 5, "#ff9b3d");
      pen.line([-2, -8, -5, -14, -10, -13], 4, "#ff9b3d");
      pen.dot(0, 0, 18, 10, "#ffb84d");
    }, 2.2);
    dot(ctx, -1, 4, 11, 3.6, "#ffe3a8");
    dot(ctx, 10, -2, 3.2, 3.4, "#fff"); dot(ctx, 11, -2, 1.7, 2, INK);
  });
}

export function fly(ctx: Ctx, x: number, y: number, time: number): void {
  const beat = Math.abs(Math.sin(time * 40));
  for (const side of [-1, 1]) dot(ctx, x + side * 7, y - 6, 7, 2.5 + beat * 3, "rgba(255,255,255,.75)", side * -0.6);
  figure(ctx, (pen) => pen.dot(x, y, 5.5, 4.8, "#3b3346"), 1.4);
  dot(ctx, x - 2.4, y - 1.5, 1.6, 1.8, "#ff5a4a"); dot(ctx, x + 2.4, y - 1.5, 1.6, 1.8, "#ff5a4a");
}

/** Something round that lives in the lava, up to its chin in it. */
export function emberling(ctx: Ctx, x: number, y: number, up: number, look: number, shut: number): void {
  if (up <= 0) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x - 60, y - 90, 120, 90);
  ctx.clip();
  const top = y - 34 * up;
  figure(ctx, (pen) => { pen.dot(x, top + 24, 25, 25, "#ff8a1f"); pen.line([x - 9, top + 2, x - 13, top - 5], 5, "#ff8a1f"); pen.line([x + 9, top + 2, x + 13, top - 5], 5, "#ff8a1f"); }, 2.4);
  dot(ctx, x - 9, top + 9, 7, 4, "#ffd05a", -0.5);
  eyes(ctx, x, top + 18, 9, 6.4, look, shut, "#fffbe0");
  line(ctx, [x - 4, top + 28, x, top + 31, x + 4, top + 28], 2, INK);
  ctx.restore();
}
