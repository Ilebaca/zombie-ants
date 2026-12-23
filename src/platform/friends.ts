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

export interface Friend extends Person {
  since: number;
  /** Whether they have the game open right now. */
  online: boolean;
}

/** How many a search hands back at once: a page, not a phone book. */
export const FRIEND_RESULTS = 12;

/** A colony can hold this many friends. A cap is a design decision, not a limitation. */
export const FRIEND_MAX = 50;
