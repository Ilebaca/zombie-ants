/**
 * FRIENDS: who they are, how you stand against each of them, and the way into a match.
 *
 * Two folder tabs, the list and the requests, open onto one band that counts who is here and has
 * the way to add somebody. Each row is a face, a name over its troops, the matches won and lost
 * against them, and one square button. The player's own row comes first and is the lit one, with
 * the same two numbers added up; whoever can be played right now is next, and above everybody is
 * a friend who has a room open and is waiting. A row opens that friend's page: the score between the two of you,
 * how the last few went, and the quieter things like removing them. The match itself is set up
 * in a room of its own (room.ts). Nothing here ever comes up over another screen.
 *
 * Everybody here is a real player and the lists are the server's (platform/online), so the
 * screen draws what it was last told and redraws when it is told something new. A button
 * asks; it is the answer coming back that changes the page. With no line to the server
 * there is nobody to show, and it says so.
 */
import { FRIEND_MAX, compact, faceOf } from "../platform";
import type { Friend, Invite, Online, Person, ProfileStore, Rivalry } from "../platform";
import { avatarFace, el, hudMark, redraw, screenEl, screenHeader, toast } from "./chrome";
import { icon } from "./icons";
import "./friends.css";

type Tab = "list" | "requests" | "find";

const TABS: readonly { id: Exclude<Tab, "find">; label: string }[] = [
  { id: "list", label: "Friends" },
  { id: "requests", label: "Requests" },
];

export interface FriendsOptions {
  online: Online;
  /** Whose list it is: their own row stands with the others. */
  profile: ProfileStore;
  onBack: () => void;
  /** Open a room and ask them into it. */
  onInvite: (friend: Friend) => void;
  /** Go into the one they have open. */
  onJoin: (invite: Invite) => void;
}

/** The two sides of it in one breath: "3 – 2", or nothing while there is nothing. */
export const scoreline = (r: Rivalry): string => (r.won + r.lost ? `${r.won} – ${r.lost}` : "");

/** How long ago, as short as it can be said. */
export function since(at: number, now: number = Date.now()): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  return `${Math.floor(minutes / 1440)}d ago`;
}

