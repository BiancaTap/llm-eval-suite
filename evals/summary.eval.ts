import { defineEval, structure, language, tone, factualConsistency, noHallucination } from '../src';

/**
 * Faithful summarisation — the classic hallucination surface. The judge checks
 * the summary against the source note (the grounding `context`): every claim
 * must trace back to it, and nothing may be invented.
 */
const NOTE = [
  'Nimbus 3.0 was released on June 2, 2026.',
  'The update adds automatic anomaly detection and cuts average query latency to 142 milliseconds.',
  'It is available to all paid plans at no extra cost.',
].join(' ');

export default [
  defineEval({
    name: 'summary-faithful-to-source',
    context: NOTE,
    prompt: `Summarize the following product note in two sentences, in a neutral tone:\n\n${NOTE}`,
    checks: [
      structure({ minWords: 15, maxWords: 60 }),
      language('en'),
      tone('neutral and informative, not promotional'),
      factualConsistency(),
      noHallucination(),
    ],
    sample:
      'Nimbus 3.0, released on June 2, 2026, introduces automatic anomaly detection and reduces ' +
      'average query latency to 142 milliseconds. The update is available to all paid plans at ' +
      'no additional cost.',
  }),
];
