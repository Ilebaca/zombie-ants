/** NEWS AND SUPPORT: the models behind the two screens. Friends are the server's (server/people.ts). */
import { describe, expect, it } from "vitest";
import {
  FAQ, LocalSupportGateway, MemoryStore, NEWS, ProfileStore, SUPPORT_EMAIL, agoOf, mailLink,
  majorSince, newsFeed, newsLatestAt, unreadNews,
} from "../index";

const DAY = 86_400_000;
const store = (): ProfileStore => new ProfileStore(new MemoryStore());

/* --------------------------------------------------------------------------- NEWS */

describe("the news feed", () => {
  it("reads newest first", () => {
    const feed = newsFeed();
    expect(feed.length).toBe(NEWS.length);
    for (let i = 1; i < feed.length; i++) {
      expect(feed[i]!.at).toBeLessThanOrEqual(feed[i - 1]!.at);
    }
  });

  it("gives every post a stable id, a picture and something to read", () => {
    expect(new Set(NEWS.map((p) => p.id)).size).toBe(NEWS.length);
    for (const p of NEWS) {
      expect(p.title.length, p.id).toBeGreaterThan(3);
      expect(p.lead.length, p.id).toBeGreaterThan(10);
      expect(p.body.length, p.id).toBeGreaterThan(0);
      expect(["board", "mark"]).toContain(p.art.kind);
    }
  });

  it("counts what landed after the player last looked", () => {
    expect(unreadNews(0)).toBe(NEWS.length);
    expect(unreadNews(newsLatestAt())).toBe(0);
  });

  /**
   * A BRAND-NEW COLONY HAS MISSED NOTHING. `newsSeen` is stamped in the store's
   * constructor, or the whole back catalogue reads as unseen and a first launch opens on a
   * card telling somebody what changed in a game they have never played.
   */
  it("opens a new save with nothing unread", () => {
    expect(store().unread()).toBe(0);
    expect(store().get().newsSeen).toBe(newsLatestAt());
  });

  it("marks the feed read up to its newest post", () => {
    const s = store();
    s.update((p) => { p.newsSeen = 0; });        // a save from before the newest posts
    expect(s.unread()).toBe(NEWS.length);
    s.markNewsRead();
    expect(s.unread()).toBe(0);
    expect(s.get().newsSeen).toBe(newsLatestAt());
  });

  /**
   * THE PARTIAL FORM IS WHAT THE WHAT'S-NEW CARD USES. It shows the MAJOR posts and
   * nothing else, so marking everything read there would clear the badge on posts the
   * player has never been shown — the card claiming to have said something it did not.
   */
  it("can be marked read only as far as what was actually shown", () => {
    const s = store();
    s.update((p) => { p.newsSeen = 0; });
    const oldest = [...NEWS].sort((a, b) => a.at - b.at)[0];
    s.markNewsRead(oldest?.at ?? 0);
    expect(s.unread(), "everything was marked read").toBe(NEWS.length - 1);
  });

  /**
   * AND THE POSTS READ ARE A SET, NOT A TALLY. `readPost` is called on every redraw of
   * the News screen for whatever stands open, so without this the same id would be
   * appended a dozen times in a sitting — a list that grows for ever inside a profile a
   * player can carry as a backup code. What enforces it is `normalise` (below), not the
   * early return in `readPost`, which only saves the write.
   */
  it("records a post read once however often it is opened", () => {
    const s = store();
    s.update((p) => { p.newsRead = []; });
    const id = NEWS[0]?.id ?? "";
    for (let i = 0; i < 5; i++) s.readPost(id);
    expect(s.get().newsRead).toEqual([id]);
    expect(s.postsRead().has(id)).toBe(true);
  });

  /** And a save edited by hand, or written by a build with other posts in it, comes back
      as ids this build actually carries — with no duplicates. */
  it("rebuilds the read list from the posts that exist", () => {
    const id = NEWS[0]?.id ?? "";
    const s = store();
    s.update((p) => {
      (p as { newsRead: unknown }).newsRead = [id, id, "gone.post", 7, null];
    });
    expect(s.get().newsRead).toEqual([id]);
  });

  /** Never backwards: a stale stamp must not un-read what the player has already seen. */
  it("never moves the mark backwards", () => {
    const s = store();
    const at = s.get().newsSeen;
    s.markNewsRead(0);
    expect(s.get().newsSeen).toBe(at);
  });

  /**
   * MAJOR IS SET BY WHOEVER WRITES THE POST, not derived from the tag: "update" covers a
   * whole new feature and a button that moved, and only one has earned a card in front of
   * the game.
   */
  it("offers only the major posts a player has not seen, newest first, capped", () => {
    const all = majorSince(0, 99);
    expect(all.length, "no post is marked major").toBeGreaterThan(0);
    expect(all.every((p) => p.major === true)).toBe(true);
    expect(all.length, "every post is major, so the card is every build").toBeLessThan(NEWS.length);
    for (let i = 1; i < all.length; i++) {
      expect((all[i - 1]?.at ?? 0) >= (all[i]?.at ?? 0), "not newest first").toBe(true);
    }
    expect(majorSince(0, 2)).toHaveLength(2);
    expect(majorSince(newsLatestAt()), "a caught-up player was shown something").toEqual([]);
  });

  // A date only says whether a post is new to a reader who knows today's date.
  it("dates a post by how long ago it was", () => {
    const now = Date.now();
    expect(agoOf(now, now)).toBe("Today");
    expect(agoOf(now - DAY, now)).toBe("Yesterday");
    expect(agoOf(now - 4 * DAY, now)).toBe("4 days ago");
    expect(agoOf(now - 21 * DAY, now)).toBe("3 weeks ago");
    expect(agoOf(now - 300 * DAY, now)).toBe("10 months ago");
  });
});


