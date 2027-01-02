/**
 * App shell: home → map → species → formation → match → result.
 *
 * Meta screens own *choices*; the engine owns rules. Nothing here reaches into a running
 * match — a match is created from the choices, handed to MatchScreen, and reported back
 * through `onExit`.
 */
import { START_SHAPES, STYLES, armyOf, arrangeTutorial, climbScore, createGame, lookById, startsFirst } from "../engine";
import type { MatchSetup, Player, SpeciesId, WeekendRule } from "../engine";
import type { ShapeId } from "../engine";
import {
  DemoGateway, LocalMatchmaker, LocalSupportGateway, Online, OnlineClient, ProfileStore,
  SEARCH_MS, SKINS, isNamed, kitOf, placeName, placeOf, rivalPoints, strengthOf, wantsPerson, SuspendStore, WEEKENDS, weekendAt, weekendOwed, isNative, liveKey, loadoutFrom, TOUR_VERSION, reelOf, campaignOpponent, chapterOf, faceOf, makeFeedback,
  scoreQuestEvents,
} from "../platform";
import type {
  CampaignOpponent, Entry, Feedback, Person, LiveMatch, MatchLog, MatchOver, Opponent,
  PurchaseGateway, SupportGateway, TraitScope,
} from "../platform";
import { setFactionColor, sharePalette } from "../render";
import { buildAnthill } from "./anthill";
import { buildAvatarPicker } from "./avatarpicker";
import { buildInventory } from "./traits";
import { dismissTraitPopups } from "./trait-popovers";
import { settleMatch } from "./settle";
import { buildAntarium } from "./antarium";
import { buildSpeciesPage } from "./species";
import { buildProfile } from "./profile";
import { icon } from "./icons";
import { tell } from "./sheet";
import { NAV_SCREENS, bottomNav, el, granaryPill, hudMark, screenEl, setTag, topBar, upTag } from "./chrome";
import type { NavId } from "./chrome";
import { MatchScreen } from "./match";
import { buildDaily, dailyWaiting } from "./daily";
import { buildShop, shopTo } from "./shop";
import type { ShopPlace } from "./shop";
import { buildQuests } from "./quests";
import { buildMenu } from "./screens-simple";
import { buildHatch } from "./hatch";
import { buildNews } from "./news";
import { LiveService, Mailbox, watchLiveResume, webUrl } from "../platform/live";
import { buildInbox, buildUpdatePrompt } from "./live";
import { buildWhatsNew } from "./whatsnew";
import { buildLeaderboard } from "./leaderboard";
import { buildFriends, scoreline } from "./friends";
import { buildRoom } from "./room";
import { buildSupport } from "./support";
import { buildSettings } from "./settings";
import { updateHomeArtwork } from "./home-art";
import { Arrival, chapterShown } from "./arrival";
import { HomeLife } from "./home-life";
import { groundFor } from "./regions";
import { buildRules } from "./rules";
import { PRACTICE_LEVELS, practiceLevel } from "./practice";
import type { PracticeLevel } from "./practice";
import { buildSetup, rollAISpecies, rollShape } from "./setup";
import { InfiniteScreen, buildClimbResult, climbAbilityOf } from "./infinite";
import { buildModes, warmModes } from "./modes";
import { buildRanked, rankBadge, warmRanked } from "./ranked";
import { ReplayScreen, buildHistory } from "./history";
import { canReplay } from "../platform";
import { LocalAccounts } from "../platform";
import type { Account, AccountService } from "../platform";
import { buildSignIn } from "./signin";
import { askToPersist, defaultStore, majorSince, onAwake, onHardwareBack, saveRisk } from "../platform";
import type { Resumed, SuspendDifficulty } from "../platform";
import type { SaveRisk } from "../platform";
import { buildKeepSafe } from "./keepsafe";
import type { Choices, SetupOptions } from "./setup";
import { buildFriendlyResult, buildPracticeResult, buildResultCard } from "./result";
import { MatchmakingScreen } from "./matchmaking";
import type { MatchmakingOptions } from "./matchmaking";
import type { Recap } from "./result";
import { buildColonyRoad } from "./road";
import { Deck } from "./deck";
import { drawWith, redraw } from "./patch";
import { whenDrawn } from "./pictures";
import { cancelCollect } from "./collect";
import { buildWeekend, timeLeft } from "./weekend";
import { HomeGainAnimation } from "./home-gain";
import { dismissRewardReveal } from "./reward-reveal";
import "./reward-reveal.css";
import { Tour } from "./tour";
import { lockPortrait } from "../platform/orientation";
import type { SpotRect, TourStep } from "./tour";
import "./game.css";
import "./type.css";   // its sizes of type, moved onto the app's seven
import "./skin.css";   // the look, layered over the structure
import "./buttons.css"; // shared action faces, frames and interaction states
import "./panels.css";  // matching frames for filled panels; component fills stay intact
import "./road-ready.css"; // what can be taken on the Colony Road
import "./traits.css"; // anchored trait picker and detail dialog
import "./layout.css"; // consistent page headers across deck and detail screens
import "./groups.css";
import "./anthill.css";
import "./hatch.css";  // one frame and shared dividers for related information rows

/**
 * Route ids are the legacy build's screen ids. The stylesheet is that build's, and some of
 * its rules select by id, so these names are load-bearing.
 */
type ScreenId =
  | "home" | "formation" | "history"
  | "anthill" | "antarium" | "antup" | "achievements" | "quests" | "profile"
  | "challenges" | "rules" | "settings" | "news" | "friends" | "support"
  | "luckyhatch" | "shop" | "inventory" | "keepsafe"
  | "avatars" | "leaderboard" | "room" | "inbox" | "weekend" | "modes" | "climbers" | "practice" | "ranked";

/**
 * Is this press on something that ACTS?
 *
 * The interface sound belongs to controls, not to the screen: a drag across the board, a
 * swipe between deck screens or a scroll down a list must not click. Anything a browser
 * would treat as a button counts, plus the few controls this app draws itself.
 */
function pressable(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return !!target.closest(
    'button, a, input, [role="button"], [role="switch"], .navitem, .menuitem, .roadcell',
  );
}

/**
 * The five screens on the deck, in the order the bottom bar lists them. Home sits in the
 * middle, so it is one swipe from everything.
 */
const DECK = ["shop", "anthill", "home", "antarium", "challenges"] as const;
type DeckId = (typeof DECK)[number];
const isDeck = (id: string): id is DeckId => (DECK as readonly string[]).includes(id);

/**
 * How many matches before the app mentions keeping the save.
 *
 * Three: enough that a player has a colony they would be annoyed to lose, and few enough
 * that they still have it when they are told.
 */
const GUARD_AFTER_GAMES = 3;

export class App {
  private screens = new Map<ScreenId, HTMLElement>();
  private readonly homeGain = new HomeGainAnimation();
  private readonly arrival = new Arrival();
  private readonly homeLife = new HomeLife();
  private destroyed = false;
  private match: MatchScreen | null = null;
  /** A run of Infinite. Never up at the same time as a match. */
  private climb: InfiniteScreen | null = null;
  /** The weekend rule the next match is for, from pressing Play on the event until leaving it. */
  private weekendRule: WeekendRule | null = null;
  /** The matches being set up and searched for are for ranked points. */
  private ranked = false;
  private overlay: HTMLElement | null = null;
  private nav: HTMLElement | null = null;
  /** Which colony the #antup page is showing. */
  private speciesPage: SpeciesId = "leafcutter";
  private menu: HTMLElement | null = null;
  /** The five-tab deck. Built on first use, then it outlives every screen. */
  private deck: Deck<DeckId> | null = null;
  /**
   * Where purchases go. The demo gateway grants without charging, which is all the web
   * build can do; the Capacitor build swaps in RevenueCat behind the same interface.
   */
  private purchases: PurchaseGateway = new DemoGateway();
  private matchmaking: MatchmakingScreen | null = null;
  /*
   * THE WALKTHROUGH IS A THING A PLAYER ASKS FOR, not what the first PLAY quietly does.
   *
   * It used to be decided by `tourSeen`: a brand-new colony — or one that has just been
   * reset — pressing PLAY got the arranged tutorial board and an easy opponent instead of
   * a match. Reported as exactly that: "when I enter into a game to play I get a setup
   * from tutorial. I want you to set it up for an actual game, every time I click play I
   * need it to try to find actual game."
   *
   * So PLAY always searches, and the lesson is behind its own button on How to play.
   */
  private walkthrough = false;
  /** Everybody else (platform/online). Offline until `enableOnline`, and in a build with no server. */
  private online = this.lineTo(new OnlineClient({ me: () => this.me() }));
  /** What the leaderboard was opened from, which is where its way back goes. */
  private boardFrom: "home" | "ranked" = "home";
  /** A match a person was found for, until the board opens on it. */
  private seated: LiveMatch | null = null;
  /** The end of a match nobody was watching, held back while another is being played. */
  private late: MatchOver | null = null;
  private readonly support: SupportGateway = new LocalSupportGateway();
  /**
   * Sound and haptics (platform/feedback.ts).
   *
   * One for the whole app, because an audio device is a device: a match screen that made
   * its own would leak one per match. It is created muted-or-not from the save and
   * UNLOCKED on the first press anywhere — a browser refuses to start audio without a
   * gesture, and the first press is the earliest honest one.
   */
  private readonly feedback: Feedback;
  private dropCollectSound: () => void = () => {};
  /** Redraw the home top bar in place. Set when home is built; a no-op before that. */
  private rebuildHomeBar: () => void = () => {};
  /**
   * THE MATCH THIS COLONY LEFT UNFINISHED (platform/suspend.ts).
   *
   * Derived from the profile every time rather than held, because signing into another
   * account changes which save "this colony" means — and a held one would go on writing
   * the new colony's match into the old colony's slot.
   */
  private get suspended(): SuspendStore {
    const { store, key } = this.profile.slot;
    return new SuspendStore(store, key);
  }

  /** The same for a match against a person, whose fate is the server's to say. */
  private get heldLive(): SuspendStore {
    const { store, key } = this.profile.slot;
    return new SuspendStore(store, liveKey(key));
  }

  /** Who the match room is being opened for, or is open with. */
  private roommate: Person | null = null;

  /** The replay on screen, if one is. Torn down by the router like a match is. */
  private replay: ReplayScreen | null = null;

  private choices: Choices;
  private profile: ProfileStore;
  /**
   * The guided tour, shared with the match screen so there is only ever one overlay: the
   * meta walk hands straight over to the in-match one.
   */
  private tour: Tour;

  /**
   * Which colony is signed in, and the roster behind it (platform/accounts.ts).
   *
   * An interface, like every other seam in this layer: today the accounts are save slots
   * on this device, and a server-backed one is a new class handed in here.
   */
  private accounts: AccountService;

  /** True when the caller supplied the save, which is what skips the sign-in screen. */
  private given: boolean;

  /**
   * What this device is doing to the save (platform/persistence.ts).
   *
   * Settled once at boot and kept, because asking the browser to keep the storage is
   * ASYNCHRONOUS and the home screen cannot await a promise to decide whether to draw a
   * row — it would draw it a frame late, on the one screen the player is looking at.
   * "none" until the answer arrives, so nothing warns about a risk that turns out not to
   * exist.
   */
  private risk: SaveRisk = "none";

  /** Unwires the hardware back button. Only the native shell has one. */
  private dropBack: () => void = () => {};
  private dropAwake: () => void = () => {};
  private live: LiveService | null = null;
  private dropLive: () => void = () => {};
  private dropLiveResume: () => void = () => {};
  private liveUnsubscribe: () => void = () => {};
  private activeScreen: ScreenId = "home";
  private inboxOpen: string | null = null;
  private get mailbox(): Mailbox {
    const { store, key } = this.profile.slot;
    return new Mailbox(store, key);
  }

  /** Enabled by the real bootstrap; screen tests never make background network calls. */
  enableLiveServices(service?: LiveService): void {
    this.liveUnsubscribe();
    this.dropLiveResume();
    this.live?.dispose();
    this.live = service ?? new LiveService({ store: () => this.profile.slot.store });
    this.liveUnsubscribe = this.live.subscribe(() => {
      this.syncMailBadge();
      if (this.activeScreen === "inbox") this.show("inbox");
      this.presentUpdate();
    });
    this.dropLiveResume = watchLiveResume(() => { void this.live?.check(); });
    this.dropLive = () => {
      this.liveUnsubscribe();
      this.dropLiveResume();
      this.live?.dispose();
      this.live = null;
    };
    void this.live.check();
  }

  /* --------------------------------------------------------------------- ONLINE */

  /** Enabled by the real bootstrap, like the live services: a screen test talks to nobody. */
  enableOnline(client = new OnlineClient({ me: () => this.me() })): void {
    this.online.client.stop();
    this.online = this.lineTo(client);
    client.start();
  }

  /** Who the server is told this is. Nobody, while the sign-in screen is up. */
  private me(): { token: string; species: SpeciesId; loadout: Entry["loadout"] } | null {
    if (!this.given && !this.accounts.current()) return null;
    const { species } = this.choices;
    return { token: this.profile.onlineKey(), species, loadout: loadoutFrom(this.profile.get(), species) };
  }

  /** What this player brings to a match: the colony and formation they have just picked. */
  private entry(): Entry {
    const { species, shape } = this.choices;
    return { species, shape, loadout: loadoutFrom(this.profile.get(), species) };
  }

