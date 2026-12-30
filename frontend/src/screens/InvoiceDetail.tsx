'use client';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Card, ErrorState, Note, PageHeader, StatusBadge, toast, TxLink } from '@/components/ui';
import { ActionError, type Failure } from '@/components/invoice/ActionError';
import { ActivityTimeline } from '@/components/invoice/ActivityTimeline';
import { DocumentCard } from '@/components/invoice/DocumentCard';
import { ExtractedFields, type PayeeState } from '@/components/invoice/ExtractedFields';
import { isReading, readFields, readingProgress } from '@/components/invoice/fields';
import { HeaderActions } from '@/components/invoice/HeaderActions';
import { Crumbs, InvoiceSkeleton } from '@/components/invoice/InvoiceSkeleton';
import { PayMenu } from '@/components/invoice/PayMenu';
import { ReadingProgress } from '@/components/invoice/ReadingProgress';
import { AgentStory } from '@/components/agent/AgentStory';
import { ArrivalNote } from '@/components/invoice/ArrivalNote';
import { AutopilotNote } from '@/components/invoice/AutopilotNote';
import { StatusBanner } from '@/components/invoice/StatusBanner';
import { UrlOverlay } from '@/components/invoice/UrlOverlay';
import { BlockBanner } from '@/components/fraud/BlockBanner';
import { Findings } from '@/components/fraud/Findings';
import { ResolveSheet } from '@/components/fraud/ResolveSheet';
import { ApproveDialog } from '@/components/signing/ApproveDialog';
import { ConfidentialDialog } from '@/components/signing/ConfidentialDialog';
import { DestChangeDialog } from '@/components/signing/DestChangeDialog';
import { useScreenInvoice, useSignedActions } from '@/hooks/mutations';
import { IN_FLIGHT, useAudit, useConfig, useInvoice, useSupplier } from '@/hooks/queries';
import { useWallet } from '@/hooks/wallet';
import { errorCode } from '@/lib/errors';
import { saveJson } from '@/lib/download';
import { timeAgoLong } from '@/lib/format';
import { useLive } from '@/lib/query-context';
import { T } from '@/lib/theme';
import type { InvoiceDetail as Detail, PayMode, Supplier } from '@/types/api';

export function InvoiceDetail({ invoiceId }: { invoiceId: string }) {
  const { data: invoice, error, refetch } = useInvoice(invoiceId);
  const supplier = useSupplier(invoice?.supplierId);
  if (invoice) return <Loaded invoice={invoice} supplier={supplier.data} supplierError={supplier.error} onRetrySupplier={() => void supplier.refetch()} />;
  if (!error) return <InvoiceSkeleton />;
  const missing = errorCode(error) === 'INVOICE_NOT_FOUND';
  return (
    <>
      <PageHeader crumbs={<Crumbs current={missing ? 'Not found' : 'Invoice'} />} title="Invoice" sub={missing ? 'There is no invoice at this address.' : 'This invoice could not be loaded.'} />
      <ErrorState error={error} onRetry={missing ? undefined : () => void refetch()} />
      <div><Button kind="white" href="/invoices">Back to invoices</Button></div>
    </>
  );
}

/** Next rewrites the metadata title after client navigations (including dropping `?resolve=1`), so hold ours while mounted. */
function useDocumentTitle(title: string | null) {
  useEffect(() => {
    if (!title) return; // the landing page draws this screen from a static cache under its own title
    const apply = () => { if (document.title !== title) document.title = title; };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { subtree: true, childList: true, characterData: true });
    return () => observer.disconnect();
  }, [title]);
}

type Overlay = 'resolve' | 'change' | 'approve' | 'confidential' | null;

