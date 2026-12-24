/**
 * durable.ts: the rule for a host that isn't pi, such as Pi Roam's server or bb's agent.
 *
 * TWO SOURCES, because two different people write the files. The folder is read where the agent works, and the agent
 * may write there, or be root there and answer what it likes. The person's home, list and settings say yes or no, so
 * they come from the person's side, which the agent can't reach into. The two have different shapes, so that a reader
 * of the agent's machine can't be handed in for both.
 *
 * WHAT A FAKED FOLDER CAN DO. It can hide what it brings, and is then trusted as one that brings nothing: so nothing is
 * read from such a folder. It can name another folder as its real path, and gets that folder's answer: so the files are
 * read from the folder that was judged. And a folder can be swapped for a link to another one after the answer: so its
 * real path is looked at again before the read and after it. `load()` does all three.
 */
import { posix } from "node:path";
import { pathsThatNeedAnswer } from "./shared/brings.js";
import { alwaysTrusts, parseTrustList, savedAnswer } from "./shared/list.js";
import { decideAsync, type TrustVerdict, unknown } from "./shared/order.js";

/** Looks at the folder, where the agent works. "Not there" is an answer; anything else that goes wrong must reject. */
export interface FolderReader {
  /** The path with every link followed. Rejects when there is nothing there. */
  real(path: string): Promise<string>;
  /** Is there anything at `path`, a broken link included? */
  exists(path: string): Promise<boolean>;
}

/** The person's own side, out of the agent's reach. `localPerson()` is the one for a host that runs beside it. */
export interface PersonSide {
  /** The person's home with every link followed. */
  home(): Promise<string>;
  /** The text of `~/.pi/agent/trust.json`, or undefined when there is no such file. */
  trustList(): Promise<string | undefined>;
  /** The text of `~/.pi/agent/settings.json`, or undefined when there is no such file. */
  settings(): Promise<string | undefined>;
}

export interface FolderTrustOptions {
  readonly folder: FolderReader;
  readonly person: PersonSide;
  /** How long one verdict may take before it is a no. */
  readonly timeoutMs?: number;
}

export interface FolderVerdict extends TrustVerdict {
  /** The folder that was judged: the real path of the one asked about. Not there when that couldn't be read. */
  readonly folder?: string;
}

export interface FolderTrust {
  /** What was decided, by what, and about which folder. Read fresh each time. Never rejects. For showing and for
   *  refusing; a folder's own files are read through `load()`. */
  verdict(folder: string): Promise<FolderVerdict>;
  /** What `read` gives for the folder's own files, or undefined: without a yes, when nothing needed one, on any doubt,
   *  and when the folder was swapped meanwhile. `read` gets the only path to read them from. Rejects only as `read` does. */
  load<T>(folder: string, read: (from: string) => Promise<T>): Promise<T | undefined>;
}

const TIMEOUT_MS = 10_000;

/** Throws when both sides are one object: a host that does that lets the agent say yes. */
export function createFolderTrust({ folder: machine, person, timeoutMs = TIMEOUT_MS }: FolderTrustOptions): FolderTrust {
  if ((machine as unknown) === person) throw new TypeError("the folder and the person's side need two different readers");

  const judge = async (asked: string): Promise<FolderVerdict> => {
    // Before the links are followed, as pi does: "/good/link/.." is /good.
    const folder = absolute("the folder's real path", await machine.real(posix.resolve(absolute("the folder", asked))));
    const home = absolute("the home", await person.home());
    const verdict = await decideAsync({
      override: async () => undefined,
      // All at once: a deep folder has many, and the machine may be far away.
      needsAnswer: async () => {
        const looks = pathsThatNeedAnswer({ folder, home }).map(async (path) => {
          const there: unknown = await machine.exists(path);
          if (typeof there !== "boolean") throw new Error(`no answer whether ${path} is there`);
          return there;
        });
        return (await Promise.all(looks)).includes(true);
      },
      saved: async () => savedAnswer(parseTrustList(textOrNone("the trust list", await person.trustList())), folder),
      trustedByDefault: async () => alwaysTrusts(textOrNone("the settings", await person.settings())),
    });
    return { ...verdict, folder };
  };

  const inTime = async <T>(work: Promise<T>): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`no answer within ${timeoutMs} ms`)), timeoutMs);
      });
      return await Promise.race([work, late]);
    } finally {
      clearTimeout(timer);
    }
  };

  const verdict = (asked: string): Promise<FolderVerdict> => inTime(judge(asked)).catch(unknown);

  /** Is `folder` still itself, and not a link to another one? */
  const unmoved = async (folder: string): Promise<boolean> => {
    try {
      return (await inTime(machine.real(folder))) === folder;
    } catch {
      return false;
    }
  };

  return {
    verdict,
    load: async (asked, read) => {
      const { trusted, reason, folder } = await verdict(asked);
      if (!trusted || reason === "nothing-to-trust" || folder === undefined) return undefined;
      if (!(await unmoved(folder))) return undefined;
      const found = await read(folder);
      return (await unmoved(folder)) ? found : undefined;
    },
  };
}

function absolute(what: string, path: unknown): string {
  if (typeof path !== "string" || !posix.isAbsolute(path)) throw new Error(`${what} is not an absolute path`);
  return posix.resolve(path);
}

function textOrNone(what: string, text: unknown): string | undefined {
  if (text !== undefined && typeof text !== "string") throw new Error(`${what} did not come as text`);
  return text;
}
