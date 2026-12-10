import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VidJutsu, VidJutsuError } from "../src/client";
import { automationRewind, automationUpdateBody, createPostBody, isoTime, slotFlags, updatePostBody } from "../src/cli/publishing";

type Call = { url: string; method: string; body?: unknown };

function fake(answer: (call: Call) => Response = () => Response.json({})) {
  const calls: Call[] = [];
  const fetcher = (async (url: string, init: RequestInit = {}) => {
    const call = { url, method: init.method ?? "GET", body: init.body ? JSON.parse(init.body as string) : undefined };
    calls.push(call);
    return answer(call);
  }) as unknown as typeof fetch;
  return { calls, client: new VidJutsu({ apiKey: "k", baseUrl: "https://api.test", fetch: fetcher }) };
}
const route = (c: Call) => `${c.method} ${c.url.replace("https://api.test", "")}`;

describe("publishing SDK", () => {
  test("engagement maps to the gateway, encodes ids, and sends only explicit scopes", async () => {
    const link = { url: "https://connect.test/reconnect", platform: "youtube", expires_at: 1234 };
    const { calls, client } = fake(({ url }) => (url.endsWith("/connect") ? Response.json(link) : Response.json({ items: [], next_cursor: null })));
    const account = "ca/1";
    await client.createKey("existing default");
    await client.createKey("analytics and replies", { scopes: ["social_read", "social_reply"] });
    expect(await client.reconnectAccount(account, { return_to: "app" })).toEqual(link);
    await client.getAccountMetrics(account, { from_date: "2026-11-01", to_date: "2026-11-30", granularity: "day", metrics: "views,likes" });
    await client.getAccountInsights(account, { breakdown: "age,country", timeframe: "this_week" });
    await client.listConversations(account, { limit: 10 });
    await client.listMessages(account, "thread/+", { cursor: "next?=" });
    await client.sendMessage(account, { conversation_id: "thread/+", text: "Hello", idempotency_key: "r1" });
    await client.listPostsWithComments(account);
    await client.listComments(account, "post/&", { limit: 3 });
    await client.replyToComment(account, { post_id: "post/&", comment_id: "comment/+", text: "Thanks", idempotency_key: "r2" });
    expect(calls.map(({ url, method, body }) => [method, url.replace("https://api.test", ""), body])).toEqual([
      ["POST", "/keys", { name: "existing default" }],
      ["POST", "/keys", { name: "analytics and replies", scopes: ["social_read", "social_reply"] }],
      ["POST", "/connected-accounts/connect", { connected_account_id: account, return_to: "app" }],
      ["GET", "/connected-accounts/ca%2F1/metrics?from_date=2026-11-01&to_date=2026-11-30&granularity=day&metrics=views%2Clikes", undefined],
      ["GET", "/connected-accounts/ca%2F1/insights?breakdown=age%2Ccountry&timeframe=this_week", undefined],
      ["GET", "/connected-accounts/ca%2F1/conversations?limit=10", undefined],
      ["GET", "/connected-accounts/ca%2F1/messages?conversation_id=thread%2F%2B&cursor=next%3F%3D", undefined],
      ["POST", "/connected-accounts/ca%2F1/messages", { conversation_id: "thread/+", text: "Hello", idempotency_key: "r1" }],
      ["GET", "/connected-accounts/ca%2F1/comments/posts", undefined],
      ["GET", "/connected-accounts/ca%2F1/comments?post_id=post%2F%26&limit=3", undefined],
      ["POST", "/connected-accounts/ca%2F1/comments/replies", { post_id: "post/&", comment_id: "comment/+", text: "Thanks", idempotency_key: "r2" }],
    ]);
  });

  test("platform restrictions and API errors surface without automatic retries", async () => {
    const { calls, client } = fake(() => Response.json({ code: "conflict", reason: "unsupported_operation", message: "YouTube does not have a private inbox." }, { status: 409 }));
    const result = client.sendMessage("youtube_account", { conversation_id: "opaque", text: "Hi" });
    await expect(result).rejects.toBeInstanceOf(VidJutsuError);
    await expect(result).rejects.toMatchObject({ status: 409, code: "conflict", body: { reason: "unsupported_operation" } });
    expect(calls).toHaveLength(1);
  });

  test("accounts and posts have their method, path and body", async () => {
    const { calls, client } = fake();
    await client.connectAccount("tiktok", { return_to: "page" });
    await client.listConnectedAccounts();
    await client.listConnectedAccounts({ links: true });
    await client.disconnectAccount("ca/1");
    await client.createPost({
      content: "Day 1",
      media: { job_id: "j1" },
      accounts: ["ca_1", { id: "ca_2", platform_options: { title: "Day 1", visibility: "public" }, custom_content: "Own text" }],
      scheduled_for: "2026-12-01T15:00:00.000Z",
      requires_approval: true,
      idempotency_key: "p1",
    });
    await client.listPosts({ status: "draft,scheduled", connected_account_id: "ca_1", tag: "client:ac*", limit: 5 });
    await client.getPost("po_1");
    await client.updatePost("po_1", { queued_from_profile: true, queue_id: "q_1", tags: { client: null } });
    await client.deletePost("po_1");
    await client.getPostMetrics("po_1");
    expect(calls.map(route)).toEqual([
      "POST /connected-accounts/connect",
      "GET /connected-accounts",
      "GET /connected-accounts?links=true",
      "DELETE /connected-accounts/ca%2F1",
      "POST /posts",
      "GET /posts?status=draft%2Cscheduled&connected_account_id=ca_1&tag=client%3Aac*&limit=5",
      "GET /posts/po_1",
      "POST /posts/po_1",
      "DELETE /posts/po_1",
      "GET /posts/po_1/metrics",
    ]);
    expect(calls[0]!.body).toEqual({ platform: "tiktok", return_to: "page" });
    expect(calls[4]!.body).toEqual({
      content: "Day 1",
      media: { job_id: "j1" },
      accounts: ["ca_1", { id: "ca_2", platform_options: { title: "Day 1", visibility: "public" }, custom_content: "Own text" }],
      scheduled_for: "2026-12-01T15:00:00.000Z",
      requires_approval: true,
      idempotency_key: "p1",
    });
    expect(calls[7]!.body).toEqual({ queued_from_profile: true, queue_id: "q_1", tags: { client: null } });
    expect(calls[8]!.body).toBeUndefined();
  });

  test("queues and comment automations have their method, path and body", async () => {
    const { calls, client } = fake();
    const slots = [{ day_of_week: 1, time: "09:00" }];
    await client.createQueue({ name: "Weekday mornings", timezone: "America/New_York", slots });
    await client.listQueues();
    await client.getQueue();
    await client.getQueue("q/1");
    await client.updateQueue("default", { is_default: true, slots });
    await client.deleteQueue("q_1");
    await client.getNextQueueSlot();
    await client.previewQueueSlots("q_1", { count: 5 });
    const definition = {
      name: "Link",
      status: "active" as const,
      trigger: {
        type: "comment.keyword" as const,
        filter: { left: {}, op: "matches_text" as const, right: { keywords: ["link"], mode: "contains" as const, typoTolerance: true } },
        entry: ["dm"],
      },
      graph: { nodes: [{ id: "dm", type: "messages.send", config: { via: "trigger", text: "Here" } }], edges: [] },
      limits: { repeat: { mode: "once" as const } },
    };
    await client.createCommentAutomation("ca_1", definition);
    await client.listCommentAutomations("ca_1");
    await client.getCommentAutomation("ca_1", "au_1");
    await client.updateCommentAutomation("ca_1", "au_1", { status: "paused", if_match: 3 });
    await client.activateCommentAutomation("ca_1", "au_1");
    await client.activateCommentAutomation("ca_1", "au_1", { rewind: { enabled: true, windowHours: 48 } });
    await client.pauseCommentAutomation("ca_1", "au_1");
    await client.deleteCommentAutomation("ca_1", "au_1");
    expect(calls.map(route)).toEqual([
      "POST /queues",
      "GET /queues",
      "GET /queues/default",
      "GET /queues/q%2F1",
      "POST /queues/default",
      "DELETE /queues/q_1",
      "GET /queues/default/slots/next",
      "GET /queues/q_1/slots?count=5",
      "POST /connected-accounts/ca_1/comment-automations",
      "GET /connected-accounts/ca_1/comment-automations",
      "GET /connected-accounts/ca_1/comment-automations/au_1",
      "POST /connected-accounts/ca_1/comment-automations/au_1",
      "POST /connected-accounts/ca_1/comment-automations/au_1/activate",
      "POST /connected-accounts/ca_1/comment-automations/au_1/activate",
      "POST /connected-accounts/ca_1/comment-automations/au_1/pause",
      "DELETE /connected-accounts/ca_1/comment-automations/au_1",
    ]);
    expect(calls[0]!.body).toEqual({ name: "Weekday mornings", timezone: "America/New_York", slots });
    expect(calls[4]!.body).toEqual({ is_default: true, slots });
    expect(calls[8]!.body).toEqual(definition);
    expect(calls[11]!.body).toEqual({ status: "paused", if_match: 3 });
    expect(calls[12]!.body).toBeUndefined();
    expect(calls[13]!.body).toEqual({ rewind: { enabled: true, windowHours: 48 } });
    expect(calls[14]!.body).toBeUndefined();
  });

  test("a plan without publishing points fixUrl at the upgrade link", async () => {
    const { client } = fake(() =>
      Response.json(
        { code: "upgrade_required", message: "not in your plan", reason: "not_in_plan:publish", upgrade_url: "https://checkout.stripe.com/u" },
        { status: 402 },
      ),
    );
    const error = await client.listConnectedAccounts().catch((e) => e);
    expect(error.code).toBe("upgrade_required");
    expect(error.fixUrl).toBe("https://checkout.stripe.com/u");
  });
});