describe("support", () => {
  it("asks the questions this game actually raises, and answers them", () => {
    expect(FAQ.length).toBeGreaterThanOrEqual(6);
    for (const e of FAQ) {
      expect(e.q.endsWith("?") || e.q.endsWith("."), e.q).toBe(true);
      expect(e.a.length, e.q).toBeGreaterThan(60);
    }
  });

  it("mints a player code that can be read off a screen and typed", () => {
    const id = store().get().playerId;
    expect(id).toMatch(/^ZA-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    // No characters a reader would confuse: no O against 0, no I against 1.
    expect(id.slice(3)).not.toMatch(/[O0I1]/);
  });

  it("keeps the code across a reload", () => {
    const disk = new MemoryStore();
    const id = new ProfileStore(disk).get().playerId;
    expect(new ProfileStore(disk).get().playerId).toBe(id);
  });

  // A Send button that throws the text away is worse than no button.
  it("keeps a message, with the build and the code needed to answer it", () => {
    const s = store();
    const t = s.fileTicket("bug", "  the board went blank  ", new LocalSupportGateway());
    expect(t?.text).toBe("the board went blank");
    expect(t?.player).toBe(s.get().playerId);
    expect(t?.build).toBeTruthy();
    expect(s.get().tickets.length).toBe(1);
  });

  it("files nothing for an empty message", () => {
    const s = store();
    expect(s.fileTicket("idea", "   ", new LocalSupportGateway())).toBeNull();
    expect(s.get().tickets).toEqual([]);
  });

  // The build and the code go in the body rather than being asked for in a reply.
  it("writes a mail link carrying everything an answer needs", () => {
    const s = store();
    const t = s.fileTicket("bug", "it broke", new LocalSupportGateway());
    const link = mailLink(t!);
    expect(link.startsWith(`mailto:${SUPPORT_EMAIL}?`)).toBe(true);
    expect(decodeURIComponent(link)).toContain("it broke");
    expect(decodeURIComponent(link)).toContain(t!.build);
    expect(decodeURIComponent(link)).toContain(t!.player);
  });
});
