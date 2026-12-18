/**
 * NEWS, FRIENDS AND SUPPORT — the models behind the three screens.
 *
 * Nobody is really out there and nothing is really posted: there is no server. What is
 * tested is the part that will still be true when there is — that a request cannot end up
 * in two states at once, that the directory is stable, and that a message a player wrote
 * is never thrown away.
 */
import { describe, expect, it } from "vitest";
import {
  FAQ, FRIEND_MAX, LocalFriendService, LocalSupportGateway, MemoryStore, NEWS, ProfileStore,
  SUPPORT_EMAIL, agoOf, directory, mailLink, majorSince, newsFeed, newsLatestAt, personId,
  unreadNews,
} from "../index";
import type { Person } from "../index";
import { SPECIES } from "../../engine";

const DAY = 86_400_000;
const store = (): ProfileStore => new ProfileStore(new MemoryStore());
const somebody = (n = 0): Person => directory()[n] as Person;
/*
 * A STORE SOMEBODY HAS WRITTEN TO. A new colony arrives to nothing now — the two seeded
 * requests were the app reporting people who do not exist (friends.ts) — so a test that
 * needs a waiting request puts one there itself, which is also what the server will do.
 */
const asked = (...who: number[]): ProfileStore => {
  const s = store();
  s.update((d) => { d.friendsIn = who.map(somebody); });
  return s;
};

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

/* ------------------------------------------------------------------------ FRIENDS */

describe("the directory", () => {
  it("is the same every time it is read", () => {
    const a = directory(), b = directory();
    expect(a.map((p) => p.id + p.colony)).toEqual(b.map((p) => p.id + p.colony));
  });

  it("gives everybody a unique id and a colony a player could actually meet", () => {
    const all = directory();
    expect(new Set(all.map((p) => p.id)).size).toBe(all.length);
    for (const p of all) {
      expect(p.id).toBe(personId(p.name));
      expect(p.colony).toBeGreaterThan(0);
      // A premium colony in the directory is a shop window, not a player.
      expect(SPECIES[p.species]?.premium, p.name).toBeFalsy();
    }
  });

  it("searches anywhere in a name, not only the start", async () => {
    const hits = await new LocalFriendService().search("ndib");
    expect(hits.length).toBeGreaterThan(0);
    for (const h of hits) expect(h.name.toLowerCase()).toContain("ndib");
  });

  // Before anything is typed the screen still has to show something.
  it("returns the biggest colonies for an empty query", async () => {
    const hits = await new LocalFriendService().search("");
    expect(hits.length).toBeGreaterThan(3);
    for (let i = 1; i < hits.length; i++) {
      expect(hits[i]!.colony).toBeLessThanOrEqual(hits[i - 1]!.colony);
    }
  });

  it("finds nobody rather than everybody for nonsense", async () => {
    expect(await new LocalFriendService().search("zzqqxx")).toEqual([]);
  });
});

describe("requests", () => {
  /*
   * NOTHING IS WAITING ON A NEW COLONY. It used to arrive to two requests seeded from the
   * generated directory, so that accept and decline had something to act on before there
   * was a server to deliver anything — and the menu wore a badge counting them.
   *
   * "There's a fake friend request, we dont need that, nothing should be fake." A count of
   * people who do not exist is the app reporting something that never happened.
   */
  it("arrives with nothing waiting, because nobody has written", () => {
    expect(store().get().friendsIn).toEqual([]);
  });

  it("sends, and reports where a person stands", () => {
    const s = store();
    const p = somebody(3);
    expect(s.friendship(p.id)).toBe("none");
    expect(s.sendFriendRequest(p)).toBe(true);
    expect(s.friendship(p.id)).toBe("sent");
    expect(s.get().friendsOut.map((f) => f.id)).toEqual([p.id]);
  });

  it("refuses to ask the same colony twice", () => {
    const s = store();
    const p = somebody(3);
    s.sendFriendRequest(p);
    expect(s.sendFriendRequest(p)).toBe(false);
    expect(s.get().friendsOut.length).toBe(1);
  });

  it("refuses to befriend yourself", () => {
    const s = store();
    const me = { id: s.get().playerId, name: "Me", colony: 40, species: "fire" as const };
    expect(s.sendFriendRequest(me)).toBe(false);
  });

  // Two people tapping Add on each other should end up friends, not with a request each.
  it("accepts instead of sending back when they already asked you", () => {
    const s = asked(17);
    const them = s.get().friendsIn[0] as Person;
    expect(s.sendFriendRequest(them)).toBe(true);
    expect(s.friendship(them.id)).toBe("friend");
    expect(s.get().friendsIn.some((f) => f.id === them.id)).toBe(false);
    expect(s.get().friendsOut.some((f) => f.id === them.id)).toBe(false);
  });

  it("accepts one and declines the other, and neither comes back", () => {
    const s = asked(17, 54);
    const [a, b] = s.get().friendsIn as [Person, Person];
    expect(s.acceptFriend(a.id, 1000)).toBe(true);
    expect(s.declineFriend(b.id)).toBe(true);
    expect(s.get().friendsIn).toEqual([]);
    expect(s.get().friends.map((f) => f.id)).toEqual([a.id]);
    expect(s.get().friends[0]?.since).toBe(1000);
    // Neither can be acted on twice.
    expect(s.acceptFriend(a.id)).toBe(false);
    expect(s.declineFriend(b.id)).toBe(false);
  });

  it("cancels a request it sent", () => {
    const s = store();
    const p = somebody(5);
    s.sendFriendRequest(p);
    expect(s.cancelFriendRequest(p.id)).toBe(true);
    expect(s.friendship(p.id)).toBe("none");
    expect(s.cancelFriendRequest(p.id)).toBe(false);
  });

  it("removes a friend, and only one that is there", () => {
    const s = asked(17);
    const p = s.get().friendsIn[0] as Person;
    s.acceptFriend(p.id);
    expect(s.removeFriend(p.id)).toBe(true);
    expect(s.get().friends).toEqual([]);
    expect(s.removeFriend(p.id)).toBe(false);
  });

  it("stops at the cap rather than growing forever", () => {
    const s = store();
    s.update((d) => {
      d.friends = directory().slice(0, FRIEND_MAX).map((p) => ({ ...p, since: 0 }));
    });
    expect(s.sendFriendRequest(somebody(FRIEND_MAX + 1))).toBe(false);
  });
});

describe("a save that has been tampered with", () => {
  it("drops a malformed friend rather than putting undefined on the screen", () => {
    const s = store();
    s.update((d) => {
      d.friends = [
        { id: "p:ok", name: "Fine", colony: 900, species: "fire", since: 5 },
        { id: "p:bad" } as never,
        null as never,
        { id: "p:ghost", name: "Nope", colony: 1, species: "notaspecies", since: 0 } as never,
      ];
    });
    expect(s.get().friends.map((f) => f.id)).toEqual(["p:ok"]);
  });
});

/* ------------------------------------------------------------------------ SUPPORT */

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

it("retains a friend's player avatar across saves and rejects invalid avatar IDs", () => {
  const memory = new MemoryStore();
  const s = new ProfileStore(memory);
  const person = { ...somebody(), avatar: "av46" };
  s.update((p) => { p.friends = [{ ...person, since: 0 }]; });
  expect(new ProfileStore(memory).get().friends[0]?.avatar).toBe("av46");
  s.update((p) => { p.friends[0]!.avatar = "not-an-avatar"; });
  expect(new ProfileStore(memory).get().friends[0]?.avatar).toBeUndefined();
});
