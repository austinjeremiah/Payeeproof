import { pythonScript } from '@payeeproof/api/src/python.js';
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

export { PYTHON_BIN } from '@payeeproof/api/src/python.js';
export const EXTRACT_SCRIPT = pythonScript('extract_text.py');

/** Without a key, only the PDF's own text is read. See workers/extraction.ts. */
export const hasVisionModel = () => Boolean(process.env.OPENAI_API_KEY);
