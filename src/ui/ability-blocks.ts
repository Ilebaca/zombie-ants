/**
 * EACH SIDE'S ABILITY, IN A BLOCK AT THE EDGE OF THE SCREEN BY ITS OWN BASE.
 *
 * "That same block can partly be visible always during the game and just come in so we see
 * image fully once ability is used." The enemy's hangs in from the right above the board and
 * the player's from the left below it. It never leaves the edge it came from: what is not
 * showing is past the side of the screen. A tap on either, at any time, says what it does.
 */
import type { Ability, Player } from "../engine";
import { abilityArtFor } from "./abilityart";
import { el } from "./chrome";
import { icon } from "./icons";
import "./ability-blocks.css";

/** The least a block stays in once its ability is used, however soon that is over. */
export const SHOWN_MS = 2600;
/** Room to leave above and under one, and the sizes it may be. */
const AIR = 7, LEAST = 30, MOST = 92;

export interface Space { top: number; bottom: number }

export class AbilityBlocks {
  private readonly blocks: Record<Player, HTMLButtonElement>;
  /** Running for as long as a block has only just come in. */
  private readonly fresh: Partial<Record<Player, number>> = {};
  /** Whose ability is still going on. */
  private going: Record<Player, boolean> = { you: false, ai: false };

  constructor(host: HTMLElement, abilities: Record<Player, Ability>, onOpen: (who: Player, from: HTMLElement) => void) {
    const build = (who: Player): HTMLButtonElement => {
      const ability = abilities[who], art = abilityArtFor(ability);
      const block = el("button", `abilityblock ${who}`);
      block.type = "button";
      block.id = `${who}Block`;
      block.setAttribute("aria-label", `${who === "you" ? "Your" : "Enemy"} ability: ${ability.name}`);
      const face = el("span", "ab-face");
      if (art) {
        const img = el("img");
        img.src = art;
        img.alt = "";                          // the button is named for it
        img.draggable = false;
        face.appendChild(img);
      } else face.appendChild(icon("spark", 26));
      block.appendChild(face);
      block.onclick = () => onOpen(who, block);
      host.appendChild(block);
      return block;
    };
    this.blocks = { you: build("you"), ai: build("ai") };
  }

  /** Bring one right in, with a flash: its ability has just been used. */
  show(who: Player): void {
    const block = this.blocks[who];
    block.classList.remove("in");
    void block.offsetWidth;                    // twice in a row is seen twice
    clearTimeout(this.fresh[who]);
    this.fresh[who] = window.setTimeout(() => { delete this.fresh[who]; this.settle(who); }, SHOWN_MS);
    this.settle(who);
  }

  /** Whose are still going on. Those stay in, and the others go back. */
  keep(going: Record<Player, boolean>): void {
    this.going = going;
    this.settle("you");
    this.settle("ai");
  }

  private settle(who: Player): void {
    this.blocks[who].classList.toggle("in", this.going[who] || this.fresh[who] !== undefined);
  }

  /** Stand each in the middle of the free ground on its side of the board. */
  place(space: Record<Player, Space>): void {
    for (const who of ["you", "ai"] as const) {
      const room = space[who].bottom - space[who].top, size = Math.max(LEAST, Math.min(MOST, room - 2 * AIR));
      this.blocks[who].style.setProperty("--ab-size", `${Math.round(size)}px`);
      this.blocks[who].style.top = `${Math.round(space[who].top + (room - size) / 2)}px`;
    }
  }

  destroy(): void {
    for (const who of ["you", "ai"] as const) { clearTimeout(this.fresh[who]); this.blocks[who].remove(); }
  }
}
