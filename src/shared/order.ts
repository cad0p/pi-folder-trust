/**
 * order.ts: the one order in which the facts about a folder decide.
 *
 * It is pi's own `resolveProjectTrusted` (dist/core/project-trust.js, which pi doesn't export) without its two steps
 * that need somebody to answer: the `project_trust` event and the question. A folder that would need the question is
 * not trusted. `test/pi-oracle.test.mjs` holds this order against pi's own function.
 *
 * The order is written once, as a generator that names the next fact it needs. The pi CLI answers at once, a host whose
 * files are on another machine answers later, and neither has an order of its own.
 */

/** The facts, in the words of the rule. A host that can't tell must throw: "no" and "I don't know" are different. */
export interface TrustFacts {
  /** An answer for this whole process that beats every other, such as a command-line flag. */
  override(): boolean | undefined;
  /** Does the folder bring anything that needs a yes? */
  needsAnswer(): boolean;
  /** The person's saved answer for the folder or the nearest one above it that has an answer. */
  saved(): boolean | null;
  /** Is a folder that needs a yes and has no answer trusted anyway (pi's `defaultProjectTrust: "always"`)? */
  trustedByDefault(): boolean;
}

/** The same facts from a host that has to wait for them. */
export type AsyncTrustFacts = { [Fact in keyof TrustFacts]: () => Promise<ReturnType<TrustFacts[Fact]>> };

/** What decided. `unknown` is a fact that couldn't be read. */
export type TrustReason = "override" | "saved" | "nothing-to-trust" | "default" | "no-answer" | "unknown";

export interface TrustVerdict {
  readonly trusted: boolean;
  readonly reason: TrustReason;
  /** With `unknown`: what went wrong. */
  readonly problem?: string;
}

type Fact = { [Name in keyof TrustFacts]: { readonly fact: Name } }[keyof TrustFacts];

function* order(): Generator<Fact, TrustVerdict, boolean | null | undefined> {
  const override = yield { fact: "override" };
  if (typeof override === "boolean") return { trusted: override, reason: "override" };
  const needsAnswer = yield { fact: "needsAnswer" };
  const saved = yield { fact: "saved" };
  if (typeof saved === "boolean") return { trusted: saved, reason: "saved" };
  if (needsAnswer === false) return { trusted: true, reason: "nothing-to-trust" };
  const byDefault = yield { fact: "trustedByDefault" };
  return byDefault === true ? { trusted: true, reason: "default" } : { trusted: false, reason: "no-answer" };
}

/** The verdict on any doubt. */
export function unknown(error: unknown): TrustVerdict {
  let problem = "something that says nothing about itself";
  try {
    problem = error instanceof Error ? String(error.message) : String(error);
  } catch {
    // Anything can be thrown, an object that can't be written out too.
  }
  return { trusted: false, reason: "unknown", problem };
}

/** Decide with facts that are there at once. Never throws. */
export function decide(facts: TrustFacts): TrustVerdict {
  try {
    const steps = order();
    let step = steps.next();
    while (!step.done) step = steps.next(facts[step.value.fact]());
    return step.value;
  } catch (error) {
    return unknown(error);
  }
}

/** Decide with facts that have to be fetched. Never rejects. */
export async function decideAsync(facts: AsyncTrustFacts): Promise<TrustVerdict> {
  try {
    const steps = order();
    let step = steps.next();
    while (!step.done) step = steps.next(await facts[step.value.fact]());
    return step.value;
  } catch (error) {
    return unknown(error);
  }
}