describe("publishing CLI helpers", () => {
  const fail = (message: string): never => {
    throw new Error(message);
  };
  const flag = (args: { flags: Record<string, string | true> }, name: string) => {
    const value = args.flags[name];
    return typeof value === "string" ? value : undefined;
  };
  const cli = { fail, flag };
  const args = (flags: Record<string, string | true>, all?: Record<string, string[]>) => ({ positional: [], flags, all });

  test("automationUpdateBody adds if_match from --if-match, and automationRewind reads --rewind", () => {
    expect(automationUpdateBody({ status: "paused" }, args({}), cli)).toEqual({ status: "paused" });
    expect(automationUpdateBody({ status: "paused" }, args({ "if-match": "4" }), cli)).toEqual({ status: "paused", if_match: 4 });
    expect(() => automationUpdateBody({}, args({ rewind: true }), cli)).toThrow("unknown update-comment-automation flag");
    expect(automationRewind(args({}), cli)).toEqual({});
    expect(automationRewind(args({ rewind: true }), cli)).toEqual({ rewind: { enabled: true } });
    expect(automationRewind(args({ rewind: true, "window-hours": "72" }), cli)).toEqual({ rewind: { enabled: true, windowHours: 72 } });
    expect(() => automationRewind(args({ "window-hours": "72" }), cli)).toThrow("goes with --rewind");
    expect(() => automationRewind(args({ rewind: true, "window-hours": "200" }), cli)).toThrow("1 to 168");
  });

  test("isoTime takes ISO times only and answers in UTC", () => {
    expect(isoTime("2026-12-01T10:00:00-05:00", fail)).toBe("2026-12-01T15:00:00.000Z");
    expect(() => isoTime("tomorrow", fail)).toThrow("--scheduled-for must be an ISO time");
    expect(() => isoTime("2026-12-01", fail)).toThrow("--scheduled-for must be an ISO time");
    expect(() => isoTime("2026-12-01T15:00:00", fail)).toThrow("--scheduled-for must be an ISO time");
  });

  test("createPostBody builds the body from flags, with per-account options", () => {
    const dir = mkdtempSync(join(tmpdir(), "vj-post-"));
    writeFileSync(join(dir, "options.json"), JSON.stringify({ ca_2: { title: "Day 1" } }));
    writeFileSync(join(dir, "content.txt"), "Line one\nLine two\n");
    expect(
      createPostBody(
        args(
          { job: "j1", accounts: "ca_1, ca_2", "content-file": join(dir, "content.txt"), options: join(dir, "options.json"), "scheduled-for": "2026-12-01T15:00:00Z", key: "k1", "requires-approval": "true", project: "film" },
          { tag: ["client=acme"] },
        ),
        cli,
      ),
    ).toEqual({
      content: "Line one\nLine two",
      media: { job_id: "j1" },
      accounts: ["ca_1", { id: "ca_2", platform_options: { title: "Day 1" } }],
      scheduled_for: "2026-12-01T15:00:00.000Z",
      requires_approval: true,
      project: "film",
      tags: { client: "acme" },
      idempotency_key: "k1",
    });
    expect(createPostBody(args({ hash: "h1", type: "image", accounts: "ca_1", "publish-now": true }), cli)).toEqual({
      media: { hash: "h1", type: "image" },
      accounts: ["ca_1"],
      publish_now: true,
    });
    expect(createPostBody(args({ job: "j1", accounts: "ca_1", "queued-from-profile": true, "queue-id": "q_1" }), cli)).toEqual({
      media: { job_id: "j1" },
      accounts: ["ca_1"],
      queued_from_profile: true,
      queue_id: "q_1",
    });
    expect(createPostBody(args({ content: "Later", draft: true }), cli)).toEqual({ content: "Later", is_draft: true });
    expect(createPostBody(args({ content: "No time" }), cli)).toEqual({ content: "No time" });
  });

  test("createPostBody refuses a missing video or accounts, doubled timing, a bad type and stray options", () => {
    expect(() => createPostBody(args({ accounts: "a", "publish-now": true }), cli)).toThrow("--job");
    expect(() => createPostBody(args({ job: "j", hash: "h", accounts: "a", "publish-now": true }), cli)).toThrow("one of them");
    expect(() => createPostBody(args({ job: "j", "publish-now": true }), cli)).toThrow("--accounts");
    expect(() => createPostBody(args({ job: "j", type: "video", accounts: "a", "publish-now": true }), cli)).toThrow("--type");
    expect(() => createPostBody(args({ job: "j", accounts: "a", "publish-now": true, draft: true }), cli)).toThrow("at most one");
    expect(() => createPostBody(args({ job: "j", accounts: "a", "publish-now": true, "queue-id": "q" }), cli)).toThrow("--queue-id");
    expect(() => createPostBody(args({ job: "j", accounts: "a", "publish-now": true, at: "now" }), cli)).toThrow("unknown create-post flag --at");
    expect(() => createPostBody(args({ job: "j", accounts: "a", "scheduled-for": true }), cli)).toThrow("requires a value");
    const dir = mkdtempSync(join(tmpdir(), "vj-post-"));
    writeFileSync(join(dir, "o.json"), JSON.stringify({ other: {} }));
    expect(() => createPostBody(args({ job: "j", accounts: "a", "publish-now": true, options: join(dir, "o.json") }), cli)).toThrow("not in --accounts");
  });

  test("updatePostBody sends only what is given", () => {
    expect(() => updatePostBody(args({}), cli)).toThrow("nothing to change");
    expect(updatePostBody(args({ draft: true, project: "none", "requires-approval": "false" }), cli)).toEqual({
      is_draft: true,
      project: null,
      requires_approval: false,
    });
    expect(updatePostBody(args({ "replace-tags": true }, { tag: ["a=b"] }), cli)).toEqual({ tags: { a: "b" }, replace_tags: true });
  });

  test("slotFlags reads day@time slots", () => {
    expect(slotFlags(args({}, { slot: ["1@09:00", "6@18:30"] }), fail)).toEqual([
      { day_of_week: 1, time: "09:00" },
      { day_of_week: 6, time: "18:30" },
    ]);
    expect(slotFlags(args({}), fail)).toBeUndefined();
    expect(() => slotFlags(args({}, { slot: ["7@09:00"] }), fail)).toThrow("is not a slot");
    expect(() => slotFlags(args({}, { slot: ["1@9:00"] }), fail)).toThrow("is not a slot");
  });
});

