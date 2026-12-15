import type { Column, GraphicsFilm, Ingested, JsonObject, RenderJob } from "./client.js";

/** Supply bytes in memory, or read one part at a time (for large files). */
export type AssetData = Uint8Array | {
  byteLength: number;
  sha256(): Promise<string>;
  read(offset: number, length: number): Promise<Uint8Array>;
};
export type MediaAsset = { kind: "media"; name: string; data: AssetData; project?: string; source?: JsonObject };
export type SourceKind = "browser" | "input";
export type SourceAsset = {
  kind: SourceKind;
  name: string;
  project: string;
  files: { path: string; data: AssetData }[];
  entry?: string;
};
export type ProjectSource = {
  name: string;
  /** Historical projects may contain other source kinds. Only SourceKind can be registered. */
  kind: string;
  bundle: string;
  source_version: string;
  entry?: string | null;
  files: number;
  bytes: number;
};
export type ProjectTake = { media: string; source_version: string; job_id: string; settings: JsonObject };
export type RegisteredSource = { project: string; source: ProjectSource; reused: boolean };
export type RegisteredMedia = { project: string; name: string; media: string; reused: boolean };
export type UploadedMedia = Ingested & {
  upload_id: string;
  sha256: string;
  already_stored: boolean;
  parts_resumed: number;
  attachment?: RegisteredMedia;
};
export type UploadCheckpoint = {
  upload_id: string;
  part_size: number;
  parts: Array<{ number: number; etag: string }>;
};
/** Keys are opaque and scoped by server, project, name and file digest. Never store signed URLs. */
export interface UploadCheckpoints {
  load(key: string): Promise<UploadCheckpoint | undefined>;
  save(key: string, state: UploadCheckpoint): Promise<void>;
  clear(key: string): Promise<void>;
}
export type AssetOptions = {
  checkpoints?: UploadCheckpoints;
  onProgress?: (message: string) => void;
};
/** A single project file. Optionally require its exact SHA-256 at delivery. */
export type DeliveryGrantRequest = {
  name: string;
  max_bytes: number;
  ttl_seconds?: number;
  sha256?: string;
};
/** Sensitive. Pass only to the worker delivering this file. */
export type DeliveryGrant = {
  grant_id: string;
  token: string;
  project: string;
  name: string;
  max_bytes: number;
  expires_at: number;
};
export type DeliveryReceipt = {
  grant_id: string;
  project: string;
  name: string;
  media: string;
  bytes: number;
};
export type DeliveryOptions = AssetOptions & {
  /** Trusted HTTPS gateway origin from the worker configuration. */
  baseUrl?: string;
  fetch?: typeof fetch;
};

export type ProjectTemplateRef = { name: string; version: number };
export type ProjectTemplate = ProjectTemplateRef & {
  canvas: "16:9" | "9:16";
  tracks: { id: string; kind: "video" | "audio" }[];
  columns: Column[];
  styles?: string[];
  assets?: { media: string; name: string }[];
};
export type SavedProjectTemplate = ProjectTemplate & { id: string };
export type ProductionRequest = {
  kind: "graphics";
  source_version: string;
  film: GraphicsFilm;
  name?: string;
  max_vcpu_seconds?: number;
  depends_on?: string[];
  /** Only retry a confirmed failed attempt at this number. */
  retry_attempt?: number;
};
export type ProductionJob = RenderJob & {
  project: string;
  kind: string;
  source_version?: string;
  attempt?: number;
  depends_on?: string[];
  registration_pending?: boolean;
};
export type ProductionStatus = JsonObject & {
  job_id: string;
  project: string;
  kind: string;
  state: RenderJob["state"] | "unavailable" | "missing";
  source_version?: string;
  attempt?: number;
  registration_pending?: boolean;
};
export type ManifestExport = {
  job_id: string;
  timeline_revision: string | null;
  state: string;
  watch?: string;
};
export type ProjectManifest = {
  project: string;
  setup: { template: SavedProjectTemplate | null; canvas: string; tracks: ProjectTemplate["tracks"] };
  shot_list: { revision: number; template: { id: string; name: string }; picks: { scene: string; shot: string; column: string; media: string }[] };
  timeline: { revision: string };
  sources: ProjectSource[];
  takes: Array<Partial<ProjectTake> & { media: string; name: string; clips: { clip: string; track: string }[] }>;
  jobs: ProductionStatus[];
  exports: ManifestExport[];
  latest_export: ManifestExport | null;
};

const MiB = 1024 * 1024;

/** Validate the whole plan before reading file bytes or sending any request. */
export function preflightAsset(asset: MediaAsset | SourceAsset): void {
  if (!asset.name.trim() || /\p{Cc}/u.test(asset.name) || new TextEncoder().encode(asset.name).length > 180) {
    throw new Error("Give the asset a name of at most 180 bytes");
  }
  if (asset.project !== undefined && !asset.project.trim()) throw new Error("Give a non-empty project id");
  if (asset.kind === "media") {
    const bytes = asset.data.byteLength;
    if (!Number.isSafeInteger(bytes) || bytes <= 0 || bytes > 512 * 1024 * MiB) {
      throw new Error("Media must be between 1 byte and 512 GiB. Your plan may have a lower limit");
    }
    if (!/^[a-zA-Z0-9 _-][a-zA-Z0-9 _.-]{0,119}$/.test(asset.name)) throw new Error("Use a plain media filename (up to 120 characters)");
    return;
  }
  if (asset.kind !== "browser" && asset.kind !== "input") throw new Error("Choose a browser or input source");
  if (!asset.project?.trim()) throw new Error("A source needs a project");
  if (asset.files.length === 0 || asset.files.length > 4000) throw new Error("Send 1 to 4,000 source files");
  const paths = new Set(asset.files.map(file => file.path));
  if (paths.size !== asset.files.length) throw new Error("Duplicate source path");
  let total = 0;
  for (const { path, data } of asset.files) {
    const components = path.split("/");
    if (new TextEncoder().encode(path).length > 512 || /[\\\p{Cc}]/u.test(path) ||
        components.some((part, i) => !part || part.startsWith(".") || (i > 0 && paths.has(components.slice(0, i).join("/"))))) {
      throw new Error(`Unsafe or conflicting source path ${JSON.stringify(path)}`);
    }
    if (!Number.isSafeInteger(data.byteLength) || data.byteLength < 0 || data.byteLength > 512 * MiB) {
      throw new Error(`${path} exceeds the 512 MiB source file limit`);
    }
    total += data.byteLength;
  }
  if (total > 2048 * MiB) throw new Error("Source bundle exceeds 2 GiB");
  if (asset.entry !== undefined && !paths.has(asset.entry)) throw new Error("Source entry is missing from the bundle");
}
