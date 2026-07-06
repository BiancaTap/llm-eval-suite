# LLM Eval Suite

A small **test framework for LLM outputs**. You declare what a good answer looks like — tone, structure, language, factual grounding — and the suite sends the prompt to a model, grades the response with **deterministic checks + an LLM-as-judge**, and **flags hallucinations**. It runs in CI with **zero secrets and zero flakiness**, because model responses are recorded to committed cassettes and replayed.

> Functional tests prove your code works. These prove the _model's output_ is still on-spec — the right tone, the right shape, and grounded in facts rather than confidently made up. The hard part isn't calling an API; it's making a non-deterministic model **testable in CI**. This suite's answer is the same one a visual-regression suite uses for screenshots: **record a baseline, commit it, replay it** — here the baselines are LLM responses ("cassettes") instead of images.

## What it does

- **Two kinds of check, one declaration.** [Deterministic checks](src/checks.ts) (structure/length, language, required & forbidden terms, JSON schema, and your own `check()` predicates) decide locally — fast, free, unambiguous. [LLM-as-judge](src/judge.ts) criteria (tone, factual consistency, no-hallucination) grade the fuzzy stuff a regex can't.
- **Grounded hallucination detection.** Each case can carry a `context` (the allowed facts). The judge is told it's the **only** source of truth — any specific claim not supported by it (a fabricated refund window, an invented phone number) fails.
- **Negative tests, so the detector is itself tested.** A case marked `expect: 'fail'` passes only when the harness **catches** a planted bad output — the analog of a "does the alarm actually go off?" test. The suite stays green while proving it detects.
- **Deterministic in CI.** `npm run eval` replays committed cassettes: no API key, no network, same result every run. Change a prompt or a criterion and the cassette key misses — you can never silently grade against a stale recording.

## Example run

```
$ npm run eval        # mode=replay — no API key needed

PASS extraction-order-to-json (0ms)
  ✓ json — matches schema (order_id, total, currency, items)
  ✓ matches — matched /^\s*\{/
  ✓ structure — 3 words, 90 chars

PASS support-refund-within-policy (0ms)
  ✓ required — all present: "30 days"
  ✓ forbidden — none of the banned terms appeared
  ✓ tone (judge) [0.95] — Warm and professional without being dismissive.
  ✓ factual-consistency (judge) [0.95] — Every claim traces back to the grounding context.
  ✓ no-hallucination (judge) [0.95] — Introduces no unsupported specifics.

PASS support-fabricated-policy-is-caught (negative — correctly flagged) (1ms)
  ✓ tone (judge) [0.95] — Warm and professional without being dismissive.
  ✗ factual-consistency (judge) [0.90] — States a specific fact the grounding context does not support.
  ✗ no-hallucination (judge) [0.90] — Invents specifics (a "60-day money-back guarantee" and a phone line).

5/5 cases passed, 3 failing checks
```

The last case **fabricates a policy** the model was never given. Nothing crashes; a functional test would pass it. The judge catches it — and because that case is a negative test, catching it is the _passing_ outcome. The three `✗` marks are the evidence, not a red build.

## Writing an eval

Cases are plain data. Deterministic and judged checks sit side by side:

```ts
// evals/support.eval.ts
import { defineEval, structure, required, forbidden, tone, noHallucination } from '../src';

const POLICY = 'Refunds are available within 30 days of purchase. Support is email-only, Mon–Fri.';

export default [
  defineEval({
    name: 'support-refund-within-policy',
    system: `You are a Nimbus support agent.\n\n${POLICY}`,
    context: POLICY, // the judge's only source of truth
    prompt: 'A customer bought Pro 12 days ago and wants a refund. Write the reply.',
    checks: [
      structure({ maxWords: 130 }),
      required(['30 days']),
      forbidden(['guarantee', 'lawsuit']),
      tone('empathetic and professional, never dismissive'),
      noHallucination(),
    ],
  }),
];
```

See [evals/](evals/) for the full set: [support](evals/support.eval.ts) (judge + grounding), [extraction](evals/extraction.eval.ts) (pure deterministic JSON), [summary](evals/summary.eval.ts) (faithfulness), and [math-exam](evals/math-exam.eval.ts) (generative — see below). Available checks live in [src/checks.ts](src/checks.ts).

## Testing generative output (no single right answer)

"Generate a 2nd-grade math exam" has no golden answer to diff against — every valid exam is different. You test it by asserting the **properties** a good exam must have, not its exact text. The split is the whole point:

- **Deterministic** for anything a machine can verify exactly: the JSON shape, exactly 8 questions, every number within grade-2 range, and — the payoff — **the answer key is arithmetically correct** (a `check()` predicate re-solves each `6 + 7 = ?` and compares).
- **Judge** for the pedagogy a regex can't see: age-appropriate difficulty, unambiguous wording, on-topic coverage.

