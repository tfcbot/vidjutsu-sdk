// Run history, contacts, DM sequences, broadcasts, workflows, event and scheduled
// automations and templates: one command per API operation (list-contacts,
// create-sequence, send-broadcast, ...), in kebab-case. Path ids come first as
// arguments, a request body is a JSON file (or - for stdin), and a list's filters
// are flags. Workflows and event and scheduled automations are written by agents
// through the API; the web app only shows them.
import { readFileSync } from "node:fs";
import type { JsonObject } from "../client";
import type { Cli } from "./graphics";

type Args = { positional: string[]; flags: Record<string, string | true>; all?: Record<string, string[]> };

type Spec = {
  /** Labels of the ids in the path, in order. */
  ids: string[];
  /** A JSON file (or -) with the request body. */
  body?: "required" | "optional";
  /** Flags of a list, written --name, sent as name (dashes become underscores). */
  flags?: string[];
  /** update-*: --if-match adds if_match to the body. */
  ifMatch?: boolean;
};

const PAGE = ["limit", "cursor"];
const RUNS = ["status", ...PAGE];
const KINDS = [
  { noun: "workflow", label: "workflow id" },
  { noun: "event-automation", label: "event automation id" },
  { noun: "scheduled-automation", label: "scheduled automation id" },
];

const SPECS: Record<string, Spec> = {
  "list-automation-runs": { ids: ["connected account id", "automation id"], flags: RUNS },
  "get-automation-run": { ids: ["connected account id", "automation id", "run id"] },
  "list-automation-run-events": { ids: ["connected account id", "automation id", "run id"], flags: ["limit"] },
  "list-contacts": { ids: [], flags: ["search", "tags", "subscribed", "platform", "account", ...PAGE] },
  "list-contact-tags": { ids: [] },
  "list-contact-fields": { ids: [] },
  "create-contact-field": { ids: [], body: "required" },
  "update-contact-field": { ids: ["field id"], body: "required" },
  "delete-contact-field": { ids: ["field id"] },
  "create-contact-import": { ids: [], body: "required" },
  "get-contact-job": { ids: ["job id"] },
  "list-contact-opt-outs": { ids: [] },
  "create-contact-opt-out": { ids: [], body: "required" },
  "delete-contact-opt-out": { ids: [], body: "required" },
  "create-contact": { ids: [], body: "required" },
  "get-contact": { ids: ["contact id"] },
  "update-contact": { ids: ["contact id"], body: "required" },
  "delete-contact": { ids: ["contact id"] },
  "list-contact-channels": { ids: ["contact id"] },
  "list-sequences": { ids: [] },
  "create-sequence": { ids: [], body: "required" },
  "get-sequence": { ids: ["sequence id"] },
  "update-sequence": { ids: ["sequence id"], body: "required", ifMatch: true },
  "delete-sequence": { ids: ["sequence id"] },
  "activate-sequence": { ids: ["sequence id"] },
  "pause-sequence": { ids: ["sequence id"] },
  "list-sequence-runs": { ids: ["sequence id"], flags: RUNS },
  "get-sequence-run": { ids: ["sequence id", "run id"] },
  "list-sequence-run-events": { ids: ["sequence id", "run id"], flags: ["limit"] },
  "create-sequence-enrollment": { ids: ["sequence id"], body: "required" },
  "delete-sequence-enrollment": { ids: ["sequence id", "contact id"] },
  "list-broadcasts": { ids: [], flags: ["status", ...PAGE] },
  "create-broadcast": { ids: [], body: "required" },
  "get-broadcast": { ids: ["broadcast id"] },
  "update-broadcast": { ids: ["broadcast id"], body: "required" },
  "delete-broadcast": { ids: ["broadcast id"] },
  "schedule-broadcast": { ids: ["broadcast id"], body: "required" },
  "send-broadcast": { ids: ["broadcast id"] },
  "cancel-broadcast": { ids: ["broadcast id"] },
  "list-broadcast-recipients": { ids: ["broadcast id"], flags: ["status", ...PAGE] },
  "add-broadcast-recipients": { ids: ["broadcast id"], body: "required" },
  "create-broadcast-recipient-import": { ids: ["broadcast id"], body: "required" },
  "list-automation-templates": { ids: [], flags: PAGE },
  "get-automation-template": { ids: ["template id"] },
  "install-automation-template": { ids: ["template id"], body: "optional" },
  "get-job": { ids: ["job id"] },
};
for (const { noun, label } of KINDS) {
  Object.assign(SPECS, {
    [`list-${noun}s`]: { ids: [] },
    [`create-${noun}`]: { ids: [], body: "required" },
    [`get-${noun}`]: { ids: [label] },
    [`update-${noun}`]: { ids: [label], body: "required", ifMatch: true },
    [`delete-${noun}`]: { ids: [label] },
    [`activate-${noun}`]: { ids: [label] },
    [`pause-${noun}`]: { ids: [label] },
    [`list-${noun}-runs`]: { ids: [label], flags: RUNS },
    [`get-${noun}-run`]: { ids: [label, "run id"] },
    [`list-${noun}-run-events`]: { ids: [label, "run id"], flags: ["limit"] },
    [`create-${noun}-dry-run`]: { ids: [label], body: "optional" },
    [`get-${noun}-dry-run-sample`]: { ids: [label] },
  } satisfies Record<string, Spec>);
}
Object.assign(SPECS, {
  "list-workflow-versions": { ids: ["workflow id"], flags: ["limit"] },
  "get-workflow-version": { ids: ["workflow id", "version"] },
  "restore-workflow-version": { ids: ["workflow id", "version"] },
  "preview-event-automation": { ids: ["event automation id"], flags: ["limit"] },
  "preview-scheduled-automation": { ids: ["scheduled automation id"], flags: ["limit"] },
} satisfies Record<string, Spec>);
// The pre-existing 2.12.0 commands keep their own code in publishing.ts.

