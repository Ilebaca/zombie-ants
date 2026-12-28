/** THE SMALL ONES THAT PASS THROUGH. Every one stands on `y`, faces right, and is about as big as an ant should be. */
import { INK, dot, eyes, figure, hash, line, put } from "./kit";
import type { Ctx } from "./kit";

const TAU = Math.PI * 2;

export interface Stance {
  x: number;
  y: number;
  /** 1 to the right and -1 to the left. */
  way?: number;
  /** How far it has walked, which is what its legs go by. Standing still, it does not move. */
  step?: number;
  size?: number;
  turn?: number;
}
const stand = (ctx: Ctx, { x, y, way = 1, size = 1, turn = 0 }: Stance, draw: () => void): void =>
  put(ctx, x, y, { size, wide: way, turn: turn * way }, draw);

export function ant(ctx: Ctx, s: Stance & { colour?: string; carry?: () => void; sprout?: number }): void {
  const { step = 0, colour = "#5a2a1c", carry, sprout = 0 } = s;
  stand(ctx, s, () => {
    const bob = Math.abs(Math.sin(step / 9)) * 1.6;
    figure(ctx, (pen) => {
      for (let i = 0; i < 3; i++) for (const side of [0, 1]) {
        const swing = Math.sin(step / 9 + i * 2.1 + side * Math.PI) * 6, root = -3 + i * 5;
        const foot = -11 + i * 11 + swing, lift = Math.max(0, Math.cos(step / 9 + i * 2.1 + side * Math.PI)) * 3 * Number(step !== 0);
        pen.line([root, -13 - bob, (root + foot) / 2 + (i - 1) * 4, -17 - bob, foot, -lift], 2.4, side ? colour : "#2c150e");
      }
      pen.dot(-17, -14 - bob, 11, 8, colour, 0.15);
      pen.dot(1, -14 - bob, 7, 5, colour);
      pen.dot(15, -18 - bob, 8.5, 7.5, colour);
      pen.line([18, -24 - bob, 21, -33 - bob, 29, -32 - bob], 2, colour);
      pen.line([14, -25 - bob, 14, -35 - bob, 22, -38 - bob], 2, colour);
    }, 2.2);
    dot(ctx, -20, -17 - bob, 4.5, 2.4, "rgba(255,255,255,.22)", 0.15);
    dot(ctx, 18, -19 - bob, 2.6, 3, "#fff");
    dot(ctx, 18.8, -19 - bob, 1.3, 1.6, INK);
    if (sprout > 0) mushroom(ctx, 10, -25 - bob, 0.62 * sprout, -0.12);
    carry?.();
  });
}

export function mushroom(ctx: Ctx, x: number, y: number, size: number, turn = 0): void {
  put(ctx, x, y, { size, turn }, () => {
    figure(ctx, (pen) => { pen.line([0, 2, -2, -10, 0, -20], 6, "#ff9ad4"); pen.dot(0, -27, 14, 11, "#ff4fb0"); }, 2.2);
    dot(ctx, -5, -31, 4, 2.6, "#ffd0ec", -0.4);
  });
}

/** Legs: how it holds them. `hang` on a thread, `run` on the ground, `kick` on its back or in the air. */
export function spider(ctx: Ctx, s: Stance & { legs: "hang" | "run" | "kick"; time: number; look?: number; shut?: number; squash?: number; wave?: number }): void {
  const { x, y, legs, time, look = 0, shut = 0, squash = 0, size = 1, turn = 0, wave = 0 } = s, body = "#33222b";
  put(ctx, x, y, { size, turn, wide: 1 + squash * 0.35, tall: 1 - squash * 0.4 }, () => {
    figure(ctx, (pen) => {
      for (const side of [-1, 1]) for (let i = 0; i < 4; i++) {
        const spread = (i - 1.5) * 9;
        const move = legs === "run" ? Math.sin(time * 26 + i * 1.7 + side) * 5 : legs === "kick" ? Math.sin(time * 19 + i * 2.3 + side * 1.4) * 9 : Math.sin(time * 2.2 + i) * 1.5;
        const up = wave && side === 1 && i === 0 ? wave * (26 + Math.sin(time * 15) * 6) : 0;
        const knee = legs === "hang" ? -8 + spread * 0.9 : -13 + spread * 0.55, foot = legs === "hang" ? 7 + spread * 1.5 : 16 + spread * 0.35;
        pen.line([side * 8, spread * 0.45, side * (27 + move * 0.4), knee + move * 0.5 - up * 0.6, side * (31 + Math.abs(spread) * 0.12 + move * 0.5), foot + move - up * 1.9], 2.6, body);
      }
      pen.dot(0, -5, 15, 14, body);
      pen.dot(0, 7, 10.5, 9.5, body);
    }, 1.6);
    dot(ctx, -5, -10, 5, 3.4, "rgba(255,255,255,.2)", -0.5);
    eyes(ctx, 0, 7, 4.6, 4, look, shut, "#ffffff");
  });
}

