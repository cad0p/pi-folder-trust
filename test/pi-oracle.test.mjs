// The rule against pi's own, for every kind of folder here. Red when a new pi decides differently or asks about more.
import assert from "node:assert/strict";
import { existsSync, readFileSync, realpathSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { hasTrustRequiringProjectResources, ProjectTrustStore } from "@earendil-works/pi-coding-agent";
import { folderVerdict } from "../dist/cli.js";
import { createFolderTrust } from "../dist/durable.js";
import { localFolder, localPerson } from "../dist/local.js";
import { PI_BRINGS, pathsThatNeedAnswer } from "../dist/shared/index.js";
import { home, put } from "./helpers.mjs";

// pi doesn't export these two: read from its files.
const pi = dirname(realpathSync(fileURLToPath(import.meta.resolve("@earendil-works/pi-coding-agent"))));
const { resolveProjectTrusted } = await import(pathToFileURL(join(pi, "core/project-trust.js")).href);

/** What pi itself decides with nobody there to ask. */
const piSays = (cwd, agentDir, defaultProjectTrust) =>
  resolveProjectTrusted({ cwd, trustStore: new ProjectTrustStore(agentDir), defaultProjectTrust, projectTrustContext: { hasUI: false } });

const FOLDERS = {
  "nothing in it": {},
  "only AGENTS.md": { "AGENTS.md": "x" },
  "an empty .pi": { ".pi/": "" },
  ...Object.fromEntries(PI_BRINGS.map((name) => [name, { [name]: "x" }])),
  ".agents/skills": { ".agents/skills/": "" },
  "skills in the folder above": { "../.agents/skills/": "" },
};
const LISTS = {
  "no list": undefined,
  "yes": (folder) => ({ [folder]: true }),
  "no": (folder) => ({ [folder]: false }),
  "yes above": (folder) => ({ [dirname(folder)]: true }),
  "no above": (folder) => ({ [dirname(folder)]: false }),
  "yes above, no here": (folder) => ({ [dirname(folder)]: true, [folder]: false }),
  "no above, forgotten here": (folder) => ({ [dirname(folder)]: false, [folder]: null }),
  "yes, written with a slash": (folder) => ({ [folder + "/"]: true }),
  "no, then yes with a slash": (folder) => ({ [folder]: false, [folder + "/"]: true }),
  "yes with a slash, then no": (folder) => ({ [folder + "/"]: true, [folder]: false }),
  "forgotten, then yes with a slash": (folder) => ({ [folder]: null, [folder + "/"]: true }),
  "yes for a folder whose name only starts the same": (folder) => ({ [folder.slice(0, -1)]: true }),
};

test("the CLI part and the durable part decide as pi does", async () => {
  const before = process.env.HOME;
  try {
    for (const [what, files] of Object.entries(FOLDERS)) {
      for (const [listed, list] of Object.entries(LISTS)) {
        for (const setting of [undefined, "ask", "always", "never", "nonsense"]) {
          const at = await home();
          process.env.HOME = at;
          const folder = join(at, "work/repo");
          await put(folder + "/", "");
          for (const [name, text] of Object.entries(files)) await put(join(folder, name) + (name.endsWith("/") ? "/" : ""), text);
          const agentDir = join(at, ".pi/agent");
          if (list) await put(join(agentDir, "trust.json"), list(folder));
          if (setting) await put(join(agentDir, "settings.json"), { defaultProjectTrust: setting });
          const said = await piSays(folder, agentDir, setting);
          const label = [what, listed, setting].join(" / ");
          assert.equal(folderVerdict(folder, { override: undefined, agentDir }).trusted, said, "cli: " + label);
          const durable = createFolderTrust({ folder: localFolder, person: localPerson({ home: at }) });
          assert.equal((await durable.verdict(folder)).trusted, said, "durable: " + label);
        }
      }
    }
  } finally {
    process.env.HOME = before;
  }
});

test("pi's part of the list finds what pi finds, through a link and in the home too", async () => {
  const before = process.env.HOME;
  try {
    const at = await home({ ".agents/skills/": "", "work/repo/.pi/skills/": "", "plain/": "" });
    process.env.HOME = at;
    symlinkSync(join(at, "work/repo"), join(at, "link"));
    for (const folder of ["work/repo", "link", "plain", "", "work"]) {
      const real = realpathSync(join(at, folder));
      const ours = pathsThatNeedAnswer({ folder: real, home: at }, { here: [], hereOrAbove: [] }).some((path) => existsSync(path));
      assert.equal(ours, hasTrustRequiringProjectResources(join(at, folder)), folder);
    }
  } finally {
    process.env.HOME = before;
  }
});

test("our copy of pi's list is pi's list", () => {
  const source = readFileSync(join(pi, "core/trust-manager.js"), "utf8");
  const [, names] = source.match(/const TRUST_REQUIRING_PROJECT_CONFIG_RESOURCES = (\[[^\]]*\]);/) ?? [];
  assert.ok(names, "pi keeps its list somewhere else now: find it again");
  const theirs = [...names.matchAll(/"([^"]+)"/g)].map(([, name]) => ".pi/" + name);
  assert.deepEqual([...PI_BRINGS].sort(), theirs.sort());
});

test("a path through a link and back is judged where pi judges it", async () => {
  const before = process.env.HOME;
  try {
    // /good/link leads to /bad/inside. "/good/link/.." is /good to pi, and /bad to whoever follows the link first.
    const at = await home({ "good/.pi/skills/": "", "bad/.pi/skills/": "", "bad/inside/": "" });
    process.env.HOME = at;
    symlinkSync(join(at, "bad/inside"), join(at, "good/link"));
    const agentDir = join(at, ".pi/agent");
    const asked = at + "/good/link/..";
    for (const yes of ["good", "bad"]) {
      await put(join(agentDir, "trust.json"), { [join(at, yes)]: true });
      const said = await piSays(asked, agentDir, undefined);
      assert.equal(said, yes === "good");
      assert.equal(folderVerdict(asked, { override: undefined, agentDir }).trusted, said, "cli, yes for " + yes);
      const verdict = await createFolderTrust({ folder: localFolder, person: localPerson({ home: at }) }).verdict(asked);
      assert.deepEqual([verdict.trusted, verdict.folder], [said, join(at, "good")], "durable, yes for " + yes);
    }
  } finally {
    process.env.HOME = before;
  }
});

test("a relative path in the list: pi reads it, a server can't, so it is a no", async () => {
  const at = await home({ "repo/.pi/skills/": "" });
  const agentDir = join(at, ".pi/agent");
  for (const list of [{ ".": false, [join(at, "repo")]: true }, { ".": true }]) {
    await put(join(agentDir, "trust.json"), list);
    const said = await createFolderTrust({ folder: localFolder, person: localPerson({ home: at }) }).verdict(join(at, "repo"));
    assert.deepEqual([said.trusted, said.reason], [false, "unknown"]);
  }
});

test("--approve and --no-approve beat the list, as in pi", async () => {
  const at = await home({ "repo/.pi/skills/": "" });
  const agentDir = join(at, ".pi/agent");
  const cwd = join(at, "repo");
  for (const saved of [true, false]) {
    await put(join(agentDir, "trust.json"), { [cwd]: saved });
    for (const override of [true, false]) {
      const said = await resolveProjectTrusted({ cwd, trustStore: new ProjectTrustStore(agentDir), trustOverride: override, projectTrustContext: { hasUI: false } });
      assert.equal(folderVerdict(cwd, { override, agentDir }).trusted, said);
    }
  }
});
