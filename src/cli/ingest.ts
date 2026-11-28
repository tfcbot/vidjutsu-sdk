// `vidjutsu ingest <file or https URL...>`: everything a Mac step makes goes
// into the library in one command. Local files are uploaded straight to
// storage (create_upload, each part PUT, complete_upload, all inside); links
// are fetched by the server. The answer is one list with each file's media,
// so a step ends with media ids instead of 2 or 3 round trips per file.
import { readFileSync, statSync } from "node:fs";
import { basename } from "node:path";
import { VidJutsuError, type Ingested, type VidJutsu } from "../client";

/** One source's outcome: its ingest result, or why it failed. */
export type IngestRow =
  | ({ source: string; ok: true; media_id: string; audio_id: string | null } & Ingested)
  | { source: string; ok: false; error: string };

export interface IngestOptions {
  project?: string;
  /** Files sent at once (default 3). */
  concurrency?: number;
  /** Reads a local file (tests pass their own). */
  read?: (path: string) => Uint8Array;
  /** Progress lines (stderr in the CLI). */
  say?: (line: string) => void;
}

export const isLink = (source: string) => /^https?:\/\//i.test(source);

/** Ingest every source, a few at a time; rows keep the given order. */
export async function ingestAll(api: VidJutsu, sources: string[], options: IngestOptions = {}): Promise<IngestRow[]> {
  const read = options.read ?? ((path: string) => new Uint8Array(readFileSync(path)));
  const say = options.say ?? (() => undefined);
  const rows: IngestRow[] = new Array(sources.length);
  let next = 0;
  const worker = async () => {
    while (next < sources.length) {
      const i = next++;
      const source = sources[i];
      try {
        const ingested = isLink(source)
          ? await api.ingestUrl(source, undefined, undefined, { project: options.project })
          : await api.upload(basename(source), read(source), { project: options.project });
        const audio = ingested.audio?.id ?? null;
        say(`${source}: media ${ingested.media.id}${audio ? ` (sound ${audio})` : ""}`);
        rows[i] = { source, ok: true, media_id: ingested.media.id, audio_id: audio, ...ingested };
      } catch (error) {
        const message = error instanceof VidJutsuError || error instanceof Error ? error.message : String(error);
        say(`${source}: failed: ${message}`);
        rows[i] = { source, ok: false, error: message };
      }
    }
  };
  const lanes = Math.max(1, Math.min(options.concurrency ?? 3, sources.length));
  await Promise.all(Array.from({ length: lanes }, worker));
  return rows;
}

/** Refuse a local path that is not a file before anything is sent. */
export function checkSources(sources: string[]): string | null {
  if (sources.length === 0) return "name at least one file or https URL";
  for (const source of sources) {
    if (isLink(source)) continue;
    try {
      if (!statSync(source).isFile()) return `${source} is not a file`;
    } catch {
      return `${source} does not exist`;
    }
  }
  return null;
}
