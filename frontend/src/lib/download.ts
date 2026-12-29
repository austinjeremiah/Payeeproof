import { apiFile } from './api';

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
export const saveJson = (value: unknown, name: string) => saveBlob(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }), name);
export function saveCsv(rows: (string | number | null)[][], name: string) {
  // Quote everything, and defuse cells a spreadsheet would run as a formula.
  const cell = (v: string | number | null) => { const s = String(v ?? ''); return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
  saveBlob(new Blob([rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }), name);
}
/** The original upload. This route streams a file, not the JSON envelope. */
export async function downloadDocument(invoiceId: string, fileName: string) {
  saveBlob(await apiFile(`/invoices/${invoiceId}/document`), fileName);
}
