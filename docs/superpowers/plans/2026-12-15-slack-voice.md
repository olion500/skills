# slack-voice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** slack-tools 플러그인에 본인 이름으로 보내는 `slack-send`와, 각자 슬랙 글로 문체 규칙을 만들고 그 말투로 쓰는 `slack-voice` 스킬을 더한다.

**Architecture:** 기존 `slack-search`처럼 SKILL.md + Bun 스크립트. 판단이 필요한 일(규칙 쓰기, 요약 쓰기, 규칙 고치기)은 세션 안의 Claude가 SKILL.md 지시로 하고, 기계적인 일(모으기, 거르기, 세기, 생성/판정 호출, 집계)은 스크립트가 한다. 각자의 데이터는 `~/.config/slack-voice/`에만 둔다.

**Tech Stack:** Bun 1.x, TypeScript, `bun test`, Slack Web API, `claude -p`.

**Spec:** `docs/superpowers/specs/2026-12-15-slack-voice-design.md`. 원본 스크립트: `~/space/prototype/2026.12.18/material/` (`corpus/fetch.ts`, `corpus/clean.py`, `corpus/split.py`, `corpus/pick_test.py`, `style/count.py`, `test2/loop.py`, `test2/revise.md`, `test2/rules-v3.md`).

## Global Constraints

- 위치: `skills/slack-tools/skills/slack-send/`, `skills/slack-tools/skills/slack-voice/`. `slack-search`는 건드리지 않는다.
- 런타임 Bun/TypeScript만. 새 npm 의존성, 파이썬 없음.
- 토큰: user `CLAUDE_PLUGIN_OPTION_SLACK_USER_TOKEN || SLACK_USER_TOKEN`, bot `CLAUDE_PLUGIN_OPTION_SLACK_BOT_TOKEN || SLACK_BOT_TOKEN` (기존 스크립트와 같은 이름).
- user token 스코프: `search:read`, `chat:write`, `im:write`. 이름 찾기는 bot token(`users:read`, `channels:read`), 없으면 user token. 스코프 오류는 Slack 오류 코드와 필요한 스코프를 그대로 출력.
- `plugin.json`의 `slack_user_token` 설명만 스코프로 고친다. 토큰 받는 법 안내는 쓰지 않는다.
- 데이터 폴더: `process.env.SLACK_VOICE_DIR ?? ~/.config/slack-voice`. 저장소에 데이터 파일을 만들지 않는다.
- `send.ts`는 `--yes` 없이는 보내지 않는다.
- 판정 호출: `claude -p --model <m> --tools "" --setting-sources "" --no-session-persistence --system-prompt <s>`, stdin으로 본문, cwd는 `os.tmpdir()`.
- 스크립트 호출 형식(SKILL.md): `bun run $CLAUDE_PLUGIN_ROOT/skills/slack-tools/skills/<skill>/scripts/<file>.ts …`.
- 버전: slack-tools 0.1.0 → 0.2.0(`marketplace.json`), 루트 `plugin.json` 1.4.0 → 1.5.0.

## Review Focus

1. 본문에 줄바꿈, 따옴표, 백틱, 이모지 코드가 있어도 보낸 메시지가 파일 내용과 한 글자도 다르지 않다 → Task 1 테스트(`readBody`).
2. 스레드 안 답글 링크(`?thread_ts=…`)에 답하면 그 답글이 아니라 부모 스레드에 들어간다 → Task 1 테스트(`parseTarget`).
3. Slack이 `ratelimited`(HTTP 429)를 주면 `Retry-After`만큼 기다렸다 다시 묻는다(모으기 수십 페이지) → Task 2 테스트(`slackGet` 재시도).
4. 시험 글 후보가 8편보다 적으면 있는 만큼 쓰고 몇 편인지 알리며, 4편 미만이면 확인 단계를 멈추고 이유를 말한다 → Task 2 테스트(`pickTests`).
5. 판정 출력이 JSON이 아니면 3번까지 다시 묻고, 그래도 안 되면 어느 사례/모델/순서인지 밝히고 멈춘다. `claude`가 없으면 설치 안내 한 줄 → Task 4 테스트(`parseJudge`).

