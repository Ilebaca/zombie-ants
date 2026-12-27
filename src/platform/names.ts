/**
 * WHAT A COLONY IS CALLED, and when two names are the same one.
 *
 * Every name belongs to one player. The server is the only judge of that (server/people.ts);
 * what is here is what both ends have to agree on to talk about it.
 */

/** What a colony is called before anybody names it. Nobody is ever called only this. */
const NOBODY_YET = "Commander";

/** Two names with the same key are one name: capitals and spaces do not make another. */
export const nameKey = (name: string): string => name.normalize("NFKC").toLowerCase().replace(/[\p{C}\s]/gu, "");

/** Whether somebody has chosen this, or it is only what stands where a name would. */
export const isNamed = (name: string): boolean => {
  const key = nameKey(name);
  return !!key && key !== nameKey(NOBODY_YET);
};

/** The name of a player who has not chosen one: Commander48213. */
export const defaultName = (rand: () => number = Math.random): string =>
  NOBODY_YET + String(10_000 + Math.floor(rand() * 90_000));

/** The nearest name to this one that nobody has, by putting a number after it. */
export function spareName(wanted: string, taken: (name: string) => boolean, rand: () => number = Math.random): string {
  for (let tries = 0; ; tries++) {
    // Short numbers first, and longer ones for a name half the world wants.
    const digits = String(Math.floor((1 + 9 * rand()) * 10 ** (tries < 5 ? 2 : 4)));
    const name = isNamed(wanted) ? wanted.slice(0, 18 - digits.length).replace(/[\uD800-\uDBFF]$/, "").trim() + digits : defaultName(rand);
    if (!taken(name)) return name;
  }
}
