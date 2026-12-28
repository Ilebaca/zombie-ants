/**
 * THE LEADERBOARD: the biggest colonies, and at a tap the best runs of Infinite or the season's
 * ranked points, which have no other time to be of. The first two are of all time until this week is asked for, which starts again from nothing every Monday.
 */
import { compact, exact, faceOf, placeOf, placesOn, scoreFor, seasonLeft, seasonOf, weekLeft } from "../platform";
import type { Board, Online, Period, Placed, ProfileStore, RealStandings, Standing } from "../platform";
import type { Loadout } from "../platform/online/loadout";
import type { SpeciesId } from "../engine";
import { avatarFace, el, redraw, screenEl, screenHeader } from "./chrome";
import { icon } from "./icons";
import { rankMask } from "./ranked";
import { timeLeft } from "./weekend";
import "./leaderboard.css";

const BOARDS: readonly { id: Board; label: string }[] = [
  { id: "colony", label: "Colony" },
  { id: "climb", label: "Infinite" },
  { id: "ranked", label: "Ranked" },
];
const PERIODS: readonly { id: Period; label: string }[] = [
  { id: "all", label: "All time" },
  { id: "week", label: "This week" },
];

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

  const render = (): void => {
    redraw(root);
    screenHeader(root, { title: "Leaderboard", onBack });
    const tabs = el("div", "frtabs");
    for (const { id, label } of BOARDS) {
      const tab = el("button", "frtab" + (id === board ? " on" : ""), label);
      tab.dataset.board = id;
      tab.setAttribute("aria-pressed", String(id === board));
      tab.onclick = () => { board = id; render(); ask(); };
      tabs.appendChild(tab);
    }
    const span = el("div", "lb-span");
    for (const { id, label } of board === "ranked" ? [] : PERIODS) {
      const chip = el("button", "lb-chip" + (id === period ? " on" : ""), label);
      chip.dataset.period = id;
      chip.setAttribute("aria-pressed", String(id === period));
      chip.onclick = () => { period = id; render(); ask(); };
      span.appendChild(chip);
    }
    if (board === "ranked") {
      span.append(el("b", "lb-season", `Season ${seasonOf()}`), el("span", "lb-left", `${timeLeft(seasonLeft())} left`));
    } else if (period === "week") span.appendChild(el("span", "lb-left", `${timeLeft(weekLeft())} left`));
    const gain = period === "week" && board === "colony";
    const show = (n: number): string => (gain ? "+" : "") + (board === "colony" ? compact(n) : exact(n));
    const { list, mine } = placesOn(board, period, me(), real[`${board} ${period}`] ?? null);
    const rows = el("div", "lb-list");
    rows.setAttribute("role", "list");
    for (const one of list) rows.appendChild(placeRow(one, show, board));
    const body = el("div", "screenbody sb-top lb-body");
    body.appendChild(rows);
    const foot = el("div", "lb-mine");
    foot.appendChild(mine ? placeRow(mine, show, board)
      : el("p", "lb-none", board === "ranked" ? "Play Ranked to get a place here." : board === "climb" ? "Play Infinite to get a place here." : "Win a match to get a place here."));
    root.append(tabs, span, body, foot);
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
