/**
 * FRIENDS: who they are, how you stand against each of them, and the way into a match.
 *
 * Three tabs: the list, the requests, and finding somebody. Whoever can be played right now is
 * at the top of the list with one button on the row, and above everybody is a friend who has a
 * room open and is waiting. A row opens that friend's page: the score between the two of you,
 * how the last few went, and the quieter things like removing them. The match itself is set up
 * in a room of its own (room.ts). Nothing here ever comes up over another screen.
 *
 * Everybody here is a real player and the lists are the server's (platform/online), so the
 * screen draws what it was last told and redraws when it is told something new. A button
 * asks; it is the answer coming back that changes the page. With no line to the server
 * there is nobody to show, and it says so.
 */
import { FRIEND_MAX, compact, faceOf } from "../platform";
import type { Friend, Invite, Online, Person, Rivalry } from "../platform";
import { avatarFace, el, redraw, screenEl, screenHeader, toast } from "./chrome";
import { icon } from "./icons";
import "./friends.css";

type Tab = "list" | "requests" | "find";

const TABS: readonly { id: Tab; label: string }[] = [
  { id: "list", label: "Friends" },
  { id: "requests", label: "Requests" },
  { id: "find", label: "Add" },
];

export interface FriendsOptions {
  online: Online;
  onBack: () => void;
  /** Open a room and ask them into it. */
  onInvite: (friend: Friend) => void;
  /** Go into the one they have open. */
  onJoin: (invite: Invite) => void;
}

/** The two sides of it, for a row or a page: "3 – 2", or nothing while there is nothing. */
export const scoreline = (r: Rivalry): string => (r.won + r.lost ? `${r.won} – ${r.lost}` : "");

/** How long ago, as short as it can be said. */
export function since(at: number, now: number = Date.now()): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  return `${Math.floor(minutes / 1440)}d ago`;
}

