#!/usr/bin/env bun
/**
 * Count style features in train.md → <data>/counts.json, plus a readable summary.
 * Usage: bun run count.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dataDir, hangulCount, isList } from "./lib";

export type Counts = {
  messages: number;
  lineEnd: { none: number; question: number; period: number; exclaim: number };
  endings: Record<string, number>;
  pairs: Record<string, [number, number]>;
  particleSpacing: { spaced: number; attached: number };
  length: { median: number; p90: number };
  added: Record<string, number>;
};

// line endings (after trailing punctuation/emoji are removed)
const ENDINGS: Record<string, RegExp> = {
  습니다: /습니다$|니다$/,
  요: /요$/,
  네요: /네요$/,
  "거 같": /(거|것) ?같(습니다|아요|애요|네요|아|애)?$/,
  듯합니다: /듯(합니다|해요|하네요)$/,
  연결어미: /(는데|해서|니깐|니까|가지고|인데|ㄴ데)$/,
};

// [colloquial, standard]
const PAIRS: Record<string, [RegExp, RegExp]> = {
  "할께요/할게요": [/[할볼둘줄]께요/g, /[할볼둘줄]게요/g],
  "니깐/니까": [/니깐/g, /니까/g],
  "되서/돼서": [/되서/g, /돼서/g],
  "같애/같아": [/같애/g, /같아/g],
  "더라구요/더라고요": [/더라구요/g, /더라고요/g],
  "하는거/하는 거": [/[는던한할]거/g, /[는던한할] 거/g],
  "안되/안 되": [/안되/g, /안 되/g],
};

// words AI drafts tend to add; counted as number of messages that contain them
const ADDED: Record<string, RegExp> = {
  공유드: /공유드/,
  편하게: /편하게/,
  필요하시면: /필요하시면/,
  참고로: /참고로/,
  안녕하세요: /안녕하세요/,
  감사합니다: /감사합니다/,
  "!": /!/,
  "확인 부탁": /확인 ?부탁/,
  "상태에요|상태입니다": /상태(에요|예요|입니다)/,
  따로: /따로/,
  하나만: /하나만/,
};

const PARTICLE = "(은|는|이|가|을|를|에|로|도|으로|에서)(?=\\s|$|[.?!,])";

const tail = (l: string) => l.replace(/:[a-z0-9_+\-]+:/g, "").replace(/[\s…]+$/, "");

export function countAll(messages: string[]): Counts {
  const lines = messages.flatMap((m) => m.split("\n")).filter((l) => hangulCount(l) >= 2 && !isList(l));
  const lineEnd = { none: 0, question: 0, period: 0, exclaim: 0 };
  const endings: Record<string, number> = Object.fromEntries(Object.keys(ENDINGS).map((k) => [k, 0]));
  for (const l of lines) {
    const t = tail(l), c = t.at(-1) ?? "";
    if (c === "?") lineEnd.question++;
    else if (c === ".") lineEnd.period++;
    else if (c === "!") lineEnd.exclaim++;
    else lineEnd.none++;
    const e = t.replace(/[.?!~ㅋㅎ]+$/, "").trim();
    for (const [k, re] of Object.entries(ENDINGS)) if (re.test(e)) endings[k]++;
  }
  const all = messages.join("\n");
  const n = (re: RegExp) => (all.match(re) ?? []).length;
  const pairs = Object.fromEntries(Object.entries(PAIRS).map(([k, [a, b]]) => [k, [n(a), n(b)]])) as Counts["pairs"];
  const particleSpacing = {
    spaced: n(new RegExp(`[a-zA-Z][a-zA-Z0-9_\\-]* ${PARTICLE}`, "g")),
    attached: n(new RegExp(`[a-zA-Z][a-zA-Z0-9_\\-]*${PARTICLE}`, "g")),
  };
  const lens = messages.map((m) => m.length).sort((a, b) => a - b);
  const at = (q: number) => lens[Math.min(lens.length - 1, Math.floor(lens.length * q))] ?? 0;
  const added = Object.fromEntries(Object.entries(ADDED).map(([k, re]) => [k, messages.filter((m) => re.test(m)).length]));
  return { messages: messages.length, lineEnd, endings, pairs, particleSpacing, length: { median: at(0.5), p90: at(0.9) }, added };
}

if (import.meta.main) {
  const d = dataDir();
  const msgs = readFileSync(join(d, "train.md"), "utf8").split("\n\n---\n\n").map((s) => s.trim()).filter(Boolean);
  const c = countAll(msgs);
  writeFileSync(join(d, "counts.json"), JSON.stringify(c, null, 1));
  const L = c.lineEnd, lt = L.none + L.question + L.period + L.exclaim || 1;
  const pct = (x: number) => `${((x / lt) * 100).toFixed(1)}%`;
  console.log(`messages ${c.messages}, length median ${c.length.median} chars (top 10% ${c.length.p90}+)`);
  console.log(`line ends: none ${pct(L.none)}, ? ${pct(L.question)}, . ${pct(L.period)}, ! ${pct(L.exclaim)}`);
  console.log(`endings (lines): ${Object.entries(c.endings).map(([k, v]) => `${k} ${v}`).join(", ")}`);
  console.log(`pairs [colloquial, standard]: ${Object.entries(c.pairs).map(([k, v]) => `${k} ${v[0]}:${v[1]}`).join(", ")}`);
  console.log(`English + particle: spaced ${c.particleSpacing.spaced}, attached ${c.particleSpacing.attached}`);
  console.log(`added words (messages containing): ${Object.entries(c.added).map(([k, v]) => `${k} ${v}`).join(", ")}`);
  console.log(`→ ${join(d, "counts.json")}`);
}
