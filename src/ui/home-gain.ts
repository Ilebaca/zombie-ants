/**
 * Presents already-credited troop gains on Home. This never awards units.
 * One receipt belongs to one ProfileStore; leaving Home saves only the unseen remainder.
 */
import type { Profile, ProfileStore } from "../platform";
import { hudMark, updateColonyBanner } from "./chrome";
import { MOST, counted, placeFlyer, settledMs } from "./flight";
import "./home-gain.css";

type Gain = NonNullable<Profile["pendingHomeGain"]>;

function available(store: ProfileStore): number {
  const p = store.get();
  return p.pendingHomeGain
    ? Math.min(p.pendingHomeGain.amount, Math.max(0, p.colony - p.pendingHomeGain.from)) : 0;
}

function matches(store: ProfileStore, gain: Gain): boolean {
  const held = store.get().pendingHomeGain;
  return held?.from === gain.from && held.amount === gain.amount && held.source === gain.source;
}

interface Flight {
  root: HTMLElement;
  store: ProfileStore;
  gain: Gain;
  amount: number;
  shown: number;
  frame: number;
  layer: HTMLElement | null;
  number: HTMLElement | null;
}

export class HomeGainAnimation {
  private flight: Flight | null = null;

  /** The banked balance minus only the match winnings still waiting to be shown. */
  displayedColony(store: ProfileStore): number {
    const f = this.flight;
    const remaining = f?.store === store && matches(store, f.gain)
      ? Math.min(available(store), f.amount - f.shown) : available(store);
    return store.get().colony - remaining;
  }

  cancel(): void {
    const f = this.flight;
    if (!f) return;
    cancelAnimationFrame(f.frame);
    f.layer?.remove();
    if (f.number) f.number.style.transform = "";
    f.store.acknowledgeHomeGain(f.gain, Math.min(available(f.store), f.amount - f.shown));
    this.flight = null;
  }

