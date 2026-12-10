import { describe, expect, test } from "bun:test";
import { VidJutsu } from "../src/client";
import { AUTOMATION_COMMANDS, listQuery, withIfMatch } from "../src/cli/automations";

type Call = { url: string; method: string; body?: unknown };

function fake() {
  const calls: Call[] = [];
  const fetcher = (async (url: string, init: RequestInit = {}) => {
    calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(init.body as string) : undefined });
    return Response.json({});
  }) as unknown as typeof fetch;
  return { calls, client: new VidJutsu({ apiKey: "k", baseUrl: "https://api.test", fetch: fetcher }) };
}

// Every operation the gateway added for runs, contacts, sequences, broadcasts,
// workflows, event and scheduled automations and templates: SDK method, its
// arguments (ids first, then a body) and the route it calls.
const ROUTES: [string, unknown[], string, boolean?][] = [
    ["listAutomationRuns", ["id1", "id2"], "GET /connected-accounts/id1/comment-automations/id2/runs"],
    ["getAutomationRun", ["id1", "id2", "id3"], "GET /connected-accounts/id1/comment-automations/id2/runs/id3"],
    ["listAutomationRunEvents", ["id1", "id2", "id3"], "GET /connected-accounts/id1/comment-automations/id2/runs/id3/events"],
    ["listContacts", [], "GET /contacts"],
    ["listContactTags", [], "GET /contacts/tags"],
    ["listContactFields", [], "GET /contacts/fields"],
    ["createContactField", [{ x: 1 } as never], "POST /contacts/fields", true],
    ["updateContactField", ["id1", { x: 1 } as never], "POST /contacts/fields/id1", true],
    ["deleteContactField", ["id1"], "DELETE /contacts/fields/id1"],
    ["createContactImport", [{ x: 1 } as never], "POST /contacts/imports", true],
    ["getContactJob", ["id1"], "GET /contacts/jobs/id1"],
    ["listContactOptOuts", [], "GET /contacts/opt-outs"],
    ["createContactOptOut", [{ x: 1 } as never], "POST /contacts/opt-outs", true],
    ["deleteContactOptOut", [{ x: 1 } as never], "POST /contacts/opt-outs/delete", true],
    ["createContact", [{ x: 1 } as never], "POST /contacts", true],
    ["getContact", ["id1"], "GET /contacts/id1"],
    ["updateContact", ["id1", { x: 1 } as never], "POST /contacts/id1", true],
    ["deleteContact", ["id1"], "DELETE /contacts/id1"],
    ["listContactChannels", ["id1"], "GET /contacts/id1/channels"],
    ["listSequences", [], "GET /sequences"],
    ["createSequence", [{ x: 1 } as never], "POST /sequences", true],
    ["getSequence", ["id1"], "GET /sequences/id1"],
    ["updateSequence", ["id1", { x: 1 } as never], "POST /sequences/id1", true],
    ["deleteSequence", ["id1"], "DELETE /sequences/id1"],
    ["activateSequence", ["id1"], "POST /sequences/id1/activate"],
    ["pauseSequence", ["id1"], "POST /sequences/id1/pause"],
    ["listSequenceRuns", ["id1"], "GET /sequences/id1/runs"],
    ["getSequenceRun", ["id1", "id2"], "GET /sequences/id1/runs/id2"],
    ["listSequenceRunEvents", ["id1", "id2"], "GET /sequences/id1/runs/id2/events"],
    ["createSequenceEnrollment", ["id1", { x: 1 } as never], "POST /sequences/id1/enrollments", true],
    ["deleteSequenceEnrollment", ["id1", "id2"], "DELETE /sequences/id1/enrollments/id2"],
    ["listBroadcasts", [], "GET /broadcasts"],
    ["createBroadcast", [{ x: 1 } as never], "POST /broadcasts", true],
    ["getBroadcast", ["id1"], "GET /broadcasts/id1"],
    ["updateBroadcast", ["id1", { x: 1 } as never], "POST /broadcasts/id1", true],
    ["deleteBroadcast", ["id1"], "DELETE /broadcasts/id1"],
    ["scheduleBroadcast", ["id1", { x: 1 } as never], "POST /broadcasts/id1/schedule", true],
    ["sendBroadcast", ["id1"], "POST /broadcasts/id1/send"],
    ["cancelBroadcast", ["id1"], "POST /broadcasts/id1/cancel"],
    ["listBroadcastRecipients", ["id1"], "GET /broadcasts/id1/recipients"],
    ["addBroadcastRecipients", ["id1", { x: 1 } as never], "POST /broadcasts/id1/recipients", true],
    ["createBroadcastRecipientImport", ["id1", { x: 1 } as never], "POST /broadcasts/id1/recipient-imports", true],
    ["listWorkflows", [], "GET /workflows"],
    ["createWorkflow", [{ x: 1 } as never], "POST /workflows", true],
    ["getWorkflow", ["id1"], "GET /workflows/id1"],
    ["updateWorkflow", ["id1", { x: 1 } as never], "POST /workflows/id1", true],
    ["deleteWorkflow", ["id1"], "DELETE /workflows/id1"],
    ["activateWorkflow", ["id1"], "POST /workflows/id1/activate"],
    ["pauseWorkflow", ["id1"], "POST /workflows/id1/pause"],
    ["listWorkflowRuns", ["id1"], "GET /workflows/id1/runs"],
    ["getWorkflowRun", ["id1", "id2"], "GET /workflows/id1/runs/id2"],
    ["listWorkflowRunEvents", ["id1", "id2"], "GET /workflows/id1/runs/id2/events"],
    ["createWorkflowDryRun", ["id1", { x: 1 } as never], "POST /workflows/id1/dry-runs", true],
    ["getWorkflowDryRunSample", ["id1"], "GET /workflows/id1/dry-runs/sample"],
    ["listWorkflowVersions", ["id1"], "GET /workflows/id1/versions"],
    ["getWorkflowVersion", ["id1", "id2"], "GET /workflows/id1/versions/id2"],
    ["restoreWorkflowVersion", ["id1", "id2"], "POST /workflows/id1/versions/id2/restore"],
    ["listEventAutomations", [], "GET /event-automations"],
    ["createEventAutomation", [{ x: 1 } as never], "POST /event-automations", true],
    ["getEventAutomation", ["id1"], "GET /event-automations/id1"],
    ["updateEventAutomation", ["id1", { x: 1 } as never], "POST /event-automations/id1", true],
    ["deleteEventAutomation", ["id1"], "DELETE /event-automations/id1"],
    ["activateEventAutomation", ["id1"], "POST /event-automations/id1/activate"],
    ["pauseEventAutomation", ["id1"], "POST /event-automations/id1/pause"],
    ["listEventAutomationRuns", ["id1"], "GET /event-automations/id1/runs"],
    ["getEventAutomationRun", ["id1", "id2"], "GET /event-automations/id1/runs/id2"],
    ["listEventAutomationRunEvents", ["id1", "id2"], "GET /event-automations/id1/runs/id2/events"],
    ["createEventAutomationDryRun", ["id1", { x: 1 } as never], "POST /event-automations/id1/dry-runs", true],
    ["getEventAutomationDryRunSample", ["id1"], "GET /event-automations/id1/dry-runs/sample"],
    ["previewEventAutomation", ["id1"], "GET /event-automations/id1/preview"],
    ["listScheduledAutomations", [], "GET /scheduled-automations"],
    ["createScheduledAutomation", [{ x: 1 } as never], "POST /scheduled-automations", true],
    ["getScheduledAutomation", ["id1"], "GET /scheduled-automations/id1"],
    ["updateScheduledAutomation", ["id1", { x: 1 } as never], "POST /scheduled-automations/id1", true],
    ["deleteScheduledAutomation", ["id1"], "DELETE /scheduled-automations/id1"],
    ["activateScheduledAutomation", ["id1"], "POST /scheduled-automations/id1/activate"],
    ["pauseScheduledAutomation", ["id1"], "POST /scheduled-automations/id1/pause"],
    ["listScheduledAutomationRuns", ["id1"], "GET /scheduled-automations/id1/runs"],
    ["getScheduledAutomationRun", ["id1", "id2"], "GET /scheduled-automations/id1/runs/id2"],
    ["listScheduledAutomationRunEvents", ["id1", "id2"], "GET /scheduled-automations/id1/runs/id2/events"],
    ["createScheduledAutomationDryRun", ["id1", { x: 1 } as never], "POST /scheduled-automations/id1/dry-runs", true],
    ["getScheduledAutomationDryRunSample", ["id1"], "GET /scheduled-automations/id1/dry-runs/sample"],
    ["previewScheduledAutomation", ["id1"], "GET /scheduled-automations/id1/preview"],
    ["listAutomationTemplates", [], "GET /automation-templates"],
    ["getAutomationTemplate", ["id1"], "GET /automation-templates/id1"],
    ["installAutomationTemplate", ["id1", { x: 1 } as never], "POST /automation-templates/id1/install", true],
    ["getJob", ["id1"], "GET /publishing/jobs/id1"],];

