/**
 * THE POPUP IS THE DESCRIPTION AND NOTHING ELSE, since the nest became a soil profile.
 *
 * It used to hold everything: the description, the now/next comparison, the squares and
 * the price. All of that is on the band now — "block should also show immediately what
 * the upgrade is and it should also have button for upgrade immediately there" — so what
 * is left behind a tap is the one thing that is read once and never again, and the `!`
 * that opens it is the only control on a band that is not an upgrade.
 */
import { afterEach, describe, expect, it } from "vitest";
import { MemoryStore, ProfileStore } from "../../platform";
import { buildAnthill } from "../anthill";
import { dismissAnthillPopup } from "../anthill-popover";

afterEach(() => { document.body.replaceChildren(); });

function fixture() {
  const store = new ProfileStore(new MemoryStore());
  // Deep enough that every chamber in these tests is reachable: the layers open
  // downward and a locked one has no `!` to tap (profile.ts, `chamberUnlocked`).
  store.update((p) => {
    p.mycel = 1000;
    p.hill = { royal: 3, brood: 3, soldierCaste: 3, gland: 3, cultivate: 0 };
  });
  const host = document.createElement("div");
  host.id = "app";
  const root = buildAnthill(store);
  host.appendChild(root);
  document.body.appendChild(host);
  const tap = (id: string): void =>
    root.querySelector<HTMLButtonElement>(`[data-chamber="${id}"] .hz-why`)?.click();
  return {store, host, root, tap};
}

describe("Anthill floating chamber details", () => {
  it("starts closed and opens outside the column of layers", () => {
    const { host, root, tap } = fixture();
    expect(host.querySelector(".hill-popup")).toBeNull();
    const layers = root.querySelector(".hzs")?.childElementCount;
    tap("royal");
    const popup = host.querySelector(".hill-popup");
    expect(popup?.parentElement).toBe(host);
    // The column is untouched: the panel is portaled to #app so a deck transform or a
    // scroll cannot clip it, and no layer grows to make room.
    expect(root.querySelector(".hzs")?.childElementCount).toBe(layers);
    // THE DESCRIPTION, and not the effect line — that is on the band.
    expect(popup?.textContent).toContain("A deeper chamber lets the queen");
    expect(popup?.textContent).not.toContain("soldiers in your base at match start");
    expect(root.querySelector('[data-chamber="royal"] .hz-why')
      ?.getAttribute("aria-expanded")).toBe("true");
  });

  it("switches rooms with a single panel and closes on a second tap", () => {
    const {host, root, tap} = fixture();
    tap("royal"); tap("brood");
    expect(host.querySelectorAll(".hill-popup")).toHaveLength(1);
    expect(host.querySelector(".hill-popup")?.getAttribute("data-chamber")).toBe("brood");
    expect(root.querySelectorAll(".hz.open")).toHaveLength(1);
    tap("brood");
    expect(host.querySelector(".hill-popup")).toBeNull();
    expect(root.querySelectorAll(".hz.open")).toHaveLength(0);
  });

  it("closes using X, Escape, an outside tap and hardware Back", () => {
    const {host, root, tap} = fixture();
    tap("royal");
    host.querySelector<HTMLButtonElement>(".hill-popup-close")!.click();
    expect(host.querySelector(".hill-popup")).toBeNull();
    tap("royal");
    host.dispatchEvent(new KeyboardEvent("keydown", {key:"Escape", bubbles:true}));
    expect(host.querySelector(".hill-popup")).toBeNull();
    tap("royal");
    root.querySelector<HTMLElement>(".screenh")!.click();
    expect(host.querySelector(".hill-popup")).toBeNull();
    tap("royal");
    expect(dismissAnthillPopup(host)).toBe(true);
    expect(dismissAnthillPopup(host)).toBe(false);
  });

  /**
   * READING COSTS NOTHING, AND BUYING IS NOT IN HERE ANY MORE.
   *
   * There is no price in the panel to press by accident, which is most of what this
   * used to be about. What is left to hold is that opening one, then another, then the
   * first again spends nothing — and that the BAND is where a purchase happens.
   */
  it("spends nothing while browsing, and buys from the band instead", () => {
    const { store, host, root, tap } = fixture();
    tap("royal"); tap("gland"); tap("royal");
    expect(store.get().mycel).toBe(1000);
    expect(host.querySelector(".hill-popup .buybtn"), "a price came back to the panel")
      .toBeNull();

    root.querySelector<HTMLButtonElement>('[data-chamber="royal"] .buybtn')?.click();
    expect(store.get().hill.royal).toBe(4);
    expect(store.get().mycel).toBe(50);
    // The band redrew with the new level on its own squares.
    expect(root.querySelectorAll('[data-chamber="royal"] .pip.on')).toHaveLength(4);
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(host.querySelector(".hill-popup")).toBeNull();
  });

  it("removes the portal when the owner is hidden or removed", async () => {
    const {host, root, tap} = fixture();
    tap("brood");
    root.classList.add("hidden");
    await Promise.resolve();
    expect(host.querySelector(".hill-popup")).toBeNull();
    root.classList.remove("hidden");
    tap("gland");
    root.remove();
    await Promise.resolve();
    expect(host.querySelector(".hill-popup")).toBeNull();
  });
});