/** The commands of this file, as typed after `vidjutsu`. */
export const AUTOMATION_COMMANDS = new Set(Object.keys(SPECS));

export const AUTOMATION_HELP = `Run history, contacts, sequences, broadcasts and automations
  Path ids come first. A request body is a JSON file (or -); filters are flags.
  list-automation-runs <connected_account_id> <automation_id> [--status live|paused|completed|exited|failed] [--limit <n>] [--cursor <c>]
  get-automation-run <connected_account_id> <automation_id> <run_id>
  list-automation-run-events <connected_account_id> <automation_id> <run_id> [--limit <n>]
  Contacts
    list-contacts [--search <text>] [--tags <a,b>] [--subscribed true|false] [--platform <p>] [--account <id>] [--limit <n>] [--cursor <c>]
    create-contact <contact.json | -> | get-contact <contact_id> | update-contact <contact_id> <fields.json | ->
    delete-contact <contact_id> | list-contact-channels <contact_id> | list-contact-tags
    list-contact-fields | create-contact-field <field.json | -> | update-contact-field <field_id> <fields.json | -> | delete-contact-field <field_id>
    create-contact-import <contacts.json | ->      1 to 1000 at a time; read the job with get-job
    list-contact-opt-outs | create-contact-opt-out <opt-out.json | -> | delete-contact-opt-out <opt-out.json | ->
  Instagram DM sequences
    list-sequences | get-sequence <id> | create-sequence <sequence.json | -> | delete-sequence <id>
    update-sequence <id> <fields.json | -> [--if-match <version>]
    activate-sequence <id> | pause-sequence <id>
    list-sequence-runs <id> [--status <s>] [--limit <n>] [--cursor <c>] | get-sequence-run <id> <run_id> | list-sequence-run-events <id> <run_id> [--limit <n>]
    create-sequence-enrollment <id> <contact_ids.json | ->   {"contact_ids": [...]}; read the job with get-job
    delete-sequence-enrollment <id> <contact_id>
  Instagram broadcasts
    list-broadcasts [--status <s>] [--limit <n>] [--cursor <c>] | get-broadcast <id> | create-broadcast <broadcast.json | ->
    update-broadcast <id> <fields.json | -> | delete-broadcast <id>
    schedule-broadcast <id> <{"scheduled_at": ISO time}.json | -> | cancel-broadcast <id>
    send-broadcast <id>                 Messages every recipient now and cannot be taken back: confirm with the person first.
    list-broadcast-recipients <id> [--status <s>] [--limit <n>] [--cursor <c>]
    add-broadcast-recipients <id> <contact_ids.json | -> | create-broadcast-recipient-import <id> <contact_ids.json | ->
  get-job <job_id>                     A contact import, sequence enrollment, broadcast send or recipient import
  Workflows, event automations and scheduled automations (agents write them; the web app shows them)
    <kind> is workflow, event-automation or scheduled-automation:
    list-<kind>s | get-<kind> <id> | create-<kind> <definition.json | -> | delete-<kind> <id>
    update-<kind> <id> <fields.json | -> [--if-match <version>]   Each top-level field replaces that field whole.
    activate-<kind> <id> | pause-<kind> <id>
    list-<kind>-runs <id> [--status <s>] [--limit <n>] [--cursor <c>] | get-<kind>-run <id> <run_id> | list-<kind>-run-events <id> <run_id> [--limit <n>]
    create-<kind>-dry-run <id> [<example.json | ->]    Try it on an example; nothing is sent or changed
    get-<kind>-dry-run-sample <id>                     An example body to start from
    list-workflow-versions <id> [--limit <n>] | get-workflow-version <id> <version> | restore-workflow-version <id> <version>
    preview-event-automation <id> [--limit <n>] | preview-scheduled-automation <id> [--limit <n>]
  Templates
    list-automation-templates [--limit <n>] [--cursor <c>] | get-automation-template <id>
    install-automation-template <id> [<install.json | ->]   {inputs?, targets?, status?}`;

