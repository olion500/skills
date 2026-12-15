import { test, expect } from "bun:test";
import { countAll } from "./count";

const msgs = ["배포할께요", "pr 은 머지했는데", "공유드립니다!", "확인했습니다.", "할 일\n- 목록 줄입니다."];
const c = countAll(msgs);

test("messages", () => expect(c.messages).toBe(5));
test("pairs: colloquial vs standard", () => expect(c.pairs["할께요/할게요"]).toEqual([1, 0]));
test("particle spacing after English", () => expect(c.particleSpacing).toEqual({ spaced: 1, attached: 0 }));
test("added words count messages", () => {
  expect(c.added["공유드"]).toBe(1);
  expect(c.added["!"]).toBe(1);
  expect(c.added["편하게"]).toBe(0);
});
test("line ends skip list lines", () => expect(c.lineEnd).toEqual({ none: 3, question: 0, period: 1, exclaim: 1 }));
test("endings", () => {
  expect(c.endings["습니다"]).toBe(2);
  expect(c.endings["연결어미"]).toBe(1);
});
test("length", () => expect(c.length.median).toBeGreaterThan(0));
