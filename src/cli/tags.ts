// `vidjutsu tags ...` and the --tag flag: label projects with key=value tags.
import type { Cli } from "./graphics";

type Args = { positional: string[]; flags: Record<string, string | true>; all?: Record<string, string[]> };

/** Split "key=value" at the first "=". Fails with a plain message if either side is empty. */
export function parseTag(text: string, fail: (message: string) => never): [string, string] {
  const eq = text.indexOf("=");
  const key = eq === -1 ? "" : text.slice(0, eq).trim();
  const value = eq === -1 ? "" : text.slice(eq + 1).trim();
  if (!key || !value) fail(`"${text}" is not a tag: write it as key=value, for example client=acme`);
  return [key, value];
}

/**
 * Every --tag key=value as one object. For a filter (`many`), a key given twice keeps all its values
 * (any of them matches); for init and set, a key given twice is an error.
 */
export function tagFlags(args: Args, fail: (message: string) => never, many: true): Record<string, string | string[]> | undefined;
export function tagFlags(args: Args, fail: (message: string) => never, many: false): Record<string, string> | undefined;
export function tagFlags(args: Args, fail: (message: string) => never, many: boolean): Record<string, string | string[]> | undefined {
  if (args.flags.tag === true) fail("--tag needs a value: write it as key=value, for example --tag client=acme");
  const given = args.all?.tag ?? [];
  if (!given.length) return undefined;
  const out: Record<string, string | string[]> = {};
  for (const text of given) {
    const [key, value] = parseTag(text, fail);
    const have = out[key];
    if (have === undefined) out[key] = value;
    else if (many) out[key] = [...(Array.isArray(have) ? have : [have]), value];
    else fail(`--tag ${key} is given twice: a project has one value per key`);
  }
  return out;
}

export async function tags(rest: string[], args: Args, cli: Cli) {
  const { client, print, fail, need, flag } = cli;
  const [action, project, ...items] = rest;
  switch (action) {
    case "set": {
      const name = need(project, "project");
      if (!items.length) fail("give at least one tag, for example: vidjutsu tags set film client=acme");
      const set: Record<string, string> = {};
      for (const item of items) {
        const [key, value] = parseTag(item, fail);
        set[key] = value;
      }
      return print(await client().setProjectTags(name, set, args.flags.replace ? { replace: true } : {}));
    }
    case "rm": {
      const name = need(project, "project");
      if (!items.length) fail("give at least one tag key to remove, for example: vidjutsu tags rm film client");
      const removed: Record<string, null> = {};
      for (const key of items) removed[key] = null;
      return print(await client().setProjectTags(name, removed));
    }
    case "list":
    case undefined: {
      const key = flag(args, "key");
      const prefix = flag(args, "prefix");
      if (prefix !== undefined && key === undefined) fail("--prefix needs --key");
      return print(await client().listTags({ key, prefix }));
    }
    default:
      return fail(`unknown tags command ${action}: use set, rm or list (see vidjutsu --help)`);
  }
}
