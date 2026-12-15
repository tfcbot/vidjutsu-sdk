# vidjutsu

The command line and TypeScript SDK for **VidJutsu Cloud**: video editing
built for agents. Upload takes, edit a timeline with history, and render it on
cloud machines through one API (`https://api.vidjutsu.ai`) or MCP
(`https://api.vidjutsu.ai/mcp`).

## Install

```sh
npm i -g vidjutsu
# or a standalone binary (macOS and Linux):
curl -fsSL https://raw.githubusercontent.com/tfcbot/vidjutsu-sdk/main/install.sh | sh
```

## Start

```sh
vidjutsu login                 # email, then the code we send you; saves an API key
vidjutsu billing checkout      # add a card and load your prepaid wallet ($59 minimum)

vidjutsu upload take1.mp4      # straight to storage; prints the media item
vidjutsu init film
vidjutsu edit film ops.json    # e.g. add_media, insert_clip, set_fade
vidjutsu render film --out film.mp4
```

`edit` takes a JSON list of operations, or `{"operations": [...],
"expected_head": "<revision>"}` so a retry can't apply twice. Every command
prints the API's JSON. `vidjutsu --help` lists them all.

Usage is paid from a prepaid wallet: no monthly fee, and watching is free. The
first load is at least $59 and turns on auto-reload ($59 when the balance drops
below $10; `--no-auto-reload` at checkout, or `vidjutsu billing auto-top-up
--off`, turns it off). Unused credit from the first load is refundable for 3
days: email admin@vidjutsu.ai. Top-ups and auto-reloads are not refundable, and
credit expires 12 months after purchase. Add credits any time with
`vidjutsu billing top-up --amount 20` ($10 minimum); `vidjutsu usage` shows the
balance.

Set `VIDJUTSU_API_KEY` to use a key without `login`. Keys live in
`~/.config/vidjutsu/cloud.json` (mode 600). Set `VIDJUTSU_CLIENT` (e.g.
`Claude Code`) to choose the name that history and the editor's Activity show
for your edits.

## Working on a project with an agent

```sh
vidjutsu templates                       # shot list templates: talking_head, ai_drama, yours
vidjutsu ingest take*.mp4 sfx/*.wav https://cdn.example/music.mp3 --project film  # every file in one step, prints media ids
vidjutsu init drama --template ai_drama  # a project whose shot list starts with those columns
vidjutsu shot-list film                  # the plan: columns, scenes, shots and their takes
vidjutsu shot-list shot film sh_hook     # one shot with every column's value
vidjutsu shot-list edit film plan.json   # add_scene, add_shot, set_shot, add_column, attach_media, ...
vidjutsu shot-list import film episode.json  # an episode plan as scenes and shots
vidjutsu words film                      # the words on the edited timeline
vidjutsu search film "the launch"        # find words in every file
vidjutsu working-on film "Tightening the intro" --from 0 --to 30
vidjutsu history film                    # every revision, with its author and changes
vidjutsu undo film <revision> --change 0 # undo one change, keeping later edits
vidjutsu layout film circle_corner       # screen and camera with a preset
vidjutsu studio-sound film               # clean every voice (about 1.5 cents a voice minute)
vidjutsu events film --follow            # live change notices
vidjutsu frame film 41.967 42            # stills either side of a cut, as the render draws them
vidjutsu check film                      # gaps, black, silence, loudness and gains
vidjutsu import film descript.fcpxml --files ingested.json  # open a Descript export
vidjutsu render film --captions          # burn in captions (no extra charge)
vidjutsu captions film --format vtt      # the captions as a WebVTT file
vidjutsu bug "Render stuck at 90%" --project film --logs agent.log  # tell the VidJutsu team (free)
```

## Reusable project production

Start from a named setup. Save changes under a new version. A Project Template
can include Style ids and named media pinned by SHA-256. Styles describe the
look. Creative instructions stay with the author. Existing `--template` still
chooses only the Shot List columns.