  private lineTo(client: OnlineClient): Online {
    const online: Online = new Online(client, {
      onMatch: (live) => this.returnTo(live),
      onOver: (over) => this.settleAway(over),
      onGone: (match) => { if (this.heldLive.peek()?.live === match) this.heldLive.clear(); },
    });
    let asked = false;
    online.subscribe(() => {
      if (online.up) this.answerTo(client.name);
      if (!online.up) asked = false;
      // The server speaks first about a match this phone was closed on. If it said nothing,
      // either it has forgotten or the result was already collected.
      const held = this.heldLive.peek()?.live;
      if (online.up && !asked && held && !online.current && !this.late) { asked = true; online.askAfter(held); }
      if (client.refused === "outdated") void this.live?.check();
      // A room is only held by somebody standing in it, or playing the match it set up.
      if (online.party && this.activeScreen !== "room") online.leaveParty();
      this.badgeFriends();
    });
    return online;
  }

  /** The server knows this colony by another name: somebody else already had the one it came with. */
  private answerTo(name: string | null): void {
    const was = this.profile.get().name;
    if (!name || name === was) return;
    this.profile.update((p) => { p.name = name; });
    if (isNamed(was)) this.tell(`You are ${name} now`, `${was} is taken. You can change your name in Settings.`);
  }

  /** Something the player has to know. It is kept while there is a match or a lesson it would be in the way of. */
  private tell(title: string, body?: string): void {
    const busy = this.match || this.climb || this.matchmaking || this.replay || this.overlay || this.tour.running;
    this.untold = busy ? [title, body] : null;
    if (!busy) tell(this.host, title, body);
  }
  private untold: [title: string, body?: string] | null = null;

  /** The app was closed on a match that is still being played: straight back to the board. */
  private returnTo(live: LiveMatch): void {
    if (live.friendly && this.heldLive.peek()?.live !== live.id) {
      this.startMatch({ ...live.foe, human: true }, undefined, live);
      return;
    }
    // Nothing here remembers it, so it was found for a search that had been given up on.
    if (this.heldLive.peek()?.live !== live.id) { this.online.abandon(live); return; }
    this.clearOverlay();
    this.clearMatchmaking();
    this.startMatch(undefined, undefined, live);
  }

  /**
   * A match ended without this player: the app was closed, or the line was down. The board
   * is put back as they left it and the result shown on it, like a forfeit against the AI.
   */
  private settleAway(over: MatchOver): void {
    const held = this.heldLive.peek();
    if (held?.live !== over.id) { this.online.seen(over.id); return; }
    if (this.match || this.climb || this.matchmaking) { this.late = over; return; }
    this.late = null;
    const match = this.heldLive.resume();
    if (!match) { this.online.seen(over.id); return; }
    const seat = match.setup.host === "ai" ? 2 : 1;
    this.startMatch(undefined, match);
    this.showing?.conclude(over.winner === seat ? "you" : "ai", over.why);
  }

  /** The board `startMatch` has just put up, which the compiler cannot see it doing. */
  private get showing(): MatchScreen | null { return this.match; }

  /** A friend wants something: a match, or to be one. It is on the way to them and nowhere else. */
  private badgeFriends(): void {
    const { waiting } = this.online;
    const count = (cls: string) => (): HTMLElement => {
      const tag = el("span", `newtag dailyfab-bang ${cls}`);
      tag.setAttribute("aria-hidden", "true");
      return tag;
    };
    const menu = this.host.querySelector<HTMLElement>(".settingsfab");
    if (menu) {
      setTag(menu, ".frwaiting", waiting > 0, count("frwaiting"));
      menu.setAttribute("aria-label", waiting ? `Menu. Friends, ${waiting} waiting` : "Menu");
    }
    // From anywhere else in the deck, Home is the way there.
    const home = this.nav?.querySelector<HTMLElement>('.navitem[data-nav="home"]');
    if (home) setTag(home, ".frwaiting", waiting > 0 && this.activeScreen !== "home", count("frwaiting"));
    for (const tag of Array.from(this.host.querySelectorAll(".frwaiting:not(.tagout)"))) tag.textContent = String(waiting);
  }

  /** Home is what is being looked at, with nothing over it. */
  private homeSeen(): boolean {
    return !this.destroyed && this.activeScreen === "home" && this.deckShowing
      && this.deck?.at === "home" && !this.match && !this.climb && !this.replay && !this.matchmaking
      && !this.overlay && !this.host.querySelector(".reward-reveal") && !this.tour.running && !document.hidden
      && (!this.menu || this.menu.classList.contains("hidden"));
  }

  /** Home alone presents winnings, even when the result was left via another screen. */
  private presentHomeGain(): void {
    const visible = (): boolean => this.homeSeen();
    const root = this.host.querySelector<HTMLElement>("#home");
    // The troops land first, and then the ground they have won changes under them.
    if (root && visible()) {
      this.homeGain.start(root, this.profile, visible, () => {
        void this.arrival.start(this.host, root, this.profile, {
          visible, play: (cue) => this.feedback.play(cue), repaint: () => this.paintHome(root),
        });
      });
    }
  }

  private paintHome(root: HTMLElement): void {
    updateHomeArtwork(root, chapterShown(this.profile), this.profile.get().colony, this.profile.granary().full);
  }

  /** Home is no longer what is on screen: put down whatever it was in the middle of showing. */
  private leaveHome(): void {
    this.homeGain.cancel();
    this.arrival.cancel();
  }

  private syncMailBadge(): void {
    const button = this.host.querySelector(".settingsfab");
    button?.querySelector(".live-mail-count")?.remove();
    const unread = this.mailbox.unread(this.live?.messages ?? []);
    if (button && unread > 0) {
      const badge = el("span", "menudot live-mail-count", String(unread));
      badge.setAttribute("aria-hidden", "true");
      button.appendChild(badge);
    }
  }

  /** A newer build is out, and this player is past the walkthrough that must not break. */
  private get mustUpdate(): boolean {
    return !!this.live?.update && !this.tour.running
      && this.profile.get().tourSeen >= TOUR_VERSION;
  }

  /**
   * AN UPDATE IS NOT OPTIONAL: "you can't skip it or close the popup, in order to play a
   * player has to update."
   *
   * It covers every screen, and nothing takes it down but the update itself. A match
   * already on the board is finished first, since tearing it down would cost the player a
   * defeat they did not play; the next one cannot start (`findOpponent`). With no
   * connection there is no offer, so an offline player is never locked out.
   */
  private presentUpdate(): void {
    const offer = this.live?.update;
    const page = [...this.screens.values()].some((el) => !el.classList.contains("hidden"));
    if (!offer || !this.mustUpdate || document.hidden || !(this.deckShowing || page)
      || this.match || this.climb || this.replay || this.matchmaking || this.overlay
      || (this.menu && !this.menu.classList.contains("hidden"))) return;
    // The address is stamped as it is pressed, however long the prompt has been up.
    const prompt = buildUpdatePrompt(offer, () => this.goToUpdate(
      offer.kind === "web" ? webUrl(offer.build, Date.now()) : offer.url));
    this.host.appendChild(prompt);
    this.overlay = prompt;
  }

  /** A new page on the web; in the app, the download, which Android opens itself. */
  private goToUpdate(url: string): void {
    if (!isNative()) { location.replace(url); return; }
    const link = document.createElement("a");
    link.href = url;
    link.target = "_self";
    link.rel = "noopener noreferrer";
    this.host.appendChild(link);
    link.click();
    link.remove();
  }

  constructor(
    private host: HTMLElement,
    profile?: ProfileStore,
    accounts: AccountService = new LocalAccounts(),
    /**
     * Sound and haptics. Handed in only by a test that needs to WATCH it — `makeFeedback`
     * already answers with a silent device where there is no audio, so the shipped app
     * never passes one.
     */
    feedback: Feedback = makeFeedback(),
  ) {
    this.feedback = feedback;
    this.host.replaceChildren();
    this.accounts = accounts;
    // A STORE HANDED IN IS THE COLONY, and there is nothing to sign into — that is the
    // path every test and every tool takes. Left to itself the app opens the account that
    // is signed in, and puts the sign-in screen up when none is; on a device that already
    // has a save that never happens, because the roster adopts it (platform/accounts.ts).
    this.given = !!profile;
    this.profile = profile ?? this.signedInStore();
    this.tour = new Tour(host);
    // Reopen on the player's last setup, so a rematch is two taps.
    const saved = this.profile.get();
    this.choices = {
      map: "small",
      species: saved.lastSpecies,
      shape: (saved.lastShape in START_SHAPES ? saved.lastShape : "wedge") as ShapeId,
    };
    // The faction colour is deliberately NOT set here. Like the legacy build, the home and
    // map screens paint in the stylesheet's default palette; the species picker is what
    // recolours the UI, and it does so on entry.
  }

  start(): void {
    this.applyFeedbackPrefs();
    // Once the first screen has had the network to itself.
    setTimeout(() => { warmModes(); warmRanked(this.profile.ranked().points); }, 1500);
    /*
     * ONE LISTENER FOR EVERY PRESS IN THE APP.
     *
     * It does two jobs, and both have to happen here rather than on each screen. A browser
     * refuses to start audio without a gesture, so the device is created on the first press
     * anywhere; and every button in the game makes the SAME sound, which is a property of
     * the app rather than of any screen — wiring a click cue into forty controls one at a
     * time is forty chances to miss one, and the two that were missed would be the two a
     * player noticed.
     *
     * Captured, so a handler that stops propagation cannot silence the interface, and on
     * `pointerdown` rather than `click`: the sound belongs to the press, not to the release.
     */
    this.host.addEventListener("pointerdown", (e) => {
      this.feedback.unlock();
      // Asked for on a gesture, like the audio device, and for the same reason: a browser
      // that grants this at all grants it to a user action (platform/orientation.ts).
      lockPortrait();
      if (pressable(e.target)) this.feedback.play("tap");
    }, { capture: true });
    // THE BED GOES ON AT BOOT, AND IT TRIES TO SOUND AT BOOT TOO. Reported directly:
    // "when I enter the game music doesn't start until I click on something." A browser
    // refuses audio before a gesture — but an INSTALLED app is exempt from that policy,
    // which is exactly how this game is played — so it is asked for here and the answer
    // decides. A refusal costs nothing: the first press calls `unlock` again and the bed
    // starts the way it always did (platform/feedback.ts).
    this.feedback.unlock();
    this.feedback.setMusic("menu");
    // ANDROID'S BACK BUTTON. In a WebView there is no history to go back through, so the
    // shell's own answer to a press is to CLOSE THE APP — anywhere, mid-match included.
    // A no-op in a browser (platform/back.ts).
    this.dropBack = onHardwareBack(() => this.goBack());
    // AND THE MUSIC STOPS WHEN THE GAME GOES OFF SCREEN. Switching to another app
    // leaves this one RUNNING, which is the point of switching rather than closing —
    // but a forest bed playing out of an app nobody is looking at is the game talking
    // over whatever they actually opened. The device is SUSPENDED, so the round comes
    // back mid-bar rather than restarting (platform/awake.ts, platform/feedback.ts).
    this.dropAwake = onAwake((awake) => {
      this.feedback.setAwake(awake);
      if (awake) this.presentHomeGain(); else this.leaveHome();
      if (awake) this.host.querySelector("#granaryPill")?.dispatchEvent(new Event("wake"));
      // AND A LIVE MATCH STARTS ITS DISCONNECT CLOCK (platform/suspend.ts). Going off
      // screen is the ONE event that means "the player has left this match" — it is what
      // a backgrounded WebView and a switched-away tab both report, and it is the last
      // thing the app hears before the OS is free to kill it. Coming back is where the
      // thirty seconds are settled; the process surviving the wait changes nothing about
      // the answer, which is why both ways in ask the same function.
      this.online.awake(awake);
      // The phone may never bring the app back, so a run is written down as it is put away.
      if (this.climb && !awake) this.profile.recordClimb(climbScore(this.climb.state), this.climb.state.best, this.climb.state.most);
      // Practice has nobody waiting, so it waits. It is on no shelf to be forfeited from.
      if (this.match?.practising) { if (!awake) this.match.pause(); return; }
      // A match against a person is timed by the server, which has just been told.
      if (!this.match || this.online.current) return;
      if (!awake) { this.suspended.leave(); return; }
      // The verdict FIRST, then the clock is stopped: asking afterwards would be asking
      // about a stamp this line had just removed.
      const lost = this.suspended.standing().kind === "lost";
      this.suspended.arrive();
      if (lost) this.match.forfeit();
    });
    // ASK THE BROWSER TO KEEP THE STORAGE, and settle what it said. Chromium grants this
    // silently and a granted origin is never evicted; iOS refuses, which is the answer
    // that puts the prompt on home. It is fire-and-forget: the game must never wait on it.
    void this.settleRisk();
    // NOTHING OPENS BEFORE A COLONY IS CHOSEN. The tour, the deck and the home artwork all
    // read the save, so a device with no account signed in gets the sign-in screen and
    // nothing else — and it hands over to exactly this path once it has one.
    if (!this.given && !this.accounts.current()) { this.showSignIn(); return; }
    /*
     * AND A MATCH LEFT MOMENTS AGO IS WHERE THE APP OPENS, asked for directly: "when
     * player closes the app and goes back to it within the 30 seconds he always goes
     * straight to the match that's being played instead of home screen."
     *
     * BEFORE the tour and the what's-new card, and that order is the point. Both of them
     * are things to read, and a player who closed the app mid-turn has twenty seconds to
     * get back to a board — putting anything in front of that is the app costing them the
     * match it is about to tell them they lost.
     *
     * A record that will not replay gives nothing back and falls through to home, so a
     * save from a build that spelled this differently cannot strand anybody here.
     */
    const standing = this.suspended.standing();
    // A record with no leave stamp cannot be judged, so it is dropped rather than
    // charged for (platform/suspend.ts) — including every record written by the build
    // before this rule, which is what every updating player has in storage right now.
    if (standing.kind === "stale") this.suspended.clear();
    else if (standing.kind !== "none" && this.resumeMatch(standing.kind === "lost")) return;
    this.show("home");
    // First run only. `tourSeen` is written when the walk finishes OR is skipped, so a
    // player who knows the game sees it once and never again.
    if (this.profile.get().tourSeen < TOUR_VERSION) { this.startTour(); return; }
    // AND ONLY THEN, WHAT CHANGED WHILE THEY WERE AWAY. After the tour check rather than
    // beside it: a first-run player is being walked through the game and must not meet a
    // card about a build they have never seen — and their save is stamped as caught up
    // anyway (platform/profile.ts), so this is belt and braces on the one screen where
    // getting it wrong is worst.
    this.showWhatsNew();
  }

