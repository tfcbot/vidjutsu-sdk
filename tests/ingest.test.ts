import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkSources, ingestAll } from "../src/cli/ingest";
import { VidJutsu } from "../src/client";

type Call = { url: string; method: string; body?: unknown };
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });

describe("ingest many files in one step", () => {
  test("files are uploaded, links fetched, and every row keeps its order", async () => {
    const calls: Call[] = [];
    const fetcher = (async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? "GET";
      calls.push({ url, method, body: init.body });
      const path = url.replace("https://api.test", "");
      if (method === "POST" && path === "/uploads") {
        const { name } = JSON.parse(init.body as string);
        if (name === "broken.mov") return json({ code: "invalid", message: "not media" }, 400);
        return json({ upload_id: `up-${name}`, already_stored: false, part_size: 4, parts: [{ number: 1, url: `https://r2.test/${name}` }] });
      }
      if (method === "PUT") return new Response(null, { status: 200, headers: { etag: '"e1"' } });
      if (method === "POST" && path.endsWith("/complete")) {
        const id = path.split("/")[2].replace("up-", "").replace(/\..*/, "");
        return json({ media: { id, asset_hash: `h-${id}`, kind: "video" }, audio: { id: `${id}-audio`, kind: "audio" } });
      }
      if (method === "POST" && path === "/media") {
        return json({ media: { id: "music", asset_hash: "h-music", kind: "audio" }, audio: null });
      }
      return json({ code: "not_found", message: path }, 404);
    }) as unknown as typeof fetch;
    const api = new VidJutsu({ apiKey: "k", baseUrl: "https://api.test", fetch: fetcher });
    const lines: string[] = [];
    const rows = await ingestAll(api, ["/x/take1.mp4", "https://cdn.test/music.mp3", "/x/broken.mov"], {
      project: "ep",
      read: () => new TextEncoder().encode("abc"),
      say: (line) => lines.push(line),
      concurrency: 2,
    });
    expect(rows.map((r) => [r.source, r.ok, r.ok ? r.media_id : r.error])).toEqual([
      ["/x/take1.mp4", true, "take1"],
      ["https://cdn.test/music.mp3", true, "music"],
      ["/x/broken.mov", false, "not media"],
    ]);
    expect(rows[0].ok && rows[0].audio_id).toBe("take1-audio");
    expect(rows[1].ok && rows[1].audio_id).toBeNull();
    // The file went to storage, not through the API, and the project rode along.
    expect(calls.some((c) => c.method === "PUT" && c.url === "https://r2.test/take1.mp4")).toBe(true);
    const complete = calls.find((c) => c.url.endsWith("/uploads/up-take1.mp4/complete"));
    expect(JSON.parse(complete?.body as string).project).toBe("ep");
    expect(lines).toContain("/x/take1.mp4: media take1 (sound take1-audio)");
  });

  test("missing files and folders are refused before anything is sent", () => {
    const dir = mkdtempSync(join(tmpdir(), "vj-ingest-"));
    const file = join(dir, "a.mp4");
    writeFileSync(file, "x");
    expect(checkSources([file, "https://cdn.test/b.mp4"])).toBeNull();
    expect(checkSources([])).toContain("at least one");
    expect(checkSources([dir])).toContain("not a file");
    expect(checkSources([join(dir, "nope.mp4")])).toContain("does not exist");
  });
});
