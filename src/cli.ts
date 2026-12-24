/**
 * cli.ts: the rule in the pi CLI, on pi's own list, settings and functions.
 *
 * For the chat's own folder pi has already decided, with the person's answer for this session in it, so that answer
 * stands. For any other folder the shared order runs on what pi exports.
 */
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { getAgentDir, hasTrustRequiringProjectResources, ProjectTrustStore, SettingsManager } from "@earendil-works/pi-coding-agent";
import { decide, type TrustVerdict, unknown } from "./shared/order.js";

/** What this needs of pi's `ExtensionContext`. */
export interface ChatContext {
  readonly cwd: string;
  isProjectTrusted(): boolean;
}

export interface CliTrustOptions {
  /** true under `--approve`, false under `--no-approve`, undefined without either. It beats every saved answer, and pi
   *  tells no extension about it: the caller has to say. */
  readonly override: boolean | undefined;
  readonly agentDir?: string;
}

/** Whether pi would trust `folder` without asking. Read fresh each time. Never throws. */
export function folderVerdict(folder: string, options: CliTrustOptions): TrustVerdict {
  try {
    // Plain JavaScript can leave it out, and a forgotten --no-approve would be a yes.
    if (!("override" in options)) throw new Error("the caller did not say whether pi was started with --approve or --no-approve");
    const agentDir = options.agentDir ?? getAgentDir();
    return decide({
      override: () => options.override,
      needsAnswer: () => hasTrustRequiringProjectResources(folder),
      saved: () => new ProjectTrustStore(agentDir).get(folder),
      // A global setting: a manager for an untrusted folder never reads that folder's file.
      trustedByDefault: () => SettingsManager.create(folder, agentDir, { projectTrusted: false }).getDefaultProjectTrust() === "always",
    });
  } catch (error) {
    return unknown(error);
  }
}

/** May `folder` bring its own settings to this chat? False on any doubt. Never asks, never rejects. */
export async function isFolderTrusted(folder: string, context: ChatContext, options: CliTrustOptions): Promise<boolean> {
  try {
    if (real(folder) === real(context.cwd)) return context.isProjectTrusted() === true;
  } catch {
    return false;
  }
  return folderVerdict(folder, options).trusted;
}

function real(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}
