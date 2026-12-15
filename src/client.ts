// VidJutsu Cloud client: the REST API at https://api.vidjutsu.ai, versioned
// by date in the VidJutsu-Version header.
//
// Every method maps to one public operation (the same names as the MCP
// tools). JSON in and out is snake_case, as the API sends it. Errors are
// thrown as VidJutsuError with the API's {code, message} and, for 402s, the
// link that fixes them (checkout_url, top_up_url, portal_url or upgrade_url).

import {
  preflightAsset, type UploadCheckpoint, type DeliveryGrant, type DeliveryGrantRequest, type DeliveryOptions, type DeliveryReceipt,
  type AssetData, type AssetOptions, type MediaAsset, type SourceAsset, type SourceKind,
  type ProjectSource, type ProjectTake, type RegisteredSource, type RegisteredMedia, type UploadedMedia,
  type ProductionJob, type ProductionStatus, type ProductionRequest, type ProjectManifest, type ProjectTemplate,
  type ProjectTemplateRef, type SavedProjectTemplate,
} from "./assets.js";

export const DEFAULT_BASE_URL = "https://api.vidjutsu.ai";
/** A bug report for reportBug. Only `summary` is required. */
export type BugReport = {
  /** What went wrong, in one line (up to 300 characters). */
  summary: string;
  /** Steps, what you expected and what happened (up to 10,000 characters). */
  details?: string;
  project?: string;
  /** The tool sending it and its version. */
  app?: { name?: string; version?: string; build?: string; os?: string };
  /** Recent log lines; the last 64 KB are kept. */
  logs?: string;
  sentry_event_id?: string;
  /** A PNG or JPEG of up to 2.5 MB, as base64. */
  screenshot?: { data: string; content_type: "image/png" | "image/jpeg" };
};

/** The API version this client was written against (Stripe-style dates). */
export const API_VERSION = "2026-11-03";
export const VERSION_HEADER = "VidJutsu-Version";

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };

export interface ClientOptions {
  /** A `vj_live_...` API key, or an OAuth access token. */
  apiKey?: string;
  /** Defaults to https://api.vidjutsu.ai. */
  baseUrl?: string;
  /** Defaults to the global fetch. */
  fetch?: typeof fetch;
  /** Pin a different API version (YYYY-MM-DD). Defaults to API_VERSION. */
  apiVersion?: string;
  /**
   * Who is acting, as history, Activity and change notices name you (sent as
   * the VidJutsu-Client header, e.g. "Claude Code"). Display only.
   */
  clientName?: string;
}

/** Query parameters: undefined values are left out. */
export type ListProjectsOptions = {
  cursor?: string;
  limit?: number;
  /** Tag filter: all keys must match; any of a key's values. `"*"` = any value, `"ac*"` = starts with `ac`. */
  tags?: Record<string, string | string[]>;
  /** Free text matched against project names and tags. */
  search?: string;
};
/** A project's tags, one value per key. */
export type ProjectTags = JsonObject & { project: string; tags: Record<string, string> };
/** A page of projects; every row carries `tags`. Pass `next_cursor` as cursor for the next page. */
export type ProjectList = JsonObject & { next_cursor?: string | null };
export type TagList = JsonObject & {
  tags: { key: string; values: { value: string; projects: number }[]; projects: number }[];
};

export type Query = Record<string, string | number | boolean | undefined>;

export class VidJutsuError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly body: JsonObject = {},
  ) {
    super(message);
    this.name = "VidJutsuError";
  }
  /** The link that fixes a 402 (sign-up, top-up, card or plan upgrade), when the API sent one. */
  get fixUrl(): string | undefined {
    const url = this.body.checkout_url ?? this.body.top_up_url ?? this.body.portal_url ?? this.body.upgrade_url;
    return typeof url === "string" ? url : undefined;
  }
}

export type MediaObject = {
  id: string;
  asset_hash: string;
  duration: number;
  kind: "video" | "audio" | "image";
  lineage: string[];
};

export type Ingested = JsonObject & { media: MediaObject & JsonObject; audio: (MediaObject & JsonObject) | null };

export type RenderJob = JsonObject & {
  job_id: string;
  state: "queued" | "running" | "succeeded" | "failed" | "canceled";
};
/** A job started by make_preview, make_transcript or studio_sound. `started: false` means nothing new was started (and nothing charged). */
export type StartedJob = JsonObject & { started?: boolean; job_id?: string };

/** One Server-Sent Event from a project's live stream. */
export interface ProjectEvent {
  /** `ready`, `revision`, `comment`, `shot_list`, `job`, `presence`, `working_on` or `reset`. */
  event: string;
  /** The notice's sequence number; snapshots (presence, working_on, job progress) have none. */
  id?: string;
  data: Json;
}

/** Burned-in captions for a render. One clean style; no extra charge. */
export type CaptionsOption = {
  on?: boolean;
  position?: "bottom" | "top";
  size?: "small" | "medium" | "large";
  background?: "solid" | "none";
};

/**
 * A shot list edit operation, named by `op`: scenes (add_scene, rename_scene, move_scene, remove_scene),
 * shots (add_shot, set_shot, move_shot, remove_shot), columns (add_column, rename_column, move_column,
 * hide_column, set_column_options, remove_column) and files (attach_media, detach_media).
 */
export type ShotListOperation = JsonObject & { op: string };

/** The kinds of shot list column. A column's type never changes. */
export type ColumnType =
  | "text"
  | "long_text"
  | "dialogue"
  | "media"
  | "references"
  | "takes"
  | "select"
  | "number"
  | "links";

/** What a reference is for, on a `references` column. */
export type ReferenceRole = "character" | "location" | "style" | "prop" | "voice" | "input_clip" | "first_frame";

/** A shot list column, as a template or a project's shot list has it. `options` is only for `select`. */
export interface Column {
  id: string;
  name: string;
  type: ColumnType;
  options?: { choices: string[] };
  hidden?: boolean;
}

/** A saved column list a project can start from. Built in: `talking_head` (the default), `ai_drama` and `blank`. */
export interface Template {
  id: string;
  name: string;
  builtin: boolean;
  columns: Column[];
}

// ---- Motion graphics ----

/** One file of a graphics bundle: its path inside the bundle, length and SHA-256. */
export type GraphicsFileRef = { path: string; bytes: number; sha256: string };
/** A file as sent to graphicsFiles: text files up to 256 KB may carry their `text` inline (2 MB per call). */
export type GraphicsSentFile = GraphicsFileRef & { text?: string };
/** A file still to upload: PUT its bytes to `put_url`. */
export type GraphicsMissing = { sha256: string; bytes: number; paths: string[]; put_url: string };
/** The answer of graphicsFiles and graphicsWrite: the bundle id and the files still to upload. */
export type GraphicsBundle = JsonObject & {
  bundle: string;
  files: number;
  bytes: number;
  stored_inline: number;
  missing: GraphicsMissing[];
  expires_at: number;
  /** Set by graphicsWrite. */
  version?: number;
  workspace?: string;
};
/** A finishing effect applied to every frame: grain or vignette (amount 0 to 1), blur (radius 0 to 20 px). */
export type GraphicsEffect =
  | { type: "grain"; amount: number }
  | { type: "vignette"; amount: number }
  | { type: "blur"; radius: number };
/** One scene: a folder of the bundle whose page defines `window.render(t)`. */
export type GraphicsScene = {
  /** Scene length in seconds. */
  seconds: number;
  /** Folder inside the bundle ("" for the top). */
  dir?: string;
  /** Entry page in that folder (default index.html). */
  entry?: string;
  /** Global function the page defines (default render). */
  render?: string;
  /** Page time (seconds) of the scene's first frame. */
  start?: number;
  /** Videos in the folder decoded into stills before capture. */
  extract?: { video: string; frames: string; fps?: number | null; jpeg_q?: number; start_number?: number }[];
};
/** The film: size (even width, at most 3840 x 2160), frame rate (1 to 60), effects and 1 to 200 scenes. */
export type GraphicsFilm = {
  width: number;
  height: number;
  scenes: GraphicsScene[];
  fps?: number;
  shared?: string[];
  frame_diff?: boolean;
  draft?: 540 | 720;
  /** Captured frames blended into each output frame (motion blur), 1 to 4. */
  subframes?: number;
  /** JPEG quality of captured frames, 50 to 100. */
  quality?: number;
  effects?: GraphicsEffect[];
};
/** One change to a text file in a workspace: `find` must occur exactly once. */
export type GraphicsPatch = { path: string; find: string; replace: string };
/** One new version of a workspace, made from the current one and these changes (up to 200). */
export type GraphicsWrite = {
  /** Text files written whole (UTF-8, up to 256 KB each). */
  write?: { path: string; text: string }[];
  patch?: GraphicsPatch[];
  /** Other files (images, fonts, footage) by hash: missing ones get a PUT link. */
  files?: GraphicsFileRef[];
  delete?: string[];
  /** The bundle you read; if the workspace moved on since, nothing is written (409). */
  expected_bundle?: string;
  /** Go back to an earlier bundle of this workspace (from history) first. */
  restore?: string;
};
/** A file to send with uploadGraphics: its path inside the bundle and its bytes. */
export type GraphicsLocalFile = { path: string; data: Uint8Array };

/** Largest text file sent inline, and all inline text of one call. */
export const GRAPHICS_INLINE_MAX = 256 * 1024;
export const GRAPHICS_INLINE_TOTAL = 2 * 1024 * 1024;
const TEXT_EXTENSIONS = new Set([
  "html", "htm", "js", "mjs", "cjs", "css", "svg", "json", "txt", "md", "xml", "csv", "glsl", "frag", "vert", "map",
]);

/** The file's text when it is a UTF-8 text file (by extension) small enough to send inline. */
export function graphicsText(path: string, data: Uint8Array): string | undefined {
  const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  if (!TEXT_EXTENSIONS.has(ext) || data.byteLength > GRAPHICS_INLINE_MAX) return undefined;
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data);
  } catch {
    return undefined;
  }
}

// ---- Publishing ----

/** The platforms an account can be connected on. */
export type Platform = "tiktok" | "instagram" | "youtube";
export type ConnectOptions = { return_to?: "app" | "page" };
export type ConnectLink = JsonObject & { url: string; handoff_url?: string; expires_at: Json; platform: Platform; next?: Json };
/** An account connected to VidJutsu, published to with createPost. */
export type ConnectedAccount = JsonObject & {
  id: string;
  platform: Platform;
  handle: string;
  display_name?: string | null;
  /** `connected`, `needs_reconnect`, `parked`, `disconnected` or `disconnected_unpaid`. */
  state: string;
  connected_at: Json;
  /** If true, pass this account's id to connectAccount as connected_account_id. */
  reconnectable?: boolean;
  /** With links=true: a fresh sign-in link for an account that needs one. */
  reconnect_url?: string;
  handoff_url?: string;
};
/** Use the same limit when passing next_cursor to retrieve the next page. */
export type PageOptions = { cursor?: string; limit?: number };
export type Page<T> = JsonObject & { items: T[]; next_cursor: string | null };
/**
 * Where a post is: draft, pending_approval (waiting for the owner), scheduled,
 * publishing, published, partial (some accounts failed), failed or cancelled.
 */
export type PostStatus =
  | "draft"
  | "pending_approval"
  | "scheduled"
  | "publishing"
  | "published"
  | "partial"
  | "failed"
  | "cancelled";
/**
 * Platform options for one account, flat and snake_case.
 * TikTok: privacy_level, allow_comment, allow_duet, allow_stitch, ai_generated,
 * commercial_content (none, brand_organic, brand_content).
 * YouTube: title (required, up to 100 characters), visibility (required: public, unlisted, private),
 * tags, made_for_kids (always false), contains_synthetic_media.
 * Instagram: ai_generated.
 * Every platform also takes cover {hash}, and Instagram and TikTok cover_offset_ms.
 */
