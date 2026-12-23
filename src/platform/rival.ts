/**
 * WHAT A COMPUTER OPPONENT CALLS ITSELF (matchmaking.ts).
 *
 * Players do not all name themselves the same way, so neither do these: a first name, an
 * ant word, two words run together, a number nobody chose carefully, all in lower case.
 * One pattern repeated is the first thing that gives a computer away.
 */
const FIRST = [
  "Luka", "Marko", "Ana", "Mia", "Leo", "Nina", "Tom", "Emma", "Max", "Sara", "Ivan", "Lena",
  "Noah", "Eva", "Hugo", "Maja", "Omar", "Lina", "Diego", "Zoe", "Kenji", "Yuki", "Aria", "Finn",
  "Jonas", "Petra", "Rafa", "Elif", "Tariq", "Ines", "Milo", "Vera", "Oskar", "Ravi", "Nora", "Theo",
];
const ANT = [
  "Mandible", "Formica", "Stinger", "Tunnel", "Brood", "Crawler", "Antenna", "Chitin", "Pincer",
  "Mound", "Drone", "Carapace", "Colony", "Worker", "Soldier", "Larva", "Swarm", "Nest", "Hive", "Spore",
];
const FLAIR = [
  "Dark", "Tiny", "Mad", "Iron", "Silent", "Lazy", "Lucky", "Red", "Night", "Wild", "Sir", "Angry",
  "Royal", "Fast", "Old", "Frost", "Crazy", "Sneaky", "Big", "Golden",
];
const THING = [
  "Queen", "King", "Wolf", "Boss", "Hunter", "Fox", "Panda", "Storm", "Knight", "Ninja", "Bear", "Ghost",
  "Pilot", "Tiger", "Potato", "Raven", "Rocket", "Viper", "Captain", "Wizard",
];

/** A name of at most eighteen characters, like any player's. */
export function rivalName(rand: () => number): string {
  const pick = (from: readonly string[]): string => from[Math.floor(rand() * from.length)] as string;
  const digits = (): string => (rand() < 0.4 ? String(Math.floor(rand() * 10))
    : rand() < 0.6 ? String(10 + Math.floor(rand() * 90)) : String(1985 + Math.floor(rand() * 28)));
  const roll = rand();
  let name = roll < 0.24 ? pick(FIRST) + (rand() < 0.65 ? digits() : "")
    : roll < 0.46 ? pick(FLAIR) + pick(rand() < 0.5 ? ANT : THING)
      : roll < 0.62 ? pick(ANT) + pick(THING)
        : roll < 0.76 ? `${pick(FIRST)}_${pick(rand() < 0.5 ? ANT : THING)}`
          : roll < 0.9 ? pick(rand() < 0.5 ? ANT : THING) + digits()
            : `${pick(FLAIR)} ${pick(THING)}`;
  if (rand() < 0.3) name = name.toLowerCase();
  return name.slice(0, 18);
}