```sh
vidjutsu project-templates save - <<'JSON'
{
  "name": "Portrait", "version": 1, "canvas": "9:16",
  "tracks": [{"id":"v1","kind":"video"},{"id":"a1","kind":"audio"}],
  "columns": [{"id":"takes","type":"takes","name":"Takes"}],
  "styles": [], "assets": []
}
JSON
vidjutsu init episode --project-template Portrait@1
vidjutsu upload voice.wav --project episode
vidjutsu upload ./title --source browser --entry index.html --project episode
vidjutsu upload ./props --source input --project episode
vidjutsu sources episode
vidjutsu manifest episode
```

Upload a dedicated folder of editable files and dependencies. The CLI skips
hidden entries and refuses symbolic links. Keep credentials outside the folder.
Bundles allow 4,000 files, 512 MiB per file and 2 GiB total. Use `browser`
for a graphics scene and `input` for a reusable bundle of files. Media uploads
are subject to the account's plan.

Run the same command again to resume. A source bundle sends only missing file
contents. For media, the CLI keeps just the upload id, part size and ETags in
`$XDG_STATE_HOME/vidjutsu/uploads` (default `~/.local/state/vidjutsu/uploads`).
It requests fresh links and removes the checkpoint after verification. Use
`--fresh` to ignore a damaged checkpoint. In the SDK, pass an
`UploadCheckpoints` implementation as `{ checkpoints }` to `uploadAsset` for
multipart recovery across processes. The service owns job state.

```ts
const { source } = await client.uploadAsset({
  project: "episode", kind: "browser", name: "Title", entry: "index.html",
  files: [{ path: "index.html", data: htmlBytes }],
});
const request = {
  kind: "graphics" as const, source_version: source.source_version,
  film: { width: 720, height: 1280, fps: 30, scenes: [{ seconds: 4 }] },
};
const job = await client.submitProduction("episode", request);
console.log(job.job_id, await client.productionJobs(["episode", "next-episode"]));
const map = await client.manifest("episode");
console.log(map.timeline.revision, map.takes, map.latest_export);
```

`vidjutsu production submit episode job.json` takes the same request JSON.
Use `production status episode next-episode` after reconnecting. If output
registration is pending, run `production reconcile <job_id>` first. For a confirmed failed
attempt, use `production retry episode job.json --attempt <n>` with the original
inputs and the attempt number on the job. A successful result is reused.
Pick takes in the Shot List and apply cuts through `edit` with `expected_head`.
The Manifest is read-only. A new source version leaves prior takes intact.

### Let another process deliver one file

A signed-in client can issue a short-lived grant for one media file in an
existing project. Specify a maximum size of 1 byte to 512 MiB. Add
`--sha256 <lowercase-hex>` to require a particular file. The default lifetime
is one hour. Set `--ttl-seconds` to a value between 60 and 14400.

```sh
vidjutsu delivery grant episode --name take.mp4 --max-bytes 52428800 \
  --ttl-seconds 900 --out grant.json
```

The command creates a new private file (mode 600). Keep it out of logs,
repositories and source uploads. Send it privately to the recipient. Configure
the trusted gateway separately with `VIDJUTSU_API_URL` if using a custom origin.
The recipient needs only the grant and the media.

```sh
vidjutsu delivery send take.mp4 --grant grant.json
```

For direct handoff over a private pipe, use `--out -` on the issuing command and
`--grant -` on the receiving command. Keep the token out of command arguments.
The sender never reads the account key. Repeating the send with the same grant
and file before expiry resumes interrupted parts or returns the original
receipt. Check its project, filename and media hash before choosing the take.

```ts
import { deliverMedia } from "vidjutsu";

// In the signed-in client
const grant = await client.createDeliveryGrant("episode", {
  name: "take.mp4", max_bytes: 52428800, ttl_seconds: 900,
});

// In the receiving process, after private handoff
const receipt = await deliverMedia(grant, mediaBytes);
console.log(receipt.project, receipt.name, receipt.media);
```

