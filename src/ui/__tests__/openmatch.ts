/**
 * OPEN A MATCH THE WAY A PLAYER DOES — the one helper, shared by every test that needs
 * a board on screen rather than a board under test.
 *
 * Four test files used to reach the Challenges tab and press a scripted position's Play,
 * because that route went straight to `startMatch` and skipped the five-second opponent
 * search (`ui/matchmaking.ts`). The ladder is gone, so they go through the ORDINARY flow
 * — which is also the only flow there is now, and therefore the only one worth standing
 * these tests on.
 *
 * It needs FAKE TIMERS, because the search really does wait: five seconds of decoration
 * would have to be rewritten the day it is real, so it waits even here.
 */
import { vi } from "vitest";

/** Walk home → the 9x9 → formation → colony → the search, and land on the board. */
export async function openMatch(host: HTMLElement): Promise<void> {
  host.querySelector<HTMLButtonElement>(".playbtn")?.click();
  host.querySelector<HTMLButtonElement>("#modeBoard")?.click();
  host.querySelector<HTMLButtonElement>("#setupGo")?.click();
  host.querySelector<HTMLButtonElement>("#setupGo")?.click();
  // The search, the hold on the seated opponent, and the halves parting.
  await vi.advanceTimersByTimeAsync(9000);
}

/*
 * THERE IS NO SYNCHRONOUS VERSION, and there cannot be.
 *
 * The opponent search is a PROMISE (`Matchmaker.find`), so landing on the board needs
 * microtasks to run as well as timers — and `advanceTimersByTime` flushes timers only.
 * A sync helper advanced the clock, returned, and left every caller asserting against a
 * matchmaking screen. Callers are async instead, which is what the flow is.
 */