export type PlatformOptions = JsonObject & {
  privacy_level?: string;
  allow_comment?: boolean;
  allow_duet?: boolean;
  allow_stitch?: boolean;
  ai_generated?: boolean;
  commercial_content?: "none" | "brand_organic" | "brand_content";
  title?: string;
  visibility?: "public" | "unlisted" | "private";
  tags?: string[];
  made_for_kids?: false;
  contains_synthetic_media?: boolean;
  cover?: { hash: string };
  cover_offset_ms?: number;
};
/** One account a post goes to: an id, or {id, platform_options?, custom_content?}. */
export type PostAccount = string | { id: string; platform_options?: PlatformOptions; custom_content?: string };
/** Where a post goes out. Send at most one of the four. */
export type PostTiming = {
  /** An ISO time with a zone. A time already past publishes at once. */
  scheduled_for?: string;
  publish_now?: boolean;
  /** The next free slot of your default queue, or of queue_id. */
  queued_from_profile?: boolean;
  queue_id?: string;
  /** Save as a draft: never published until updatePost gives it a time. */
  is_draft?: boolean;
};
/** A post's media: a finished render ({job_id}) or a stored file ({hash, type?}). */
export type PostMedia = { job_id: string } | { hash: string; type?: "video" | "image" };
export type PostTarget = JsonObject & {
  connected_account_id: string;
  platform: Platform;
  status: string;
  /** The live post on the platform, once published. */
  url?: string;
  error?: Json;
};
export type Post = JsonObject & {
  id: string;
  content: string | null;
  status: PostStatus;
  /** When it goes out; none on a draft. */
  scheduled_for?: string | null;
  queue_id?: string | null;
  requires_approval?: boolean;
  project?: string | null;
  tags?: Record<string, string>;
  targets: PostTarget[];
};
/** What createPost takes. With no timing field the post is saved as a draft. */
export type CreatePost = PostTiming & {
  /** May be left out of a draft. */
  media?: PostMedia;
  /** May be left out of a draft. */
  accounts?: PostAccount[];
  content?: string;
  /** Saves it as pending_approval until the owner approves it in the web app; goes with scheduled_for only. */
  requires_approval?: boolean;
  /** The VidJutsu project the post came from. */
  project?: string;
  tags?: Record<string, string>;
  /** Reuse the key when retrying so it goes out once. */
  idempotency_key?: string;
};
/** What updatePost takes: fields left out keep their values. */
export type UpdatePost = PostTiming & {
  content?: string;
  media?: PostMedia;
  accounts?: PostAccount[];
  requires_approval?: boolean;
  /** A project id; null clears it. */
  project?: string | null;
  /** Merged into the post's tags; a null value removes a key. */
  tags?: Record<string, string | null>;
  /** Make tags the whole set. */
  replace_tags?: boolean;
};
export type ListPostsOptions = {
  /** One status or several, comma-separated (draft,scheduled). */
  status?: string;
  connected_account_id?: string;
  project?: string;
  /** key:value; a value ending in * is a prefix. */
  tag?: string;
  limit?: number;
  cursor?: string;
};
export type AccountMetricsOptions = {
  /** YYYY-MM-DD. */
  from_date?: string;
  to_date?: string;
  granularity?: "total" | "day" | "week" | "month";
  /** Comma-separated names, such as views,likes. */
  metrics?: string;
};
export type AccountInsightsOptions = {
  /** Comma-separated, such as age,gender,country,city. */
  breakdown?: string;
  metrics?: string;
  /** Instagram only. */
  timeframe?: "this_week" | "this_month";
};
export type Conversation = JsonObject;
export type Message = JsonObject;
export type CommentedPost = JsonObject;
export type Comment = JsonObject;
/** A queue's weekly slot: day_of_week 0 (Sunday) to 6 (Saturday), time 24-hour HH:mm in the queue's time zone. */
export type QueueSlot = { day_of_week: number; time: string };
export type Queue = JsonObject & {
  queue_id: string;
  name: string;
  description?: string | null;
  timezone: string;
  slots: QueueSlot[];
  active: boolean;
  is_default: boolean;
};
export type CreateQueue = { name: string; timezone: string; slots: QueueSlot[]; description?: string; active?: boolean };
export type UpdateQueue = {
  name?: string;
  description?: string;
  timezone?: string;
  /** Replaces the queue's whole list. */
  slots?: QueueSlot[];
  active?: boolean;
  is_default?: boolean;
};
/**
 * A comment automation, as one definition. Top-level fields are snake_case; the
 * objects inside them keep their own camelCase names. Instagram can DM the
 * commenter (a `dm` node) and reply in public (a `reply` node); on TikTok,
 * Threads, LinkedIn and YouTube a graph holds only `delay` and `reply` nodes.
 */
export type AutomationTrigger = JsonObject & {
  /** comment.keyword, comment.live, story.reply or story.mention (the last three on Instagram). */
  type: "comment.keyword" | "comment.live" | "story.reply" | "story.mention";
  /** One of your published posts; left out: every post of the account. */
  postId?: string;
  filter?: {
    left?: JsonObject;
    op: "matches_text";
    /** No keywords matches every comment. */
    right: { keywords?: string[]; mode?: "contains" | "word" | "exact"; exclude?: string[]; typoTolerance?: boolean };
  };
  /** The ids of the graph nodes a run starts at. */
  entry?: string[];
};
export type AutomationGraph = {
  /** Node ids are fixed: like, hide, reply, delay, dm, audience, gate, decline, gate_wait, gate_check, nudge, nudge_end. */
  nodes: { id: string; type: string; config?: JsonObject }[];
  edges: { source: string; target: string; sourceHandle?: string }[];
};
export type AutomationLimits = JsonObject & {
  repeat: { mode: "once" | "every_comment"; cooldownHours?: number };
  sameTextDedupeHours?: number;
};
export type CommentAutomationSettings = JsonObject & {
  name?: string;
  status?: "active" | "paused";
  trigger?: AutomationTrigger;
  /** Also start it from a DM with the same keywords (Instagram): [{type: "dm.keyword", filter, entry}]. */
  or_triggers?: JsonObject[];
  graph?: AutomationGraph;
  limits?: AutomationLimits;
  /** Instagram and Facebook: ask for an email or phone number before the DM; null turns it off. */
  contact_gate?: { field: "email" | "phone" | "either"; message: string } | null;
};
/** A whole definition: create sends all of it. */
export type CreateCommentAutomation = CommentAutomationSettings & {
  name: string;
  trigger: AutomationTrigger;
  graph: AutomationGraph;
  limits: AutomationLimits;
};
/** Update replaces each top-level field you send whole. */
export type UpdateCommentAutomation = CommentAutomationSettings & {
  /** The version you read: a newer save answers 409. */
  if_match?: number | string;
};
/** Also answer comments left before activation (the last 7 days at most). */
export type AutomationRewind = { enabled: boolean; windowHours?: number };
export type CommentAutomation = JsonObject & { id: string };

/** The state of a run (an automation's, a sequence's or a workflow's): live is running or waiting. */
export type RunStatus = "live" | "paused" | "completed" | "exited" | "failed";
export type ListRunsOptions = PageOptions & { status?: RunStatus };
export type ListContactsOptions = PageOptions & {
  /** Matches the name or email. */
  search?: string;
  /** Comma-separated tags the contact must all have. */
  tags?: string;
  is_subscribed?: boolean;
  platform?: string;
  connected_account_id?: string;
};
export type ContactFieldType = "text" | "number" | "date" | "boolean" | "select";
export type CreateContactField = { name: string; type: ContactFieldType; slug?: string; options?: string[] };
export type UpdateContactField = { name?: string; options?: string[] };
export type ContactChannel = { connected_account_id: string; platform: string; platform_identifier: string; display_identifier?: string };
export type CreateContact = {
  name: string;
  email?: string;
  company?: string;
  tags?: string[];
  is_subscribed?: boolean;
  /** {slug: value}, the slugs from listContactFields. */
  custom_fields?: JsonObject;
  notes?: string;
  channel?: ContactChannel;
};
/** Send only what changes; tags replaces the whole list, and email, company, avatar_url and notes take null to clear. */
export type UpdateContact = {
  name?: string;
  email?: string | null;
  company?: string | null;
  avatar_url?: string | null;
  tags?: string[];
  is_subscribed?: boolean;
  is_blocked?: boolean;
  notes?: string | null;
  custom_fields?: JsonObject;
};
export type ContactImport = {
  /** 1 to 1000 contacts. */
  contacts: {
    name: string;
    platform_identifier?: string;
    display_identifier?: string;
    email?: string;
    company?: string;
    tags?: string[];
    notes?: string;
    is_subscribed?: boolean;
    custom_fields?: JsonObject;
  }[];
  /** The account the platform_identifiers belong to. */
  connected_account_id?: string;
};
/** contact is an E.164 phone number, or an Apple ID email for iMessage. */
export type ContactOptOut = { connected_account_id: string; contact: string };
export type ContactIds = { contact_ids: string[] };
/** A background job: a contact import or field delete, a sequence enrollment, a broadcast send or a recipient import. */
export type Job = JsonObject & {
  id: string;
  status: "queued" | "running" | "succeeded" | "failed";
  progress?: { done: number; total: number };
  type?: string;
  result?: Json;
  errors?: Json;
};
export type SequenceStep = {
  type: "messages.send";
  /** The wait after the previous step (the first: after the enrollment), in whole minutes as a duration: "0m", "90m" or "1d". */
  after: string;
  message: { text?: string; attachments?: { type?: string; url: string; filename?: string }[] };
};
export type SequenceLimits = JsonObject & { stopOn?: ("reply" | "unsubscribe")[] };
/** An Instagram DM sequence: messages sent to an enrolled contact over time. */
export type CreateSequence = {
  connected_account_id: string;
  name: string;
  description?: string;
  status?: "draft" | "active" | "paused";
  steps?: SequenceStep[];
  limits?: SequenceLimits;
};
/** steps replaces the whole list and changes only while the sequence is a draft or paused. */
export type UpdateSequence = {
  name?: string;
  description?: string;
  status?: "draft" | "active" | "paused";
  steps?: SequenceStep[];
  limits?: SequenceLimits;
  /** The version you read: a newer save answers 409. */
  if_match?: number | string;
};
export type BroadcastMessage = { text?: string; attachments?: { type?: string; url: string; filename?: string }[]; messageTag?: string };
export type BroadcastStatus = "draft" | "scheduled" | "sending" | "completed" | "failed" | "cancelled";
export type ListBroadcastsOptions = PageOptions & { status?: BroadcastStatus };
export type ListRecipientsOptions = PageOptions & { status?: "pending" | "sent" | "delivered" | "read" | "failed" | "skipped" };
/** An Instagram broadcast: one DM to many of your contacts. A draft unless send is true or scheduled_at is given. */
export type CreateBroadcast = {
  connected_account_id: string;
  name: string;
  description?: string;
  message: BroadcastMessage;
  /** Up to 1000 contact ids; more go in with addBroadcastRecipients or createBroadcastRecipientImport. */
  recipients?: ContactIds;
  /** true sends it now: this really messages the recipients and cannot be taken back. */
  send?: true;
  /** ISO 8601 time to send at instead. */
  scheduled_at?: string;
};
export type UpdateBroadcast = { name?: string; description?: string; message?: BroadcastMessage };
/** A workflow: the builder's graph of steps, run on one connected account when its trigger fires. */
export type CreateWorkflow = JsonObject & {
  connected_account_id: string;
  name: string;
  description?: string;
  status?: "draft" | "active" | "paused";
  trigger?: JsonObject;
  graph?: JsonObject;
};
/** Each top-level field you send replaces that field whole. */
export type UpdateWorkflow = JsonObject & {
  name?: string;
  description?: string;
  status?: "draft" | "active" | "paused";
  trigger?: JsonObject;
  graph?: JsonObject;
  /** The version you read: a newer save answers 409. */
  if_match?: number | string;
};
/** An event automation: when something happens on your accounts it notifies, messages, or starts a workflow or a sequence. */
export type CreateEventAutomation = JsonObject & {
  connected_account_ids?: string[];
  name: string;
  status?: "active" | "paused";
  trigger: JsonObject;
  steps: JsonObject[];
  limits?: JsonObject;
};
export type UpdateEventAutomation = JsonObject & {
  connected_account_ids?: string[];
  name?: string;
  status?: "active" | "paused";
  trigger?: JsonObject;
  steps?: JsonObject[];
  limits?: JsonObject;
  if_match?: number | string;
};
/** A scheduled automation: on a schedule it checks recent posts and notifies about those matching its filter. */
export type CreateScheduledAutomation = JsonObject & {
  connected_account_ids?: string[];
  name: string;
  status?: "active" | "paused";
  /** {type: "schedule", every: "15m" | "30m" | "1h" | "3h" | "6h" | "12h" | "1d", startsAt?, endsAt?} */
  trigger: JsonObject;
  /** {publishedWithin?: "1d" to "30d"} */
  subjects?: JsonObject;
  filter?: JsonObject;
  steps: JsonObject[];
  limits?: JsonObject;
};
export type UpdateScheduledAutomation = JsonObject & {
  connected_account_ids?: string[];
  name?: string;
  status?: "active" | "paused";
  trigger?: JsonObject;
  subjects?: JsonObject;
  filter?: JsonObject;
  steps?: JsonObject[];
  limits?: JsonObject;
  if_match?: number | string;
};
/** Try an automation on an example without running it: nothing is sent or changed. */
export type DryRun = { event?: JsonObject; subject_id?: string };
export type InstallAutomationTemplate = {
  /** The template's inputs by key (getAutomationTemplate lists them). */
  inputs?: JsonObject;
  /** One install per target: [{inputs}], each joined with the shared inputs (its own win). */
  targets?: { inputs: JsonObject }[];
  /** paused when left out. */
  status?: "active" | "paused";
};

