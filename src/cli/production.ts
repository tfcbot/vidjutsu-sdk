import { createHash, randomUUID } from "node:crypto";
import { closeSync, constants, existsSync, fstatSync, lstatSync, openSync, readdirSync, readFileSync, type Stats } from "node:fs";
import { mkdir, open, readFile, rename, rm, writeFile, type FileHandle } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, relative, resolve, sep } from "node:path";
import { deliverMedia } from "../client";
import type { AssetData, DeliveryGrant, ProjectTemplateRef, SourceAsset, UploadCheckpoints } from "../assets";
import type { Cli } from "./graphics";

export const PRODUCTION_HELP = `Project production
  upload <folder | file> --project <p> --source browser|input [--entry <path>] [--name <name>]
                                     Pin an editable source and its dependencies.
  delivery grant <project> --name <name> --max-bytes <n> [--ttl-seconds <n>] [--sha256 <hash>] --out <file | ->
                                     Authorize one media upload. Save privately or pipe directly.
  delivery send <file> --grant <file | ->   Upload only the granted file without an account key
  sources <project>                  Exact sources, media and rendered takes
  manifest <project>                 Current revisions, picks, sources, jobs and last export
  project-templates [list | save <template.json | ->]
  production submit <project> <job.json | ->       Queue work without waiting
  production status <project...>     One status read across projects
  production reconcile <job_id>      Finish pending output registration
  production retry <project> <job.json | -> --attempt <n>    Retry a confirmed failed attempt
  status <job_id> | cancel <job_id>  Inspect or cancel one job`;

export function templateRef(value: string | undefined): ProjectTemplateRef | undefined {
  if (value === undefined) return undefined;
  const match = /^(.+)@([1-9][0-9]*)$/.exec(value);
  if (!match || !Number.isSafeInteger(Number(match[2]))) throw new Error("Use --project-template <name>@<version>");
  return { name: match[1], version: Number(match[2]) };
}

/** Only multipart transport state. Replace atomically so interruption loses at most the last acknowledgement. */
export function checkpoints(directory: string, fresh = false): UploadCheckpoints {
  return {
    async load(key) {
      if (fresh) return;
      try {
        return JSON.parse(await readFile(join(directory, key), "utf8"));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    },
    async save(key, state) {
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const tmp = join(directory, `${key}.${randomUUID()}`);
      await writeFile(tmp, JSON.stringify(state), { mode: 0o600, flag: "wx" });
      await rename(tmp, join(directory, key));
    },
    async clear(key) {
      await rm(join(directory, key), { force: true });
    },
  };
}

/** Bind both passes to the same file. Only one source or multipart chunk needs to fit in memory. */
function localFile(path: string, initial: Stats): AssetData {
  if (!initial.isFile()) throw new Error(`Expected a regular file, refusing ${path}`);
  async function withFile<T>(fn: (file: FileHandle) => Promise<T>) {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const actual = await file.stat();
      if (actual.dev !== initial.dev || actual.ino !== initial.ino || actual.size !== initial.size || actual.mtimeMs !== initial.mtimeMs) {
        throw new Error(`${path} changed during upload`);
      }
      return await fn(file);
    } finally {
      await file.close();
    }
  }
  return {
    byteLength: initial.size,
    sha256: () => withFile(async file => {
      const hash = createHash("sha256");
      for await (const chunk of file.createReadStream({ autoClose: false })) hash.update(chunk);
      return hash.digest("hex");
    }),
    read: (offset, length) => withFile(async file => {
      const buffer = new Uint8Array(length);
      let read = 0;
      while (read < length) {
        const { bytesRead } = await file.read(buffer, read, length - read, offset + read);
        if (!bytesRead) throw new Error(`Unexpected end of ${path}`);
        read += bytesRead;
      }
      return buffer;
    }),
  };
}

export function sourceFiles(root: string): SourceAsset["files"] {
  const files: SourceAsset["files"] = [];
  const walk = (path: string) => {
    const stat = lstatSync(path);
    if (stat.isDirectory()) {
      for (const name of readdirSync(path).sort()) if (!name.startsWith(".")) walk(join(path, name));
    } else {
      const inside = path === root ? basename(root) : relative(root, path).split(sep).join("/");
      files.push({ path: inside, data: localFile(path, stat) });
    }
  };
  walk(root);
  return files;
}

type Args = Parameters<Cli["flag"]>[0];

