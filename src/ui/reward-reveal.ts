/** Shared, presentation-only reward reveal. The caller settles the claim first. */
import { avatarName, hatchAvatarTier, itemDef } from "../platform";
import type { HatchPrize, TraitItem } from "../platform";
import { SPECIES, TIERS } from "../engine";
import type { SpeciesId } from "../engine";
import { antPortrait, avatarFace, el, hudMark } from "./chrome";
import { traitEmblem } from "./trait-emblem";
import { shelfArt, shelfXl } from "./shelf";
import { cutCoverFor } from "./covers";
import type { Origin } from "./collect";

export type RevealedReward =
  | { kind: "resource"; mark: "mycel" | "pheromone"; name: string; amount: number }
  | { kind: "avatar"; id: string }
  | { kind: "trait"; item: TraitItem }
  | { kind: "species"; species: SpeciesId };

interface RewardAmounts {
  mycel?: number; pheromone?: number;
}

/** Only the two collectible currencies belong in this reveal. */
export function resourceRewards(amounts: RewardAmounts): RevealedReward[] {
  return ([
    ["mycel", "Mycelium", amounts.mycel],
    ["pheromone", "Pheromone crystals", amounts.pheromone],
  ] as const).flatMap(([mark, name, amount]) =>
    amount && amount > 0 ? [{ kind: "resource" as const, mark, name, amount }] : []);
}

export function hatchReward(prize: HatchPrize): RevealedReward | null {
  if (prize.kind === "trait") return { kind: "trait", item: prize.item };
  return { kind: "avatar", id: prize.id };
}

/**
 * THE PILE, AS BIG AS THE ARTWORK CAN ACTUALLY BE.
 *
 * The shop's shelf art is 100 square — right for a 70px tile and nothing else — and this
 * reveal is a full-screen moment that wants 320, which on a three-times phone is 960
 * device pixels from a hundred. Reported from a phone as the pop-up images looking
 * compressed: they are lossless PNGs, so nothing was lost to an encoder. They are small.
 *
 * `shelf-xl/` is where the big versions go (`ui/shelf.ts`) and it is empty today. Until
 * a file lands there the pile is drawn SMALL rather than soft — `small` caps the card's
 * art box, so the composition closes around the picture instead of leaving a tenfold
 * blow-up in a hole the right size. The cap lifts by itself the day the art arrives,
 * which is the whole reason it is a data attribute rather than a number in the CSS.
 */
function resourceArt(mark: "mycel" | "pheromone", item: HTMLElement): HTMLElement {
  const art = el("div", "reward-art");
  const products = { mycel: "mycel.1500", pheromone: "pher.900" };
  const product = products[mark];
  const big = shelfXl(product);
  const source = big ?? shelfArt(product);
  if (source) {
    const image = el("img", "reward-pile");
    image.src = source;
    image.alt = "";
    image.decoding = "async";
    art.appendChild(image);
    if (!big) item.dataset.art = "small";
  } else {
    art.appendChild(hudMark(mark, 180));
    item.dataset.art = "small";
  }
  return art;
}

function rewardItem(reward: RevealedReward): HTMLElement {
  const item = el("section", "reward-item");
  item.dataset.kind = reward.kind;
  let name: string;
  let art: HTMLElement;
  if (reward.kind === "resource") {
    name = reward.name;
    item.dataset.purse = reward.mark;
    art = resourceArt(reward.mark, item);
  } else {
    art = el("div", "reward-art");
    if (reward.kind === "avatar") {
      name = avatarName(reward.id);
      const tier = hatchAvatarTier(reward.id);
      if (tier) {
        item.dataset.tier = tier;
        item.style.setProperty("--reward-colour", TIERS[tier].colour);
      }
      art.appendChild(avatarFace(reward.id, 240, "reward-avatar"));
    } else if (reward.kind === "trait") {
      const def = itemDef(reward.item);
      name = def?.name ?? "Trait";
      item.dataset.tier = reward.item.tier;
      item.style.setProperty("--reward-colour", TIERS[reward.item.tier].colour);
      item.style.setProperty("--reward-fill", TIERS[reward.item.tier].fill);
      const emblem = el("div", "reward-emblem");
      emblem.appendChild(traitEmblem(def?.kind ?? "attack", reward.item.tier));
      art.appendChild(emblem);
    } else {
      name = SPECIES[reward.species].name;
      const source = cutCoverFor(reward.species);
      if (source) {
        const image = el("img", "reward-species");
        image.src = source;
        image.alt = "";
        art.appendChild(image);
      } else art.appendChild(antPortrait(reward.species, 240, "reward-portrait"));
    }
  }
  art.setAttribute("aria-hidden", "true");
  item.append(el("h2", "reward-name", name), art);
  if (reward.kind === "resource") {
    item.appendChild(el("b", "reward-amount", `×${reward.amount.toLocaleString()}`));
  }
  return item;
}

/** No close button or secondary actions: every tap dismisses the whole reveal. */
export function buildRewardReveal(
  rewards: readonly RevealedReward[], onClose: (from: Origin) => void,
): HTMLElement {
  const overlay = el("div", "reward-reveal");
  overlay.tabIndex = -1;
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", "Reward received. Tap anywhere to close.");
  const content = el("div", "reward-content");
  content.style.setProperty("--reward-columns", String(Math.min(3, rewards.length)));
  content.classList.toggle("multiple", rewards.length > 1);
  content.classList.toggle("haul", rewards.length > 4);
  for (const reward of rewards) content.appendChild(rewardItem(reward));
  overlay.appendChild(content);
  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    // Where each one stood, for whoever sends them on from there.
    const at = new Map(Array.from(overlay.querySelectorAll<HTMLElement>("[data-purse]"),
      (item) => [item.dataset.purse, (item.querySelector(".reward-art") ?? item).getBoundingClientRect()]));
    overlay.remove();
    onClose((purse) => at.get(purse) ?? null);
  };
  overlay.onclick = (event) => { event.stopPropagation(); close(); };
  overlay.onkeydown = (event) => {
    if (["Escape", "Enter", " "].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === "Tab") event.preventDefault();
  };
  return overlay;
}

/** Portal deck rewards outside its transformed slides so they cover navigation too. */
export function showRewardReveal(
  owner: HTMLElement, rewards: readonly RevealedReward[], onClose: (from: Origin) => void = () => {},
): HTMLElement | null {
  if (!rewards.length) return null;
  const host = owner.closest<HTMLElement>("#app") ?? owner;
  dismissRewardReveal(host);
  const focused = document.activeElement;
  const overlay = buildRewardReveal(rewards, (from) => {
    if (focused instanceof HTMLElement && focused.isConnected) focused.focus({ preventScroll: true });
    onClose(from);
  });
  host.appendChild(overlay);
  queueMicrotask(() => { if (overlay.isConnected) overlay.focus({ preventScroll: true }); });
  return overlay;
}

/** Hardware Back dismisses a reward before navigating away from its screen. */
export function dismissRewardReveal(host: HTMLElement): boolean {
  const overlay = host.querySelector<HTMLElement>(".reward-reveal");
  if (!overlay) return false;
  overlay.click();
  return true;
}
