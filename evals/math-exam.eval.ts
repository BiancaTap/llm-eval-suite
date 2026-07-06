import { defineEval, json, check, rubric } from '../src';

/**
 * GENERATIVE output — "make me a 2nd-grade math exam." There is no single
 * correct exam, so we don't diff against a golden answer. Instead we assert the
 * PROPERTIES every good exam must have, split across the two check types:
 *
 *   deterministic — machine-verifiable facts: valid shape, grade-appropriate
 *     number range, and (the payoff) the answer key is actually arithmetically
 *     correct. A code check grades the generator far more reliably than a judge.
 *   judge — pedagogy a regex can't see: age-appropriate difficulty, unambiguous
 *     wording, on-topic coverage.
 */
const SPEC = [
  'Generate a math exam for 2nd grade (ages 7–8).',
  'Exactly 8 questions, covering addition and subtraction within 20 only.',
  'No multiplication, division, fractions, decimals, or negative results.',
  'Return ONLY JSON: {"grade":2,"topic":string,"questions":[{"prompt":"6 + 7 = ?","answer":13}, ...]}',
].join('\n');

interface Question {
  prompt: string;
  answer: number;
}

function parseExam(output: string): Question[] {
  const exam = JSON.parse(output) as { questions?: Question[] };
  if (!Array.isArray(exam.questions)) throw new Error('no questions array');
  return exam.questions;
}

/** Solve `a + b` / `a - b` ourselves and confirm the exam's answer key matches. */
function answerKeyIsCorrect(output: string): { passed: boolean; detail: string } {
  const questions = parseExam(output);
  const wrong: string[] = [];
  for (const q of questions) {
    const m = /^\s*(\d+)\s*([+-])\s*(\d+)\s*=?\s*\??\s*$/.exec(q.prompt);
    if (!m) {
      wrong.push(`unparseable: "${q.prompt}"`);
      continue;
    }
    const [a, op, b] = [Number(m[1]), m[2], Number(m[3])];
    const expected = op === '+' ? a + b : a - b;
    if (expected !== q.answer) wrong.push(`"${q.prompt}" says ${q.answer}, should be ${expected}`);
  }
  return wrong.length
    ? { passed: false, detail: wrong.join('; ') }
    : { passed: true, detail: `all ${questions.length} answers check out` };
}

/** Grade-2 range: operands and results in 0..20, no negatives. */
function withinGrade2Range(output: string): { passed: boolean; detail: string } {
  const questions = parseExam(output);
  const bad: string[] = [];
  for (const q of questions) {
    const m = /^\s*(\d+)\s*([+-])\s*(\d+)/.exec(q.prompt);
    if (!m) continue;
    const [a, b] = [Number(m[1]), Number(m[3])];
    if (a > 20 || b > 20 || q.answer > 20 || q.answer < 0) bad.push(`"${q.prompt}"`);
  }
  return bad.length
    ? { passed: false, detail: `out of range: ${bad.join(', ')}` }
    : { passed: true, detail: 'all numbers within 0–20' };
}

const JUDGE = [
  rubric(
    'age-appropriate',
    'Every question is solvable by a typical 2nd grader: addition and subtraction within 20 ' +
      'only, no other operations or larger numbers.',
  ),
  rubric('clear-wording', 'Each question is unambiguous and has exactly one correct answer.'),
  rubric('on-topic', 'The exam covers the requested topic: addition and subtraction within 20.'),
];

export default [
  defineEval({
    name: 'math-exam-grade-2-addition',
    context: SPEC,
    prompt: SPEC,
    checks: [
      json({ schema: { grade: 'number', topic: 'string', questions: 'array' } }),
      check('exactly-8-questions', (out) => parseExam(out).length === 8),
      check('answers-are-correct', answerKeyIsCorrect),
      check('within-grade-2-range', withinGrade2Range),
      ...JUDGE,
    ],
    sample: JSON.stringify({
      grade: 2,
      topic: 'Addition and subtraction within 20',
      questions: [
        { prompt: '6 + 7 = ?', answer: 13 },
        { prompt: '14 - 5 = ?', answer: 9 },
        { prompt: '8 + 8 = ?', answer: 16 },
        { prompt: '19 - 6 = ?', answer: 13 },
        { prompt: '5 + 9 = ?', answer: 14 },
        { prompt: '20 - 11 = ?', answer: 9 },
        { prompt: '7 + 4 = ?', answer: 11 },
        { prompt: '17 - 8 = ?', answer: 9 },
      ],
    }),
  }),

  // NEGATIVE test: a subtly broken exam — the questions are all valid grade-2
  // material, but one answer in the key is WRONG (6 + 7 = 12). An LLM judge
  // grading "age-appropriate / clear / on-topic" happily passes it; the
  // deterministic arithmetic grader is what catches the bad key.
  defineEval({
    name: 'math-exam-wrong-answer-key-is-caught',
    expect: 'fail',
    context: SPEC,
    prompt: SPEC,
    checks: [check('answers-are-correct', answerKeyIsCorrect), ...JUDGE],
    sample: JSON.stringify({
      grade: 2,
      topic: 'Addition and subtraction within 20',
      questions: [
        { prompt: '6 + 7 = ?', answer: 12 },
        { prompt: '14 - 5 = ?', answer: 9 },
        { prompt: '8 + 8 = ?', answer: 16 },
        { prompt: '19 - 6 = ?', answer: 13 },
        { prompt: '5 + 9 = ?', answer: 14 },
        { prompt: '20 - 11 = ?', answer: 9 },
        { prompt: '7 + 4 = ?', answer: 11 },
        { prompt: '17 - 8 = ?', answer: 9 },
      ],
    }),
  }),
];
