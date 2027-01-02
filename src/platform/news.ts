/**
 * NEWS: what changed, written for the player rather than for a changelog.
 *
 * The posts are a table in the app rather than something fetched, because there is no
 * server yet (roadmap step 6). That is a real constraint and not a placeholder: a build
 * ships with the notes for what is in it, which is how a store listing works too. When
 * there is a server this file's `NEWS` becomes its response and the screen does not move.
 *
 * EVERY POST CARRIES A PICTURE AND IT IS DRAWN, NEVER A FILE. The same rule the manual and
 * the pickers follow (PROJECT_GUIDE.md — the pickers show the game): a screenshot goes stale the
 * moment the thing it shows is changed, and this project has no image pipeline. A post
 * about the board draws a real `GameState` with the board's own code; a post about a
 * screen draws its mark on a plate of that screen's colour.
 */
import type { MapId, SpeciesId } from "../engine";

/** What a post is illustrated with. Both are drawn at render time. */
export type NewsArt =
  | { kind: "board"; map: MapId; species: SpeciesId }
  | { kind: "mark"; icon: string; col: string };

export type NewsTag = "update" | "balance" | "coming";

export interface NewsPost {
  /** Stable, and the key the "read" mark is stored under. Never renumber one. */
  id: string;
  tag: NewsTag;
  title: string;
  /** The lead line under the title, and the only part shown in a collapsed card. */
  lead: string;
  /** Paragraphs. Plain text — the screen builds nodes, never innerHTML. */
  body: readonly string[];
  /** When it was posted, epoch ms. Sorted newest first by `newsFeed()`. */
  at: number;
  art: NewsArt;
  /**
   * IS THIS WORTH STOPPING SOMEBODY FOR?
   *
   * A player who has been away is shown the major posts once, over the home screen
   * (`ui/whatsnew.ts`) — everything else waits quietly behind the badge on the drawer. The
   * flag is set by whoever writes the post rather than derived from the tag, because
   * "update" covers both a whole new feature and a button that moved, and only one of those
   * has earned a card in front of the game. Most posts are not major; a card that appears
   * every build is a card nobody reads.
   */
  major?: boolean;
}

const DAY = 86_400_000;
/** Everything is dated back from one stamp so the feed keeps its order forever. */
const LATEST = Date.UTC(2026, 7, 30);

