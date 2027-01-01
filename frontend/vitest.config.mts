import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const dir = (p: string) => fileURLToPath(new URL(p, import.meta.url));
export default defineConfig({ esbuild: { jsx: 'automatic' }, resolve: { alias: { '@data': dir('./data'), '@': dir('./src') } } });
