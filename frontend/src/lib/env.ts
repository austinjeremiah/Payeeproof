/** Every public setting in one place. Next inlines these, so each must be read by its literal name. */
export const env = {
  apiUrl: (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001').replace(/\/+$/, ''),
  apiMock: process.env.NEXT_PUBLIC_API_MOCK === 'true',
  mockScenario: process.env.NEXT_PUBLIC_MOCK_SCENARIO ?? 'default',
  walletMode: process.env.NEXT_PUBLIC_WALLET_MODE === 'demo' ? 'demo' : 'passkey',
  rpcUrl: process.env.NEXT_PUBLIC_STELLAR_RPC_URL ?? '',
  networkPassphrase: process.env.NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE ?? '',
  smartAccountWasmHash: process.env.NEXT_PUBLIC_SMART_ACCOUNT_WASM_HASH ?? '',
  webauthnVerifier: process.env.NEXT_PUBLIC_WEBAUTHN_VERIFIER_ADDRESS ?? '',
  explorerBase: process.env.NEXT_PUBLIC_EXPLORER_BASE ?? '',
  relayerUrl: process.env.NEXT_PUBLIC_RELAYER_URL ?? '',
  faucetUrl: process.env.NEXT_PUBLIC_FAUCET_URL ?? '',
} as const;
