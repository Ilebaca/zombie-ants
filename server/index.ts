/**
 * The game server. `PORT` and `DATA_DIR` are the only two things it is told.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { rulesId } from "../src/engine";
import { Lobby } from "./lobby";
import { People } from "./people";
import { serve } from "./sockets";

const port = Number(process.env.PORT ?? 8080);
const dir = process.env.DATA_DIR ?? "data";
mkdirSync(dir, { recursive: true });

const people = new People(join(dir, "people.db"));
people.prune();
setInterval(() => people.prune(), 86_400_000).unref();
const running = await serve(new Lobby(people), port);
console.warn(`zombie ants server on ${port}, rules ${rulesId()}`);

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => { void running.close().then(() => process.exit(0)); });
}
