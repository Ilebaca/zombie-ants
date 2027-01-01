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
import { DIVINE, DIVINE_STEP, LEAGUES, WEEKLY, WEEK_WINS, chestById, exact, leagueOf, numeral, placeName, placeOf, rankFaceId, rankPrize, seasonLeft, weekWins } from "../platform";
import type { League, Place, ProfileStore } from "../platform";
import { chestPicture } from "./chest-art";
import { showChestOpen } from "./chest-open";
import { el, hudMark, screenEl } from "./chrome";
import { openSheet, tell } from "./sheet";
import { collecting } from "./collect";
import { icon } from "./icons";
import { showRewardReveal } from "./reward-reveal";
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
  /** To the faces, from the one a season left. */
  onAvatars?: () => void;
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

export function buildRanked({ profile, onBack, onPlay, onBoard, onAvatars = () => {} }: RankedOptions): HTMLElement {
  const root = screenEl("ranked"), { points, ended, season } = profile.ranked(), mine = placeOf(points);

  const back = el("button", "backbtn");
  back.id = "rankedBack";
  back.appendChild(icon("back", 20));
  back.setAttribute("aria-label", "Back");
  back.onclick = onBack;
  const top = el("div", "rktop");
  top.append(back);

  /* ---- what is on every step: to be won, won and waiting, or taken already */
  const marks = new Map<number, () => void>();
  /** With the red mark everything else in the app has when there is something to take. */
  const waiting = (on: HTMLElement, ready: boolean): void => {
    on.classList.toggle("ready", ready);
    on.querySelector(".newtag")?.remove();
    if (!ready) return;
    const tag = el("span", "newtag dailyfab-bang", "!");
    tag.setAttribute("aria-hidden", "true");
    on.appendChild(tag);
  };
  const prize = (rung: number): HTMLElement | null => {
    const pays = rankPrize(rung);
    if (!pays || rung === WEEKLY) return null;
    const b = el("button", "rkprize"), name = placeName({ league: leagueOf(rung), division: (rung % 3) + 1 } as Place);
    b.type = "button";
    b.dataset.rung = String(rung);
    b.append(...(pays.kind === "chest" ? [chestPicture(pays.chest, "")]
      : [hudMark(pays.kind === "larva" ? "brood" : pays.kind, 30), el("b", undefined, String(pays.amount))]));
    const what = pays.kind === "chest" ? chestById(pays.chest)?.name ?? "" : `${pays.amount} ${pays.kind === "larva" ? "larva" : "crystals"}`;
    marks.set(rung, () => {
      const { owed, best } = profile.ranked(), ready = owed.includes(rung), got = !ready && best >= rung;
      waiting(b, ready);
      b.classList.toggle("got", got);
      b.disabled = !ready;
      b.setAttribute("aria-label", `${name}: ${what}${ready ? ". Take it" : got ? ", taken" : ""}`);
    });
    b.onclick = () => take(rung, b);
    return b;
  };
  /** Divine's: one chest that is always the next, with the points it takes. */
  const endless = (): HTMLElement => {
    const first = DIVINE * 3, pays = rankPrize(first), from = (LEAGUES[DIVINE] as League).from;
    const b = el("button", "rkprize rkendless"), need = el("b");
    b.type = "button";
    if (pays?.kind === "chest") b.append(chestPicture(pays.chest, ""), need);
    const next = (): { rung: number; ready: boolean } => {
      const { owed, best } = profile.ranked(), won = owed.filter((rung) => rung >= first);
      return { rung: won.length ? Math.min(...won) : Math.max(best + 1, first), ready: won.length > 0 };
    };
    marks.set(first, () => {
      const { rung, ready } = next(), points = exact(from + (rung - first) * DIVINE_STEP);
      waiting(b, ready);
      b.disabled = !ready;
      b.dataset.rung = String(rung);
      need.textContent = points;
      b.setAttribute("aria-label", `${pays?.kind === "chest" ? chestById(pays.chest)?.name ?? "" : ""} at ${points} points${ready ? ". Take it" : ""}`);
    });
    b.onclick = () => { const { rung, ready } = next(); if (ready) take(rung, b); };
    return b;
  };
  const weekly = el("button", "rkweek"), count = el("b");
  weekly.type = "button";
  weekly.append(chestPicture("worker", ""), count);
  marks.set(WEEKLY, () => {
    const now = profile.ranked(), ready = now.owed.includes(WEEKLY), won = weekWins(now);
    waiting(weekly, ready);
    weekly.classList.toggle("got", !ready && won === WEEK_WINS);
    count.textContent = `${won}/${WEEK_WINS}`;
    weekly.setAttribute("aria-label", ready ? "This week's chest. Take it" : `This week's chest: ${won} of ${WEEK_WINS} wins`);
  });
  weekly.onclick = () => {
    if (profile.ranked().owed.includes(WEEKLY)) take(WEEKLY, weekly);
    else {
      const won = weekWins(profile.ranked()), dots = el("div", "rkwins");
      dots.setAttribute("role", "img");
      dots.setAttribute("aria-label", `${won} of ${WEEK_WINS} wins`);
      dots.append(...Array.from({ length: WEEK_WINS }, (_, i) => {
        const dot = el("i", i < won ? "won" : undefined);
        if (i < won) dot.appendChild(icon("check", 20));
        return dot;
      }));
      openSheet(root, won < WEEK_WINS ? `Win ${WEEK_WINS} ranked matches in a week` : "A new chest on Monday", [chestPicture("worker", "ck-art"), dots]);
    }
  };
  const paint = (): void => { for (const one of marks.values()) one(); };
  const take = (rung: number, from: HTMLElement): void => {
    if (profile.rankStop(rung) === "bag") { tell(root, "Your trait bag is full", "The chest waits here until there is room in it."); return; }
    const land = collecting(root, profile), at = from.getBoundingClientRect(), pays = rankPrize(rung), won = profile.takeRank(rung);
    if (!won) return;
    paint();
    const chest = pays?.kind === "chest" ? chestById(pays.chest) : undefined;
    if (chest) showChestOpen(root, chest, won, () => land(() => null)); else land(() => at);
  };

  const rail = el("div", "rkrail");
  const pages = LEAGUES.map((league, at) => {
    const page = el("section", `rkpage is-${league.id}`);
    page.setAttribute("aria-label", at === mine.at ? `${placeName(mine)}, your league, ${exact(points)} points` : league.name);
    const scene = el("img", "rkback") as HTMLImageElement;
    scene.alt = "";
    scene.draggable = false;
    const room = el("div", "rkroom"), stage = el("div", "rkstage");
    if (at === DIVINE) divine(stage, league, points, endless());
    else climb(stage, league, LEAGUES[at + 1] as League, points, [0, 1, 2].map((d) => prize(at * 3 + d)));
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
  top.appendChild(weekly);
  paint();
  root.append(rail, top, foot);

  // Once it is on the page and before it is painted, so that it never shows the first league on the way.
  queueMicrotask(() => {
    if (!root.isConnected) return;
    rail.scrollLeft = mine.at * rail.clientWidth;
    if (!ended) return;
    profile.rankedTold();
    const mask = rankFaceId(ended.season, leagueOf(ended.best).id);
    if (profile.hasAvatar(mask)) {
      showRewardReveal(root, [{ kind: "avatar", id: mask }], { equip: (id) => { profile.wearAvatar(id); }, all: onAvatars });
    } else tell(root, `Season ${ended.season} is over`, `You finished in ${placeName(placeOf(ended.points))}.`);
  });
  return root;
}

const unit = (n: number): string => `calc(${n} * var(--r))`;

/** One league: its masks, the bar through them, and the name of the one above. */
function climb(stage: HTMLElement, league: League, next: League, points: number, prizes: readonly (HTMLElement | null)[]): void {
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
    const pays = prizes[i], aside = `calc(50% + ${unit(step.size / 2 + 10)})`;
    // The points it takes are under what it pays, or by themselves beside the mask.
    need.style.top = unit(step.y + (pays ? 34 : 0));
    need.style.right = aside;
    need.classList.toggle("under", !!pays);
    if (pays) { pays.style.top = unit(step.y - 8); pays.style.right = aside; stage.appendChild(pays); }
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
function divine(stage: HTMLElement, league: League, points: number, pays: HTMLElement): void {
  const mask = rankMask({ league, division: 1 }, "rkbig"), here = points >= league.from;
  const says = el("span", "rkcount", here ? exact(points) : `From ${exact(league.from)} points`);
  if (here) says.id = "rankedPoints";
  stage.append(mask, picture("rktitle rkbig", `${league.id}-title`), says, pays);
}
