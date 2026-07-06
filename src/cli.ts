import { config } from './config';
import { discoverCases } from './discover';
import { runAll } from './runner';
import { printConsole, summarize, writeReports } from './report';

/**
 * Entry point for `npm run eval` (replay), `eval:record`, and `eval:live`.
 * Exit code is the CI contract: non-zero if any case fails.
 */
async function main(): Promise<void> {
  console.log(`llm-eval-suite · mode=${config.mode} · model=${config.model}`);

  const cases = await discoverCases();
  if (cases.length === 0) {
    console.error('No *.eval.ts files found under evals/.');
    process.exit(1);
  }

  const results = await runAll(cases);
  const summary = summarize(results);
  printConsole(results, summary);
  writeReports(results, summary);

  if (config.mode === 'replay' && !summary.allReplayed) {
    console.error('Some cases did not replay from a cassette — see failures above.');
  }
  process.exit(summary.failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
