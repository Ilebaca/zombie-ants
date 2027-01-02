/**
 * A LEVEL GOING UP: its square fills from the bottom to the top, and then one line of light goes
 * across every level there is. Asked for directly, for all of them, so the Anthill's rooms and an
 * ant's page say it with this. The moving itself is level-up.css.
 */
import { el } from "./chrome";
import "./level-up.css";

/** All of it, in ms, and all of a room opening (level-up.css has the parts). */
export const LEVEL_UP_MS = 1_050, ROOM_OPENS_MS = 1_900;

/**
 * WHAT HAS JUST HAPPENED, AND HOW LONG AGO. A screen is drawn again by every purchase, and somebody
 * buying quickly must not cut short what the one before began: it goes on from where it was.
 */
export function recently(): { now: (what: string) => void; since: (what: string, lasts: number) => number | null } {
  const at = new Map<string, number>();
  return {
    now: (what) => { at.set(what, performance.now()); },
    since: (what, lasts) => {
      const ago = performance.now() - (at.get(what) ?? -Infinity);
      return ago < lasts ? ago : null;
    },
  };
}

/** Show the last of these squares as the one just bought. `row` is the squares, already drawn with it. */
export function levelUp(row: HTMLElement | null, since: number | null): void {
  const on = Array.from(row?.querySelectorAll<HTMLElement>(".on") ?? []), last = on[on.length - 1];
  if (!row || !last || since === null) return;
  const line = el("i", "lv-shine");
  line.setAttribute("aria-hidden", "true");
  row.classList.add("lv-up");
  row.style.setProperty("--since", `${Math.round(since)}ms`);
  row.style.setProperty("--share", String(on.length / row.childElementCount));
  last.classList.add("lv-new");
  row.appendChild(line);
}
