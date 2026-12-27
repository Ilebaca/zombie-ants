/**
 * PEOPLE. A friend is a real player on the server and nothing else: the lists live there
 * (server/people.ts), and `online/service.ts` is how a phone reads and changes them.
 */
import type { SpeciesId } from "../engine";

/** Another player, as anybody else sees them. */
export interface Person {
  /** Their id on the server. It says nothing about them. */
  id: string;
  name: string;
  colony: number;
  species: SpeciesId;
  /** Their selected player avatar. */
  avatar?: string | null;
}

/** Whether they have the game open right now, and whether they are busy with a match in it. */
export type Status = "online" | "playing" | "offline";

/** What two players have done to each other, from the chair of whoever is asking. */
export interface Rivalry {
  won: number;
  lost: number;
  /** The last few, newest first: true is a win. */
  form: boolean[];
  /** When the last one ended, or null when there has never been one. */
  last: number | null;
}

export interface Friend extends Person, Rivalry {
  since: number;
  status: Status;
  /** When they were last here. */
  seen: number;
}

/** How many results a friend's page looks back on. */
export const FORM = 10;

/** How many a search hands back at once: a page, not a phone book. */
export const FRIEND_RESULTS = 12;

/** A colony can hold this many friends. A cap is a design decision, not a limitation. */
export const FRIEND_MAX = 50;
