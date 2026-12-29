const PROTOCOL: Record<string, { label: string; short: string }> = {
  'stellar.mpp': { label: 'MPP charge', short: 'MPP' },
  'stellar.x402': { label: 'x402', short: 'x402' },
};
/** Catalog names ("stellar.mpp") and audit names ("mpp") both resolve; unknown ones are shown as they are. */
export const protocolOf = (name: string) =>
  PROTOCOL[name] ?? PROTOCOL[`stellar.${name}`] ?? { label: name, short: name };
