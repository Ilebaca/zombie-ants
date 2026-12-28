/**
 * ARRIVING: what Home shows the first time a player comes back to it in a new chapter.
 *
 * A new chapter is the same place with the marker moved on, so one painting fades into the
 * next. A new AREA is somewhere else, and is travelled to (`area-scene.ts`).
 *
 * It plays once per chapter, held on the save (`Profile.chapterSeen`). Until it has been
 * seen Home keeps the old painting up, so there is something to arrive from. A tap skips the
 * journey and a second one what was found; being interrupted leaves it to be played next time.
 */
import { REGION_CHAPTERS, areaUnlocks, chapterOf, regionName, regionOf } from "../platform";
import type { Cue, ProfileStore } from "../platform";
import { AREA_LOOKS } from "./area-looks";
import { BURST, CLEAR, DIVE, DONE, LEAVE, LISTED, TITLE_FOOT, draw } from "./area-scene";
import type { AreaScene } from "./area-scene";
import { unlockList } from "./area-unlocks";
import { backdropFor } from "./backdrops";
import { el } from "./chrome";
import "./arrival.css";

/** How long one chapter's painting takes to become the next. The stylesheet reads it too. */
const FADE_MS = 1400;

/** The chapter Home should be painted as: where the player IS, unless they have yet to arrive. */
export function chapterShown(store: ProfileStore): number {
  const { colony, chapterSeen } = store.get();
  return Math.min(chapterOf(colony), chapterSeen);
}

export interface ArrivalHooks {
  /** Whether Home is really on screen, with nothing over it. */
  visible(): boolean;
  play(cue: Cue): void;
  /** Paint Home as the chapter it now is. */
  repaint(): void;
}

export class Arrival {
  private stop: (() => void) | null = null;
  /** Bumped by every start and stop, so a painting that loads late knows it is not wanted. */
  private turn = 0;

  get playing(): boolean { return this.stop !== null; }

  /** Nothing is remembered: the same arrival is played the next time Home is up. */
  cancel(): void {
    this.turn++;
    this.stop?.();
    this.stop = null;
  }

  async start(host: HTMLElement, home: HTMLElement, store: ProfileStore, hooks: ArrivalHooks): Promise<void> {
    const from = store.get().chapterSeen, to = chapterOf(store.get().colony);
    if (this.stop || to <= from || !hooks.visible()) return;
    const turn = ++this.turn;
    this.stop = () => {};                    // spoken for while the paintings load
    const pictures = await Promise.all([from, to].map((chapter) => picture(backdropFor(chapter))));
    // The launch cover and a sliding tab both come before this does.
    while (turn === this.turn && !settled(home, host)) await frame();
    if (turn !== this.turn) return;
    if (!hooks.visible()) { this.cancel(); return; }

    const seen = (): void => {
      store.update((p) => { p.chapterSeen = Math.max(p.chapterSeen, to); });
      hooks.repaint();
    };
    const [old, next] = pictures;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    if (regionOf(from) === regionOf(to) || still || !old || !next) { this.fade(home, seen, turn); return; }
    const unlocks = unlockList(areaUnlocks(from, to, store.get().granary), to);
    this.travel(host, home, old, next, from, to, unlocks, hooks, seen, turn);
  }

  /** The old painting, laid over the new one exactly as Home lays it, and let go. */
  private fade(home: HTMLElement, seen: () => void, turn: number): void {
    const over = el("div", "home-was");
    over.style.backgroundImage = home.style.backgroundImage;
    over.style.animationDuration = `${FADE_MS}ms`;
    over.setAttribute("aria-hidden", "true");
    home.prepend(over);
    seen();
    const timer = setTimeout(() => { if (turn === this.turn) this.cancel(); }, FADE_MS);
    this.stop = () => { clearTimeout(timer); over.remove(); };
  }

