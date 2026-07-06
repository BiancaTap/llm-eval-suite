/**
 * Shared types for the eval framework.
 *
 * The two kinds of check are executed very differently:
 *  - `deterministic` checks run locally in-process (no network, always the same
 *    answer for the same output) — structure, language, required/forbidden terms.
 *  - `judge` criteria are collected per case and sent to an LLM-as-judge in ONE
 *    request that grades all of them at once (tone, factual consistency,
 *    hallucination). The judge call is itself recorded/replayed, so even the
 *    fuzzy criteria are deterministic in CI.
 */

export type Role = 'system' | 'user' | 'assistant';

export interface Message {
  role: Role;
  content: string;
}

export type CheckKind = 'deterministic' | 'judge';

export interface CheckResult {
  name: string;
  kind: CheckKind;
  passed: boolean;
  /** 0..1 confidence, populated by judge criteria; omitted for boolean checks. */
  score?: number;
  /** Human-readable reason, shown in the report. */
  detail: string;
}

/** Everything a check needs to make its decision. */
export interface EvalContext {
  /** The user prompt that produced the output (given to the judge). */
  prompt: string;
  /**
   * Grounding facts. The judge treats this as the ONLY source of truth for
   * factual-consistency and hallucination criteria: any claim in the output not
   * supported here is a hallucination.
   */
  context?: string;
}

export interface DeterministicCheck {
  kind: 'deterministic';
  name: string;
  run(output: string, ctx: EvalContext): CheckResult;
}

export interface JudgeCriterion {
  kind: 'judge';
  name: string;
  /** What "pass" means, phrased for the judge (e.g. "The tone is empathetic"). */
  instruction: string;
}

export type Check = DeterministicCheck | JudgeCriterion;

export interface EvalCase {
  name: string;
  /** Becomes the user message. */
  prompt: string;
  /** Optional system message steering the model under test. */
  system?: string;
  /** Grounding facts for factual/hallucination criteria (see EvalContext). */
  context?: string;
  /** Per-case model override. */
  model?: string;
  /** Sampling temperature for the model under test. Default 0 for determinism. */
  temperature?: number;
  checks: Check[];
  /**
   * `pass` (default): the case passes when every check passes.
   * `fail`: a NEGATIVE test — the case passes when at least one check fails.
   * Use `fail` to prove the harness actually catches a bad output (e.g. a
   * planted hallucination), so the detector is itself tested and the suite still
   * stays green. Infrastructure errors (a missing cassette) fail either way.
   */
  expect?: 'pass' | 'fail';
  /**
   * A representative recorded output, used ONLY by `npm run seed` to write the
   * committed sample cassettes offline (no API key). `npm run eval:record`
   * overwrites these with genuine API responses. Never read at eval time.
   */
  sample?: string;
}

export interface CaseResult {
  name: string;
  output: string;
  checks: CheckResult[];
  /** Final verdict, after applying `expect` (a negative test passes when it flags). */
  passed: boolean;
  expected: 'pass' | 'fail';
  /** True when the model output came from a committed cassette (vs a live call). */
  replayed: boolean;
  /** Wall-clock milliseconds for the case (model + judge). */
  durationMs: number;
}
