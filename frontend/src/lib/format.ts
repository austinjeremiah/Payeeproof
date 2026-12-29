export const SCALE = 10_000_000n; // 7 decimals, 00-CONTRACT §7

/** "50000000000" → "5,000.00" */
export function formatAmount(minor: string | bigint | null | undefined, dp = 2): string {
  if (minor === null || minor === undefined || minor === '') return '—';
  const v = BigInt(minor);
  const a = v < 0n ? -v : v;
  const whole = (a / SCALE).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const frac = (a % SCALE).toString().padStart(7, '0').slice(0, dp);
  return `${v < 0n ? '-' : ''}${whole}${dp ? `.${frac}` : ''}`;
}

/** "5,000.5" → "50005000000"; null when it is not an amount */
export function parseAmount(text: string): string | null {
  const m = /^(\d+)(?:\.(\d{1,7}))?$/.exec(text.trim().replace(/,/g, ''));
  return m ? (BigInt(m[1]) * SCALE + BigInt((m[2] ?? '').padEnd(7, '0'))).toString() : null;
}

export const sumMinor = (xs: (string | null | undefined)[]) => xs.reduce((n, x) => n + BigInt(x ?? 0), 0n);
/** For geometry only (bar heights, count-ups). Never for money that is shown or sent. */
export const minorToNumber = (m: string | bigint | null) => (m === null ? 0 : Number(BigInt(m)) / Number(SCALE));

/** G/C address → "GBBD47IF…FLA5" */
export function shortAddr(a: string | null | undefined, head = 8, tail = 4): string {
  if (!a) return '—';
  return a.length <= head + tail + 1 ? a : `${a.slice(0, head)}…${a.slice(-tail)}`;
}
export const shortHash = (h: string | null | undefined) => shortAddr(h, 8, 4);
export const shortTx = (h: string | null | undefined) => shortAddr(h, 4, 4);
export const shortWallet = (a: string | null | undefined) => shortAddr(a, 4, 4);

const D = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', o).format(new Date(iso));
/** "28 Dec" */ export const formatDay = (iso: string) => D(iso, { day: 'numeric', month: 'short' });
/** "28 Jan 2027". Date-only strings are read as calendar dates, not shifted by time zone. */
export const formatDate = (iso: string | null | undefined) =>
  iso ? D(iso, { day: 'numeric', month: 'short', year: 'numeric', ...(iso.length === 10 ? { timeZone: 'UTC' } : {}) }) : '—';
/** "28 December 2026" */ export const formatLongDate = (iso: string) => D(iso, { day: 'numeric', month: 'long', year: 'numeric' });
/** "19:40:02" */ export const formatTime = (iso: string) => D(iso, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
/** "28 Dec 19:43" */ export const formatDayTime = (iso: string) => `${formatDay(iso)} ${D(iso, { hour: '2-digit', minute: '2-digit' })}`;

/** Compact: "2m ago", "19 Dec" */
export function timeAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'never';
  const m = Math.floor((now - new Date(iso).getTime()) / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  if (m < 1440) return `${Math.floor(m / 60)}h ago`;
  return formatDay(iso);
}
/** Sentence form: "4 minutes ago", "moments ago" */
export function timeAgoLong(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'never';
  const m = Math.floor((now - new Date(iso).getTime()) / 60_000);
  if (m < 1) return 'moments ago';
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h} hour${h === 1 ? '' : 's'} ago` : `on ${formatDay(iso)}`;
}
export function formatDuration(secs: number): string {
  if (secs >= 3600 && secs % 3600 === 0) return `${secs / 3600} hour${secs === 3600 ? '' : 's'}`;
  if (secs >= 60) return `${Math.round(secs / 60)} minute${secs < 90 ? '' : 's'}`;
  return `${secs} second${secs === 1 ? '' : 's'}`;
}
export const formatPercent = (f: number | null | undefined, dp = 1) => (f === null || f === undefined ? '—' : `${(f * 100).toFixed(dp)}%`);
export const formatBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const explorerTx = (base: string, hash: string) => `${base}/tx/${hash}`;
export const explorerContract = (base: string, id: string) => `${base}/contract/${id}`;
export const explorerAccount = (base: string, id: string) => `${base}/${id.startsWith('C') ? 'contract' : 'account'}/${id}`;