function camel(command: string): string {
  return command.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

function readJson(path: string): JsonObject {
  return JSON.parse(readFileSync(path === "-" ? 0 : path, "utf8")) as JsonObject;
}

const QUERY_NAMES: Record<string, string> = { account: "connected_account_id", subscribed: "is_subscribed" };

/** The query of a list from its flags: --account is connected_account_id, --subscribed is is_subscribed, --limit is a whole number. */
export function listQuery(command: string, args: Args, allowed: string[], cli: Pick<Cli, "fail" | "flag">): Record<string, string | number | boolean> {
  for (const name of Object.keys(args.flags)) {
    if (!allowed.includes(name) && name !== "if-match") cli.fail(`unknown ${command} flag --${name}`);
    if (args.flags[name] === true) cli.fail(`--${name} requires a value`);
  }
  const out: Record<string, string | number | boolean> = {};
  for (const name of allowed) {
    const value = cli.flag(args, name);
    if (value === undefined) continue;
    let sent: string | number | boolean = value;
    if (name === "limit") {
      if (!/^\d+$/.test(value)) cli.fail("--limit must be a whole number");
      sent = Number(value);
    } else if (name === "subscribed") {
      if (value !== "true" && value !== "false") cli.fail("--subscribed must be true or false");
      sent = value === "true";
    }
    out[QUERY_NAMES[name] ?? name.replaceAll("-", "_")] = sent;
  }
  return out;
}

/** An update body: the fields in the file, plus --if-match (the version you read). */
export function withIfMatch(body: JsonObject, args: Args, cli: Pick<Cli, "flag">): JsonObject {
  const ifMatch = cli.flag(args, "if-match");
  if (ifMatch === undefined) return body;
  return { ...body, if_match: /^\d+$/.test(ifMatch) ? Number(ifMatch) : ifMatch };
}

/** Run one of these commands: `rest` are the arguments after it. */
export async function automations(command: string, rest: string[], args: Args, cli: Cli): Promise<void> {
  const spec = SPECS[command];
  if (!spec) return cli.fail(`unknown command ${command} (see vidjutsu --help)`);
  const ids = spec.ids.map((label, i) => cli.need(rest[i], label));
  const params: unknown[] = [...ids];
  const next = rest[spec.ids.length];
  if (spec.flags) {
    params.push(listQuery(command, args, spec.flags, cli));
  } else {
    for (const name of Object.keys(args.flags)) if (!(spec.ifMatch && name === "if-match")) cli.fail(`unknown ${command} flag --${name}`);
  }
  if (spec.body) {
    if (spec.body === "required" || next !== undefined) {
      const body = readJson(cli.need(next, "body file (or -)"));
      params.push(spec.ifMatch ? withIfMatch(body, args, cli) : body);
    }
  }
  // Each command is the kebab-case of a client method (list-contacts is listContacts).
  const api = cli.client();
  const method = (api as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[camel(command)];
  if (!method) return cli.fail(`unknown command ${command} (see vidjutsu --help)`);
  return cli.print(await method.apply(api, params));
}

