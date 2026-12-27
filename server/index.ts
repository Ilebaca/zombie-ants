/**
 * The game server. It is told `PORT`, `DATA_DIR`, and `STATS_KEY`, the password to /stats.
 */
import { mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { rulesId } from "../src/engine";
import { Lobby } from "./lobby";
import { People } from "./people";
import { serve } from "./sockets";

const port = Number(process.env.PORT ?? 8080);
const dir = process.env.DATA_DIR ?? "data";
mkdirSync(dir, { recursive: true });

const people = new People(join(dir, "people.db"));
/** Once a day: let go of who has left, and put a copy by. The last seven are kept. */
const daily = (): void => {
  people.prune();
  const copy = join(dir, `copy-${new Date().getUTCDay()}.db`), fresh = `${copy}.${Date.now()}`;
  people.copyTo(fresh);
  renameSync(fresh, copy);
};
daily();
setInterval(daily, 86_400_000).unref();
const running = await serve(new Lobby(people), port, undefined, process.env.STATS_KEY);
console.warn(`zombie ants server on ${port}, rules ${rulesId()}`);

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => { void running.close().then(() => process.exit(0)); });
}
