import { createHash, randomUUID } from "node:crypto";
import { constants, lstatSync, readdirSync, readFileSync, type Stats } from "node:fs";
import { mkdir, open, readFile, rename, rm, writeFile, type FileHandle } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, relative, resolve, sep } from "node:path";
import type { AssetData, ProjectTemplateRef, SourceAsset, UploadCheckpoints } from "../assets";
import type { Cli } from "./graphics";

export const PRODUCTION_HELP = `Project production
  upload <folder | file> --project <p> --source browser|blender|input [--entry <path>] [--name <name>]
                                     Pin an editable source and its dependencies. Blender needs a .blend entry.
  sources <project>                  Exact sources, media and rendered takes
  manifest <project>                 Current revisions, picks, sources, jobs and last export
  project-templates [list | save <template.json | ->]
  production submit <project> <job.json | ->       Queue work without waiting
  production status <project...>     One status read across projects
  production reconcile <job_id>      Check a provider submission of uncertain outcome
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
    if (kind !== "browser" && kind !== "blender" && kind !== "input") return fail("Use --source browser, blender or input");
    const files = sourceFiles(path);
    const source = await api.uploadAsset({
      kind, project: need(project, "--project"), name, files,
      entry: entry ?? (kind === "blender" && files.length === 1 ? files[0].path : undefined),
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
