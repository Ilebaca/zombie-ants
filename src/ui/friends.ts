/**
 * FRIENDS: the list, the requests, and finding somebody.
 *
 * Three tabs, because the three do different jobs and stacking them down one page buries
 * the requests, the one part waiting on the player, under a list that only grows.
 *
 * Everybody here is a real player and the lists are the server's (platform/online), so the
 * screen draws what it was last told and redraws when it is told something new. A button
 * asks; it is the answer coming back that changes the page. With no line to the server
 * there is nobody to show, and it says so.
 */
import { groupSections } from "./groups";
import { FRIEND_MAX, compact } from "../platform";
import type { Friend, Online, Person } from "../platform";
import { antPortrait, el, redraw, screenEl, screenHeader, toast } from "./chrome";
import { icon } from "./icons";

type Tab = "list" | "requests" | "find";

const TABS: readonly { id: Tab; label: string }[] = [
  { id: "list", label: "Friends" },
  { id: "requests", label: "Requests" },
  { id: "find", label: "Find" },
];

export function buildFriends(
  online: Online, onBack: () => void,
  /** Play one of them. The screen hands back the friend; `App` runs the flow. */
  onChallenge: (friend: Friend) => void,
): HTMLElement {
  const root = screenEl("friends");
  let tab: Tab = "list";
  let query = "";
  /** What the last search found, or null before there has been one. */
  let results: Person[] | null = null;

  const render = (): void => {
    // Typing is not interrupted by a friend coming online.
    const typing = root.querySelector("#frQuery") === document.activeElement && tab === "find";
    redraw(root);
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
    groupSections(root);
    if (typing) {
      const field = root.querySelector<HTMLInputElement>("#frQuery");
      field?.focus();
      field?.setSelectionRange(field.value.length, field.value.length);
    }
  };

  const listPanel = (panel: HTMLElement): void => {
    // Whoever can be played right now comes first.
    const friends = [...online.circle.friends]
      .sort((a, b) => Number(b.online) - Number(a.online) || b.colony - a.colony);
    if (!friends.length) {
      panel.appendChild(hint("No friends yet. Find a player and ask: they show up here once "
        + "they accept."));
      return;
    }
    panel.appendChild(el("div", "secthead", `${friends.length} of ${FRIEND_MAX}`));
    panel.appendChild(rows(friends, (friend) => friendRow(friend)));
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

  /**
   * A friend, and the two things you can do to one, as marks: a row carrying a face, a name,
   * a colony size and two words as well wraps on a 320px phone.
   *
   * Removing asks, and it asks in the row: the question replaces the controls it is about.
   */
  const friendRow = (friend: Friend): HTMLElement => {
    const row = personRow(friend, friend.online);
    const pair = el("div", "frpair");
    const fight = markButton("swords", `Challenge ${friend.name}`, "frfight");
    fight.onclick = () => {
      if (friend.online) onChallenge(friend);
      else toast(root, `${friend.name} is not online`, "bad");
    };
    const drop = markButton("cross", `Remove ${friend.name}`, "frdrop");
    drop.onclick = () => {
      const yes = markButton("check", `Yes, remove ${friend.name}`, "frdrop armed");
      yes.onclick = () => {
        if (online.unfriend(friend.id)) toast(root, `Removed ${friend.name}`, "bad");
      };
      const no = markButton("cross", `Keep ${friend.name}`, "frkeep");
      no.onclick = render;
      pair.replaceChildren(el("span", "frask", "Remove?"), yes, no);
    };
    pair.append(fight, drop);
    row.appendChild(pair);
    return row;
  };

  // Drawn again whenever the server says something new, until the page is taken down.
  const drop = online.subscribe(() => { if (root.isConnected) render(); else drop(); });
  render();
  return root;
}

const rows = <T extends Person>(people: readonly T[], row: (person: T) => HTMLElement): HTMLElement => {
  const list = el("div", "frlist");
  for (const person of people) list.appendChild(row(person));
  return list;
};

/** The shell every row shares: a face, a name and a colony, then whatever acts. */
function personRow(person: Person, online = false): HTMLElement {
  const row = el("div", "frrow");
  row.dataset.person = person.id;
  const face = el("div", "frface");
  face.appendChild(antPortrait(person.species, 72));
  if (online) {
    const dot = el("span", "fronline");
    dot.title = "Online";
    face.appendChild(dot);
  }
  const mid = el("div", "frmid");
  mid.append(el("div", "frname", person.name),
    el("div", "frsub", `${compact(person.colony)} troops${online ? " · online" : ""}`));
  row.append(face, mid);
  return row;
}

function button(label: string, cls: string, press: () => void): HTMLButtonElement {
  const btn = el("button", cls, label) as HTMLButtonElement;
  btn.onclick = press;
  return btn;
}

/** A control that is a MARK: the icon is the label, and the label is on the element. */
function markButton(mark: string, label: string, cls: string): HTMLButtonElement {
  const btn = el("button", `frbtn frmark ${cls}`) as HTMLButtonElement;
  btn.appendChild(icon(mark, 22));
  btn.title = label;
  btn.setAttribute("aria-label", label);
  return btn;
}

/** What an empty panel says. Never nothing: a blank panel reads as a broken one. */
const hint = (text: string): HTMLElement => el("p", "frhint", text);
