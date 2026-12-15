---
name: slack-voice
description: Write Slack messages in the user's own voice, learned from their own Slack messages. Use when the user asks to write or send a Slack message "in my voice / 내 말투로", or to build or improve their personal Slack style rules ("내 슬랙 말투 규칙 만들어줘", "내 말투 확인해줘"). Builds ~/.config/slack-voice/style.md, optionally checks it with a pairwise who-wrote-it test, then writes and sends with slack-send.
---

# Slack Voice

Each person's data stays in `~/.config/slack-voice/` (override with `SLACK_VOICE_DIR`): raw messages, `train.md`, `counts.json`, `style.md`, test runs. Never copy it into a repository or share it.

Scripts: `bun run $CLAUDE_PLUGIN_ROOT/skills/slack-tools/skills/slack-voice/scripts/<file>.ts -- …` (below: `S=$CLAUDE_PLUGIN_ROOT/skills/slack-tools/skills/slack-voice/scripts`).

Lessons this is built on (from a 1,080-message experiment): AI drafts give themselves away mostly by what they **add** — greetings, "공유드립니다", "편하게 알려주세요", "감사합니다!", exclamation marks — words the person uses zero times. Removing typical "AI phrases" alone changed nothing. Writing straight from what the person wants to say works better than polishing an AI draft. Even with good rules, flow (order of thoughts, run-on "~는데" lines, typos) still differs.

## 1. Build style.md

1. Collect (about 2 minutes for 3,000 messages):
   ```bash
   bun run $S/fetch-mine.ts -- 30
   ```
2. Clean and split: `bun run $S/clean.ts`. Report how many messages looked AI-written and were dropped. If it says fewer than 4 tests, fetch older pages too: `bun run $S/fetch-mine.ts -- 30 31 --append`, then clean again.
3. Count: `bun run $S/count.ts`.
4. Write `~/.config/slack-voice/style.md` following `references/style-guide.md`, from `counts.json` and `train.md`. Count before you claim; quote real examples; give each rule a frequency and a per-message cap.
5. Show the user the top "쓰는 순서" lines and the 0절 table (words they never use). Ask what's wrong; write their corrections into `~/.config/slack-voice/feedback.md` and apply them.

## 2. Check and improve (optional)

Costs about 64 model calls per round (judge: 2 models × 2 orders × 8 messages). Ask before running.

1. For each `tests/real/<i>.md`, write `tests/brief/<i>.md`: one line on where it's posted and to whom, then the facts as bullets. Facts only — do not copy the wording.
2. `bun run $S/calibrate.ts -- gen ~/.config/slack-voice/style.md r1`
3. `bun run $S/calibrate.ts -- judge r1` (prints the tally). "fooled" = the judge picked the generated message as the real one; half means it can't tell.
4. Revise style.md following `references/revise.md`, then repeat with `r2`. Default: 2 rounds. Compare with `bun run $S/calibrate.ts -- tally r1 r2`.
5. Tell the user the scores and that one run fluctuates a lot; the number of flagged sentences is the steadier signal.

## 3. Write in my voice

1. If `~/.config/slack-voice/style.md` doesn't exist, offer to build it first (section 1).
2. Read style.md. Write the message **directly from what the user wants to say** — don't draft a generic message and then restyle it. Use the part of style.md for the situation (public channel report / question or request / close coworker DM). Add nothing they didn't ask for: no greeting, no "공유드립니다", no closing thanks unless style.md says they do that.
3. Hand off to the `slack-send` skill: write the body to a temp file, preview, show the user, send with `--yes` only after they confirm.
