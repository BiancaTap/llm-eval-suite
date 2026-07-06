import type { EvalCase } from './types';

/** Identity helper that gives eval authors type-checking and editor completion. */
export function defineEval(evalCase: EvalCase): EvalCase {
  return evalCase;
}
