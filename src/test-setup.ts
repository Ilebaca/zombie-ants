/**
 * What a test file leaves on the page is taken off it while there is still a page. A popup watches
 * for its screen going, and one that only heard of it after jsdom had gone stopped the whole run.
 */
import { afterAll } from "vitest";

afterAll(async () => {
  if (typeof document === "undefined") return;
  document.body?.replaceChildren();
  // Whatever is watching is told on a microtask, and what that takes away can be watched too.
  for (let i = 0; i < 5; i++) await Promise.resolve();
});
