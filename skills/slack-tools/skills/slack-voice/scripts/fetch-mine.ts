#!/usr/bin/env bun
/**
 * Collect your own Slack messages (search.messages from:me, newest first).
 * Usage: bun run fetch-mine.ts [pages=30] [start=1] [--append]
 * Writes <data>/raw.jsonl (100 messages per page, ~3.5s between pages).
 */
import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dataDir, slackGet, userToken } from "./lib";

const args = process.argv.slice(2).filter((a) => a !== "--append");
const append = process.argv.includes("--append");
const pages = Number(args[0] ?? 30), start = Number(args[1] ?? 1);
const out = join(dataDir(), "raw.jsonl");
if (!append) writeFileSync(out, "");
const token = userToken();
let n = 0;
for (let page = start; page < start + pages; page++) {
  const d = await slackGet("search.messages", { query: "from:me", count: "100", page: String(page), sort: "timestamp", sort_dir: "desc" }, token);
  for (const m of d.messages.matches)
    appendFileSync(out, JSON.stringify({ ts: m.ts, channel: m.channel?.name ?? m.channel?.id, text: m.text, permalink: m.permalink }) + "\n");
  n += d.messages.matches.length;
  process.stderr.write(`page ${page}/${d.messages.paging.pages}: ${n} messages\n`);
  if (page >= d.messages.paging.pages) break;
  await Bun.sleep(3500);
}
console.log(`${n} messages → ${out}`);