  /**
   * Tear the shell down.
   *
   * There is one of these per page in the shipped app, so this exists for the hardware
   * back button rather than for tidiness: its listener lives on the far side of the
   * Capacitor bridge and would otherwise go on calling into an App that is gone.
   */
  destroy(): void {
    this.destroyed = true;
    this.dropCollectSound();
    dismissTraitPopups(this.host, true);
    dismissRewardReveal(this.host);
    cancelCollect();
    this.leaveHome();
    this.homeLife.stop();
    this.dropLive();
    this.deck?.destroy();
    this.tour.stop();
    this.dropBack();
    this.dropBack = () => {};
    this.dropAwake();
    this.dropAwake = () => {};
    this.online.client.stop();
    this.clearMatch();
    this.clearReplay();
    this.clearMatchmaking();
  }

  /**
   * Ask for persistent storage, then re-show home if the answer changed anything.
   *
   * The redraw is conditional and only touches home: it lands a beat after boot, and
   * rebuilding a screen the player has already walked away from would take them back.
   */
  private async settleRisk(): Promise<void> {
    const persisted = await askToPersist();
    const risk = saveRisk(defaultStore(), persisted);
    if (risk === this.risk) return;
    this.risk = risk;
    // Home is a DECK slide, so it is rebuilt through the deck's own `refresh` rather than
    // by re-showing it: `show("home")` while home is already the slide on screen only
    // slides the rail, which does not rebuild anything. `refresh` is the one path a deck
    // screen is ever rebuilt by, which is what keeps this from becoming a second one.
    this.leaveHome();
    this.deck?.refresh("home");
    this.presentHomeGain();
  }

  /** The save behind whoever is signed in, or a throwaway one until somebody is. */
  private signedInStore(): ProfileStore {
    const account = this.accounts.current();
    return account ? this.accounts.storeFor(account) : new ProfileStore();
  }

  /**
   * The sign-in screen, and what happens on the other side of it.
   *
   * Entering an account SWAPS the store the whole shell reads, so everything held on the
   * app object beside the save — the difficulty, the last map — has to be taken off the
   * new one (`adoptProfile`). That is the same trap a restored backup code has, and the
   * same function fixes it.
   */
  private showSignIn(): void {
    this.dropCollectSound();
    this.activeScreen = "home";
    this.clearAccountView();
    this.host.appendChild(buildSignIn(this.accounts, {
      onEnter: (account: Account) => this.enter(account),
      ...(this.online.client.possible ? { nameTaken: (name: string) => this.online.nameTaken(name) } : {}),
    }));
  }

  private enter(account: Account): void {
    // THROUGH `signIn`, never straight to `storeFor`. Opening the store alone reads the
    // save but signs nobody in, so the next launch would show the picker again — and the
    // roster would never learn which colony this device actually plays.
    const on = this.accounts.signIn(account.id) ?? account;
    this.profile = this.accounts.storeFor(on);
    this.inboxOpen = null;
    this.adoptProfile();
    this.applyFeedbackPrefs();
    this.clearAccountView();
    this.show("home");
    this.online.signedIn();
    if (this.profile.get().tourSeen < TOUR_VERSION) this.startTour();
  }

  /** Leave the colony without destroying it, and go back to the picker. */
  private signOut(): void {
    this.accounts.signOut();
    this.online.signedOut();
    this.showSignIn();
  }

  /** Discard every view reference when the account's DOM is replaced. */
  private clearAccountView(): void {
    dismissTraitPopups(this.host, true);
    dismissRewardReveal(this.host);
    this.leaveHome();
    this.tour.stop();
    this.clearMatch();
    this.clearReplay();
    this.clearMatchmaking();
    this.clearOverlay();
    this.deck?.destroy();
    this.deck = null;
    this.arriving?.();
    this.screens.clear();
    this.nav = null;
    this.menu = null;
    this.rebuildHomeBar = () => {};
    this.host.replaceChildren();
  }

  /**
   * Take the settings that live on the app object back off the save.
   *
   * The difficulty and the map are held here as well as in the profile, so a save that is
   * swapped underneath — reset, or restored from a backup code — leaves the shell playing
   * by the old one until it is told.
   */
  private adoptProfile(): void {
    const saved = this.profile.get();
    this.choices = {
      map: "small",
      species: saved.lastSpecies,
      shape: saved.lastShape in START_SHAPES ? saved.lastShape as ShapeId : "wedge",
    };
  }

  /** Push the saved switches into the device. Called at boot and whenever one is flipped. */
  private applyFeedbackPrefs(): void {
    const p = this.profile.get();
    this.feedback.setSound(p.sound);
    this.feedback.setMusicEnabled(p.music);
    this.feedback.setHaptics(p.haptics);
    this.dropCollectSound();
    this.dropCollectSound = this.profile.onCollected(() => this.feedback.play("collect"));
  }

  /* ----------------------------------------------------------------------- TOUR */

  /**
   * The walk through the meta screens, ending on the button that starts a match — the
   * match screen picks the tour up from there (see `startMatch`).
   *
   * Every target is looked up by id or class at the moment it is needed, not captured:
   * `show()` REBUILDS a screen on entry, so an element grabbed when the step list was
   * written is a detached node by the time the step opens.
   */
  private startTour(): void {
    this.show("home");
    const steps = this.metaSteps();
    this.tour.start(steps, {
      // THE WALK ENDS ON THE PLAY BUTTON, and what happens after it is a real match: the
      // scripted board is behind its own button on How to play now, so the count is this
      // screen's steps and nothing else.
      done: 0,
      total: steps.length,
      // Either way it is over for good — the walk is not shown twice.
      onSkip: () => this.tutorialSeen(),
      onDone: () => this.tutorialSeen(),
    });
  }

  private tutorialSeen(): void {
    this.profile.update((p) => { p.tourSeen = TOUR_VERSION; });
    // A brand-new player is let through the walkthrough first, then asked.
    queueMicrotask(() => { this.presentUpdate(); this.presentHomeGain(); });
  }

  private metaSteps(): TourStep[] {
    const find = (sel: string) => () => document.querySelector(sel);
    /**
     * ONE HOLE OVER SEVERAL BOXES.
     *
     * A step must never put the thing it is talking about in the dark, and the setup
     * screen is where that broke: "Where your first five tiles sit in the corner" lit the
     * PICKER and shaded the BOARD, so the player was stepping through arrangements they
     * could not see. Reported directly — "make sure you're not covering important content
     * the tutorial is mentioning".
     *
     * The tour has exactly one hole (a second would need a second set of panels), so the
     * answer is to make the hole bigger: the union of the boxes the step is about. A
     * selector that matches nothing is skipped rather than collapsing the union, so a
     * screen mid-build still lights whatever part of itself exists.
     */
    const span = (...sels: readonly string[]) => (): SpotRect | null => {
      let box: SpotRect | null = null;
      for (const sel of sels) {
        const el = document.querySelector(sel);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        box = box === null ? { left: r.left, top: r.top, width: r.width, height: r.height } : {
          left: Math.min(box.left, r.left),
          top: Math.min(box.top, r.top),
          width: Math.max(box.left + box.width, r.right) - Math.min(box.left, r.left),
          height: Math.max(box.top + box.height, r.bottom) - Math.min(box.top, r.top),
        };
      }
      return box;
    };
    /** A screen on the deck, shown whole and made inert while it is being explained. */
    const deckStep = (
      id: DeckId, inner: string, title: string, text: string,
    ): TourStep => ({
      id,
      title,
      text,
      enter: () => this.slideTo(id, this.deckShowing),
      find: find(`.slide[data-slide="${id}"] ${inner}`),
      // The bar is raised with it: the tab for the screen being explained is already lit,
      // and a lit tab nobody can see teaches nothing about where they are.
      lift: () => document.getElementById("mainNav"),
      block: true,
      pad: 4,
    });

    return [
      {
        id: "welcome",
        title: "Welcome to the colony",
        text: "Two ant colonies fight for one grid, and a queen infected with a real "
          + "parasitic fungus sleeps in the middle. Let me show you around.",
        button: "Show me",
        enter: () => this.slideTo("home", false),
      },
      // TWO COINS, AND THE TOUR HAS TO COUNT THEM. This said "Your three currencies" and
      // named mycelium, pheromone and TROPHIES — and there are no trophies: that ladder
      // became the COLONY (troops won and lost a match at a time) long ago, and the box
      // this step lights holds exactly two coins. The third currency is LARVA, which is
      // deliberately not in the top bar because the hatch is the only thing that spends
      // it, so naming three here was wrong even with the right third one.
      {
        id: "currency",
        title: "Your purse",
        text: "Mycelium buys chambers and new colonies. Pheromone crystals pay for "
          + "research. Both are earned on the board. Honey is rare, and opens the chests "
          + "in the Shop.",
        find: find(".tn-cur"),
      },
      // AND THIS STEP LIT NOTHING AT ALL. It looked for `.troadbar`, which is the LEGACY
      // stylesheet's trophy bar and has not been in this build's markup since the banner
      // was rebuilt (`colonyBanner` in chrome.ts, id `colonyHero`). A step whose target
      // resolves to nothing gets no hole — one shade panel covers the whole screen — so
      // the player was handed a black screen and a bubble about a bar they could not see.
      // Nothing failed: no test asked whether a step's target was still there.
      {
        id: "road",
        title: "The number you play for",
        text: "Your colony: troops, won and lost a match at a time, with no ceiling. The "
          + "bar runs to your next reward on the Colony Road and the mark shows what it "
          + "pays — tap it any time to walk the road.",
        find: find("#colonyHero"),
      },
      {
        id: "nav",
        title: "Five screens, one deck",
        text: "Tap a tab to move between them — or just swipe left and right. Home is in "
          + "the middle, so everything is one swipe away.",
        find: find("#mainNav"),
        pad: 2,
      },
      deckStep("shop", ".shopwrap", "The Shop",
        "Resources, surprise chests, the Colony Pass and the premium colony. "
        + "Nothing here is needed to win — it is a shortcut, not a wall."),
      deckStep("anthill", ".hzs", "The Anthill",
        "Chambers upgrade your whole colony: more income, tougher soldiers, a longer "
        + "reach. This is where mycelium goes first."),
      deckStep("antarium", ".antscroll", "The Antarium",
        "Every colony is a real ant species, with a real behaviour as its ability. "
        + "Unlock them "
        + "here, and spend pheromone crystals on research for the one you field."),
      deckStep("challenges", "#dailyBody", "Daily challenges",
        "Ten objectives a day, drawn from thirty — win matches, take ground, crack the "
        + "Hive. You clear them by playing, not by playing something else."),
      {
        id: "play",
        title: "Into a match",
        text: "That is the colony. Tap PLAY and let's take some ground.",
        enter: () => this.slideTo("home", true),
        find: find("#goPlay"),
        // A SIGNAL, not a tap. Advancing on the tap itself marched the tour on to "pick a
        // board" whether or not the button had actually opened one — and when it had not,
        // the tutorial sat there asking for a screen that was never coming, with nothing
        // but Skip. The router says when the setup flow really opened.
        advance: "signal",
      },
      // ONE STEP PER CHOICE, on the one screen that asks them both. They light the whole
      // picker rather than its Next button — lighting only Next asked the player to "pick
      // the one you want" with the thing to pick from in the dark — and they end on a
      // SIGNAL, so a tap inside the picker cannot march the tour on without the player.
      {
        id: "shape",
        title: "Your opening",
        text: "Where your first five tiles sit in the corner. A wedge pushes out, a wall "
          + "holds ground. Step through them with the arrows, then tap Next.",
        rect: span("#formation .setupstage", "#formation .setupfoot"),
        advance: "signal",
        pad: 4,
        bubble: "top",
      },
      {
        id: "species",
        title: "Your colony",
        text: "Leafcutters farm fungus, fire ants sting in a swarm, carpenters tunnel. The "
          + "ability is the species. Choose one and play — I will walk you through the "
          + "first turn.",
        rect: span("#formation .setupstage", "#formation .setupfoot"),
        advance: "signal",
        pad: 4,
        bubble: "top",
      },
    ];
  }

