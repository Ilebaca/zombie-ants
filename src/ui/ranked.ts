/**
 * RANKED: where the player stands, and the whole ladder on either side of it.
 *
 * A page for every league, weakest to strongest, left to right, and it opens on the player's own.
 * Each is the same climb: the league's three masks up a bar, the name of the next league over it,
 * and the bar is filled as far as the player has come. Divine has nothing above it, so it has one
 * mask and a number. The buttons and the season stand still over all of it while the pages go by.
 *
 * The rules are platform/ranked.ts. Everything drawn here is a file in ranked-art/, called after
 * the league: `gold-back`, `gold-title`, and `gold-1` to `gold-3`. `numeral-1` to `numeral-3` are
 * the marks of the divisions on their own.
 */
import { DIVINE, LEAGUES, exact, numeral, placeName, placeOf, seasonLeft } from "../platform";
import type { League, Place, ProfileStore } from "../platform";
import { el, screenEl, toast } from "./chrome";
import { icon } from "./icons";
import "./ranked.css";

const ART = import.meta.glob<string>("./ranked-art/*.{webp,svg}", { eager: true, query: "?url", import: "default" });
const art = (name: string): string => ART[`./ranked-art/${name}.webp`] ?? ART[`./ranked-art/${name}.svg`] ?? "";

function picture(cls: string, name: string): HTMLImageElement {
  const img = el("img", cls) as HTMLImageElement;
  img.src = art(name);
  img.alt = "";
  img.draggable = false;
  return img;
}

/** The mask of a division. */
export const rankMask = ({ league, division }: Pick<Place, "league" | "division">, cls = ""): HTMLImageElement =>
  picture(`rkmask ${cls}`.trim(), `${league.id}-${division}`);

/** A rank as something to press or to stand beside a name: the mask, with its number on it. */
export function rankBadge(place: Place): HTMLElement {
  const badge = el("span", "rkbadge");
  badge.appendChild(rankMask(place));
  if (place.league.divisions.length) badge.appendChild(picture("rknum", `numeral-${place.division}`));
  return badge;
}

/** Points, and how much of the division they are in is behind them. */
export function rankBar(points: number): HTMLElement {
  const place = placeOf(points), bar = el("div", "rkbar"), fill = el("i");
  fill.style.width = `${Number.isFinite(place.to) ? (100 * (points - place.from)) / (place.to - place.from) : 100}%`;
  bar.appendChild(fill);
  return bar;
}

export interface RankedOptions {
  profile: ProfileStore;
  onBack: () => void;
  onPlay: () => void;
  onBoard: () => void;
}

/** Fetch the pictures of the league they are in ahead of time. */
export function warmRanked(points: number): void {
  const { league } = placeOf(points);
  for (const name of [`${league.id}-back`, `${league.id}-title`]) new Image().src = art(name);
}

/*
 * THE CLIMB, in the units of the design it was drawn in: 360 across, and the masks and names at
 * these heights. The stylesheet scales the whole of it to the room there is.
 */
const NEXT_Y = 35, STEPS = [{ y: 463, size: 58 }, { y: 325, size: 84 }, { y: 167, size: 98 }] as const;

/** How high up a page these points are. */
function heightOf(league: League, points: number): number {
  let from = league.from;
  const stops = [...STEPS.map((s) => s.y), NEXT_Y];
  for (const [i, wide] of league.divisions.entries()) {
    const low = stops[i] as number, high = stops[i + 1] as number;
    if (points < from + wide || i === league.divisions.length - 1) {
      return low + (high - low) * Math.max(0, Math.min(1, (points - from) / wide));
    }
    from += wide;
  }
  return NEXT_Y;
}

