/**
 * Resources just taken, flying to where Home keeps them.
 *
 * They are already the player's: this only shows where they went. The figure they belong to
 * is on Home and nowhere else, so it is brought up in its own place over whatever screen is
 * open, counts them in, and goes again.
 *
 * Nothing taken interrupts anything else. Each kind has one figure, however many times it is
 * won while it is up, and every handful flies to the end: "each animation should finish. If
 * the new same resources are collected they should smoothly merge."
 */
import { compact } from "../platform";
import type { Profile, ProfileStore } from "../platform";
import { hudMark } from "./chrome";
import { MOST, counted, placeFlyer, settledMs } from "./flight";
import "./collect.css";

export type Purse = "pheromone" | "mycel" | "larva" | "honey" | "colony";
/** Where on the glass one of them was won, or null for the middle of it. */
export type Origin = (purse: Purse) => DOMRect | null;

/** What each is on Home, the figure in it, and what flies. */
const HOME: Record<Purse, { at: string; figure: string | null; mark: string; text: (n: number) => string }> = {
  pheromone: { at: ".tn-coin.c-pheromone", figure: ".tn-num", mark: "pheromone", text: String },
  mycel: { at: ".tn-coin.c-mycel", figure: ".tn-num", mark: "mycel", text: String },
  larva: { at: ".hatchfab", figure: null, mark: "brood", text: String },
  // It has no place on Home. It is spent in the Shop, and that is where it goes.
  honey: { at: '#mainNav [data-nav="shop"]', figure: null, mark: "honey", text: String },
  colony: { at: "#colonyHero", figure: ".col-n", mark: "swords", text: compact },
};
const PURSES = Object.keys(HOME) as Purse[];
/** How long the figures stay to be read once the last has landed, and take to come and go. */
const HOLD_MS = 420, FADE_MS = 160;

interface Handful { amount: number; flyers: HTMLElement[]; start: { x: number; y: number }; began: number | null }
/** One kind of thing in the air: Home's field for it, and every handful on its way there. */
interface Field {
  purse: Purse;
  el: HTMLElement;
  number: HTMLElement | null;
  end: { x: number; y: number };
  /** What it said before the first of them. */
  from: number;
  handfuls: Handful[];
  shown: number;
  hopped: number;
  /** When the last of them is counted, and how far it has faded in. */
  busy: number;
  seen: number;
}

let layer: HTMLElement | null = null, frame = 0, last = 0;
const fields = new Map<Purse, Field>();

/** Put away whatever is in the air. Nothing is lost by it: it was banked before it flew. */
export function cancelCollect(): void {
  cancelAnimationFrame(frame);
  layer?.remove();
  layer = null;
  fields.clear();
}

const balances = (p: Readonly<Profile>): Record<Purse, number> =>
  ({ pheromone: p.pheromone, mycel: p.mycel, larva: p.larva, honey: p.honey, colony: p.colony });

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

const inAir = (f: Field): number => f.handfuls.reduce((sum, h) => sum + h.amount, 0);

/** Home's field for this, standing where Home has it. */
function raise(purse: Purse, home: HTMLElement, host: HTMLElement, from: number): Field | null {
  const { at, figure } = HOME[purse];
  const ground = home.getBoundingClientRect();
  const real = (home.querySelector<HTMLElement>(at) ?? host.querySelector<HTMLElement>(at)), box = real?.getBoundingClientRect();
  if (!real || !box || box.width <= 0) return null;
  const el = lift(real), number = figure ? el.querySelector<HTMLElement>(figure) : null;
  Object.assign(el.style, {
    position: "absolute", margin: "0", inset: "auto", opacity: "0",
    left: `${box.left - ground.left}px`, top: `${box.top - ground.top}px`,
    width: `${box.width}px`, height: `${box.height}px`,
  });
  giveRoom(number, el);
  // They land on the mark, which is the same thing they are.
  const spot = (real.querySelector<HTMLElement>("img, svg") ?? real).getBoundingClientRect();
  const end = { x: spot.left + spot.width / 2 - ground.left, y: spot.top + spot.height / 2 - ground.top };
  return { purse, el, number, end, from, handfuls: [], shown: -1, hopped: -Infinity, busy: -Infinity, seen: 0 };
}