The helper accepts `{ baseUrl, fetch, checkpoints, onProgress }` as an optional
third argument. Use the recipient's trusted HTTPS gateway origin for `baseUrl`.
The grant authorizes only the delivery requests. Storage receives the signed
part URLs without account or grant headers.

## Motion graphics

Write a scene as an HTML page that defines `window.render(t)` (draw time `t`
from `t` alone, no network) and VidJutsu renders it frame by frame on
locked-down boxes, billed by box time ($0.03 per vCPU-minute). A film is a
folder: `film.json` plus one folder per scene.

```text
launch/
  film.json        {"width": 1920, "height": 1080, "fps": 30,
                    "scenes": [{"dir": "title", "seconds": 4}, {"dir": "lower-third", "seconds": 6}]}
  title/index.html
  lower-third/index.html
  lower-third/logo.png
```

```sh
vidjutsu graphics render ./launch --name launch-title   # upload, render, print the video's media id
vidjutsu graphics ws push launch ./launch               # keep scenes in a workspace and edit them like code
vidjutsu graphics ws patch launch title/index.html --find "Hello" --with "Launch day"
vidjutsu graphics render ./launch/film.json --workspace launch
vidjutsu graphics ws pull launch ./launch-copy
```

Files are sent by SHA-256: small text files go inline, the rest by upload link,
and anything already stored is never sent again. The result is a video in your
library; place it on a timeline with `edit` (`add_media`, `insert_clip`).

```ts
const job = await client.renderGraphics(files, { width: 1920, height: 1080, scenes: [{ dir: "title", seconds: 4 }] });
console.log(job.output); // { media: { id, ... }, source: { bundle, film }, ... }
```

## Publishing

Connect TikTok, Instagram and YouTube accounts, then create a post of a
finished render (or a stored video) to go out now, at a time, from a queue, or
saved as a draft. Your plan sets how many accounts you can connect.

For TikTok, pass your chosen audience and interaction settings in
`tiktok-options.json`. Replace `YOUR_TIKTOK_ACCOUNT_ID` with the same ID you
pass to `--accounts`. This example asks for private visibility (`SELF_ONLY`);
use it only if your account offers that setting. Pick the intended audience
explicitly rather than retrying a rejected post as public.

```json
{
  "YOUR_TIKTOK_ACCOUNT_ID": {
    "privacy_level": "SELF_ONLY",
    "allow_comment": false,
    "allow_duet": false,
    "allow_stitch": false
  }
}
```

```sh
vidjutsu connect-account tiktok     # one-time setup: opens no browser; prints a sign-in link
vidjutsu list-connected-accounts    # find your connected TikTok account ID

# Choose one of these for a finished render:
vidjutsu create-post --job "$RENDER_JOB_ID" --accounts "$TIKTOK_ACCOUNT_ID" \
  --content "Day 1 of 30" --publish-now --options tiktok-options.json
vidjutsu create-post --job "$RENDER_JOB_ID" --accounts "$TIKTOK_ACCOUNT_ID" \
  --content "Day 1 of 30" --scheduled-for 2026-12-01T15:00:00Z --options tiktok-options.json
vidjutsu create-post --job "$RENDER_JOB_ID" --accounts "$TIKTOK_ACCOUNT_ID" \
  --content "Day 1 of 30" --queued-from-profile --options tiktok-options.json

vidjutsu get-post "$POST_ID"            # POST_ID is post.id in the command's JSON
vidjutsu list-posts --status scheduled  # what is queued
vidjutsu get-post-metrics "$POST_ID"    # results for each account
vidjutsu update-post "$POST_ID" --scheduled-for 2026-12-02T15:00:00Z
vidjutsu delete-post "$POST_ID"         # a post that has not published; it stays listed as cancelled
```