  /**
   * "WHAT'S NEW" — the major posts a returning player has not seen (ui/whatsnew.ts).
   *
   * A build goes out every few days and nothing told anybody anything had moved: News sat
   * behind the drawer with a small badge, which is the right home for a FEED and no way at
   * all to say "the thing that annoyed you is fixed".
   *
   * IT MARKS READ ONLY AS FAR AS THE NEWEST POST IT SHOWED. The card carries the majors and
   * nothing else, so stamping the whole feed would clear the badge on posts it never showed
   * — the card claiming to have said something it did not.
   *
   * And it goes up whether the player presses "Got it" or walks off to read the rest:
   * either way they have been told, and a card that comes back because somebody tapped the
   * wrong half of it is a card that is now in the way.
   */
  private showWhatsNew(): void {
    const posts = majorSince(this.profile.get().newsSeen);
    if (!posts.length) return;
    const upTo = posts.reduce((n, p) => Math.max(n, p.at), 0);
    const seen = (): void => { this.profile.markNewsRead(upTo); this.clearOverlay(); };

    const ov = buildWhatsNew(posts, {
      onAll: () => { seen(); this.show("news"); },
      onClose: seen,
    });
    this.host.appendChild(ov);
    this.overlay = ov;
  }

  /* ----------------------------------------------------------------------- BACK */

  /**
   * UP ONE, and whether there was an "up one" to go to.
   *
   * `false` is the answer that CLOSES the app, which is why it is only ever given on the
   * home screen with nothing over it. A back that swallowed every press would be the more
   * annoying of the two failures: an app you cannot leave with the button that leaves apps.
   *
   * The order is the order things are stacked in, and each rung is one the player can see:
   * the tour is a gate over everything, then the result card, then the drawer, then a
   * match, then a page over the deck, then the deck itself.
   *
   * A MATCH GOES HOME RATHER THAN NOWHERE, and it only can because a match survives being
   * left now (platform/suspend.ts): it is written down after every move and waiting on the
   * home screen when the player gets there. Before that, this had to either swallow the
   * press or throw the game away.
   */
  goBack(): boolean {
    // Back does not get past an update either: swallowed, with the prompt left standing.
    if (this.overlay?.id === "updateAvailable") return true;
    if (dismissTraitPopups(this.host)) return true;
    if (dismissRewardReveal(this.host)) return true;
    const sheet = this.host.querySelector<HTMLElement>(".sheet");
    if (sheet) { sheet.click(); return true; }
    // The tour holds the interface until it gets the tap it asked for. Swallowed rather
    // than obeyed: closing the app is not the answer to a step somebody is reading.
    if (this.tour.running) return true;
    if (this.overlay) {
      this.clearOverlay();
      this.show("home");
      return true;
    }
    if (this.menu && !this.menu.classList.contains("hidden")) { this.closeMenu(); return true; }
    /*
     * A LIVE MATCH SWALLOWS THE PRESS, and that is new with the disconnect rule.
     *
     * It used to go home, which was fine while a match waited there to be picked back
     * up. Nothing waits there any more: leaving the board would abandon the match with
     * nothing paid for it, which is the exact failure the whole suspension feature was
     * written against. The way out of a match is Surrender — one control, in the corner
     * of the board, that says what it costs. Same answer the tour gives for the same
     * reason: closing the app is not what somebody meant by a back press.
     *
     * A REPLAY is not a match. It is a recording of one already settled, so there is
     * nothing to lose by leaving it.
     */
    if (this.match) { if (this.match.practising) this.match.pause(); return true; }
    if (this.climb) { this.climb.askToLeave(); return true; }
    if (this.replay) { this.show("home"); return true; }

    // A PAGE OVER THE DECK GOES WHERE ITS OWN BACK BUTTON GOES. Pressing the one the
    // player can see is the whole rule: a second table of "which screen is above which"
    // would be a second answer to a question the screens already answer, and it would be
    // the one that goes stale.
    //
    // A page with NO back arrow still has to go somewhere, and it goes home. How to play
    // is one — like the legacy build it is dressed as a bottom-nav screen, so it carries
    // no arrow while being reachable from home and from Settings.
    for (const [, el] of this.screens) {
      if (el.classList.contains("hidden")) continue;
      const back = el.querySelector<HTMLButtonElement>(".backbtn");
      if (back) back.click();
      else this.show("home");
      return true;
    }

    if (this.deck && !this.deck.hidden && this.deck.at !== "home") {
      this.show("home");
      return true;
    }
    return false;                     // home, with nothing over it: leave the app
  }

  /* --------------------------------------------------------------------- ROUTER */

  /**
   * ARRIVING AT THE DAY'S LIST IS WHAT CLEARS ITS STICKER — not BUILDING it.
   *
   * The deck builds all five of its slides up front (§9a), so a stamp written inside
   * `build` was set on the first launch of the day before the player had looked at
   * anything: the sticker never appeared at all. Navigation is the event that means
   * "opened", and both ways in go through it.
   */
  private seeDaily(id: ScreenId | DeckId): void {
    if (id === "challenges") this.profile.markDailySeen();
  }

  private show(id: ScreenId): void {
    this.host.querySelectorAll(".sheet").forEach((one) => one.remove());
    this.seeDaily(id);
    dismissTraitPopups(this.host, true);
    dismissRewardReveal(this.host);
    cancelCollect();
    if (id !== "home") this.leaveHome();
    // Walking away from the room is leaving it.
    if (id !== "room") this.online.leaveParty();
    if (id !== "formation") { this.weekendRule = null; this.ranked = false; }
    this.activeScreen = id;
    queueMicrotask(() => {
      this.syncMailBadge();
      this.presentUpdate();
      this.badgeFriends();
      if (this.late && this.activeScreen === "home") this.settleAway(this.late);
      if (this.untold) this.tell(...this.untold);
    });
    // Asked on the way round the app too, not only when it is opened: an app left open
    // all day would otherwise go on playing an old build. Throttled to once a minute.
    void this.live?.check();
    // The tour's PLAY step ends when the setup flow actually opens, never on the press:
    // a press the app did not act on left the tutorial asking for a screen that was never
    // coming. The two steps INSIDE that screen report themselves (`onStep`).
    if (this.tour.running && id === "formation") this.tour.signal("play");
    this.clearMatch();
    this.clearReplay();
    // Navigating away abandons a search in flight — the finder is told, so a promise that
    // resolves after the player left cannot start a match behind the screen they went to.
    this.clearMatchmaking();

    // The five tabs are not five screens the router swaps between — they are one deck the
    // player scrolls through, with the bar underneath standing still. Everything else is a
    // page ON TOP of that deck: the setup flow, the drawer's screens, the species page.
    if (isDeck(id)) {
      this.clearOverlay();
      this.closeMenu();
      this.syncNav(id);
      this.hideOverlayScreens();
      this.slideTo(id, this.deckShowing);
      return;
    }

    // Built again on entry: the pickers reflect current choices and faction colours.
    this.arriving?.();
    const page = this.build(id), old = this.screens.get(id);
    this.screens.set(id, page);
    if (old) old.replaceWith(page); else this.host.appendChild(page);
    const enter = (): void => {
      this.arriving = null;
      page.classList.remove("arriving");
      if (this.deck) this.deck.hidden = true;
      for (const [key, el] of this.screens) el.classList.toggle("hidden", key !== id);
      this.clearOverlay();
      this.closeMenu();
      this.syncNav(id);
    };
    // What is on the glass stays there until the page that takes its place is whole.
    const under = this.deckShowing || [...this.screens.values()].some((el) => el !== page && !el.classList.contains("hidden"));
    if (!under) { enter(); return; }
    page.classList.add("arriving");
    const cancel = whenDrawn(page, enter);
    if (page.classList.contains("arriving")) this.arriving = () => {
      cancel();
      this.arriving = null;
      page.classList.replace("arriving", "hidden");
    };
  }

  /** Put down the page that is on its way in, if there is one. */
  private arriving: (() => void) | null = null;

  /* ---------------------------------------------------------------------- DECK */

  /** True while the deck is the thing on screen, so a tab change can animate. */
  private get deckShowing(): boolean {
    return this.deck !== null && !this.deck.hidden;
  }

  private hideOverlayScreens(): void {
    this.arriving?.();
    for (const [, el] of this.screens) el.classList.add("hidden");
  }

  /**
   * Bring one of the five up. The deck owns the movement; the app only says which screen
   * and whether it should be a movement at all — arriving from the setup flow or a match
   * should not slide the whole colony past the player.
   */
  private slideTo(id: DeckId, smooth: boolean): void {
    this.seeDaily(id);
    const deck = this.deck ?? this.buildDeck();
    deck.hidden = false;
    // The bar marks where the deck is going, not where the router thinks it is: a slide
    // driven from anywhere — a tab, a swipe, the tour — lights the same tab.
    this.syncNav(id);
    deck.goTo(id, smooth);
  }

  private buildDeck(): Deck<DeckId> {
    const deck = new Deck<DeckId>(DECK, (id) => this.build(id), (id) => {
      // However the deck arrived — a tab, a swipe — the bar follows it.
      this.syncNav(id);
      this.activeScreen = id;
      this.syncMailBadge();
      this.presentUpdate();
      if (id === "home") this.presentHomeGain(); else this.leaveHome();
    });
    this.host.appendChild(deck.el);
    this.deck = deck;
    return deck;
  }

  /**
   * The bottom nav is one element that outlives every screen, exactly as in the legacy
   * build: it is fixed to the viewport, hidden on the setup flow and during a match, and
   * marks the tab the player is on.
   */
  /**
   * Repaint the whole UI in the player's colony's colours — INCLUDING ITS SKIN.
   *
   * One method rather than a `setFactionColor` at each of the three places that recolour,
   * because a skin's palette is part of what a colony looks like and a call site that
   * forgot it would show the base colour on one screen and the skin on the next.
   */
  private paintYou(species: SpeciesId = this.choices.species): void {
    setFactionColor("you", species, this.profile.lookFor(species));
  }

  private syncNav(id: ScreenId | null): void {
    if (!this.nav) {
      this.nav = bottomNav((tab) => this.onNav(tab));
      this.host.appendChild(this.nav);
      /*
       * THE BADGES ANSWER TO THE SAVE, not to the screen changing.
       *
       * "When it collected them it is still there until I change the screen. That should
       * not happen." The tags are a reading of the save, so every write to the save
       * repaints them — on the microtask after, because a screen usually makes several
       * writes in a row and one repaint is enough for all of them.
       */
      let due = false;
      this.profile.onChange(() => {
        if (due) return;
        due = true;
        queueMicrotask(() => { due = false; this.paintNavTags(); });
      });
    }
    const visible = id !== null && NAV_SCREENS.includes(id);
    this.nav.classList.toggle("hidden", !visible);
    for (const b of Array.from(this.nav.querySelectorAll<HTMLElement>(".navitem"))) {
      b.classList.toggle("active", b.dataset.nav === id);
    }
    this.paintNavTags();
  }

  /**
   * THE BLUE ARROW ON A TAB WHOSE SCREEN HAS SOMETHING TO BUY, asked for directly:
   * "icons in a bottom nav should have tags whenever they have upgrades available with
   * sufficient resources."
   *
   * TWO TABS CARRY IT, because two screens sell upgrades: the Anthill's rooms and the
   * Antarium's colonies. Each asks the same method its own screen's badges ask, so a tab
   * can never point at a screen with nothing flagged on it — the bar and the screen
   * cannot disagree. The Shop sells goods rather than levels and Home sells nothing, so
   * neither is given a mark that would mean something different on each tile.
   */
  private paintNavTags(): void {
    this.paintDailyTab();
    const paint = (tab: NavId, on: boolean): void => {
      const tile = this.nav?.querySelector<HTMLElement>(`.navitem[data-nav="${tab}"]`);
      if (!tile) return;
      setTag(tile, ".uptag", on, upTag);
    };
    // ONE BADGE PER TAB, and the red one wins — the same rule the daily tab follows.
    // A tab wearing two marks is a tab saying two things at once in one place.
    const traitsWaiting = this.profile.traitWaiting("hill");
    paint("anthill", this.profile.anthillUpgradable() && !traitsWaiting);
    paint("antarium", this.profile.antariumUpgradable());

    /*
     * ...AND A RED `!` ON THE ANTHILL WHEN A TRAIT IS SITTING IN THE BAG, asked for
     * directly: "there should be exclamation tag on the anthill when there's a empty slot
     * in the traits and the player has a trait to put in."
     *
     * Not the blue arrow: that one means "you could buy this", and this costs nothing —
     * it is the same red circle the daily and the hatch wear when something is waiting to
     * be collected, which is the nearest thing to what this is.
     */
    const hill = this.nav?.querySelector<HTMLElement>('.navitem[data-nav="anthill"]');
    if (hill) {
      setTag(hill, ".navtag-bang", traitsWaiting, () => {
        const tag = el("span", "newtag navtag-bang dailyfab-bang", "!");
        tag.setAttribute("aria-hidden", "true");
        return tag;
      });
    }

    /*
     * ...AND THE SHOP SAYS "FREE" WHILE THE DAILY GIFT IS SITTING THERE, asked for
     * directly: "I also need a green tag FREE that's for shop when they have those free
     * resources to claim yet, nothing when they don't."
     *
     * A WORD rather than the arrow, because it is not an upgrade: the blue arrow means
     * "you could buy this" and the one thing worth saying about the gift is that there
     * is nothing to pay. Green for the same reason every go-ahead in this app is green,
     * and it is the only badge in the bar that names what it is rather than flagging it.
     */
    const shop = this.nav?.querySelector<HTMLElement>('.navitem[data-nav="shop"]');
    if (shop) {
      setTag(shop, ".freetag", this.profile.dailyGiftReady(), () => {
        const tag = el("span", "newtag freetag", "FREE");
        tag.setAttribute("aria-hidden", "true");   // the tab's own name already says it
        return tag;
      });
    }
  }