---

### Task 1: slack-send

**Files:**
- Create: `skills/slack-tools/skills/slack-send/SKILL.md`
- Create: `skills/slack-tools/skills/slack-send/scripts/target.ts`
- Create: `skills/slack-tools/skills/slack-send/scripts/send.ts`
- Test: `skills/slack-tools/skills/slack-send/scripts/target.test.ts`

**Interfaces:**
- Produces:
  - `type Target = { kind: "id"; channel: string; threadTs?: string } | { kind: "channelName"; name: string } | { kind: "user"; query: string }`
  - `parseTarget(input: string, thread?: string): Target` (순수 함수)
  - `readBody(pathOrDash: string): Promise<string>` (`-`면 stdin, 끝 줄바꿈 하나만 제거)
  - CLI: `send.ts <대상> <본문파일|-> [--thread <ts|링크>] [--yes]` → `--yes` 없으면 `TO: <해석된 이름> (<id>)[ thread <ts>]`와 본문을 출력하고 종료 코드 0, 있으면 `chat.postMessage` 후 permalink 출력.

- [ ] **Step 1: 실패하는 테스트**

```ts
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
test("readBody keeps text exactly", async () => {
  const s = "첫 줄 \"따옴표\" `코드`\n:boww: 둘째 줄\n";
  const f = `${Bun.env.TMPDIR ?? "/tmp"}/body-test.txt`; await Bun.write(f, s);
  expect(await readBody(f)).toBe(s.slice(0, -1));
});
```

- [ ] **Step 2: 실패 확인** — Run: `cd skills/slack-tools/skills/slack-send/scripts && bun test` / Expected: FAIL (모듈 없음)
- [ ] **Step 3: `target.ts` 구현** (`parseTarget`, `readBody`). 링크 ts 변환은 `read-thread.ts`와 같이 앞 10자리 + "." + 나머지.
- [ ] **Step 4: `send.ts` 구현.** 해석: `channelName` → `conversations.list`(types=public_channel,private_channel, 커서 페이지), `user` → 이메일이면 `users.lookupByEmail`, 아니면 `users.list`에서 `name`/`real_name`/`display_name` 일치 → 여럿이면 후보를 출력하고 종료 코드 1 → `conversations.open`(user token). 이름 찾기는 bot token 우선. 보내기는 user token으로 `chat.postMessage`(channel, text, thread_ts), 그 다음 `chat.getPermalink`.
- [ ] **Step 5: 테스트 통과 확인** — Run: `bun test` / Expected: PASS
- [ ] **Step 6: SKILL.md.** frontmatter `name: slack-send`, description(“슬랙 메시지를 본인 이름으로 보낸다…”). 규칙: 본문은 임시 파일에 쓰고 넘긴다, 먼저 `--yes` 없이 실행해 받는 곳과 본문을 사용자에게 보여 준다, 사용자가 보내라고 한 뒤에만 `--yes`로 다시 실행한다. 내 말투로 쓰라는 요청이면 `slack-voice`를 먼저 쓴다.
- [ ] **Step 7: 수동 확인.** 본인 DM(`@<본인 이메일>`)으로 `--yes` 없이 → 미리보기만, `--yes`로 → permalink.
- [ ] **Step 8: Commit** — `git add skills/slack-tools/skills/slack-send && git commit -m "feat(slack-tools): add slack-send (post as user, preview unless --yes)"`

### Task 2: slack-voice 모으기와 거르기

**Files:**
- Create: `skills/slack-tools/skills/slack-voice/scripts/lib.ts`
- Create: `skills/slack-tools/skills/slack-voice/scripts/fetch-mine.ts`
- Create: `skills/slack-tools/skills/slack-voice/scripts/clean.ts`
- Test: `skills/slack-tools/skills/slack-voice/scripts/clean.test.ts`, `lib.test.ts`

