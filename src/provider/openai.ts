import { config } from '../config';
import { readCassette, writeCassette, type ChatRequest, type ChatResponse } from './cassette';

/**
 * The one seam every LLM call goes through — both the model under test and the
 * judge. It resolves a request against cassettes according to EVAL_MODE, so the
 * rest of the codebase never knows or cares whether a response was replayed from
 * disk or fetched live.
 */

/**
 * The function that actually reaches the network. It's injectable so the seed
 * script can supply canned responses and generate committed sample cassettes
 * fully offline (no API key). Production paths use the default OpenAI caller.
 */
export type LiveCaller = (req: ChatRequest) => Promise<ChatResponse>;

async function openAiCaller(req: ChatRequest): Promise<ChatResponse> {
  if (!config.apiKey) {
    throw new Error(
      'OPENAI_API_KEY is not set. Copy .env.example to .env (record/live only); ' +
        'the default `npm run eval` replays cassettes and needs no key.',
    );
  }
  const res = await fetch(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: req.model,
      messages: req.messages,
      temperature: req.temperature,
      ...(req.responseFormat === 'json_object' ? { response_format: { type: 'json_object' } } : {}),
    }),
  });
  if (!res.ok) {
    throw new Error(`OpenAI ${res.status}: ${await res.text()}`);
  }
  const data = (await res.json()) as { choices: { message: { content: string } }[] };
  return { content: data.choices[0]?.message?.content ?? '' };
}

let liveCaller: LiveCaller = openAiCaller;

/** Override the network caller (used by the offline cassette seeder). */
export function setLiveCaller(fn: LiveCaller): void {
  liveCaller = fn;
}

export interface ChatOutcome {
  content: string;
  replayed: boolean;
}

export async function chat(req: ChatRequest): Promise<ChatOutcome> {
  if (config.mode === 'replay') {
    const hit = readCassette(req);
    if (!hit) {
      throw new Error(
        `No cassette for "${req.label}". The prompt/model/params changed or were ` +
          'never recorded. Run `npm run eval:record` (needs OPENAI_API_KEY) to (re)record.',
      );
    }
    return { content: hit.content, replayed: true };
  }

  const response = await liveCaller(req);
  if (config.mode === 'record') writeCassette(req, response, 'openai');
  return { content: response.content, replayed: false };
}
