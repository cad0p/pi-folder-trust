/**
 * list.ts: the person's saved answers, in pi's own file (`~/.pi/agent/trust.json`).
 *
 * The file is an object of real folder paths, each true, false or null. As in pi, one wrong value makes the whole file
 * unreadable: a list that is half understood must not say yes. So does a relative path: pi reads it against the folder
 * it was started in, which a server doesn't have.
 */
import { posix } from "node:path";

export type TrustList = Readonly<Record<string, boolean | null>>;

/** The list in `text`, or an empty one when there is no file. Throws on anything that isn't a trust list. */
export function parseTrustList(text: string | undefined): TrustList {
  if (text === undefined) return {};
  const parsed: unknown = JSON.parse(text.replace(/^\uFEFF/, ""));
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("the trust list is not an object");
  // No prototype: a folder's path is somebody else's text.
  const list: Record<string, boolean | null> = Object.create(null);
  for (const [path, answer] of Object.entries(parsed)) {
    if (answer !== true && answer !== false && answer !== null) throw new Error(`the trust list says neither yes nor no for ${JSON.stringify(path)}`);
    if (!posix.isAbsolute(path)) throw new Error(`the trust list has a path that is not absolute: ${JSON.stringify(path)}`);
    list[path] = answer;
  }
  return list;
}

/** The answer for `folder` (a real, absolute path): its own, or that of the nearest folder above it that has one. */
export function savedAnswer(list: TrustList, folder: string): boolean | null {
  const answers = new Map<string, boolean>();
  for (const [path, answer] of Object.entries(list)) {
    // Written by hand, one folder can be there twice ("/r" and "/r/"). pi takes the first that says yes or no.
    const at = posix.resolve(path);
    if (answer !== null && !answers.has(at)) answers.set(at, answer);
  }
  for (const at of foldersUp(folder)) {
    const answer = answers.get(at);
    if (answer !== undefined) return answer;
  }
  return null;
}

/** `folder` and every folder above it, nearest first. */
export function* foldersUp(folder: string): Generator<string> {
  for (let at = folder; ; at = posix.dirname(at)) {
    yield at;
    if (posix.dirname(at) === at) return;
  }
}

/** pi's `defaultProjectTrust` in the person's own settings file: is a folder without an answer trusted? */
export function alwaysTrusts(settings: string | undefined): boolean {
  if (settings === undefined) return false;
  const parsed: unknown = JSON.parse(settings.replace(/^\uFEFF/, ""));
  return typeof parsed === "object" && parsed !== null && (parsed as Record<string, unknown>).defaultProjectTrust === "always";
}