export async function uploadAsset(rest: string[], args: Args, cli: Cli) {
  const { flag, need, print, say, fail } = cli;
  const path = resolve(need(rest[0], "a file or source folder"));
  if (rest.length !== 1) return fail("upload takes one file or source folder");
  const name = flag(args, "name") ?? basename(path);
  const kind = flag(args, "source");
  const project = flag(args, "project");
  const entry = flag(args, "entry");
  const api = cli.client();
  if (args.flags.source !== undefined) {
    if (kind !== "browser" && kind !== "input") return fail("Use --source browser or input");
    const files = sourceFiles(path);
    const source = await api.uploadAsset({
      kind, project: need(project, "--project"), name, files, entry,
    }, { onProgress: say });
    say(`${source.reused ? "Reused" : "Registered"} ${source.source.source_version} (${files.length} files)`);
    return print(source);
  }
  if (args.flags.entry !== undefined) return fail("--entry needs --source");
  const state = process.env.XDG_STATE_HOME || join(homedir(), ".local", "state");
  const result = await api.uploadAsset({ kind: "media", name, project, data: localFile(path, lstatSync(path)) }, {
    checkpoints: checkpoints(join(state, "vidjutsu", "uploads"), !!args.flags.fresh),
    onProgress: say,
  });
  say(`Media ${result.media.id} (${result.sha256})`);
  return print(result);
}

// A real pipe is required for secret output. Shell redirection can create a world-readable file.
function isPipe(fd: number) {
  const stat = fstatSync(fd);
  return stat.isFIFO() || stat.isSocket();
}

function readGrant(path: string): DeliveryGrant {
  let fd: number | undefined;
  try {
    fd = path === "-" ? 0 : openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const file = fstatSync(fd);
    const privateFile = file.isFile() && !(file.mode & 0o077) && file.size <= 8192;
    if (!privateFile && !(path === "-" && isPipe(fd))) throw new Error();
    return JSON.parse(readFileSync(fd, "utf8"));
  } catch {
    // JSON errors can include the secret itself.
    throw new Error("Read the grant from a private JSON file (mode 600) or a pipe with --grant -");
  } finally {
    if (path !== "-" && fd !== undefined) closeSync(fd);
  }
}

export async function delivery(rest: string[], args: Args, cli: Cli) {
  const { need, print, fail, say } = cli;
  const [action, value] = rest;
  const option = (name: string) => need(cli.flag(args, name), "--" + name);
  if (rest.length !== 2 || (action !== "grant" && action !== "send")) return fail("Use delivery grant <project> or delivery send <file>");
  const allowed = action === "grant" ? ["name", "max-bytes", "ttl-seconds", "sha256", "out"] : ["grant"];
  if (Object.keys(args.flags).some(key => !allowed.includes(key))) return fail("Unknown delivery option. See vidjutsu --help");
  if (action === "grant") {
    const path = option("out");
    if (path === "-" && !isPipe(1)) return fail("Pipe the grant directly to the recipient or provide a private output path");
    if (path !== "-" && existsSync(path)) return fail("Choose a new file for this grant");
    const grant = await cli.client().createDeliveryGrant(value, {
      name: option("name"), max_bytes: Number(option("max-bytes")),
      ttl_seconds: args.flags["ttl-seconds"] === undefined ? undefined : Number(option("ttl-seconds")),
      sha256: args.flags.sha256 === undefined ? undefined : option("sha256"),
    });
    if (path === "-") return print(grant);
    await writeFile(path, JSON.stringify(grant) + "\n", { mode: 0o600, flag: "wx" });
    const { token, ...summary } = grant;
    return print(summary);
  }
  // The recipient never initializes a signed-in account client or reads a saved key.
  const grant = readGrant(option("grant"));
  const state = process.env.XDG_STATE_HOME || join(homedir(), ".local", "state");
  const receipt = await deliverMedia(grant, localFile(value, lstatSync(value)), {
    baseUrl: process.env.VIDJUTSU_API_URL,
    checkpoints: checkpoints(join(state, "vidjutsu", "uploads")), onProgress: say,
  });
  return print(receipt);
}

export async function production(command: string, rest: string[], args: Args, cli: Cli) {
  const { flag, need, print, fail } = cli;
  const api = cli.client();
  const [action, value, input] = rest;
  const json = (path?: string) => JSON.parse(readFileSync(need(path, "JSON file") === "-" ? 0 : path!, "utf8"));
  if (command === "sources") return print(await api.sources(need(action, "project")));
  if (command === "manifest") return print(await api.manifest(need(action, "project")));
  if (command === "project-templates") {
    if (!action || action === "list") return print(await api.projectTemplates());
    if (action === "save") return print(await api.saveProjectTemplate(json(value)));
    return fail("Use project-templates list or project-templates save");
  }
  if (action === "status") return print(await api.productionJobs(rest.slice(1)));
  if (action === "reconcile") return print(await api.reconcileJob(need(value, "job id")));
  if (action === "submit" || action === "retry") {
    const request = json(input);
    if (action === "retry") {
      const attempt = Number(need(flag(args, "attempt"), "--attempt"));
      if (!Number.isSafeInteger(attempt) || attempt < 1) return fail("--attempt must be a positive integer");
      request.retry_attempt = attempt;
    } else if (request.retry_attempt !== undefined) return fail("Use production retry to retry a failed job");
    return print(await api.submitProduction(need(value, "project"), request));
  }
  return fail("Use production submit, status, reconcile or retry");
}
