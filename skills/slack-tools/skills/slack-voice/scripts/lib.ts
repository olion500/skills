// Shared helpers for slack-voice: data folder, tokens, Slack calls, message cleaning.
import { mkdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export function dataDir(): string {
  const d = process.env.SLACK_VOICE_DIR ?? join(homedir(), ".config", "slack-voice");
  mkdirSync(d, { recursive: true });
  return d;
}

export function userToken(): string {
  const t = process.env.CLAUDE_PLUGIN_OPTION_SLACK_USER_TOKEN || process.env.SLACK_USER_TOKEN;
  if (!t) {
    console.error("SLACK_USER_TOKEN not set. Configure via plugin settings (needs search:read).");
    process.exit(1);
  }
  return t;
}

export async function slackGet(method: string, params: Record<string, string>, token: string, fetchFn: typeof fetch = fetch): Promise<any> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetchFn(`https://slack.com/api/${method}?${new URLSearchParams(params)}`, { headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 429 && attempt < 3) {
      await Bun.sleep(Number(res.headers.get("Retry-After") ?? "5") * 1000);
      continue;
    }
    const data = await res.json();
    if (!data.ok) throw new Error(`Slack API error (${method}): ${data.error}${data.needed ? ` — token needs scope: ${data.needed}` : ""}`);
    return data;
  }
}

export type Msg = { ts: string; channel: string; text: string; permalink: string; hangul: number };

export function stripMessage(raw: string): string {
  let t = raw.replace(/```[\s\S]*?```/g, ""); // pasted output
  t = t.split("\n").filter((l) => !/^\s*(&gt;|>)/.test(l)).join("\n");
  t = t.replace(/<[@#!][^>]*>/g, "").replace(/<https?:\/\/[^>]*>/g, "");
  return t.replace(/`[^`]*`/g, "`…`").trim();
}

export const hangulCount = (s: string) => (s.match(/[가-힣]/g) ?? []).length;

// Middle dot / em dash, two or more "다." / "요." sentence stops, or a *bold heading*: written with AI.
export const isAiLike = (s: string) =>
  /[·—]/.test(s) || (s.match(/[다요]\.(\s|$)/g) ?? []).length >= 2 || /^\*[^*]+\*/m.test(s);

export const isList = (s: string) => /^\s*(\d+\.|[a-z]\.|•|-)\s/m.test(s);

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(xs: T[], seed: number): T[] {
  const r = mulberry32(seed), a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function pickTests(msgs: Msg[], n = 8, seed = 1218): Msg[] {
  const pool = msgs.filter((m) => m.hangul >= 60 && m.hangul <= 250 && !isList(m.text));
  const seen = new Set<string>(), out: Msg[] = [];
  for (const m of shuffle(pool, seed)) {
    if (seen.has(m.channel)) continue;
    seen.add(m.channel);
    out.push(m);
    if (out.length === n) break;
  }
  return out;
}

// New test messages invalidate old summaries: clear both so a summary never describes a different message.
export function resetTests(dir: string) {
  for (const s of ["real", "brief"]) rmSync(join(dir, "tests", s), { recursive: true, force: true });
  mkdirSync(join(dir, "tests", "real"), { recursive: true });
}