  /** `landed` once every troop is in the count, at once if there were none to fly. */
  start(root: HTMLElement, store: ProfileStore, visible: () => boolean, landed: () => void = () => {}): void {
    if (this.flight?.root === root && this.flight.store === store) return;
    this.cancel();
    const receipt = store.get().pendingHomeGain;
    if (!visible()) return;
    if (!receipt) { landed(); return; }
    const amount = available(store);
    if (amount < 1) { store.acknowledgeHomeGain(receipt); landed(); return; }
    const f: Flight = {
      root, store, gain: { ...receipt }, amount, shown: 0, frame: 0, layer: null, number: null,
    };
    this.flight = f;
    let stableSince = -1;
    let previousLeft = Infinity;
    let launched = -1;
    let lastChange = -Infinity;
    const collection = receipt.source === "granary";
    const collectionDuration = Math.min(1100, Math.max(240, amount * 75));
    const count = collection ? 0 : Math.min(MOST, amount);
    const lastSettled = settledMs(count);
    const particles: HTMLElement[] = [];
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

    const tick = (now: number): void => {
      if (!root.isConnected || !visible() || !matches(store, f.gain)) { this.cancel(); return; }
      // Reopening must not consume a saved reward underneath the launch cover.
      if (launched < 0 && (document.getElementById("splash") || document.fonts?.status === "loading")) {
        stableSince = -1;
        previousLeft = Infinity;
        f.frame = requestAnimationFrame(tick);
        return;
      }
      const play = root.querySelector<HTMLElement>("#goPlay");
      const banner = root.querySelector<HTMLElement>("#colonyHero");
      const number = banner?.querySelector<HTMLElement>(".col-n");
      if (!play || !banner || !number) { this.cancel(); return; }
      const rect = root.getBoundingClientRect();
      const from = play.getBoundingClientRect();
      const to = number.getBoundingClientRect();
      if (rect.width <= 0 || from.width <= 0 || to.width <= 0) {
        f.frame = requestAnimationFrame(tick);
        return;
      }
      // A tab can call onArrive while its 340ms slide is still moving.
      if (launched < 0) {
        if (Math.abs(rect.left - previousLeft) > 0.5) stableSince = now;
        previousLeft = rect.left;
        if (stableSince < 0) stableSince = now;
        if (now - stableSince < (collection ? 0 : 180)) { f.frame = requestAnimationFrame(tick); return; }
        if (reduceMotion) {
          updateColonyBanner(banner, store.get().colony, store.get().colony, store.get().roadClaimed, store.roadWaiting());
          store.acknowledgeHomeGain(f.gain);
          this.flight = null;
          landed();
          return;
        }
        launched = now;
        if (!collection) {
          f.layer = document.createElement("div");
          f.layer.className = "home-gain";
          f.layer.setAttribute("aria-hidden", "true");
          for (let i = 0; i < count; i++) {
            const particle = document.createElement("span");
            particle.className = "home-gain-unit";
            particle.appendChild(hudMark("swords", 32));
            f.layer.appendChild(particle);
            particles.push(particle);
          }
          root.appendChild(f.layer);
        }
      }

      const start = { x: from.left + from.width / 2 - rect.left, y: from.top + from.height / 2 - rect.top };
      const end = { x: to.left + to.width / 2 - rect.left, y: to.top + to.height / 2 - rect.top };
      // Counting begins at impact, smoothing each packet without writing the save per frame.
      const shown = collection ? amount * Math.min(1, (now - launched) / collectionDuration)
        : counted(amount, count, now - launched);
      particles.forEach((particle, i) => placeFlyer(particle, i, now - launched, start, end));
      /*
       * THE BAR FILLS ON ITS OWN SMOOTH RAMP, not on the packets.
       *
       * `shown` is a sum of per-icon ramps: each unit lands a moment after the one before
       * and eases in over its own, which is right for a COUNTER — a number that ticks up
       * as each icon arrives. Driving the bar off it made the fill move in one visible
       * step per icon, and a win pays few enough units that most flights are three or
       * four of them. A bar is a continuous quantity and has to read as one.
       *
       * So it runs one eased ramp across the WHOLE FLIGHT — from the first icon leaving
       * the PLAY button to the last one settling on the figure — which is both the
       * smoothest shape available and the one that reads as the bar filling because the
       * troops are arriving. Driven off the landings instead, it sat still for the first
       * two thirds of the animation and then did all its work in 320ms.
       *
       * It leads the COUNTER, deliberately: a bar is the quantity and the figure is the
       * tally of what has actually landed. They finish on the same frame, which is what
       * `lastSettled` is measured for.
       */
      const barFrom = launched;
      const barTo = launched + lastSettled;
      const ramp = Math.max(0, Math.min(1, (now - barFrom) / Math.max(1, barTo - barFrom)));
      /*
       * SMOOTHSTEP, not a cubic ease-in-out. Both leave and arrive at rest, which is
       * what stops the fill snapping on and stopping dead — but the cubic reaches three
       * times the average speed at the middle, so the bar lurches through the centre of
       * its own travel. Smoothstep peaks at one and a half, measured, which is the
       * flattest curve that still settles rather than halting.
       */
      const eased = ramp * ramp * (3 - 2 * ramp);
      const barShown = collection ? shown : amount * eased;
      const nextShown = Math.max(f.shown, Math.min(amount, Math.floor(shown)));
      // Give each visible number change time for one quick hop, even for huge gains.
      if (nextShown > f.shown && (now - lastChange >= 75 || nextShown === amount)) {
        f.shown = nextShown;
        lastChange = now;
      }
      const balance = this.displayedColony(store);
      updateColonyBanner(banner, balance, balance - f.shown + barShown, store.get().roadClaimed, store.roadWaiting());
      if (f.number !== number && f.number) f.number.style.transform = "";
      f.number = number;
      const hop = Math.sin(Math.PI * Math.min(1, Math.max(0, (now - lastChange) / 65)));
      number.style.transform = hop > 0.001
        ? `translateY(${-4 * hop}px) scale(${1 + 0.06 * hop})` : "";
      const finish = collection ? collectionDuration + 75 : lastSettled + 40;
      if (now - launched >= finish) {
        updateColonyBanner(banner, store.get().colony, store.get().colony, store.get().roadClaimed, store.roadWaiting());
        store.acknowledgeHomeGain(f.gain);
        f.layer?.remove();
        number.style.transform = "";
        this.flight = null;
        landed();
        return;
      }
      f.frame = requestAnimationFrame(tick);
    };
    f.frame = requestAnimationFrame(tick);
  }
}
