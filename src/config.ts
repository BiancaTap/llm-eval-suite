import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Runtime configuration and a tiny zero-dependency `.env` loader.
 *
 * EVAL_MODE decides where model output comes from:
 *  - `replay` (default): read committed cassettes only. No API key, fully
 *    deterministic — this is what CI runs.
 *  - `record`: call the real API and write/update cassettes.
 *  - `live`:   call the real API without persisting (ad-hoc local runs).
 */
export type EvalMode = 'replay' | 'record' | 'live';

function loadDotEnv(): void {
  const path = resolve(process.cwd(), '.env');
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (!(key in process.env)) process.env[key] = value;
  }
}

loadDotEnv();

function parseMode(raw: string | undefined): EvalMode {
  if (raw === 'record' || raw === 'live' || raw === 'replay') return raw;
  if (raw && raw.length > 0) {
    throw new Error(`Invalid EVAL_MODE "${raw}" (expected replay | record | live)`);
  }
  return 'replay';
}

export const config = {
  mode: parseMode(process.env.EVAL_MODE),
  apiKey: process.env.OPENAI_API_KEY ?? '',
  baseUrl: process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1',
  model: process.env.EVAL_MODEL ?? 'gpt-4o-mini',
  judgeModel: process.env.EVAL_JUDGE_MODEL ?? 'gpt-4o-mini',
  cassetteDir: resolve(process.cwd(), 'evals', '__cassettes__'),
  reportDir: resolve(process.cwd(), 'reports'),
} as const;

export const isReplay = config.mode === 'replay';