**Interfaces:**
- Produces (`lib.ts`):
  - `dataDir(): string` (폴더를 만들어서 돌려줌)
  - `userToken(): string`, `botToken(): string | undefined` (없으면 친절한 오류로 종료)
  - `slackGet(method: string, params: Record<string,string>, token: string, fetchFn = fetch): Promise<any>` — `ok:false`면 `error`(+`needed` 스코프)로 throw, 429면 `Retry-After`초 기다렸다 최대 3번 다시.
  - `type Msg = { ts: string; channel: string; text: string; permalink: string; hangul: number }`
  - `stripMessage(raw: string): string`, `hangulCount(s: string): number`, `isAiLike(s: string): boolean`, `isList(s: string): boolean`
  - `pickTests(msgs: Msg[], n = 8, seed = 1218): Msg[]` — 한글 60~250자, 목록 아님, 채널마다 1편, 시드 고정 섞기.
- Produces (파일): `raw.jsonl`(fetch), `mine.json`, `train.md`(메시지 사이 `\n\n---\n\n`), `tests/real/1..n.md`, `tests/meta.json`(permalink 목록).
- CLI: `fetch-mine.ts [pages=30] [start=1] [--out raw.jsonl]` (덧붙여 쓰기 `--append`), `clean.ts` → 전체 수, AI 흔적으로 뺀 수, train 메시지 수/한글 글자 수, 시험 글 수를 출력.

시험 글은 오래된 쪽에서 뗀다: `clean.ts`는 ts 기준 가장 오래된 25% 메시지 안에서 `pickTests`를 돌리고, 뽑힌 글은 `train.md`에서 뺀다.

- [ ] **Step 1: 실패하는 테스트** (원본 `clean.py`, `split.py`의 규칙 그대로)

```ts
test("strip", () => expect(stripMessage("보세요 <@U1> <https://a.b|a> ```코드```\n> 인용\n`x` 끝")).toBe("보세요   \n`…` 끝"));
test("ai-like", () => {
  expect(isAiLike("A·B 정리")).toBe(true);
  expect(isAiLike("완료했습니다. 확인했습니다.")).toBe(true);
  expect(isAiLike("*요약*\n내용")).toBe(true);
  expect(isAiLike("확인해보니깐 그랬던거 같애요")).toBe(false);
});
test("pickTests: one per channel, range, max n", () => { /* 채널 3개 × 글 5개(한글 80자) + 목록 글 + 30자 글 → 3편, 채널 중복 없음, 목록/짧은 글 없음 */ });
test("pickTests: fewer than n returns what exists", () => { /* 후보 2편 → 길이 2 */ });
test("slackGet retries on 429", async () => { /* fetchFn이 첫 번째 429(Retry-After: 0), 두 번째 {ok:true} → 결과 ok, 호출 2번 */ });
test("slackGet throws missing_scope with needed", async () => { /* {ok:false,error:"missing_scope",needed:"chat:write"} → 메시지에 둘 다 */ });
```

- [ ] **Step 2: 실패 확인** — Run: `cd skills/slack-tools/skills/slack-voice/scripts && bun test` / Expected: FAIL
- [ ] **Step 3: `lib.ts` 구현.** `stripMessage`: 코드블록 → 빈 문자열, `>`/`&gt;`로 시작하는 줄 제거, `<[@#!][^>]*>` 제거, `<https?://[^>]*>` 제거, 인라인 코드 → `` `…` ``, trim. `isAiLike`: `/[·—]/` 또는 `/[다요]\.(\s|$)/g` 2번 이상 또는 `/^\*[^*]+\*/m`. `isList`: `/^\s*(\d+\.|[a-z]\.|•|-)\s/m`. 섞기는 시드 있는 간단한 PRNG(mulberry32).
- [ ] **Step 4: `fetch-mine.ts`, `clean.ts` 구현.** fetch는 원본 `fetch.ts`와 같은 쿼리(`from:me`, count 100, sort timestamp desc), 페이지 사이 3.5초, `paging.pages`를 넘으면 멈춤. clean은 한글 15자 미만 제외.
- [ ] **Step 5: 통과 확인** — Run: `bun test` / Expected: PASS
- [ ] **Step 6: Commit** — `git commit -m "feat(slack-voice): collect and clean own messages"`