Give at most one of `--scheduled-for` (an ISO time with a time zone),
`--publish-now`, `--queued-from-profile` (the next free slot of your default
queue, or of `--queue-id`) and `--draft`. With none of them the post is saved
as a draft. Use the same `--key` when retrying the same request to avoid
duplicate posts.

```ts
const { post } = await client.createPost({
  content: "Day 1 of 30",
  media: { job_id: render.job_id },
  accounts: [{
    id: tiktokAccountId,
    platform_options: { privacy_level: "SELF_ONLY", allow_comment: false, allow_duet: false, allow_stitch: false },
  }],
  scheduled_for: "2026-12-01T15:00:00Z", // or publish_now, queued_from_profile, is_draft
});
```

Platform options are flat, per account. With `--options options.json`, use the
shape `{"<connected_account_id>": { ...platform options }}`. YouTube needs a
`title` (up to 100 characters) and an explicit `visibility` (`private`,
`unlisted`, or `public`); `tags` are optional. TikTok takes `privacy_level`,
`allow_comment`, `allow_duet`, `allow_stitch`, `ai_generated` and
`commercial_content`; Instagram takes `ai_generated`. An account can also have
its own `custom_content` in place of the post's `content`.

The CLI sends one request without an approval prompt, prints the API's JSON on
stdout, and describes the returned status on stderr. A post's status is one of
`draft`, `pending_approval`, `scheduled`, `publishing`, `published`, `partial`,
`failed` or `cancelled`. `scheduled` means queued, and `pending_approval`
(from `requires_approval`) means held for review by the signed-in owner in the
web app. `publishing` means dispatch is in progress, not that TikTok (or
another platform) accepted it. Check `get-post` for `published` and each
target's live `url`, or for `partial`, `failed`, or `cancelled` results.
VidJutsu enforces authorization and platform requirements server-side.

### Queues

A queue is a set of weekly slots. A post with `queued_from_profile` takes the
next free one. Your first queue is the default; pass `default` (or no id) to
address it.

```sh
vidjutsu create-queue --name "Weekday mornings" --timezone America/New_York \
  --slot 1@09:00 --slot 2@09:00 --slot 3@09:00   # day 0 (Sunday) to 6, 24-hour time
vidjutsu list-queues
vidjutsu get-next-queue-slot       # a preview: nothing is booked
vidjutsu preview-queue-slots --count 10
```

### Comment automations

Answer comments on a connected account automatically. An automation is one
definition: `name`, `status` (`active` or `paused`), `trigger`, `graph`,
`limits`, and optionally `or_triggers` and `contact_gate`. The objects inside
them keep their camelCase names. On Instagram a run can DM the commenter (a
`dm` node) and reply in public (a `reply` node); TikTok, Threads, LinkedIn and
YouTube have no DMs, so their graphs hold only `delay` and `reply` nodes.
Put the definition in a JSON file:

```json
{
  "name": "Link please",
  "status": "active",
  "trigger": {
    "type": "comment.keyword",
    "filter": { "left": {}, "op": "matches_text", "right": { "keywords": ["link"], "mode": "contains" } },
    "entry": ["dm"]
  },
  "graph": {
    "nodes": [{ "id": "dm", "type": "messages.send", "config": { "via": "trigger", "text": "Here it is: https://example.com" } }],
    "edges": []
  },
  "limits": { "repeat": { "mode": "once" } }
}
```

```sh
vidjutsu create-comment-automation "$ACCOUNT_ID" automation.json
vidjutsu get-comment-automation "$ACCOUNT_ID" "$AUTOMATION_ID"   # shows its version
# update replaces each top-level field you send whole; --if-match refuses a stale save
vidjutsu update-comment-automation "$ACCOUNT_ID" "$AUTOMATION_ID" changes.json --if-match 3
vidjutsu activate-comment-automation "$ACCOUNT_ID" "$AUTOMATION_ID" --rewind --window-hours 48
vidjutsu pause-comment-automation "$ACCOUNT_ID" "$AUTOMATION_ID"
```

