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
| Media | `ingest`, `create_upload`, `complete_upload`, `abort_upload`, `media_url`, `make_preview`, `media_preview`, `make_transcript`, `media_transcript` |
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
