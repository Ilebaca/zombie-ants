/**
 * TABS: a row of buttons with a picture and a name, one of them down. The Shop and the Leaderboard
 * have them, and they move as the switches in Settings do (buttons.css). They are built once: a
 * button that was drawn again would have nothing to move from.
 */
import { el } from "./chrome";
import "./tabs.css";

export interface Tab<T extends string> { id: T; label: string; mark?: Element }

export interface Tabs<T extends string> {
  el: HTMLElement;
  /** Put this one down and bring the other up. */
  set(id: T): void;
}

export function buildTabs<T extends string>(
  tabs: readonly Tab<T>[], onPick: (id: T) => void, opts: { small?: boolean; label: string },
): Tabs<T> {
  const row = el("div", "tabrow" + (opts.small ? " small" : ""));
  row.setAttribute("role", "tablist");
  row.setAttribute("aria-label", opts.label);
  let now: T | null = null;
  const buttons = tabs.map(({ id, label, mark }) => {
    const b = el("button", "action-button secondary tabbtn");
    b.type = "button";
    b.dataset.tab = id;
    b.setAttribute("role", "tab");
    if (mark) { mark.classList.add("tabmark"); b.appendChild(mark); }
    b.appendChild(el("span", undefined, label));
    b.onclick = () => { if (id !== now) onPick(id); };
    row.appendChild(b);
    return b;
  });
  return {
    el: row,
    set(id) {
      now = id;
      for (const b of buttons) {
        const on = b.dataset.tab === id;
        b.classList.toggle("on", on);
        b.setAttribute("aria-selected", String(on));
        if (!on) continue;
        // The one that is on is never half off the glass.
        const gap = buttons[0]?.offsetLeft ?? 0;
        row.scrollLeft = Math.min(b.offsetLeft - gap, Math.max(row.scrollLeft, b.offsetLeft + b.offsetWidth + gap - row.clientWidth));
      }
    },
  };
}
