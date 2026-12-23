/**
 * ARRIVING: what Home shows the first time a player comes back to it in a new chapter.
 *
 * A new chapter is the same place with the marker moved on, so one painting fades into the
 * next. A new AREA is somewhere else, and is travelled to (`area-scene.ts`).
 *
 * It plays once per chapter, held on the save (`Profile.chapterSeen`). Until it has been
 * seen Home keeps the old painting up, so there is something to arrive from. A tap goes
 * straight to the end; being interrupted leaves it to be played next time.
 */
import { REGION_CHAPTERS, chapterOf, regionName, regionOf } from "../platform";
import type { Cue, ProfileStore } from "../platform";
import { AREA_LOOKS } from "./area-looks";
import { BURST, DIVE, DONE, LEAVE, draw } from "./area-scene";
import type { AreaScene } from "./area-scene";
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
    this.travel(host, home, old, next, from, to, hooks, seen, turn);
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
    from: number, to: number, hooks: ArrivalHooks, seen: () => void, turn: number,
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
    cover.setAttribute("aria-label", `New area: ${scene.name}. ${scene.chapters}`);
    Object.assign(cover.style, {
      left: `${box.left - outer.left}px`, top: `${box.top - outer.top}px`,
      width: `${box.width}px`, height: `${box.height}px`,
    });
    cover.appendChild(canvas);
    host.appendChild(cover);

    let began: number | null = null, frameId = 0, arrived = false, hurried = false;
    // Every sound once, on the frame its picture lands.
    const cues: Array<[number, Cue]> = [[DIVE, "travel"], [BURST - 80, "destroy"], [BURST + 180, "prize"]];
    const tick = (now: number): void => {
      if (!hooks.visible()) { this.cancel(); return; }
      began ??= now;
      if (hurried && now - began < LEAVE) { cues.length = 0; began = now - LEAVE; }
      const t = now - began;
      while (cues[0] && t >= cues[0][0]) hooks.play((cues.shift() as [number, Cue])[1]);
      // The real Home changes underneath, while there is nothing of it to be seen.
      if (!arrived && t >= BURST) { arrived = true; seen(); }
      if (t >= DONE) { this.cancel(); return; }
      cover.style.opacity = String(1 - Math.max(0, (t - LEAVE) / (DONE - LEAVE)));
      draw(ctx, scene, t);
      frameId = requestAnimationFrame(tick);
    };
    // A tap has seen enough: to the last of it, not to a bare cut.
    cover.onclick = () => { hurried = true; };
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
function layout(home: HTMLElement, width: number): { art: number; drop: number } {
  const css = getComputedStyle(home);
  const px = (text: string): number => Number(/(-?[\d.]+)px/.exec(text)?.[1] ?? 0);
  return { art: Math.max(width, px(css.backgroundSize)), drop: px(css.backgroundPosition.split(" ").slice(1).join(" ")) };
}
