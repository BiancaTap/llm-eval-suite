import { config } from './config';
import { partition } from './checks';
import { runJudge } from './judge';
import { chat } from './provider/openai';
import type { CaseResult, CheckResult, EvalCase, EvalContext } from './types';

/**
 * Executes one case end to end:
 *   1. get the model-under-test output (replayed or live),
 *   2. run every deterministic check locally,
 *   3. run all judge criteria in a single grading call,
 * and folds the results into one pass/fail verdict. Any thrown error (e.g. a
 * missing cassette) becomes a failed synthetic check so one broken case never
 * aborts the whole run.
 */
async function generate(evalCase: EvalCase): Promise<{ output: string; replayed: boolean }> {
  const messages = [
    ...(evalCase.system ? [{ role: 'system' as const, content: evalCase.system }] : []),
    { role: 'user' as const, content: evalCase.prompt },
  ];
  const { content, replayed } = await chat({
    model: evalCase.model ?? config.model,
    temperature: evalCase.temperature ?? 0,
    responseFormat: 'text',
    label: `gen:${evalCase.name}`,
    messages,
  });
  return { output: content, replayed };
}

export async function runCase(evalCase: EvalCase): Promise<CaseResult> {
  const started = hrNow();
  const ctx: EvalContext = { prompt: evalCase.prompt, context: evalCase.context };
  const { deterministic, judge } = partition(evalCase.checks);

  let output = '';
  let replayed = false;
  let infraError = false;
  const checks: CheckResult[] = [];

  try {
    const generated = await generate(evalCase);
    output = generated.output;
    replayed = generated.replayed;

    for (const check of deterministic) {
      checks.push(check.run(output, ctx));
    }
    if (judge.length > 0) {
      checks.push(...(await runJudge(evalCase.name, output, ctx, judge)));
    }
  } catch (err) {
    infraError = true;
    checks.push({
      name: 'run',
      kind: 'deterministic',
      passed: false,
      detail: (err as Error).message,
    });
  }

  const expected = evalCase.expect ?? 'pass';
  const allChecksPassed = checks.length > 0 && checks.every((c) => c.passed);
  // A negative test passes when it correctly flags something — UNLESS the run
  // itself errored (missing cassette, network), which is never a valid "catch".
  const passed = infraError ? false : expected === 'fail' ? !allChecksPassed : allChecksPassed;

  return {
    name: evalCase.name,
    output,
    checks,
    passed,
    expected,
    replayed,
    durationMs: Math.round(hrNow() - started),
  };
}

export async function runAll(cases: EvalCase[]): Promise<CaseResult[]> {
  const results: CaseResult[] = [];
  // Sequential on purpose: keeps console output ordered and stays comfortably
  // under free-tier rate limits when recording/live. The suites are small.
  for (const evalCase of cases) {
    results.push(await runCase(evalCase));
  }
  return results;
}

function hrNow(): number {
  return Number(process.hrtime.bigint() / 1_000_000n);
}