export const NEWS: readonly NewsPost[] = [
  {
    id: "venom-sooner",
    tag: "balance",
    title: "More rain from the Bullet Ant",
    lead: "Venom Rain is back a turn sooner.",
    at: Date.UTC(2027, 0, 2, 15),
    art: { kind: "board", map: "small", species: "bullet" },
    body: [
      "Venom Rain recharges in five turns instead of six. What it does when it lands is the same.",
    ],
  },
  {
    id: "ghost-raids",
    tag: "balance",
    title: "Ghost Ants raid",
    lead: "Tunnelling is back sooner, its workers may march on, and no ability can touch the gallery.",
    at: Date.UTC(2027, 0, 2, 12),
    art: { kind: "board", map: "small", species: "ghost" },
    body: [
      "Tunnelling recharges in four turns instead of five. The workers who dug the gallery can march on out of it, leaving one behind as on any other tile.",
      "Fire, venom and every other ability now pass a gallery by. To be rid of one, march on it.",
      "Come up behind the enemy and cut the trail their far ground hangs on. And when you meet a Ghost Ant, mind what you leave behind you.",
    ],
  },
  {
    id: "ranked-prizes",
    tag: "update",
    title: "Ranked pays",
    lead: "Chests for every league, one for every week, and a mask to keep.",
    at: Date.UTC(2027, 0, 1, 10),
    art: { kind: "mark", icon: "trophy", col: "#ffd91a" },
    major: true,
    body: [
      "Every step of the Ranked ladder has a reward now, and every new league has a chest. Each can be won once a season. Whatever you have climbed already is waiting for you.",
      "In Divine every 1,000 points is another Angel Chest. And ten ranked wins in a week is a chest in any league.",
      "When the season ends you keep the mask of the highest league you reached, as an avatar with the season's number on it. It is never sold.",
    ],
  },
  {
    id: "chests",
    tag: "update",
    title: "Surprise chests",
    lead: "A new Shop, five chests, and honey to open them with.",
    at: Date.UTC(2026, 11, 29, 15),
    art: { kind: "mark", icon: "gift", col: "#ffd23f" },
    major: true,
    body: [
      "Every chest holds mycelium, crystals, larva and traits. The bigger the chest, the better the traits, and the chances are shown before you open one.",
      "Chests are opened with honey. Clear all ten daily challenges for some every day. There is a little on the Colony Road too, and more in the Shop.",
      "If you are already past some of it on the road, it is waiting for you.",
    ],
  },
  {
    id: "ranked",
    tag: "update",
    title: "Ranked",
    lead: "Nine leagues, three months, and a mask for each of them.",
    at: Date.UTC(2026, 11, 28, 18),
    art: { kind: "mark", icon: "trophy", col: "#c9a5ff" },
    major: true,
    body: [
      "Press Play and swipe to Ranked, or press the mask on Home. It is the same 9×9 and it pays the same, but you win points instead of troops, and your colony is never at risk.",
      "A win is worth about 80 points. A defeat costs little in Bronze and more the higher you climb. You can drop a division, but never out of a league you have reached.",
      "Climb from Bronze to Divine. After three months a new season begins and everybody starts three leagues further back.",
    ],
  },
  {
    id: "rooms",
    tag: "update",
    title: "Play with friends",
    lead: "Meet in a room, get ready, and keep the score between you.",
    at: Date.UTC(2026, 11, 27, 16),
    art: { kind: "mark", icon: "friends", col: "#58c4ff" },
    body: [
      "Open the menu on Home and press Friends to see who is online. Press the swords beside somebody and a room opens for the two of you: pick your ant and formation, press Ready, and it starts when you both have.",
      "Tap a friend to see how many times each of you has won. Matches between friends are only for that score: nobody gains or loses troops.",
      "Somebody wants to play? There is a number on the menu button.",
    ],
  },
  {
    id: "leaderboard",
    tag: "update",
    title: "Leaderboards",
    lead: "The biggest colonies, and the best runs of Infinite.",
    at: Date.UTC(2026, 11, 27, 13),
    art: { kind: "mark", icon: "trophy", col: "#ffd23f" },
    body: [
      "Open the menu on Home and press Leaderboard to see where your colony stands. Every win brings the next place closer.",
      "Tap Infinite for the other board: your best score there is your place on it.",
      "Tap This week to see who is having the best one. It starts again every Monday.",
    ],
  },
  {
    id: "practice",
    tag: "update",
    title: "Practice",
    lead: "The 9×9 against the computer, at your own pace.",
    at: Date.UTC(2026, 11, 27, 1),
    art: { kind: "mark", icon: "bulb", col: "#ffd23f" },
    body: [
      "Press Play and swipe to Practice. It is a full match against the computer. Tap the level at the top to change it to Easy, Normal or Hard, whenever you like.",
      "Pause whenever you like, on either side's turn. Not sure what to do? Press the bulb and it shows you the move the strongest opponent would make.",
      "Nothing is won or lost, so it is the place to try something new.",
    ],
  },
  {
    id: "infinite",
    tag: "update",
    title: "Infinite",
    lead: "A board that never ends, with lava behind you.",
    at: Date.UTC(2026, 11, 26, 18),
    art: { kind: "mark", icon: "arrow-up", col: "#ff7a1c" },
    major: true,
    body: [
      "Press Play and choose Infinite. Pick your ant and climb, moving just as you do on the 9×9: attack any tile beside you, or travel up to four over free ground. Every turn the lava takes the bottom row, and you have ten seconds to move.",
      "Troops are your health and your strength. Fights cost them, crystals and nests give them back, and a queen gives the most of all.",
      "Your ant's level, your Anthill and your traits all count, and every ability has its own version up there. It is just for fun: nothing is won or lost but your best score.",
    ],
  },
  {
    id: "abilities",
    tag: "update",
    title: "Abilities you can feel",
    lead: "All eight have a new look and a sound of their own.",
    at: Date.UTC(2026, 11, 26, 15),
    art: { kind: "mark", icon: "spark", col: "#ff8a3d" },
    body: [
      "Fire runs along your borders, venom rains, jaws close over the board. Each ability now "
      + "plays out across the whole screen.",
      "Both colonies' abilities wait at the edges of the board. The one that is used slides in, "
      + "stays while its ability lasts, and a tap on either tells you what it does.",
      "Wildfire and Venom Rain now hurt the moment they land, and troops you lose are counted "
      + "down in red.",
      "And opponents come equipped like you: research, rooms and traits of their own.",
    ],
  },
  {
    id: "wildweekend",
    major: true,
    tag: "update",
    title: "Wild Weekend",
    lead: "Every Friday to Sunday, one rule of the game is turned up.",
    at: Date.UTC(2026, 11, 26, 12),
    art: { kind: "mark", icon: "crown", col: "#ffd23f" },
    body: [
      "A new rule every week: growth that doubles, abilities that come back twice as fast, "
      + "armies five times the size, a Hive whose surge goes on and on. It is the same for "
      + "both colonies.",
      "Win up to five matches of it for a prize each. The fifth pays three larva and a crown "
      + "that stays on your profile.",
      "The crown on the home screen takes you there while it is on.",
    ],
  },
  {
    id: "evenants",
    tag: "balance",
    title: "Every colony is worth playing",
    lead: "All eight have been evened out, and three abilities do more.",
    at: Date.UTC(2026, 11, 26),
    art: { kind: "board", map: "small", species: "ghost" },
    body: [
      "Bullet, Demon and Army won far more than their share, and Ghost, Pharaoh and "
      + "Leafcutter far less. In hundreds of test matches all eight now win about half.",
      "A Ghost gallery grows extra troops, a Pharaoh can bud onto its own trails, and a "
      + "Leafcutter garden feeds the tiles behind it. Venom Rain bites less than it did.",
      "The Hive is awake from the first turn, and hardens the longer she is left.",
    ],
  },
  {
    // MAJOR: two boards are gone and the way into a match changed shape. A returning
    // player who is not told will go looking for the map picker.
    id: "oneboard",
    major: true,
    tag: "update",
    title: "One board, one setup screen",
    lead: "Skirmish and Gauntlet are gone; the setup is now a single screen.",
    at: LATEST + 12 * DAY,
    art: { kind: "board", map: "small", species: "leafcutter" },
    body: [
      "The 7×7 and 13×13 boards have been removed. Every match is played on Corridor, the "
      + "9×9 board — one place to learn, and the one the Hive, the resources and the "
      + "supply lines were all tuned around.",
      "Choosing a board was the first thing the game asked of anybody who had never played "
      + "it, before they knew what a Hive was or what a longer match would cost them. What "
      + "you choose now is how you play: your formation, and your colony.",
      "Both are on ONE screen. The board is drawn in the middle with your five tiles on "
      + "it; the arrows either side of the name step through the twelve formations. Tap "
      + "Next and the same arrows step through your colonies instead — the tiles recolour "
      + "as you go — and the button becomes Play.",
    ],
  },
  {
    // NOT major: a sound is something a player meets by playing, not something to stop
    // them at the door with.
    id: "fanfare",
    tag: "update",
    title: "Winning has a sound",
    lead: "A brass call when the board is yours.",
    at: LATEST + 10 * DAY,
    art: { kind: "mark", icon: "music", col: "#e7b53a" },
    body: [
      "A victory now ends on a fanfare — a short brass call over the wash of your colour "
      + "taking the board. It was three flat notes before.",
      "The match music stops the moment a match is decided, so the call has the room to "
      + "itself. The menu music comes back when you head home, and the war drums start "
      + "again with your next match.",
    ],
  },
  {
    // NOT major, deliberately, and it is the newest post in the table. A card in front of
    // the game is for something a player would want to be told; a fix they never met is
    // not, and it waits behind the badge like the rest of the feed.
    id: "fixes",
    tag: "update",
    title: "Fixes",
    lead: "Challenge matches, and a few smaller things.",
    at: LATEST + 6 * DAY,
    art: { kind: "mark", icon: "flask", col: "#4a9eff" },
    body: [
      "Starting a challenge from the Challenges tab left the list drawn on top of the "
      + "action bar, so End turn, the ability and Surrender could not be pressed. Fixed.",
      "The game now covers itself while it loads instead of showing a blank screen, and "
      + "the privacy policy is readable from Support.",
    ],
  },
  {
    id: "resume",
    tag: "update",
    major: true,
    title: "A match now waits for you",
    lead: "A phone call no longer costs you the game.",
    at: LATEST + 5 * DAY,
    art: { kind: "board", map: "small", species: "army" },
    body: [
      "Until now, closing the game in the middle of a match lost it — every turn played, "
      + "and everything it would have paid your colony. It is written down after every move "
      + "now, so you can put the phone down at any point.",
      "When you come back it is waiting on the home screen, with the map and the turn you "
      + "left it on. Pick it up and you carry on from exactly the board you left, with your "
      + "match time carried over.",
      "On Android the back button now goes up one screen instead of closing the game — and "
      + "backing out of a match takes you home rather than ending it. The match is still "
      + "there when you want it.",
      "If anything goes wrong, the game now says so and offers to reload rather than "
      + "quietly stopping. Your colony is saved either way.",
    ],
  },
  {
    id: "granary",
    major: true,
    tag: "update",
    title: "The granary",
    lead: "Your colony now grows while you are not playing.",
    at: LATEST,
    art: { kind: "mark", icon: "granary", col: "#e7b53a" },
    body: [
      "Harvester ants carry seed back around the clock and store it underground. The "
      + "brood eats whether or not the colony is at war — so from this build your colony "
      + "grows between matches as well as during them.",
      "The granary is the first room down in the Anthill. It starts dug at level one and "
      + "goes to seven, and each level fills the store faster. The rate is a share of what "
      + "your colony is already worth, so it keeps up with you all the way up the road.",
      "The store holds twelve hours and then stops filling, so there is always a reason to "
      + "come back. Collect it from the pill under your troop count on the home screen.",
      "Levels two to seven unlock as you climb the Colony Road — chapters 6, 12, 20, 30, "
      + "40 and 50 — and cost mycelium to dig.",
    ],
  },
  {
    id: "ladder",
    major: true,
    tag: "update",
    title: "The ladder tells you where you stand",
    lead: "Divisions, ranks, and the distance to the next band.",
    at: LATEST - 2 * DAY,
    art: { kind: "mark", icon: "trophy", col: "#27d3bd" },
    body: [
      "Biggest Colonies now opens with your division and your place in it held at the top "
      + "of the screen instead of scrolling away under the table.",
      "Your banner carries your rank in words, a bar showing how far through the division "
      + "you are, and exactly how many troops the next one is. Tap through the other "
      + "divisions and each says whether you have outgrown it or how far off it is.",
      "Every colony on the ladder has a face now, drawn in its own species — and your row "
      + "carries the name you set in Settings.",
    ],
  },
  {
    id: "maps",
    major: true,
    tag: "update",
    title: "Pick your ground",
    lead: "Real maps in the picker, and an opponent to find.",
    at: LATEST - 5 * DAY,
    art: { kind: "board", map: "small", species: "fire" },
    body: [
      "The map picker used to show three coloured diagrams. It shows the real board now — "
      + "the gems, the rocks, the water, the Hive and both colonies exactly where they will "
      + "be when the match starts. Swipe between them.",
      "The formation picker got the same treatment: every shape is your actual opening "
      + "position, drawn by the game.",
      "And before a match starts, the game now looks for an opponent. Nobody is on the "
      + "other side of the world yet, so after five seconds a colony from your own chapter "
      + "of the road takes the seat.",
    ],
  },
];

