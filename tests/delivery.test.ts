import { describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deliverMedia, sha256Hex, VidJutsu, type DeliveryGrant, type UploadCheckpoint } from "../src/index";

const baseUrl = "https://api.test";
const data = new TextEncoder().encode("abcdef");
const hash = await sha256Hex(data);
const grant: DeliveryGrant = {
  grant_id: "dg_" + "a".repeat(32), token: "vjd_" + "b".repeat(64),
  project: "film", name: "take.mov", max_bytes: data.length, expires_at: Math.floor(Date.now() / 1000) + 600,
};
const receipt = { grant_id: grant.grant_id, project: "film", name: grant.name, media: hash, bytes: data.length };
const upload_id = "up_" + "1".repeat(32);
const plan = { project: grant.project, name: grant.name, upload_id, already_stored: true, part_size: 3, parts: [] };
const endpoint = baseUrl + "/deliveries/" + grant.grant_id;
const reply = (body: unknown) => (async () => Response.json(body)) as typeof fetch;

describe("single-file delivery grants", () => {
  test("mint validates the project, filename, limits, lifetime and optional digest, then confirms the exact scope", async () => {
    const request = { name: grant.name, max_bytes: data.length, ttl_seconds: 600, sha256: hash };
    const calls: unknown[] = [];
    const api = new VidJutsu({ baseUrl, apiKey: "account-key", fetch: (async (url: string, init: RequestInit) => {
      calls.push([url, init.method, new Headers(init.headers).get("authorization"), init.redirect, init.credentials, JSON.parse(String(init.body))]);
      return Response.json({ ...grant, extra: "ignore untrusted fields" });
    }) as typeof fetch });
    for (const invalid of [
      { name: "../file" }, { name: "a".repeat(121) }, { max_bytes: 0 }, { max_bytes: 512 * 1024 ** 2 + 1 },
      { ttl_seconds: 59 }, { ttl_seconds: 14401 }, { ttl_seconds: 120.5 }, { sha256: "x" },
    ]) await expect(api.createDeliveryGrant("film", { ...request, ...invalid })).rejects.toThrow();
    await expect(api.createDeliveryGrant("bad/project", request)).rejects.toThrow();
    expect(calls).toEqual([]);
    expect(await api.createDeliveryGrant("film", request)).toEqual(grant);
    expect(calls).toEqual([[baseUrl + "/projects/film/delivery-grants", "POST", "Bearer account-key", "error", "omit", request]]);
    await expect(api.createDeliveryGrant("other", request)).rejects.toThrow("does not match");
    await expect(api.createDeliveryGrant("film", { ...request, max_bytes: 3 })).rejects.toThrow("does not match");
  });

  test("interrupted transfer reuses ETags and lost completion recovers the receipt without a second submission", async () => {
    const traces: unknown[] = [];
    const messages: string[] = [];
    const states = new Map<string, UploadCheckpoint>();
    const checkpoints = {
      async load(key: string) { return states.get(key); },
      async save(key: string, state: UploadCheckpoint) { states.set(key, state); },
      async clear(key: string) { states.delete(key); },
    };
    let committed = false;
    let refuse = true;
    const parts = [1, 2].map(number => ({ number, url: "https://storage.test/" + number + "?sig=private" }));
    const fetch = (async (url: string, init: RequestInit) => {
      const auth = new Headers(init.headers).get("authorization");
      const { method, credentials, redirect } = init;
      if (method === "PUT") {
        traces.push([method, url, auth, credentials, redirect, new TextDecoder().decode(init.body as Uint8Array)]);
        if (url === parts[1].url && refuse) {
          refuse = false;
          throw new Error(url);
        }
        return new Response(null, { headers: { etag: url === parts[0].url ? "first" : "second" } });
      }
      traces.push([method, url, auth, credentials, redirect, JSON.parse(String(init.body))]);
      if (url === endpoint + "/begin") return Response.json(committed ? { receipt: { ...receipt, token: grant.token } } :
        { ...plan, already_stored: false, parts });
      committed = true;
      throw new Error(grant.token);
    }) as typeof globalThis.fetch;
    const send = () => deliverMedia({ ...grant, baseUrl: "https://wrong.test" } as DeliveryGrant, data, {
      baseUrl, fetch, checkpoints, onProgress: m => messages.push(m),
    });
    await expect(send()).rejects.toThrow(/^part 2 failed in transit$/);
    expect([...states.values()]).toEqual([{ upload_id, part_size: 3, parts: [{ number: 1, etag: "first" }] }]);
    await expect(send()).rejects.toThrow(/^Delivery request failed in transit$/);
    const stored = JSON.stringify([[...states], messages]);
    expect(stored).not.toContain(grant.token);
    expect(stored).not.toContain("sig=");
    expect(await send()).toEqual(receipt);
    expect(states.size).toBe(0);
    const begin = ["POST", endpoint + "/begin", "Bearer " + grant.token, "omit", "error", { sha256: hash, bytes: 6 }];
    const put = (i: number) => ["PUT", parts[i].url, null, "omit", "error", i ? "def" : "abc"];
    expect(traces).toEqual([begin, put(0), put(1), begin, put(1),
      ["POST", endpoint + "/complete", "Bearer " + grant.token, "omit", "error",
        { sha256: hash, bytes: 6, parts: [{ number: 1, etag: "first" }, { number: 2, etag: "second" }] }], begin]);
  });

  test("missing or mismatched project and filename stop before PUT or completion, including stored bytes", async () => {
    const pending = { ...plan, already_stored: false, part_size: 6, parts: [{ number: 1, url: "https://storage.test/file" }] };
    for (const state of [pending, plan]) {
      for (const difference of [{ project: "other" }, { name: "other.mov" }, { project: undefined }, { name: undefined }]) {
        const calls: string[] = [];
        const fetch = (async (url: string) => {
          calls.push(url);
          return Response.json({ ...state, ...difference });
        }) as typeof globalThis.fetch;
        await expect(deliverMedia(grant, data, { baseUrl, fetch })).rejects.toThrow("plan does not match the grant");
        expect(calls).toEqual([endpoint + "/begin"]);
      }
    }
  });

  test("deduplicated bytes need completion and matching receipt fields", async () => {
    const calls: unknown[] = [];
    const fetch = (async (url: string, init: RequestInit) => {
      calls.push([url, JSON.parse(String(init.body))]);
      return Response.json(url.endsWith("/begin") ? plan : { receipt });
    }) as typeof globalThis.fetch;
    expect(await deliverMedia(grant, data, { baseUrl, fetch })).toEqual(receipt);
    expect(calls).toEqual([
      [endpoint + "/begin", { sha256: hash, bytes: 6 }],
      [endpoint + "/complete", { sha256: hash, bytes: 6, parts: [] }],
    ]);
    for (const difference of [
      { project: "other" }, { grant_id: "other" }, { name: "other" }, { bytes: 5 }, { media: "f".repeat(64) },
    ]) await expect(deliverMedia(grant, data, { baseUrl, fetch: reply({ receipt: { ...receipt, ...difference } }) }))
      .rejects.toThrow("receipt does not match");
  });

  test("invalid grants, oversized media and untrusted origins fail locally, redirects and hostile error messages stay private", async () => {
    let count = 0;
    const refused = (async () => {
      count++;
      return Response.json({ message: grant.token, top_up_url: "https://signed.test" }, { status: 403 });
    }) as typeof fetch;
    for (const invalid of [{ grant_id: "../a" }, { token: "bad" }, { expires_at: 1 }, { max_bytes: 5 }]) {
      await expect(deliverMedia({ ...grant, ...invalid }, data, { baseUrl, fetch: refused })).rejects.toThrow();
    }
    for (const origin of ["http://api.test", "https://a@api.test", "https://api.test/path", "https://api.test?key=test"]) {
      await expect(deliverMedia(grant, data, { baseUrl: origin, fetch: refused })).rejects.toThrow("HTTPS gateway");
    }
    expect(count).toBe(0);
    await expect(deliverMedia(grant, data, { baseUrl, fetch: refused })).rejects.toThrow(/^Delivery request refused$/);
    expect(count).toBe(1);
    const redirect = (async () => Response.redirect("https://wrong.test", 307)) as typeof fetch;
    await expect(deliverMedia(grant, data, { baseUrl, fetch: redirect })).rejects.toThrow(/^Delivery request refused$/);
    const invalid = { ...plan, already_stored: false, part_size: 6, parts: [{ number: 1, url: "http://storage.test/" }] };
    await expect(deliverMedia(grant, data, { baseUrl, fetch: reply(invalid) })).rejects.toThrow("Invalid delivery plan");
  });
});