export function buildRanked({ profile, onBack, onPlay, onBoard }: RankedOptions): HTMLElement {
  const root = screenEl("ranked"), { points, ended, season } = profile.ranked(), mine = placeOf(points);

  const back = el("button", "backbtn");
  back.id = "rankedBack";
  back.appendChild(icon("back", 20));
  back.setAttribute("aria-label", "Back");
  back.onclick = onBack;
  const top = el("div", "rktop");
  top.appendChild(back);

  const rail = el("div", "rkrail");
  const pages = LEAGUES.map((league, at) => {
    const page = el("section", `rkpage is-${league.id}`);
    page.setAttribute("aria-label", at === mine.at ? `${placeName(mine)}, your league, ${exact(points)} points` : league.name);
    const scene = el("img", "rkback") as HTMLImageElement;
    scene.alt = "";
    scene.draggable = false;
    const room = el("div", "rkroom"), stage = el("div", "rkstage");
    if (at === DIVINE) divine(stage, league, points);
    else climb(stage, league, LEAGUES[at + 1] as League, points);
    room.appendChild(stage);
    page.append(scene, room);
    rail.appendChild(page);
    return { page, scene };
  });

  /** The big pictures, only for the page being looked at and the ones a swipe away. */
  const near = (at: number): void => {
    for (const i of [at, at - 1, at + 1]) {
      const page = pages[i], league = LEAGUES[i];
      if (page && league && !page.scene.src) page.scene.src = art(`${league.id}-back`);
    }
  };
  rail.addEventListener("scroll", () => { near(Math.round(rail.scrollLeft / (rail.clientWidth || 1))); }, { passive: true });
  near(mine.at);

  const foot = el("div", "rkfoot");
  const play = el("button", "cta rkplay", "PLAY");
  play.onclick = onPlay;
  const board = el("button", "ghostbtn rkboard", "Ranked Leaderboard");
  board.onclick = onBoard;
  const days = Math.ceil(seasonLeft() / 86_400_000);
  foot.append(play, board, el("p", "rkseason", `Season ${season} · ${days} ${days === 1 ? "day" : "days"} left`));
  root.append(rail, top, foot);

  // Once it is on the page and before it is painted, so that it never shows the first league on the way.
  queueMicrotask(() => {
    if (!root.isConnected) return;
    rail.scrollLeft = mine.at * rail.clientWidth;
    if (!ended) return;
    toast(root, `Season ${ended.season} is over. You finished in ${placeName(placeOf(ended.points))}.`, "hive");
    profile.rankedTold();
  });
  return root;
}

const unit = (n: number): string => `calc(${n} * var(--r))`;

/** One league: its masks, the bar through them, and the name of the one above. */
function climb(stage: HTMLElement, league: League, next: League, points: number): void {
  const here = placeOf(points).league === league, bottom = STEPS[0].y;
  const y = here ? heightOf(league, points) : points >= next.from ? NEXT_Y : bottom;
  const bar = el("div", "rkpole"), done = el("i");
  bar.style.top = unit(NEXT_Y);
  bar.style.height = unit(bottom - NEXT_Y);
  done.style.height = `${(100 * (bottom - y)) / (bottom - NEXT_Y)}%`;
  bar.classList.toggle("part", here && y < bottom);
  bar.appendChild(done);
  stage.append(el("div", "rkglow"), bar);

  let from = league.from;
  for (const [i, step] of STEPS.entries()) {
    const mask = rankMask({ league, division: i + 1 });
    mask.style.top = unit(step.y);
    mask.style.width = mask.style.height = unit(step.size);
    const need = el("span", "rkneed", exact(from));
    need.style.top = unit(step.y);
    need.style.right = `calc(50% + ${unit(step.size / 2 + 8)})`;
    need.setAttribute("aria-label", `${league.name} ${numeral(i + 1)} from ${exact(from)} points`);
    stage.append(mask, need);
    from += league.divisions[i] ?? 0;
  }
  const over = picture("rktitle rknext", `${next.id}-title`), own = picture("rktitle", `${league.id}-title`);
  over.style.top = unit(NEXT_Y);
  own.style.top = unit(519);
  stage.append(over, own);

  if (here) {
    const flag = el("span", "rkflag", exact(points));
    flag.id = "rankedPoints";
    // Beside the bar, or beside the mask where there is one at that height.
    const by = STEPS.find((s) => Math.abs(s.y - y) < s.size / 2 + 8);
    flag.style.top = unit(y);
    flag.style.left = `calc(50% + ${unit(by ? by.size / 2 + 8 : 22)})`;
    stage.appendChild(flag);
  }
}

/** The last one goes on for ever: a mask, its name, and how far they have taken it. */
function divine(stage: HTMLElement, league: League, points: number): void {
  const mask = rankMask({ league, division: 1 }, "rkbig"), here = points >= league.from;
  const says = el("span", "rkcount", here ? exact(points) : `From ${exact(league.from)} points`);
  if (here) says.id = "rankedPoints";
  stage.append(mask, picture("rktitle rkbig", `${league.id}-title`), says);
}
