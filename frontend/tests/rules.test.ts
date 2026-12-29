import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, apiFile } from '@/lib/api';
import { destChangeParts, isStellarAddress } from '@/lib/address';
import { pendingChange } from '@/lib/audit';
import { formatAmount, parseAmount } from '@/lib/format';
import { signedPost } from '@/hooks/mutations';
import { useWalletStore } from '@/lib/wallet';
import { createState, MockDb, type State } from '@/mocks/db';
import demo from '@data/demo.json';

describe('money', () => {
  it('formats and parses 7-decimal minor units without floats', () => {
    expect(formatAmount('50000000000')).toBe('5,000.00');
    expect(parseAmount('5,000.00')).toBe('50000000000');
    expect(parseAmount('0.0000001')).toBe('1');
    expect(parseAmount('abc')).toBeNull();
  });
});

describe('addresses', () => {
  it('checks the strkey checksum, not just the shape', () => {
    const a = demo.supplier.payoutDestination;
    expect(isStellarAddress(a)).toBe(true);
    expect(isStellarAddress(a.slice(0, -1) + (a.endsWith('A') ? 'B' : 'A'))).toBe(false);
  });
  it('builds the 87-byte message the supplier signs', () => {
    const n = destChangeParts('ab'.repeat(32), demo.attackerDestination, 1).reduce((x, p) => x + p.bytes.length, 0);
    expect(n).toBe(87);
  });
});

describe('payment rules in the mock backend', () => {
  let s: State, db: MockDb;
  const find = (file: string) => s.invoices.find((i) => i.fileName === file)!;
  beforeEach(() => { s = createState(); db = new MockDb(s); });
  const code = (f: () => unknown) => { try { f(); } catch (e) { return (e as { code: string }).code; } return null; };

  it('refuses to approve a blocked invoice', () => {
    expect(code(() => db.approve(find(demo.tamperedFile).invoiceId, 'me', 'APPROVE'))).toBe('BENEFICIARY_MISMATCH');
  });
  it('unblocks only after the supplier signs and the buyer approves', () => {
    const i = find(demo.tamperedFile), id = i.supplierId!;
    db.requestChange(id, i.beneficiary!);
    expect(db.screen(i.invoiceId).status).toBe('BLOCKED');
    expect(pendingChange(s.audit, db.supplier(id))?.pending.newDestination).toBe(i.beneficiary);
    db.approveChange(id, 'me');
    expect(pendingChange(s.audit, db.supplier(id))).toBeNull();
    expect(db.screen(i.invoiceId).status).toBe('VERIFIED');
    expect(code(() => db.approve(i.invoiceId, 'me'))).toBe('CONFIRMATION_REQUIRED'); // cooldown needs typed APPROVE
    db.approve(i.invoiceId, 'me', 'APPROVE');
    expect(db.pay(i.invoiceId, 'public', 'me').status).toBe('SETTLED');
    expect(code(() => db.screen(i.invoiceId))).toBe('INVOICE_ALREADY_SETTLED');
  });
  it('voids an approval when the payout address changes before payment', () => {
    const i = find(demo.cleanFile);
    db.approve(i.invoiceId, 'me');
    db.requestChange(i.supplierId!, demo.attackerDestination);
    db.approveChange(i.supplierId!, 'me');
    expect(code(() => db.pay(i.invoiceId, 'public', 'me'))).toBe('VERDICT_STALE');
    expect(db.screen(i.invoiceId).status).toBe('BLOCKED');
  });
  it('voids an approval given before a suspension, even after the supplier is reactivated', () => {
    const i = find(demo.cleanFile), pay = () => db.pay(i.invoiceId, 'public', 'me');
    db.approve(i.invoiceId, 'me');
    db.suspend(i.supplierId!, 'me');
    expect(code(pay)).toBe('SUPPLIER_SUSPENDED');
    expect(db.reactivate(i.supplierId!, 'me').status).toBe('ACTIVE');
    expect(code(pay)).toBe('VERDICT_STALE');
    db.screen(i.invoiceId); db.approve(i.invoiceId, 'me');
    expect(pay().status).toBe('SETTLED');
  });
  it('keeps a supplier off-chain until it has a key', async () => {
    const s = await db.createSupplier({ legalName: 'Keyless Ltd', taxId: 'KL-1', payoutDestination: demo.supplier.payoutDestination }, 'me');
    expect([s.status, s.onChain, s.txHash]).toEqual(['PENDING', false, undefined]);
    expect(code(() => db.suspend(s.supplierId, 'me'))).toBe('SUPPLIER_NOT_FOUND');
    const keyed = db.addKey(s.supplierId, 'me');
    expect([keyed.status, keyed.onChain, Boolean(keyed.txHash)]).toEqual(['ACTIVE', true, true]);
  });
  it('blocks every other copy once an invoice number is paid', () => {
    const paid = find(demo.cleanFile), copy = find(demo.tamperedFile);
    db.approve(paid.invoiceId, 'me'); db.pay(paid.invoiceId, 'public', 'me');
    db.requestChange(copy.supplierId!, copy.beneficiary!); db.approveChange(copy.supplierId!, 'me');
    const r = db.screen(copy.invoiceId); // its address is right now, and it is still refused
    expect([r.status, r.findings.filter((f) => f.severity === 'BLOCK').map((f) => f.code)]).toEqual(['BLOCKED', ['DUPLICATE_INVOICE']]);
    expect(code(() => db.approve(copy.invoiceId, 'me', 'APPROVE'))).toBe('DUPLICATE_INVOICE');
  });
  it('lends XLM and leaves the USDC that pays invoices alone', () => {
    const held = (c: string) => db.treasury().balances.find((b) => b.currency === c)!.amountMinor;
    const usdc = held('USDC'), xlm = held('XLM');
    db.move('supply', '10000000', 'me');
    expect([held('USDC'), held('XLM')]).toEqual([usdc, String(BigInt(xlm) - 10000000n)]);
    expect(code(() => db.move('supply', xlm, 'me'))).toBe('INVALID_AMOUNT');
    const { suppliedMinor, earnedMinor } = db.treasury().blendPosition!, all = BigInt(suppliedMinor) + BigInt(earnedMinor);
    expect(code(() => db.move('withdraw', String(all + 1n), 'me'))).toBe('INVALID_AMOUNT');
    db.move('withdraw', String(all), 'me'); // earnings can be taken out too
    expect(db.treasury().blendPosition).toMatchObject({ suppliedMinor: '0', earnedMinor: '0' });
  });
});