export interface UploadPart {
  number: number;
  url: string;
}

type UploadPlan = JsonObject & {
  upload_id: string;
  already_stored: boolean;
  part_size: number;
  parts: UploadPart[];
};

async function assetDigest(data: AssetData): Promise<string> {
  const digest = data instanceof Uint8Array ? await sha256Hex(data) : await data.sha256();
  if (!/^[0-9a-f]{64}$/.test(digest)) throw new Error("Expected a SHA-256 digest");
  return digest;
}

async function readAsset(data: AssetData, start: number, length: number) {
  const chunk = data instanceof Uint8Array ? data.subarray(start, start + length) : await data.read(start, length);
  if (chunk.byteLength !== length) throw new Error("File size changed during upload");
  return chunk;
}

/** Shared storage transport for account uploads and single-file deliveries. Never send API credentials to a part URL. */
async function sendUploadParts(
  fetcher: typeof fetch, plan: UploadPlan, data: AssetData, key: string,
  { checkpoints, onProgress }: AssetOptions, saved?: UploadCheckpoint, abort?: () => Promise<unknown>,
) {
  const bytes = data.byteLength;
  const { upload_id, part_size, already_stored } = plan;
  const count = already_stored ? 0 : Math.ceil(bytes / part_size);
  if (!upload_id || typeof already_stored !== "boolean" || (saved && saved.upload_id !== upload_id) || !Array.isArray(plan.parts) ||
      plan.parts.length !== count || (!already_stored && (!Number.isSafeInteger(part_size) || part_size < 1)) ||
      plan.parts.some((part, i) => part.number !== i + 1)) {
    throw new VidJutsuError(502, "invalid_upload_plan", "Storage returned an inconsistent upload plan");
  }
  const parts = !already_stored && saved?.part_size === part_size ? saved.parts.map(({ number, etag }) => ({ number, etag })) : [];
  if (parts.length > count || parts.some((part, i) => part.number !== i + 1 || !part.etag?.trim())) {
    throw new Error("Invalid upload checkpoint. Start a fresh upload");
  }
  const parts_resumed = parts.length;
  const save = () => checkpoints?.save(key, { upload_id, part_size, parts: [...parts] });
  onProgress?.(already_stored ? "Bytes already stored" : `Upload ${upload_id} · ${parts_resumed} of ${count} parts resumed`);
  await save();
  try {
    for (const part of plan.parts.slice(parts_resumed)) {
      const start = (part.number - 1) * part_size;
      const chunk = await readAsset(data, start, Math.min(part_size, bytes - start));
      let response: Response;
      try {
        response = await fetcher(part.url, {
          method: "PUT", body: chunk as unknown as BodyInit, credentials: "omit", redirect: "error",
        });
      } catch {
        throw new Error(`part ${part.number} failed in transit`);
      }
      if (!response.ok || response.redirected) throw new VidJutsuError(response.status, "upload_part_failed", `part ${part.number} was refused`);
      const etag = response.headers.get("etag");
      if (!etag) throw new VidJutsuError(502, "upload_part_failed", `part ${part.number} returned no ETag`);
      parts.push({ number: part.number, etag });
      await save();
      onProgress?.(`Sent part ${part.number} of ${count}`);
    }
  } catch (error) {
    if (!checkpoints && abort) await abort().catch(() => undefined);
    throw error;
  }
  return { parts, parts_resumed };
}

function deliveryScope(project: string, name: string, limit: number) {
  if (typeof project !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(project)) throw new Error("Invalid delivery project");
  if (typeof name !== "string" || !name.trim() || !/^[a-zA-Z0-9 _-][a-zA-Z0-9 _.-]{0,119}$/.test(name)) {
    throw new Error("Use a plain media filename (up to 120 characters)");
  }
  if (!Number.isSafeInteger(limit) || limit <= 0 || limit > 512 * 1024 ** 2) throw new Error("Delivery limit must be 1 byte to 512 MiB");
}

function checkedGrant(value: DeliveryGrant): DeliveryGrant {
  if (!value || typeof value.grant_id !== "string" || !/^dg_[a-f0-9]{32}$/.test(value.grant_id) ||
      typeof value.token !== "string" || !/^vjd_[a-f0-9]{64}$/.test(value.token) ||
      !Number.isSafeInteger(value.expires_at)) throw new Error("Invalid delivery grant");
  const { grant_id, token, project, name, max_bytes, expires_at } = value;
  deliveryScope(project, name, max_bytes);
  if (expires_at <= Math.floor(Date.now() / 1000)) throw new Error("Delivery grant expired");
  return { grant_id, token, project, name, max_bytes, expires_at };
}

function deliveryOrigin(value: string) {
  const origin = value.replace(/\/$/, "");
  if (!origin.startsWith("https://") || !URL.canParse(origin) || new URL(origin).origin !== origin) {
    throw new Error("Configure the trusted HTTPS gateway origin separately");
  }
  return origin;
}

