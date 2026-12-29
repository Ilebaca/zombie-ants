/**
 * A CHEST BEING OPENED: it shakes, it bursts, and what was in it is laid out. All of it was the
 * player's before the first shake (`ProfileStore.openChest`), so nothing is lost by leaving.
 *
 * A tap while it shakes opens it at once, and a tap after that puts it away. It answers to the
 * name of any other reveal, so the phone's Back button does what a tap does.
 */
import { TRAIT_TIER, itemDef } from "../platform";
import type { Chest, ChestPrize } from "../platform";
import { TIERS } from "../engine";
import { el, hudMark } from "./chrome";
import { chestPicture } from "./chest-art";
import { traitEmblem } from "./trait-emblem";
import "./chest-open.css";

/** How long it shakes. */
export const SHAKE_MS = 1100;

export function showChestOpen(owner: HTMLElement, chest: Chest, prize: ChestPrize, onClose: () => void): HTMLElement {
  const host = owner.closest<HTMLElement>("#app") ?? owner;
  const box = el("div", `reward-reveal chestopen is-${chest.id}`);
  box.tabIndex = -1;
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-label", chest.name);

  const haul = el("div", "co-haul");
  haul.setAttribute("aria-live", "polite");
  const burst = (): void => {
    if (box.classList.contains("open")) return;
    clearTimeout(timer);
    box.classList.add("open");
    let at = 0;
    const lay = (node: HTMLElement): HTMLElement => { node.style.setProperty("--i", String(at++)); return node; };
    const traits = el("div", "co-traits");
    // The best of them first.
    const rank = (tier: string): number => Object.keys(TIERS).indexOf(tier);
    for (const item of [...prize.traits].sort((a, b) => rank(b.tier) - rank(a.tier))) {
      const def = itemDef(item), one = lay(el("div", "co-trait")), emblem = el("div", "co-emblem");
      one.style.setProperty("--tier", TIERS[item.tier].colour);
      one.style.setProperty("--fill", TIERS[item.tier].fill);
      emblem.appendChild(traitEmblem(def?.kind ?? "attack", item.tier));
      one.append(emblem, el("b", undefined, def?.name ?? "Trait"), el("small", undefined, TRAIT_TIER[item.tier].name));
      traits.appendChild(one);
    }
    const money = el("div", "co-money");
    for (const [mark, n, says] of [
      ["mycel", prize.mycel, "mycelium"], ["pheromone", prize.pheromone, "crystals"], ["brood", prize.larva, "larva"],
    ] as const) {
      const one = lay(el("div", "co-amount"));
      one.append(hudMark(mark, 34), el("b", undefined, `+${n}`));
      one.setAttribute("aria-label", `${n} ${says}`);
      money.appendChild(one);
    }
    haul.append(traits, money);
  };
  box.append(el("div", "co-flash"), chestPicture(chest.id, "co-chest"), haul, el("p", "co-hint", "Tap to continue"));

  let closed = false;
  const press = (): void => {
    if (!box.classList.contains("open")) { burst(); return; }
    if (closed) return;
    closed = true;
    box.remove();
    onClose();
  };
  box.onclick = (e) => { e.stopPropagation(); press(); };
  box.onkeydown = (e) => {
    if (!["Enter", " ", "Escape"].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    press();
  };
  const timer = window.setTimeout(burst, SHAKE_MS);
  host.appendChild(box);
  queueMicrotask(() => { if (box.isConnected) box.focus({ preventScroll: true }); });
  return box;
}