describe('api errors', () => {
  const answer = (status: number, body: string) => vi.stubGlobal('fetch', async () => new Response(body, { status }));
  const failed = (code: string) => JSON.stringify({ ok: false, error: { code, message: 'x' } });
  afterEach(() => vi.unstubAllGlobals());

  it('tells a missing route from a missing thing', async () => {
    answer(404, failed('NOT_FOUND'));
    await expect(api('/x')).rejects.toMatchObject({ code: 'ROUTE_NOT_FOUND' });
    answer(404, failed('INVOICE_NOT_FOUND'));
    await expect(api('/x')).rejects.toMatchObject({ code: 'INVOICE_NOT_FOUND', status: 404 });
    answer(404, '<html>');
    await expect(api('/x')).rejects.toMatchObject({ code: 'ROUTE_NOT_FOUND' });
  });
  it('asks for a prepared transaction only when a passkey signs', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(url.replace(/^.*\/api\/v1/, ''));
      return url.endsWith('/prepare') ? new Response(failed('NOT_FOUND'), { status: 404 }) : new Response(JSON.stringify({ ok: true, data: {} }));
    });
    useWalletStore.setState({ address: demo.supplier.payoutDestination });
    await signedPost('/x', {}, 'platform', () => {});
    expect(calls).toEqual(['/x']);
    await signedPost('/x', {}, 'passkey', () => {});
    expect(calls).toEqual(['/x', '/x/prepare', '/x']);
  });
  it('reads file errors from the envelope', async () => {
    answer(410, failed('DOCUMENT_GONE'));
    await expect(apiFile('/x')).rejects.toMatchObject({ code: 'DOCUMENT_GONE' });
  });
});
