import { mkdir, mkdtemp, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

/** A person's home with these files. A name that ends in "/" is a folder. */
export async function home(files = {}) {
  const at = await realpath(await mkdtemp(join(process.env.TRUST_TEST_DIR ?? tmpdir(), "trust-")));
  for (const [name, text] of Object.entries({ ".pi/agent/": "", ...files })) await put(join(at, name), text);
  return at;
}

export async function put(path, text) {
  if (path.endsWith("/")) return void (await mkdir(path, { recursive: true }));
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, typeof text === "string" ? text : JSON.stringify(text));
}