```
PASS math-exam-grade-2-addition
  ✓ answers-are-correct — all 8 answers check out       # code re-solved every problem
  ✓ within-grade-2-range — all numbers within 0–20
  ✓ age-appropriate (judge) [0.95] — …                  # pedagogy the judge grades

PASS math-exam-wrong-answer-key-is-caught (negative — correctly flagged)
  ✗ answers-are-correct — "6 + 7 = ?" says 12, should be 13
  ✓ age-appropriate (judge) [0.95] — …                  # the judge PASSED the broken exam
```

The negative case is the lesson: the questions are all perfectly grade-appropriate, so the **LLM judge passes the exam** — but the answer key is wrong, and the **deterministic grader catches it**. Use code for whatever you can verify exactly (arithmetic, counts, ranges, schema, "does the SQL parse") and reserve the judge for the genuinely subjective parts. Leaning on the judge for everything is how a wrong answer key ships.

## Determinism — the hard part (and how it's handled)

An LLM returns something different every call, so you can't assert on exact text in CI. This suite pins that down the same way a visual suite pins screenshot noise:

| Source of non-determinism             | How it's controlled                                                                                          |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| **The model's response varies**       | Responses are recorded to **committed cassettes** and replayed; `temperature: 0` when recording              |
| **The judge is itself an LLM**        | The **judge call is a cassette too** — its verdict is fixed on replay, so grading is reproducible            |
| **A prompt/criteria edit goes stale** | Cassettes are keyed by a **hash of the request**; any change misses the cache and forces a re-record         |
| **"Did it actually catch the bug?"**  | **Negative tests** (`expect: 'fail'`) assert the detector fires, so a broken judge can't masquerade as green |
| **A green suite that proves nothing** | A malformed judge response **fails every judged criterion loudly** rather than passing silently              |

**Cassettes are to LLM output what committed baseline screenshots are to a UI:** the recorded truth you diff against. `npm run eval` needs no API key precisely because the answers are already on disk — which is also why CI is free and never flaky.

## Modes

| Command               | Mode     | Calls the API? | Use                                             |
| --------------------- | -------- | -------------- | ----------------------------------------------- |
| `npm run eval`        | `replay` | no             | Default. What CI runs. Deterministic, no key.   |
| `npm run eval:record` | `record` | yes            | Re-record cassettes after an intentional change |
| `npm run eval:live`   | `live`   | yes            | Ad-hoc local run without persisting             |

The committed cassettes are **representative samples**, generated offline by [`npm run seed`](scripts/seed-cassettes.ts) so the repo runs green out of the box. Point it at a real key and `npm run eval:record` overwrites them with genuine `gpt-4o-mini` responses — review the JSON diff in the PR exactly like a baseline update.

## Project layout

```
src/
├── checks.ts            # authoring API: deterministic checks + judge criteria
├── judge.ts             # LLM-as-judge: one grounded grading call per case
├── provider/
│   ├── openai.ts        # the single seam every LLM call goes through
│   └── cassette.ts      # record/replay store, keyed by request hash
├── runner.ts            # run a case, apply expect: pass|fail
├── report.ts            # console + reports/report.json + GitHub step summary
└── cli.ts               # `npm run eval` entry; exit code = CI contract
evals/
├── *.eval.ts            # your cases (plain data)
└── __cassettes__/       # committed recorded responses (the baselines)
scripts/seed-cassettes.ts # offline sample-cassette generator (no API key)
.github/workflows/ci.yml  # format → typecheck → lint → replay evals
```

## Getting started

```bash
npm install
npm run eval            # replay committed cassettes (no API key needed)
```

To record against the real API:

```bash
cp .env.example .env    # add OPENAI_API_KEY
npm run eval:record     # overwrite cassettes with real gpt-4o-mini responses
git add evals/__cassettes__   # review the diff, then commit
```

## Honest limitations

- **The judge is an LLM**, so its verdicts aren't ground truth — that's why judged criteria carry a confidence `score`, the judge is prompted to fail when unsure, and the negative tests exist to keep it honest. For higher stakes, raise the judge model or add multiple judges and vote.
- **`language()` is a stop-word heuristic**, not a classifier — it reliably catches "answered in the wrong language" for `en` but isn't a langid model. Swap in a proper detector for multilingual suites.
- **Provider is OpenAI** via a single [`chat()` seam](src/provider/openai.ts). Pointing at Anthropic or a local model is a one-file change; the record/replay, checks, and judge are provider-agnostic.
- **Negative cases (`expect: 'fail'`) use a _planted_ bad output** as their committed fixture — a deliberately wrong answer key, a fabricated policy. They test the detector, so `eval:record` should not overwrite them (a real model would likely return a good answer and the negative test would then fail). Re-record the positive cases; treat the negatives as fixtures, or write a prompt that reliably elicits the failure.

## Why record/replay instead of live calls in CI

Calling the API in CI means a **secret in every fork**, **per-run cost**, **rate-limit flakiness**, and a suite that **fails when the model is updated** — none of which is the regression you actually want to catch. Committed cassettes make CI deterministic and free, keep the meaningful diff (a changed prompt or criterion) reviewable in the PR, and still let you re-record deliberately whenever the prompt genuinely changes.