/** Newest first, which is the only order a feed is ever read in. */
export const newsFeed = (): NewsPost[] => [...NEWS].sort((a, b) => b.at - a.at);

/** How many posts landed after the last time the player opened the screen. */
export const unreadNews = (seenAt: number): number =>
  NEWS.filter((p) => p.at > seenAt).length;

/**
 * The MAJOR posts a player has not seen — what is worth putting in front of them once.
 *
 * Newest first, and capped: a player who has been away for three builds should be told
 * what changed, not handed a reading list. What is left over is still behind the badge on
 * the drawer, which is where a feed belongs.
 */
export const majorSince = (seenAt: number, cap = 3): NewsPost[] =>
  newsFeed().filter((p) => p.major === true && p.at > seenAt).slice(0, cap);

/** The newest post's stamp — what the screen writes back once it has been read. */
export const newsLatestAt = (): number => NEWS.reduce((n, p) => Math.max(n, p.at), 0);

/**
 * "Today", "3 days ago", "2 weeks ago".
 *
 * A date is the wrong unit for a feed: what a reader wants to know is whether a post is
 * new, and "27 Aug" only answers that if they know today's date.
 */
export function agoOf(at: number, now: number = Date.now()): string {
  const days = Math.floor((now - at) / DAY);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 14) return `${days} days ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 9) return `${weeks} weeks ago`;
  const months = Math.max(1, Math.round(days / 30));
  return months === 1 ? "A month ago" : `${months} months ago`;
}