function Loaded({ invoice, supplier, supplierError, onRetrySupplier }: {
  invoice: Detail; supplier: Supplier | undefined; supplierError: unknown; onRetrySupplier: () => void;
}) {
  const { invoiceId, status, findings } = invoice;
  const router = useRouter(), live = useLive();
  const audit = useAudit(invoiceId, IN_FLIGHT.includes(status));
  const confidential = useConfig().data?.features.confidential;
  const wallet = useWallet();
  const { phase, label: phaseLabel, payInvoice } = useSignedActions();
  const screen = useScreenInvoice();
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const close = useCallback(() => setOverlay(null), []);

  const reading = isReading(invoice);
  const fields = readFields(invoice, supplier);
  const progress = readingProgress(invoice);
  const title = fields.number ?? invoice.fileName;
  const supplierName = supplier?.legalName ?? fields.supplierName ?? 'Supplier not yet known';
  const blocked = status === 'BLOCKED';
  const mismatch = blocked && findings.some((f) => f.code === 'BENEFICIARY_MISMATCH');
  const duplicate = blocked && findings.some((f) => f.code === 'DUPLICATE_INVOICE' && f.severity === 'BLOCK');
  const unregistered = findings.some((f) => f.code === 'UNREGISTERED_SUPPLIER');
  const recentChange = status === 'VERIFIED' && findings.some((f) => f.code === 'DESTINATION_RECENTLY_CHANGED' && f.severity === 'WARN');
  // An earlier "verified" or "approved" says nothing about the address registered now, so never show it as safe.
  const moved = ['VERIFIED', 'APPROVED'].includes(status) && Boolean(supplier && invoice.beneficiary && supplier.payoutDestination !== invoice.beneficiary);
  const payee: PayeeState = mismatch || moved ? 'refused' : ['VERIFIED', 'APPROVED', 'SETTLED'].includes(status) ? 'authorised' : 'unchecked';

  // The pipeline writes its last audit entry as the status flips, after which polling slows down.
  const seenStatus = useRef(status);
  const refetchAudit = audit.refetch;
  useEffect(() => {
    if (seenStatus.current === status) return;
    seenStatus.current = status;
    void refetchAudit();
  }, [status, refetchAudit]);

  useDocumentTitle(live ? `PAYEEPROOF · ${title}` : null);

  const screening = screen.isPending ? 'Screening…' : null;
  const rescreenReason = status === 'SETTLED' ? 'This invoice is already paid.' : reading ? 'Screening in progress.' : phase ? 'A payment is in progress.' : null;
  const rescreen = () => {
    if (screen.isPending) return;
    setOverlay(null);
    setFailure(null);
    screen.mutate(invoiceId, {
      onSuccess: (r) => toast('Screening complete', { body: r.status === 'BLOCKED' ? 'The invoice is blocked.' : 'No blocking findings.' }),
      onError: (error) => setFailure({ error, retry: rescreen }),
    });
  };

  const pay = async (mode: PayMode) => {
    if (mode === 'confidential') { setOverlay('confidential'); return; }
    setFailure(null);
    try {
      const { txHash } = await payInvoice(invoiceId, mode);
      toast('Payment settled', { body: <TxLink hash={txHash} /> });
    } catch (error) { setFailure({ error, retry: () => void pay(mode) }); }
  };

  const receipt = () => saveJson(
    {
      invoice: { ...invoice, extraction: undefined, verdict: undefined },
      verdict: invoice.verdict,
      transactionHash: invoice.settlementTxHash,
      payee: { supplierId: invoice.supplierId, legalName: supplier?.legalName ?? fields.supplierName, taxId: supplier?.taxId ?? null, destination: invoice.beneficiary },
    },
    `receipt-${title}.json`,
  );

  const payMenu = (label: string) => (
    <PayMenu label={label} onSelect={(mode) => void pay(mode)}
      confidentialOff={confidential ? null : confidential === false ? 'The contracts are live, but this app does not offer private payments yet.' : 'Checking availability…'} />
  );
  const failedAction = status === 'EXTRACTION_FAILED'
    ? <Button kind="white" icon="refresh" busy={screening} onClick={rescreen}>Re-screen</Button>
    : phase ? <Button busy={phaseLabel}>Pay again</Button>
      : wallet.reason ? <Button disabledReason={wallet.reason}>Pay again</Button> : payMenu('Pay again');

  return (
    <>
      <PageHeader
        crumbs={<Crumbs current={title} />}
        title={<span style={{ overflowWrap: 'anywhere' }}>{title}</span>}
        badges={<StatusBadge status={status} />}
        sub={<>{supplierName} · uploaded {timeAgoLong(invoice.createdAt)}</>}
        cta={<HeaderActions status={status} walletReason={moved ? 'Screen this invoice again first.' : wallet.reason} payBusy={phase && phaseLabel} payMenu={payMenu('Pay invoice')}
          onApprove={() => setOverlay('approve')} onReceipt={receipt} />}
      />
      {failure && status !== 'SETTLED' && !moved && <ActionError failure={failure} supplierId={invoice.supplierId} onRescreen={rescreen} />}
      {supplierError && !supplier ? <ErrorState error={supplierError} onRetry={onRetrySupplier} /> : null}
      {reading && <ReadingProgress {...progress} />}
      {blocked
        ? <BlockBanner findings={findings} supplierName={supplierName} registryAddress={supplier?.payoutDestination ?? null} invoiceAddress={fields.beneficiary}
          amountMinor={fields.amountMinor} currency={fields.currency} onResolve={() => setOverlay('resolve')} />
        : !moved && failure && errorCode(failure.error) === 'VERDICT_STALE' ? null // the refusal above replaces "ready to pay"
        : <StatusBanner invoice={invoice} failedAction={failedAction}
          moved={moved && <Button kind="white" icon="refresh" busy={screening} disabledReason={rescreenReason} onClick={rescreen}>Re-screen</Button>} />}
      <ArrivalNote arrival={invoice.arrival} />
      {invoice.autopilot && <AutopilotNote decision={invoice.autopilot} />}
      {recentChange && (
        <Note>
          <strong style={{ fontWeight: 600 }}>Payout address changed {supplier?.lastChangeAt ? timeAgoLong(supplier.lastChangeAt) : 'recently'}.</strong>{' '}
          <span style={{ color: T.soft }}>Approving this payment needs a typed confirmation.</span>
        </Note>
      )}
      {/* While the pipeline is still moving, the live view is the point of
          the page: it is the only place the checks themselves are visible. */}
      <Card title="What the agent is doing" order={1} pad="8px 22px 20px">
        <AgentStory invoiceId={invoice.invoiceId} max={14} />
      </Card>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'flex-start' }}>
        <div style={{ flex: '2 1 520px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 20 }}>
          <ExtractedFields fields={fields} extraction={invoice.extraction} reading={reading} payee={payee}
            onRescreen={rescreen} busy={screening} disabledReason={rescreenReason} />
          {!reading && status !== 'EXTRACTION_FAILED' && <Findings findings={findings} />}
          <ActivityTimeline invoice={invoice} entries={audit.data?.entries} error={audit.error} onRetry={() => void audit.refetch()} reading={reading ? progress.label : null} />
        </div>
        <DocumentCard invoice={invoice} fields={fields} taxId={supplier?.taxId ?? null} reading={reading} flagged={mismatch || moved} />
      </div>

      {live && <Suspense fallback={null}><UrlOverlay status={status} onOpen={setOverlay} /></Suspense>}
      {overlay === 'resolve' && (
        <ResolveSheet unregistered={unregistered || !invoice.supplierId}
          changeReason={duplicate ? 'This is a duplicate, so a new address would not unblock it.' : !mismatch ? 'Only a beneficiary mismatch can be fixed by changing the address.' : supplier ? null : 'Loading the supplier…'}
          rescreenReason={screening ?? rescreenReason} onClose={close} onChange={() => setOverlay('change')} onRescreen={rescreen}
          onReject={() => {
            close();
            toast('Invoice stays blocked', { body: 'It cannot be paid, and it remains in the audit trail.' });
            router.push(`/audit?invoiceId=${invoiceId}`);
          }} />
      )}
      {overlay === 'change' && supplier && (
        <DestChangeDialog supplier={supplier} initialDestination={invoice.beneficiary ?? undefined} fromInvoice onClose={close} onDone={rescreen} />
      )}
      {overlay === 'approve' && <ApproveDialog invoices={[invoice]} onClose={close} />}
      {overlay === 'confidential' && <ConfidentialDialog invoice={invoice} onClose={close} />}
    </>
  );
}