function fly(host: HTMLElement, before: Record<Purse, number>, after: Record<Purse, number>, from: Origin): void {
  const home = host.querySelector<HTMLElement>("#home");
  if (!home || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  if (layer?.parentElement !== host) cancelCollect();

  // A page over the deck hides Home and the tabs, and what is not laid out cannot be measured.
  const away = [home.closest(".deck.hidden"), host.querySelector("#mainNav.hidden")];
  for (const one of away) one?.classList.remove("hidden");
  const glass = host.getBoundingClientRect();
  for (const purse of PURSES) {
    const known = fields.get(purse);
    // Two claims can be settled in one go; neither may count what the other already did.
    const amount = Math.min(after[purse] - before[purse], known ? after[purse] - known.from - inAir(known) : Infinity);
    if (amount <= 0) continue;
    const field = known ?? raise(purse, home, host, before[purse]);
    if (!field) continue;
    layer ??= host.appendChild(Object.assign(document.createElement("div"), { className: "collect" }));
    layer.setAttribute("aria-hidden", "true");
    if (!known) { fields.set(purse, field); layer.insertBefore(field.el, layer.querySelector(".home-gain-unit")); }
    const start = from(purse);
    const flyers = Array.from({ length: Math.min(MOST, amount) }, () => {
      const flyer = document.createElement("span");
      flyer.className = "home-gain-unit";
      flyer.appendChild(hudMark(HOME[purse].mark, 32));
      return flyer;
    });
    layer.append(...flyers);
    field.handfuls.push({
      amount, flyers, began: null,
      start: start && start.width > 0
        ? { x: start.left + start.width / 2 - glass.left, y: start.top + start.height / 2 - glass.top }
        : { x: glass.width / 2, y: glass.height / 2 },
    });
  }
  for (const one of away) one?.classList.add("hidden");
  if (!fields.size) return;
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(tick);
}

function tick(now: number): void {
  if (!layer?.isConnected) { cancelCollect(); return; }
  const passed = Math.min(50, Math.max(0, now - last));
  last = now;
  for (const f of fields.values()) {
    let sum = 0;
    for (const h of f.handfuls) {
      h.began ??= now;
      const t = now - h.began;
      h.flyers.forEach((flyer, i) => placeFlyer(flyer, i, t, h.start, f.end));
      sum += counted(h.amount, h.flyers.length, t);
      const done = settledMs(h.flyers.length);
      f.busy = Math.max(f.busy, h.began + done);
      if (t >= done) h.flyers.forEach((flyer) => flyer.remove());
    }
    const shown = Math.floor(sum + 1e-6);
    if (shown !== f.shown) {
      if (f.shown >= 0) f.hopped = now;
      f.shown = shown;
      if (f.number) f.number.textContent = HOME[f.purse].text(f.from + shown);
    }
    const hop = Math.sin(Math.PI * Math.min(1, (now - f.hopped) / 110));
    f.el.style.transform = hop > 0.001 ? `scale(${1 + 0.05 * hop})` : "none";
    // It comes and goes from wherever it had got to, so another handful just keeps it up.
    const leaving = now - f.busy > HOLD_MS;
    f.seen = Math.max(0, Math.min(1, f.seen + (leaving ? -passed : passed) / FADE_MS));
    f.el.style.opacity = String(f.seen);
    if (leaving && f.seen <= 0) { f.el.remove(); fields.delete(f.purse); }
  }
  if (!fields.size) { cancelCollect(); return; }
  frame = requestAnimationFrame(tick);
}
