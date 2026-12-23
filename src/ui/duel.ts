/**
 * SOMEBODY HAS CHALLENGED YOU.
 *
 * A challenge waits a minute and a half, so it is shown over whatever screen the player is
 * on rather than kept for them to find. Accepting goes through the ordinary setup, with the
 * opponent already chosen. `App` owns that flow; this is what it looks like.
 */
import { compact } from "../platform";
import type { Invite } from "../platform";
import { antPortrait, el } from "./chrome";
import { icon } from "./icons";

export interface InviteBarOptions {
  invite: Invite;
  onAccept: () => void;
  onDecline: () => void;
}

/** Accept and Decline are both here: an invitation you can only accept is a demand. */
export function inviteBar({ invite, onAccept, onDecline }: InviteBarOptions): HTMLElement {
  const bar = el("div", "invbar");
  bar.dataset.invite = invite.id;
  bar.setAttribute("role", "status");

  const face = el("div", "invface");
  face.appendChild(antPortrait(invite.from.species, 64));

  // The name has the first line to itself: "challenged you" is the same on every one.
  const mid = el("div", "invmid");
  mid.append(
    el("div", "invwho", invite.from.name),
    el("div", "invwhat", `challenged you · ${compact(invite.from.colony)} troops`),
  );

  const accept = el("button", "invbtn", "Accept");
  accept.onclick = onAccept;
  const decline = el("button", "invghost");
  decline.setAttribute("aria-label", `Decline ${invite.from.name}`);
  decline.appendChild(icon("cross", 16));
  decline.onclick = onDecline;

  bar.append(face, mid, accept, decline);
  return bar;
}
