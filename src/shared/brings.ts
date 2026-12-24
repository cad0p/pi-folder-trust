/**
 * brings.ts: what in a folder needs the person's yes before an agent uses it.
 *
 * Two lists. PI_* is pi's own (dist/core/trust-manager.js), held against the installed pi by
 * `test/pi-oracle.test.mjs`. ALSO_ASKS is what Pi Roam and bb ask about and the pi CLI doesn't. AGENTS.md and
 * CLAUDE.md are in neither: pi reads them without a yes.
 */
import { posix } from "node:path";
import { foldersUp } from "./list.js";

/** In the folder itself. */
export const PI_BRINGS: readonly string[] = ["settings.json", "mcp.json", "extensions", "skills", "prompts", "themes", "SYSTEM.md", "APPEND_SYSTEM.md"].map((name) => ".pi/" + name);
/** In the folder and in every folder above it, except the person's own home. */
export const PI_BRINGS_FROM_ABOVE: readonly string[] = [".agents/skills"];

/** Stricter than the pi CLI, in Pi Roam and bb only. The one place that says so: empty both lists to be as pi is. */
export const ALSO_ASKS: { readonly here: readonly string[]; readonly hereOrAbove: readonly string[] } = {
  here: [".pi/agents", ".agents/agents", ".pi/subagents.json", ".pi/steering", ".pi/tree-navigator.json", ".pi/background-work.json"],
  hereOrAbove: [".pi/skills", ".bb/skills"],
};

export interface Place {
  /** The folder: real, absolute. */
  readonly folder: string;
  /** The person's home: real, absolute. What lies there is the person's own. */
  readonly home: string;
}

/** Every path whose presence needs a yes, nearest first, each once. */
export function pathsThatNeedAnswer({ folder, home }: Place, also: typeof ALSO_ASKS = ALSO_ASKS): string[] {
  const paths = [...PI_BRINGS, ...also.here].map((name) => posix.join(folder, name));
  const above = [...PI_BRINGS_FROM_ABOVE, ...also.hereOrAbove];
  for (const at of foldersUp(folder)) {
    if (at === home) continue;
    paths.push(...above.map((name) => posix.join(at, name)));
  }
  return [...new Set(paths)];
}
