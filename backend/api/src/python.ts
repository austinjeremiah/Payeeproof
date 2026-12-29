import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import './env.js'; // .env may set PYTHON_BIN

const WORKER = resolve(dirname(fileURLToPath(import.meta.url)), '../../worker');
const inVenv = (path: string) => resolve(WORKER, '.venv', path);

/** The worker's Python, which has PyMuPDF. Windows keeps it in another folder. */
export const PYTHON_BIN =
  process.env.PYTHON_BIN ??
  (existsSync(inVenv('Scripts/python.exe')) ? inVenv('Scripts/python.exe') : inVenv('bin/python'));

export const pythonScript = (name: string) => resolve(WORKER, 'python', name);
