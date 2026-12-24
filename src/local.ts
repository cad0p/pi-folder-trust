/**
 * local.ts: ready readers for a host that has the files on its own disk.
 *
 * `localPerson()` is for a server that runs where the person's files are. `localFolder` is only for a host whose agent
 * works on the same machine; a host whose agent works in a container or on another machine looks through that instead.
 */
import { lstat, readFile, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { FolderReader, PersonSide } from "./durable.js";

/**
 * The person whose home is `home`, or the one this process runs as. The agent folder is `agentDir`. Left out, it is the
 * one pi would use: for this process's own person what PI_CODING_AGENT_DIR says, and `~/.pi/agent` otherwise. A pi
 * started with `--agent-dir` can't be seen from here: name the folder then.
 */
export function localPerson({ home = homedir(), agentDir = agentDirOf(home) }: { home?: string; agentDir?: string } = {}): PersonSide {
  return {
    home: () => realpath(home),
    trustList: () => textAt(join(agentDir, "trust.json")),
    settings: () => textAt(join(agentDir, "settings.json")),
  };
}

function agentDirOf(home: string): string {
  const named = home === homedir() ? process.env.PI_CODING_AGENT_DIR : undefined;
  if (!named) return join(home, ".pi/agent");
  return resolve(named === "~" || named.startsWith("~/") ? join(home, named.slice(1)) : named);
}

export const localFolder: FolderReader = {
  real: (path) => realpath(path),
  exists: async (path) => (await orNone(lstat(path))) !== undefined,
};

async function textAt(path: string): Promise<string | undefined> {
  const found = await orNone(stat(path));
  if (found === undefined) return undefined;
  // Opening a pipe waits for somebody to write.
  if (!found.isFile()) throw new Error(`${path} is not a file`);
  return await readFile(path, "utf8");
}

/** Undefined when there is nothing there. Any other trouble is trouble. */
async function orNone<T>(look: Promise<T>): Promise<T | undefined> {
  try {
    return await look;
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    if (code === "ENOENT" || code === "ENOTDIR") return undefined;
    throw error;
  }
}
