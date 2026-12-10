// Publishing commands, one per API operation (create-post, list-connected-accounts, ...):
// connect accounts, post finished videos to them, read how they did, and manage
// queues, comment automations, contacts, sequences, broadcasts, workflows and the other automations.
import { readFileSync } from "node:fs";
import type {
  AccountInsightsOptions,
  AccountMetricsOptions,
  AutomationRewind,
  CreateCommentAutomation,
  CreatePost,
  JsonObject,
  ListPostsOptions,
  Platform,
  Post,
  PostAccount,
  PostStatus,
  QueueSlot,
  UpdatePost,
} from "../client";
import { AUTOMATION_COMMANDS, AUTOMATION_HELP, automations } from "./automations";
import type { Cli } from "./graphics";
import { tagFlags } from "./tags";

export const PUBLISHING_HELP = `Publishing (TikTok, Instagram, YouTube)
  list-connected-accounts [--links]  Your connected accounts (--links: a fresh sign-in link on each that needs one)
  connect-account <tiktok|instagram|youtube> [--return-to app|page]
  connect-account --account <connected_account_id> [--return-to app|page]
                                     Print a link: open it in a browser to sign in to the platform
                                     (the second form reconnects an account that is reconnectable)
  disconnect-account <connected_account_id>
  create-post (--job <render job_id> | --hash <media hash> [--type video|image]) --accounts <id,id>
                [--content <text> | --content-file <file>] [--options <file.json>] [--key <key>]
                [--scheduled-for <ISO time> | --publish-now | --queued-from-profile [--queue-id <id>] | --draft]
                [--requires-approval true] [--project <p>] [--tag key=value ...]
                                     With none of the timing flags the post is saved as a draft.
                                     --options is {"<connected_account_id>": {platform_options}}.
                                     YouTube requires a title and an explicit visibility for each account.
                                     The API may hold the post. Check its status with \`vidjutsu get-post <post_id>\`.
  list-posts [--status <status,...>] [--account <id>] [--project <p>] [--tag key=value] [--limit <n>] [--cursor <c>]
  get-post <post_id>
  update-post <post_id> [--content <text> | --content-file <file>] [--accounts <id,id>] [--options <file.json>]
                [--job <render job_id> | --hash <media hash> [--type video|image]]
                [--scheduled-for <ISO time> | --publish-now | --queued-from-profile [--queue-id <id>] | --draft]
                [--requires-approval true|false] [--project <p>|none] [--tag key=value ...] [--replace-tags]
  delete-post <post_id>
  get-post-metrics <post_id>
  get-account-metrics <connected_account_id> [--from <YYYY-MM-DD>] [--to <YYYY-MM-DD>]
                [--granularity total|day|week|month] [--metrics <name,name>]
  get-account-insights <connected_account_id> [--breakdown <age,gender,...>] [--metrics <name,name>]
                [--timeframe this_week|this_month]
  list-conversations <connected_account_id> [--limit <n>] [--cursor <c>]
  list-messages <connected_account_id> --conversation <id> [--limit <n>] [--cursor <c>]
  send-message <connected_account_id> --conversation <id> --text <text> [--key <key>]
  list-posts-with-comments <connected_account_id> [--limit <n>] [--cursor <c>]
  list-comments <connected_account_id> --post <post_id> [--limit <n>] [--cursor <c>]
  reply-to-comment <connected_account_id> --post <post_id> --comment <comment_id> --text <text> [--key <key>]
  create-queue --name <name> --timezone <IANA name> --slot <day>@<HH:mm> [--slot ...] [--description <text>] [--inactive]
                                     day is 0 (Sunday) to 6 (Saturday), time is 24-hour in the time zone
  list-queues
  get-queue [<queue_id>]             No id: your default queue
  update-queue [<queue_id>] [--name <n>] [--description <t>] [--timezone <tz>] [--slot <day>@<HH:mm> ...]
                [--active true|false] [--default true|false]
  delete-queue [<queue_id>]
  get-next-queue-slot [<queue_id>]
  preview-queue-slots [<queue_id>] [--count <n>]
  create-comment-automation <connected_account_id> <settings.json | ->
  list-comment-automations <connected_account_id>
  get-comment-automation <connected_account_id> <automation_id>
  update-comment-automation <connected_account_id> <automation_id> <fields.json | -> [--if-match <version>]
                                     Each top-level field in the file replaces that field whole.
  activate-comment-automation <connected_account_id> <automation_id> [--rewind [--window-hours <1-168>]]
                                     --rewind also answers comments left before now (24 hours by default).
  pause-comment-automation | delete-comment-automation <connected_account_id> <automation_id>

${AUTOMATION_HELP}`;

