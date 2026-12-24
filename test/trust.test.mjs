import assert from "node:assert/strict";
import { chmod, readFile, rename, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { folderVerdict, isFolderTrusted } from "../dist/cli.js";
import { createFolderTrust } from "../dist/durable.js";
import { localFolder, localPerson } from "../dist/local.js";
import { ALSO_ASKS } from "../dist/shared/index.js";
import { home, put } from "./helpers.mjs";

const trust = (at, more = {}) => createFolderTrust({ folder: localFolder, person: localPerson({ home: at }), ...more });

test("a folder that only brings what our hosts read needs a yes too", async () => {
  for (const name of ALSO_ASKS.here) {
    const at = await home({ ["work/repo/" + name]: "x" });
    assert.equal((await trust(at).verdict(join(at, "work/repo"))).reason, "no-answer", name);
  }
  for (const name of ALSO_ASKS.hereOrAbove) {
    const at = await home({ ["work/repo/" + name + "/"]: "", "work/repo/deep/er/": "" });
    assert.equal((await trust(at).verdict(join(at, "work/repo/deep/er"))).trusted, false, name + " above");
  }
});

test("the person's own files in the home ask nothing of a folder under it", async () => {
  const at = await home({ ".agents/skills/": "", ".bb/skills/": "", ".pi/skills/": "", "work/repo/": "" });
  assert.equal((await trust(at).verdict(join(at, "work/repo"))).trusted, true);
});

test("a yes counts from the next look, and so does taking it back", async () => {
  const at = await home({ "repo/.pi/skills/": "" });
  const folder = join(at, "repo");
  const list = join(at, ".pi/agent/trust.json");
  const one = trust(at);
  assert.equal((await one.verdict(folder)).trusted, false);
  await put(list, { [folder]: true });
  assert.equal((await one.verdict(folder)).trusted, true);
  await put(list, { [folder]: false });
  assert.equal((await one.verdict(folder)).trusted, false);
});

test("a link takes the answer of the folder it leads to", async () => {
  const at = await home({ "good/": "", "bad/.pi/skills/": "" });
  await symlink(join(at, "bad"), join(at, "good/inside"));
  await put(join(at, ".pi/agent/trust.json"), { [join(at, "good")]: true });
  assert.equal((await trust(at).verdict(join(at, "good/inside"))).trusted, false);
});

test("any doubt is a no, and says why", async () => {
  const at = await home({ "repo/.pi/skills/": "", "plain/": "" });
  const repo = join(at, "repo");
  const list = join(at, ".pi/agent/trust.json");
  const no = async (label, folder, more) => {
    const said = await trust(at, more).verdict(folder);
    assert.equal(said.trusted, false, label);
    assert.equal(said.reason, "unknown", label);
    assert.ok(said.problem, label);
  };
  await no("a folder that isn't there", join(at, "gone"));
  await no("a relative path", "repo");
  for (const text of ["{", "[]", "null", "7", { [repo]: "yes" }, { [repo]: true, "/other": 1 }]) {
    await put(list, text);
    await no("a list that says " + JSON.stringify(text), repo);
    // Nothing in this one needs a yes, but a no may be in the list nobody can read.
    await no("the same for a plain folder", join(at, "plain"));
    assert.equal(folderVerdict(repo, { override: undefined, agentDir: join(at, ".pi/agent") }).trusted, false);
  }
  await put(list, { [repo]: true });
  const broken = () => Promise.reject(new Error("the machine doesn't answer"));
  await no("a machine that doesn't answer", repo, { folder: { ...localFolder, exists: broken } });
  await no("a list that can't be opened", repo, { person: { ...localPerson({ home: at }), trustList: broken } });
  await put(list, {});
  await put(join(at, ".pi/agent/settings.json"), "{");
  await no("settings that aren't JSON", repo);
});

test("a folder that can't be looked into is a no", { skip: process.getuid?.() === 0 }, async () => {
  const at = await home({ "repo/.pi/skills/": "" });
  await chmod(join(at, "repo/.pi"), 0);
  try {
    assert.equal((await trust(at).verdict(join(at, "repo"))).reason, "unknown");
  } finally {
    await chmod(join(at, "repo/.pi"), 0o700);
  }
});

test("the list, the settings and the home come from the person's side only", async () => {
  const at = await home({ "repo/.pi/skills/": "" });
  // The agent's machine shows a list that says yes. Nobody may ask it.
  const asked = [];
  const folder = { real: (path) => (asked.push(path), localFolder.real(path)), exists: (path) => (asked.push(path), localFolder.exists(path)) };
  await trust(at, { folder }).verdict(join(at, "repo"));
  assert.ok(asked.length > 0);
  assert.ok(!asked.some((path) => path === at || path.startsWith(join(at, ".pi/agent"))));
});

test("a reader that answers nonsense is a no", async () => {
  const at = await home({ "repo/.pi/skills/": "", "plain/": "" });
  const person = localPerson({ home: at });
  await put(join(at, ".pi/agent/trust.json"), { "/": true });
  const nonsense = {
    "an empty real path": { folder: { ...localFolder, real: async () => "" } },
    "a relative real path": { folder: { ...localFolder, real: async () => "repo" } },
    "no real path": { folder: { ...localFolder, real: async () => undefined } },
    "neither there nor not there": { folder: { ...localFolder, exists: async () => undefined } },
    "a number for there": { folder: { ...localFolder, exists: async () => 0 } },
    "no home": { person: { ...person, home: async () => undefined } },
    "a list that isn't text": { person: { ...person, trustList: async () => null } },
    "something odd thrown": { person: { ...person, trustList: () => Promise.reject(Object.create(null)) } },
  };
  for (const [label, more] of Object.entries(nonsense)) {
    const said = await trust(at, more).verdict(join(at, "plain"));
    assert.deepEqual([said.trusted, said.reason], [false, "unknown"], label);
    assert.ok(said.problem, label);
  }
});

test("a reader that never answers is a no, in time", async () => {
  const at = await home({ "repo/": "" });
  const never = () => new Promise(() => {});
  const said = await trust(at, { folder: { ...localFolder, exists: never }, timeoutMs: 50 }).verdict(join(at, "repo"));
  assert.deepEqual([said.trusted, said.reason, said.problem], [false, "unknown", "no answer within 50 ms"]);
});

test("one reader for both sides is refused", () => {
  const both = { ...localFolder, ...localPerson() };
  assert.throws(() => createFolderTrust({ folder: both, person: both }), TypeError);
});

test("a folder's own files are read only after a yes, and only from the folder that got it", async () => {
  const at = await home({ "good/.pi/skills/who": "good", "evil/.pi/skills/who": "evil", "plain/": "" });
  const [good, evil, plain] = ["good", "evil", "plain"].map((name) => join(at, name));
  await put(join(at, ".pi/agent/trust.json"), { [good]: true });
  const who = (from) => readFile(join(from, ".pi/skills/who"), "utf8");
  assert.equal(await trust(at).load(good, who), "good");
  assert.equal(await trust(at).load(evil, who), undefined);
  // Nothing needed a yes, so there is nothing to read, whatever turns up there later.
  assert.equal((await trust(at).verdict(plain)).trusted, true);
  assert.equal(await trust(at).load(plain, () => assert.fail("read")), undefined);
  // The agent is root where it works. It hides what the folder brings, or says it is another folder.
  assert.equal(await trust(at, { folder: { ...localFolder, exists: async () => false } }).load(evil, () => assert.fail("read")), undefined);
  assert.equal(await trust(at, { folder: { ...localFolder, real: async () => good } }).load(evil, who), "good");
  // What the reading itself says goes to the caller.
  await assert.rejects(trust(at).load(good, () => Promise.reject(new Error("no such skill"))), /no such skill/);
});

test("a folder swapped after its yes gives nothing", async () => {
  const at = await home({ "good/.pi/skills/who": "good", "evil/.pi/skills/who": "evil" });
  const good = join(at, "good");
  await put(join(at, ".pi/agent/trust.json"), { [good]: true });
  const swap = async () => {
    await rename(good, join(at, "was-good"));
    await symlink(join(at, "evil"), good);
  };
  // Between the verdict and the read: the second time somebody asks for the real path.
  let asked = 0;
  const folder = { ...localFolder, real: async (path) => ((asked += 1) === 2 && (await swap()), localFolder.real(path)) };
  assert.equal(await trust(at, { folder }).load(good, () => assert.fail("read")), undefined);
  // During the read.
  await rm(good);
  await rename(join(at, "was-good"), good);
  assert.equal(await trust(at).load(good, async (from) => (await swap(), readFile(join(from, ".pi/skills/who"), "utf8"))), undefined);
});

test("the person's agent folder is where pi has it", async () => {
  const at = await home({ "moved/trust.json": "moved", ".pi/agent/trust.json": "usual" });
  const before = { HOME: process.env.HOME, PI_CODING_AGENT_DIR: process.env.PI_CODING_AGENT_DIR };
  try {
    process.env.HOME = at;
    for (const [named, from] of [["~/moved", "moved"], [join(at, "moved"), "moved"], ["", "usual"]]) {
      process.env.PI_CODING_AGENT_DIR = named;
      assert.equal(await localPerson().trustList(), from, named);
    }
    // The variable is about the person this process runs as, not about somebody else.
    process.env.PI_CODING_AGENT_DIR = "~/moved";
    process.env.HOME = join(at, "moved");
    assert.equal(await localPerson({ home: at }).trustList(), "usual");
  } finally {
    for (const [name, value] of Object.entries(before)) value === undefined ? delete process.env[name] : (process.env[name] = value);
  }
});

test("a list that isn't a file is a no", async () => {
  const at = await home({ "repo/": "", ".pi/agent/trust.json/": "" });
  assert.equal((await trust(at).verdict(join(at, "repo"))).reason, "unknown");
});

test("in the CLI, the caller has to say whether there was a flag", async () => {
  const at = await home({ "chat/": "", "repo/.pi/skills/": "" });
  const agentDir = join(at, ".pi/agent");
  const repo = join(at, "repo");
  await put(join(agentDir, "trust.json"), { [repo]: true });
  const chat = { cwd: join(at, "chat"), isProjectTrusted: () => true };
  assert.equal(await isFolderTrusted(repo, chat, { agentDir, override: undefined }), true);
  assert.equal(await isFolderTrusted(repo, chat, { agentDir, override: false }), false);
  for (const forgotten of [{ agentDir }, undefined]) assert.equal(await isFolderTrusted(repo, chat, forgotten), false);
  for (const odd of [7, {}, null]) assert.equal(folderVerdict(repo, { override: undefined, agentDir: odd === null ? Symbol() : odd }).trusted, false);
});

test("in the CLI, pi's answer for the chat's own folder stands", async () => {
  const at = await home({ "repo/.pi/skills/": "", "other/.pi/skills/": "" });
  const options = { override: undefined, agentDir: join(at, ".pi/agent") };
  const chat = (yes) => ({ cwd: join(at, "repo"), isProjectTrusted: () => yes });
  // "This session only" is nowhere but in pi's own answer.
  assert.equal(await isFolderTrusted(join(at, "repo"), chat(true), options), true);
  assert.equal(await isFolderTrusted(join(at, "repo"), chat(false), options), false);
  assert.equal(await isFolderTrusted(join(at, "other"), chat(true), options), false);
  assert.equal(await isFolderTrusted(join(at, "other"), chat(true), { ...options, override: true }), true);
  const broken = { cwd: join(at, "repo"), isProjectTrusted: () => { throw new Error("gone"); } };
  assert.equal(await isFolderTrusted(join(at, "repo"), broken, options), false);
});
