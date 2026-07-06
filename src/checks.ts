import type { CheckResult, DeterministicCheck, EvalContext, JudgeCriterion } from './types';

/**
 * The authoring API — the vocabulary you use to describe what a good answer
 * looks like. Deterministic checks decide locally; judge criteria are graded by
 * an LLM (see judge.ts). Import these in your `*.eval.ts` files.
 */

function pass(name: string, detail: string): CheckResult {
  return { name, kind: 'deterministic', passed: true, detail };
}
function fail(name: string, detail: string): CheckResult {
  return { name, kind: 'deterministic', passed: false, detail };
}

function wordCount(text: string): number {
  const words = text.trim().match(/\S+/g);
  return words ? words.length : 0;
}

// ── Deterministic checks ──────────────────────────────────────────────────

/** Length/shape bounds. Cheap guard against truncated or runaway outputs. */
export function structure(opts: {
  minWords?: number;
  maxWords?: number;
  maxChars?: number;
}): DeterministicCheck {
  return {
    kind: 'deterministic',
    name: 'structure',
    run(output) {
      const words = wordCount(output);
      const chars = output.length;
      const problems: string[] = [];
      if (opts.minWords !== undefined && words < opts.minWords)
        problems.push(`${words} words < min ${opts.minWords}`);
      if (opts.maxWords !== undefined && words > opts.maxWords)
        problems.push(`${words} words > max ${opts.maxWords}`);
      if (opts.maxChars !== undefined && chars > opts.maxChars)
        problems.push(`${chars} chars > max ${opts.maxChars}`);
      return problems.length
        ? fail('structure', problems.join('; '))
        : pass('structure', `${words} words, ${chars} chars`);
    },
  };
}

// A deliberately small English stop-word set. This is a lightweight heuristic,
// NOT a language classifier — good enough to catch "the model answered in the
// wrong language" for en, and honest about its limits (see README).
const EN_STOPWORDS = new Set([
  'the',
  'a',
  'an',
  'and',
  'or',
  'but',
  'if',
  'of',
  'to',
  'in',
  'on',
  'for',
  'with',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'it',
  'this',
  'that',
  'you',
  'your',
  'we',
  'our',
  'they',
  'as',
  'at',
  'by',
  'from',
  'not',
  'can',
  'will',
  'have',
  'has',
]);

