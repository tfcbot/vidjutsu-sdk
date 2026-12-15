import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { preflightAsset, sha256Hex, VidJutsu, type SourceAsset, type ProjectTemplate, type ProductionRequest } from "../src/index";
import { sourceFiles, templateRef } from "../src/cli/production";

const bytes = (s: string) => new TextEncoder().encode(s);
const json = (value: unknown, status = 200) => Response.json(value, { status });

function localApi(answer: (path: string, method: string, body: any) => Response) {
  return new VidJutsu({
    baseUrl: "https://api.test",
    apiKey: "test-key",
    fetch: (async (url: string, { method, body, headers, credentials, redirect }: RequestInit) => {
      if (method === "PUT") {
        expect(headers).toBeUndefined();
        expect(credentials).toBe("omit");
        expect(redirect).toBe("error");
        return answer(url, method, body);
      }
      return answer(url.slice("https://api.test".length), method!, body ? JSON.parse(String(body)) : undefined);
    }) as typeof fetch,
  });
}

describe("resumable media upload", () => {
  test("fresh CLI processes resume after a failed part and a lost completion, then attach without duplicate bytes", async () => {
    const root = mkdtempSync(join(tmpdir(), "vj-resume-"));
    const file = join(root, "take.mov");
    writeFileSync(file, "abcdef");
    const hash = await sha256Hex(bytes("abcdef"));
    const parts: string[] = [];
    const calls: string[] = [];
    let complete = false;
    let failure = true;
    const server = Bun.serve({
      hostname: "127.0.0.1", port: 0,
      async fetch(req) {
        const { pathname, origin } = new URL(req.url);
        calls.push(pathname);
        if (req.method === "PUT") {
          if (req.headers.has("authorization")) return json({}, 403);
          parts.push(await req.text());
          if (failure && pathname === "/p2") {
            failure = false;
            return json({}, 503);
          }
          return new Response(null, { headers: { etag: `"e${pathname.at(-1)}"` } });
        }
        const body = await req.json() as any;
        if (pathname === "/uploads" || pathname === "/uploads/up_1/resume") {
          if (body.sha256 !== hash || body.name !== "take.mov" || body.bytes !== 6) return json({}, 400);
          return json({
            upload_id: "up_1", part_size: 3, already_stored: complete,
            parts: complete ? [] : [1, 2].map(number => ({ number, url: `${origin}/p${number}?signed=secret` })),
          });
        }
        if (pathname === "/uploads/up_1/complete") {
          const expected = complete ? [] : [{ number: 1, etag: '"e1"' }, { number: 2, etag: '"e2"' }];
          if (JSON.stringify(body.parts) !== JSON.stringify(expected) || body.project !== "film") return json({}, 400);
          if (!complete) {
            complete = true;
            return json({ message: "lost completion response" }, 503);
          }
          return json({ media: { id: "take", asset_hash: hash }, audio: null });
        }
        if (pathname === "/projects/film/media") return json({ project: "film", reused: false, ...body });
        return json({}, 404);
      },
    });
    const run = async () => {
      const p = Bun.spawn(["bun", "run", join(import.meta.dir, "../src/cli/index.ts"), "upload", file, "--project", "film"], {
        env: { ...process.env, VIDJUTSU_API_URL: server.url.href, VIDJUTSU_API_KEY: "test-key", XDG_STATE_HOME: root },
        stdout: "pipe", stderr: "pipe",
      });
      return { status: await p.exited, output: await new Response(p.stdout).text(), error: await new Response(p.stderr).text() };
    };
    try {
      expect((await run()).error).toContain("part 2 was refused");
      const dir = join(root, "vidjutsu", "uploads");
      const checkpoint = join(dir, readdirSync(dir)[0]!);
      expect(statSync(checkpoint).mode & 0o777).toBe(0o600);
      expect(JSON.parse(readFileSync(checkpoint, "utf8"))).toEqual({
        upload_id: "up_1", part_size: 3, parts: [{ number: 1, etag: '"e1"' }],
      });
      expect((await run()).error).toContain("lost completion response");
      const result = await run();
      expect(result.status).toBe(0);
      expect(JSON.parse(result.output).attachment).toEqual({ name: "take.mov", media: hash, project: "film", reused: false });
      expect(readdirSync(dir)).toEqual([]);
      expect(calls).toEqual(["/uploads", "/p1", "/p2", "/uploads/up_1/resume", "/p2", "/uploads/up_1/complete",
        "/uploads/up_1/resume", "/uploads/up_1/complete", "/projects/film/media"]);
      expect(parts).toEqual(["abc", "def", "def"]);
    } finally {
      server.stop(true);
    }
  });

  test("a confirmed expiration starts a fresh upload, while access errors stop before a new reservation", async () => {
    const data = bytes("test");
    const asset = { kind: "media" as const, name: "file.wav", data };
    const sha256 = await sha256Hex(data);
    const checkpoints = {
      async load() { return { upload_id: "up_old", part_size: 4, parts: [{ number: 1, etag: "old" }] }; },
      async save() {}, async clear() {},
    };
    let expired = false;
    let started = 0;
    const api = localApi((path, method, body) => {
      if (path === "/uploads/up_old/resume") {
        return expired ? json({ message: "this upload expired; begin a new upload" }, 400) : json({ message: "denied" }, 403);
      }
      if (path === "/uploads") {
        started++;
        return json({ upload_id: "up_new", already_stored: true, part_size: 4, parts: [] });
      }
      expect(path).toBe("/uploads/up_new/complete");
      expect(body.parts).toEqual([]);
      return json({ media: { id: "file", asset_hash: sha256 }, audio: null });
    });
    await expect(api.uploadAsset(asset, { checkpoints })).rejects.toThrow("denied");
    expect(started).toBe(0);
    expired = true;
    expect((await api.uploadAsset(asset, { checkpoints })).upload_id).toBe("up_new");
    expect(started).toBe(1);
  });

  test("changed project or changed bytes never share part receipts", async () => {
    const ids = new Set<string>();
    const checkpoints = {
      async load(key: string) { ids.add(key); return undefined; },
      async save() {}, async clear() {},
    };
    const api = localApi(path => {
      if (path === "/uploads") return json({ upload_id: "up", part_size: 4, already_stored: true, parts: [] });
      if (path === "/uploads/up/complete") return json({ media: { id: "x", asset_hash: "a".repeat(64) } });
      throw new Error("unverified media must never be attached");
    });
    for (const [project, data] of [["film", "a"], ["another", "a"], ["film", "b"]]) {
      await expect(api.uploadAsset({ kind: "media", name: "x", project, data: bytes(data) }, { checkpoints })).rejects.toThrow("SHA-256");
    }
    expect(ids.size).toBe(3);
  });
});