type Args = { positional: string[]; flags: Record<string, string | true>; all?: Record<string, string[]> };

/** The publishing commands, as typed after `vidjutsu`. */
export const PUBLISHING_COMMANDS = new Set([
  "list-connected-accounts",
  "connect-account",
  "disconnect-account",
  "create-post",
  "list-posts",
  "get-post",
  "update-post",
  "delete-post",
  "get-post-metrics",
  "get-account-metrics",
  "get-account-insights",
  "list-conversations",
  "list-messages",
  "send-message",
  "list-posts-with-comments",
  "list-comments",
  "reply-to-comment",
  "create-queue",
  "list-queues",
  "get-queue",
  "update-queue",
  "delete-queue",
  "get-next-queue-slot",
  "preview-queue-slots",
  "create-comment-automation",
  "list-comment-automations",
  "get-comment-automation",
  "update-comment-automation",
  "activate-comment-automation",
  "pause-comment-automation",
  "delete-comment-automation",
  ...AUTOMATION_COMMANDS,
]);

const PLATFORMS = new Set<Platform>(["tiktok", "instagram", "youtube"]);
const STATUSES = new Set<PostStatus>(["draft", "pending_approval", "scheduled", "publishing", "published", "partial", "failed", "cancelled"]);
const TIMING_FLAGS = ["scheduled-for", "publish-now", "queued-from-profile", "draft"];
const POST_FLAGS = new Set([
  "job",
  "hash",
  "type",
  "accounts",
  "content",
  "content-file",
  "options",
  "key",
  "requires-approval",
  "project",
  "tag",
  "queue-id",
  "replace-tags",
  ...TIMING_FLAGS,
]);

/** An ISO time with a date, a time of day and a zone (Z or +hh:mm), sent in UTC. */
export function isoTime(value: string, fail: (message: string) => never, name = "--scheduled-for"): string {
  const ms = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i.test(value) ? Date.parse(value) : NaN;
  // Date.parse rolls impossible dates (such as February 30) into the next month.
  const date = value.slice(0, 10);
  if (Number.isNaN(ms) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) {
    fail(`${name} must be an ISO time such as 2026-12-01T15:00:00Z (got ${value})`);
  }
  return new Date(ms).toISOString();
}

type Flagger = Pick<Cli, "fail" | "flag">;

function checkFlags(args: Args, allowed: Set<string>, what: string, fail: Cli["fail"]): void {
  for (const [name, value] of Object.entries(args.flags)) {
    if (!allowed.has(name)) fail(`unknown ${what} flag --${name}`);
    if (value === true && !["publish-now", "queued-from-profile", "draft", "replace-tags", "links", "inactive", "rewind"].includes(name)) {
      fail(`--${name} requires a value`);
    }
  }
}

/** The timing fields from --scheduled-for, --publish-now, --queued-from-profile (with --queue-id) and --draft. */
function timing(args: Args, cli: Flagger): Partial<CreatePost> {
  const { fail, flag } = cli;
  const given = TIMING_FLAGS.filter((name) => args.flags[name] !== undefined);
  if (given.length > 1) fail(`give at most one of ${TIMING_FLAGS.map((name) => `--${name}`).join(", ")}`);
  const queueId = flag(args, "queue-id");
  if (queueId !== undefined && given[0] !== undefined && given[0] !== "queued-from-profile") {
    fail("--queue-id goes with --queued-from-profile");
  }
  const at = flag(args, "scheduled-for");
  return {
    ...(at !== undefined ? { scheduled_for: isoTime(at, fail) } : {}),
    ...(args.flags["publish-now"] ? { publish_now: true } : {}),
    ...(args.flags["queued-from-profile"] || queueId !== undefined ? { queued_from_profile: true } : {}),
    ...(queueId !== undefined ? { queue_id: queueId } : {}),
    ...(args.flags.draft ? { is_draft: true } : {}),
  };
}

