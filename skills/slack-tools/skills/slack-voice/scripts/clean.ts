#!/usr/bin/env bun
/**
 * raw.jsonl → mine.json, train.md, tests/real/*.md, tests/meta.json
 * Drops pasted code/quotes/links/mentions, messages under 15 Hangul chars, and messages that look AI-written.
 * Test messages come from the oldest 25% and are left out of train.md.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dataDir, hangulCount, isAiLike, pickTests, resetTests, stripMessage, type Msg } from "./lib";

const d = dataDir();
const raw = readFileSync(join(d, "raw.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const seen = new Set<string>();
const all: Msg[] = [];
for (const r of raw) {
  if (seen.has(r.ts)) continue; // --append can overlap
  seen.add(r.ts);
  const text = stripMessage(r.text ?? "");
  const hangul = hangulCount(text);
  if (hangul >= 15) all.push({ ts: r.ts, channel: r.channel, text, permalink: r.permalink, hangul });
}
const aiLike = all.filter((m) => isAiLike(m.text));
const mine = all.filter((m) => !isAiLike(m.text)).sort((a, b) => Number(b.ts) - Number(a.ts));
writeFileSync(join(d, "mine.json"), JSON.stringify(mine, null, 1));

const oldest = mine.slice(Math.floor(mine.length * 0.75));
const tests = pickTests(oldest);
const testTs = new Set(tests.map((m) => m.ts));
const train = mine.filter((m) => !testTs.has(m.ts));
writeFileSync(join(d, "train.md"), train.map((m) => m.text).join("\n\n---\n\n") + "\n");
const hadRuns = existsSync(join(d, "runs"));
resetTests(d);
tests.forEach((m, i) => writeFileSync(join(d, "tests", "real", `${i + 1}.md`), m.text + "\n"));
writeFileSync(join(d, "tests", "meta.json"), JSON.stringify(tests.map((m) => ({ channel: m.channel, permalink: m.permalink })), null, 1));

console.log(`raw ${raw.length}, kept ${all.length} (15+ Hangul chars), AI-like dropped ${aiLike.length}`);
console.log(`train: ${train.length} messages, ${train.reduce((s, m) => s + m.hangul, 0)} Hangul chars → ${join(d, "train.md")}`);
console.log(`tests: ${tests.length} (from the oldest 25%)${tests.length < 4 ? " — fewer than 4: fetch older pages with --append before calibrating" : ""}`);
if (hadRuns) console.log("note: test messages were re-picked and summaries cleared; earlier runs/ were scored on the old tests — start a new round name.");