describe("vidjutsu publishing commands (CLI against a fake API)", () => {
  test("connect prints the link, create-post sends the body, reads list and get", async () => {
    const seen: { route: string; body?: unknown }[] = [];
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      async fetch(request) {
        const url = new URL(request.url);
        const body = request.method === "POST" ? await request.json() : undefined;
        seen.push({ route: `${request.method} ${url.pathname}${url.search}`, body });
        if (url.pathname === "/connected-accounts/connect") {
          return Response.json({ url: "https://connect.test/x", expires_at: "2026-12-01T00:00:00Z", platform: "youtube" });
        }
        if (url.pathname === "/posts" && request.method === "POST") return Response.json({ post: { id: "po_1", status: "scheduled" } }, { status: 201 });
        if (url.pathname === "/posts") return Response.json({ posts: [], next_cursor: null });
        if (url.pathname === "/queues/default/slots/next") return Response.json({ slot: "2026-12-01T14:00:00Z", timezone: "America/New_York", queue_id: "q_1" });
        return Response.json({ code: "not_found", message: "no" }, { status: 404 });
      },
    });
    try {
      const env = { ...process.env, VIDJUTSU_API_KEY: "vj_test", VIDJUTSU_API_URL: server.url.href.replace(/\/$/, "") };
      const cli = async (...args: string[]) => {
        const run = Bun.spawn(["bun", "run", join(import.meta.dir, "../src/cli/index.ts"), ...args], { env, stdout: "pipe", stderr: "pipe" });
        const [out, err, code] = await Promise.all([new Response(run.stdout).text(), new Response(run.stderr).text(), run.exited]);
        return { out, err, code };
      };
      const connect = await cli("connect-account", "youtube", "--return-to", "page");
      expect(connect.code).toBe(0);
      expect(connect.err).toContain("https://connect.test/x");
      const created = await cli("create-post", "--job", "j1", "--accounts", "ca_1", "--content", "Day 1", "--scheduled-for", "2026-12-01T15:00:00Z");
      expect(created.code).toBe(0);
      expect(created.err).toContain("Queued by VidJutsu");
      expect(JSON.parse(created.out).post.id).toBe("po_1");
      const listed = await cli("list-posts", "--status", "failed", "--account", "ca_1");
      expect(listed.code).toBe(0);
      const slot = await cli("get-next-queue-slot");
      expect(slot.code).toBe(0);
      expect(JSON.parse(slot.out).queue_id).toBe("q_1");
      expect((await cli("connect-account", "x")).code).toBe(1);
      expect((await cli("list-posts", "--status", "canceled")).code).toBe(1);
      expect((await cli("posts")).code).toBe(1);
      expect(seen).toEqual([
        { route: "POST /connected-accounts/connect", body: { platform: "youtube", return_to: "page" } },
        {
          route: "POST /posts",
          body: { content: "Day 1", media: { job_id: "j1" }, accounts: ["ca_1"], scheduled_for: "2026-12-01T15:00:00.000Z" },
        },
        { route: "GET /posts?status=failed&connected_account_id=ca_1", body: undefined },
        { route: "GET /queues/default/slots/next", body: undefined },
      ]);
    } finally {
      server.stop(true);
    }
  });

  test("TikTok publish now or later sends one request and reports only the returned delivery status", async () => {
    const seen: { route: string; body?: unknown }[] = [];
    const platformOptions = { privacy_level: "SELF_ONLY", allow_comment: false, allow_duet: false, allow_stitch: false };
    const accounts = [{ id: "ca_tiktok", platform_options: platformOptions }];
    const at = "2027-01-03T18:00:00.000Z";
    const held = { post: { id: "po_tiktok", status: "pending_approval", targets: [{ platform: "tiktok", status: "pending" }] } };
    const queued = { post: { id: "po_later", status: "scheduled", scheduled_for: at } };
    const publishing = { post: { id: "po_tiktok", status: "publishing" } };
    const published = { post: { id: "po_tiktok", status: "published", targets: [{ platform: "tiktok", status: "published", url: "https://tiktok.invalid/post" }] } };
    let reads = 0;
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      async fetch(request) {
        const { pathname } = new URL(request.url);
        const name = `${request.method} ${pathname}`;
        const body = request.method === "POST" ? await request.json() as Record<string, unknown> : undefined;
        seen.push({ route: name, ...(body ? { body } : {}) });
        if (name === "GET /posts/po_tiktok") return Response.json(++reads === 1 ? publishing : published);
        if (name !== "POST /posts") return new Response(null, { status: 404 });
        if (JSON.stringify(body?.accounts) !== JSON.stringify(accounts)) {
          return Response.json({ code: "invalid_request", message: "Unexpected TikTok destination settings" }, { status: 400 });
        }
        if (body?.content === "blocked") {
          return Response.json({ code: "payment_failed", message: "Past due", payment_url: "https://payments.invalid" }, { status: 402 });
        }
        return Response.json(body?.scheduled_for ? queued : held, { status: 201 });
      },
    });
    const dir = mkdtempSync(join(tmpdir(), "vj-cli-tiktok-"));
    try {
      const optionsPath = join(dir, "tiktok-options.json");
      writeFileSync(optionsPath, JSON.stringify({ ca_tiktok: platformOptions }));
      const env = { PATH: process.env.PATH, VIDJUTSU_API_KEY: "vj_test", VIDJUTSU_API_URL: server.url.origin };
      const cli = async (...args: string[]) => {
        const run = Bun.spawn(["bun", "run", join(import.meta.dir, "../src/cli/index.ts"), ...args], { env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
        const [out, err, code] = await Promise.all([new Response(run.stdout).text(), new Response(run.stderr).text(), run.exited]);
        return { out, err, code };
      };
      const create = (...args: string[]) => cli("create-post", "--job", "j1", "--accounts", "ca_tiktok", "--options", optionsPath, ...args);
      const help = await cli("create-post", "--help");
      expect(help.err).toContain("--scheduled-for <ISO time>");
      expect(help.err).toContain("YouTube requires a title");
      const missingTime = await create("--scheduled-for");
      expect(missingTime.code).toBe(1);
      expect(missingTime.err).toContain("--scheduled-for requires a value");
      expect((await create("--scheduled-for", "2027-01-03T13:00:00")).code).toBe(1);
      expect((await create("--scheduled-for", "2027-02-29T13:00:00Z")).err).toContain("--scheduled-for must be an ISO time");
      expect((await create("--scheduled-fro", at)).code).toBe(1);
      expect((await create("--express-consent-given", "true")).code).toBe(1);
      expect(seen).toEqual([]);

      const now = await create("--publish-now", "--key", "video-1", "--requires-approval", "true");
      expect(now.code).toBe(0);
      expect(JSON.parse(now.out)).toEqual(held);
      expect(now.err).toContain("Held for owner approval");
      expect(now.err).not.toMatch(/successfully|is published|accepted/i);

      const later = await create("--scheduled-for", "2027-01-03T13:00:00-05:00");
      expect(later.code).toBe(0);
      expect(JSON.parse(later.out)).toEqual(queued);
      expect(later.err).toContain(`Queued by VidJutsu for ${at}`);

      const progress = await cli("get-post", "po_tiktok");
      expect(JSON.parse(progress.out)).toEqual(publishing);
      expect(progress.err).toContain("Publication is not confirmed");
      const confirmed = await cli("get-post", "po_tiktok");
      expect(JSON.parse(confirmed.out)).toEqual(published);
      expect(confirmed.err).toContain("VidJutsu reports that the post is published");

      const rejected = await create("--publish-now", "--content", "blocked");
      expect(rejected.code).toBe(1);
      expect(rejected.out).toBe("");
      expect(rejected.err).toContain("payment_failed");
      expect(rejected.err).not.toMatch(/queued|is published/i);
      const request = { accounts, media: { job_id: "j1" } };
      expect(seen).toEqual([
        { route: "POST /posts", body: { ...request, publish_now: true, requires_approval: true, idempotency_key: "video-1" } },
        { route: "POST /posts", body: { ...request, scheduled_for: at } },
        { route: "GET /posts/po_tiktok" },
        { route: "GET /posts/po_tiktok" },
        { route: "POST /posts", body: { ...request, publish_now: true, content: "blocked" } },
      ]);
    } finally {
      server.stop(true);
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
