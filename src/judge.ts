import { config } from './config';
import { chat } from './provider/openai';
import type { CheckResult, EvalContext, JudgeCriterion } from './types';

/**
 * LLM-as-judge. The fuzzy criteria — tone, factual consistency, hallucination —
 * can't be decided by a regex, so a separate model grades them. Two design
 * choices keep this trustworthy in a test suite:
 *
 *  1. One call per case grades ALL judge criteria at once (cheaper, and the
 *     judge sees them together). The request/response is recorded like any other
 *     LLM call, so the verdict is deterministic on replay.
 *  2. The judge is told the grounding context is the ONLY source of truth, and
 *     to default to FAIL when unsure — a judge biased toward passing would
 *     defeat the point of the suite.
 */

const JUDGE_SYSTEM = [
  'You are a strict evaluation judge for automated tests.',
  'You are given an LLM `output`, an optional grounding `context`, and a list of',
  '`criteria`. Grade each criterion independently.',
  '',
  'Rules:',
  '- The `context` is the ONLY source of truth. Treat any specific fact in the',
  '  output that is not supported by the context as a hallucination.',
  '- If `context` is null, do not invent one; judge factual criteria on whether',
  '  the output avoids unsupported specifics.',
  '- Be strict. When genuinely unsure whether a criterion is met, fail it.',
  '- `score` is your confidence in the verdict from 0 to 1.',
  '',
  'Respond with ONLY this JSON, one entry per criterion, same `name`s:',
  '{"results":[{"name":string,"pass":boolean,"score":number,"reason":string}]}',
].join('\n');

interface JudgePayload {
  output: string;
  context: string | null;
  criteria: { name: string; instruction: string }[];
}

interface JudgeVerdict {
  name: string;
  pass: boolean;
  score: number;
  reason: string;
}

/** Build the exact user-message string the judge grades (also used by the seeder). */
export function judgePayload(
  output: string,
  ctx: EvalContext,
  criteria: JudgeCriterion[],
): JudgePayload {
  return {
    output,
    context: ctx.context ?? null,
    criteria: criteria.map((c) => ({ name: c.name, instruction: c.instruction })),
  };
}

export async function runJudge(
  caseName: string,
  output: string,
  ctx: EvalContext,
  criteria: JudgeCriterion[],
): Promise<CheckResult[]> {
  const payload = judgePayload(output, ctx, criteria);
  const { content } = await chat({
    model: config.judgeModel,
    temperature: 0,
    responseFormat: 'json_object',
    label: `judge:${caseName}`,
    messages: [
      { role: 'system', content: JUDGE_SYSTEM },
      { role: 'user', content: JSON.stringify(payload, null, 2) },
    ],
  });

  let verdicts: JudgeVerdict[];
  try {
    const parsed = JSON.parse(content) as { results?: JudgeVerdict[] };
    if (!Array.isArray(parsed.results)) throw new Error('missing "results" array');
    verdicts = parsed.results;
  } catch (err) {
    // A malformed judge response fails every judged criterion loudly rather
    // than silently passing — a broken judge must never look like a green suite.
    return criteria.map((c) => ({
      name: c.name,
      kind: 'judge' as const,
      passed: false,
      detail: `judge returned unparseable output: ${(err as Error).message}`,
    }));
  }

  const byName = new Map(verdicts.map((v) => [v.name, v]));
  return criteria.map((c) => {
    const v = byName.get(c.name);
    if (!v) {
      return {
        name: c.name,
        kind: 'judge' as const,
        passed: false,
        detail: 'judge did not return a verdict for this criterion',
      };
    }
    return {
      name: c.name,
      kind: 'judge' as const,
      passed: v.pass,
      score: v.score,
      detail: v.reason,
    };
  });
}
