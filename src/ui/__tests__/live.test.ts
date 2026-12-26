import { afterEach, describe, expect, it } from "vitest";
import { MemoryStore, ProfileStore, TOUR_VERSION } from "../../platform";
import { LIVE_SITE, LiveService, Mailbox, webUpdateDue } from "../../platform/live";
import { buildInbox, buildUpdatePrompt } from "../live";
import { App } from "../app";
HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];
const now = Date.now();
const message = { id: "notice", title: "Team update", body: "<img src=x onerror=alert(1)>\n\nThanks for playing!", sentAt: now - 1000 };
let app: App | undefined;
afterEach(() => { app?.destroy(); app = undefined; document.body.replaceChildren(); });

describe("inbox", () => {
  it("renders received text safely and persists reading only when a message is opened", () => {
    const store = new MemoryStore();
    const mailbox = new Mailbox(store, "colony");
    const root = buildInbox({ messages: [message], mailbox, openId: null,
      busy: false, offline: false, onBack: () => {}, onSelect: () => {}, onRefresh: () => {} });
    document.body.appendChild(root);
    expect(mailbox.unread([message])).toBe(1);
    root.querySelector<HTMLButtonElement>(".mail-head")?.click();
    expect(root.querySelector(".mail-body")?.textContent).toContain("<img src=x");
    expect(root.querySelector(".mail-body img")).toBeNull();
    expect(mailbox.unread([message])).toBe(0);
  });
  it("offers the update and nothing else", () => {
    let installed = 0;
    const root = buildUpdatePrompt({ id: "2", build: "abcdef1 · 2026-11-20",
      kind: "apk", url: "https://example.test/app.apk" }, () => { installed++; });
    expect(root.classList.contains("overlay")).toBe(true);
    expect(root.querySelectorAll("button").length, "there is a way past the update").toBe(1);
    root.querySelector<HTMLButtonElement>(".cta")?.click();
    expect(installed).toBe(1);
  });
});

/** An app on home, or wherever `first` leaves it, that then hears about a newer build. */
async function outdated(first: (host: HTMLElement) => void = () => {}): Promise<HTMLElement> {
  const store = new MemoryStore();
  const profile = new ProfileStore(store);
  profile.update((p) => { p.tourSeen = TOUR_VERSION; p.newsSeen = now; });
  const host = document.createElement("div");
  host.id = "app";
  document.body.appendChild(host);
  app = new App(host, profile);
  app.start();
  first(host);
  app.enableLiveServices(new LiveService({ store: () => store, native: true,
    installedVersion: async () => 1,
    fetch: async (url) => new Response(JSON.stringify(String(url).includes("mail.json")
      ? { schema: 1, messages: [] }
      : { package: "io.github.ilebaca.zombieants", variant: "debug", versionCode: 2,
        build: "abcdef1 · 2026-11-20", sha256: "a".repeat(64) })) }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  return host;
}
const prompts = (host: HTMLElement): number => host.querySelectorAll("#updateAvailable").length;

it("stops the player on the setup screen too, not only on home", async () => {
  const host = await outdated((h) => {
    h.querySelector<HTMLButtonElement>(".playbtn")?.click();
    h.querySelector<HTMLButtonElement>("#modeBoard")?.click();
  });
  expect(host.querySelector("#formation:not(.hidden)")).not.toBeNull();
  expect(prompts(host), "the player can set up a match on an old build").toBe(1);
});

it("cannot be backed out of, tapped away or navigated past", async () => {
  const host = await outdated();
  expect(prompts(host)).toBe(1);
  for (let i = 0; i < 3; i++) {
    expect(app?.goBack(), "Back left the app instead of being swallowed").toBe(true);
    expect(prompts(host), "Back closed it").toBe(1);
  }
  host.querySelector<HTMLElement>("#updateAvailable")?.click();
  host.querySelector<HTMLElement>("#updateAvailable .overModalWrap")?.click();
  expect(prompts(host), "a tap outside closed it").toBe(1);
  for (const tab of ["shop", "anthill", "home"]) {
    host.querySelector<HTMLElement>(`.navitem[data-nav="${tab}"]`)?.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(prompts(host), `the ${tab} tab got past it`).toBe(1);
  }
});

it("will not start a match on an old build", async () => {
  const host = await outdated();
  host.querySelector<HTMLButtonElement>(".playbtn")?.click();
  host.querySelector<HTMLButtonElement>("#modeBoard")?.click();
  host.querySelector<HTMLButtonElement>("#setupGo")?.click();
  host.querySelector<HTMLButtonElement>("#setupGo")?.click();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(host.querySelector(".mmk"), "it went looking for an opponent").toBeNull();
  expect(host.querySelector("#cv")).toBeNull();
  expect(prompts(host)).toBe(1);
});

it("never locks a browser that has already taken the update", () => {
  const site = "https://example.test/game/";
  const next = "abcdef1 · 2026-12-22";
  expect(webUpdateDue(next, "1234567 · 2026-12-21", site)).toBe(true);
  expect(webUpdateDue(next, "1234567 · 2026-12-22", site)).toBe(true);
  expect(webUpdateDue(next, next, site)).toBe(false);
  const tried = (ago: number): boolean =>
    webUpdateDue(next, "1234567 · 2026-12-21", `${site}?v=abcdef1&t=${now - ago}`, now);
  expect(tried(5000), "a reload loop").toBe(false);
  expect(tried(61_000), "one stale page and it was never offered again").toBe(true);
  expect(webUpdateDue(next, "1234567 · 2026-12-23", site), "it would go backwards").toBe(false);
});

describe("getting a new web build", () => {
  const next = "abcdef1 · 2099-01-01";
  /** A site whose version file and page may not agree yet. */
  const site = (page: string, version = next): LiveService => new LiveService({
    store: () => new MemoryStore(), native: false, now: () => now,
    fetch: async (url) => {
      const at = String(url);
      if (at.includes("mail.json")) return new Response('{"schema":1,"messages":[]}');
      if (at.includes("version.json")) return new Response(JSON.stringify({ build: version }));
      return new Response(`<head><meta name="build" content="${page}"></head>`);
    },
  });

  it("is offered only once the page itself is the new one", async () => {
    const early = site("1234567 · 2098-12-31");
    await early.check();
    expect(early.update, "the button would have brought the old build back").toBeNull();
    const ready = site(next);
    await ready.check();
    expect(ready.update?.url).toBe(`${LIVE_SITE}?v=abcdef1&t=${now}`);
  });

  it("can be forced, and says so when it cannot", async () => {
    const went: string[] = [];
    const go = (url: string): void => { went.push(url); };
    expect(await site("1234567 · 2098-12-31").forceUpdate(go)).toBe("soon");
    expect(await site(next, "dev").forceUpdate(go)).toBe("offline");
    expect(await new LiveService({ store: () => new MemoryStore(), native: false,
      fetch: () => Promise.reject(new Error("tunnel")) }).forceUpdate(go)).toBe("offline");
    expect(went, "the player was sent away for nothing").toEqual([]);
    expect(await site(next).forceUpdate(go)).toBe("going");
    expect(went).toEqual([`${LIVE_SITE}?v=abcdef1&t=${now}`]);
  });
});
