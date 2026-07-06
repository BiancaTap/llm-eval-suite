import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../config';
import type { Message } from '../types';

/**
 * A "cassette" is a committed recording of one LLM request/response pair — the
 * direct analog of a committed baseline screenshot in a visual-regression suite.
 * In `replay` mode the suite reads these instead of calling the API, so CI is
 * deterministic, free, and needs no secret. A cassette is keyed by a hash of the
 * request, so any change to the prompt/model/params misses the cache and forces
 * a re-record — you can never silently grade against a stale recording.
 */
export interface ChatRequest {
  model: string;
  messages: Message[];
  temperature: number;
  responseFormat: 'text' | 'json_object';
  /** For filenames + seeding only; excluded from the cache key. */
  label: string;
}

export interface ChatResponse {
  content: string;
}

interface Cassette {
  label: string;
  recordedBy: 'sample' | 'openai';
  request: Omit<ChatRequest, 'label'>;
  response: ChatResponse;
}

/** Stable hash over everything that affects the response (NOT the label). */
export function cassetteKey(req: ChatRequest): string {
  const material = JSON.stringify({
    model: req.model,
    messages: req.messages,
    temperature: req.temperature,
    responseFormat: req.responseFormat,
  });
  return createHash('sha256').update(material).digest('hex');
}

function sanitize(label: string): string {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

/** Readable, collision-safe filename: `<label>.<short-hash>.json`. */
function cassetteFile(req: ChatRequest, key: string): string {
  return join(config.cassetteDir, `${sanitize(req.label)}.${key.slice(0, 12)}.json`);
}

export function readCassette(req: ChatRequest): ChatResponse | null {
  const file = cassetteFile(req, cassetteKey(req));
  if (!existsSync(file)) return null;
  const cassette = JSON.parse(readFileSync(file, 'utf8')) as Cassette;
  return cassette.response;
}

export function writeCassette(
  req: ChatRequest,
  response: ChatResponse,
  recordedBy: Cassette['recordedBy'],
): void {
  mkdirSync(config.cassetteDir, { recursive: true });
  const { label: _label, ...request } = req;
  const cassette: Cassette = { label: req.label, recordedBy, request, response };
  const file = cassetteFile(req, cassetteKey(req));
  writeFileSync(file, `${JSON.stringify(cassette, null, 2)}\n`, 'utf8');
}