### Task 3: 세기와 규칙 쓰기 지침

**Files:**
- Create: `skills/slack-tools/skills/slack-voice/scripts/count.ts`
- Create: `skills/slack-tools/skills/slack-voice/references/style-guide.md`
- Test: `skills/slack-tools/skills/slack-voice/scripts/count.test.ts`

**Interfaces:**
- Consumes: `dataDir()`, `train.md` (Task 2)
- Produces: `countAll(messages: string[]): Counts`, CLI `count.ts` → `counts.json` 저장 + 사람이 읽을 요약 출력.
  - `Counts = { messages: number; lineEnd: { none: number; question: number; period: number; exclaim: number }; endings: Record<string, number>; pairs: Record<string, [number, number]>; particleSpacing: { spaced: number; attached: number }; length: { median: number; p90: number }; added: Record<string, number> }`
  - `endings` 키: `습니다`, `요`, `네요`, `거 같`, `듯합니다`, `연결어미`(는데/해서/니깐/가지고로 끝나는 줄).
  - `pairs` 값은 `[구어 표기 수, 표준 표기 수]`, 키: `할께요/할게요`, `니깐/니까`, `되서/돼서`, `같애/같아`, `더라구요/더라고요`, `하는거/하는 거`, `안되/안 되`.
  - `added`(덧붙이는 말, 메시지 수): `공유드`, `편하게`, `필요하시면`, `참고로`, `안녕하세요`, `감사합니다`, `!`, `확인 부탁`, `상태에요|상태입니다`, `따로`, `하나만`.
  - `particleSpacing`: `/[a-z][a-z0-9_-]* (은|는|이|가|을|를|에|로|도)(\s|$)/` vs 붙은 꼴.

- [ ] **Step 1: 실패하는 테스트** — 작은 메시지 배열로 각 필드 하나씩 확인. 예: `["배포할께요", "pr 은 머지했는데", "공유드립니다!", "확인했습니다."]` → `pairs["할께요/할게요"]` = `[1,0]`, `particleSpacing.spaced` = 1, `added["공유드"]` = 1, `added["!"]` = 1, `lineEnd.period` = 1.
- [ ] **Step 2: 실패 확인** — `bun test count.test.ts` / FAIL
- [ ] **Step 3: `count.ts` 구현.** 원본 `style/count.py`의 셈법을 따른다(줄 단위 끝 부호는 목록 줄 제외).
- [ ] **Step 4: 통과 확인** — PASS
- [ ] **Step 5: `style-guide.md` 쓰기.** Claude가 `counts.json` + `train.md`로 `style.md`를 쓸 때의 지침. 원본 `test2/rules-v3.md`의 구조를 일반화한다(이 사람의 숫자와 예문은 넣지 않는다): 맨 위 "쓰는 순서" 3~5줄, 0절 **덧붙이지 않기** 표(`added`에서 0~몇 번인 말 → 지우거나 대신 쓸 것), 줄/순서/잇기("한 줄 = 한 생각", 쪼개지 않기, 순서 바꾸지 않기), 문장부호, 어미 분포, 흐리기, 구어 표기(고치지 말 것), 영어 단어, 자주 쓰는 말과 상한, 거의 안 쓰는 것, 상황별 차이(공개 보고/부탁/가까운 DM/봇에게 하는 말 — 봇에게 하는 말은 사람에게 쓸 때 따르지 않는다), 규칙마다 실제 예문 1~2개 + 빈도 + 한 메시지당 상한, 200줄 이하, 숫자는 `train.md`에서 직접 세어 확인, 끝에 개정 기록.
- [ ] **Step 6: Commit** — `git commit -m "feat(slack-voice): count style features, style guide"`

