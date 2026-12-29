/** Thousand, million, billion, trillion. Past the last there is another T for every thousand times. */
const UNITS = ["K", "M", "B", "T"] as const;

/**
 * A number as a player reads it: 940, 23K, 1.2M, 4.8B, 6T, 1TT, 1TTT. The one way it is done, on the
 * screens and on the boards alike.
 *
 * One decimal only while the figure is under ten of its unit, because that is where the
 * decimal carries information: 1.2M is meaningfully different from 1.9M, and 457.3K is
 * three characters of noise. Cut off rather than rounded, so 999,900 reads as 999K and never
 * as the 1000K that would follow 999K on screen.
 */
export function compact(n: number): string {
  let left = Math.min(Number.MAX_VALUE, Math.max(0, Math.floor(n))), unit = 0;
  while (left >= 1000) { left /= 1000; unit++; }
  const shown = unit && left < 10 ? Math.floor(left * 10) / 10 : Math.floor(left);
  const past = Math.max(0, unit - UNITS.length);
  return `${shown}${unit ? UNITS[Math.min(unit, UNITS.length) - 1] : ""}${"T".repeat(past)}`;
}