// Never propagate a request, a grant, a signed link or untrusted response text in an error.
async function deliveryPost<T>(fetcher: typeof fetch, url: string, headers: Record<string, string>, body: object): Promise<T> {
  let response: Response;
  try {
    response = await fetcher(url, {
      method: "POST", credentials: "omit", redirect: "error", cache: "no-store",
      headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Delivery request failed in transit");
  }
  if (!response.ok || response.redirected) {
    throw new VidJutsuError(response.status, "delivery_rejected", "Delivery request refused");
  }
  try {
    return await response.json() as T;
  } catch {
    throw new Error("Invalid delivery response");
  }
}

type DeliveryPlan = UploadPlan & Pick<DeliveryGrant, "project" | "name">;
type Delivered = { receipt: DeliveryReceipt };

/** Deliver one file without an account key. Replaying identical bytes returns the original receipt. */
export async function deliverMedia(
  grant: DeliveryGrant, data: AssetData, options: DeliveryOptions = {},
): Promise<DeliveryReceipt> {
  const { grant_id, token, project, name, max_bytes } = checkedGrant(grant);
  const bytes = data.byteLength;
  if (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > max_bytes) throw new Error("File is empty or exceeds the delivery limit");
  const origin = deliveryOrigin(options.baseUrl ?? DEFAULT_BASE_URL);
  const fetcher = options.fetch ?? fetch;
  const endpoint = origin + "/deliveries/" + grant_id;
  const headers = { authorization: "Bearer " + token, [VERSION_HEADER]: API_VERSION };
  const sha256 = await assetDigest(data);
  const key = await sha256Hex(new TextEncoder().encode(JSON.stringify([origin, grant_id, project, name, bytes, sha256])));
  const plan = await deliveryPost<DeliveryPlan | Delivered>(fetcher, endpoint + "/begin", headers, { sha256, bytes });
  if (!plan || typeof plan !== "object") throw new Error("Invalid delivery plan");
  let done: Delivered;
  if ("receipt" in plan) {
    done = plan as Delivered;
  } else {
    if (plan.project !== project || plan.name !== name) throw new Error("Delivery plan does not match the grant");
    if (typeof plan.upload_id !== "string" || !/^up_[a-f0-9]{32}$/.test(plan.upload_id) ||
        !Array.isArray(plan.parts) || !plan.parts.every(part => {
          if (typeof part?.url !== "string" || !URL.canParse(part.url)) return false;
          const url = new URL(part.url);
          return url.protocol === "https:" && !url.username && !url.password && !url.hash;
        })) throw new Error("Invalid delivery plan");
    const saved = await options.checkpoints?.load(key);
    const { parts } = await sendUploadParts(fetcher, plan, data, key, options, saved);
    done = await deliveryPost<Delivered>(fetcher, endpoint + "/complete", headers, { sha256, bytes, parts });
  }
  const receipt = done?.receipt;
  if (!receipt || receipt.grant_id !== grant_id || receipt.project !== project || receipt.name !== name ||
      receipt.media !== sha256 || receipt.bytes !== bytes) throw new Error("Delivery receipt does not match the grant and file");
  await options.checkpoints?.clear(key);
  return { grant_id, project, name, media: sha256, bytes };
}

const TERMINAL = new Set(["succeeded", "failed", "canceled"]);

export class VidJutsu {
  readonly baseUrl: string;
  private readonly apiKey?: string;
  private readonly fetcher: typeof fetch;
  readonly apiVersion: string;
  readonly clientName?: string;

  constructor(options: ClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.apiKey = options.apiKey;
    this.fetcher = options.fetch ?? fetch;
    this.apiVersion = options.apiVersion ?? API_VERSION;
    this.clientName = options.clientName;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    const headers: Record<string, string> = {
      accept: "application/json",
      [VERSION_HEADER]: this.apiVersion,
      ...extra,
    };
    if (this.apiKey) headers.authorization = `Bearer ${this.apiKey}`;
    if (this.clientName) headers["VidJutsu-Client"] = this.clientName;
    return headers;
  }

  /** One API call. `body` is sent as JSON; `idempotencyKey` makes writes safe to retry. */
  async request<T = JsonObject>(
    method: "GET" | "POST" | "DELETE",
    path: string,
    body?: unknown,
    idempotencyKey?: string,
  ): Promise<T> {
    const headers = this.headers();
    if (body !== undefined) headers["content-type"] = "application/json";
    if (idempotencyKey) headers["idempotency-key"] = idempotencyKey;
    const response = await this.fetcher(this.baseUrl + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { message: text };
      }
    }
    if (!response.ok) throw errorOf(response, parsed);
    return parsed as T;
  }

  // ---- Sign-up and sign-in (no key needed) ----

  /** Email a sign-in code. Returns {attempt} for `verify`. */
  signIn(email: string) {
    return this.request<{ attempt: string } & JsonObject>("POST", "/auth/email", { email });
  }
  /** Check the emailed code. Returns {api_key, account_id, status, checkout_url?}. */
  verify(attempt: string, code: string) {
    return this.request<{ api_key: string; account_id: string; status: string } & JsonObject>(
      "POST",
      "/auth/verify",
      { attempt, code },
    );
  }
  health() {
    return this.request("GET", "/health");
  }

  // ---- Account ----

  account() {
    return this.request("GET", "/account");
  }
  usage() {
    return this.request("GET", "/usage");
  }
  entitlements() {
    return this.request("GET", "/entitlements");
  }
  /** Explicit scopes are required for account analytics, inbox, and comment access. */
  createKey(name: string, options: { scopes?: string[] } = {}) {
    return this.request("POST", "/keys", { name, ...options });
  }
  listKeys() {
    return this.request("GET", "/keys");
  }
  revokeKey(keyId: string) {
    return this.request("DELETE", `/keys/${seg(keyId)}`);
  }
  /**
   * Sign up for the prepaid wallet: a card and a first load (amount_usd, default 59, at least 59).
   * Auto-reload ($59 when the balance drops below $10) is on unless auto_reload is false.
   */
  billingCheckout(options: { amount_usd?: number; auto_reload?: boolean; success_url?: string; cancel_url?: string } = {}) {
    return this.request<{ url: string } & JsonObject>("POST", "/billing/checkout", options);
  }
  /** Add credits to the wallet any time (amount_usd, default 10, at least 10). */
  billingTopUp(options: { amount_usd?: number; success_url?: string; cancel_url?: string } = {}) {
    return this.request<{ url: string } & JsonObject>("POST", "/billing/top-up", options);
  }
  billingPortal(options: { return_url?: string } = {}) {
    return this.request<{ url: string } & JsonObject>("POST", "/billing/portal", options);
  }
  /** Turn auto top-up on or off: when usage takes the wallet below threshold_usd, the saved card is charged amount_usd. */
  billingAutoTopUp(options: { enabled: boolean; threshold_usd?: number | string; amount_usd?: number | string }) {
    return this.request("POST", "/billing/auto-top-up", options);
  }
  /** The prepaid wallet: balance, card on file, auto top-up, top-up range and this period's spend. */
  wallet() {
    return this.request("GET", "/wallet");
  }

  // ---- Media ----

  /** Add media from an https URL. `source` says where the file came from (files shows it). */
  ingestUrl(url: string, name?: string, idempotencyKey?: string, options: { source?: JsonObject; project?: string } = {}) {
    return this.request<Ingested>("POST", "/media", { url, name, ...options }, idempotencyKey);
  }
  mediaInfo(hash: string) {
    return this.request("GET", `/media/${seg(hash)}`);
  }
  mediaUrl(hash: string, ttlSeconds?: number) {
    const query = ttlSeconds ? `?ttl=${Math.floor(ttlSeconds)}` : "";
    return this.request<{ url: string } & JsonObject>("GET", `/media/${seg(hash)}/url${query}`);
  }
  /** Make a media item's preview files (proxy video, filmstrip, waveform). Paid per source minute, once per item. */
  makePreview(hash: string, options: { project?: string } = {}, idempotencyKey?: string) {
    return this.request<StartedJob>("POST", `/media/${seg(hash)}/preview`, options, idempotencyKey);
  }
  /** A media item's preview: state, and when ready, links to the proxy, filmstrip and waveform. Free. */
  mediaPreview(hash: string) {
    return this.request("GET", `/media/${seg(hash)}/preview`);
  }
  /** Transcribe a media item: words with start and end times. Paid per source minute, once per item. */
  makeTranscript(hash: string, options: { project?: string } = {}, idempotencyKey?: string) {
    return this.request<StartedJob>("POST", `/media/${seg(hash)}/transcript`, options, idempotencyKey);
  }
  /** A media item's transcript: state, language and, when ready, a link (words.url) to its words. Free. */
  mediaTranscript(hash: string) {
    return this.request("GET", `/media/${seg(hash)}/transcript`);
  }
  /** Mint a short-lived grant for a single file in this project. Keep its token private. */
  async createDeliveryGrant(project: string, request: DeliveryGrantRequest): Promise<DeliveryGrant> {
    const { name, max_bytes, ttl_seconds, sha256 } = request;
    deliveryScope(project, name, max_bytes);
    if (ttl_seconds !== undefined && (!Number.isSafeInteger(ttl_seconds) || ttl_seconds < 60 || ttl_seconds > 14400)) {
      throw new Error("Delivery lifetime must be 60 to 14400 seconds");
    }
    if (sha256 !== undefined && (typeof sha256 !== "string" || !/^[0-9a-f]{64}$/.test(sha256))) throw new Error("Expected a SHA-256 digest");
    const grant = checkedGrant(await deliveryPost<DeliveryGrant>(this.fetcher,
      deliveryOrigin(this.baseUrl) + `/projects/${project}/delivery-grants`, this.headers(),
      { name, max_bytes, ttl_seconds, sha256 }));
    if (grant.project !== project || grant.name !== name || grant.max_bytes !== max_bytes) {
      throw new Error("Delivery grant does not match the requested file");
    }
    return grant;
  }

  createUpload(name: string, bytes: number, sha256: string, idempotencyKey?: string, project?: string) {
    return this.request<UploadPlan>("POST", "/uploads", { name, bytes, sha256, project }, idempotencyKey);
  }
  completeUpload(uploadId: string, parts: { number: number; etag: string }[], options: { source?: JsonObject; project?: string } = {}) {
    return this.request<Ingested>("POST", `/uploads/${seg(uploadId)}/complete`, { parts, ...options });
  }
  abortUpload(uploadId: string) {
    return this.request("DELETE", `/uploads/${seg(uploadId)}`);
  }

  /** Reissue part links only after the server matches this exact file in the caller's account. */
  resumeUpload(uploadId: string, name: string, bytes: number, sha256: string) {
    return this.request<UploadPlan>("POST", `/uploads/${seg(uploadId)}/resume`, { name, bytes, sha256 });
  }

  /** Legacy upload without project attachment. Use uploadAsset to register the result or resume after a restart. */
  async upload(name: string, data: Uint8Array, options: { source?: JsonObject; project?: string } = {}): Promise<Ingested> {
    const { ingested } = await this.transfer({ kind: "media", name, data, ...options }, {});
    return ingested;
  }

  /** Upload playable media or pin an exact editable source version. Does not modify a timeline or shot list. */
  uploadAsset(asset: MediaAsset, options?: AssetOptions): Promise<UploadedMedia>;
  uploadAsset(asset: SourceAsset, options?: AssetOptions): Promise<RegisteredSource>;
  async uploadAsset(asset: MediaAsset | SourceAsset, options: AssetOptions = {}): Promise<UploadedMedia | RegisteredSource> {
    preflightAsset(asset);
    if (asset.kind !== "media") return this.uploadSource(asset, options);
    const { ingested, key, ...receipt } = await this.transfer(asset, options);
    const { media } = ingested;
    // A still converted to PNG points back to the exact original in lineage.
    if (!media?.id || !/^[a-f0-9]{64}$/.test(media.asset_hash) ||
        (media.asset_hash !== receipt.sha256 && !(ingested.converted === true && media.lineage?.[0] === receipt.sha256))) {
      throw new VidJutsuError(502, "media_mismatch", "The completed media does not match the uploaded SHA-256");
    }
    let attachment: RegisteredMedia | undefined;
    if (asset.project) {
      attachment = await this.attachMedia(asset.project, { name: asset.name, media: media.asset_hash });
      if (attachment.media !== media.asset_hash || attachment.project !== asset.project || attachment.name !== asset.name) {
        throw new VidJutsuError(502, "attachment_mismatch", "The project did not confirm this media hash");
      }
    }
    await options.checkpoints?.clear(key);
    return { ...ingested, ...receipt, ...(attachment && { attachment }) };
  }

  private async transfer(asset: MediaAsset, { checkpoints, onProgress }: AssetOptions) {
    const { data, name, project, source } = asset;
    const bytes = data.byteLength;
    const sha256 = await assetDigest(data);
    const key = await sha256Hex(new TextEncoder().encode(JSON.stringify([this.baseUrl, project, name, bytes, sha256])));
    let saved = await checkpoints?.load(key);
    let resumed: UploadPlan | undefined;
    if (saved) {
      try {
        resumed = await this.resumeUpload(saved.upload_id, name, bytes, sha256);
      } catch (error) {
        // Only a confirmed expiration permits opening another upload. Never guess on a timeout or permission error.
        if (!(error instanceof VidJutsuError && error.status === 400 && error.message === "this upload expired; begin a new upload")) {
          throw error;
        }
        onProgress?.("The upload expired. Starting again with a fresh reservation");
        saved = undefined;
      }
    }
    const plan = resumed ?? await this.createUpload(name, bytes, sha256, `upload-${key}`, project);
    const { upload_id, already_stored } = plan;
    const { parts, parts_resumed } = await sendUploadParts(
      this.fetcher, plan, data, key, { checkpoints, onProgress }, saved, () => this.abortUpload(upload_id),
    );
    // A lost response here may mean success. Never abort a completion of unknown outcome.
    const ingested = await this.completeUpload(upload_id, parts, { project, source });
    return { ingested, key, upload_id, sha256, already_stored, parts_resumed };
  }

  private async uploadSource(asset: SourceAsset, options: AssetOptions): Promise<RegisteredSource> {
    const { files, kind, name, project, entry } = asset;
    const byHash = new Map<string, AssetData>();
    const refs: GraphicsFileRef[] = [];
    for (const { path, data } of files) {
      const sha256 = await assetDigest(data);
      byHash.set(sha256, data);
      refs.push({ path, sha256, bytes: data.byteLength });
    }
    // Send hashes even for text. A restart asks storage only for bytes still missing.
    const plan = await this.graphicsFiles(refs);
    const total = refs.reduce((n, file) => n + file.bytes, 0);
    if (!plan.bundle || plan.bytes !== total || plan.files !== files.length) {
      throw new VidJutsuError(502, "invalid_bundle", "The source file count or byte total changed");
    }
    for (const file of plan.missing) {
      const data = byHash.get(file.sha256);
      if (!data || file.bytes !== data.byteLength) throw new Error("Storage requested an unknown source file");
      const bytes = await readAsset(data, 0, file.bytes);
      if (await sha256Hex(bytes) !== file.sha256) throw new Error(`${file.paths[0]} changed during upload`);
      options.onProgress?.(`Sending ${file.paths[0]} (${file.bytes} bytes)`);
      await this.putMissing([file], new Map([[file.sha256, bytes]]));
    }
    const result = await this.registerSource(project, { name, kind, bundle: plan.bundle, entry });
    const source = result.source;
    if (result.project !== project || source?.name !== name || source.bundle !== plan.bundle || source.source_version !== plan.bundle ||
        source.files !== plan.files || source.bytes !== plan.bytes || source.kind !== kind || (source.entry ?? undefined) !== entry) {
      throw new VidJutsuError(502, "source_mismatch", "The project did not confirm this source version");
    }
    return result;
  }

  attachMedia(project: string, body: { name: string; media: string }) {
    return this.request<RegisteredMedia>("POST", `/projects/${seg(project)}/media`, body);
  }
  registerSource(project: string, body: { name: string; kind: SourceKind; bundle: string; entry?: string }) {
    if (body.kind !== "browser" && body.kind !== "input") throw new Error("Choose a browser or input source");
    return this.request<RegisteredSource>("POST", `/projects/${seg(project)}/sources`, body);
  }
  sources(project: string) {
    return this.request<{
      project: string;
      sources: ProjectSource[];
      takes: ProjectTake[];
      media: { name: string; media: string }[];
    }>("GET", `/projects/${seg(project)}/sources`);
  }

  // ---- Projects ----

  /**
   * Your projects, most recently changed first (best match first with `search`). Pass next_cursor as
   * cursor for the next page. Every row carries its `tags`.
   *
   * `tags` filters by tag: all the keys must match, and any of the values given for one key.
   * A value is matched ignoring case; `"*"` means the key has any value, `"ac*"` a value starting with `ac`.
   * `search` is free text matched against project names and tags.
   */
  listProjects(options: ListProjectsOptions = {}): Promise<ProjectList> {
    const { tags, ...rest } = options;
    return this.request("GET", `/projects${query(rest, tagParams(tags))}`);
  }
  /**
   * Set or remove tags on a project. Each key given is set; `null` removes that key. With
   * `replace: true` the given tags become the project's whole set.
   */
  setProjectTags(
    project: string,
    tags: Record<string, string | null>,
    options: { replace?: boolean } = {},
  ): Promise<ProjectTags> {
    return this.request("POST", `/projects/${seg(project)}/tags`, {
      tags,
      ...(options.replace === undefined ? {} : { replace: options.replace }),
    });
  }
  /** Every tag key you use, its values and how many projects have each. `prefix` needs `key`. */
  listTags(options: { key?: string; prefix?: string } = {}): Promise<TagList> {
    return this.request("GET", `/tags${query(options)}`);
  }
  /**
   * Create a project. `template` is the shot list template its columns come from
   * (default `talking_head`; see `templates()`). Alternatively pin a named `project_template` version.
   */
  init(project: string, options: {
    template?: string;
    project_template?: ProjectTemplateRef;
    idempotencyKey?: string;
    tags?: Record<string, string>;
  } | string = {}) {
    const { template, project_template, idempotencyKey, tags } =
      typeof options === "string" ? { idempotencyKey: options } : options;
    if (template && project_template) throw new Error("Choose a project template or a shot list template");
    return this.request("POST", "/projects", {
      project,
      ...(template ? { template } : {}),
      ...(project_template ? { project_template } : {}),
      ...(tags && Object.keys(tags).length ? { tags } : {}),
      idempotency_key: idempotencyKey,
    });
  }
  /** Read the canonical project map without downloading the timeline or signed links. */
  manifest(project: string) {
    return this.request<ProjectManifest>("GET", `/projects/${seg(project)}/manifest`);
  }
  projectTemplates() {
    return this.request<{ templates: SavedProjectTemplate[] }>("GET", "/project-templates");
  }
  saveProjectTemplate(body: ProjectTemplate) {
    return this.request<{ template: SavedProjectTemplate }>("POST", "/project-templates", body);
  }
  /** Enqueue an exact source version. Retry with the same inputs and a confirmed failed retry_attempt. */
  submitProduction(project: string, request: ProductionRequest) {
    if (request?.kind !== "graphics") throw new Error("Only graphics jobs can be submitted here");
    return this.request<ProductionJob>("POST", `/projects/${seg(project)}/production`, request);
  }
  /** One compact status read across projects. */
  productionJobs(projects: string[]) {
    if (!projects.length || projects.some(id => !id.trim() || id.includes(","))) throw new Error("Give one or more project ids");
    const ids = [...new Set(projects)];
    if (ids.length > 10) throw new Error("Read at most 10 projects per request");
    const projectsParam = ids.join(",");
    return this.request<{ jobs: ProductionStatus[] }>("GET", `/production/jobs${query({ projects: projectsParam })}`);
  }
  /** Finish pending registration of an existing result before retrying. */
  reconcileJob(jobId: string) {
    return this.request<ProductionJob>("POST", `/jobs/${seg(jobId)}/reconcile`);
  }
  /** The current timeline (or an earlier revision), with who is in the project right now (presence, working_on). */
  show(project: string, options: { revision?: string } = {}) {
    return this.request("GET", `/projects/${seg(project)}${query(options)}`);
  }
  /** The head revision without the timeline: a cheap check for changes. */
  head(project: string) {
    return this.request("GET", `/projects/${seg(project)}/head`);
  }
  /** Apply edit operations; send expected_head so a retry can't apply twice. */
  edit(
    project: string,
    operations: JsonObject[],
    options: { expected_head?: string; branch?: string; summary?: string; author?: string; idempotency_key?: string } = {},
  ) {
    return this.request("POST", `/projects/${seg(project)}/edits`, { operations, ...options });
  }
  level(project: string, body: JsonObject) {
    return this.request("POST", `/projects/${seg(project)}/level`, body);
  }

  // ---- History and undo ----

  /** Timeline revisions and shot list changes, newest first. Pass the answer's `next` as before for the next page. */
  history(project: string, options: { limit?: number; before?: string } = {}) {
    return this.request("GET", `/projects/${seg(project)}/history${query(options)}`);
  }
  /** Undo a revision, or one change of it (`change`, its index in history), as a new revision. */
  undo(
    project: string,
    revision: string,
    options: { change?: number; expected_head?: string; summary?: string; branch?: string; idempotency_key?: string } = {},
  ) {
    return this.request("POST", `/projects/${seg(project)}/undo`, { revision, ...options });
  }
  /** Bring back an earlier revision's whole timeline as a new revision. */
  restore(
    project: string,
    revision: string,
    options: { expected_head?: string; summary?: string; branch?: string; idempotency_key?: string } = {},
  ) {
    return this.request("POST", `/projects/${seg(project)}/restore`, { revision, ...options });
  }
  /** The words heard on the edited timeline, in order, and the pauses between them. */
  timelineWords(project: string, options: { revision?: string; pause?: number | string } = {}) {
    return this.request("GET", `/projects/${seg(project)}/timeline-words${query(options)}`);
  }

  // ---- Shot list, files and words ----

  /**
   * The shot list: its template, columns, scenes, shots (their `values` by column id) and the files filed
   * under each scene. `scene` returns only that scene; `resolve` adds each shot's `fields`, as `getShot` has them.
   */
  shotList(project: string, options: { scene?: string; resolve?: boolean } = {}) {
    return this.request("GET", `/projects/${seg(project)}/shot-list${query(options)}`);
  }
  /**
   * One shot, ready to work from: its scene, place, neighbours, `timeline` clips and `fields`
   * (every column with its value), each file with a fresh download link.
   */
  getShot(project: string, shot: string) {
    return this.request("GET", `/projects/${seg(project)}/shot-list/shots/${seg(shot)}`);
  }
  /** Change the shot list with a batch of operations, all or none. A stale expected_revision is a 409 (stale_revision). */
  shotListEdit(project: string, expectedRevision: number, operations: ShotListOperation[], idempotencyKey?: string) {
    return this.request(
      "POST",
      `/projects/${seg(project)}/shot-list/edits`,
      { expected_revision: expectedRevision, operations },
      idempotencyKey,
    );
  }
  /**
   * Bring an episode plan (episode.json, schemaVersion 2) in as the shot list:
   * each group a scene, each beat a shot. `replace` removes every scene first.
   * A stale expected_revision is a 409 (stale_revision).
   */
  shotListImport(
    project: string,
    expectedRevision: number,
    episode: JsonObject,
    options: { replace?: boolean } = {},
    idempotencyKey?: string,
  ) {
    return this.request(
      "POST",
      `/projects/${seg(project)}/shot-list/import`,
      { expected_revision: expectedRevision, episode, ...options },
      idempotencyKey,
    );
  }
  /** Every file in the project: its scene, shot, place on the timeline and source. */
  files(project: string) {
    return this.request("GET", `/projects/${seg(project)}/files`);
  }
  /** Find spoken words across every file in the project. */
  searchWords(project: string, words: string, options: { limit?: number } = {}) {
    return this.request("GET", `/projects/${seg(project)}/words${query({ query: words, ...options })}`);
  }

  // ---- Live: presence, working_on and change notices ----

  /** Say where you are: selection ({start, end, clips?}) and playhead, or null to clear either. */
  setPresence(project: string, body: { selection?: Json; playhead?: Json }) {
    return this.request("POST", `/projects/${seg(project)}/presence`, body);
  }
  /** Say what you are about to do, so the person sees it in the editor. text: null clears it. */
  workingOn(project: string, body: { text: string | null; clips?: string[]; range?: Json; scene?: string }) {
    return this.request("POST", `/projects/${seg(project)}/working_on`, body);
  }
  /** Change notices after a sequence number. reset: true means older ones are gone: read the project again. */
  events(project: string, options: { after?: number; limit?: number } = {}) {
    return this.request("GET", `/projects/${seg(project)}/events${query(options)}`);
  }
  /**
   * The project's live stream (Server-Sent Events). Yields each event until the
   * server ends the stream (about every 5 minutes) or `signal` aborts; with
   * `reconnect` (the default) it picks up again from the last notice it saw.
   */
  async *stream(
    project: string,
    options: { lastEventId?: string; signal?: AbortSignal; reconnect?: boolean } = {},
  ): AsyncGenerator<ProjectEvent> {
    let lastId = options.lastEventId;
    let retryMs = 1000;
    for (;;) {
      const headers = this.headers({ accept: "text/event-stream" });
      if (lastId) headers["last-event-id"] = lastId;
      const response = await this.fetcher(`${this.baseUrl}/projects/${seg(project)}/events`, {
        method: "GET",
        headers,
        signal: options.signal,
      });
      if (!response.ok || !response.body) {
        const text = await response.text();
        let parsed: unknown = null;
        try {
          parsed = text ? JSON.parse(text) : null;
        } catch {
          parsed = { message: text };
        }
        throw errorOf(response, parsed);
      }
      for await (const event of parseEvents(response.body)) {
        if (event.retry !== undefined) retryMs = event.retry;
        if (!event.event && event.data === undefined) continue;
        if (event.id !== undefined) lastId = event.id;
        yield { event: event.event ?? "message", ...(event.id !== undefined ? { id: event.id } : {}), data: event.data ?? null };
      }
      if (options.reconnect === false || options.signal?.aborted) return;
      await new Promise((resolve) => setTimeout(resolve, retryMs));
    }
  }

  // ---- Comments ----

  comments(project: string) {
    return this.request("GET", `/projects/${seg(project)}/comments`);
  }
  /** Comment on a range ({text, start, end}) or a moment ({text, time}); reply with {text, reply_to}. */
  addComment(project: string, body: JsonObject & { text: string }) {
    return this.request("POST", `/projects/${seg(project)}/comments`, body);
  }
  resolveComment(project: string, commentId: string, resolved = true) {
    return this.request("POST", `/projects/${seg(project)}/comments/${seg(commentId)}`, { resolved });
  }
  deleteComment(project: string, commentId: string) {
    return this.request("DELETE", `/projects/${seg(project)}/comments/${seg(commentId)}`);
  }

  // ---- Bug reports ----

  /**
   * Tell the VidJutsu team about a bug. Only the team can read reports.
   * Free, up to 20 an hour. Answers {id, created_at, received}.
   */
  reportBug(report: BugReport) {
    return this.request("POST", "/bug-reports", report as JsonObject);
  }

  // ---- Shot list templates ----

  /** The shot list templates you can start a project from: the built-in ones and yours. */
  templates() {
    return this.request("GET", "/shot-list-templates");
  }
  /**
   * Save a template from columns (`{name, columns, id?}`) or from a project's current columns
   * (`{name, project}`). Answers `{template, replaced}`. Saving the same id again replaces it; built-in
   * templates can't be replaced. A column's id is made from its name if left out; a `select` needs `options`.
   */
  saveTemplate(
    body:
      | { name: string; columns: Array<{ name: string; type: ColumnType; id?: string; options?: { choices: string[] } }>; id?: string }
      | { name: string; project: string; id?: string },
  ) {
    return this.request("POST", "/shot-list-templates", body);
  }
  /** Delete one of your templates. Projects made from it keep their columns. */
  deleteTemplate(templateId: string) {
    return this.request("DELETE", `/shot-list-templates/${seg(templateId)}`);
  }

  // ---- Screen and camera layouts ----

  /** The six built-in presets and the ones saved to your account. */
  layouts() {
    return this.request("GET", "/layouts");
  }
  /** Save a preset ({name, screen, camera}); the same name replaces it. */
  saveLayout(body: { name: string; screen: JsonObject; camera: JsonObject }) {
    return this.request("POST", "/layouts", body);
  }
  deleteLayout(layoutId: string) {
    return this.request("DELETE", `/layouts/${seg(layoutId)}`);
  }
  /** Lay out the screen and the camera with a preset over a range (default: the whole video), as one revision. */
  applyLayout(
    project: string,
    preset: string,
    options: { from?: Json; to?: Json; expected_head?: string; screen_track?: string; camera_track?: string } = {},
    idempotencyKey?: string,
  ) {
    return this.request("POST", `/projects/${seg(project)}/layout`, { preset, ...options }, idempotencyKey);
  }

  // ---- Studio Sound ----

  /** Turn on Studio Sound: clean every voice and swap the cleaned copies onto their clips. Billed after by box time like every job (about 1.5 cents a voice minute). */
  studioSound(project: string, options: { media?: string[]; branch?: string } = {}, idempotencyKey?: string) {
    return this.request<StartedJob>("POST", `/projects/${seg(project)}/studio-sound`, options, idempotencyKey);
  }

  // ---- Look at and check a cut ----

  /**
   * Stills of the timeline at 1 to 24 timeline times (seconds like 12.5 or
   * fractions like "1001/30000"), drawn by the renderer, so they show exactly
   * what a render shows. Starts a job; when it succeeds, `output.frames` has
   * one still per time with a one-day JPEG `url`. Billed by box time.
   */
  frame(
    project: string,
    times: Json[],
    options: { height?: 360 | 720 | 1080; branch?: string; revision?: string } = {},
    idempotencyKey?: string,
  ) {
    return this.request<StartedJob>("POST", `/projects/${seg(project)}/frames`, { times, ...options }, idempotencyKey);
  }
  /**
   * Measure the cut: gaps, stretches with no sound, black picture, silence,
   * loudness of the mix and of each section, and each audio clip's gain.
   * Measured values only, never a score. Starts a job; its `output` holds
   * the measurements. Billed by box time.
   */
  check(
    project: string,
    options: { sections?: { name?: string; from: Json; to: Json }[]; branch?: string; revision?: string } = {},
    idempotencyKey?: string,
  ) {
    return this.request<StartedJob>("POST", `/projects/${seg(project)}/checks`, options, idempotencyKey);
  }
  /**
   * Open a Descript timeline export (FCPXML or EDL text) as a new project.
   * Ingest every file the export names first and pass each ingest result
   * ({name, media, audio}) in `files`. Free, and done at once.
   */
  importTimeline(
    body: { project: string; timeline: string; format?: "fcpxml" | "edl"; files: JsonObject[] },
    idempotencyKey?: string,
  ) {
    return this.request("POST", "/imports", body, idempotencyKey);
  }

  // ---- Renders ----

  /**
   * The timeline's captions as SRT or WebVTT, from the words on its audio
   * tracks, so they follow every cut. Free. Refused while any sound on the
   * timeline has no transcript.
   */
  captions(project: string, options: { format?: "srt" | "vtt"; revision?: string; branch?: string } = {}) {
    return this.request<JsonObject & { file: string; name: string; format: string }>(
      "GET",
      `/projects/${seg(project)}/captions${query(options)}`,
    );
  }

  render(project: string, body: JsonObject = {}, idempotencyKey?: string) {
    return this.request<RenderJob>("POST", `/projects/${seg(project)}/renders`, body, idempotencyKey);
  }
  renderStatus(jobId: string) {
    return this.request<RenderJob>("GET", `/jobs/${seg(jobId)}`);
  }
  cancelRender(jobId: string) {
    return this.request<RenderJob>("POST", `/jobs/${seg(jobId)}/cancel`);
  }
  /** Poll a job (render, preview, transcript, Studio Sound, frame or check) until it ends. */
  waitForJob(jobId: string, options: { intervalMs?: number; onUpdate?: (job: RenderJob) => void } = {}) {
    return this.waitForRender(jobId, options);
  }
  /** Poll a render job until it ends. */
  async waitForRender(
    jobId: string,
    options: { intervalMs?: number; onUpdate?: (job: RenderJob) => void } = {},
  ): Promise<RenderJob> {
    for (;;) {
      const job = await this.renderStatus(jobId);
      options.onUpdate?.(job);
      if (TERMINAL.has(job.state)) return job;
      await new Promise((resolve) => setTimeout(resolve, options.intervalMs ?? 3000));
    }
  }
  // ---- Publishing ----

  /**
   * Start connecting an account: open the answer's `url` in a browser
   * to sign in to the platform. `return_to` says where the browser lands
   * after: "page" (a plain page, the default) or "app" (the web app's accounts settings).
   */
  connectAccount(platform: Platform, options: ConnectOptions = {}) {
    return this.request<ConnectLink>("POST", "/connected-accounts/connect", { platform, ...options });
  }
  /** Open the sign-in link for an account with reconnectable: true. The account keeps its id. */
  reconnectAccount(connectedAccountId: string, options: ConnectOptions = {}) {
    return this.request<ConnectLink>("POST", "/connected-accounts/connect", { connected_account_id: connectedAccountId, ...options });
  }
  /** The accounts you have connected. `links` adds a fresh sign-in link to each one that needs it. */
  listConnectedAccounts(options: { links?: boolean } = {}) {
    return this.request<JsonObject & { accounts: ConnectedAccount[] }>("GET", `/connected-accounts${query(options)}`);
  }
  /** Disconnect an account: nothing more is published to it; its posts stay in listPosts. */
  disconnectAccount(connectedAccountId: string) {
    return this.request<JsonObject & { account: ConnectedAccount }>("DELETE", `/connected-accounts/${seg(connectedAccountId)}`);
  }
  /** Create a post: schedule it, publish it now, queue it or save it as a draft. */
  createPost(body: CreatePost) {
    return this.request<JsonObject & { post: Post }>("POST", "/posts", body);
  }
  /** Your posts, newest time first. Pass next_cursor as cursor for the next page. */
  listPosts(options: ListPostsOptions = {}) {
    return this.request<JsonObject & { posts: Post[]; next_cursor: string | null }>("GET", `/posts${query(options)}`);
  }
  getPost(postId: string) {
    return this.request<JsonObject & { post: Post }>("GET", `/posts/${seg(postId)}`);
  }
  /** Change a post that hasn't published; fields left out keep their values. */
  updatePost(postId: string, body: UpdatePost) {
    return this.request<JsonObject & { post: Post }>("POST", `/posts/${seg(postId)}`, body);
  }
  /** Delete a post that hasn't published: it stays in listPosts with status cancelled. */
  deletePost(postId: string) {
    return this.request<JsonObject & { post: Post }>("DELETE", `/posts/${seg(postId)}`);
  }
  /** A post's metrics on each account: views, likes, comments, shares, saves, impressions and reach. */
  getPostMetrics(postId: string) {
    return this.request<JsonObject>("GET", `/posts/${seg(postId)}/metrics`);
  }
  /** An account's metrics over time. Requires social_read. */
  getAccountMetrics(connectedAccountId: string, options: AccountMetricsOptions = {}) {
    return this.request<JsonObject>("GET", `/connected-accounts/${seg(connectedAccountId)}/metrics${query(options)}`);
  }
  /** Who follows or watches an account, by segment. Requires social_read. */
  getAccountInsights(connectedAccountId: string, options: AccountInsightsOptions = {}) {
    return this.request<JsonObject>("GET", `/connected-accounts/${seg(connectedAccountId)}/insights${query(options)}`);
  }
  /** Existing private conversations on eligible Instagram/TikTok accounts; YouTube has no DMs. Requires social_read. */
  listConversations(connectedAccountId: string, options: PageOptions = {}) {
    return this.request<Page<Conversation>>("GET", `/connected-accounts/${seg(connectedAccountId)}/conversations${query(options)}`);
  }
  /** Read the messages of a conversation from listConversations on the same account. Requires social_read. */
  listMessages(connectedAccountId: string, conversationId: string, options: PageOptions = {}) {
    const params = { conversation_id: conversationId, ...options };
    return this.request<Page<Message>>("GET", `/connected-accounts/${seg(connectedAccountId)}/messages${query(params)}`);
  }
  /** Send a message in an existing conversation, subject to the platform's reply window. Requires social_reply. */
  sendMessage(connectedAccountId: string, body: { conversation_id: string; text: string; idempotency_key?: string }) {
    return this.request<JsonObject>("POST", `/connected-accounts/${seg(connectedAccountId)}/messages`, body);
  }
  /** Posts on this account with comments available through the platform, even if not made by VidJutsu. Requires social_read. */
  listPostsWithComments(connectedAccountId: string, options: PageOptions = {}) {
    return this.request<Page<CommentedPost>>("GET", `/connected-accounts/${seg(connectedAccountId)}/comments/posts${query(options)}`);
  }
  /** Public comments on a post returned by listPostsWithComments. Requires social_read. */
  listComments(connectedAccountId: string, postId: string, options: PageOptions = {}) {
    const params = { post_id: postId, ...options };
    return this.request<Page<Comment>>("GET", `/connected-accounts/${seg(connectedAccountId)}/comments${query(params)}`);
  }
  /** Publish a reply to a public comment from listComments. Requires social_reply. */
  replyToComment(connectedAccountId: string, body: { post_id: string; comment_id: string; text: string; idempotency_key?: string }) {
    return this.request<JsonObject>("POST", `/connected-accounts/${seg(connectedAccountId)}/comments/replies`, body);
  }
  /** Add a queue: weekly slots your posts can take with queued_from_profile. */
  createQueue(body: CreateQueue) {
    return this.request<Queue>("POST", "/queues", body);
  }
  listQueues() {
    return this.request<JsonObject & { queues: Queue[] }>("GET", "/queues");
  }
  /** One queue; "default" (the default) is your default queue. */
  getQueue(queueId = "default") {
    return this.request<Queue>("GET", `/queues/${seg(queueId)}`);
  }
  /** Change a queue; "default" is your default queue. */
  updateQueue(queueId: string, body: UpdateQueue) {
    return this.request<Queue>("POST", `/queues/${seg(queueId)}`, body);
  }
  /** Delete a queue; "default" is your default queue. */
  deleteQueue(queueId = "default") {
    return this.request<JsonObject & { deleted: boolean; queue_id: string; posts_unqueued: number }>("DELETE", `/queues/${seg(queueId)}`);
  }
  /** When the next post would go out from a queue. A preview only: nothing is booked. */
  getNextQueueSlot(queueId = "default") {
    return this.request<JsonObject & { slot: string; timezone: string; queue_id: string }>("GET", `/queues/${seg(queueId)}/slots/next`);
  }
  /** The next times of a queue (count 1 to 100, default 20). */
  previewQueueSlots(queueId = "default", options: { count?: number } = {}) {
    return this.request<JsonObject & { slots: string[]; timezone: string; queue_id: string }>("GET", `/queues/${seg(queueId)}/slots${query(options)}`);
  }
  /** Answer comments automatically on a connected account. */
  createCommentAutomation(connectedAccountId: string, body: CreateCommentAutomation) {
    return this.request<CommentAutomation>("POST", `/connected-accounts/${seg(connectedAccountId)}/comment-automations`, body);
  }
  /** Every automation on the account, including those made outside VidJutsu, without the graph (read one for that). */
  listCommentAutomations(connectedAccountId: string) {
    return this.request<JsonObject>("GET", `/connected-accounts/${seg(connectedAccountId)}/comment-automations`);
  }
  getCommentAutomation(connectedAccountId: string, automationId: string) {
    return this.request<CommentAutomation>("GET", `/connected-accounts/${seg(connectedAccountId)}/comment-automations/${seg(automationId)}`);
  }
  /** Send only the top-level fields to change; each replaces that field whole. Pass if_match (the version you read) to refuse a stale save. */
  updateCommentAutomation(connectedAccountId: string, automationId: string, body: UpdateCommentAutomation) {
    return this.request<CommentAutomation>("POST", `/connected-accounts/${seg(connectedAccountId)}/comment-automations/${seg(automationId)}`, body);
  }
  /** Switch it on: it answers comments made from this moment. rewind {enabled: true, windowHours?: 1 to 168} also answers earlier ones. */
  activateCommentAutomation(connectedAccountId: string, automationId: string, options: { rewind?: AutomationRewind } = {}) {
    return this.request<CommentAutomation>("POST", `/connected-accounts/${seg(connectedAccountId)}/comment-automations/${seg(automationId)}/activate`, options.rewind ? { rewind: options.rewind } : undefined);
  }
  /** Switch it off (it takes nothing); it keeps its definition. */
  pauseCommentAutomation(connectedAccountId: string, automationId: string) {
    return this.request<CommentAutomation>("POST", `/connected-accounts/${seg(connectedAccountId)}/comment-automations/${seg(automationId)}/pause`);
  }
  deleteCommentAutomation(connectedAccountId: string, automationId: string) {
    return this.request<JsonObject & { id: string; deleted: true }>("DELETE", `/connected-accounts/${seg(connectedAccountId)}/comment-automations/${seg(automationId)}`);
  }

  // ---- What automations did, contacts, sequences, broadcasts, workflows, event and scheduled automations, templates ----

  /** What a comment automation did: its runs, newest first, one per comment it handled. Requires social_read. */
  listAutomationRuns(connectedAccountId: string, automationId: string, options: ListRunsOptions = {}) {
    return this.request<JsonObject>("GET", `/connected-accounts/${seg(connectedAccountId)}/comment-automations/${seg(automationId)}/runs${query(options)}`);
  }
  /** One run, with its trace when the platform keeps it. */
  getAutomationRun(connectedAccountId: string, automationId: string, runId: string) {
    return this.request<JsonObject>("GET", `/connected-accounts/${seg(connectedAccountId)}/comment-automations/${seg(automationId)}/runs/${seg(runId)}`);
  }
  /** The events of one run, oldest first, kept 90 days. */
  listAutomationRunEvents(connectedAccountId: string, automationId: string, runId: string, options: { limit?: number } = {}) {
    return this.request<JsonObject>("GET", `/connected-accounts/${seg(connectedAccountId)}/comment-automations/${seg(automationId)}/runs/${seg(runId)}/events${query(options)}`);
  }

  /** Your contacts, newest first: the people who commented or wrote to your accounts. Requires social_read. */
  listContacts(options: ListContactsOptions = {}) {
    return this.request<JsonObject>("GET", `/contacts${query(options)}`);
  }
  listContactTags() {
    return this.request<JsonObject>("GET", `/contacts/tags`);
  }
  listContactFields() {
    return this.request<JsonObject>("GET", `/contacts/fields`);
  }
  createContactField(body: CreateContactField) {
    return this.request<JsonObject>("POST", `/contacts/fields`, body);
  }
  updateContactField(fieldId: string, body: UpdateContactField) {
    return this.request<JsonObject>("POST", `/contacts/fields/${seg(fieldId)}`, body);
  }
  deleteContactField(fieldId: string) {
    return this.request<JsonObject>("DELETE", `/contacts/fields/${seg(fieldId)}`);
  }
  /** Import 1 to 1000 contacts in the background; read the job with getJob. */
  createContactImport(body: ContactImport) {
    return this.request<JsonObject>("POST", `/contacts/imports`, body);
  }
  getContactJob(jobId: string) {
    return this.request<Job>("GET", `/contacts/jobs/${seg(jobId)}`);
  }
  listContactOptOuts() {
    return this.request<JsonObject>("GET", `/contacts/opt-outs`);
  }
  /** Opt a number or Apple ID out of messages on a connected account. */
  createContactOptOut(body: ContactOptOut) {
    return this.request<JsonObject>("POST", `/contacts/opt-outs`, body);
  }
  deleteContactOptOut(body: ContactOptOut) {
    return this.request<JsonObject>("POST", `/contacts/opt-outs/delete`, body);
  }
  createContact(body: CreateContact) {
    return this.request<JsonObject>("POST", `/contacts`, body);
  }
  getContact(contactId: string) {
    return this.request<JsonObject>("GET", `/contacts/${seg(contactId)}`);
  }
  updateContact(contactId: string, body: UpdateContact) {
    return this.request<JsonObject>("POST", `/contacts/${seg(contactId)}`, body);
  }
  deleteContact(contactId: string) {
    return this.request<JsonObject>("DELETE", `/contacts/${seg(contactId)}`);
  }
  listContactChannels(contactId: string) {
    return this.request<JsonObject>("GET", `/contacts/${seg(contactId)}/channels`);
  }

  /** Instagram DM sequences: messages sent to an enrolled contact over time. */
  listSequences() {
    return this.request<JsonObject>("GET", `/sequences`);
  }
  createSequence(body: CreateSequence) {
    return this.request<JsonObject>("POST", `/sequences`, body);
  }
  getSequence(sequenceId: string) {
    return this.request<JsonObject>("GET", `/sequences/${seg(sequenceId)}`);
  }
  updateSequence(sequenceId: string, body: UpdateSequence) {
    return this.request<JsonObject>("POST", `/sequences/${seg(sequenceId)}`, body);
  }
  deleteSequence(sequenceId: string) {
    return this.request<JsonObject>("DELETE", `/sequences/${seg(sequenceId)}`);
  }
  activateSequence(sequenceId: string) {
    return this.request<JsonObject>("POST", `/sequences/${seg(sequenceId)}/activate`);
  }
  pauseSequence(sequenceId: string) {
    return this.request<JsonObject>("POST", `/sequences/${seg(sequenceId)}/pause`);
  }
  listSequenceRuns(sequenceId: string, options: ListRunsOptions = {}) {
    return this.request<JsonObject>("GET", `/sequences/${seg(sequenceId)}/runs${query(options)}`);
  }
  getSequenceRun(sequenceId: string, runId: string) {
    return this.request<JsonObject>("GET", `/sequences/${seg(sequenceId)}/runs/${seg(runId)}`);
  }
  listSequenceRunEvents(sequenceId: string, runId: string, options: { limit?: number } = {}) {
    return this.request<JsonObject>("GET", `/sequences/${seg(sequenceId)}/runs/${seg(runId)}/events${query(options)}`);
  }
  /** Enroll your contacts (ids from listContacts); answers a job, read it with getJob. */
  createSequenceEnrollment(sequenceId: string, body: ContactIds) {
    return this.request<JsonObject>("POST", `/sequences/${seg(sequenceId)}/enrollments`, body);
  }
  deleteSequenceEnrollment(sequenceId: string, contactId: string) {
    return this.request<JsonObject>("DELETE", `/sequences/${seg(sequenceId)}/enrollments/${seg(contactId)}`);
  }

  /** Instagram broadcasts: one DM to many of your contacts. */
  listBroadcasts(options: ListBroadcastsOptions = {}) {
    return this.request<JsonObject>("GET", `/broadcasts${query(options)}`);
  }
  createBroadcast(body: CreateBroadcast) {
    return this.request<JsonObject>("POST", `/broadcasts`, body);
  }
  getBroadcast(broadcastId: string) {
    return this.request<JsonObject>("GET", `/broadcasts/${seg(broadcastId)}`);
  }
  updateBroadcast(broadcastId: string, body: UpdateBroadcast) {
    return this.request<JsonObject>("POST", `/broadcasts/${seg(broadcastId)}`, body);
  }
  deleteBroadcast(broadcastId: string) {
    return this.request<JsonObject>("DELETE", `/broadcasts/${seg(broadcastId)}`);
  }
  /** Send at a time ({scheduled_at}, ISO 8601). Cancel it with cancelBroadcast before then. */
  scheduleBroadcast(broadcastId: string, body: { scheduled_at: string }) {
    return this.request<JsonObject>("POST", `/broadcasts/${seg(broadcastId)}/schedule`, body);
  }
  /** Send now: this really messages every recipient on Instagram and cannot be taken back. Confirm with the person first. Answers a job; read it with getJob. */
  sendBroadcast(broadcastId: string) {
    return this.request<JsonObject>("POST", `/broadcasts/${seg(broadcastId)}/send`);
  }
  cancelBroadcast(broadcastId: string) {
    return this.request<JsonObject>("POST", `/broadcasts/${seg(broadcastId)}/cancel`);
  }
  listBroadcastRecipients(broadcastId: string, options: ListRecipientsOptions = {}) {
    return this.request<JsonObject>("GET", `/broadcasts/${seg(broadcastId)}/recipients${query(options)}`);
  }
  addBroadcastRecipients(broadcastId: string, body: ContactIds) {
    return this.request<JsonObject>("POST", `/broadcasts/${seg(broadcastId)}/recipients`, body);
  }
  createBroadcastRecipientImport(broadcastId: string, body: ContactIds) {
    return this.request<JsonObject>("POST", `/broadcasts/${seg(broadcastId)}/recipient-imports`, body);
  }

  /**
   * Workflows, event automations and scheduled automations. Agents create and edit
   * them through the API or MCP; the web app shows them (list, read-only view, runs)
   * with activate, pause and delete.
   */
  listWorkflows() {
    return this.request<JsonObject>("GET", `/workflows`);
  }
  createWorkflow(body: CreateWorkflow) {
    return this.request<JsonObject>("POST", `/workflows`, body);
  }
  getWorkflow(workflowId: string) {
    return this.request<JsonObject>("GET", `/workflows/${seg(workflowId)}`);
  }
  updateWorkflow(workflowId: string, body: UpdateWorkflow) {
    return this.request<JsonObject>("POST", `/workflows/${seg(workflowId)}`, body);
  }
  deleteWorkflow(workflowId: string) {
    return this.request<JsonObject>("DELETE", `/workflows/${seg(workflowId)}`);
  }
  activateWorkflow(workflowId: string) {
    return this.request<JsonObject>("POST", `/workflows/${seg(workflowId)}/activate`);
  }
  pauseWorkflow(workflowId: string) {
    return this.request<JsonObject>("POST", `/workflows/${seg(workflowId)}/pause`);
  }
  listWorkflowRuns(workflowId: string, options: ListRunsOptions = {}) {
    return this.request<JsonObject>("GET", `/workflows/${seg(workflowId)}/runs${query(options)}`);
  }
  getWorkflowRun(workflowId: string, runId: string) {
    return this.request<JsonObject>("GET", `/workflows/${seg(workflowId)}/runs/${seg(runId)}`);
  }
  listWorkflowRunEvents(workflowId: string, runId: string, options: { limit?: number } = {}) {
    return this.request<JsonObject>("GET", `/workflows/${seg(workflowId)}/runs/${seg(runId)}/events${query(options)}`);
  }
  createWorkflowDryRun(workflowId: string, body: DryRun = {}) {
    return this.request<JsonObject>("POST", `/workflows/${seg(workflowId)}/dry-runs`, body);
  }
  getWorkflowDryRunSample(workflowId: string) {
    return this.request<JsonObject>("GET", `/workflows/${seg(workflowId)}/dry-runs/sample`);
  }
  listWorkflowVersions(workflowId: string, options: { limit?: number } = {}) {
    return this.request<JsonObject>("GET", `/workflows/${seg(workflowId)}/versions${query(options)}`);
  }
  getWorkflowVersion(workflowId: string, version: string) {
    return this.request<JsonObject>("GET", `/workflows/${seg(workflowId)}/versions/${seg(version)}`);
  }
  restoreWorkflowVersion(workflowId: string, version: string) {
    return this.request<JsonObject>("POST", `/workflows/${seg(workflowId)}/versions/${seg(version)}/restore`);
  }

  listEventAutomations() {
    return this.request<JsonObject>("GET", `/event-automations`);
  }
  createEventAutomation(body: CreateEventAutomation) {
    return this.request<JsonObject>("POST", `/event-automations`, body);
  }
  getEventAutomation(eventAutomationId: string) {
    return this.request<JsonObject>("GET", `/event-automations/${seg(eventAutomationId)}`);
  }
  updateEventAutomation(eventAutomationId: string, body: UpdateEventAutomation) {
    return this.request<JsonObject>("POST", `/event-automations/${seg(eventAutomationId)}`, body);
  }
  deleteEventAutomation(eventAutomationId: string) {
    return this.request<JsonObject>("DELETE", `/event-automations/${seg(eventAutomationId)}`);
  }
  activateEventAutomation(eventAutomationId: string) {
    return this.request<JsonObject>("POST", `/event-automations/${seg(eventAutomationId)}/activate`);
  }
  pauseEventAutomation(eventAutomationId: string) {
    return this.request<JsonObject>("POST", `/event-automations/${seg(eventAutomationId)}/pause`);
  }
  listEventAutomationRuns(eventAutomationId: string, options: ListRunsOptions = {}) {
    return this.request<JsonObject>("GET", `/event-automations/${seg(eventAutomationId)}/runs${query(options)}`);
  }
  getEventAutomationRun(eventAutomationId: string, runId: string) {
    return this.request<JsonObject>("GET", `/event-automations/${seg(eventAutomationId)}/runs/${seg(runId)}`);
  }
  listEventAutomationRunEvents(eventAutomationId: string, runId: string, options: { limit?: number } = {}) {
    return this.request<JsonObject>("GET", `/event-automations/${seg(eventAutomationId)}/runs/${seg(runId)}/events${query(options)}`);
  }
  createEventAutomationDryRun(eventAutomationId: string, body: DryRun = {}) {
    return this.request<JsonObject>("POST", `/event-automations/${seg(eventAutomationId)}/dry-runs`, body);
  }
  getEventAutomationDryRunSample(eventAutomationId: string) {
    return this.request<JsonObject>("GET", `/event-automations/${seg(eventAutomationId)}/dry-runs/sample`);
  }
  previewEventAutomation(eventAutomationId: string, options: { limit?: number } = {}) {
    return this.request<JsonObject>("GET", `/event-automations/${seg(eventAutomationId)}/preview${query(options)}`);
  }

  listScheduledAutomations() {
    return this.request<JsonObject>("GET", `/scheduled-automations`);
  }
  createScheduledAutomation(body: CreateScheduledAutomation) {
    return this.request<JsonObject>("POST", `/scheduled-automations`, body);
  }
  getScheduledAutomation(scheduledAutomationId: string) {
    return this.request<JsonObject>("GET", `/scheduled-automations/${seg(scheduledAutomationId)}`);
  }
  updateScheduledAutomation(scheduledAutomationId: string, body: UpdateScheduledAutomation) {
    return this.request<JsonObject>("POST", `/scheduled-automations/${seg(scheduledAutomationId)}`, body);
  }
  deleteScheduledAutomation(scheduledAutomationId: string) {
    return this.request<JsonObject>("DELETE", `/scheduled-automations/${seg(scheduledAutomationId)}`);
  }
  activateScheduledAutomation(scheduledAutomationId: string) {
    return this.request<JsonObject>("POST", `/scheduled-automations/${seg(scheduledAutomationId)}/activate`);
  }
  pauseScheduledAutomation(scheduledAutomationId: string) {
    return this.request<JsonObject>("POST", `/scheduled-automations/${seg(scheduledAutomationId)}/pause`);
  }
  listScheduledAutomationRuns(scheduledAutomationId: string, options: ListRunsOptions = {}) {
    return this.request<JsonObject>("GET", `/scheduled-automations/${seg(scheduledAutomationId)}/runs${query(options)}`);
  }
  getScheduledAutomationRun(scheduledAutomationId: string, runId: string) {
    return this.request<JsonObject>("GET", `/scheduled-automations/${seg(scheduledAutomationId)}/runs/${seg(runId)}`);
  }
  listScheduledAutomationRunEvents(scheduledAutomationId: string, runId: string, options: { limit?: number } = {}) {
    return this.request<JsonObject>("GET", `/scheduled-automations/${seg(scheduledAutomationId)}/runs/${seg(runId)}/events${query(options)}`);
  }
  createScheduledAutomationDryRun(scheduledAutomationId: string, body: DryRun = {}) {
    return this.request<JsonObject>("POST", `/scheduled-automations/${seg(scheduledAutomationId)}/dry-runs`, body);
  }
  getScheduledAutomationDryRunSample(scheduledAutomationId: string) {
    return this.request<JsonObject>("GET", `/scheduled-automations/${seg(scheduledAutomationId)}/dry-runs/sample`);
  }
  previewScheduledAutomation(scheduledAutomationId: string, options: { limit?: number } = {}) {
    return this.request<JsonObject>("GET", `/scheduled-automations/${seg(scheduledAutomationId)}/preview${query(options)}`);
  }

  /** The platform's ready-made automation templates. */
  listAutomationTemplates(options: PageOptions = {}) {
    return this.request<JsonObject>("GET", `/automation-templates${query(options)}`);
  }
  getAutomationTemplate(templateId: string) {
    return this.request<JsonObject>("GET", `/automation-templates/${seg(templateId)}`);
  }
  installAutomationTemplate(templateId: string, body: InstallAutomationTemplate = {}) {
    return this.request<JsonObject>("POST", `/automation-templates/${seg(templateId)}/install`, body);
  }
  /** A background job you started, by id: status, progress and result. */
  getJob(jobId: string) {
    return this.request<Job>("GET", `/publishing/jobs/${seg(jobId)}`);
  }

  // ---- Motion graphics ----

  /**
   * Send a bundle's file list (every file, by path, length and SHA-256). Text
   * files up to 256 KB may carry `text` (2 MB per call) and are stored at once;
   * the answer's `missing` has a PUT link for each other file not stored yet.
   * Free.
   */
  graphicsFiles(files: GraphicsSentFile[]) {
    return this.request<GraphicsBundle>("POST", "/graphics/files", { files });
  }
  /** A bundle's files with one-day download links, so a scene can be edited instead of written again. Free. */
  graphicsSource(bundle: string) {
    return this.request("GET", `/graphics/bundles/${seg(bundle)}`);
  }
  /** A graphics workspace: its current bundle, version, files and earlier bundles. Free. */
  graphicsList(workspace: string) {
    return this.request<JsonObject & { workspace: string; bundle: string | null; version: number; files: GraphicsFileRef[]; history: string[] }>(
      "GET",
      `/graphics/workspaces/${seg(workspace)}`,
    );
  }
  /** One file of a workspace: `text` for text files, else a download `url`. Free. */
  graphicsRead(workspace: string, path: string) {
    return this.request<JsonObject & GraphicsFileRef & { text?: string; url?: string }>(
      "GET",
      `/graphics/workspaces/${seg(workspace)}/file${query({ path })}`,
    );
  }
  /**
   * Write a new version of a workspace: whole text files, find-and-replace
   * patches, other files by hash (PUT the `missing` ones), deletes. A stale
   * expected_bundle is a 409. Free.
   */
  graphicsWrite(workspace: string, changes: GraphicsWrite) {
    return this.request<GraphicsBundle>("POST", `/graphics/workspaces/${seg(workspace)}`, changes);
  }
  /**
   * Render a film from a bundle (every missing file PUT) or a workspace. Our
   * renderer draws each scene's `render(t)` on locked-down boxes; billed by box
   * time from the wallet. Answers a job; poll graphicsStatus. When it succeeds,
   * `output.media` is the video in your library: place it with edit (add_media, insert_clip).
   */
  makeGraphics(
    body: { film: GraphicsFilm; bundle?: string; workspace?: string; name?: string },
    idempotencyKey?: string,
  ) {
    return this.request<RenderJob>(
      "POST",
      "/graphics",
      { ...body, ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}) },
      idempotencyKey,
    );
  }
  graphicsStatus(jobId: string) {
    return this.request<RenderJob>("GET", `/graphics/${seg(jobId)}`);
  }
  cancelGraphics(jobId: string) {
    return this.request<RenderJob>("POST", `/graphics/${seg(jobId)}/cancel`);
  }
  /** Poll a graphics job until it ends. */
  async waitForGraphics(
    jobId: string,
    options: { intervalMs?: number; onUpdate?: (job: RenderJob) => void } = {},
  ): Promise<RenderJob> {
    for (;;) {
      const job = await this.graphicsStatus(jobId);
      options.onUpdate?.(job);
      if (TERMINAL.has(job.state)) return job;
      await new Promise((resolve) => setTimeout(resolve, options.intervalMs ?? 3000));
    }
  }

  /**
   * Send a film's files and answer its bundle id: hash every file, send small
   * text files inline (up to 2 MB), then PUT the rest to their links. Files the
   * account already stored are never sent again.
   */
  async uploadGraphics(
    files: GraphicsLocalFile[],
    options: { onUpload?: (missing: GraphicsMissing) => void } = {},
  ): Promise<GraphicsBundle> {
    const byHash = new Map<string, Uint8Array>();
    const sent: GraphicsSentFile[] = [];
    let inline = 0;
    const inlined = new Set<string>();
    for (const file of files) {
      const sha256 = await sha256Hex(file.data);
      byHash.set(sha256, file.data);
      const entry: GraphicsSentFile = { path: file.path, bytes: file.data.byteLength, sha256 };
      const text = inlined.has(sha256) ? undefined : graphicsText(file.path, file.data);
      if (text !== undefined && inline + file.data.byteLength <= GRAPHICS_INLINE_TOTAL) {
        entry.text = text;
        inline += file.data.byteLength;
        inlined.add(sha256);
      }
      sent.push(entry);
    }
    const bundle = await this.graphicsFiles(sent);
    await this.putMissing(bundle.missing, byHash, options.onUpload);
    return bundle;
  }

  /** PUT each missing file's bytes to its link. */
  async putMissing(
    missing: GraphicsMissing[],
    byHash: Map<string, Uint8Array>,
    onUpload?: (missing: GraphicsMissing) => void,
  ): Promise<void> {
    for (const file of missing) {
      const data = byHash.get(file.sha256);
      if (!data) throw new VidJutsuError(400, "graphics_file_unknown", `no bytes for ${file.paths.join(", ")}`);
      onUpload?.(file);
      const response = await this.fetcher(file.put_url, { method: "PUT", body: data as unknown as BodyInit, credentials: "omit", redirect: "error" });
      if (!response.ok) {
        throw new VidJutsuError(response.status, "graphics_upload_failed", `${file.paths[0]} was refused (HTTP ${response.status})`);
      }
    }
  }

  /** Upload a film's files, start the render and wait for it: the finished job (output.media is the video). */
  async renderGraphics(
    files: GraphicsLocalFile[],
    film: GraphicsFilm,
    options: { name?: string; idempotencyKey?: string; onUpdate?: (job: RenderJob) => void; intervalMs?: number } = {},
  ): Promise<RenderJob> {
    const { bundle } = await this.uploadGraphics(files);
    const job = await this.makeGraphics({ film, bundle, ...(options.name ? { name: options.name } : {}) }, options.idempotencyKey);
    if (TERMINAL.has(job.state)) return job;
    return this.waitForGraphics(job.job_id, { onUpdate: options.onUpdate, intervalMs: options.intervalMs });
  }
}

