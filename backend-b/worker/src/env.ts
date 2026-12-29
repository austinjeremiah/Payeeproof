import { config as loadDotenv } from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

/** Repo root, so the worker can locate the shared .env and the python script. */
export const REPO_ROOT = resolve(here, '../../..');

loadDotenv({ path: resolve(REPO_ROOT, '.env') });

export const PYTHON_BIN =
  process.env.PYTHON_BIN ?? resolve(REPO_ROOT, 'backend-b/worker/.venv/bin/python');

export const EXTRACT_SCRIPT = resolve(REPO_ROOT, 'backend-b/worker/python/extract_text.py');
