/** Platform surface: storage, profile and progression. */
export { BUILD } from "./build";
export { catchCrashes, resetCrash } from "./crash";
export { dropSplash, hideSplash, resetSplash } from "./splash";
export { goOffline, resetOffline } from "./offline";
export { CapacitorStore, isNative, loadNative } from "./native";
export { onHardwareBack } from "./back";
export { onAwake } from "./awake";
export type { BackHandler } from "./back";
export { MemoryStore, defaultStore, readJson, writeJson } from "./storage";
export type { KeyValueStore } from "./storage";
export {
  PROFILE_KEY, ProfileStore, defaultProfile, normalise, modsFrom, matchXp, DAILY_GIFT,
  MATCH_MYCEL, TOUR_VERSION,
} from "./profile";
export type {
  ChamberId, ChestPrize, Equipped, GranaryState, HatchPrize, Profile, Research, Stats,
} from "./profile";
export {
  NEWS, agoOf, majorSince, newsFeed, newsLatestAt, unreadNews,
} from "./news";
export type { NewsArt, NewsPost, NewsTag } from "./news";
export { FRIEND_MAX } from "./friends";
export type { Friend, Person, Rivalry } from "./friends";
export {
  DIVINE, LEAGUES, inSeason, kitOf, numeral, placeName, placeOf, rankedScore, rungOf, leagueOf, DIVINE_STEP, rivalPoints, seasonLeft, seasonOf, startAfter, strengthOf, wantsPerson,
} from "./ranked";
export type { League, LeagueId, Place, Ranked } from "./ranked";
export { rankFace, rankFaceId } from "./rank-face";
export type { RankFace } from "./rank-face";
export { WEEKLY, WEEK_WINS, rankPrize, weekWins } from "./rank-prizes";
export type { RankPrize } from "./rank-prizes";
export { placesOn, scoreFor, weekLeft, weekOf } from "./standings";
export type { Board, Period, Placed, PlayedWeek, RealStandings, Standing } from "./standings";
export { OnlineClient } from "./online/client";
export { LiveMatch } from "./online/live-match";
export { loadoutFrom } from "./online/loadout";
export { Online } from "./online/service";
export type { Entry, Foe, Invite, MatchOver, Party } from "./online/wire";
export {
  FAQ, LocalSupportGateway, SUPPORT_EMAIL, TICKET_KINDS, TICKET_MAX, mailLink,
} from "./support";
export type { FaqEntry, SupportGateway, Ticket, TicketKind } from "./support";
export {
  CHAMBERS, CHAMBER_UNLOCK_AT, DEFAULT_SPECIES, HORIZONS, RESEARCH_TOTAL_MAX,
  SPECIES_NOTES, SPECIES_ORDER, SPECIES_UNLOCK, TIERS, tierOf,
} from "./catalogue";
export type { ChamberDef, GainDef, Horizon, Tier } from "./catalogue";
export {
  HONEY_CHAPTERS, HONEY_STOP, REGIONS, REGION_CHAPTERS, ROAD_CHAPTERS, ROAD_CHAPTER_STOPS, ROAD_FIRST, ROAD_GROWTH,
  ROAD_LAST, ROAD_STOPS, chapterAt, chapterOf, freeReward, isChapterEnd, isPassKey, passReward,
  regionName, regionOf, rewardFor, rewardText, roadColony, roadKey, roadStops, rungOfChapter,
  stopColony, stopReached,
} from "./road";
export {
  COLONY_LOSS_SHARE, COLONY_START, COLONY_TAPER, COLONY_WIN, compact, exact,
  grownColony, losses, winnings,
} from "./colony";
export type { RoadReward, RoadStop, RoadTrack } from "./road";
export { CHESTS, chestById, chestFloor, rollChest } from "./chests";
export type { Chest, ChestId, ChestRoll } from "./chests";
export { areaUnlocks } from "./unlocks";
export type { AreaUnlocks } from "./unlocks";
export {
  LocalMatchmaker, SEARCH_MS, reelOf,
} from "./matchmaking";
export type { Opponent } from "./matchmaking";
export {
  GRANARY_LEVELS, GRANARY_MAX, GRANARY_STORE, granaryFillsIn, granaryFull, granaryLevel,
  granaryNext, granaryRate, granaryHourPct, granaryStored,
} from "./granary";
export type { GranaryLevel } from "./granary";
export { SilentFeedback, WebFeedback, makeFeedback } from "./feedback";
export { UNLOCK_PARTS } from "./feedback";
export type { Cue, Feedback, Track } from "./feedback";
export {
  FUSE_COST, FUSE_DEALS, FUSE_FUEL, LARVA_MYCEL, fuseDeal, nextTier,
} from "./exchange";
export { defaultName, isNamed, nameKey } from "./names";
export { LEGACY_ID, LocalAccounts, cleanName, keyFor } from "./accounts";
export {
  askToPersist, installSteps, isInstalled, isIos, saveRisk, storageIsDurable,
} from "./persistence";
export type { SaveRisk } from "./persistence";
export type { Account, AccountService } from "./accounts";
export { scoreQuestEvents } from "./scoring";
export { DemoGateway, SHOP_PRODUCTS, onSale, productById, productForSpecies, savingOf } from "./purchases";
export type { Grant, Product, ProductKind, PurchaseGateway, PurchaseResult } from "./purchases";
export {
  QUESTS_PER_DAY, QUEST_POOL, QUEST_REFRESH_COST, QUEST_SWEEP_BONUS, dayIndex, isClaimable, isComplete,
  levelProgress, levelReward, matchCredit, msUntilRollover, questDef, questTroops, rollQuests,
  unclaimedLevels, xpForLevel,
} from "./quests";
export type {
  LevelProgress, QuestDef, QuestEligibility, QuestFacts, QuestKind, QuestReward, QuestState,
} from "./quests";
export { NO_WEEKEND, WEEKENDS, WEEKEND_STEPS, weekendAt, weekendOwed } from "./weekend";
export type { Weekend, WeekendDef, WeekendState } from "./weekend";
export { DISCONNECT_MS, SuspendStore, liveKey, suspendKey } from "./suspend";
export type { Resumed, MatchStanding, SuspendDifficulty, SuspendFoe, Suspended } from "./suspend";
export { HISTORY_MAX, RECORD_MAX_MOVES, addToHistory, canReplay, fitRecord, outcomeOf } from "./history";
export type { MatchLog } from "./history";
export { BACKUP_TAG, BACKUP_VERSION, checksum, exportProfile, importProfile } from "./backup";
export type { ImportFailure, ImportResult } from "./backup";
export {
  ATK_CAP, DEF_CAP, HATCH_COST, LUCK_CAP, TRAITS, TRAITS_CHAPTER, TRAIT_SLOTS, TRAIT_TIER,
  TRAIT_TIERS, WIN_LARVA, combine, effectFigure, effectText, fitsScope, itemDef, markOf,
  rollDrop, rollTier, rollTrait, scopeName, tierOdds, totalsOf, traitDef, traitsFor,
  SLOT_STEP, slotChapter, slotOpen, slotsOpen,
  byRarity,
} from "./traits";
export { SKINS, SKIN_TIERS, lockedLooks, rollSkin, skinProgress, skinTier } from "./skins";
export {
  AVATAR_IDS, HATCH_AVATAR_TIERS, HATCH_AVATAR_CHANCE, hatchAvatarTier, rollHatchAvatar, DEFAULT_AVATAR, FREE_AVATARS, HATCH_AVATARS, ROAD_AVATARS,
  avatarName, avatarProgress, avatarTier, faceOf, isAvatar, isFreeAvatar, lockedAvatars, roadAvatar,
  rollAvatar,
} from "./avatars";
export type {
  Drop, TraitDef, TraitItem, TraitKind, TraitScope, TraitTier, TraitTierDef, TraitTotals,
} from "./traits";

export { campaignChapter, campaignOpponent } from "./campaign-ai";
export type { CampaignOpponent, Fielded } from "./campaign-ai";