export function buildFriends({ online, profile, onBack, onInvite, onJoin }: FriendsOptions): HTMLElement {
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
    if (tab === "find") screenHeader(root, { title: "Add a friend", onBack: () => { tab = "list"; render(); } });
    else root.append(folders(), band());
    const body = el("div", "screenbody sb-top frbody");

    const panel = el("div", "frpanel");
    if (!online.up) {
      panel.appendChild(hint(online.client.possible
        ? "Connecting to the game server. Friends show up here once you are online."
        : "Playing with friends is not open yet."));
    } else if (tab === "list") listPanel(panel);
    else if (tab === "requests") requestPanel(panel);
    else findPanel(panel);
    if (tab === "list") {
      const invite = button("Invite friends", "cta frshare", () => { void share(); });
      panel.appendChild(invite);
    }
    body.appendChild(panel);
    root.appendChild(body);
    if (typing) {
      const field = root.querySelector<HTMLInputElement>("#frQuery");
      field?.focus();
      field?.setSelectionRange(field.value.length, field.value.length);
    }
  };

  /* ---------------------------------------------------------------------- THE TOP */

  /** The way back and the two lists, standing on the band like folder tabs. */
  const folders = (): HTMLElement => {
    const top = el("div", "screentop frtop");
    const back = el("button", "backbtn");
    back.appendChild(icon("back", 20));
    back.setAttribute("aria-label", "Back");
    back.onclick = onBack;
    top.appendChild(back);
    for (const t of TABS) {
      const btn = el("button", "frfold" + (t.id === tab ? " on" : ""), t.label);
      btn.dataset.tab = t.id;
      if (t.id === tab) btn.setAttribute("aria-current", "page");
      // The count goes on the tab: a request waiting is the reason to open this screen.
      if (t.id === "requests" && online.circle.asks.length) {
        btn.appendChild(el("span", "frbadge", String(online.circle.asks.length)));
      }
      btn.onclick = () => { tab = t.id; render(); };
      top.appendChild(btn);
    }
    return top;
  };

  const band = (): HTMLElement => {
    const { friends } = online.circle;
    const strip = el("div", "frband");
    const mark = el("span", "frcrest");
    mark.appendChild(hudMark("friends", 34));
    const mid = el("div", "frmid");
    const n = online.up ? friends.length : 0;
    mid.appendChild(el("div", "frtitle", n ? `${n} ${n === 1 ? "friend" : "friends"}` : "Friends"));
    const here = friends.filter((f) => f.status !== "offline").length;
    if (online.up) {
      const pill = el("span", "frpill frhere" + (here ? " on" : ""));
      pill.append(el("i"), el("b", undefined, `${here} online`));
      mid.appendChild(pill);
    }
    strip.append(mark, mid);
    if (online.up) strip.appendChild(button("Add", "frbtn fradd", () => { tab = "find"; render(); }));
    return strip;
  };

  /** The game's own address, by whatever the phone sends things with. */
  const share = async (): Promise<void> => {
    const url = location.origin + location.pathname;
    try {
      if (navigator.share) {
        await navigator.share({ title: "Zombie Ants", text: `Play Zombie Ants with me. Add me as ${profile.get().name}.`, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      toast(root, "Link copied", "hive");
    } catch (e) {
      // Closing the phone's own sheet is an answer, not a failure.
      if ((e as Error).name !== "AbortError") toast(root, "The link could not be copied", "bad");
    }
  };

  /* --------------------------------------------------------------------- THE LIST */

  const listPanel = (panel: HTMLElement): void => {
    const { invites, friends } = online.circle;
    if (invites.length) panel.append(el("div", "secthead", "Wants to play"), rows(invites, inviteRow));
    // Whoever is waiting is up there with a way in to them, and is not here as well.
    const rest = friends.filter((f) => !invites.some((i) => i.from.id === f.id))
      // Whoever can be played this minute, then whoever is busy, then whoever was here last.
      .sort((a, b) => RANK[a.status] - RANK[b.status]
        || (a.status === "offline" ? b.seen - a.seen : b.colony - a.colony));
    const list = rows(rest, friendRow);
    list.prepend(myRow());
    panel.appendChild(list);
    if (!friends.length) {
      panel.appendChild(hint("No friends yet. Add a player by name, and they show up here once "
        + "they accept."));
    }
  };

  /** The player among them, with what they have won and lost against everybody here. */
  const myRow = (): HTMLElement => {
    const saved = profile.get(), { friends } = online.circle;
    const sum = (pick: (f: Friend) => number): number => friends.reduce((n, f) => n + pick(f), 0);
    const row = personRow({ id: "me", name: saved.name, colony: saved.colony, avatar: profile.avatar });
    row.classList.add("frme", "frscored");
    row.append(tally("Won", sum((f) => f.won)), tally("Lost", sum((f) => f.lost)), el("span", "fryou", "You"));
    return row;
  };

  const inviteRow = (invite: Invite): HTMLElement => {
    const row = personRow(invite.from);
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
    const row = personRow(friend, friend.status);
    row.classList.add("frscored");
    // The whole row opens their page, except the button on it.
    const page = (): void => { open = friend.id; render(); };
    const opener = el("button", "fropen");
    opener.setAttribute("aria-label", [friend.name, statusOf(friend), scoreline(friend)].filter(Boolean).join(", "));
    opener.onclick = page;
    const act = friend.status === "online" ? button("Play", "frbtn frsquare", () => onInvite(friend))
      : button("Info", "frbtn frghost frsquare", page);
    row.append(tally("Won", friend.won), tally("Lost", friend.lost), opener, act);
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
function face(person: Pick<Person, "avatar">, status: Friend["status"] | null, size: number): HTMLElement {
  const box = el("div", "frface" + (status ? ` is-${status}` : ""));
  box.appendChild(avatarFace(faceOf(person.avatar), size));
  if (status && status !== "offline") box.appendChild(el("span", "fronline"));
  return box;
}

/** Who comes first in the list. */
const RANK: Record<Friend["status"], number> = { online: 0, playing: 1, offline: 2 };

/** The shell every row shares: a face, a name over their troops, then whatever acts. */
function personRow(person: Omit<Person, "species">, status: Friend["status"] | null = null): HTMLElement {
  const row = el("div", "frrow");
  row.dataset.person = person.id;
  const mid = el("div", "frmid");
  const troops = el("span", "frpill frtroops");
  troops.append(hudMark("swords", 13), el("b", undefined, compact(person.colony)));
  troops.title = "Troops";
  mid.append(el("div", "frname", person.name), troops);
  row.append(face(person, status, 88), mid);
  return row;
}

/** One number against them, under its own word. */
function tally(word: "Won" | "Lost", n: number): HTMLElement {
  const box = el("div", `frtally is-${word.toLowerCase()}`);
  box.append(el("span", undefined, word), el("b", "frpill", compact(n)));
  return box;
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