/** Walking on its front feet and pushing with the back ones, which is how it is done. */
export function dungBeetle(ctx: Ctx, s: Stance & { push?: number; wipe?: number }): void {
  const { step = 0, push = 0, wipe = 0 } = s, shell = "#4a2230";
  stand(ctx, s, () => {
    put(ctx, 0, 0, { turn: -0.35 * push }, () => {
      figure(ctx, (pen) => {
        for (let i = 0; i < 3; i++) {
          const swing = Math.sin(step / 8 + i * 2.2) * 6;
          if (i === 2 && wipe) pen.line([10, -14, 20, -24, 17 + Math.sin(step / 3) * 3, -31], 3, shell);
          else pen.line([-10 + i * 10, -12, -12 + i * 12, -8, -14 + i * 14 + swing, 0], 3, shell);
        }
        pen.dot(-4, -16, 18, 13, shell);
        pen.dot(16, -15, 9, 8.5, shell);
      }, 2.2);
      line(ctx, [-16, -24, -4, -20, 4, -27], 1.6, "#1c0d13");
      dot(ctx, -9, -22, 6, 2.6, "rgba(255,255,255,.25)", -0.3);
      dot(ctx, 19, -17, 3.4, 3.8, "#ffe08a"); dot(ctx, 20, -17, 1.7, 2.2, INK);
    });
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

export function bat(ctx: Ctx, x: number, y: number, size: number, flap: number, turn = 0): void {
  const up = Math.sin(flap), colour = "#141a3c";
  put(ctx, x, y, { size, turn }, () => {
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * 4, -4);
      ctx.quadraticCurveTo(side * 16, -14 - up * 12, side * 36, -4 - up * 18);
      ctx.quadraticCurveTo(side * 28, 0 - up * 5, side * 25, 8 - up * 6);
      ctx.quadraticCurveTo(side * 19, 0, side * 14, 9 - up * 2);
      ctx.quadraticCurveTo(side * 9, 2, side * 4, 8);
      ctx.fillStyle = colour;
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(side * 1, -10); ctx.lineTo(side * 6, -19); ctx.lineTo(side * 8, -8);
      ctx.fill();
    }
    dot(ctx, 0, 0, 7.5, 10, colour);
    dot(ctx, -3, -5, 1.8, 2, "#ffe27a"); dot(ctx, 3, -5, 1.8, 2, "#ffe27a");
  });
}

export function elephant(ctx: Ctx, s: Stance & { colour: string; trunk?: number }): void {
  const { step = 0, colour, trunk = 0 } = s;
  stand(ctx, s, () => {
    for (const [x, phase] of [[-19, 0], [-9, Math.PI], [9, Math.PI], [18, 0]] as const) {
      line(ctx, [x, -22, x + Math.sin(step / 7 + phase) * 6, 0], 9, colour);
    }
    dot(ctx, 0, -31, 27, 18, colour);
    dot(ctx, 28, -39, 14, 14, colour);
    line(ctx, [38, -38, 47, -24 - trunk * 10, 44 + trunk * 14, -8 - trunk * 42], 6, colour);
    dot(ctx, 19, -39, 10, 14, "rgba(40,30,70,.16)", 0.2);
    line(ctx, [-26, -34, -34, -26, -32 + Math.sin(step / 9) * 3, -16], 2.4, colour);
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

export function butterfly(ctx: Ctx, x: number, y: number, size: number, turn: number, open: number, wing: string, light: string): void {
  put(ctx, x, y, { size, turn }, () => {
    for (const side of [-1, 1]) put(ctx, 0, 0, { wide: side * Math.max(0.14, open) }, () => {
      figure(ctx, (pen) => { pen.dot(12, -9, 13, 10, wing, -0.6); pen.dot(9, 8, 9, 7.5, wing, 0.5); }, 2);
      dot(ctx, 13, -10, 7, 5, light, -0.6); dot(ctx, 9, 8, 4, 3.4, light, 0.5);
    });
    figure(ctx, (pen) => pen.line([0, -9, 0, 9], 3, "#2a1a24"), 0.8);
    line(ctx, [0, -10, -3, -17, -7, -19], 1.5, INK); line(ctx, [0, -10, 3, -17, 7, -19], 1.5, INK);
  });
}

/** A ball of dry twigs. */
export function tumbleweed(ctx: Ctx, x: number, y: number, r: number, turn: number): void {
  put(ctx, x, y, { turn, size: r / 30 }, () => {
    dot(ctx, 0, 0, 27, 27, "rgba(122,72,30,.4)");
    for (let i = 0; i < 13; i++) {
      const a = hash(i) * TAU, b = a + 1.4 + hash(i + 40) * 1.8, out = 26 + hash(i + 9) * 5;
      line(ctx, [Math.cos(a) * out, Math.sin(a) * out, Math.cos((a + b) / 2) * out * (hash(i + 80) - 0.2), Math.sin((a + b) / 2) * out * (hash(i + 80) - 0.2), Math.cos(b) * out, Math.sin(b) * out],
        2.6, i % 3 ? "#8a5226" : "#5e3516");
    }
  });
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
