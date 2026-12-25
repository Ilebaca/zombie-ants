/** The Antarium's `!`: what the colony on the banner is, and what its ability does. */
import { beforeEach, describe, expect, it } from "vitest";
import { SPECIES } from "../../engine";
import { MemoryStore, ProfileStore, SPECIES_ORDER } from "../../platform";
import { abilityArtFor } from "../abilityart";
import { buildAntarium } from "../antarium";
import { dismissTraitPopups } from "../trait-popovers";

let app: HTMLElement;
beforeEach(() => {
  app = document.createElement("div");
  app.id = "app";
  document.body.replaceChildren(app);
  app.appendChild(buildAntarium(new ProfileStore(new MemoryStore()), { onOpenSpecies: () => {} }));
});
const open = (): HTMLElement => {
  app.querySelector<HTMLElement>("#antBanner .ant-info")!.click();
  return app.querySelector<HTMLElement>(".colony-info")!;
};

describe("a colony's info", () => {
  it("explains the selected colony and its ability, owned or not", () => {
    for (const id of SPECIES_ORDER) {
      const { name, ability } = SPECIES[id];
      app.querySelector<HTMLElement>(`[data-ant="${id}"]`)!.click();
      const card = open();
      for (const text of [name, ability.name, ability.desc, `${ability.cooldown}-turn cooldown`]) {
        expect(card.textContent, id).toContain(text);
      }
      expect(card.querySelector(".ci-art img")?.getAttribute("src")).toBe(abilityArtFor(ability));
      card.querySelector<HTMLElement>(".trait-detail-close")!.click();
      expect(app.querySelector(".colony-info")).toBeNull();
    }
  });

  it("closes on the backdrop and on Back, and not on a tap inside it", () => {
    const card = open();
    card.click();
    expect(card.isConnected, "reading it closed it").toBe(true);
    card.parentElement!.click();
    expect(card.isConnected).toBe(false);
    const again = open();
    expect(dismissTraitPopups(app)).toBe(true);
    expect(again.isConnected).toBe(false);
  });
});
