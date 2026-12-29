/** Strkey helpers, dependency-free so list pages do not pull in the Stellar SDK. */
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function strkeyPayload(address: string): Uint8Array | null {
  if (!/^[GC][A-Z2-7]{55}$/.test(address)) return null;
  const raw = new Uint8Array(35);
  let bits = 0, acc = 0, n = 0;
  for (const ch of address) {
    acc = ((acc << 5) | ABC.indexOf(ch)) & 0xffff;
    bits += 5;
    if (bits >= 8) { bits -= 8; raw[n++] = (acc >> bits) & 0xff; }
  }
  if (raw[0] !== (address[0] === 'G' ? 6 << 3 : 2 << 3)) return null;
  let crc = 0; // CRC16-XModem, little-endian in the last two bytes
  for (let i = 0; i < 33; i++) {
    crc ^= raw[i] << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return raw[33] === (crc & 0xff) && raw[34] === crc >> 8 ? raw.slice(1, 33) : null;
}

/** True for a real G… or C… address, checksum included. */
export const isStellarAddress = (a: string) => strkeyPayload(a) !== null;

const utf8 = (s: string) => new TextEncoder().encode(s);
export const toHex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
export const DEST_CHANGE_CONTEXT = 'PAYEEPROOF-DEST-CHANGE-V1';

export interface MessagePart { label: string; bytes: Uint8Array }
/** The 87-byte message from 00-CONTRACT §8.3, split into its parts for display. */
export function destChangeParts(supplierId: string, newDestination: string, nonce: number | bigint, networkId = 2): MessagePart[] {
  const id = new Uint8Array(32);
  for (let i = 0; i < 32; i++) id[i] = parseInt(supplierId.slice(i * 2, i * 2 + 2), 16) || 0;
  const n = new Uint8Array(8); new DataView(n.buffer).setBigUint64(0, BigInt(nonce));
  const net = new Uint8Array(4); new DataView(net.buffer).setUint32(0, networkId);
  return [
    { label: '"PAYEEPROOF"', bytes: utf8('PAYEEPROOF') }, { label: '0x01', bytes: Uint8Array.of(1) },
    { label: 'supplier_id', bytes: id }, { label: 'dest_commit', bytes: strkeyPayload(newDestination) ?? new Uint8Array(32) },
    { label: 'nonce', bytes: n }, { label: 'network_id', bytes: net },
  ];
}
