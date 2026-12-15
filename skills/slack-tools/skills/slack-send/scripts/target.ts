// Parse where a message goes, and read its body without touching the text.
export type Target =
  | { kind: "id"; channel: string; threadTs?: string }
  | { kind: "channelName"; name: string; threadTs?: string }
  | { kind: "user"; query: string; threadTs?: string };

// p1700000000123456 → 1700000000.123456; a reply link carries its parent in ?thread_ts=
function linkParts(s: string): { channel: string; ts: string } | null {
  const m = s.match(/archives\/([A-Z0-9]+)\/p(\d{10})(\d+)/);
  if (!m) return null;
  const parent = s.match(/[?&]thread_ts=(\d+\.\d+)/);
  return { channel: m[1], ts: parent ? parent[1] : `${m[2]}.${m[3]}` };
}

export function parseTarget(input: string, thread?: string): Target {
  const link = linkParts(input);
  let t: Target;
  if (link) t = { kind: "id", channel: link.channel, threadTs: link.ts };
  else if (input.startsWith("#")) t = { kind: "channelName", name: input.slice(1) };
  else if (input.startsWith("@")) t = { kind: "user", query: input.slice(1) };
  else if (input.includes("@")) t = { kind: "user", query: input };
  else t = { kind: "id", channel: input };
  if (thread) t.threadTs = linkParts(thread)?.ts ?? thread;
  return t;
}

export async function readBody(pathOrDash: string): Promise<string> {
  const text = pathOrDash === "-" ? await new Response(Bun.stdin.stream()).text() : await Bun.file(pathOrDash).text();
  return text.endsWith("\n") ? text.slice(0, -1) : text;
}

export function parseArgs(argv: string[]): { target?: string; body?: string; thread?: string; yes: boolean } {
  const pos: string[] = [];
  let thread: string | undefined, yes = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--yes") yes = true;
    else if (argv[i] === "--thread") thread = argv[++i];
    else pos.push(argv[i]);
  }
  return { target: pos[0], body: pos[1], thread, yes };
}

// Slack reads & < > as markup; escape them except existing mentions/channels/links like <@U1>, <#C1|x>, <https://…>.
export function escapeSlack(text: string): string {
  return text
    .split(/(<(?:[@#!]|https?:\/\/|mailto:)[^<>]*>)/)
    .map((part, i) => (i % 2 ? part : part.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")))
    .join("");
}

export function describeChannel(ch: { id: string; name?: string; is_im?: boolean; is_mpim?: boolean; user?: string }, userName?: string): string {
  if (ch.is_im) return `DM @${userName ?? ch.user}`;
  if (ch.is_mpim) return `group DM ${ch.name}`;
  return ch.name ? `#${ch.name}` : ch.id;
}
