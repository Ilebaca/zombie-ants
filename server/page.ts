/** The numbers, on a page only somebody with the password can open. */
import { createHash, timingSafeEqual } from "node:crypto";
import type { Report } from "./stats";

/** Shorter than this is not a password, and the page stays shut. */
export const KEY_LEAST = 16;

const digest = (text: string): Buffer => createHash("sha256").update(text).digest();

/** Whether a browser's `Authorization` header carries the password. The name typed is not looked at. */
export function mayLook(header: string | undefined, key: string | undefined): boolean {
  if (!key || key.length < KEY_LEAST || !header?.startsWith("Basic ")) return false;
  const typed = Buffer.from(header.slice(6), "base64").toString();
  return timingSafeEqual(digest(typed.slice(typed.indexOf(":") + 1)), digest(key));
}

const DEVICES: Record<string, string> = { web: "Web", android: "Android", ios: "iPhone" };
const MODES: Record<string, string> = {
  board: "9×9", together: "9×9 between two real players", weekend: "Wild Weekend", practice: "Practice", infinite: "Infinite", ranked: "Ranked",
};
const n = (value: number): string => value.toLocaleString("en-US");
const share = (value: number | null): string => (value === null ? "–" : `${Math.round(value * 100)}%`);

export function statsPage(report: Report, now: { online: number; matches: number }): string {
  const tile = (what: string, value: string): string => `<div><b>${value}</b><span>${what}</span></div>`;
  const tiles = (title: string, ...all: string[]): string => `<h2>${title}</h2><section>${all.join("")}</section>`;
  const list = (counts: Record<string, number>, names: Record<string, string>): string[] =>
    Object.entries(counts).filter(([k]) => names[k]).map(([k, v]) => tile(names[k] as string, n(v)));
  const most = Math.max(1, ...report.days.map((d) => d.active));
  const rows = report.days.map((d) => `<tr><td>${d.day}</td><td><i style="width:${(100 * d.active) / most}%"></i>${n(d.active)}</td>`
    + `<td>${n(d.joined)}</td><td>${n(d.peak)}</td><td>${n(d.played)}</td></tr>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Zombie Ants numbers</title>
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="60">
<style>
:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0 auto;max-width:860px;padding:24px 16px 48px;background:#1a1c23;color:#fff6e4;font:16px/1.4 system-ui,sans-serif}
h1{margin:0;font-size:24px}h2{margin:28px 0 10px;font-size:16px;color:#b9bdc9}p{margin:6px 0 0;color:#9aa0ad;font-size:14px}
section{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px}section div{padding:14px;border-radius:12px;background:#2a2c36}
section b{display:block;font-size:26px;font-variant-numeric:tabular-nums}section span{color:#b9bdc9;font-size:14px}
.scroll{overflow-x:auto}table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}th,td{padding:8px 10px;text-align:right;white-space:nowrap;border-bottom:1px solid #2f323d}
th{color:#b9bdc9;font-size:14px}th:first-child,td:first-child{text-align:left}td{position:relative}td i{position:absolute;inset:5px auto 5px 0;border-radius:4px;background:#2f6d12;z-index:-1}
</style></head><body><h1>Zombie Ants</h1><p>Real players only. Days are in UTC. This page refreshes itself every minute.</p>
${tiles("Right now", tile("online", n(now.online)), tile("matches between real players", n(now.matches)))}
${tiles("Active players", tile("today", n(report.active.day)), tile("last 7 days", n(report.active.week)), tile("last 30 days", n(report.active.month)), tile("all players", n(report.players)))}
${tiles("New players", tile("today", n(report.joined.day)), tile("last 7 days", n(report.joined.week)), tile("last 30 days", n(report.joined.month)))}
${tiles("Came back", tile("the next day", share(report.kept.d1)), tile("a week later", share(report.kept.d7)), tile("a month later", share(report.kept.d30)))}
${tiles("Playing on, last 30 days", ...list(report.devices, DEVICES))}
${tiles("Games started, last 30 days", ...list(report.played, MODES))}
<h2>Day by day</h2><div class="scroll"><table><tr><th>Day</th><th>Active</th><th>New</th><th>Most at once</th><th>Games</th></tr>${rows}</table></div>
</body></html>`;
}
