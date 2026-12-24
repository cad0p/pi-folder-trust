# pi-folder-trust

May a folder bring its own settings to an agent? One rule, pi's own, for the pi CLI, Pi Roam and bb.

A folder can carry skills, helpers, prompts and settings that change what an agent does there. pi asks before it uses them, and keeps the answers in `~/.pi/agent/trust.json`. pi doesn't export that rule, so this package holds it once, and its tests compare it with the installed pi.

| part | for | the facts come from |
| --- | --- | --- |
| `/shared` | everybody | the caller |
| `/cli` | pi extensions | pi's exported functions, and `ctx.isProjectTrusted()` for the chat's own folder |
| `/durable` | Pi Roam's server, bb's agent | the folder's reader and the person's side, which the host hands in |
| `/local` | a host with the files on its own disk | `localPerson()` and `localFolder` |

## Use

In a pi extension:

```ts
import { isFolderTrusted } from "@cad0p/pi-folder-trust/cli";
// true under --approve, false under --no-approve, undefined without either
if (await isFolderTrusted(folder, ctx, { override })) { /* read the folder's own files */ }
```

pi tells no extension about the flag, so the caller has to. Leaving `override` out is a no.

In another host:

```ts
import { createFolderTrust } from "@cad0p/pi-folder-trust/durable";
import { localPerson } from "@cad0p/pi-folder-trust/local";
const trust = createFolderTrust({ folder: agentsMachine, person: localPerson() });
const skills = await trust.load(folder, (from) => readSkills(from)); // undefined without a yes
```

Any doubt is a no, and so is a reader that doesn't answer within 10 seconds. Nothing here asks. `verdict()` (`folderVerdict()` in the CLI) says why, and never throws. In `/durable` it is for showing the answer or refusing; a folder's own files are read through `load()`.

## The rule

1. A flag for the whole process (`--approve`, `--no-approve`) wins.
2. Then the saved answer for the folder's real path, or for the nearest folder above it that has one.
3. A folder with no answer that brings nothing is trusted.
4. One that brings something is trusted only if the person's settings say `"defaultProjectTrust": "always"`.

Two of pi's steps are left out, for a folder that brings something:

- **An extension's own answer.** In pi an extension can answer the `project_trust` event. That beats a saved answer and `"always"`. This package can't raise the event, so for another folder than the chat's own it can differ from pi there. For the chat's own folder `/cli` takes pi's answer, with the extension's in it.
- **The question.** Without a saved answer or `"always"` it is a no.

## What needs a yes

- pi's list: `.pi/` with `settings.json`, `mcp.json`, `extensions`, `skills`, `prompts`, `themes`, `SYSTEM.md` or `APPEND_SYSTEM.md`, and `.agents/skills` here or in a folder above.
- `/durable` is stricter than pi. It also counts `.pi/agents`, `.agents/agents`, `.pi/subagents.json`, `.pi/steering`, `.pi/tree-navigator.json` and `.pi/background-work.json`, and `.pi/skills` and `.bb/skills` here or in any folder above. A broken link counts as something. A folder that isn't there or can't be looked into is a no. The names are in one place, `ALSO_ASKS` in `src/shared/brings.ts`.

On Windows `/durable` always says no: it knows only paths that start with `/`. `/cli` works there as pi does.

`AGENTS.md` and `CLAUDE.md` need none, as in pi. What lies in the person's home folder is the person's own.

## Threat model

- **Against:** a cloned repo whose files change the agent, and an agent that such a repo talked into saying yes for the person.
- **Two sides.** The folder is read where the agent works. The home, the list and the settings come from the person's side, which the agent can't reach. The two have different shapes, and handing in one object twice is refused. That catches a slip, not a host that means to do it.
- **An agent that is root where it works** can hide what a folder brings, or say that it is another folder. `load()` reads nothing for the first, and the other folder's own files for the second. A host that reads files after `verdict()` alone loses that.
- **A folder swapped for a link after the answer.** `load()` looks at the real path again before the read and after it, and gives nothing if it changed. A swap there and back during the read isn't seen.
- **Nothing here saves an answer.** The `/cli` part calls pi's own functions, and pi's lock on the list makes `~/.pi/agent` if it isn't there. A yes is saved by pi, or by a host after a person pressed.
- **A yes is for the folder, not for today's files.** A later pull or the agent can change them, as in pi.
- **On a machine where the agent runs as the person**, it can write the list itself, as in pi.

## Test

`npm test`