function content(args: Args, cli: Flagger): string | undefined {
  const file = cli.flag(args, "content-file");
  return file !== undefined ? readFileSync(file === "-" ? 0 : file, "utf8").trim() : cli.flag(args, "content");
}

function accountList(args: Args, cli: Flagger): PostAccount[] | undefined {
  const { fail, flag } = cli;
  const given = flag(args, "accounts");
  const ids = (given ?? "").split(",").map((id) => id.trim()).filter(Boolean);
  const optionsFile = flag(args, "options");
  const options = optionsFile ? (JSON.parse(readFileSync(optionsFile, "utf8")) as Record<string, JsonObject>) : {};
  for (const id of Object.keys(options)) {
    if (!ids.includes(id)) fail(`--options names ${id}, which is not in --accounts`);
  }
  if (given === undefined) return undefined;
  return ids.map((id) => (options[id] ? { id, platform_options: options[id] } : id));
}

function media(args: Args, cli: Flagger): CreatePost["media"] {
  const { fail, flag } = cli;
  const job = flag(args, "job");
  const hash = flag(args, "hash");
  if (job && hash) fail("give the video as --job <render job_id> or --hash <media hash> (one of them)");
  const type = flag(args, "type");
  if (type !== undefined && (!hash || (type !== "video" && type !== "image"))) fail("--type goes with --hash and is video or image");
  if (job) return { job_id: job };
  return hash ? { hash, ...(type ? { type: type as "video" | "image" } : {}) } : undefined;
}

/** The create_post body from the command line's flags. */
export function createPostBody(args: Args, cli: Flagger): CreatePost {
  const { fail, flag } = cli;
  checkFlags(args, POST_FLAGS, "create-post", fail);
  if (args.flags["replace-tags"]) fail("unknown create-post flag --replace-tags");
  const file = media(args, cli);
  const when = timing(args, cli);
  // Without a time, or with --draft, the post is a draft, which may leave out the video and the accounts.
  const draft = when.is_draft === true || Object.keys(when).length === 0;
  if (!file && !draft) fail("give the video as --job <render job_id> or --hash <media hash> (one of them)");
  const accounts = accountList(args, cli);
  if (accounts?.length === 0 || (!accounts && !draft)) fail("missing --accounts (ids from vidjutsu list-connected-accounts)");
  const text = content(args, cli);
  const tags = tagFlags(args, fail, false);
  const approval = flag(args, "requires-approval");
  const key = flag(args, "key");
  const project = flag(args, "project");
  return {
    ...(file ? { media: file } : {}),
    ...(accounts ? { accounts } : {}),
    ...(text !== undefined ? { content: text } : {}),
    ...when,
    ...(approval !== undefined ? { requires_approval: boolBody("--requires-approval", approval, fail) } : {}),
    ...(project ? { project } : {}),
    ...(tags ? { tags } : {}),
    ...(key ? { idempotency_key: key } : {}),
  };
}

/** The update_post body from the command line's flags: only what is given. */
export function updatePostBody(args: Args, cli: Flagger): UpdatePost {
  const { fail, flag } = cli;
  checkFlags(args, POST_FLAGS, "update-post", fail);
  if (args.flags.key !== undefined) fail("unknown update-post flag --key");
  const file = media(args, cli);
  const accounts = accountList(args, cli);
  const text = content(args, cli);
  const tags = tagFlags(args, fail, false);
  const approval = flag(args, "requires-approval");
  const project = flag(args, "project");
  const body: UpdatePost = {
    ...(file ? { media: file } : {}),
    ...(accounts ? { accounts } : {}),
    ...(text !== undefined ? { content: text } : {}),
    ...timing(args, cli),
    ...(approval !== undefined ? { requires_approval: boolBody("--requires-approval", approval, fail) } : {}),
    ...(project !== undefined ? { project: project === "none" ? null : project } : {}),
    ...(tags ? { tags } : {}),
    ...(args.flags["replace-tags"] ? { replace_tags: true } : {}),
  };
  if (Object.keys(body).length === 0) fail("nothing to change: give at least one field to update");
  return body;
}