`trigger.type` is `comment.keyword`, `comment.live`, `story.reply` or
`story.mention` (the last three on Instagram); `trigger.postId` limits it to one
of your published posts. The easiest way to write a graph is to read an existing
automation and change it. `list-comment-automations` shows every automation on
the account, including ones made outside VidJutsu, without the graph. In code,
`updateCommentAutomation(account, id, { ..., if_match })` and
`activateCommentAutomation(account, id, { rewind: { enabled: true, windowHours: 48 } })`.

### Runs, contacts, DM sequences and broadcasts

Every comment automation keeps a history of what it did: one run per comment it
handled, newest first, each with whether the DM went out and why not.

```sh
vidjutsu list-automation-runs "$ACCOUNT_ID" "$AUTOMATION_ID" --status failed --limit 20
vidjutsu get-automation-run "$ACCOUNT_ID" "$AUTOMATION_ID" "$RUN_ID"          # with its trace
vidjutsu list-automation-run-events "$ACCOUNT_ID" "$AUTOMATION_ID" "$RUN_ID"  # kept 90 days
```

Contacts are the people who commented or wrote to your accounts. Each call sees
only your own.

```sh
vidjutsu list-contacts --search ann --tags vip --subscribed true --limit 50
vidjutsu create-contact contact.json          # {name, email?, tags?, channel?: {connected_account_id, platform, platform_identifier}}
vidjutsu update-contact "$CONTACT_ID" changes.json
vidjutsu create-contact-import contacts.json  # {contacts: [...]} 1 to 1000 at a time; answers a job
vidjutsu get-job "$JOB_ID"                    # status, progress and result of any background job
```

Also `get-contact`, `delete-contact`, `list-contact-channels`, `list-contact-tags`,
the custom fields (`list-contact-fields`, `create-contact-field`,
`update-contact-field`, `delete-contact-field`) and opt-outs
(`list-contact-opt-outs`, `create-contact-opt-out`, `delete-contact-opt-out`).

An Instagram DM sequence messages an enrolled contact over time from one of your
connected accounts. Its steps are `messages.send` steps, each with an `after`
wait (`"0m"`, `"90m"`, `"1d"`):

```json
{
  "connected_account_id": "ca_1",
  "name": "Welcome",
  "status": "draft",
  "steps": [
    { "type": "messages.send", "after": "0m", "message": { "text": "Thanks for the follow" } },
    { "type": "messages.send", "after": "1d", "message": { "text": "Here is the guide: https://example.com" } }
  ],
  "limits": { "stopOn": ["reply", "unsubscribe"] }
}
```

```sh
vidjutsu create-sequence sequence.json
vidjutsu activate-sequence "$SEQUENCE_ID"
echo '{"contact_ids": ["c1", "c2"]}' | vidjutsu create-sequence-enrollment "$SEQUENCE_ID" -
vidjutsu list-sequence-runs "$SEQUENCE_ID" --status live   # one run per enrolled contact
vidjutsu delete-sequence-enrollment "$SEQUENCE_ID" "$CONTACT_ID"
```

An Instagram broadcast sends one DM to many of your contacts. It is a draft until
you schedule or send it. **`send-broadcast` messages every recipient right away and
cannot be taken back: check the recipients and the message first, and confirm with
the person.**

```sh
vidjutsu create-broadcast broadcast.json    # {connected_account_id, name, message: {text}, recipients?: {contact_ids}}
vidjutsu add-broadcast-recipients "$BROADCAST_ID" contact-ids.json
echo '{"scheduled_at": "2026-12-24T09:00:00Z"}' | vidjutsu schedule-broadcast "$BROADCAST_ID" -
vidjutsu cancel-broadcast "$BROADCAST_ID"   # a scheduled or sending broadcast
vidjutsu send-broadcast "$BROADCAST_ID"     # now; answers a job: read it with get-job
vidjutsu list-broadcast-recipients "$BROADCAST_ID" --status failed
```

