import { test, expect } from "bun:test";
import { stripMessage, isAiLike, isList, hangulCount, pickTests, slackGet, type Msg } from "./lib";

test("strip removes code, quotes, mentions, links", () =>
  expect(stripMessage("보세요 <@U1> <https://a.b|a> ```코드```\n> 인용\n`x` 끝")).toBe("보세요   \n`…` 끝"));
test("strip removes &gt; quotes too", () => expect(stripMessage("&gt; 남의 말\n내 말")).toBe("내 말"));
test("ai-like", () => {
  expect(isAiLike("A·B 정리")).toBe(true);
  expect(isAiLike("완료했습니다. 확인했습니다.")).toBe(true);
  expect(isAiLike("*요약*\n내용")).toBe(true);
  expect(isAiLike("확인해보니깐 그랬던거 같애요")).toBe(false);
});
test("isList", () => {
  expect(isList("할 일\n1. 배포")).toBe(true);
  expect(isList("그냥 문장입니다")).toBe(false);
});
test("hangulCount", () => expect(hangulCount("pr 은 머지")).toBe(3));

const H80 = "가".repeat(80);
const m = (channel: string, i: number, text = H80): Msg => ({ ts: `${i}`, channel, text, permalink: "", hangul: hangulCount(text) });
test("pickTests: one per channel, in range, no lists", () => {
  const msgs = [...["a", "b", "c"].flatMap((c) => [0, 1, 2, 3, 4].map((i) => m(c, i))), m("d", 9, `${H80}\n- 목록`), m("e", 9, "가".repeat(30))];
  const got = pickTests(msgs);
  expect(got.length).toBe(3);
  expect(new Set(got.map((x) => x.channel)).size).toBe(3);
  expect(got.every((x) => ["a", "b", "c"].includes(x.channel))).toBe(true);
});
test("pickTests: fewer than n returns what exists", () => expect(pickTests([m("a", 1), m("b", 2)]).length).toBe(2));
test("pickTests: same seed same pick", () => {
  const msgs = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"].map((c, i) => m(c, i));
  expect(pickTests(msgs, 4).map((x) => x.channel)).toEqual(pickTests(msgs, 4).map((x) => x.channel));
});

const resp = (body: any, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });
test("slackGet retries on 429", async () => {
  let calls = 0;
  const f = (async () => (++calls === 1 ? resp({ ok: false, error: "ratelimited" }, 429, { "Retry-After": "0" }) : resp({ ok: true, v: 1 }))) as any;
  expect((await slackGet("search.messages", {}, "t", f)).v).toBe(1);
  expect(calls).toBe(2);
});
test("slackGet throws missing_scope with needed", async () => {
  const f = (async () => resp({ ok: false, error: "missing_scope", needed: "search:read" })) as any;
  await expect(slackGet("search.messages", {}, "t", f)).rejects.toThrow(/missing_scope.*search:read/);
});

import { resetTests } from "./lib";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
test("resetTests clears real and brief", () => {
  const d = `${process.env.TMPDIR ?? "/tmp"}/sv-reset-${Date.now()}`;
  for (const s of ["real", "brief"]) { mkdirSync(`${d}/tests/${s}`, { recursive: true }); writeFileSync(`${d}/tests/${s}/1.md`, "x"); }
  resetTests(d);
  expect(existsSync(`${d}/tests/brief/1.md`)).toBe(false);
  expect(existsSync(`${d}/tests/real`)).toBe(true);
  expect(existsSync(`${d}/tests/real/1.md`)).toBe(false);
});