function seg(value: string): string {
  return encodeURIComponent(value);
}

/** Repeated `tag=key:value` pairs, one per value. */
function tagParams(tags: Record<string, string | string[]> | undefined): [string, string][] {
  const pairs: [string, string][] = [];
  for (const [key, value] of Object.entries(tags ?? {})) {
    for (const one of Array.isArray(value) ? value : [value]) pairs.push(["tag", `${key}:${one}`]);
  }
  return pairs;
}

function query(values: Query, extra: [string, string][] = []): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  for (const [key, value] of extra) params.append(key, value);
  const text = params.toString();
  return text ? `?${text}` : "";
}

function errorOf(response: Response, parsed: unknown): VidJutsuError {
  const error = (parsed ?? {}) as JsonObject;
  return new VidJutsuError(
    response.status,
    String(error.code ?? `http_${response.status}`),
    String(error.message ?? response.statusText),
    error,
  );
}

type RawEvent = { event?: string; id?: string; data?: Json; retry?: number };

/** Parse a text/event-stream body into events (data parsed as JSON when it is JSON). */
export async function* parseEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<RawEvent> {
  const decoder = new TextDecoder();
  let buffer = "";
  let current: { event?: string; id?: string; data: string[]; retry?: number } = { data: [] };
  const flush = (): RawEvent | undefined => {
    const { event, id, data, retry } = current;
    current = { data: [] };
    if (!event && !data.length && id === undefined && retry === undefined) return undefined;
    let value: Json | undefined;
    if (data.length) {
      const text = data.join("\n");
      try {
        value = JSON.parse(text);
      } catch {
        value = text;
      }
    }
    return {
      ...(event ? { event } : {}),
      ...(id !== undefined ? { id } : {}),
      ...(value !== undefined ? { data: value } : {}),
      ...(retry !== undefined ? { retry } : {}),
    };
  };
  const reader = body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
    let newline: number;
    while ((newline = buffer.search(/\r\n|\n|\r/)) >= 0) {
      const line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + (buffer.startsWith("\r\n", newline) ? 2 : 1));
      if (line === "") {
        const event = flush();
        if (event) yield event;
        continue;
      }
      if (line.startsWith(":")) continue;
      const colon = line.indexOf(":");
      const field = colon < 0 ? line : line.slice(0, colon);
      const text = colon < 0 ? "" : line.slice(colon + 1).replace(/^ /, "");
      if (field === "event") current.event = text;
      else if (field === "data") current.data.push(text);
      else if (field === "id") current.id = text;
      else if (field === "retry" && /^\d+$/.test(text)) current.retry = Number(text);
    }
    if (done) {
      const event = flush();
      if (event) yield event;
      return;
    }
  }
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
