/**
 * Resources just taken, flying to where Home keeps them.
 *
 * They are already the player's: this only shows where they went. The figure they belong to
 * is on Home and nowhere else, so it is brought up in its own place over whatever screen is
 * open, counts them in, and goes again.
 */
import { compact } from "../platform";
import type { Profile, ProfileStore } from "../platform";
import { hudMark } from "./chrome";
import { MOST, counted, placeFlyer, settledMs } from "./flight";
import "./collect.css";

export type Purse = "pheromone" | "mycel" | "larva" | "colony";
/** Where on the glass one of them was won, or null for the middle of it. */
export type Origin = (purse: Purse) => DOMRect | null;

/** What each is on Home, the figure in it, and what flies. */
const HOME: Record<Purse, { at: string; figure: string | null; mark: string; text: (n: number) => string }> = {
  pheromone: { at: ".tn-coin.c-pheromone", figure: ".tn-num", mark: "pheromone", text: String },
  mycel: { at: ".tn-coin.c-mycel", figure: ".tn-num", mark: "mycel", text: String },
  larva: { at: ".hatchfab", figure: null, mark: "brood", text: String },
  colony: { at: "#colonyHero", figure: ".col-n", mark: "swords", text: compact },
};
const PURSES = Object.keys(HOME) as Purse[];
/** How long the figures stay to be read once the last has landed, and take to come and go. */
const HOLD_MS = 420, FADE_MS = 160;

let stop: (() => void) | null = null;
/** Put away whatever is in the air. Nothing is lost by it: it was banked before it flew. */
export function cancelCollect(): void { stop?.(); }

const balances = (p: Readonly<Profile>): Record<Purse, number> =>
  ({ pheromone: p.pheromone, mycel: p.mycel, larva: p.larva, colony: p.colony });

/** Call before the claim, and call what comes back once it is settled. */
export function collecting(owner: HTMLElement, store: ProfileStore): (from: Origin) => void {
  // Asked now: what was pressed is often gone by the time its claim is settled.
  const host = owner.closest<HTMLElement>("#app"), before = balances(store.get());
  return (from) => {
    if (host) fly(host, before, balances(store.get()), from);
  };
}

/**
 * The figure was as wide as what it said, and the copy froze it there: counting from 98 to 146
 * showed "1...". It takes the room it needs, and so does everything around it.
 */
function giveRoom(number: HTMLElement | null, field: HTMLElement): void {
  for (let at = number; at && at !== field; at = at.parentElement) {
    for (const side of ["width", "inline-size", "max-width", "max-inline-size"]) at.style.removeProperty(side);
    at.style.overflow = "visible";
    at.style.textOverflow = "clip";
    at.style.flexShrink = "0";
  }
}

/** Home's own copy of a control, as it looks there, to stand on a screen whose styles are not Home's. */
function lift(real: HTMLElement): HTMLElement {
  const copy = real.cloneNode(true) as HTMLElement;
  const from = [real, ...Array.from(real.querySelectorAll<HTMLElement>("*"))];
  const to = [copy, ...Array.from(copy.querySelectorAll<HTMLElement>("*"))];
  from.forEach((node, i) => {
    const style = getComputedStyle(node), on = to[i];
    if (!on) return;
    on.removeAttribute("id");
    for (const name of Array.from(style)) on.style.setProperty(name, style.getPropertyValue(name));
    on.style.animation = on.style.transition = "none";
  });
  copy.querySelectorAll(".newtag").forEach((tag) => tag.remove());
  return copy;
}

function fly(host: HTMLElement, before: Record<Purse, number>, after: Record<Purse, number>, from: Origin): void {
  cancelCollect();
  const won = PURSES.filter((purse) => after[purse] > before[purse]);
  const home = host.querySelector<HTMLElement>("#home");
  if (!home || !won.length || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

  // A page over the deck hides Home, and what is not laid out has no place to be measured.
  const deck = home.closest<HTMLElement>(".deck.hidden");
  deck?.classList.remove("hidden");
  const glass = host.getBoundingClientRect(), ground = home.getBoundingClientRect();
  const layer = document.createElement("div");
  layer.className = "collect";
  layer.setAttribute("aria-hidden", "true");
  const flights = won.flatMap((purse) => {
    const { at, figure, mark } = HOME[purse];
    const real = home.querySelector<HTMLElement>(at), box = real?.getBoundingClientRect();
    if (!real || !box || box.width <= 0) return [];
    const field = lift(real);
    Object.assign(field.style, {
      position: "absolute", margin: "0", inset: "auto",
      left: `${box.left - ground.left}px`, top: `${box.top - ground.top}px`,
      width: `${box.width}px`, height: `${box.height}px`,
    });
    layer.appendChild(field);
    const number = figure ? field.querySelector<HTMLElement>(figure) : null;
    giveRoom(number, field);
    // They land on the mark, which is the same thing they are.
    const spot = (real.querySelector<HTMLElement>("img, svg") ?? real).getBoundingClientRect();
    const start = from(purse), amount = after[purse] - before[purse];
    const flyers = Array.from({ length: Math.min(MOST, amount) }, () => {
      const flyer = document.createElement("span");
      flyer.className = "home-gain-unit";
      flyer.appendChild(hudMark(mark, 32));
      return flyer;
    });
    return [{
      purse, field, amount, flyers, number,
      start: start && start.width > 0
        ? { x: start.left + start.width / 2 - glass.left, y: start.top + start.height / 2 - glass.top }
        : { x: glass.width / 2, y: glass.height / 2 },
      end: { x: spot.left + spot.width / 2 - ground.left, y: spot.top + spot.height / 2 - ground.top },
      shown: -1, hopped: -Infinity,
    }];
  });
  deck?.classList.add("hidden");
  if (!flights.length) return;
  for (const { flyers } of flights) layer.append(...flyers);
  host.appendChild(layer);

  const landed = Math.max(...flights.map((f) => settledMs(f.flyers.length)));
  let began: number | null = null, frame = 0;
  const tick = (now: number): void => {
    began ??= now;
    const t = now - began, out = landed + HOLD_MS;
    if (!layer.isConnected || t >= out + FADE_MS) { cancelCollect(); return; }
    layer.style.opacity = String(Math.min(1, t / FADE_MS, (out + FADE_MS - t) / FADE_MS));
    for (const f of flights) {
      f.flyers.forEach((flyer, i) => placeFlyer(flyer, i, t, f.start, f.end));
      const shown = Math.floor(counted(f.amount, f.flyers.length, t));
      if (shown !== f.shown) {
        if (f.shown >= 0) f.hopped = now;
        f.shown = shown;
        if (f.number) f.number.textContent = HOME[f.purse].text(before[f.purse] + shown);
      }
      const hop = Math.sin(Math.PI * Math.min(1, (now - f.hopped) / 110));
      f.field.style.transform = hop > 0.001 ? `scale(${1 + 0.05 * hop})` : "none";
    }
    frame = requestAnimationFrame(tick);
  };
  stop = () => { cancelAnimationFrame(frame); layer.remove(); stop = null; };
  frame = requestAnimationFrame(tick);
}
