import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { config } from './config';
import type { CaseResult } from './types';

/**
 * Turns results into (a) readable console output, (b) machine-readable
 * `reports/report.json`, and (c) a Markdown summary that is also appended to the
 * GitHub Actions step summary so a failure is reviewable straight from the run —
 * the same "the diff is the conversation" idea as a committed-baseline UI suite.
 */
const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const c = (code: number, s: string) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
const green = (s: string) => c(32, s);
const red = (s: string) => c(31, s);
const dim = (s: string) => c(90, s);
const bold = (s: string) => c(1, s);

export interface Summary {
  cases: number;
  passed: number;
  failed: number;
  checks: number;
  failedChecks: number;
  allReplayed: boolean;
}

export function summarize(results: CaseResult[]): Summary {
  const checks = results.flatMap((r) => r.checks);
  return {
    cases: results.length,
    passed: results.filter((r) => r.passed).length,
    failed: results.filter((r) => !r.passed).length,
    checks: checks.length,
    failedChecks: checks.filter((ch) => !ch.passed).length,
    allReplayed: results.every((r) => r.replayed),
  };
}

export function printConsole(results: CaseResult[], summary: Summary): void {
  for (const r of results) {
    const head = r.passed ? green('PASS') : red('FAIL');
    // Negative tests exist to flag a bad output; their ✗ checks are the evidence.
    const tag =
      r.expected === 'fail'
        ? dim(r.passed ? ' (negative — correctly flagged)' : ' (negative — MISSED)')
        : '';
    console.log(`\n${head} ${bold(r.name)}${tag} ${dim(`(${r.durationMs}ms)`)}`);
    for (const ch of r.checks) {
      const mark = ch.passed ? green('  ✓') : red('  ✗');
      const score = ch.score !== undefined ? dim(` [${ch.score.toFixed(2)}]`) : '';
      const kind = ch.kind === 'judge' ? dim(' (judge)') : '';
      console.log(`${mark} ${ch.name}${kind}${score} ${dim('—')} ${ch.detail}`);
    }
  }
  const line = `${summary.passed}/${summary.cases} cases passed, ${summary.failedChecks} failing checks`;
  console.log(`\n${summary.failed === 0 ? green(bold(line)) : red(bold(line))}\n`);
}

function toMarkdown(results: CaseResult[], summary: Summary): string {
  const lines = [
    '# LLM eval report',
    '',
    `**${summary.passed}/${summary.cases}** cases passed · **${summary.failedChecks}** failing checks · mode: \`${config.mode}\``,
    '',
    '| Case | Result | Failing checks |',
    '| --- | --- | --- |',
  ];
  for (const r of results) {
    const failing = r.checks
      .filter((ch) => !ch.passed)
      .map((ch) => `${ch.name}: ${ch.detail}`)
      .join('<br>');
    lines.push(`| ${r.name} | ${r.passed ? '✅ pass' : '❌ fail'} | ${failing || '—'} |`);
  }
  return `${lines.join('\n')}\n`;
}

export function writeReports(results: CaseResult[], summary: Summary): void {
  mkdirSync(config.reportDir, { recursive: true });
  writeFileSync(
    join(config.reportDir, 'report.json'),
    `${JSON.stringify({ summary, results }, null, 2)}\n`,
    'utf8',
  );
  const md = toMarkdown(results, summary);
  writeFileSync(join(config.reportDir, 'report.md'), md, 'utf8');
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, md, 'utf8');
  }
}