  private travel(
    host: HTMLElement, home: HTMLElement, old: HTMLImageElement, next: HTMLImageElement,
    from: number, to: number, unlocks: HTMLElement, hooks: ArrivalHooks, seen: () => void, turn: number,
  ): void {
    const box = home.getBoundingClientRect(), outer = host.getBoundingClientRect();
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) { this.fade(home, seen, turn); return; }
    const region = regionOf(to), last = region * REGION_CHAPTERS;
    const scene: AreaScene = {
      from: old, to: next, ...layout(home, box.width), width: box.width, height: box.height,
      old: look(regionOf(from)), next: look(region), name: regionName(region),
      chapters: `Chapters ${last - REGION_CHAPTERS + 1}–${last}`,
    };
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(box.width * dpr);
    canvas.height = Math.round(box.height * dpr);
    ctx.scale(dpr, dpr);

    const cover = el("div", "area-travel");
    cover.setAttribute("role", "status");
    const unlocked = Array.from(unlocks.children, (row) => row.textContent).join(", ");
    cover.setAttribute("aria-label", `New area: ${scene.name}. ${scene.chapters}. Unlocked: ${unlocked}`);
    unlocks.style.top = `${TITLE_FOOT * 100 + 2}%`;
    Object.assign(cover.style, {
      left: `${box.left - outer.left}px`, top: `${box.top - outer.top}px`,
      width: `${box.width}px`, height: `${box.height}px`,
    });
    cover.append(canvas, unlocks);
    host.appendChild(cover);

    let began: number | null = null, frameId = 0, arrived = false, skipTo = 0, t = 0;
    // Every sound once, on the frame its picture lands.
    const cues: Array<[number, Cue]> = [[DIVE, "travel"], [BURST - 80, "destroy"], [CLEAR + 180, "prize"]];
    const tick = (now: number): void => {
      if (!hooks.visible()) { this.cancel(); return; }
      began ??= now;
      if (now - began < skipTo) { cues.length = 0; began = now - skipTo; }
      t = now - began;
      while (cues[0] && t >= cues[0][0]) hooks.play((cues.shift() as [number, Cue])[1]);
      // The real Home changes underneath, while there is nothing of it to be seen.
      if (!arrived && t >= BURST) { arrived = true; seen(); }
      if (t >= DONE) { this.cancel(); return; }
      cover.style.opacity = String(1 - Math.max(0, (t - LEAVE) / (DONE - LEAVE)));
      unlocks.classList.toggle("in", t >= LISTED);
      draw(ctx, scene, t);
      frameId = requestAnimationFrame(tick);
    };
    // A tap has seen enough of the journey, and the next one of what is at the end of it.
    cover.onclick = () => { skipTo = t < LISTED ? LISTED : LEAVE; };
    this.stop = () => { cancelAnimationFrame(frameId); cover.remove(); };
    frameId = requestAnimationFrame(tick);
  }
}

const look = (region: number): (typeof AREA_LOOKS)[number] =>
  AREA_LOOKS[region - 1] ?? (AREA_LOOKS[0] as (typeof AREA_LOOKS)[number]);

const frame = (): Promise<unknown> => new Promise((next) => requestAnimationFrame(next));

/** On screen and not still sliding there. The cover over a launch is not something to play under. */
function settled(home: HTMLElement, host: HTMLElement): boolean {
  if (document.getElementById("splash")) return false;
  const at = home.getBoundingClientRect();
  return at.width > 0 && Math.abs(at.left - host.getBoundingClientRect().left) < 1;
}

/** Decoded and ready to draw, or null: a painting that will not load is not worth a wait. */
async function picture(url: string): Promise<HTMLImageElement | null> {
  const image = new Image();
  image.src = url;
  try { await image.decode(); return image; } catch { return null; }
}

/** How wide Home draws its painting and how far the foot hangs below it (skin.css, `#home`). */
export function layout(home: HTMLElement, width: number): { art: number; drop: number } {
  const css = getComputedStyle(home);
  const px = (text: string): number => Number(/(-?[\d.]+)px/.exec(text)?.[1] ?? 0);
  return { art: Math.max(width, px(css.backgroundSize)), drop: px(css.backgroundPosition.split(" ").slice(1).join(" ")) };
}