describe("automations SDK", () => {
  for (const [method, args, expected, hasBody] of ROUTES) {
    test(`${method} calls ${expected}`, async () => {
      const { calls, client } = fake();
      await (client as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[method]!(...args);
      expect(calls).toHaveLength(1);
      expect(`${calls[0]!.method} ${calls[0]!.url.replace("https://api.test", "")}`).toBe(expected);
      if (hasBody) expect(calls[0]!.body).toEqual({ x: 1 });
      else expect(calls[0]!.body).toBeUndefined();
    });
  }

  test("lists send their filters as a query, and ids are encoded", async () => {
    const { calls, client } = fake();
    await client.listContacts({ search: "ann", tags: "vip,new", is_subscribed: true, connected_account_id: "ca_1", limit: 20 });
    await client.listSequenceRuns("seq/1", { status: "live", cursor: "n?" });
    await client.listBroadcastRecipients("b1", { status: "failed" });
    await client.previewEventAutomation("ea_1", { limit: 5 });
    expect(calls.map((c) => c.url.replace("https://api.test", ""))).toEqual([
      "/contacts?search=ann&tags=vip%2Cnew&is_subscribed=true&connected_account_id=ca_1&limit=20",
      "/sequences/seq%2F1/runs?status=live&cursor=n%3F",
      "/broadcasts/b1/recipients?status=failed",
      "/event-automations/ea_1/preview?limit=5",
    ]);
  });

  test("a broadcast made with send true goes out in the create call, and a draft carries no send", async () => {
    const { calls, client } = fake();
    await client.createBroadcast({ connected_account_id: "ca_1", name: "Draft", message: { text: "Hi" }, recipients: { contact_ids: ["c1"] } });
    await client.sendBroadcast("b1");
    expect(calls[0]!.body).toEqual({ connected_account_id: "ca_1", name: "Draft", message: { text: "Hi" }, recipients: { contact_ids: ["c1"] } });
    expect(calls[1]!.method + " " + calls[1]!.url).toBe("POST https://api.test/broadcasts/b1/send");
    expect(calls[1]!.body).toBeUndefined();
  });
});

describe("automations CLI", () => {
  const fail = (message: string): never => {
    throw new Error(message);
  };
  const flag = (args: { flags: Record<string, string | true> }, name: string) => (typeof args.flags[name] === "string" ? (args.flags[name] as string) : undefined);
  const cli = { fail, flag };
  const args = (flags: Record<string, string | true>) => ({ positional: [], flags });

  test("every command is the kebab-case of a client method", () => {
    const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
    const methods = new Set(Object.getOwnPropertyNames(VidJutsu.prototype).map(kebab));
    for (const command of AUTOMATION_COMMANDS) expect(methods.has(command)).toBe(true);
    expect(AUTOMATION_COMMANDS.size).toBe(87);
  });

  test("listQuery maps flags to the API's names", () => {
    const allowed = ["search", "subscribed", "account", "limit"];
    expect(listQuery("list-contacts", args({ search: "ann", subscribed: "false", account: "ca_1", limit: "5" }), allowed, cli)).toEqual({
      search: "ann",
      is_subscribed: false,
      connected_account_id: "ca_1",
      limit: 5,
    });
    expect(() => listQuery("list-contacts", args({ nope: "1" }), allowed, cli)).toThrow("unknown list-contacts flag --nope");
    expect(() => listQuery("list-contacts", args({ limit: "x" }), allowed, cli)).toThrow("whole number");
    expect(() => listQuery("list-contacts", args({ subscribed: "maybe" }), allowed, cli)).toThrow("true or false");
  });

  test("withIfMatch adds the version you read", () => {
    expect(withIfMatch({ name: "A" }, args({}), cli)).toEqual({ name: "A" });
    expect(withIfMatch({ name: "A" }, args({ "if-match": "7" }), cli)).toEqual({ name: "A", if_match: 7 });
  });
});