  /**
   * THE DAILY TAB'S BADGE, which used to ride the floating button on home.
   *
   * Two marks, and the CLAIM one wins when both are true: "there is a reward sitting
   * here" is worth more to a player than "you have not looked yet", and two badges on
   * one tile is a smudge rather than two messages.
   *
   * It is repainted from `syncNav`, which runs on every screen change — so taking a
   * reward on the list and sliding away clears the tab on the way out, and nothing has
   * to remember to ask.
   */
  private paintDailyTab(): void {
    const tab = this.nav?.querySelector<HTMLElement>('.navitem[data-nav="challenges"]');
    if (!tab) return;
    const claim = dailyWaiting(this.profile);
    // TWO BADGES, ONE SLOT. Each is set on its own so that the one already standing
    // there is left alone — a repaint that removed and re-added it would replay the
    // arrival pop on every screen change.
    setTag(tab, ".dailyfab-bang", claim, () => {
      const tag = el("span", "newtag dailyfab-bang", "!");
      tag.setAttribute("aria-hidden", "true");   // the tab's own name already says it
      return tag;
    });
    setTag(tab, ".navtag-new", !claim && this.profile.dailyUnseen(), () => {
      const tag = el("span", "newtag navtag-new", "NEW");
      tag.setAttribute("aria-hidden", "true");
      return tag;
    });
  }

  /**
   * The shop, opened AT something: a tap that asks for larva and lands on a shop selling five
   * other things has not been answered.
   */
  private showShop(place?: ShopPlace): void {
    this.hideOverlayScreens();
    this.slideTo("shop", false);
    const shop = this.host.querySelector("#shop");
    if (shop && place) shopTo(shop, place);
  }

  /** Trait collection links lead to the loadout on its owning page. */
  private openTraits(scope: TraitScope): void {
    if (scope === "hill") this.show("anthill");
    else {
      this.speciesPage = this.profile.isUnlocked(scope) ? scope : this.profile.get().lastSpecies;
      this.show("antup");
    }
    queueMicrotask(() => {
      const row = this.host.querySelector<HTMLElement>(scope === "hill" ? "#hillTraits" : "#spgTraits");
      row?.scrollIntoView?.({ block: "center" });
    });
  }

  /** The slide-in drawer behind the hamburger. One element, reused. */
  private openMenu(): void {
    this.leaveHome();
    // REBUILT every time, not reused: the News entry carries how many posts are unread,
    // and a drawer built once would still be advertising them after they had been read.
    this.menu?.remove();
    this.menu = buildMenu(
      (id) => this.show(id as ScreenId),
      () => this.closeMenu(),
      this.profile.unread(),
      this.mailbox.unread(this.live?.messages ?? []),
      this.online.waiting,
    );
    this.host.appendChild(this.menu);
    this.menu.classList.remove("hidden");
    this.placeMenu();
  }

  /*
   * THE DRAWER STARTS WHERE THE BUTTON UNDER THE BURGER DOES, asked for directly: "it
   * opens too low. Its top right corner should be in the same place as the top right
   * corner of the button below."
   *
   * The stylesheet's own figure for this was a guess in design units (158u plus the
   * frame's top inset) and drifted every time anything above it changed height. The
   * button is on the screen, so it is measured instead; the CSS keeps the old figure as
   * the fallback for the one case there is nothing to measure (the drawer opened from a
   * screen that is not home).
   */
  private placeMenu(): void {
    const wrap = this.menu;
    if (!wrap) return;
    const anchor = this.host.querySelector<HTMLElement>("#home .homefabs > :nth-child(2)");
    if (!anchor) return;
    const top = anchor.getBoundingClientRect().top - this.host.getBoundingClientRect().top;
    if (top > 0) wrap.style.setProperty("--menu-top", `${Math.round(top)}px`);
  }

  private closeMenu(): void {
    this.menu?.classList.add("hidden");
    queueMicrotask(() => { this.presentUpdate(); this.presentHomeGain(); });
  }

  /*
   * THERE IS NO `startChallenge` ANY MORE.
   *
   * It set the map, the colony and the formation from a scripted position and opened a
   * match with an objective to judge it by. The ladder it drew from is gone — "daily
   * challenges should not be games you play" — so the only way into a match is the
   * ordinary one, which is also the only kind of match the day's objectives can be
   * answered by.
   */

  private onNav(tab: NavId): void {
    cancelCollect();
    if (tab !== "home") this.leaveHome();
    this.activeScreen = tab as ScreenId;
    // Tapping a tab is the same movement as swiping to it, so it animates.
    if (isDeck(tab)) {
      this.clearOverlay();
      this.closeMenu();
      this.hideOverlayScreens();
      this.syncNav(tab);
      this.slideTo(tab, this.deckShowing);
      return;
    }
    this.show(tab);
  }

  private build(id: ScreenId): HTMLElement {
    if (id === "home") return this.buildHome();
    if (id === "formation") {
      return buildSetup(this.setup(() => this.leaveSetup()));
    }
    if (id === "modes") {
      return buildModes({
        profile: this.profile,
        onBack: () => this.show("home"),
        onBoard: () => this.show("formation"),
        onInfinite: () => this.show("climbers"),
        onRanked: () => this.show("ranked"),
        onPractice: () => this.show("practice"),
      });
    }
    if (id === "ranked") {
      return buildRanked({
        profile: this.profile, onBack: () => this.show("home"),
        onPlay: () => { this.ranked = true; this.show("formation"); },
        onBoard: () => { this.boardFrom = "ranked"; this.show("leaderboard"); },
        onAvatars: () => this.show("avatars"),
      });
    }
    if (id === "practice") {
      return buildSetup({
        choices: this.choices, profile: this.profile, practice: true,
        onBack: () => this.show("modes"),
        onShop: () => this.showShop("offers"),
        onBegin: () => this.startPractice(),
      });
    }
    if (id === "climbers") {
      return buildSetup({
        choices: this.choices, profile: this.profile, climb: climbAbilityOf,
        onBack: () => this.show("modes"),
        onShop: () => this.showShop("offers"),
        onBegin: () => this.startClimb(),
      });
    }
    if (id === "anthill") {
      return buildAnthill(this.profile, (cue) => this.feedback.play(cue));
    }
    if (id === "keepsafe") {
      return buildKeepSafe(this.profile, {
        risk: this.risk,
        onBack: () => this.show("home"),
        // Taking a code answers the prompt, so home must not still be offering it.
        onChanged: () => this.profile.dismissGuard(),
      });
    }
    if (id === "inventory") {
      return buildInventory(this.profile, {
        onBack: () => this.show("home"),
        // Open the inline controls on an owning page, with no separate trait screen.
        onOpen: (scope) => this.openTraits(scope),
      });
    }
    if (id === "avatars") {
      return buildAvatarPicker(this.profile, {
        // Back to the profile, because that is the face the picker just changed and the
        // only other screen it is reachable from sends the player here to change it.
        onBack: () => this.show("profile"),
        // The top bar wears the avatar too, so home is stale the moment one is chosen.
        onChanged: () => this.deck?.refresh("home"),
      });
    }
    if (id === "achievements") return buildColonyRoad(this.profile, () => this.show("home"), () => this.show("shop"),
      () => this.show("avatars"));
    if (id === "quests") {
      return buildQuests(this.profile, () => this.show("profile"), () => this.onNav("challenges"));
    }
    if (id === "profile") {
      return buildProfile(this.profile, {
        onBack: () => this.show("home"),
        // `show`, not `slideTo`: the profile is a page ON TOP of the deck, and only the
        // router puts it away again before the deck comes up.
        onColonies: () => this.show("antarium"),
        onChambers: () => this.show("anthill"),
        onQuests: () => this.show("quests"),
        onHistory: () => this.show("history"),
        // Straight to the anthill's five: they are the ones that apply whatever colony
        // is fielded, so they are the right first thing to see from a screen about the
        // player rather than about one species.
        onTraits: () => this.openTraits("hill"),
        // The face on this screen is the one the picker changes, so it opens from here.
        onAvatars: () => this.show("avatars"),
      });
    }
    if (id === "history") {
      return buildHistory(this.profile, () => this.show("profile"), (log) => this.watch(log));
    }
    if (id === "rules") {
      return buildRules(() => this.show("home"), () => {
        // The lesson, asked for: an arranged board and a scripted opponent, played with
        // whatever colony and formation the player last fielded.
        this.walkthrough = true;
        this.startMatch();
      });
    }
    if (id === "shop") return buildShop(this.profile, this.purchases);
    /*
     * THE FIFTH DECK TAB IS THE DAY'S OBJECTIVES, and the Daily button on home opens the
     * same screen. One list, two ways in: a tab for somebody browsing and a button for
     * somebody who came to check what is left. Two builds of one screen would be two
     * places for the claim handling to drift.
     */
    // THE DECK'S FIFTH SLIDE IS THE LIST, and it is the only place it is built: every
    // way in slides to this tab (`onNav`), so there is never a second copy of it.
    if (id === "challenges") return buildDaily(this.profile, () => this.showShop("honey"), () => this.show("weekend"));
    if (id === "weekend") {
      return buildWeekend(this.profile, {
        onBack: () => this.show("home"),
        onPlay: () => { this.weekendRule = weekendAt().rule; this.show("formation"); },
      });
    }
    // The one menu entry that really is unbuilt (PROJECT_GUIDE.md §9: the lucky hatch needs the
    if (id === "luckyhatch") {
      return buildHatch(this.profile, {
        feedback: this.feedback,
        onBack: () => this.show("home"),
        // The plus is not a general "go shopping": it lands on the larva shelf, because
        // the tap it answers was about larva.
        onBuyLarva: () => this.showShop("larva"),
        onInventory: () => this.show("inventory"),
        // A SKIN GOES NOWHERE — it is an appearance, not an item, so there is no bag to
        // send the player to. The only place it can be worn from is the colony it belongs
        // to, so that is where the prize card points.
        onColony: (species) => {
          this.speciesPage = species as SpeciesId;
          this.choices.species = species as SpeciesId;
          this.paintYou();
          this.show("antup");
        },
        // AND AN AVATAR GOES SOMEWHERE ELSE AGAIN. It is not an item and it is not a
        // colony's appearance — it is the player's own face, worn from one screen.
        onProfile: () => this.show("avatars"),
        // The trait went to the bag, so anything counting the bag is now stale.
        onChanged: () => { this.rebuildHomeBar(); },
      });
    }
    if (id === "inbox") return buildInbox({
      messages: this.live?.messages ?? [],
      mailbox: this.mailbox, openId: this.inboxOpen,
      busy: this.live?.busy ?? false, offline: this.live?.offline ?? false,
      onBack: () => this.show("home"),
      onSelect: (message) => { this.inboxOpen = message; this.syncMailBadge(); },
      onRefresh: () => { void this.live?.check(true); },
    });
    if (id === "news") return buildNews(this.profile, () => this.show("home"));
    if (id === "friends") {
      return buildFriends({
        online: this.online, profile: this.profile, onBack: () => this.show("home"),
        onInvite: (friend) => this.openRoom(friend, () => this.online.invite(friend.id, this.entry())),
        onJoin: (invite) => this.openRoom(invite.from, () => this.online.join(invite.id, this.entry())),
      });
    }
    if (id === "room" && this.roommate) {
      const { roommate } = this;
      return buildRoom({
        online: this.online, profile: this.profile, choices: this.choices, friend: roommate,
        onBring: (ready) => this.online.bring(this.entry(), ready),
        onInvite: () => { this.online.invite(roommate.id, this.entry()); },
        onBack: () => this.show("friends"),
        onClosed: () => {
          this.show("friends");
          this.tell(`The room with ${roommate.name} is closed`);
        },
      });
    }
    if (id === "leaderboard") {
      const from = this.boardFrom;
      this.boardFrom = "home";
      return buildLeaderboard({
        profile: this.profile, online: this.online, onBack: () => this.show(from),
        ...(from === "ranked" ? { board: "ranked" as const } : {}),
        entry: () => this.entry(),
      });
    }
    if (id === "support") {
      return buildSupport(this.profile, this.support, () => this.show("home"));
    }
    if (id === "settings") {
      return buildSettings({
        profile: this.profile,
        purchases: this.purchases,
        onBack: () => this.show("home"),
        onRename: (name) => this.online.rename(name),
        onHowToPlay: () => this.show("rules"),
        // The switch writes the profile; this is what makes the live device agree with it
        // without waiting for a reload.
        onFeedbackChanged: () => this.applyFeedbackPrefs(),
        onReplayTutorial: () => {
          this.profile.update((p) => { p.tourSeen = 0; });
          this.startTour();
        },
        // Everything erased. The screen asks twice before this is reached, and the app
        // goes home rather than staying on a settings screen describing a colony that no
        // longer exists.
        onReset: () => {
          this.profile.reset();
          this.adoptProfile();
          this.online.signedIn();
          this.show("home");
        },
        // A restored save is a different colony: the difficulty, the map and the sound
        // switches all came off the code, so the app has to be told rather than left
        // running on the settings of the save that was just replaced.
        onSignOut: () => this.signOut(),
        // ACCOUNT DELETION, which both stores require to exist inside the app. The save is
        // erased and the account leaves the picker, so the device is back to how it was
        // before this colony — and the sign-in screen is where that leaves the player,
        // because there may be no colony left to show a home screen for.
        onDelete: () => {
          this.online.forget();
          this.online.signedOut();
          const on = this.accounts.current();
          if (on) this.accounts.forget(on.id);
          this.accounts.signOut();
          this.showSignIn();
        },
        onKeepSafe: () => this.show("keepsafe"),
        onUpdate: async () => (await this.live?.forceUpdate((url) => this.goToUpdate(url))) ?? "offline",
        playerCode: this.profile.get().playerId,
        onRestored: () => {
          this.adoptProfile();
          this.online.signedIn();
          this.applyFeedbackPrefs();
          this.show("home");
        },
      });
    }
    if (id === "antup") {
      return buildSpeciesPage(this.profile, {
        species: this.speciesPage,
        onBack: () => this.show("antarium"),
        play: (cue) => this.feedback.play(cue),
      });
    }
    return buildAntarium(this.profile, {
      // Opening a colony's page also makes it the one the setup flow will offer first,
      // which is what the legacy build does when you tap into a species.
      onOpenSpecies: (species) => {
        this.speciesPage = species;
        this.choices.species = species;
        this.paintYou();
        this.profile.update((p) => { p.lastSpecies = species; });
        this.show("antup");
      },
      onShop: () => this.showShop("offers"),
    });
  }