export function buildFriends({ online, onBack, onInvite, onJoin }: FriendsOptions): HTMLElement {
  const root = screenEl("friends");
  let tab: Tab = "list";
  let query = "";
  /** What the last search found, or null before there has been one. */
  let results: Person[] | null = null;
  /** Whose page is open, or null for the lists. */
  let open: string | null = null;

  const render = (): void => {
    // Typing is not interrupted by a friend coming online.
    const typing = root.querySelector("#frQuery") === document.activeElement && tab === "find";
    redraw(root);
    const friend = online.circle.friends.find((f) => f.id === open);
    if (friend && online.up) { page(friend); return; }
    open = null;
    screenHeader(root, { title: "Friends", onBack });
    const body = el("div", "screenbody sb-top frbody");

    const bar = el("div", "frtabs");
    for (const t of TABS) {
      const btn = el("button", "frtab" + (t.id === tab ? " on" : ""), t.label);
      btn.dataset.tab = t.id;
      // The count goes on the tab: a request waiting is the reason to open this screen.
      if (t.id === "requests" && online.circle.asks.length) {
        btn.appendChild(el("span", "frbadge", String(online.circle.asks.length)));
      }
      btn.onclick = () => { tab = t.id; render(); };
      bar.appendChild(btn);
    }
    body.appendChild(bar);

    const panel = el("div", "frpanel");
    if (!online.up) {
      panel.appendChild(hint(online.client.possible
        ? "Connecting to the game server. Friends show up here once you are online."
        : "Playing with friends is not open yet."));
    } else if (tab === "list") listPanel(panel);
    else if (tab === "requests") requestPanel(panel);
    else findPanel(panel);
    body.appendChild(panel);
    root.appendChild(body);
    if (typing) {
      const field = root.querySelector<HTMLInputElement>("#frQuery");
      field?.focus();
      field?.setSelectionRange(field.value.length, field.value.length);
    }
  };

  /* --------------------------------------------------------------------- THE LIST */

  const listPanel = (panel: HTMLElement): void => {
    const { invites } = online.circle;
    // Whoever is waiting is up there with a way in to them, and is not here as well.
    const friends = online.circle.friends.filter((f) => !invites.some((i) => i.from.id === f.id));
    if (invites.length) panel.append(el("div", "secthead", "Wants to play"), rows(invites, inviteRow));
    if (!online.circle.friends.length) {
      panel.appendChild(hint("No friends yet. Add a player by name, and they show up here once "
        + "they accept."));
      const add = button("Add a friend", "cta frgoadd", () => { tab = "find"; render(); });
      panel.appendChild(add);
      return;
    }
    const here = friends.filter((f) => f.status !== "offline")
      // Whoever can be played this minute comes before whoever is busy.
      .sort((a, b) => Number(b.status === "online") - Number(a.status === "online") || b.colony - a.colony);
    const away = friends.filter((f) => f.status === "offline").sort((a, b) => b.seen - a.seen);
    if (here.length) panel.append(el("div", "secthead", `Online · ${here.length}`), rows(here, friendRow));
    if (away.length) panel.append(el("div", "secthead", `Offline · ${away.length}`), rows(away, friendRow));
  };

  const inviteRow = (invite: Invite): HTMLElement => {
    const row = personRow(invite.from, "is waiting for you");
    row.classList.add("frinvite");
    const pair = el("div", "frpair");
    pair.append(
      button("Join", "frbtn", () => onJoin(invite)),
      markButton("cross", `Not now, ${invite.from.name}`, "frno", () => online.decline(invite.id)),
    );
    row.appendChild(pair);
    return row;
  };

  const friendRow = (friend: Friend): HTMLElement => {
    const row = personRow(friend, statusOf(friend), friend.status);
    // The whole row opens their page, except the button on it.
    const opener = el("button", "fropen");
    opener.setAttribute("aria-label", `${friend.name}, ${statusOf(friend)}`);
    opener.onclick = () => { open = friend.id; render(); };
    row.appendChild(opener);
    const end = el("div", "frpair");
    if (scoreline(friend)) {
      const score = el("span", "frscore", scoreline(friend));
      score.title = "You and them";
      end.appendChild(score);
    }
    if (friend.status === "online") end.appendChild(button("Play", "frbtn", () => onInvite(friend)));
    else end.appendChild(icon("next", 16));
    row.appendChild(end);
    return row;
  };

  /* ------------------------------------------------------------------ ONE FRIEND */

  const page = (friend: Friend): void => {
    screenHeader(root, { title: friend.name, onBack: () => { open = null; render(); } });
    const body = el("div", "screenbody sb-top frbody");

    const card = el("div", "frhero frrow");
    card.append(face(friend, friend.status, 144), el("div", "frname", friend.name),
      el("div", `frsub is-${friend.status}`, statusOf(friend)), el("div", "frsub", `${compact(friend.colony)} troops`));

    const score = el("div", "frversus frrow");
    const games = friend.won + friend.lost;
    const side = (n: number, who: string): HTMLElement => {
      const box = el("div", "frside");
      box.append(el("b", undefined, String(n)), el("span", undefined, who));
      return box;
    };
    score.append(side(friend.won, "You"), el("i", undefined, "–"), side(friend.lost, friend.name));
    if (games) {
      const bar = el("div", "frbar"), mine = el("i");
      mine.style.width = `${(100 * friend.won) / games}%`;
      bar.appendChild(mine);
      const form = el("div", "frform");
      form.setAttribute("role", "img");
      form.setAttribute("aria-label", `Newest first: ${friend.form.map((w) => (w ? "won" : "lost")).join(", ")}`);
      for (const won of friend.form) form.appendChild(el("span", won ? "won" : "lost", won ? "W" : "L"));
      score.append(bar, form);
      if (friend.last) score.appendChild(el("p", "frnote", `${games} ${games === 1 ? "match" : "matches"} · last one ${since(friend.last)}`));
    } else score.appendChild(el("p", "frnote", "You have not played each other yet."));

    const act = button(friend.status === "online" ? "Play together" : friend.status === "playing" ? "In a match" : "Offline", "cta",
      () => onInvite(friend));
    act.id = "frInvite";
    act.disabled = friend.status !== "online";

    // Asked where it was pressed: the question takes the place of the button.
    const foot = el("div", "frfoot");
    const ask = button("Remove friend", "frbtn frghost", () => {
      foot.replaceChildren(
        el("span", "frask", `Remove ${friend.name}?`),
        button("Remove", "frbtn frdrop armed", () => { open = null; if (online.unfriend(friend.id)) render(); }),
        button("Keep", "frbtn frghost frkeep", render),
      );
    });
    ask.classList.add("frremove");
    foot.appendChild(ask);

    body.append(card, score, act, foot);
    root.appendChild(body);
  };

  const requestPanel = (panel: HTMLElement): void => {
    const { asks, asked } = online.circle;
    if (!asks.length && !asked.length) {
      panel.appendChild(hint("Nothing waiting. Requests you send and receive show up here."));
      return;
    }
    if (asks.length) {
      panel.append(el("div", "secthead", "Asking to join you"), rows(asks, incomingRow));
    }
    if (asked.length) {
      panel.append(el("div", "secthead", "You asked"), rows(asked, (person) => {
        const row = personRow(person);
        row.appendChild(button("Cancel", "frbtn frghost", () => online.unfriend(person.id)));
        return row;
      }));
    }
  };

  /** The search: a field, and whatever it last returned. */
  const findPanel = (panel: HTMLElement): void => {
    const form = el("div", "frsearch");
    const field = el("input", "frfield") as HTMLInputElement;
    field.type = "search";
    field.id = "frQuery";
    field.placeholder = "Search players";
    field.maxLength = 18;
    field.value = query;
    field.setAttribute("aria-label", "Search players");
    field.oninput = () => { query = field.value; };

    const run = (): void => {
      void online.search(query).then((found) => {
        if (found) results = found;
        else toast(root, "No answer from the game server", "bad");
        render();
      });
    };
    field.onkeydown = (e: KeyboardEvent): void => { if (e.key === "Enter") run(); };
    const go = button("", "frgo", run);
    go.id = "frSearch";
    go.setAttribute("aria-label", "Search");
    go.appendChild(icon("next", 16));
    form.append(field, go);
    panel.appendChild(form);

    if (!results) panel.appendChild(hint("Search for a player by name."));
    else if (!results.length) panel.appendChild(hint("No player found with that name."));
    else panel.appendChild(rows(results, findRow));
  };

  /* --------------------------------------------------------------------- THE ROWS */

  const findRow = (person: Person): HTMLElement => {
    const row = personRow(person);
    switch (online.standing(person.id)) {
      case "friend": row.appendChild(el("span", "frstate", "Friends")); break;
      case "asked": row.appendChild(button("Asked", "frbtn frghost", () => online.unfriend(person.id))); break;
      case "asks": row.appendChild(button("Accept", "frbtn", () => online.answerAsk(person.id, true))); break;
      default: row.appendChild(button("Add", "frbtn", () => {
        if (online.circle.friends.length >= FRIEND_MAX) toast(root, "Your list is full", "bad");
        else if (online.ask(person.id)) toast(root, `Asked ${person.name}`, "hive");
      }));
    }
    return row;
  };

  const incomingRow = (person: Person): HTMLElement => {
    const row = personRow(person);
    const pair = el("div", "frpair");
    pair.append(
      button("Accept", "frbtn", () => {
        if (online.circle.friends.length >= FRIEND_MAX) toast(root, "Your list is full", "bad");
        else if (online.answerAsk(person.id, true)) toast(root, `${person.name} joined you`, "hive");
      }),
      button("Decline", "frbtn frghost", () => online.answerAsk(person.id, false)),
    );
    row.appendChild(pair);
    return row;
  };

  // Drawn again whenever the server says something new, until the page is taken down.
  const drop = online.subscribe(() => { if (root.isConnected) render(); else drop(); });
  render();
  return root;
}