`create-broadcast` also takes `send: true` (sends in the same call) or
`scheduled_at`. `create-broadcast-recipient-import` adds up to 5000 contacts in
the background.

### Workflows, event automations, scheduled automations and templates

These are written by agents through the API or MCP; the VidJutsu web app only
shows them (the list, a read-only view and the runs, with activate, pause and
delete). The SDK and CLI cover the same operations, so a script or an agent can
create and edit them:

- A **workflow** is a graph of steps that runs on one connected account when its
  trigger fires (an inbound message, an API call, a comment, a story mention, a
  lead and the like). `create-workflow`, `get-workflow`, `update-workflow`
  (`--if-match` refuses a stale save), `activate-workflow`, `pause-workflow`,
  `delete-workflow`, `list-workflow-versions`, `get-workflow-version` and
  `restore-workflow-version`.
- An **event automation** runs when something happens on your accounts (a post
  fails, an account disconnects, a message arrives) and notifies, messages the
  person, or starts a workflow or a sequence. `create-event-automation` and the
  same verbs, plus `preview-event-automation`.
- A **scheduled automation** checks the recent posts of your accounts on a schedule
  (`every`: `15m` to `1d`) and notifies about the ones that match its filter.
  `create-scheduled-automation` and the same verbs, plus
  `preview-scheduled-automation`.

Each kind has `list-<kind>s`, `get-<kind>`, `create-<kind>`, `update-<kind>`,
`delete-<kind>`, `activate-<kind>`, `pause-<kind>`, `list-<kind>-runs`,
`get-<kind>-run`, `list-<kind>-run-events`, `create-<kind>-dry-run` (try it on an
example: nothing is sent or changed) and `get-<kind>-dry-run-sample`, where
`<kind>` is `workflow`, `event-automation` or `scheduled-automation`. Update takes
only the top-level fields to change; each one replaces that field whole.

Templates are ready-made automations: `list-automation-templates`,
`get-automation-template` (shows the inputs to fill in) and
`install-automation-template` (`{inputs?, targets?, status?}`; installed paused
unless you say `active`).

```ts
const { items } = await client.listAutomationTemplates();
await client.installAutomationTemplate(items[0].id, { inputs: { connected_account_id: "ca_1" } });
const { sample } = await client.getEventAutomationDryRunSample("ea_1"); // an example to start from
const dry = await client.createEventAutomationDryRun("ea_1", sample);   // nothing is sent or changed
const job = await client.getJob("job_1");
```

## Tags

Label projects with `key: value` tags (a project has one value per key; keys are
lowercase letters, digits, `_`, `.` or `-`) and find them again by tag.

```sh
vidjutsu init film --tag client=acme --tag series=evergreen
vidjutsu tags set film status=review            # adds or changes; other tags stay
vidjutsu tags set film client=acme --replace    # these become the whole set
vidjutsu tags rm film status
vidjutsu tags list [--key client] [--prefix ac]  # the tags in use and how many projects have each
vidjutsu projects --tag client=acme --tag client=globex --tag series=*
vidjutsu projects --search evergreen
```

Filters match every key, and any of the values given for one key. Values match
ignoring case; `*` means any value and `ac*` a value starting with `ac`.

```ts
await client.init("film", { tags: { client: "acme" } });
await client.setProjectTags("film", { status: "review", draft: null }); // null removes a tag
await client.setProjectTags("film", { client: "acme" }, { replace: true });
const { tags } = await client.listTags({ key: "client" });
const page = await client.listProjects({
  tags: { client: ["acme", "globex"], series: "*" },
  search: "evergreen",
});
```

## Agents (MCP)