  /**
   * A full-screen panel carrying the legacy build's id. The stylesheet is that build's,
   * verbatim, and several of its rules are keyed by id (#home's artwork, the bottom-nav
   * padding shared by #antarium/#anthill/...), so the id is styling, not a label.
   */
  /* ----------------------------------------------------------------------- HOME */

  private buildHome(): HTMLElement {
    const root = screenEl("home");

    /*
     * The bar, and the granary emptied directly under the figure it pays into.
     *
     * It is brought up to date where it stands: Home is never taken down and built again,
     * and already-credited troops count into the header that is there.
     */
    const bar = el("div", "tophead");
    root.appendChild(bar);
    this.rebuildHomeBar = (): void => drawWith(root, () => {
      this.paintHome(root);
      redraw(bar, (page) => page.append(...Array.from(this.homeBar().childNodes)));
      this.syncMailBadge();
    });
    this.rebuildHomeBar();

    // THE ARTWORK IS THE TITLE SCREEN, and it carries no title. The name and the tagline
    // used to sit here, over the picture; what is left is the ONE action the screen exists
    // to offer. How to play was a second line of text under it and is in the drawer now
    // (`MENU_ENTRIES`) — it was the only control in the app written straight onto a
    // picture, and a manual is somewhere you go to look something up rather than
    // something the title screen offers. The cover over a cold boot still draws the
    // wordmark (`#splash`), which is where the name is now.
    const play = el("div", "homeplay");

    // ONE WORD. It read "PLAY 9x9", because the screen that used to ask which board is
    // gone and this was the only place left that named the one that survived — and the
    // design says PLAY. The size is not nothing, but it is a fact about a choice the
    // player no longer makes, carried on the one control the whole screen exists to
    // offer; the setup screen shows that board before a tile is placed on it.
    const btn = el("button", "playbtn", "PLAY");
    btn.id = "goPlay";
    btn.onclick = () => this.playOrdinary();
    play.appendChild(btn);

    root.appendChild(play);
    // Not while the ground itself is changing, nor under the cover of a launch.
    this.homeLife.start(root, () => this.homeSeen() && !this.arrival.playing && !document.getElementById("splash"));
    return root;
  }

  /**
   * The home screen's top bar, with the granary pill under it.
   *
   * Built through a method rather than inline because collecting rebuilds it: the pill
   * pays into the colony, and the colony is the biggest figure on the bar above it.
   */
  /**
   * "KEEP YOUR COLONY" — the one thing on home that is about losing it.
   *
   * It appears for exactly one player: the one whose device may bin the save
   * (platform/persistence.ts) and who has never taken a backup code. Everybody else sees
   * nothing, which is the only way a warning stays believable — a band that is always
   * there is a band nobody reads, and this one is telling the truth about a real clock.
   *
   * It is DISMISSIBLE and never comes back. Nagging somebody every launch about a risk
   * they have decided to accept is how a player learns to ignore the app; Settings keeps
   * the route open for ever, and the row there says whether a code was ever taken.
   */
  private saveGuard(): HTMLElement | null {
    const p = this.profile.get();
    if (this.risk === "none" || p.guardSeen || p.backupAt) return null;
    // AND NOT UNTIL THERE IS SOMETHING TO LOSE. A colony of forty on its first launch is
    // not worth a warning, and spending the player's first minute on one is the surest way
    // to teach them that this band is noise — which is a real cost, because the day it
    // matters it is the only thing standing between them and losing everything. `unwritable`
    // is the exception: nothing is being saved AT ALL, and that is worth saying at once.
    if (this.risk !== "unwritable" && p.stats.games < GUARD_AFTER_GAMES) return null;

    const row = el("div", "saveguard");
    row.id = "saveGuard";

    const open = el("button", "sg-go") as HTMLButtonElement;
    open.type = "button";
    open.id = "saveGuardGo";
    open.append(
      icon(this.risk === "unwritable" ? "cross" : "granary", 17),
      el("span", "sg-t", this.risk === "unwritable"
        ? "This device is not saving"
        : "Keep your colony safe"),
      icon("next", 13),
    );
    open.onclick = () => this.show("keepsafe");

    // A dismiss that is its own control, not a corner of the row: a band whose only tap
    // opens something has no way to say no, and a warning you cannot dismiss is a warning
    // that gets resented rather than acted on.
    const no = el("button", "sg-x") as HTMLButtonElement;
    no.type = "button";
    no.id = "saveGuardHide";
    no.setAttribute("aria-label", "Dismiss");
    no.appendChild(icon("cross", 14));
    no.onclick = () => {
      this.profile.dismissGuard();
      this.rebuildHomeBar();
    };

    row.append(open, no);
    return row;
  }

  /*
   * THERE IS NO "PICK YOUR MATCH BACK UP" BAND ANY MORE, asked for directly, and the
   * feature it belonged to is gone with it.
   *
   * A match used to wait on this screen indefinitely, with the map and the turn on it and
   * a way to put it down. That is a solitaire rule: it works against a bot and it cannot
   * work against a person, who would be sitting across the board for as long as the other
   * player felt like leaving them there. A match left now holds for thirty seconds and is
   * then forfeited (platform/suspend.ts), and the way back into it is not a button —
   * coming back inside the window puts the player straight onto the board.
   *
   * Which is why nothing on home mentions it: inside the window the player never reaches
   * home, and outside it there is no match left to offer.
   */

  /**
   * Open the match that was left unfinished, on the board it was left on.
   *
   * `forfeited` is the second of the two ways back in: the player did not return inside
   * the window, so the board is rebuilt and conceded on the spot. It is rebuilt rather
   * than settled headlessly because the result card reports the armies and the ground as
   * they actually stood, and a card about a match the player never sees again is the one
   * place that has to be true. They watch the enemy's colour take the board, exactly as
   * they would have from a surrender.
   */
  private resumeMatch(forfeited = false): boolean {
    const held = this.suspended.resume();
    // A record that will not replay is not resumed onto a board the match never reached
    // (platform/suspend.ts) — `resume` has already dropped it, so there is nothing owed.
    if (!held) return false;
    this.startMatch(undefined, held);
    if (forfeited) this.match?.forfeit();
    return true;
  }

  /**
   * THE WHOLE HEADER BLOCK, and the three buttons are PART OF IT now.
   *
   * They used to be `position: absolute` with a percentage top, stacked at runtime by
   * measuring the bar's bottom edge and stepping down from it (`syncFabs`, deleted with
   * this). That measurement existed because the legacy build did it, and everything it
   * bought is what an ordinary flex row gives for free — which is also what the design
   * draws: the granary on the left of a row, the buttons in a column on the right of the
   * same row. One consequence worth keeping in mind: anything added to this block now
   * simply pushes what follows down, where before a sibling laid out after `.tophead`
   * landed UNDERNEATH the buttons and could not be pressed.
   */
  private homeBar(): HTMLElement {
    const bar = topBar({ ...this.profile.get(), colony: this.homeGain.displayedColony(this.profile) }, {
      onProfile: () => this.show("profile"),
      onColonyRoad: () => this.show("achievements"),
      roadWaiting: this.profile.roadWaiting(),
      levelWaiting: this.profile.unclaimedLevels().length > 0,
      onShop: () => this.show("shop"),
    });

    const row = el("div", "homerow");
    /*
     * THE PILL IS ALWAYS ON THE ROW, dug or not — "I know it's not unlocked but we need
     * to still have it for the ui, just to show it as locked or unavailable or resting
     * or just being 0."
     *
     * It used to appear only once the room existed, so a reset colony lost a whole row
     * and everything under it moved. Undug it reads +0.0/h · resting and goes to the
     * Anthill, which is where the room is dug.
     */
    row.appendChild(granaryPill(this.profile, () => {
      this.rebuildHomeBar();
      this.presentHomeGain();
    }, () => this.leaveHome(), () => this.show("anthill")));

    // A column of three marks down the right edge: the drawer, the daily, the hatch.
    // Each is NAMED and none is labelled on the glass — the same rule the tab bar below
    // now follows (§ EVERY CONTROL SAYS WHAT IT IS).
    const fabs = el("div", "homefabs");

    const settings = el("button", "settingsfab");
    settings.title = "Menu";
    settings.setAttribute("aria-label", "Menu");
    // `currentColor`, not a fixed white: the face is set by the stylesheet, and a
    // hardcoded colour here is a mark that goes invisible the day the face changes.
    // 36 painted, 26 drawn: the design's picture nearly fills the 48px tile, and the
    // burger drawn that big is three bars and no button (§ hudMark).
    settings.appendChild(hudMark("menu", 36, 26));
    settings.onclick = () => this.openMenu();

    /*
     * THE DAILY BUTTON IS GONE FROM THIS COLUMN, asked for directly: "now on home screen
     * we have daily challenges on the floating right side. I need it to be instead of
     * challenges in the bottom main navigation."
     *
     * It was always a second door to the deck's fifth slide — it called `onNav` exactly
     * as a tab press does — so what it bought was a shortcut to a screen already one tap
     * away, and a floating control over the artwork for it. The badges went WITH it, to
     * the tab (`syncNav`), which is where a player now looks for the list.
     */

    // THE HATCH IS SHOWN BEFORE CHAPTER 10 TOO, when the screen behind it is still shut.
    // That screen NAMES the chapter rather than drawing a padlock (§ the hatch), which is
    // the rule the granary's levels and the inventory row already follow — and a button
    // that only appears once a feature is open is one nobody knows is coming.
    const hatch = el("button", "dailyfab hatchfab");
    hatch.title = "Lucky hatch";
    hatch.setAttribute("aria-label", "Lucky hatch");
    hatch.appendChild(hudMark("lucky-hatch", 36, 26));
    /*
     * A RED `!` WHILE THERE IS A LARVA TO SPEND, asked for directly: "lucky hutch should
     * have a red tag with exclamation when a player has some any number of larva to
     * hatch." ANY number, so the test is `> 0` rather than some threshold — a larva is a
     * roll, and one roll is the whole reason to open the screen.
     *
     * Red because it is the "something is waiting for you" mark, the same object as the
     * daily button's; the blue arrow next door means "you could buy this", which is not
     * what a larva already in the purse is.
     */
    if (this.profile.get().larva > 0) {
      hatch.classList.add("hasnew");
      const tag = el("span", "newtag dailyfab-bang", "!");
      tag.setAttribute("aria-hidden", "true");   // the button's own name already says it
      hatch.appendChild(tag);
    }
    hatch.onclick = () => this.show("luckyhatch");

    const place = placeOf(this.profile.ranked().points);
    const ranked = el("button", "dailyfab rankedfab");
    ranked.title = "Ranked";
    ranked.setAttribute("aria-label", `Ranked, ${placeName(place)}`);
    ranked.appendChild(rankBadge(place));
    if (this.profile.ranked().owed.length) {
      const tag = el("span", "newtag dailyfab-bang", "!");
      tag.setAttribute("aria-hidden", "true");
      ranked.appendChild(tag);
    }
    ranked.onclick = () => this.show("ranked");

    fabs.append(settings, ranked, hatch);
    // Only while it is on, or still owes something. The challenges screen has it every day.
    const event = weekendAt(), owed = weekendOwed(this.profile.weekend()).length > 0;
    if (event.live || owed) {
      const wild = el("button", "dailyfab weekfab");
      wild.title = "Wild Weekend";
      wild.setAttribute("aria-label", "Wild Weekend");
      wild.append(hudMark("crown", 36, 26), el("span", "wk-left", event.live ? timeLeft(event.left).split(" ")[0] : "Over"));
      if (owed) {
        wild.classList.add("hasnew");
        const tag = el("span", "newtag dailyfab-bang", "!");
        tag.setAttribute("aria-hidden", "true");
        wild.appendChild(tag);
      }
      wild.onclick = () => this.show("weekend");
      fabs.appendChild(wild);
    }
    row.appendChild(fabs);
    bar.appendChild(row);

    const guard = this.saveGuard();
    if (guard) bar.appendChild(guard);
    return bar;
  }

