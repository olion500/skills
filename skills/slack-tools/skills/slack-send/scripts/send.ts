#!/usr/bin/env bun
/**
 * Post a Slack message as yourself (user token).
 * Usage: bun run send.ts <C…|#channel|@user|email|message-link> <body-file|-> [--thread <ts|link>] [--yes]
 * Without --yes it only prints where the message would go and the body.
 */
import { describeChannel, escapeSlack, parseArgs, parseTarget, readBody, type Target } from "./target";

const userToken = process.env.CLAUDE_PLUGIN_OPTION_SLACK_USER_TOKEN || process.env.SLACK_USER_TOKEN;
const botToken = process.env.CLAUDE_PLUGIN_OPTION_SLACK_BOT_TOKEN || process.env.SLACK_BOT_TOKEN;
if (!userToken) {
  console.error("SLACK_USER_TOKEN not set. Configure via plugin settings (needs chat:write, im:write).");
  process.exit(1);
}
const lookupToken = botToken || userToken;

const { target: targetArg, body: bodyArg, thread, yes } = parseArgs(process.argv.slice(2));
if (!targetArg || !bodyArg) {
  console.error("Usage: bun run send.ts <target> <body-file|-> [--thread <ts|link>] [--yes]");
  process.exit(1);
}

async function api(method: string, params: Record<string, string>, token: string, post = false) {
  const res = post
    ? await fetch(`https://slack.com/api/${method}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify(params),
      })
    : await fetch(`https://slack.com/api/${method}?${new URLSearchParams(params)}`, { headers: { Authorization: `Bearer ${token}` } });
  const data = await res.json();
  if (!data.ok) {
    console.error(`Slack API error (${method}): ${data.error}${data.needed ? ` — token needs scope: ${data.needed}` : ""}`);
    process.exit(1);
  }
  return data;
}

async function resolve(t: Target): Promise<{ channel: string; label: string }> {
  if (t.kind === "id") {
    // show a readable name so the user can catch a wrong channel before confirming
    const res = await fetch(`https://slack.com/api/conversations.info?channel=${t.channel}`, { headers: { Authorization: `Bearer ${userToken}` } });
    const d = await res.json();
    if (!d.ok) {
      console.error(`Cannot find channel ${t.channel}: ${d.error}${t.channel.startsWith("C") || t.channel.startsWith("D") || t.channel.startsWith("G") ? "" : " (use #name for a channel name)"}`);
      process.exit(1);
    }
    let who: string | undefined;
    if (d.channel.is_im) who = (await api("users.info", { user: d.channel.user }, lookupToken)).user?.name;
    return { channel: t.channel, label: describeChannel(d.channel, who) };
  }
  if (t.kind === "channelName") {
    let cursor = "";
    do {
      const d = await api("conversations.list", { types: "public_channel,private_channel", limit: "1000", exclude_archived: "true", cursor }, lookupToken);
      const c = d.channels.find((c: any) => c.name === t.name);
      if (c) return { channel: c.id, label: `#${c.name}` };
      cursor = d.response_metadata?.next_cursor ?? "";
    } while (cursor);
    console.error(`Channel not found: #${t.name}`);
    process.exit(1);
  }
  let user: any;
  if (t.query.includes("@")) user = (await api("users.lookupByEmail", { email: t.query }, lookupToken)).user;
  else {
    const q = t.query.toLowerCase();
    const matches: any[] = [];
    let cursor = "";
    do {
      const d = await api("users.list", { limit: "1000", cursor }, lookupToken);
      for (const u of d.members) {
        if (u.deleted || u.is_bot) continue;
        const names = [u.name, u.real_name, u.profile?.display_name, u.profile?.real_name].filter(Boolean).map((s: string) => s.toLowerCase());
        if (names.includes(q)) matches.push(u);
      }
      cursor = d.response_metadata?.next_cursor ?? "";
    } while (cursor);
    if (matches.length !== 1) {
      console.error(matches.length ? `Several users match "${t.query}":` : `No user matches "${t.query}"`);
      for (const u of matches) console.error(`  ${u.id}  @${u.name}  ${u.real_name ?? ""}  ${u.profile?.email ?? ""}`);
      process.exit(1);
    }
    user = matches[0];
  }
  const im = await api("conversations.open", { users: user.id }, userToken!, true);
  return { channel: im.channel.id, label: `DM @${user.name} (${user.real_name ?? ""})` };
}

const target = parseTarget(targetArg, thread);
const body = await readBody(bodyArg);
if (!body.trim()) {
  console.error("Body is empty.");
  process.exit(1);
}
const { channel, label } = await resolve(target);
console.log(`TO: ${label} (${channel})${target.threadTs ? ` thread ${target.threadTs}` : ""}`);
console.log("---");
console.log(body);
console.log("---");
if (!yes) {
  console.log("Not sent (preview). Re-run with --yes after the user confirms.");
  process.exit(0);
}
const params: Record<string, string> = { channel, text: escapeSlack(body) };
if (target.threadTs) params.thread_ts = target.threadTs;
const sent = await api("chat.postMessage", params, userToken, true);
const link = await api("chat.getPermalink", { channel: sent.channel, message_ts: sent.ts }, userToken);
console.log(`Sent: ${link.permalink}`);