Point any MCP client at `https://api.vidjutsu.ai/mcp`. It signs in with OAuth,
or send `Authorization: Bearer <api key>`. The tools have the same names as the
REST operations, and the SDK has one method for each:

| Area | Tools |
| --- | --- |
| Project production | `register_source`, `production_sources`, `attach_media`, `submit_production`, `production_jobs`, `reconcile_production`, `project_manifest`, `project_templates`, `save_project_template` |
| Media | `ingest`, `create_upload`, `resume_upload`, `complete_upload`, `abort_upload`, `media_url`, `make_preview`, `media_preview`, `make_transcript`, `media_transcript` |
| Projects | `list_projects`, `init`, `set_project_tags`, `list_tags`, `import_timeline`, `show`, `head`, `edit`, `level`, `timeline_words`, `files`, `search_words` |
| History | `history`, `undo`, `restore` |
| Shot list | `shot_list`, `get_shot`, `shot_list_edit`, `shot_list_import`, `templates`, `save_template`, `delete_template` |
| Layouts | `layouts`, `save_layout`, `delete_layout`, `apply_layout` |
| Sound | `studio_sound` |
| Look and check | `frame`, `check` |
| Motion graphics | `graphics_files`, `make_graphics`, `graphics_status`, `cancel_graphics`, `graphics_source`, `graphics_list`, `graphics_read`, `graphics_write` |
| Working together | `events`, `set_presence`, `working_on`, `comments`, `add_comment`, `resolve_comment`, `delete_comment` |
| Renders | `render`, `render_status`, `cancel_render`, `captions` |
| Publishing | `connect_account`, `list_connected_accounts`, `disconnect_account`, `create_post`, `list_posts`, `get_post`, `update_post`, `delete_post`, `get_post_metrics` |
| Queues | `create_queue`, `list_queues`, `get_queue`, `update_queue`, `delete_queue`, `get_next_queue_slot`, `preview_queue_slots` |
| Account metrics and engagement | `get_account_metrics`, `get_account_insights`, `list_conversations`, `list_messages`, `send_message`, `list_posts_with_comments`, `list_comments`, `reply_to_comment` |
| Comment automations | `create_comment_automation`, `list_comment_automations`, `get_comment_automation`, `update_comment_automation`, `activate_comment_automation`, `pause_comment_automation`, `delete_comment_automation` |
| Automation runs | `list_automation_runs`, `get_automation_run`, `list_automation_run_events` |
| Contacts | `list_contacts`, `create_contact`, `get_contact`, `update_contact`, `delete_contact`, `list_contact_channels`, `list_contact_tags`, `list_contact_fields`, `create_contact_field`, `update_contact_field`, `delete_contact_field`, `create_contact_import`, `get_contact_job`, `list_contact_opt_outs`, `create_contact_opt_out`, `delete_contact_opt_out` |
| DM sequences | `list_sequences`, `create_sequence`, `get_sequence`, `update_sequence`, `delete_sequence`, `activate_sequence`, `pause_sequence`, `list_sequence_runs`, `get_sequence_run`, `list_sequence_run_events`, `create_sequence_enrollment`, `delete_sequence_enrollment` |
| Broadcasts | `list_broadcasts`, `create_broadcast`, `get_broadcast`, `update_broadcast`, `delete_broadcast`, `schedule_broadcast`, `send_broadcast`, `cancel_broadcast`, `list_broadcast_recipients`, `add_broadcast_recipients`, `create_broadcast_recipient_import`, `get_job` |
| Workflows | `list_workflows`, `create_workflow`, `get_workflow`, `update_workflow`, `delete_workflow`, `activate_workflow`, `pause_workflow`, `list_workflow_runs`, `get_workflow_run`, `list_workflow_run_events`, `create_workflow_dry_run`, `get_workflow_dry_run_sample`, `list_workflow_versions`, `get_workflow_version`, `restore_workflow_version` |
| Event automations | `list_event_automations`, `create_event_automation`, `get_event_automation`, `update_event_automation`, `delete_event_automation`, `activate_event_automation`, `pause_event_automation`, `list_event_automation_runs`, `get_event_automation_run`, `list_event_automation_run_events`, `create_event_automation_dry_run`, `get_event_automation_dry_run_sample`, `preview_event_automation` |
| Scheduled automations | `list_scheduled_automations`, `create_scheduled_automation`, `get_scheduled_automation`, `update_scheduled_automation`, `delete_scheduled_automation`, `activate_scheduled_automation`, `pause_scheduled_automation`, `list_scheduled_automation_runs`, `get_scheduled_automation_run`, `list_scheduled_automation_run_events`, `create_scheduled_automation_dry_run`, `get_scheduled_automation_dry_run_sample`, `preview_scheduled_automation` |
| Automation templates | `list_automation_templates`, `get_automation_template`, `install_automation_template` |
| Bug reports | `report_bug` (only the VidJutsu team can read reports) |