  /**
   * What the setup screens need: the choices to write into, and where their two buttons go.
   * The flow is three screens in a row, so the shell decides the row and they decide
   * nothing about it (ui/setup.ts).
   */
  private setup(onBack: () => void): SetupOptions {
    return {
      choices: this.choices,
      profile: this.profile,
      onBack,
      // The tour walks this screen a step at a time and the screen does not know it
      // exists: it reports the step it finished and the tour decides what that means.
      onStep: (step) => { if (this.tour.running) this.tour.signal(step); },
      onShop: () => this.showShop("offers"),
      onBegin: () => {
        this.findOpponent();
      },
    };
  }

  /* -------------------------------------------------------------- MATCHMAKING */

  /**
   * The search, and the screen that shows it.
   *
   * Only the ordinary play flow comes through here. A challenge is a scenario against the
   * board rather than against a person, and the first match is a walkthrough — putting
   * either behind a search for an opponent would be a lie about what is happening.
   */
  private findOpponent(): void {
    if (this.tour.running) this.tour.signal("shape");
    // THE WALKTHROUGH IS NOT AN OPPONENT: its board is arranged and its moves are
    // scripted, so searching for somebody to play it against would be a lie about what
    // is happening. Everything else — every PLAY, on a brand-new colony too — goes
    // through the search, which seats a person if there is one and a bot if there is not.
    if (this.walkthrough) { this.startMatch(); return; }
    // No new match on an old build. This is reached from the result card too, where the
    // prompt has not had a screen to stand on yet.
    if (this.mustUpdate) { this.show("home"); return; }
    // It may have closed since Play was pressed, or since the last match of it ended.
    if (this.weekendRule && !weekendAt().live) { this.show("weekend"); return; }

    const me = this.profile.get();
    const screen: MatchmakingScreen = this.openMatchmaking({
      // Colonies about the player's own size, so the faces going past are ones they could
      // plausibly be seated against.
      roster: reelOf(me.colony).map((foe) => this.ranked ? { ...foe, points: rivalPoints(this.profile.ranked().points) } : foe),
      opponentPower: (foe) => foe.human ? foe.power ?? 0 : this.computer(foe).power.total,
      opponentLevel: (foe) => foe.human ? foe.level ?? 0 : this.computer(foe).mods.researchLevel ?? 0,
      search: () => this.seek(me.colony, screen.signal),
    });
    // Started here, not in the constructor: `search` above closes over `screen`.
    screen.start();
  }

