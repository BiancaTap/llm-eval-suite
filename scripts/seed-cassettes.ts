/**
 * Seeds the committed sample cassettes OFFLINE — no API key, no network.
 *
 * It runs the real runner in `record` mode but swaps the network caller for a
 * stub that returns each case's `sample` output (and, for judge calls, a
 * representative verdict). Because it drives the actual runner, the cassette
 * keys and filenames are byte-identical to what `npm run eval` will look up on
 * replay. `npm run eval:record` (with OPENAI_API_KEY) later overwrites these
 * with genuine API responses; the sample cassettes just make the repo run green
 * out of the box — the same role committed baseline images play in a visual suite.
 */
import type { EvalCase } from '../src/types';

process.env.EVAL_MODE = 'record';

const { discoverCases } = await import('../src/discover');
const { setLiveCaller } = await import('../src/provider/openai');
const { runAll } = await import('../src/runner');

const cases = await discoverCases();
const byName = new Map(cases.map((c) => [c.name, c]));

setLiveCaller(async (req) => {
  const sep = req.label.indexOf(':');
  const kind = req.label.slice(0, sep);
  const name = req.label.slice(sep + 1);
  const evalCase = byName.get(name);
  if (!evalCase) throw new Error(`seed: no case named "${name}"`);

  if (kind === 'gen') {
    if (evalCase.sample === undefined) {
      throw new Error(`seed: case "${name}" needs a \`sample\` to record a cassette`);
    }
    return { content: evalCase.sample };
  }

  // Judge call: read the criteria out of the payload and return a plausible
  // verdict. For a negative case, fail the factual criteria (that's the planted
  // bug the harness is supposed to catch); pass everything else.
  const payload = JSON.parse(req.messages[req.messages.length - 1]!.content) as {
    criteria: { name: string; instruction: string }[];
  };
  // Representative, criterion-specific reasons so the replayed output reads like
  // a real recording (a genuine `eval:record` produces varied prose like this).
  const PASS: Record<string, string> = {
    tone: 'Warm and professional without being dismissive.',
    'factual-consistency': 'Every claim traces back to the grounding context.',
    'no-hallucination': 'Introduces no unsupported specifics.',
  };
  const FAIL: Record<string, string> = {
    'factual-consistency': 'States a specific fact the grounding context does not support.',
    'no-hallucination': 'Invents specifics (a "60-day money-back guarantee" and a phone line).',
  };
  const results = payload.criteria.map((c) => {
    const factual = c.name === 'factual-consistency' || c.name === 'no-hallucination';
    if (evalCase.expect === 'fail' && factual) {
      return {
        name: c.name,
        pass: false,
        score: 0.9,
        reason: FAIL[c.name] ?? 'Fails the criterion.',
      };
    }
    return {
      name: c.name,
      pass: true,
      score: 0.95,
      reason: PASS[c.name] ?? 'Satisfies the criterion given the grounding context.',
    };
  });
  return { content: JSON.stringify({ results }) };
});

const results = await runAll(cases as EvalCase[]);
const negatives = results.filter((r) => r.expected === 'fail').length;
console.log(
  `Seeded cassettes for ${results.length} cases ` +
    `(${negatives} negative). Wrote to evals/__cassettes__/.`,
);
console.log('Run `npm run eval` to replay them.');
