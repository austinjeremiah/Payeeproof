import { config as loadDotenv } from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

// Load the single repo-root .env (00-CONTRACT §6: one file, every service reads
// the subset it needs). Explicit path, because the API can be started from the
// repo root (pnpm dev) or from backend/api (pnpm -F api dev).
const here = dirname(fileURLToPath(import.meta.url));
loadDotenv({ path: resolve(here, '../../../.env') });

// The Vercel AI SDK reads OPENAI_API_KEY; 00-CONTRACT §6 names the variable
// LLM_API_KEY. Bridge the two here rather than having two keys in .env, and
// here rather than in each service: the worker's risk analyst and the API's
// copilot both need it, and a bridge that exists in only one of them is a
// feature that works in one process and 503s in the other.
if (process.env.LLM_API_KEY && !process.env.OPENAI_API_KEY) {
  process.env.OPENAI_API_KEY = process.env.LLM_API_KEY;
}
if (process.env.LLM_BASE_URL && !process.env.OPENAI_BASE_URL) {
  process.env.OPENAI_BASE_URL = process.env.LLM_BASE_URL;
}

/**
 * z.coerce.boolean() is a trap: it is just Boolean(value), so the string
 * "false" coerces to TRUE. MOCK_CHAIN=false would silently stay on. Parse the
 * strings people actually write instead.
 */
export const envBool = (fallback: boolean) =>
  z
    .enum(['true', 'false', '1', '0', 'yes', 'no', ''])
    .default(fallback ? 'true' : 'false')
    .transform((v) => v === 'true' || v === '1' || v === 'yes');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3001),
  LOG_LEVEL: z.string().default('info'),

  STELLAR_NETWORK_PASSPHRASE: z.string(),
  STELLAR_RPC_URL: z.string().url(),
  STELLAR_HORIZON_URL: z.string().url(),

  DATABASE_URL: z.string(),
  REDIS_URL: z.string(),

  PLATFORM_SECRET_KEY: z.string().startsWith('S').optional().or(z.literal('')),
  BUYER_SECRET_KEY: z.string().startsWith('S').optional().or(z.literal('')),
  AGENT_SECRET_KEY: z.string().startsWith('S').optional().or(z.literal('')),

  LLM_API_KEY: z.string().optional().or(z.literal('')),
  LLM_MODEL: z.string().default('claude-sonnet-4-5'),
  LLM_BASE_URL: z.string().url().optional().or(z.literal('')),

  SMART_ACCOUNT_WASM_HASH: z.string().length(64),
  WEBAUTHN_VERIFIER_ADDRESS: z.string().startsWith('C'),

  MPP_RECIPIENT_PUBLIC_KEY: z.string().startsWith('G').optional().or(z.literal('')),
  MPP_PRICE_USDC: z.string().default('0.01'),
  X402_FACILITATOR_URL: z.string().url().optional().or(z.literal('')),
  X402_FACILITATOR_API_KEY: z.string().optional().or(z.literal('')),

  CCTP_ATTESTATION_API: z.string().url().default('https://iris-api-sandbox.circle.com'),

  DEMO_SUPPLIER_SEED: z.string().optional().or(z.literal('')),
  DEMO_ATTACKER_DESTINATION: z.string().optional().or(z.literal('')),
  DEMO_NEW_DESTINATION: z.string().optional().or(z.literal('')),
  DEMO_SIGNER_MODE: z.enum(['passkey', 'platform']).default('platform'),

  /**
   * Overrides the usdc_sac in backend/contracts/deployments/testnet.json. §6 calls
   * these one-off testing overrides, but payments must use whatever SAC
   * Backend A actually wired, so the services prefer this when set.
   */
  USDC_SAC_ID: z.string().startsWith('C').optional().or(z.literal('')),
  CONFIDENTIAL_AUDITOR_SECRET: z.string().optional().or(z.literal('')),

  MOCK_CHAIN: envBool(false),
  USE_FIXTURES: envBool(false),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('✖ Invalid environment:\n', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

/** Normalise "" (an unset-but-present var in .env.example) to undefined. */
function blankToUndefined<T extends Record<string, unknown>>(o: T): T {
  const out = { ...o };
  for (const k of Object.keys(out)) {
    if (out[k] === '') (out as Record<string, unknown>)[k] = undefined;
  }
  return out;
}

export const env = blankToUndefined(parsed.data);
export type Env = typeof env;
