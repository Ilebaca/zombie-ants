/** How a handful of things won flies to the figure that counts them. One motion, everywhere. */

/** The most that is ever drawn, however much was won. */
export const MOST = 12;
/** When the `i`th leaves, and how long it is in the air. Close together, and not in step. */
export const leaveMs = (i: number): number => i * 32;
export const flyMs = (i: number): number => 720 + (i % 3) * 35;
/** How long the count takes over each one that lands. */
export const SETTLE_MS = 120;

/** When the last of them is counted. Not always the last to leave: they are not in step. */
export const settledMs = (count: number): number =>
  Math.max(0, ...Array.from({ length: count }, (_, i) => leaveMs(i) + flyMs(i) + SETTLE_MS));

/** How much of `amount` has been counted, `elapsed` after the first left. */
export function counted(amount: number, count: number, elapsed: number): number {
  let shown = 0;
  for (let i = 0; i < count; i++) {
    const packet = Math.floor(amount * (i + 1) / count) - Math.floor(amount * i / count);
    const landed = Math.max(0, Math.min(1, (elapsed - leaveMs(i) - flyMs(i)) / SETTLE_MS));
    shown += packet * (1 - (1 - landed) ** 3);
  }
  return shown;
}

interface Point { x: number; y: number }

/**
 * Put the `i`th where it is now. It bursts out of where it was won and hangs there for a
 * moment, then is drawn in, faster and faster, until it lands.
 */
export function placeFlyer(el: HTMLElement, i: number, elapsed: number, from: Point, to: Point): void {
  const t = Math.max(0, Math.min(1, (elapsed - leaveMs(i)) / flyMs(i)));
  el.style.visibility = elapsed < leaveMs(i) || t >= 1 ? "hidden" : "visible";
  const pull = t ** 2.8, burst = (1 - (1 - Math.min(1, t / 0.45)) ** 3) * (1 - pull);
  // The golden angle, so however many there are they never burst in a line.
  const angle = i * 2.39996 - 1.2, reach = 30 + (i % 4) * 9;
  const x = from.x + (to.x - from.x) * pull + Math.cos(angle) * reach * burst;
  const y = from.y + (to.y - from.y) * pull + Math.sin(angle) * reach * burst;
  const size = Math.min(1, 0.4 + t * 4) * (1 - 0.3 * pull);
  el.style.transform = `translate3d(${x}px,${y}px,0) translate(-50%,-50%) rotate(${Math.cos(angle) * 26 * burst}deg) scale(${size})`;
  el.style.opacity = String(Math.min(1, t * 10));
}
