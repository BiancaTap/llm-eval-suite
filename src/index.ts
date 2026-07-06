/**
 * Public authoring API. Your `*.eval.ts` files import from here.
 *
 *   import { defineEval, structure, tone, noHallucination } from '../src';
 *   export default [ defineEval({ ... }) ];
 */
export { defineEval } from './define';
export {
  structure,
  language,
  required,
  forbidden,
  matches,
  json,
  check,
  tone,
  factualConsistency,
  noHallucination,
  rubric,
} from './checks';
export type { EvalCase, Check, CheckResult, EvalContext } from './types';