function boolBody(name: string, value: string, fail: Cli["fail"]): boolean {
  if (value !== "true" && value !== "false") fail(`${name} must be true or false`);
  return value === "true";
}

/** The update body: the fields in the file, plus --if-match (the version you read). */
export function automationUpdateBody(settings: JsonObject, args: Args, cli: Flagger): JsonObject {
  checkFlags(args, new Set(["if-match"]), "update-comment-automation", cli.fail);
  const ifMatch = cli.flag(args, "if-match");
  if (ifMatch === undefined) return settings;
  return { ...settings, if_match: /^\d+$/.test(ifMatch) ? Number(ifMatch) : ifMatch };
}

/** The activate options: --rewind, with --window-hours (1 to 168). */
export function automationRewind(args: Args, cli: Flagger): { rewind?: AutomationRewind } {
  checkFlags(args, new Set(["rewind", "window-hours"]), "activate-comment-automation", cli.fail);
  const hours = whole("--window-hours", cli.flag(args, "window-hours"), cli.fail);
  if (!args.flags.rewind) {
    if (hours !== undefined) cli.fail("--window-hours goes with --rewind");
    return {};
  }
  if (hours !== undefined && (hours < 1 || hours > 168)) cli.fail("--window-hours must be 1 to 168");
  return { rewind: { enabled: true, ...(hours !== undefined ? { windowHours: hours } : {}) } };
}

function whole(name: string, value: string | undefined, fail: Cli["fail"]): number | undefined {
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value)) fail(`${name} must be a whole number`);
  return Number(value);
}

/** Queue slots from --slot <day>@<HH:mm>, repeated. */
export function slotFlags(args: Args, fail: Cli["fail"]): QueueSlot[] | undefined {
  if (args.flags.slot === true) fail("--slot needs a value such as 1@09:00");
  const given = args.all?.slot ?? [];
  if (!given.length) return undefined;
  return given.map((text) => {
    const match = /^([0-6])@([01]\d|2[0-3]):([0-5]\d)$/.exec(text);
    if (!match) fail(`"${text}" is not a slot: write it as <day 0-6>@<HH:mm>, for example 1@09:00 (Monday, 9 in the morning)`);
    return { day_of_week: Number(match![1]), time: `${match![2]}:${match![3]}` };
  });
}

function readJson(path: string): JsonObject {
  return JSON.parse(readFileSync(path === "-" ? 0 : path, "utf8")) as JsonObject;
}

function reportPost(result: { post: Post }, cli: Pick<Cli, "print" | "say">): void {
  const post = result?.post;
  const time = typeof post?.scheduled_for === "string" ? new Date(post.scheduled_for) : undefined;
  const when = time && Number.isFinite(time.getTime()) ? ` for ${time.toISOString()}` : "";
  switch (post?.status) {
    case "draft":
      cli.say("Saved as a draft by VidJutsu. Nothing goes out until it has a time.");
      break;
    case "scheduled":
      cli.say(`Queued by VidJutsu${when}. Not published yet.`);
      break;
    case "pending_approval":
      cli.say("Held for owner approval by VidJutsu. Not published yet.");
      break;
    case "publishing":
      cli.say("Dispatch in progress at VidJutsu. Publication is not confirmed.");
      break;
    case "published":
      cli.say("VidJutsu reports that the post is published.");
      break;
    case "partial":
      cli.say("VidJutsu reports a partial result. Check each target's status in the response.");
      break;
    case "failed":
    case "cancelled":
      cli.say(`VidJutsu reports the post as ${post.status}.`);
      break;
  }
  cli.print(result);
}

