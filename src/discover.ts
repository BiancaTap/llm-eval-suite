import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { EvalCase } from './types';

/**
 * Load every `*.eval.ts` under `evals/`. Each file default-exports an array of
 * cases (from `defineEval`). Kept dead simple: one directory, one naming
 * convention, no config file.
 */
export async function discoverCases(dir = resolve(process.cwd(), 'evals')): Promise<EvalCase[]> {
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.eval.ts'))
    .sort();

  const cases: EvalCase[] = [];
  for (const file of files) {
    const mod = (await import(pathToFileURL(join(dir, file)).href)) as { default?: EvalCase[] };
    if (!Array.isArray(mod.default)) {
      throw new Error(`${file} must default-export an array of eval cases`);
    }
    cases.push(...mod.default);
  }

  const names = cases.map((c) => c.name);
  const dupes = names.filter((n, i) => names.indexOf(n) !== i);
  if (dupes.length) {
    throw new Error(`duplicate case names (they key cassettes): ${[...new Set(dupes)].join(', ')}`);
  }
  return cases;
}
