/**
 * What a player has just got, over the whole screen. The caller settles the claim first.
 *
 * NEVER RESOURCES: "no popup for resources at all in the game, anywhere". They fly to where
 * Home keeps them (collect.ts). An avatar or a trait is shown and goes by itself; a colony,
 * which was bought, waits to be put away.
 */
import { avatarName, hatchAvatarTier, itemDef, effectFigure } from "../platform";
import type { HatchPrize, TraitItem } from "../platform";
import { SPECIES, TIERS } from "../engine";
import type { SpeciesId } from "../engine";
import { antPortrait, avatarFace, el } from "./chrome";
import { traitEmblem } from "./trait-emblem";
import { cutCoverFor } from "./covers";

export type RevealedReward =
  | { kind: "avatar"; id: string }
  | { kind: "trait"; item: TraitItem }
  | { kind: "species"; species: SpeciesId };

/** How long an avatar or a trait stays up when nobody closes it. */
export const REVEAL_MS = 3000;

export function hatchReward(prize: HatchPrize): RevealedReward | null {
  if (prize.kind === "trait") return { kind: "trait", item: prize.item };
  return { kind: "avatar", id: prize.id };
}

function rewardItem(reward: RevealedReward): HTMLElement {
  const item = el("section", "reward-item");
  item.dataset.kind = reward.kind;
  let name: string, worth = "";
  const art = el("div", "reward-art");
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
    worth = def ? effectFigure(def, reward.item.tier) : "";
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
  art.setAttribute("aria-hidden", "true");
  // Under the picture, asked for directly, and how much a trait gives with it.
  const said = el("div", "reward-said");
  said.append(el("h2", "reward-name", name), ...(worth ? [el("b", "reward-worth", worth)] : []));
  item.append(art, said);
  return item;
}

/** What can be done with a single avatar from here. */
export interface AvatarActions {
  equip(avatar: string): void;
  /** To the screen with every one of them on it. */
  all(): void;
}

/** Every tap puts it away: beside it, or on one of an avatar's two buttons. */
export function buildRewardReveal(
  rewards: readonly RevealedReward[], onClose: () => void, avatar?: AvatarActions,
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
    clearTimeout(timer);
    overlay.remove();
    onClose();
  };
  // One that went with its screen has nobody left to tell.
  const timer = rewards.some((reward) => reward.kind === "species") ? undefined
    : window.setTimeout(() => { if (overlay.isConnected) close(); }, REVEAL_MS);

  const [only] = rewards;
  const buttons: HTMLButtonElement[] = [];
  if (avatar && rewards.length === 1 && only?.kind === "avatar") {
    const row = el("div", "reward-actions");
    for (const [look, label, act] of [
      ["reward-equip", "Equip now", () => avatar.equip(only.id)], ["reward-all secondary", "See all", () => avatar.all()],
    ] as const) {
      const button = el("button", `action-button ${look}`, label);
      button.type = "button";
      button.onclick = (event) => { event.stopPropagation(); if (closed) return; close(); act(); };
      buttons.push(button);
    }
    row.append(...buttons);
    content.firstElementChild?.appendChild(row);
  }
  overlay.onclick = (event) => { event.stopPropagation(); close(); };
  overlay.onkeydown = (event) => {
    const on = buttons.indexOf(event.target as HTMLButtonElement);
    if (event.key === "Tab") { event.preventDefault(); buttons[(on + 1) % buttons.length]?.focus(); return; }
    if (event.key !== "Escape" && (on >= 0 || !["Enter", " "].includes(event.key))) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  };
  return overlay;
}

/** Portal deck rewards outside its transformed slides so they cover navigation too. */
export function showRewardReveal(
  owner: HTMLElement, rewards: readonly RevealedReward[], avatar?: AvatarActions,
): HTMLElement | null {
  if (!rewards.length) return null;
  const host = owner.closest<HTMLElement>("#app") ?? owner;
  dismissRewardReveal(host);
  const focused = document.activeElement;
  const overlay = buildRewardReveal(rewards, () => {
    if (focused instanceof HTMLElement && focused.isConnected) focused.focus({ preventScroll: true });
  }, avatar);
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
