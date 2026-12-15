---
name: slack-send
description: Send a Slack message as yourself (your user token) to a channel, a thread, or a DM. Use when the user asks to post, reply, or DM on Slack ("슬랙에 보내줘", "이 스레드에 답장해줘", "DM 보내줘"). Always previews first and sends only after the user confirms.
---

# Slack Send

Posts as the user (not a bot). Needs `SLACK_USER_TOKEN` with `chat:write` and `im:write`. Name lookups (`#channel`, `@user`) use `SLACK_BOT_TOKEN` when set (`channels:read`, `users:read`), otherwise the user token.

If the user asks to write it in their own voice ("내 말투로"), use the `slack-voice` skill to write the body first.

## Steps

1. Write the body to a temp file (never inline it in the shell command — quotes and newlines break):
   ```bash
   cat > "$TMPDIR/slack-body.txt" <<'BODY'
   ...message...
   BODY
   ```
2. Preview (no `--yes`): prints the resolved destination and the body, sends nothing.
   ```bash
   bun run $CLAUDE_PLUGIN_ROOT/skills/slack-tools/skills/slack-send/scripts/send.ts -- "<target>" "$TMPDIR/slack-body.txt" [--thread <ts|link>]
   ```
3. Show the user the `TO:` line and the body. **Send only after the user says to.** Never add `--yes` on your own.
4. Send: same command with `--yes`. It prints the permalink.

## Targets

| Target | Example |
|---|---|
| Channel id / DM id | `C0123456789` |
| Channel name | `#team-ax` |
| Person (DM) | `@leon`, `leon@company.com` |
| Message link (reply in its thread) | `https://….slack.com/archives/C…/p…` — a reply's link goes to its parent thread |

`--thread` takes a ts or a message link and overrides the thread.

If several people match `@name`, the script lists them and stops: ask the user which one and use their email.
