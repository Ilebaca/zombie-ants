/** How hard the computer plays in practice, which is changed on the board and nowhere else. */
import type { ProfileStore } from "../platform";

export const PRACTICE_LEVELS = { easy: "Easy", normal: "Normal", hard: "Hard" } as const;
export type PracticeLevel = keyof typeof PRACTICE_LEVELS;

/** The one last chosen, on a save that may hold a harder one from an older build. */
export function practiceLevel(profile: ProfileStore): PracticeLevel {
  const { difficulty } = profile.get();
  return difficulty === "impossible" ? "hard" : difficulty;
}

/** The one after it, and round again. */
export function nextLevel(level: PracticeLevel): PracticeLevel {
  const all = Object.keys(PRACTICE_LEVELS) as PracticeLevel[];
  return all[(all.indexOf(level) + 1) % all.length] ?? "normal";
}