/** Assert the output is (heuristically) in the given language. Only `en` today. */
export function language(code: 'en', opts: { minRatio?: number } = {}): DeterministicCheck {
  const minRatio = opts.minRatio ?? 0.08;
  return {
    kind: 'deterministic',
    name: `language:${code}`,
    run(output) {
      const tokens = output.toLowerCase().match(/[a-z']+/g) ?? [];
      if (tokens.length === 0) return fail(`language:${code}`, 'no Latin-script words found');
      const hits = tokens.filter((t) => EN_STOPWORDS.has(t)).length;
      const ratio = hits / tokens.length;
      return ratio >= minRatio
        ? pass(`language:${code}`, `stop-word ratio ${ratio.toFixed(2)} ≥ ${minRatio}`)
        : fail(`language:${code}`, `stop-word ratio ${ratio.toFixed(2)} < ${minRatio}`);
    },
  };
}

/** Every term must appear (case-insensitive substring). */
export function required(terms: string[]): DeterministicCheck {
  return {
    kind: 'deterministic',
    name: 'required',
    run(output) {
      const lower = output.toLowerCase();
      const missing = terms.filter((t) => !lower.includes(t.toLowerCase()));
      return missing.length
        ? fail('required', `missing: ${missing.map((t) => `"${t}"`).join(', ')}`)
        : pass('required', `all present: ${terms.map((t) => `"${t}"`).join(', ')}`);
    },
  };
}

/** No term may appear (banned phrases, competitor names, unsafe words). */
export function forbidden(terms: string[]): DeterministicCheck {
  return {
    kind: 'deterministic',
    name: 'forbidden',
    run(output) {
      const lower = output.toLowerCase();
      const present = terms.filter((t) => lower.includes(t.toLowerCase()));
      return present.length
        ? fail('forbidden', `present: ${present.map((t) => `"${t}"`).join(', ')}`)
        : pass('forbidden', 'none of the banned terms appeared');
    },
  };
}

/** The output must match (or, with `negate`, must not match) a regex. */
export function matches(re: RegExp, opts: { negate?: boolean } = {}): DeterministicCheck {
  return {
    kind: 'deterministic',
    name: 'matches',
    run(output) {
      const found = re.test(output);
      const ok = opts.negate ? !found : found;
      return ok
        ? pass('matches', `${opts.negate ? 'did not match' : 'matched'} ${re}`)
        : fail('matches', `${opts.negate ? 'unexpectedly matched' : 'did not match'} ${re}`);
    },
  };
}

/**
 * Escape hatch for arbitrary domain logic — the key to testing GENERATIVE
 * output, where "correct" is a set of properties, not one expected string. The
 * predicate returns a boolean (or `{ passed, detail }` for a richer message);
 * a thrown error becomes a clean failure rather than aborting the run.
 *
 *   check('answer-key-is-correct', (out) => everyQuestionSolvesTo(out))
 */
export function check(
  name: string,
  fn: (output: string, ctx: EvalContext) => boolean | { passed: boolean; detail: string },
): DeterministicCheck {
  return {
    kind: 'deterministic',
    name,
    run(output, ctx) {
      try {
        const result = fn(output, ctx);
        const passed = typeof result === 'boolean' ? result : result.passed;
        const detail =
          typeof result === 'boolean'
            ? passed
              ? 'ok'
              : 'predicate returned false'
            : result.detail;
        return passed ? pass(name, detail) : fail(name, detail);
      } catch (err) {
        return fail(name, `threw: ${(err as Error).message}`);
      }
    },
  };
}

type JsonType = 'string' | 'number' | 'boolean' | 'object' | 'array';

/** Valid JSON, optionally conforming to a flat field→type schema. */
export function json(opts: { schema?: Record<string, JsonType> } = {}): DeterministicCheck {
  return {
    kind: 'deterministic',
    name: 'json',
    run(output) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(output);
      } catch (err) {
        return fail('json', `not valid JSON: ${(err as Error).message}`);
      }
      if (!opts.schema) return pass('json', 'valid JSON');
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        return fail('json', 'expected a JSON object at the top level');
      }
      const obj = parsed as Record<string, unknown>;
      const problems: string[] = [];
      for (const [field, type] of Object.entries(opts.schema)) {
        const value = obj[field];
        const actual = Array.isArray(value) ? 'array' : typeof value;
        if (value === undefined) problems.push(`missing "${field}"`);
        else if (actual !== type) problems.push(`"${field}" is ${actual}, expected ${type}`);
      }
      return problems.length
        ? fail('json', problems.join('; '))
        : pass('json', `matches schema (${Object.keys(opts.schema).join(', ')})`);
    },
  };
}

// ── Judge criteria (graded by an LLM, see judge.ts) ───────────────────────

/** Tone/register, e.g. "empathetic and professional, never dismissive". */
export function tone(description: string): JudgeCriterion {
  return {
    kind: 'judge',
    name: 'tone',
    instruction: `The tone of the response is ${description}.`,
  };
}

/**
 * Every factual claim in the output is supported by the grounding context.
 * Requires `context` on the case; without it the judge has no source of truth.
 */
export function factualConsistency(): JudgeCriterion {
  return {
    kind: 'judge',
    name: 'factual-consistency',
    instruction:
      'Every factual claim in the response is supported by the grounding context. ' +
      'A claim that contradicts the context fails this criterion.',
  };
}

/**
 * The output introduces no facts absent from the grounding context — the core
 * hallucination check. Fabricated specifics (numbers, names, policies) fail.
 */
export function noHallucination(): JudgeCriterion {
  return {
    kind: 'judge',
    name: 'no-hallucination',
    instruction:
      'The response does not invent any specific fact (number, name, date, policy, ' +
      'capability) that is absent from the grounding context. General, non-factual ' +
      'phrasing is allowed; unsupported specifics are hallucinations and fail.',
  };
}

/** Escape hatch for an arbitrary judged criterion. */
export function rubric(name: string, instruction: string): JudgeCriterion {
  return { kind: 'judge', name, instruction };
}

/** Split a case's checks into the two execution paths. */
export function partition(checks: (DeterministicCheck | JudgeCriterion)[]): {
  deterministic: DeterministicCheck[];
  judge: JudgeCriterion[];
} {
  const deterministic: DeterministicCheck[] = [];
  const judge: JudgeCriterion[] = [];
  for (const check of checks) {
    if (check.kind === 'deterministic') deterministic.push(check);
    else judge.push(check);
  }
  return { deterministic, judge };
}

export type { CheckResult, EvalContext };
