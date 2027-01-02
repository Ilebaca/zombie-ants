/**
 * THE LEADERBOARD: the biggest colonies, and at a tap the best runs of Infinite or the season's
 * ranked points, which have no other time to be of. The first two are of all time until this week is asked for, which starts again from nothing every Monday.
 */
import { LEAGUES, compact, exact, faceOf, placeOf, placesOn, scoreFor, seasonLeft, seasonOf, weekLeft } from "../platform";
import type { Board, League, Online, Period, Placed, ProfileStore, RealStandings, Standing } from "../platform";
import type { Loadout } from "../platform/online/loadout";
import type { SpeciesId } from "../engine";
import { avatarFace, el, hudMark, screenEl, screenHeader } from "./chrome";
import { icon } from "./icons";
import { redraw } from "./patch";
import { rankMask } from "./ranked";
import { buildTabs } from "./tabs";
import { timeLeft } from "./weekend";
import "./leaderboard.css";

const ORDER: readonly string[] = ["colony", "climb", "ranked", "all", "week"];

export interface LeaderboardOptions {
  profile: ProfileStore;
  online: Online;
  /** What the server is told, so that it has the player's latest numbers. */
  entry: () => { species: SpeciesId; loadout: Loadout };
  onBack: () => void;
  /** The one to open on, if not the colonies. */
  board?: Board;
}

export function buildLeaderboard({ profile, online, entry, onBack, board: first = "colony" }: LeaderboardOptions): HTMLElement {
  const root = screenEl("leaderboard");
  let board: Board = first, period: Period = "all";
  const real: Partial<Record<`${Board} ${Period}`, RealStandings>> = {};

  const me = (): Standing => {
    const saved = profile.get();
    return {
      id: online.client.id ?? "me", name: saved.name, species: entry().species, avatar: profile.avatar,
      score: scoreFor(board, period, saved),
    };
  };

  const go = (next: { board?: Board; period?: Period }): void => {
    const was = ORDER.indexOf(next.board ? board : period);
    ({ board = board, period = period } = next);
    render(Math.sign(ORDER.indexOf(next.board ?? next.period ?? "") - was));
    root.scrollTop = 0;
    ask();
  };
  /* Built once. What is under them changes, and they only go down and up. */
  screenHeader(root, { title: "Leaderboard", onBack });
  const boards = buildTabs<Board>([
    { id: "colony", label: "Colony", mark: hudMark("swords", 26) },
    { id: "climb", label: "Infinite", mark: hudMark("trophy", 26) },
    { id: "ranked", label: "Ranked", mark: rankMask({ league: LEAGUES[2] as League, division: 1 }) },
  ], (id) => go({ board: id }), { label: "Leaderboards" });
  const periods = buildTabs<Period>([{ id: "all", label: "All time" }, { id: "week", label: "This week" }],
    (id) => go({ period: id }), { label: "Since when", small: true });
  const span = el("div", "lb-span"), season = el("b", "lb-season"), left = el("span", "lb-left");
  span.append(periods.el, season, left);
  const body = el("div", "lb-body"), foot = el("div", "lb-mine");
  root.append(boards.el, span, body, foot);

  /** `way` is the side the next list comes in from, when it is another one and not the same one again. */
  const render = (way = 0): void => {
    const ranked = board === "ranked", week = period === "week";
    boards.set(board);
    periods.set(period);
    periods.el.hidden = ranked;
    season.hidden = !ranked;
    season.textContent = `Season ${seasonOf()}`;
    left.hidden = !ranked && !week;
    left.textContent = `${timeLeft(ranked ? seasonLeft() : weekLeft())} left`;
    const gain = week && board === "colony";
    const show = (n: number): string => (gain ? "+" : "") + (board === "colony" ? compact(n) : exact(n));
    const { list, mine } = placesOn(board, period, me(), real[`${board} ${period}`] ?? null);
    const rows = el("div", "lb-list" + (way ? " in" : ""));
    rows.style.setProperty("--way", String(way));
    rows.setAttribute("role", "list");
    for (const one of list) rows.appendChild(placeRow(one, show, board));
    // Another list comes in from its side. The same one again only says what is new.
    if (way) body.replaceChildren(rows); else redraw(body, (page) => page.append(rows));
    redraw(foot, (page) => page.append(mine ? placeRow(mine, show, board)
      : el("p", "lb-none", ranked ? "Play Ranked to get a place here." : board === "climb" ? "Play Infinite to get a place here." : "Win a match to get a place here.")));
  };

  /** The server's word for it, when it comes. Until then, and without one, the page stands. */
  const ask = (): void => {
    const asked = `${board} ${period}` as const;
    void online.standings(board, period, entry()).then((answer) => {
      if (!answer || !root.isConnected) return;
      real[asked] = answer;
      if (`${board} ${period}` === asked) render();
    });
  };

  render();
  ask();
  return root;
}

function placeRow(one: Placed, show: (n: number) => string, board: Board): HTMLElement {
  const row = el("div", "lb-row" + (one.me ? " me" : "") + (one.rank <= 3 ? ` top${one.rank}` : "") + (board === "ranked" ? " ranked" : ""));
  row.setAttribute("role", "listitem");
  const rank = el("span", "lb-rank", one.rank <= 3 ? undefined : exact(one.rank));
  if (one.rank <= 3) { rank.appendChild(icon("crown", 22)); rank.setAttribute("aria-label", String(one.rank)); }
  row.append(rank, avatarFace(faceOf(one.avatar), 72, "lb-face"), el("span", "lb-name", one.name),
    ...(board === "ranked" ? [rankMask(placeOf(one.score))] : []), el("b", "lb-score", show(one.score)));
  return row;
}
