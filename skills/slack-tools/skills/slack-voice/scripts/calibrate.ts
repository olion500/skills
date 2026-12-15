#!/usr/bin/env bun
/**
 * Check style.md with a pairwise "who wrote it" test (a Turing test against yourself).
 *   bun run calibrate.ts gen <style.md> <round>   tests/brief/*.md → runs/<round>/*.md   (write from the summary in your voice)
 *   bun run calibrate.ts judge <round>            real vs generated, 2 models × 2 orders × n → runs/<round>/judge.jsonl
 *   bun run calibrate.ts tally <round>...         how often the judge picked the generated one (half = can't tell)
 * Cases in the first half are the ones you may look at when revising; the rest are score-only.
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dataDir, hangulCount, shuffle } from "./lib";

const GEN_TAIL =
  "\n\n---\n위 문서는 한 사람(X)이 슬랙에 쓰는 문체다. 입력된 내용 요약으로 X가 직접 쓸 슬랙 메시지를 써라. " +
  "요약에 없는 사실은 넣지 않는다. 버릇을 과장해 한 메시지에 몰아넣지 말 것. 메시지 본문만 출력한다.";

const JUDGE_SYS = `너는 글쓴이 판별가다. 사람 X가 슬랙에 직접 쓴 메시지 예시를 읽고, 같은 내용의 두 메시지 A, B 중 X가 직접 쓴 것을 고른다. 하나는 X가 썼고 하나는 AI가 쓰거나 고쳤다.
내용이 아니라 문체(줄바꿈, 어미, 띄어쓰기, 문장 연결, 쿠션어, 맞춤법 버릇, 문장 순서)로 판단한다.
그리고 두 글 각각에서 X답지 않은 문장을 모두 짚고, 이유와 X라면 어떻게 썼을지 적는다.
JSON 한 개만 출력: {"pick":"A"|"B","why":"한 문장","marks":{"A":[{"sent":"원문 그대로","why":"...","x_would":"..."}],"B":[...]}}`;

// Remove link/attachment placeholders and mentions: real messages have blank lines where links were stripped,
// generated ones have "(링크)". Without this the judge tells them apart by that alone.
export function norm(t: string): string {
  t = t.replace(/\((?:[^()]*링크[^()]*|[^()]*첨부[^()]*)\)/g, "");
  t = t.replace(/\{[^{}]*링크[^{}]*\}/g, "");
  t = t.replace(/@\S+/g, "");
  t = t.split("\n").map((l) => l.trimEnd()).join("\n");
  return t.replace(/\n{3,}/g, "\n\n").trim();
}

export type Mark = { sent: string; why: string; x_would: string };
export function parseJudge(out: string, varLabel: "A" | "B"): { fooled: boolean; why: string; marksVar: Mark[] } | null {
  const m = out.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const j = JSON.parse(m[0]);
    if (j.pick !== "A" && j.pick !== "B") return null;
    return { fooled: j.pick === varLabel, why: j.why ?? "", marksVar: j.marks?.[varLabel] ?? [] };
  } catch {
    return null;
  }
}

// Fewer than 4 tests leaves no score-only half worth reading; missing summaries would fail mid-run.
export function checkCases(cases: number[], missingBriefs: number[]): string | null {
  if (cases.length < 4) return `Only ${cases.length} test messages (need 4+). Fetch older messages: fetch-mine.ts 30 31 --append, then clean.ts.`;
  if (missingBriefs.length) return `Missing summaries tests/brief/${missingBriefs.join(", ")}.md — write them first.`;
  return null;
}

type Job = { i: number; model: string; order: string };
export const pendingJobs = (jobs: Job[], done: { case: number; model: string; order: string }[]) =>
  jobs.filter((j) => !done.some((r) => r.case === j.i && r.model === j.model && r.order === j.order));

async function claude(model: string, system: string, prompt: string): Promise<string> {
  if (!Bun.which("claude")) {
    console.error("Claude Code CLI (`claude`) is required on PATH.");
    process.exit(1);
  }
  const p = Bun.spawn(["claude", "-p", "--model", model, "--tools", "", "--setting-sources", "", "--no-session-persistence", "--system-prompt", system], {
    stdin: new Blob([prompt]), stdout: "pipe", stderr: "pipe", cwd: tmpdir(),
  });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  if (code !== 0) throw new Error(`claude exited ${code}: ${err.slice(-500)}`);
  return out.trim();
}

async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
  }));
  return out;
}

const D = dataDir();
const cases = () => {
  const dir = join(D, "tests", "real");
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".md")).map((f) => Number(f.slice(0, -3))).sort((a, b) => a - b) : [];
};
function ensureCases(needBriefs: boolean) {
  const cs = cases();
  const missing = needBriefs ? cs.filter((i) => !existsSync(join(D, "tests", "brief", `${i}.md`))) : [];
  const err = checkCases(cs, missing);
  if (err) { console.error(err); process.exit(1); }
}
const devCut = (n: number) => Math.ceil(n / 2);

async function gen(stylePath: string, round: string) {
  ensureCases(true);
  const out = join(D, "runs", round);
  mkdirSync(out, { recursive: true });
  const sys = readFileSync(stylePath, "utf8") + GEN_TAIL;
  await pool(cases(), 8, async (i) => {
    const brief = join(D, "tests", "brief", `${i}.md`);
    writeFileSync(join(out, `${i}.md`), (await claude("sonnet", sys, readFileSync(brief, "utf8"))) + "\n");
  });
  console.log(`${cases().length} messages → ${out}`);
}

async function judge(round: string) {
  ensureCases(false);
  const dir = join(D, "runs", round);
  const train = readFileSync(join(D, "train.md"), "utf8").split("\n\n---\n\n").map((s) => s.trim());
  const ref = shuffle(train.filter((m) => { const h = hangulCount(m); return h >= 40 && h <= 200; }), 2026).slice(0, 40).join("\n\n---\n\n");
  const jobs = cases().flatMap((i) => ["opus", "sonnet"].flatMap((model) => ["real-first", "var-first"].map((order) => ({ i, model, order }))));
  // Each row is appended as it finishes, so a failure (usage limit, bad output) keeps the finished ones; rerun to continue.
  const file = join(dir, "judge.jsonl");
  const done = existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  const todo = pendingJobs(jobs, done);
  if (done.length) console.log(`resuming: ${done.length} done, ${todo.length} to go`);
  const failed: string[] = [];
  await pool(todo, 8, async ({ i, model, order }) => {
    const real = norm(readFileSync(join(D, "tests", "real", `${i}.md`), "utf8"));
    const gen = norm(readFileSync(join(dir, `${i}.md`), "utf8"));
    const [a, b] = order === "real-first" ? [real, gen] : [gen, real];
    const varLabel = order === "real-first" ? "B" : "A";
    for (let t = 0; t < 3; t++) { // the judge sometimes returns broken JSON: ask again
      const r = parseJudge(await claude(model, JUDGE_SYS, `# X의 메시지 예시 (구분자 ---)\n\n${ref}\n\n# A\n\n${a}\n\n# B\n\n${b}`), varLabel);
      if (r) { appendFileSync(file, JSON.stringify({ case: i, model, order, ...r }) + "\n"); return; }
    }
    failed.push(`case ${i}, ${model}, ${order}: judge output was not JSON 3 times`);
  }).catch((e) => failed.push(String(e).slice(0, 300)));
  if (failed.length) {
    console.error(`${failed.length} judge call(s) failed (finished ones are saved; rerun "judge ${round}" to continue):\n  ${failed.join("\n  ")}`);
  }
  tally([round]);
}

function tally(rounds: string[]) {
  const cut = devCut(cases().length);
  for (const round of rounds) {
    const rows = readFileSync(join(D, "runs", round, "judge.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
    const f = (rs: any[]) => `${rs.filter((r) => r.fooled).length}/${rs.length}`;
    const dev = rows.filter((r) => r.case <= cut), rest = rows.filter((r) => r.case > cut);
    const marks = rows.reduce((s, r) => s + (Array.isArray(r.marksVar) ? r.marksVar.length : 0), 0);
    console.log(`${round}: fooled ${f(rows)} (can't tell = half) | cases 1-${cut} ${f(dev)} | cases ${cut + 1}-${cases().length} ${f(rest)} | flagged sentences ${marks}`);
  }
}

if (import.meta.main) {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === "gen" && rest.length === 2) await gen(rest[0], rest[1]);
  else if (cmd === "judge" && rest.length === 1) await judge(rest[0]);
  else if (cmd === "tally" && rest.length) tally(rest);
  else {
    console.error("Usage: calibrate.ts gen <style.md> <round> | judge <round> | tally <round>...");
    process.exit(1);
  }
}