  /** What a computer opponent has. Asked again about the same one, the answer is the same. */
  private computer(foe: Pick<Opponent, "species" | "name">): CampaignOpponent {
    const who = [...foe.name].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261);
    const mine = this.profile.fielding(this.choices.species), { colony } = this.profile.get();
    if (!this.ranked) return campaignOpponent(chapterOf(colony), foe.species, mine, who);
    // In ranked it is as strong as this player needs, not as their chapter says (platform/ranked.ts).
    const { chapter, extra } = kitOf(strengthOf(this.profile.ranked(), colony));
    return campaignOpponent(chapter, foe.species, mine, who, extra);
  }

  /** A person if there is one, and the AI if there is not. */
  private async seek(colony: number, signal: AbortSignal): Promise<Opponent> {
    const began = Date.now();
    // The weekend is played against the computer: the server only knows the usual rules.
    const { ranked } = this, { points } = this.profile.ranked();
    const live = this.weekendRule || (ranked && !wantsPerson(points)) ? null : await this.online.find(this.entry(), signal, ranked);
    if (live) return this.seat(live);
    // However long that took comes off the wait, so nobody pays for two searches. And no
    // two searches take the same time: people turn up when they turn up.
    const wait = SEARCH_MS * (0.5 + 0.5 * Math.random());
    // The computer never goes by the name of a real player, this one included.
    const taken = async (names: string[]): Promise<string[]> => [...await this.online.taken(names), this.profile.get().name];
    const foe = await new LocalMatchmaker(Math.max(0, wait - (Date.now() - began)), Math.random, taken).find(colony, signal, this.profile.history);
    return ranked ? { ...foe, points: rivalPoints(points) } : foe;
  }

  /** Hold a match somebody was found for until the board opens on it. */
  private seat(live: LiveMatch): Opponent {
    this.seated = live;
    return { ...live.foe, human: true };
  }

  /** The screen between choosing and playing, whoever is being waited for. */
  private openMatchmaking(
    opts: Omit<MatchmakingOptions, "you" | "onFound">,
  ): MatchmakingScreen {
    this.clearMatchmaking();
    this.syncNav(null);
    this.hideOverlayScreens();
    const me = this.profile.get();
    const { species } = this.choices;
    const screen = new MatchmakingScreen(this.host, {
      ...opts,
      you: { name: me.name, colony: me.colony, species, avatar: faceOf(me.avatar),
        power: this.profile.powerFor(species).total, level: me.research[species]?.level ?? 0,
        ...(this.ranked ? { points: this.profile.ranked().points } : {}) },
      // The halves are still parting: the match starts under them, so the opening
      // plays through the widening gap rather than after it.
      onFound: (foe) => {
        const live = this.seated ?? undefined;
        this.seated = null;
        this.matchmaking = null;
        this.startMatch(foe, undefined, live);
      },
    });
    this.matchmaking = screen;
    return screen;
  }

  /* -------------------------------------------------------------- REPLAYS */

  /**
   * Watch a stored match back.
   *
   * A page on top of everything, like a match is: the board wants the whole screen, and
   * the deck under it would be showing through a canvas that fills it.
   */
  private watch(log: MatchLog): void {
    if (!canReplay(log)) return;
    this.clearReplay();
    this.syncNav(null);
    this.hideOverlayScreens();
    if (this.deck) this.deck.hidden = true;
    this.replay = new ReplayScreen(this.host, {
      log,
      onBack: () => { this.clearReplay(); this.show("history"); },
    });
  }

  private clearReplay(): void {
    this.replay?.destroy();
    this.replay = null;
  }

  /* --------------------------------------------------------------- MATCH ROOMS */

  /** Into the room with a friend, whichever of the two of them opened it. */
  private openRoom(friend: Person, ask: () => boolean): void {
    if (this.mustUpdate) { this.show("home"); return; }
    if (!ask()) { this.tell("No connection", "The game server could not be reached."); return; }
    this.roommate = friend;
    this.show("room");
  }

  private playOrdinary(): void {
    // The guided tour and the first match are about the board, and there is nothing to choose.
    this.show(this.tour.running || this.walkthrough ? "formation" : "modes");
  }

  /** Leaving the setup screen abandons whatever flow it was opened for. */
  private leaveSetup(): void {
    this.show(this.ranked ? "ranked" : this.weekendRule ? "weekend" : "home");
  }

  /* ------------------------------------------------------------------- INFINITE */

  /** A run of Infinite. It asks nobody for an opponent and pays nothing but a best score. */
  private startClimb(): void {
    if (this.mustUpdate) { this.show("home"); return; }
    this.clearMatch();
    this.hideOverlayScreens();
    this.syncNav(null);
    this.feedback.setMusic("match");
    const { species } = this.choices;
    setFactionColor("you", species, this.profile.lookFor(species));
    this.profile.update((p) => { p.lastSpecies = species; });
    this.online.played("infinite");
    const { best } = this.profile.get().climb;
    this.climb = new InfiniteScreen(this.host, {
      species, mods: this.profile.modsFor(species).you,
      seed: (Date.now() ^ (Math.random() * 0xffffffff)) | 0,
      best,
      play: (cue) => {
        // The run is over: the bed stops for it, as it does at the end of a match.
        if (cue === "lose") this.feedback.setMusic(null);
        this.feedback.play(cue);
      },
      onOver: (end) => {
        this.profile.recordClimb(climbScore(end), end.best, end.most, { tiles: end.tiles });
        this.overlay = this.host.appendChild(buildClimbResult(end, best, {
          onAgain: () => { this.clearOverlay(); this.startClimb(); },
          onChange: () => { this.clearOverlay(); this.show("climbers"); },
          onHome: () => { this.clearOverlay(); this.show("home"); },
        }));
      },
    });
  }

  /**
   * PRACTICE: the 9x9 against the computer, always, whoever else could be found. It goes near
   * no server and is no part of a career: it pays nothing, costs nothing and is not written down.
   */
  private startPractice(): void {
    if (this.mustUpdate) { this.show("home"); return; }
    this.startMatch(undefined, undefined, undefined, practiceLevel(this.profile));
  }

  private clearMatchmaking(): void {
    this.matchmaking?.destroy();
    this.matchmaking = null;
    // Somebody was found and the player walked away before the board opened.
    if (this.seated) { this.online.abandon(this.seated); this.seated = null; }
  }

  /* ---------------------------------------------------------------------- MATCH */

  /**
   * Open a board. `live` is a match against a person, which comes with everything about its
   * opening already settled by the server; otherwise it is all decided here.
   */
  private startMatch(foe?: Opponent, resume?: Resumed, live?: LiveMatch, practice?: PracticeLevel): void {
    if (this.tour.running) this.tour.signal("shape");
    // Whether this match is the tutorial one, decided once: the board is arranged for it
    // and the match screen runs the walkthrough on it. A resumed match is never the
    // tutorial — the walkthrough is not suspended, so there is nothing to pick up.
    const tutorial = !resume && this.walkthrough;
    this.walkthrough = false;
    // "Play again" comes straight back here, so tear the old match down first — otherwise
    // its render loop and timers keep running behind the new one.
    this.clearMatch();
    if (live) this.online.current = live;
    else if (!resume && !tutorial) this.online.played(practice ? "practice" : this.ranked ? "ranked" : this.weekendRule ? "weekend" : "board");
    /** Where this match is written down, and what was written before if it was put down. */
    const shelf = live || resume?.live ? this.heldLive : this.suspended;
    const before = live && shelf.peek()?.live === live.id ? shelf.peek() : resume;
    const opening = live?.setup ?? resume?.setup;
    // THE BED IS SET AFTER THE OLD MATCH IS TORN DOWN, never before. `clearMatch` puts the
    // MENU bed back — that is what a surrender or the card's Home button wants — so asking
    // for the war bed first and clearing second left "Play again" playing menu music over a
    // whole match. Order, not idempotency, is what makes this right.
    this.feedback.setMusic("match");
    this.syncNav(null);          // the nav is hidden during a match
    // A matchmade opponent is fielded as the colony their profile showed: the head on the
    // matchmaking screen has to be the colony that turns up on the board, or the search was
    // showing something it did not mean. Only a match with nobody found rolls one.
    // A resumed match fields exactly the colonies it opened with: the setup is the record
    // (engine/protocol.ts), and a different opponent species would replay a different board.
    const aiSpecies = opening?.species.ai ?? foe?.species ?? rollAISpecies(this.choices.species);
    const friendly = live?.friendly ?? resume?.friendly ?? false;
    /** Played for ranked points, and what the other side has of them. */
    const ranked = live ? (live.ranked ? { theirs: live.foe.points ?? null } : null)
      : resume ? resume.ranked ?? null
        : this.ranked && !tutorial && !practice ? { theirs: foe?.points ?? null } : null;
    const mySpecies = opening?.species.you ?? this.choices.species;
    const map = opening?.map ?? this.choices.map;
    // The one across the board is remembered with the match, so a name and a colony size
    // on the soil do not change under the player between two sittings.
    const seated: Opponent | undefined = live ? { ...live.foe, human: true } : resume?.foe ?? foe;
    const foeLook = SKINS.on && seated?.look ? lookById(seated.look) : null;
    // The skin's palette is part of the colony (engine/skins.ts), so the whole UI takes
    // it — the board, the chips, the buttons. The opponent always fields the basic look:
    // a colony has to read as the species it is, and the one wearing something found is
    // the player's.
    setFactionColor("you", mySpecies, this.profile.lookFor(mySpecies));
    /*
     * ...AND WHEN THE TWO WOULD BE THE SAME COLOUR, THE OTHER SIDE DROPS A SHADE.
     * "A slightly darker version for when same colonies play against each other so there
     * is distinction. Also for each player's perspective they will be the one with main
     * color" — so it is always the opponent that moves, never this player.
     */
    setFactionColor("ai", aiSpecies, foeLook,
      sharePalette(mySpecies, aiSpecies, this.profile.lookFor(mySpecies), foeLook));

    // Player upgrades come from the profile. Campaign equipment and skill are assigned
    // once at opening; a resumed match keeps both verbatim so later purchases cannot alter
    // an existing fight or invalidate its replay.
    // EVERY OPPONENT BUT THE TUTORIAL'S PLAYS NORMAL. A challenge used to take this off
    // `profile.difficulty` — the Settings row that has just been removed — so with nothing
    // able to set it, that read was a save field steering a match with no way to see it,
    // which is the dead-switch fault this screen has been cleaned of twice already. The
    // field stays on the save (a stored match records the difficulty it was played at,
    // platform/suspend.ts); it is simply no longer what decides a new one.
    const difficulty: SuspendDifficulty = resume?.difficulty ?? practice ?? (tutorial ? "easy" : "normal");
    const baseMods = this.profile.modsFor(mySpecies, difficulty);
    // Held rather than inlined: the opponent's nameplate is drawn from it too, and the
    // state's own `rng` has moved on by the time the board is built.
    const seed = opening?.seed ?? ((Date.now() ^ (Math.random() * 0xffffffff)) | 0);
    const campaign = !opening && !tutorial && !seated?.human
      ? this.computer(seated ?? { species: aiSpecies, name: String(seed) })
      : null;
    const mods = opening?.mods ?? (campaign ? {you:baseMods.you, ai:campaign.mods} : baseMods);
    // Counted as the match runs: by the time it ends the surge may have lapsed and the
    // hive handed its tiles back, so the board can no longer say it happened.
    let queensTaken = before?.queens ?? 0;

    /*
     * WHO MOVES FIRST.
     *
     * A coin, off the seed (engine/state.ts) — moving first is worth roughly two to one
     * and the player has had it in every match this game has ever played.
     *
     * TWO EXCEPTIONS, and both are the same one: a SCENARIO is not an opponent. The
     * tutorial's first instruction is a move, so a board where the enemy opens would leave
     * the walkthrough asking for something the player cannot do; and a challenge is a fixed
     * position judged against an objective, so a coin would quietly make the same challenge
     * a different difficulty on different days.
     */
    const first: Player = opening?.first
      ?? (tutorial ? "you" : startsFirst(seed));
    // Named rather than rolled inline: a record has to carry the enemy's formation too, or
    // replaying it opens a different board (engine/protocol.ts).
    const enemyShape = opening?.aiShape ?? START_SHAPES[rollShape()];
    const myShape = opening?.shape ?? START_SHAPES[this.choices.shape];
    // EVERYTHING NEEDED TO REBUILD THIS OPENING, in one place — it is what the history
    // entry is written from, and what a suspended match is resumed from. A resumed one
    // brings its own back verbatim rather than rebuilding a matching copy: two spellings
    // of one opening is two boards waiting to disagree.
    const rule = tutorial || practice ? null : this.weekendRule;
    const setup: MatchSetup = opening ?? {
      rulesVersion: 2,
      ...(rule ? { rule } : {}),
      map,
      species: { you: mySpecies, ai: aiSpecies },
      seed,
      shape: myShape,
      // The enemy picks its own formation, so the board never opens as a perfect mirror of
      // your own corner. Both sides still get exactly five tiles and identical income.
      aiShape: enemyShape,
      mods,
      first,
      // Practice is equipped like any other opponent and plays at the level that was asked for.
      ...(campaign && !practice ? { aiControl: { ...campaign.control, style: STYLES[(seed >>> 0) % STYLES.length] } } : {}),
    };
    const state = live?.board ?? resume?.state ?? createGame({
      map,
      species: { you: mySpecies, ai: aiSpecies },
      shape: myShape,
      aiShape: enemyShape,
      mods,
      seed,
      first,
      ...(setup.rule ? { rule: setup.rule } : {}),
    });

    // A first match played straight cannot teach the game: the Hive sleeps for ten turns
    // and five tiles of three soldiers cannot crack anything. The tutorial is played on an
    // arranged board where every lesson is available on turn one.
    if (tutorial) arrangeTutorial(state);

    if (!resume) {
      // A NEW MATCH REPLACES THE OLD ONE. Cleared here rather than left to the first move,
      // or an app closed on turn one would reopen offering the match before this one.
      if (!before && !practice) shelf.clear();
      this.profile.update((p) => {
        p.lastSpecies = this.choices.species;
        p.lastShape = this.choices.shape;
      });
    }

    // THE MATCH IS PUT DOWN BEFORE IT IS PLAYED, and rewritten after every move.
    //
    // Written from the screen's own record rather than from anything derived, so the board
    // it is resumed onto is the board the player actually left (platform/suspend.ts). The
    // tutorial is never suspended: it is a walkthrough with an overlay counting through it,
    // and half of one is not something to hand back to anybody.
    const keep = (): void => {
      if (tutorial || practice) return;
      const held = this.match;
      if (!held) return;
      shelf.save({
        setup,
        ...(live ? { live: live.id } : resume?.live ? { live: resume.live } : {}),
        ...(friendly ? { friendly } : {}),
        ...(ranked ? { ranked } : {}),
        moves: [...held.record],
        playedMs: held.playedMs,
        queens: queensTaken,
        turn: state.turn,
        difficulty,
        ...(seated ? { foe: {
          name: seated.name, species: seated.species,
          colony: seated.colony, human: seated.human,
          ...(seated.avatar ? { avatar: seated.avatar } : {}),
          ...(seated.look ? { look: seated.look } : {}),
        } } : {}),
        at: Date.now(),
      });
    };

    this.hideOverlayScreens();
    // AND THE DECK, which is not one of them.
    //
    // A match reached through the setup flow was already over a hidden deck, because
    // `show()` hides it for any page. A CHALLENGE is not: `startChallenge` goes straight
    // here from the Challenges tab, so the strip stayed on screen underneath the board —
    // and `.challist` sat on top of the action bar, which made End turn, the ability and
    // Surrender unpressable. Measured in a browser: `elementFromPoint` at the centre of
    // the End turn button returned the challenge list.
    if (this.deck) this.deck.hidden = true;

    const me = this.profile.get();

    this.match = new MatchScreen(this.host, {
      feedback: this.feedback,
      state,
      mods,
      // WHO IS ACROSS THE BOARD — the one the search seated, so the plate on the soil is
      // the profile the player just watched the reel stop on. A match with nobody found
      // (the tutorial, a challenge) names no one.
      // Practice says who it is against beside the tip, and the computer has no troops to show.
      plates: practice ? { you: { name: me.name, colony: me.colony } } : seated && {
        you: { name: me.name, colony: me.colony },
        ai: { name: seated.name, colony: seated.colony },
      },
      // The player's colony wears what they chose; the opponent always fields the basic
      // look, so it reads as the species it is. It reaches the nest's shape on the board
      // and, through the palette above, every tile the colony holds.
      looks: { you: this.profile.lookFor(mySpecies), ...(foeLook ? { ai: foeLook } : {}) },
      // THE GROUND IS THE REGION THE COLONY HAS CLIMBED TO (ui/regions.ts). Read here
      // because the match screen does not know the profile exists — and read from the
      // COLONY, so a match resumed after a chapter was gained is played on the new one.
      ground: groundFor(chapterOf(me.colony)),
      // The same mods must drive combat, or Mandible/Cuticle research would show up in the
      // income readout but do nothing in a fight.
      ctx: { mods },
      rule: WEEKENDS.find((w) => w.rule === setup.rule),
      // Tutorials and fixed scenarios retain their own controls. Regular opponents use
      // the chapter policy saved with the opening; old matches retain their named profile.
      difficulty,
      aiControl: setup.aiControl,
      map,
      // Picked back up rather than started: the board is already the one it left off on,
      // so this is the moves that got it there and the clock already spent on them.
      ...(resume || live?.moves.length
        ? { resumed: { moves: live?.moves ?? resume?.moves ?? [], playedMs: before?.playedMs ?? 0 } } : {}),
      live,
      onLost: (why) => this.loseLine(why),
      // Every accepted move rewrites the suspension, which is what makes closing the app
      // mid-turn survivable.
      onProgress: keep,
      // The meta walk ends on the button that got us here, so the match picks the tutorial
      // up and finishes it. A player who skipped has `tourSeen` written already.
      tutorial,
      tour: this.tour,
      tourFrom: this.metaSteps().length,
      onTutorialDone: () => this.tutorialSeen(),
      ...(practice ? { practice: {
        level: practice, onLevel: (level: PracticeLevel) => this.profile.update((p) => { p.difficulty = level; }),
      } } : {}),
      onAbilityCast: (kind) => {
        if (practice || friendly) return;
        this.profile.update((p) => {
          p.stats.abilities++;
          if (kind === "tunnel") p.stats.tunnels++;
        });
        this.profile.questProgress("ability");
        if (kind === "tunnel") this.profile.questProgress("tunnel");
      },
      onEvents: (events) => {
        if (practice || friendly) return;
        scoreQuestEvents(this.profile, events);
        // The Hive is taken during a match, not at the end of one, so it has to be counted
        // as it happens — by the time the card is up the surge may already have lapsed.
        queensTaken += events.filter(
          (e) => e.type === "hiveCaptured" && e.owner === "you").length;
      },
      onExit: (winner, reason, played) => {
        if (practice) {
          const recap = { turns: state.turn, played, youArmy: armyOf(state, "you"), species: mySpecies, reason };
          this.overlay = this.host.appendChild(buildPracticeResult(winner, recap, PRACTICE_LEVELS[practiceLevel(this.profile)], {
            onAgain: () => { this.clearOverlay(); this.startPractice(); },
            onChangeColony: () => { this.clearOverlay(); this.show("practice"); },
            onHome: () => { this.clearOverlay(); this.show("home"); },
          }));
          return;
        }
        // A FINISHED MATCH IS NOT A SUSPENDED ONE. Cleared before anything is paid: a
        // settlement that threw would otherwise leave a decided match on the home screen
        // offering to be played again, and it would pay twice.
        shelf.clear();
        const online = live?.id ?? resume?.live;
        if (online) this.online.seen(online);
        // Friends could hand each other wins all day, so what they play for is the score between them.
        if (friendly) {
          const recap = { turns: state.turn, played, youArmy: armyOf(state, "you"), species: mySpecies, reason };
          const rival = this.online.circle.friends.find((f) => f.id === live?.foe.id || f.name === seated?.name);
          const room = !!this.online.party;
          this.overlay = this.host.appendChild(buildFriendlyResult(winner, recap,
            rival && scoreline(rival) ? `You ${scoreline(rival)} ${rival.name}` : seated?.name ?? "", {
              again: room ? "Back to the room" : "Friends",
              onAgain: () => { this.clearOverlay(); this.show(room && this.online.party ? "room" : "friends"); },
              onHome: () => { this.clearOverlay(); this.show("home"); },
            }));
          return;
        }
        // The settlement is its own subject and lives in its own file: the career, the
        // match record and the quest progress all move together and in an order that
        // matters (ui/settle.ts). What stays here is putting the card up.
        const recap = settleMatch({
          store: this.profile,
          state,
          winner,
          reason,
          playedMs: played,
          queens: queensTaken,
          map,
          species: mySpecies,
          ranked: ranked ?? undefined,
          foe: {
            species: aiSpecies,
            name: seated?.name ?? "",
            human: seated?.human ?? false,
          },
          record: {
            setup,
            moves: [...(this.match?.record ?? [])],
          },
        });
        // Another one is another of the same, for a match that was picked back up as well.
        this.ranked = !!ranked;
        this.showResult(winner, recap);
      },
    });
    /*
     * AND IT IS WRITTEN DOWN AT ONCE, not left to the first move.
     *
     * `keep` is otherwise `onProgress`, so a RESUMED match carried the record it was
     * resumed from — leave stamp and all — until the player next moved. Come back inside
     * the window, think for a minute, and a killed app would forfeit a match the player
     * had actually returned to. Rewriting here is what clears the stamp, because the
     * record a match being played writes never has one (platform/suspend.ts).
     */
    keep();
    // AND THE AWAY CLOCK IS STOPPED. A resumed match carries the record it was resumed
    // from, leave stamp and all; the player is demonstrably here, so it goes.
    if (!practice) shelf.arrive();
    this.match.start();
  }

  /** A match against a person that cannot go on. Neither kind of ending is a defeat. */
  private loseLine(why: "offline" | "gone"): void {
    if (why === "gone") this.heldLive.clear();
    this.show("home");
    if (why === "gone") this.tell("The match was cancelled", "Nothing was lost.");
    else this.tell("Connection lost", "The result will be settled when you are back online.");
  }

  private clearMatch(): void {
    // Back to the menu bed the moment the board goes away — a surrender, the result card's
    // Home, or the router being sent anywhere else mid-match.
    if (this.match || this.climb) this.feedback.setMusic("menu");
    this.match?.destroy();
    this.match = null;
    this.climb?.destroy();
    this.climb = null;
    this.online.current = null;
  }

  /* --------------------------------------------------------------------- RESULT */

  /**
   * The result card.
   *
   * Three blocks, in the order the player cares about them: what happened, what it PAID,
   * and what the match looked like. The rewards came first only after the card was seen on
   * a phone — the old one led with four cramped facts and mentioned XP last, while the two
   * numbers that actually move the player forward, the colony and mycelium, were not on it
   * at all.
   */
  /**
   * Put the result card up. The card is built elsewhere (ui/result.ts); the shell owns
   * where it goes and what its buttons do, which is the only part that is the shell's.
   */
  private showResult(winner: Player | null, recap: Recap): void {
    const ov = buildResultCard(winner, recap, {
      // Another match is another opponent: "play again" goes back through the search
      // rather than re-seating whoever was just beaten.
      onAgain: () => { this.clearOverlay(); this.findOpponent(); },
      onChangeColony: () => { this.clearOverlay(); this.show("formation"); },
      onHome: () => { this.clearOverlay(); this.show("home"); },
    });
    this.host.appendChild(ov);
    this.overlay = ov;
  }

  private clearOverlay(): void {
    const closed = this.overlay !== null;
    this.overlay?.remove();
    this.overlay = null;
    if (closed) queueMicrotask(() => { this.presentUpdate(); this.presentHomeGain(); });
  }

}

/*
 * `syncFabs` STOOD HERE and is gone. It sized the three floating buttons and stacked them
 * down the right edge by measuring `.tophead`'s bottom at runtime, because the legacy
 * build does — and because they were `position: absolute`, which is what made a
 * measurement necessary at all. They are a flex column inside the header block now
 * (`App.homeBar`), so the browser does it. Written down rather than left as a hole,
 * because the rule it enforced is still true and now costs nothing: the buttons sit
 * UNDER the bar, and anything added to that block pushes them down instead of landing
 * beneath them where no tap can reach it.
 */

/**
 * The line under the result title. The legacy build words each ending differently, and the
 * wording is the only place the *reason* a match ended is ever stated.
 */

/** Why a challenge came to nothing, in a line. */

