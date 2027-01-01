/**
 * A SHEET: something said or asked in the middle of the screen, which stays until it is put away.
 *
 * There is no other way of saying something in this app. The messages that dropped in at the top
 * and went by themselves are gone, asked for directly: "need to be removed entirely for good
 * throughout the game." What a button did is said by the button (`answer`, chrome.ts), what can
 * be seen to have happened is not said at all, and the little that is left comes here.
 */
import { el } from "./chrome";
import "./sheet.css";

/** Back, the button and the dark round it all put it away, and so does what comes back. */
export function openSheet(owner: HTMLElement, title: string, inner: readonly HTMLElement[] = [], go?: HTMLElement): () => void {
  const host = owner.closest<HTMLElement>("#app") ?? owner, wrap = el("div", "buyask sheet"), box = el("div", "buyask-card");
  const from = document.activeElement, no = el("button", go ? "btn buyask-no" : "cta buyask-no", go ? "Cancel" : "OK");
  const row = el("div", "buyask-row");
  row.append(no);
  if (go) row.append(go);
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-label", title);
  box.append(el("h2", "buyask-h", title), ...inner, row);
  wrap.appendChild(box);
  const close = (): void => {
    wrap.remove();
    if (from instanceof HTMLElement && from.isConnected) from.focus({ preventScroll: true });
  };
  wrap.onclick = (e) => { if (e.target === wrap) close(); };
  wrap.onkeydown = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  no.onclick = close;
  host.appendChild(wrap);
  queueMicrotask(() => { if (wrap.isConnected) (go ?? no).focus({ preventScroll: true }); });
  return close;
}

/** The plainest of them: what happened, and a line about it. */
export const tell = (owner: HTMLElement, title: string, body?: string): (() => void) =>
  openSheet(owner, title, body ? [el("p", "buyask-p", body)] : []);