describe("source bundles", () => {
  test("preflight rejects unsafe paths, missing dependencies and oversize inputs before reading bytes", () => {
    const input = (path: string, byteLength = 1) => ({
      path, data: { byteLength, sha256: async () => "", read: async () => bytes("") },
    });
    const asset: SourceAsset = { name: "Example", project: "film", kind: "input", files: [] };
    for (const path of ["../x", "/x", ".env", "x//y", "x\\y", "x\n"]) {
      expect(() => preflightAsset({ ...asset, files: [input(path)] })).toThrow("Unsafe");
    }
    expect(() => preflightAsset({ ...asset, files: [input("x"), input("x/y")] })).toThrow("conflicting");
    expect(() => preflightAsset({ ...asset, files: [input("x"), input("x")] })).toThrow("Duplicate");
    expect(() => preflightAsset({ ...asset, files: [input("x")], entry: "missing" })).toThrow("missing");
    expect(() => preflightAsset({ ...asset, files: [input("x")], kind: "legacy" } as unknown as SourceAsset)).toThrow("browser or input");
    const max = 512 * 1024 ** 2;
    expect(() => preflightAsset({ ...asset, files: [input("x", max + 1)] })).toThrow("512 MiB");
    const full = ["a", "b", "c", "d"].map(path => input(path, max));
    preflightAsset({ ...asset, files: full });
    expect(() => preflightAsset({ ...asset, files: [...full, input("e")] })).toThrow("2 GiB");
    const root = mkdtempSync(join(tmpdir(), "vj-files-"));
    mkdirSync(join(root, "bundle"));
    writeFileSync(join(root, "bundle", ".env"), "hidden");
    expect(sourceFiles(join(root, "bundle"))).toEqual([]);
    symlinkSync(join(root, "bundle", ".env"), join(root, "bundle", "input"));
    expect(() => sourceFiles(join(root, "bundle"))).toThrow("regular file");
  });

  test("legacy source kinds remain readable without enabling new registrations or job kinds", async () => {
    const calls: string[] = [];
    const api = localApi(path => {
      calls.push(path);
      return json({ sources: [{ name: "Original", kind: "legacy", source_version: "gb_a" }] });
    });
    const [old] = (await api.sources("film")).sources;
    expect(old.kind).toBe("legacy");
    expect((await api.manifest("film")).sources[0].kind).toBe("legacy");
    expect(() => api.registerSource("film", { ...old, kind: old.kind as SourceAsset["kind"] })).toThrow("browser or input");
    expect(() => api.submitProduction("film", { kind: old.kind } as ProductionRequest)).toThrow("Only graphics");
    expect(calls).toEqual(["/projects/film/sources", "/projects/film/manifest"]);
  });

  test("two projects pin the same source bytes, keeping dependencies and sending only missing files", async () => {
    const stored = new Map<string, string>();
    const puts: string[] = [];
    let owner = "film";
    const api = localApi((path, method, body) => {
      if (path === "/graphics/files") {
        expect(body.files.length).toBe(2);
        expect(body.files.every((f: any) => f.text === undefined)).toBe(true);
        const missing = body.files.filter((f: any) => !stored.has(f.sha256))
          .map((f: any) => ({ ...f, paths: [f.path], put_url: "https://storage.test/" + f.sha256 }));
        return json({ bundle: "gb_a", bytes: 6, files: 2, missing });
      }
      if (method === "PUT") {
        puts.push(new TextDecoder().decode(body));
        stored.set(path.split("/").pop()!, puts.at(-1)!);
        return new Response(null);
      }
      expect(path).toBe(`/projects/${owner}/sources`);
      return json({ project: owner, source: { ...body, source_version: "gb_a", files: 2, bytes: 6 }, reused: false });
    });
    const dir = mkdtempSync(join(tmpdir(), "vj-source-"));
    writeFileSync(join(dir, "index.html"), "html");
    writeFileSync(join(dir, "rig.bin"), "ab");
    for (owner of ["film", "another"]) {
      const result = await api.uploadAsset({ kind: "browser", project: owner, files: sourceFiles(dir), name: "Title", entry: "index.html" });
      expect(result.source.source_version).toBe("gb_a");
    }
    expect(puts).toEqual(["html", "ab"]);
  });
});

