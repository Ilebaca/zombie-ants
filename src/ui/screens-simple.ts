/**
 * THE SLIDE-IN MENU.
 *
 * This file used to be "the placeholders and the menu": News, Friends, Support and the
 * lucky hatch were all `buildComingSoon` panels, faithful to the legacy build. Every one
 * of them is a real screen now — the hatch was the last — so the placeholder is gone with
 * its markup. A "Coming soon" helper that nothing calls is an invitation to ship another
 * dead entry.
 *
 * How to play grew into a manual of its own and lives in `rules.ts`, and Settings grew
 * into a screen of its own in `settings.ts`.
 */
import { el, hudMark } from "./chrome";

export interface MenuEntry {
  id: string;
  icon: string;
  label: string;
}

/**
 * The slide-in menu behind the home screen's hamburger.
 *
 * TWO ENTRIES SWAPPED PLACES WITH HOME, asked for directly. HOW TO PLAY came IN: it was
 * a line of text written straight onto the artwork under the PLAY button, which is the
 * only place in the app a control is written on a picture, and a manual is a thing you
 * go and look up rather than an action the title screen offers. THE LUCKY HATCH went
 * OUT, to a button under the Daily one: it pays the one currency nothing else pays, and
 * behind the hamburger it was six rows down a list most players open once a week.
 *
 * So the drawer is what it says it is — the places you go to READ or to SETTLE
 * something — and home carries the two things that hand you something.
 */
export const MENU_ENTRIES: readonly MenuEntry[] = [
  { id: "settings", icon: "gear", label: "Settings" },
  { id: "rules", icon: "book", label: "How to play" },
  { id: "news", icon: "news", label: "News" },
  { id: "friends", icon: "friends", label: "Friends" },
  { id: "support", icon: "support", label: "Support" },
  // The inventory sits next to the one thing that fills it. Everything found is here,
  // across every bench — the per-bench screens show only what fits THAT bench, so
  // without this there is nowhere in the app that shows a collection as a collection.
  { id: "inventory", icon: "gift", label: "Inventory" },
];

/*
 * THREE ENTRIES TAKEN OUT, asked for directly: "let's remove inbox, leaderboard, and
 * colony road from that dropdown menu."
 *
 * The COLONY ROAD keeps its door — the colony bar across the top of home opens it, which
 * is the row the road is a reading of. The INBOX and the LEADERBOARD do not have one
 * anywhere else in the app: both screens are still built and still route, so a tap that
 * reaches them still works, but nothing in the shell now offers them.
 */

export function buildMenu(
  onPick: (id: string) => void, onDismiss: () => void, unreadNews = 0,
  /**
   * Invitations waiting on an answer.
   *
   * It rode a floating button on home while a challenge started there; a challenge starts
   * on the FRIEND now, so the count belongs on the way to the list — and the drawer is the
   * only route to it. A badge nowhere is a feature nobody can tell has anything in it.
   */
  waitingDuels = 0,
  unreadMail = 0,
): HTMLElement {
  const wrap = el("div", "menuwrap");
  wrap.id = "menuPop";
  const draw = el("aside", "menudraw");
  for (const entry of MENU_ENTRIES) {
    const item = el("button", "menuitem");
    item.dataset.go = entry.id;
    const mark = el("span", "mi");
    // 30, which is the design's own slot. It was 20 inside a 34px plate; the plate is
    // gone and the mark fills the space it held.
    mark.appendChild(hudMark(entry.icon, 30));
    item.append(mark, document.createTextNode(entry.label));
    // The drawer is the only route to News, so the count has to be here or nothing in the
    // app ever says a post has landed.
    if (entry.id === "news" && unreadNews > 0) {
      item.appendChild(el("span", "menudot", String(unreadNews)));
    }
    if (entry.id === "inbox" && unreadMail > 0) {
      item.appendChild(el("span", "menudot", String(unreadMail)));
    }
    if (entry.id === "friends" && waitingDuels > 0) {
      item.appendChild(el("span", "menudot", String(waitingDuels)));
    }
    item.onclick = () => onPick(entry.id);
    draw.appendChild(item);
  }
  // Tapping the dimmed area closes the drawer, as it does in the legacy build.
  wrap.onclick = (e) => { if (e.target === wrap) onDismiss(); };
  wrap.appendChild(draw);
  return wrap;
}
