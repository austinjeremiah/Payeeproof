import { pythonScript } from '@payeeproof/api/src/python.js';
import { config as loadDotenv } from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

/** Repo root, so the worker can locate the shared .env and the python script. */
export const REPO_ROOT = resolve(here, '../../..');

loadDotenv({ path: resolve(REPO_ROOT, '.env') });

// Importing the API's env for its side effect: it bridges LLM_API_KEY to the
// OPENAI_API_KEY the AI SDK reads. Kept in one place so both services agree.
import '@payeeproof/api/src/env.js';

export { PYTHON_BIN } from '@payeeproof/api/src/python.js';
export const EXTRACT_SCRIPT = pythonScript('extract_text.py');

/** Without a key, only the PDF's own text is read. See workers/extraction.ts. */
export const hasVisionModel = () => Boolean(process.env.OPENAI_API_KEY);
