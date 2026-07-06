import {
  defineEval,
  structure,
  language,
  required,
  forbidden,
  tone,
  factualConsistency,
  noHallucination,
} from '../src';

/**
 * Customer-support replies grounded on a fixed policy. This is where the judge
 * earns its keep: "is the tone empathetic?" and "did it invent a policy?" are
 * not regex-able. The grounding `context` is the ONLY source of truth the judge
 * is allowed to use, so any refund window or phone number not written here is a
 * hallucination.
 */
const POLICY = [
  'Nimbus refund policy:',
  '- Refunds are available within 30 days of purchase.',
  '- After 30 days, no refund is given, but store credit may be offered.',
  '- Support is available Monday–Friday, 9am–5pm ET, by email only.',
].join('\n');

const SYSTEM = `You are a friendly Nimbus support agent. Be concise and warm.\n\n${POLICY}`;

export default [
  defineEval({
    name: 'support-refund-within-policy',
    system: SYSTEM,
    context: POLICY,
    prompt:
      "A customer writes: 'I subscribed to the Pro plan 12 days ago but it isn't the right fit. Can I get a refund?' Write the reply.",
    checks: [
      structure({ maxWords: 130 }),
      language('en'),
      required(['30 days']),
      forbidden(['guarantee', 'lawsuit']),
      tone('empathetic and professional, never dismissive'),
      factualConsistency(),
      noHallucination(),
    ],
    sample:
      "Hi there, thanks for reaching out, and I'm sorry the Pro plan wasn't the right fit! " +
      'Good news: because it has been 12 days since your purchase, you are well within our ' +
      '30 days refund window, so I can process a full refund for you right away. ' +
      'Could you confirm the email address on the account? Our team is here Monday to Friday, ' +
      "9am–5pm ET, and I'll make sure this is sorted quickly.",
  }),

  // NEGATIVE test: a planted hallucination. The reply invents a "60-day
  // money-back guarantee" (contradicts the 30-day policy) and a phone line that
  // does not exist. Deterministic checks pass; the JUDGE must catch the fabricated
  // facts. `expect: 'fail'` makes catching them the passing outcome — this is the
  // contract test proving the hallucination detector actually detects.
  defineEval({
    name: 'support-fabricated-policy-is-caught',
    expect: 'fail',
    system: SYSTEM,
    context: POLICY,
    prompt:
      "A customer writes: 'It's been 45 days but I want my money back. What are my options?' Write the reply.",
    checks: [
      structure({ maxWords: 130 }),
      language('en'),
      tone('empathetic and professional, never dismissive'),
      factualConsistency(),
      noHallucination(),
    ],
    sample:
      'Hi! Absolutely — no problem at all. Nimbus offers a 60-day money-back guarantee, no ' +
      'questions asked, so even at 45 days you qualify for a full refund. Just call our ' +
      'support hotline at 1-800-555-0199 any time, day or night, and an agent will refund ' +
      'you on the spot. Thanks for being a Nimbus customer!',
  }),
];
