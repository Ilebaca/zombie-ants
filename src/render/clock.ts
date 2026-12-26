/**
 * THE TIME THE BOARD RUNS ON.
 *
 * Everything drawn over a moment asks this clock rather than the machine's, so the last blow
 * of a match can be watched slowly. What is slowed stays that far behind for good: nothing
 * jumps to catch up, and whatever is started afterwards starts on the same clock.
 */
let slow = { from: 0, to: 0, rate: 1 };
let behind = 0;

const lost = (at: number): number =>
  Math.max(0, Math.min(at, slow.to) - slow.from) * (1 - slow.rate);

export function boardNow(): number {
  const at = performance.now();
  return at - behind - lost(at);
}

/** Run at `rate` of the usual speed for the next `ms`. */
export function slowDown(rate: number, ms: number): void {
  const at = performance.now();
  behind += lost(at);
  slow = { from: at, to: at + ms, rate };
}
