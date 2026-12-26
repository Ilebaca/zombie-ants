/** How a handful of things won flies to the figure that counts them. One motion, everywhere. */

/** The most that is ever drawn, however much was won. */
export const MOST = 12;
/** They well up out of what was won together, and hang about it a moment... */
const SPREAD_MS = 620;
/** ...then go up one after another, each this long on the way. */
export const leaveMs = (i: number): number => 400 + i * 34;
const PULL_MS = 640;
export const landMs = (i: number): number => leaveMs(i) + PULL_MS;
/** How long the count takes over each one that lands. */
export const SETTLE_MS = 120;

/** When the last of them is counted. */
export const settledMs = (count: number): number => (count > 0 ? landMs(count - 1) + SETTLE_MS : 0);

/** How much of `amount` has been counted, `elapsed` after they appeared. */
export function counted(amount: number, count: number, elapsed: number): number {
  let shown = 0;
  for (let i = 0; i < count; i++) {
    const packet = Math.floor(amount * (i + 1) / count) - Math.floor(amount * i / count);
    const landed = Math.max(0, Math.min(1, (elapsed - landMs(i)) / SETTLE_MS));
    shown += packet * (1 - (1 - landed) ** 3);
  }
  return shown;
}

interface Point { x: number; y: number }
const unit = (n: number): number => Math.max(0, Math.min(1, n));
/** The same scatter every time for the `i`th, and no pattern to it. */
const scatter = (i: number, salt: number): number => {
  const n = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return n - Math.floor(n);
};

/**
 * Put the `i`th where it is now. It drifts out of where it was won to somewhere around it,
 * slowing as it goes, and is then drawn in, faster and faster, until it lands.
 */
export function placeFlyer(el: HTMLElement, i: number, elapsed: number, from: Point, to: Point): void {
  const age = elapsed - scatter(i, 3) * 90;
  const out = 1 - (1 - unit(age / SPREAD_MS)) ** 3;
  const pull = unit((elapsed - leaveMs(i)) / PULL_MS) ** 2.6;
  el.style.visibility = age <= 0 || pull >= 1 ? "hidden" : "visible";
  // The golden angle keeps them from landing on each other; the rest is chance.
  const angle = i * 2.39996 + (scatter(i, 1) - 0.5) * 0.9, reach = 26 + scatter(i, 2) * 46;
  const at = { x: from.x + Math.cos(angle) * reach * out, y: from.y + Math.sin(angle) * reach * out };
  const x = at.x + (to.x - at.x) * pull, y = at.y + (to.y - at.y) * pull;
  const size = (0.3 + 0.7 * out) * (1 - 0.3 * pull);
  const turn = Math.cos(angle) * 22 * out * (1 - pull);
  el.style.transform = `translate3d(${x}px,${y}px,0) translate(-50%,-50%) rotate(${turn}deg) scale(${size})`;
  el.style.opacity = String(unit(age / 180));
}
