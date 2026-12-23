/** What a new area unlocks, as the list under its name (`arrival.ts`). */
import { TRAIT_TIER, roadAvatar } from "../platform";
import type { AreaUnlocks } from "../platform";
import { avatarArt } from "./avatars";
import { backdropFor } from "./backdrops";
import { el, hudMark } from "./chrome";
import { groundFor } from "./regions";
import { traitEmblem, traitSocket } from "./trait-emblem";

const MARK = 30;

/** A corner of a painting, in a frame. */
function picture(url: string): HTMLElement {
  const art = el("img", "framed");
  art.src = url;
  art.alt = "";
  return art;
}

export function unlockList(unlocks: AreaUnlocks, chapter: number): HTMLElement {
  const list = el("ul", "area-unlocks");
  const add = (mark: Element, text: string): void => {
    const row = el("li");
    row.style.setProperty("--i", String(list.children.length));
    mark.setAttribute("aria-hidden", "true");
    row.append(mark, el("span", undefined, text));
    list.appendChild(row);
  };
  add(picture(backdropFor(chapter)), "New home screen");
  add(picture(groundFor(chapter)), "New battle map");
  const face = roadAvatar(chapter), art = face && avatarArt(face);
  if (art) add(picture(art), `${unlocks.avatars} new avatars to win`);
  if (unlocks.rivals > 0) add(hudMark("antarium", MARK), "New ants to fight");
  if (unlocks.slots > 0) add(traitSocket(), unlocks.slots > 1 ? `${unlocks.slots} new trait slots` : "New trait slot");
  if (unlocks.granary) add(hudMark("anthill", MARK), `Granary up to level ${unlocks.granary}`);
  if (unlocks.passTraits) {
    add(traitEmblem("attack", unlocks.passTraits), `${TRAIT_TIER[unlocks.passTraits].name} traits on the Pass`);
  }
  return list;
}