| Account | `account`, `create_account`, `usage`, `wallet`, `entitlements`, `create_key`, `list_keys`, `revoke_key`, `billing_checkout`, `billing_top_up`, `billing_auto_top_up`, `billing_portal` |

## SDK

```ts
import { VidJutsu } from "vidjutsu";

const client = new VidJutsu({ apiKey: process.env.VIDJUTSU_API_KEY });
const take = await client.upload("take1.mp4", bytes);
await client.init("film");
const job = await client.render("film");
const done = await client.waitForRender(job.job_id);
console.log(done.output);
```

The API is versioned by date, like Stripe: every request carries
`VidJutsu-Version: <YYYY-MM-DD>`. The SDK sends the version it was built
against (`API_VERSION`); pass `apiVersion` to pin another.

`client.stream(project)` is the project's live stream (Server-Sent Events): an
async iterator of `{event, id?, data}` that reconnects on its own and resumes
from the last notice it saw.

```ts
for await (const { event, data } of client.stream("film")) {
  if (event === "revision") console.log("new revision by", data);
}
```

Errors are `VidJutsuError` with the API's `code` and `message`. A 402 also
carries `fixUrl`, the link that fixes it (sign-up, top-up or plan upgrade).

### Account metrics and engagement

Get the account ID from `listConnectedAccounts()`. Use a key with `social_read`
for account metrics, comments, and messages, and `social_reply` only when you
need to send replies. These scopes must be granted explicitly; an existing
editing or publishing key does not gain them on upgrade. To create a scoped
key from a credential allowed to manage keys, call
`createKey("Reporting", { scopes: ["social_read"] })`.

```ts
const metrics = await client.getAccountMetrics(accountId, { from_date: "2026-11-01", granularity: "week" });
const posts = await client.listPostsWithComments(accountId, { limit: 10 });
const firstPost = posts.items[0];
if (firstPost) {
  const comments = await client.listComments(accountId, firstPost.id);
  console.log(metrics, comments.items);
}
```

For eligible Instagram and TikTok accounts, use `listConversations` and
`listMessages` to read existing conversations; YouTube has no DMs. Pass
`next_cursor` as `cursor` with the same limit. Use IDs from their own
account and list. Send replies with `sendMessage` or `replyToComment`,
reusing the same `idempotency_key` if retrying the same reply within 24 hours.
If `listConnectedAccounts()` marks an account as `reconnectable`, open the link
from `reconnectAccount(accountId)` to reconnect it without changing its ID.

## Release

Bump `package.json` and `src/cli/version.ts` together and merge: merging is
the approval. CI checks that the production API already serves every route
the SDK calls (`scripts/check-api.ts`, waiting while a gateway release is
under way), builds the standalone binaries, publishes release `v<version>` on
the [releases page](https://github.com/tfcbot/vidjutsu-sdk/releases), and then
publishes the package to npm (trusted publishing).
