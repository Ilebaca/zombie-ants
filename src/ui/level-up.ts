/**
 * A LEVEL GOING UP: its square fills from the bottom to the top, and then one line of light goes
 * across every level there is. Asked for directly, for all of them, so the Anthill's rooms and an
 * ant's page say it with this. The moving itself is level-up.css.
 */
import { el } from "./chrome";
import "./level-up.css";

/** All of it, in ms, and all of a room opening (level-up.css has the parts). */
export const LEVEL_UP_MS = 1_050, ROOM_OPENS_MS = 1_900;

/** The squares that are moving, and what puts them to rest. */
const moving = new WeakMap<HTMLElement, () => void>();

/**
 * Show the last of these squares as the one just bought. A level bought on top of one that is still
 * filling ends that one and starts its own. Over, nothing of it is left on the squares: an animation
 * that is still on them plays again each time their screen comes back.
 */
export function levelUp(row: HTMLElement | null | undefined): void {
  if (!row) return;
  moving.get(row)?.();
  const on = Array.from(row.querySelectorAll<HTMLElement>(".on")), last = on[on.length - 1];
  if (!last) return;
  const line = el("i", "lv-shine");
  line.setAttribute("aria-hidden", "true");
  row.classList.add("lv-up");
  row.style.setProperty("--share", String(on.length / row.childElementCount));
  last.classList.add("lv-new");
  row.appendChild(line);
  const rest = (): void => {
    clearTimeout(timer);
    moving.delete(row);
    line.remove();
    last.classList.remove("lv-new");
    row.classList.remove("lv-up");
    row.style.removeProperty("--share");
  };
  const timer = setTimeout(rest, LEVEL_UP_MS);
  moving.set(row, rest);
}
