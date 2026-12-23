/**
 * Which build this is.
 *
 * `__BUILD__` is replaced at bundle time (see vite.config.ts) with the commit it was built
 * from. Under the test runner and anywhere the define is missing it falls back, so nothing
 * here can ever throw on a missing global.
 */
declare const __BUILD__: string | undefined;
declare const __RULES__: string | undefined;

export const BUILD: string = typeof __BUILD__ === "string" ? __BUILD__ : "dev";

/**
 * Which rules this bundle plays by (engine/rules-id.ts), for the server to compare with its
 * own. Worked out while building: it plays a few hundred turns to find out, and a phone has
 * better things to do on the way to its home screen.
 */
export const RULES: string = typeof __RULES__ === "string" ? __RULES__ : "dev";