### Task 4: 확인하며 고치기 (calibrate)

**Files:**
- Create: `skills/slack-tools/skills/slack-voice/scripts/calibrate.ts`
- Create: `skills/slack-tools/skills/slack-voice/references/revise.md`
- Test: `skills/slack-tools/skills/slack-voice/scripts/calibrate.test.ts`

**Interfaces:**
- Consumes: `dataDir()`, `tests/real/*.md`, `train.md`, `style.md` (Task 2, 3), `tests/brief/*.md`(Claude가 SKILL.md 지시로 씀)
- Produces:
  - `norm(t: string): string` — 원본 `loop.py`의 `norm` 그대로: `(…링크…)`, `(…첨부…)`, `{…링크…}`, `@\S+` 제거, 줄 끝 공백 제거, 빈 줄 3개 이상 → 2개.
  - `parseJudge(out: string, varLabel: "A"|"B"): { fooled: boolean; why: string; marksVar: Array<{sent:string;why:string;x_would:string}> } | null` (JSON 아니면 null)
  - CLI:
    - `calibrate.ts gen <style.md> <round>` → `runs/<round>/1..n.md` (sonnet, 원본 `loop.py`의 `gen` 시스템 프롬프트)
    - `calibrate.ts judge <round>` → `runs/<round>/judge.jsonl` (opus, sonnet × real-first, var-first × n; 원본 `JUDGE_SYS` 그대로; 참고 글은 `train.md`에서 한글 40~200자 메시지 40개, 시드 2026; 병렬 8)
    - `calibrate.ts tally <round>...` → `<round> 속임 a/b 사례1~4 c/d 사례5~8 e/f 짚은 문장 g`
  - 사례 1~4가 규칙 고칠 때 보는 쪽(시험 글이 n < 8이면 앞 절반).

- [ ] **Step 1: 실패하는 테스트**

```ts
test("norm removes placeholders and mentions", () =>
  expect(norm("배포했습니다\n(링크)\n{스레드 링크}\n\n\n\ncc. @관계자")).toBe("배포했습니다\n\ncc."));
test("parseJudge picks var", () =>
  expect(parseJudge('설명 {"pick":"B","why":"w","marks":{"A":[],"B":[{"sent":"s","why":"y","x_would":"x"}]}}', "B"))
    .toEqual({ fooled: true, why: "w", marksVar: [{ sent: "s", why: "y", x_would: "x" }] }));
test("parseJudge bad json", () => expect(parseJudge("not json {", "A")).toBeNull());
```

- [ ] **Step 2: 실패 확인** — FAIL
- [ ] **Step 3: `calibrate.ts` 구현.** `claude` 호출은 `Bun.spawn`(Global Constraints의 인자), 종료 코드 ≠ 0이면 stderr 끝 500자로 throw, `claude`가 PATH에 없으면 "Claude Code CLI(`claude`)가 필요합니다" 한 줄로 종료. 판정은 `parseJudge`가 null이면 3번까지 다시, 그래도 null이면 `case/model/order`를 밝히고 throw. 판정 전 양쪽에 `norm`.
- [ ] **Step 4: 통과 확인** — PASS
- [ ] **Step 5: `revise.md` 쓰기.** 원본 `test2/revise.md`를 데이터 폴더 경로로 바꿔 옮긴다(사례 1~4의 `marksVar`만, `tests/real/`는 열지 않음, 넣는 숫자는 `train.md`에서 세기, 판정 모델이 쓴 "X라면 이렇게" 문장은 예문으로 쓰지 않기, 200줄 이하, 개정 기록).
- [ ] **Step 6: Commit** — `git commit -m "feat(slack-voice): calibrate loop (gen, pairwise judge, tally)"`

