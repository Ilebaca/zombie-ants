/** What a colony is and what its ability does, over the Antarium. */
import { SPECIES, researchedStats } from "../engine";
import type { SpeciesId } from "../engine";
import { tierOf } from "../platform";
import { abilityArtFor } from "./abilityart";
import { cardArt } from "./cards";
import { el } from "./chrome";
import { icon } from "./icons";
import { whenDrawn } from "./pictures";
import { combatStatIcon } from "./trait-emblem";
import { traitPopupHost } from "./trait-popovers";
import "./colony-info.css";

function picture(url: string | null, cls: string): HTMLElement {
  const box = el("div", cls);
  if (url) {
    const img = el("img");
    img.src = url;
    img.alt = "";                       // its name is written beside it
    box.appendChild(img);
  }
  return box;
}

export function showColonyInfo(owner: HTMLElement, id: SpeciesId, level: number, from: HTMLElement): void {
  const species = SPECIES[id], tier = tierOf(id), { ability } = species;
  const layer = el("div", "trait-detail-layer");
  const card = el("section", "trait-detail colony-info");
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-modal", "true");
  card.setAttribute("aria-labelledby", "colonyInfoName");

  const close = el("button", "action-button secondary trait-detail-close");
  close.type = "button";
  close.setAttribute("aria-label", "Close");
  close.appendChild(icon("cross", 16));

  const face = picture(cardArt(id), "ci-face");
  face.style.setProperty("--fill", tier.fill);
  const name = el("h2", "trait-detail-name", species.name);
  name.id = "colonyInfoName";
  const rarity = el("div", "trait-detail-tier", tier.name);
  rarity.style.setProperty("--tier", tier.col);
  const who = el("div", "ci-who");
  who.append(rarity, name, el("p", "ci-text", species.blurb));
  const head = el("div", "ci-row");
  head.append(face, who);

  const now = researchedStats(id, level);
  const stats = el("div", "ci-stats");
  for (const [kind, label, value] of [
    ["attack", "Attack", now.attack], ["defence", "Defence", now.defence],
  ] as const) {
    const stat = el("div", "ci-stat");
    stat.append(combatStatIcon(kind), el("span", undefined, label), el("b", undefined, value.toFixed(2)));
    stats.appendChild(stat);
  }

  const what = el("div", "ci-who");
  what.append(
    el("h3", "ci-ability-name", ability.name),
    el("div", "ci-cooldown", `${ability.cooldown}-turn cooldown`),
  );
  const top = el("div", "ci-row");
  top.append(picture(abilityArtFor(ability), "ci-art"), what);
  const block = el("div", "ci-ability");
  block.append(top, el("p", "ci-text", ability.desc));

  card.append(close, head, stats, block);
  layer.appendChild(card);

  const dismiss = (): void => {
    layer.remove();
    if (from.isConnected) from.focus({ preventScroll: true });
  };
  close.onclick = dismiss;
  layer.onclick = (event) => { event.stopPropagation(); if (event.target === layer) dismiss(); };
  layer.onkeydown = (event) => {
    if (event.key === "Escape") { event.stopPropagation(); dismiss(); }
    else if (event.key === "Tab") event.preventDefault();       // the close button is all there is
  };
  // Hardware Back and a change of screen close it the way they close every other popup.
  layer.addEventListener("dismiss-trait-popup", dismiss);
  whenDrawn(layer, () => {
    if (!owner.isConnected) return;
    traitPopupHost(owner).appendChild(layer);
    close.focus({ preventScroll: true });
  });
}