function pageOptions(args: Args, cli: Flagger) {
  return { cursor: cli.flag(args, "cursor"), limit: whole("--limit", cli.flag(args, "limit"), cli.fail) };
}

/** Run one publishing command: `command` is the name typed after `vidjutsu`, `rest` what follows it. */
export async function publishing(command: string, rest: string[], args: Args, cli: Cli): Promise<void> {
  const { client, print, say, fail, need, flag } = cli;
  const [first, second] = rest;
  const account = () => need(first, "connected account id");
  switch (command) {
    case "list-connected-accounts":
      return print(await client().listConnectedAccounts(args.flags.links ? { links: true } : {}));
    case "connect-account": {
      const returnTo = flag(args, "return-to") as "app" | "page" | undefined;
      if (returnTo !== undefined && returnTo !== "app" && returnTo !== "page") fail("--return-to must be app or page");
      const options = returnTo ? { return_to: returnTo } : {};
      const existing = flag(args, "account");
      if (existing !== undefined) {
        const answer = await client().reconnectAccount(existing, options);
        say(`Open this link in a browser to sign in to ${answer.platform}: ${answer.url}`);
        if (answer.handoff_url) say(`Or on a phone (QR code): ${answer.handoff_url}`);
        return print(answer);
      }
      const platform = need(first, "platform (tiktok, instagram or youtube)") as Platform;
      if (!PLATFORMS.has(platform)) fail("platform must be tiktok, instagram or youtube");
      const answer = await client().connectAccount(platform, options);
      say(`Open this link in a browser to sign in to ${platform}: ${answer.url}`);
      if (answer.handoff_url) say(`Or on a phone (QR code): ${answer.handoff_url}`);
      return print(answer);
    }
    case "disconnect-account":
      return print(await client().disconnectAccount(account()));
    case "create-post":
      if (first !== undefined) fail("create-post takes flags only; pass the destination with --accounts");
      return reportPost(await client().createPost(createPostBody(args, cli)), cli);
    case "list-posts": {
      const status = flag(args, "status");
      if (status !== undefined) {
        for (const one of status.split(",")) if (!STATUSES.has(one as PostStatus)) fail(`--status must be among ${[...STATUSES].join(", ")}`);
      }
      const tag = args.all?.tag;
      if (tag && tag.length > 1) fail("give --tag once, as key=value");
      const options: ListPostsOptions = {
        status,
        connected_account_id: flag(args, "account"),
        project: flag(args, "project"),
        tag: tag?.[0]?.replace("=", ":"),
        ...pageOptions(args, cli),
      };
      return print(await client().listPosts(options));
    }
    case "get-post":
      return reportPost(await client().getPost(need(first, "post id")), cli);
    case "update-post":
      return reportPost(await client().updatePost(need(first, "post id"), updatePostBody(args, cli)), cli);
    case "delete-post":
      return print(await client().deletePost(need(first, "post id")));
    case "get-post-metrics":
      return print(await client().getPostMetrics(need(first, "post id")));
    case "get-account-metrics": {
      const granularity = flag(args, "granularity");
      if (granularity !== undefined && !["total", "day", "week", "month"].includes(granularity)) fail("--granularity must be total, day, week or month");
      const options: AccountMetricsOptions = {
        from_date: flag(args, "from"),
        to_date: flag(args, "to"),
        granularity: granularity as AccountMetricsOptions["granularity"],
        metrics: flag(args, "metrics"),
      };
      return print(await client().getAccountMetrics(account(), options));
    }
    case "get-account-insights": {
      const timeframe = flag(args, "timeframe");
      if (timeframe !== undefined && timeframe !== "this_week" && timeframe !== "this_month") fail("--timeframe must be this_week or this_month");
      const options: AccountInsightsOptions = {
        breakdown: flag(args, "breakdown"),
        metrics: flag(args, "metrics"),
        timeframe: timeframe as AccountInsightsOptions["timeframe"],
      };
      return print(await client().getAccountInsights(account(), options));
    }
    case "list-conversations":
      return print(await client().listConversations(account(), pageOptions(args, cli)));
    case "list-messages":
      return print(await client().listMessages(account(), need(flag(args, "conversation"), "--conversation <id>"), pageOptions(args, cli)));
    case "send-message":
      return print(
        await client().sendMessage(account(), {
          conversation_id: need(flag(args, "conversation"), "--conversation <id>"),
          text: need(flag(args, "text"), "--text <text>"),
          ...(flag(args, "key") ? { idempotency_key: flag(args, "key")! } : {}),
        }),
      );
    case "list-posts-with-comments":
      return print(await client().listPostsWithComments(account(), pageOptions(args, cli)));
    case "list-comments":
      return print(await client().listComments(account(), need(flag(args, "post"), "--post <post_id>"), pageOptions(args, cli)));
    case "reply-to-comment":
      return print(
        await client().replyToComment(account(), {
          post_id: need(flag(args, "post"), "--post <post_id>"),
          comment_id: need(flag(args, "comment"), "--comment <comment_id>"),
          text: need(flag(args, "text"), "--text <text>"),
          ...(flag(args, "key") ? { idempotency_key: flag(args, "key")! } : {}),
        }),
      );
    case "create-queue": {
      const slots = slotFlags(args, fail);
      if (!slots) fail("missing --slot <day>@<HH:mm> (for example --slot 1@09:00)");
      const description = flag(args, "description");
      return print(
        await client().createQueue({
          name: need(flag(args, "name"), "--name <name>"),
          timezone: need(flag(args, "timezone"), "--timezone <IANA name>"),
          slots: slots!,
          ...(description !== undefined ? { description } : {}),
          ...(args.flags.inactive ? { active: false } : {}),
        }),
      );
    }
    case "list-queues":
      return print(await client().listQueues());
    case "get-queue":
      return print(await client().getQueue(first));
    case "update-queue": {
      const active = flag(args, "active");
      const isDefault = flag(args, "default");
      const slots = slotFlags(args, fail);
      const body = {
        ...(flag(args, "name") !== undefined ? { name: flag(args, "name")! } : {}),
        ...(flag(args, "description") !== undefined ? { description: flag(args, "description")! } : {}),
        ...(flag(args, "timezone") !== undefined ? { timezone: flag(args, "timezone")! } : {}),
        ...(slots ? { slots } : {}),
        ...(active !== undefined ? { active: boolBody("--active", active, fail) } : {}),
        ...(isDefault !== undefined ? { is_default: boolBody("--default", isDefault, fail) } : {}),
      };
      if (Object.keys(body).length === 0) fail("nothing to change: give at least one of --name, --description, --timezone, --slot, --active, --default");
      return print(await client().updateQueue(first ?? "default", body));
    }
    case "delete-queue":
      return print(await client().deleteQueue(first));
    case "get-next-queue-slot":
      return print(await client().getNextQueueSlot(first));
    case "preview-queue-slots": {
      const count = whole("--count", flag(args, "count"), fail);
      return print(await client().previewQueueSlots(first, count === undefined ? {} : { count }));
    }
    case "create-comment-automation":
      return print(await client().createCommentAutomation(account(), readJson(need(second, "settings file (or -)")) as CreateCommentAutomation));
    case "list-comment-automations":
      return print(await client().listCommentAutomations(account()));
    case "get-comment-automation":
      return print(await client().getCommentAutomation(account(), need(second, "automation id")));
    case "update-comment-automation":
      return print(await client().updateCommentAutomation(account(), need(second, "automation id"), automationUpdateBody(readJson(need(rest[2], "fields file (or -)")), args, cli)));
    case "activate-comment-automation":
      return print(await client().activateCommentAutomation(account(), need(second, "automation id"), automationRewind(args, cli)));
    case "pause-comment-automation":
      return print(await client().pauseCommentAutomation(account(), need(second, "automation id")));
    case "delete-comment-automation":
      return print(await client().deleteCommentAutomation(account(), need(second, "automation id")));
    default:
      if (AUTOMATION_COMMANDS.has(command)) return automations(command, rest, args, cli);
      return fail(`unknown command ${command} (see vidjutsu --help)`);
  }
}
