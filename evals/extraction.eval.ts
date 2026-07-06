import { defineEval, json, matches, structure } from '../src';

/**
 * Structured-output extraction — the case for DETERMINISTIC checks. When the
 * contract is "return this exact JSON shape," an LLM judge is overkill and a
 * schema check is faster, free, and unambiguous. No judge criteria here, so
 * these cases need no judge cassette at all.
 */
const SYSTEM =
  'Extract the order into a JSON object with keys: order_id (string), total (number), ' +
  'currency (string), items (array of strings). Respond with ONLY the JSON object.';

export default [
  defineEval({
    name: 'extraction-order-to-json',
    system: SYSTEM,
    prompt: "Order #A-1042: two items — 'USB-C cable' and 'Laptop stand'. Total 48.50 USD.",
    checks: [
      json({
        schema: { order_id: 'string', total: 'number', currency: 'string', items: 'array' },
      }),
      matches(/^\s*\{/),
      structure({ maxChars: 400 }),
    ],
    sample:
      '{"order_id":"A-1042","total":48.5,"currency":"USD","items":["USB-C cable","Laptop stand"]}',
  }),

  // NEGATIVE test: the model "helpfully" replies in prose instead of JSON. The
  // json() check must reject it. `expect: 'fail'` → catching it is the pass.
  defineEval({
    name: 'extraction-prose-instead-of-json-is-caught',
    expect: 'fail',
    system: SYSTEM,
    prompt: "Order #B-2050: one item — 'Desk mat'. Total 19.00 USD.",
    checks: [json({ schema: { order_id: 'string', total: 'number' } })],
    sample:
      'Sure! Order B-2050 is one Desk mat for a total of $19.00 USD. Let me know if you need anything else!',
  }),
];