### Task 5: slack-voice SKILL.md와 버전

**Files:**
- Create: `skills/slack-tools/skills/slack-voice/SKILL.md`
- Modify: `.claude-plugin/marketplace.json` (slack-tools description, version 0.2.0)
- Modify: `.claude-plugin/plugin.json` (version 1.5.0, `slack_user_token.description`)
- Modify: `README.md` (slack 줄)

**Interfaces:**
- Consumes: Task 1~4의 CLI 전부.

- [ ] **Step 1: SKILL.md.** frontmatter `name: slack-voice`, description은 "내 말투로 슬랙 메시지 쓰기/보내기, 내 슬랙 글로 문체 규칙 만들기" 요청에서 켜지게. 본문 세 흐름:
  - **만들기**: `fetch-mine.ts`(기본 30페이지, 약 2분 안내) → `clean.ts` → `count.ts` → `references/style-guide.md`대로 `style.md` 작성 → 맨 위 다섯 줄과 덧붙이지 않기 표를 사용자에게 보여 주기. 시험 글이 4편 미만이면 `fetch-mine.ts 30 31 --append`로 더 오래된 글을 받으라고 안내.
  - **확인하며 고치기 (선택)**: 비용(회차당 판정 약 64번) 알리고 동의 받기 → 시험 글마다 사실만 담은 요약을 `tests/brief/i.md`에 쓰기(문장 베끼지 않기, 받는 곳/상황 한 줄 포함) → `gen` → `judge` → `tally` → `references/revise.md`대로 고치기 → 기본 2회차. 구별을 못 하면 절반이 속는다는 기준과, 같은 규칙으로도 결과가 흔들린다는 점을 함께 보고.
  - **내 말투로 쓰기**: `style.md`가 없으면 만들기부터. 있으면 읽고, 사용자가 말한 내용에서 바로 쓴다(초안 만들어 고치지 않기), 받는 곳 상황에 맞는 절 적용 → `slack-send` 흐름(미리보기 → 확인 → `--yes`).
  - 데이터는 `~/.config/slack-voice/`에만 있고 저장소나 다른 곳에 복사하지 않는다는 줄.
- [ ] **Step 2: 버전과 설명.** `slack_user_token.description`: `"xoxp-... token with search:read (search, slack-voice), chat:write and im:write (slack-send)"`. marketplace slack-tools description: `"Slack search, thread reader, channel/user finder, send as yourself, write in your own voice — MCP-free, Bun-based"`.
- [ ] **Step 3: 확인** — Run: `cd skills/slack-tools/skills && (cd slack-send/scripts && bun test) && (cd slack-voice/scripts && bun test)` / Expected: 모두 PASS. `python3 -c "import json;json.load(open('.claude-plugin/marketplace.json'));json.load(open('.claude-plugin/plugin.json'))"` 오류 없음.
- [ ] **Step 4: Commit** — `git commit -m "feat(slack-tools): slack-voice skill, bump to 0.2.0"`

### Task 6: 내 데이터로 끝까지 돌려 보기

**Files:** 없음 (데이터는 `~/.config/slack-voice/`)

- [ ] **Step 1:** 플러그인을 로컬 경로로 다시 읽게 한 뒤(`/plugin` 마켓플레이스 업데이트), 새 세션에서 "내 슬랙 말투 규칙 만들어 줘" → 만들기 흐름이 `style.md`까지 가는지. 뺀 수가 발표 때(1,124개 중 38개)와 비슷한 규모인지.
- [ ] **Step 2:** 확인하며 고치기 1회차 → `tally` 출력이 나오는지.
- [ ] **Step 3:** "내 DM으로 '배포 끝났어요' 내 말투로 보내 줘" → 미리보기 → 확인 → 도착, permalink.
- [ ] **Step 4:** 결과(뺀 수, 1회차 점수)를 발표 재료 `~/space/prototype/2026.12.18/material/README.md`에 한 줄 기록.
