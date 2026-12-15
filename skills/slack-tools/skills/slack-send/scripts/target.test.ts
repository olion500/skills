import { test, expect } from "bun:test";
import { parseTarget, readBody } from "./target";

test("id", () => expect(parseTarget("C0123456789")).toEqual({ kind: "id", channel: "C0123456789" }));
test("#name", () => expect(parseTarget("#team-ax")).toEqual({ kind: "channelName", name: "team-ax" }));
test("@user / email", () => {
  expect(parseTarget("@leon")).toEqual({ kind: "user", query: "leon" });
  expect(parseTarget("a@b.com")).toEqual({ kind: "user", query: "a@b.com" });
});
test("message link → thread", () =>
  expect(parseTarget("https://x.slack.com/archives/C1/p1700000000123456"))
    .toEqual({ kind: "id", channel: "C1", threadTs: "1700000000.123456" }));
test("reply link uses parent thread_ts", () =>
  expect(parseTarget("https://x.slack.com/archives/C1/p1700000000123456?thread_ts=1699999999.000100"))
    .toEqual({ kind: "id", channel: "C1", threadTs: "1699999999.000100" }));
test("--thread overrides", () =>
  expect(parseTarget("C1", "1699999999.000100")).toEqual({ kind: "id", channel: "C1", threadTs: "1699999999.000100" }));
test("--thread accepts a link", () =>
  expect(parseTarget("#a", "https://x.slack.com/archives/C1/p1700000000123456")).toEqual({ kind: "channelName", name: "a", threadTs: "1700000000.123456" }));
test("readBody keeps text exactly", async () => {
  const s = "첫 줄 \"따옴표\" `코드`\n:boww: 둘째 줄\n";
  const f = `${process.env.TMPDIR ?? "/tmp"}/body-test.txt`;
  await Bun.write(f, s);
  expect(await readBody(f)).toBe(s.slice(0, -1));
});

import { parseArgs } from "./target";
test("parseArgs without --thread keeps both positionals", () =>
  expect(parseArgs(["@me", "body.txt"])).toEqual({ target: "@me", body: "body.txt", thread: undefined, yes: false }));
test("parseArgs with --thread and --yes anywhere", () =>
  expect(parseArgs(["--yes", "C1", "--thread", "1.2", "-"])).toEqual({ target: "C1", body: "-", thread: "1.2", yes: true }));

import { escapeSlack, describeChannel } from "./target";
test("escapeSlack escapes & < > but keeps mentions and links", () =>
  expect(escapeSlack("List<String> & a <@U123> <#C1|ch> <https://a.b|x>")).toBe("List&lt;String&gt; &amp; a <@U123> <#C1|ch> <https://a.b|x>"));
test("describeChannel names channels and DMs", () => {
  expect(describeChannel({ id: "C1", name: "team-ax", is_channel: true })).toBe("#team-ax");
  expect(describeChannel({ id: "D1", is_im: true, user: "U9" }, "leon")).toBe("DM @leon");
  expect(describeChannel({ id: "G1", name: "mpdm-a--b-1", is_mpim: true })).toBe("group DM mpdm-a--b-1");
});
