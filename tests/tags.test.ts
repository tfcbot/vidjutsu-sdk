import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { parseTag, tagFlags } from "../src/cli/tags";

const fail = (message: string): never => {
  throw new Error(message);
};
const args = (...tag: string[]) => ({ positional: [], flags: {}, all: { tag } });

describe("tag flags", () => {
  test("parseTag splits at the first =", () => {
    expect(parseTag("client=acme", fail)).toEqual(["client", "acme"]);
    expect(parseTag("note=a=b c", fail)).toEqual(["note", "a=b c"]);
  });
  test("a malformed tag is refused with a clear message", () => {
    for (const bad of ["client", "=acme", "client=", "  =  "]) {
      expect(() => parseTag(bad, fail)).toThrow("is not a tag: write it as key=value");
    }
  });
  test("filters keep every value of a repeated key; init refuses a repeat", () => {
    expect(tagFlags(args("client=a", "client=b", "s=*"), fail, true)).toEqual({ client: ["a", "b"], s: "*" });
    expect(tagFlags(args(), fail, true)).toBeUndefined();
    expect(() => tagFlags(args("client=a", "client=b"), fail, false)).toThrow("one value per key");
  });
});

describe("vidjutsu CLI tags", () => {
  async function withServer(run: (cli: (...a: string[]) => Promise<{ code: number; out: string; err: string }>, seen: string[]) => Promise<void>) {
    const seen: string[] = [];
    const server = Bun.serve({
      port: 0,
      async fetch(req) {
        const url = new URL(req.url);
        seen.push(`${req.method} ${url.pathname}${url.search} ${await req.text()}`);
        return Response.json({ ok: true });
      },
    });
    const env = { ...process.env, VIDJUTSU_API_KEY: "vj_test", VIDJUTSU_API_URL: server.url.href.replace(/\/$/, "") };
    const cli = async (...a: string[]) => {
      const proc = Bun.spawn(["bun", "run", join(import.meta.dir, "../src/cli/index.ts"), ...a], { env, stdout: "pipe", stderr: "pipe" });
      const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
      return { code, out, err };
    };
    try {
      await run(cli, seen);
    } finally {
      server.stop(true);
    }
  }

  test("tags set, rm and list, projects and init flags", async () => {
    await withServer(async (cli, seen) => {
      expect((await cli("tags", "set", "film", "client=acme", "note=big co", "--replace")).code).toBe(0);
      expect(seen.at(-1)).toStartWith("POST /projects/film/tags ");
      expect(JSON.parse(seen.at(-1)!.split(" ").slice(2).join(" "))).toEqual({ tags: { client: "acme", note: "big co" }, replace: true });
      expect((await cli("tags", "rm", "film", "client", "note")).code).toBe(0);
      expect(JSON.parse(seen.at(-1)!.split(" ").slice(2).join(" "))).toEqual({ tags: { client: null, note: null } });
      expect((await cli("tags", "list", "--key", "client", "--prefix", "ac")).code).toBe(0);
      expect(seen.at(-1)).toStartWith("GET /tags?key=client&prefix=ac");
      expect((await cli("projects", "--tag", "client=acme", "--tag=client=big co: 1", "--tag", "series=*", "--search", "x y")).code).toBe(0);
      const url = new URL("http://x" + seen.at(-1)!.split(" ")[1]);
      expect(url.searchParams.getAll("tag")).toEqual(["client:acme", "client:big co: 1", "series:*"]);
      expect(url.searchParams.get("search")).toBe("x y");
      expect((await cli("init", "film", "--tag", "client=acme")).code).toBe(0);
      expect(seen.at(-1)).toContain('"tags":{"client":"acme"}');
    });
  }, 30_000);

  test("a malformed tag stops before any request", async () => {
    await withServer(async (cli, seen) => {
      const bad = await cli("tags", "set", "film", "client");
      expect(bad.code).toBe(1);
      expect(bad.err).toContain("write it as key=value");
      expect((await cli("projects", "--tag", "nope")).code).toBe(1);
      expect((await cli("init", "film", "--tag", "a=1", "--tag", "a=2")).err).toContain("one value per key");
      expect(seen).toEqual([]);
    });
  }, 30_000);
});