test("CLI grant files are private, pipes work, and send never needs a saved or environment key", async () => {
  const root = mkdtempSync(join(tmpdir(), "vj-grant-"));
  const script = join(root, "transport.js");
  const file = join(root, "take.mov");
  const secret = join(root, "grant.json");
  writeFileSync(file, data);
  // The child has no network transport. Fail closed on every route except mint and receipt recovery.
  writeFileSync(script, `
    const grant = ${JSON.stringify(grant)};
    const receipt = ${JSON.stringify(receipt)};
    globalThis.fetch = async (url, init) => {
      const auth = new Headers(init.headers).get("authorization");
      if (url === "https://api.test/projects/film/delivery-grants" && auth === "Bearer mint-only") return Response.json(grant);
      if (url === "https://api.test/deliveries/" + grant.grant_id + "/begin" && auth === "Bearer " + grant.token)
        return Response.json({ receipt });
      throw new Error("Unexpected request");
    };
  `);
  const run = async (args: string[], input?: string) => {
    const p = Bun.spawn(["bun", "--preload", script, join(import.meta.dir, "../src/cli/index.ts"), "delivery", ...args], {
      env: { PATH: process.env.PATH, XDG_CONFIG_HOME: root, XDG_STATE_HOME: root, VIDJUTSU_API_URL: baseUrl,
        ...(args[0] === "grant" ? { VIDJUTSU_API_KEY: "mint-only" } : {}) },
      stdin: "pipe", stdout: "pipe", stderr: "pipe",
    });
    if (input) p.stdin.write(input);
    p.stdin.end();
    const [status, output, error] = await Promise.all([p.exited, new Response(p.stdout).text(), new Response(p.stderr).text()]);
    expect(error).not.toContain(grant.token);
    return { status, output, error };
  };
  const mint = ["grant", grant.project, "--name", grant.name, "--max-bytes", "6", "--out"];
  const send = ["send", file, "--grant"];
  const issued = await run([...mint, secret]);
  expect(issued.status).toBe(0);
  expect(issued.output).not.toContain(grant.token);
  expect(statSync(secret).mode & 0o777).toBe(0o600);
  expect(JSON.parse(readFileSync(secret, "utf8"))).toEqual(grant);
  expect((await run([...mint, secret])).status).not.toBe(0);
  const received = await run([...send, secret]);
  expect(received.status).toBe(0);
  expect(JSON.parse(received.output)).toEqual(receipt);
  symlinkSync(secret, secret + ".link");
  expect((await run([...send, secret + ".link"])).status).not.toBe(0);
  chmodSync(secret, 0o644);
  expect((await run([...send, secret])).status).not.toBe(0);
  const piped = await run([...mint, "-"]);
  expect(piped.status).toBe(0);
  expect(JSON.parse(piped.output)).toEqual(grant);
  const result = await run([...send, "-"], piped.output);
  expect(result.status, result.error).toBe(0);
  expect(JSON.parse(result.output)).toEqual(receipt);
  expect((await run([...send, "-"], grant.token)).status).not.toBe(0);
});