test("project templates, manifest, queue and retry use versioned inputs and existing project and job routes", async () => {
  const requests: unknown[] = [];
  const api = localApi((path, method, body) => {
    requests.push([method, path, body]);
    return json({});
  });
  const template: ProjectTemplate = { name: "Launch", version: 3, canvas: "9:16", tracks: [{ id: "v1", kind: "video" }], columns: [] };
  const job: ProductionRequest = { kind: "graphics", source_version: "gb_a", film: { width: 360, height: 640, scenes: [{ seconds: 1 }] } };
  await api.saveProjectTemplate(template);
  await api.projectTemplates();
  await api.init("film", { project_template: templateRef("Launch@3") });
  expect(() => templateRef("Launch@0")).toThrow();
  expect(() => api.init("film", { template: "blank", project_template: templateRef("Launch@3") })).toThrow();
  await api.manifest("film");
  await api.sources("film");
  await api.submitProduction("film", job);
  await api.productionJobs(["film", "another", "film"]);
  await api.reconcileJob("a/b");
  await api.submitProduction("film", { ...job, retry_attempt: 2 });
  expect(requests).toEqual([
    ["POST", "/project-templates", template],
    ["GET", "/project-templates", undefined],
    ["POST", "/projects", { project: "film", project_template: { name: "Launch", version: 3 } }],
    ["GET", "/projects/film/manifest", undefined],
    ["GET", "/projects/film/sources", undefined],
    ["POST", "/projects/film/production", job],
    ["GET", "/production/jobs?projects=film%2Canother", undefined],
    ["POST", "/jobs/a%2Fb/reconcile", undefined],
    ["POST", "/projects/film/production", { ...job, retry_attempt: 2 }],
  ]);
});
