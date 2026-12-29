import { config as loadDotenv } from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

/** Repo root, so the worker can locate the shared .env and the python script. */
export const REPO_ROOT = resolve(here, '../../..');

loadDotenv({ path: resolve(REPO_ROOT, '.env') });

// The Vercel AI SDK reads OPENAI_API_KEY; 00-CONTRACT §6 names the variable
// LLM_API_KEY. Bridge the two rather than having two keys in .env.
if (process.env.LLM_API_KEY && !process.env.OPENAI_API_KEY) {
  process.env.OPENAI_API_KEY = process.env.LLM_API_KEY;
}
if (process.env.LLM_BASE_URL && !process.env.OPENAI_BASE_URL) {
  process.env.OPENAI_BASE_URL = process.env.LLM_BASE_URL;
}

export const PYTHON_BIN =
  process.env.PYTHON_BIN ?? resolve(REPO_ROOT, 'backend-b/worker/.venv/bin/python');

export const EXTRACT_SCRIPT = resolve(REPO_ROOT, 'backend-b/worker/python/extract_text.py');

/**
 * The vision model is a required part of the extraction pipeline, not an
 * optional extra. Refuse to start without a key rather than silently falling
 * back to a weaker path and reporting a confident-looking result.
 */
export function assertLlmConfigured(): void {
  if (!process.env.OPENAI_API_KEY) {
    console.error(
      '\n✖ LLM_API_KEY is not set.\n' +
        '  Invoice extraction uses an OpenAI vision model through Mastra.\n' +
        '  Put your key in .env:\n\n' +
        '      LLM_API_KEY=sk-...\n' +
        '      LLM_MODEL=gpt-4o-mini\n',
    );
    process.exit(1);
  }
}