const rows = <T>(people: readonly T[], row: (person: T) => HTMLElement): HTMLElement => {
  const list = el("div", "frlist");
  for (const person of people) list.appendChild(row(person));
  return list;
};

const statusOf = (f: Friend): string =>
  f.status === "online" ? "Online" : f.status === "playing" ? "In a match" : `Here ${since(f.seen)}`;

/** Their picture, with a light on it if they are here. */
function face(person: Person, status: Friend["status"] | null, size: number): HTMLElement {
  const box = el("div", "frface" + (status ? ` is-${status}` : ""));
  box.appendChild(avatarFace(faceOf(person.avatar), size));
  if (status && status !== "offline") box.appendChild(el("span", "fronline"));
  return box;
}

/** The shell every row shares: a face, a name and a line about them, then whatever acts. */
function personRow(person: Person, line = `${compact(person.colony)} troops`, status: Friend["status"] | null = null): HTMLElement {
  const row = el("div", "frrow");
  row.dataset.person = person.id;
  const mid = el("div", "frmid");
  mid.append(el("div", "frname", person.name), el("div", "frsub" + (status ? ` is-${status}` : ""), line));
  row.append(face(person, status, 88), mid);
  return row;
}

function button(label: string, cls: string, press: () => void): HTMLButtonElement {
  const btn = el("button", cls, label);
  btn.onclick = press;
  return btn;
}

/** A control that is a MARK: the icon is the label, and the label is on the element. */
function markButton(mark: string, label: string, cls: string, press: () => void): HTMLButtonElement {
  const btn = button("", `frbtn frmark frghost ${cls}`, press);
  btn.appendChild(icon(mark, 18));
  btn.setAttribute("aria-label", label);
  return btn;
}

/** What an empty panel says. Never nothing: a blank panel reads as a broken one. */
const hint = (text: string): HTMLElement => el("p", "frhint", text);
