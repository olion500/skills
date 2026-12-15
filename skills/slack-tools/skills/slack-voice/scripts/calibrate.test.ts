import { test, expect } from "bun:test";
import { norm, parseJudge } from "./calibrate";

test("norm removes placeholders and mentions", () =>
  expect(norm("배포했습니다\n(링크)\n{스레드 링크}\n\n\n\ncc. @관계자")).toBe("배포했습니다\n\ncc."));
test("norm keeps ordinary parentheses", () => expect(norm("(endpoint 삭제됨) 확인")).toBe("(endpoint 삭제됨) 확인"));
test("parseJudge picks var", () =>
  expect(parseJudge('설명 {"pick":"B","why":"w","marks":{"A":[],"B":[{"sent":"s","why":"y","x_would":"x"}]}}', "B"))
    .toEqual({ fooled: true, why: "w", marksVar: [{ sent: "s", why: "y", x_would: "x" }] }));
test("parseJudge not fooled", () => expect(parseJudge('{"pick":"A","why":"w","marks":{}}', "B")?.fooled).toBe(false));
test("parseJudge bad json", () => expect(parseJudge("not json {", "A")).toBeNull());

import { checkCases, pendingJobs } from "./calibrate";
test("checkCases stops under 4 tests", () => expect(checkCases([1, 2, 3], [])).toMatch(/3/));
test("checkCases names missing briefs", () => expect(checkCases([1, 2, 3, 4], [2, 4])).toMatch(/2, 4/));
test("checkCases ok", () => expect(checkCases([1, 2, 3, 4], [])).toBeNull());
test("pendingJobs skips finished", () => {
  const jobs = [{ i: 1, model: "opus", order: "real-first" }, { i: 1, model: "sonnet", order: "real-first" }];
  expect(pendingJobs(jobs, [{ case: 1, model: "opus", order: "real-first" }])).toEqual([jobs[1]]);
});
