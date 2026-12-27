/** THE LEADERBOARD: the biggest colonies, and at a tap the best runs of Infinite. */
import { compact, exact, faceOf, placesOn } from "../platform";
import type { Board, Online, Placed, ProfileStore, RealStandings, Standing } from "../platform";
import type { Loadout } from "../platform/online/loadout";
import type { SpeciesId } from "../engine";
import { avatarFace, el, redraw, screenEl, screenHeader } from "./chrome";
import { icon } from "./icons";
import "./leaderboard.css";

const BOARDS: readonly { id: Board; label: string }[] = [
  { id: "colony", label: "Colony" },
  { id: "climb", label: "Infinite" },
];

export interface LeaderboardOptions {
  profile: ProfileStore;
  online: Online;
  /** What the server is told, so that it has the player's latest numbers. */
  entry: () => { species: SpeciesId; loadout: Loadout };
  onBack: () => void;
}

export function buildLeaderboard({ profile, online, entry, onBack }: LeaderboardOptions): HTMLElement {
  const root = screenEl("leaderboard");
  let board: Board = "colony";
  const real: Partial<Record<Board, RealStandings>> = {};

  const me = (): Standing => {
    const { name, colony, climb } = profile.get();
    return {
      id: online.client.id ?? "me", name, species: entry().species, avatar: profile.avatar,
      score: board === "colony" ? colony : climb.best,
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
    const show = board === "colony" ? compact : exact;
    const { list, mine } = placesOn(board, me(), real[board] ?? null);
    const rows = el("div", "lb-list");
    rows.setAttribute("role", "list");
    for (const one of list) rows.appendChild(placeRow(one, show));
    const body = el("div", "screenbody sb-top lb-body");
    body.appendChild(rows);
    const foot = el("div", "lb-mine");
    foot.appendChild(mine ? placeRow(mine, show)
      : el("p", "lb-none", "Play Infinite to get a place here."));
    root.append(tabs, body, foot);
  };

  /** The server's word for it, when it comes. Until then, and without one, the page stands. */
  const ask = (): void => {
    const asked = board;
    void online.standings(asked, entry()).then((answer) => {
      if (!answer || !root.isConnected) return;
      real[asked] = answer;
      if (board === asked) render();
    });
  };

  render();
  ask();
  return root;
}

function placeRow(one: Placed, show: (n: number) => string): HTMLElement {
  const row = el("div", "lb-row" + (one.me ? " me" : "") + (one.rank <= 3 ? ` top${one.rank}` : ""));
  row.setAttribute("role", "listitem");
  const rank = el("span", "lb-rank", one.rank <= 3 ? undefined : exact(one.rank));
  if (one.rank <= 3) { rank.appendChild(icon("crown", 22)); rank.setAttribute("aria-label", String(one.rank)); }
  row.append(rank, avatarFace(faceOf(one.avatar), 72, "lb-face"), el("span", "lb-name", one.name), el("b", "lb-score", show(one.score)));
  return row;
}
