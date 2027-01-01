import { prisma } from '@payeeproof/api/src/db.js';
import { redis } from '@payeeproof/api/src/queue.js';
import { ingestInvoice } from '@payeeproof/api/src/services/intake.js';
import { publish } from '@payeeproof/api/src/stream.js';
import { ImapFlow } from 'imapflow';
import { authenticate } from 'mailauth';
import { simpleParser } from 'mailparser';

/**
 * The inbox a supplier emails its invoices to.
 *
 * This is a door into a payment pipeline, so it is deliberately a thin one.
 * It pulls attachments out of a message and hands them to the same
 * ingestInvoice every upload goes through: the same hash, the same queue,
 * the same screening, the same three gates. Nothing downstream can tell how
 * an invoice arrived, which is the point. A second route into a payment
 * system is a second place for the checks to be skipped.
 *
 * What the message tells us about its sender is recorded and authorises
 * nothing. A From header is a claim anyone can make; DKIM is what makes it
 * evidence, and even a perfect DKIM pass does not say where the money should
 * go. That is still decided by comparing the document against the on-chain
 * registry.
 */

/** Only these are worth reading as an invoice. */
const WANTED = /\.(pdf|png|jpe?g|webp|tiff?)$/i;
const MAX_BYTES = 15 * 1024 * 1024;

const POLL_MS = Number(process.env.INBOX_POLL_MS ?? 8000);

/** The lease that makes one process, and only one, the reader of this inbox. */
const LOCK_KEY = 'payeeproof:mailbox:watcher';
const LOCK_ID = `${process.pid}-${Math.random().toString(36).slice(2, 10)}`;
const LOCK_MS = POLL_MS * 3;

export const mailboxConfigured = () =>
  Boolean(process.env.INBOX_EMAIL && process.env.INBOX_APP_PASSWORD);

function client() {
  return new ImapFlow({
    host: process.env.INBOX_HOST ?? 'imap.gmail.com',
    port: Number(process.env.INBOX_PORT ?? 993),
    secure: true,
    auth: {
      user: process.env.INBOX_EMAIL!,
      pass: process.env.INBOX_APP_PASSWORD!.replace(/\s+/g, ''),
    },
    logger: false,
  });
}

interface SenderCheck {
  verified: boolean;
  note: string;
}

/**
 * How much the sender can be believed.
 *
 * DKIM is a signature by the sending domain over the message, so it
 * distinguishes an email that genuinely came from an address from one that
 * merely says it did. Knowing the address is the one a supplier invoices
 * from narrows it further. Neither decides anything about the payment.
 */
async function checkSender(raw: Buffer, from: string | null): Promise<SenderCheck> {
  let dkim: 'pass' | 'fail' | 'none' = 'none';
  try {
    const result = await authenticate(raw, { disableArc: true, disableBimi: true });
    const status = result?.dkim?.results?.[0]?.status?.result;
    dkim = status === 'pass' ? 'pass' : status ? 'fail' : 'none';
  } catch {
    dkim = 'none'; // an unverifiable message is not a verified one
  }

  // Several suppliers can invoice from one address — a shared finance mailbox,
  // or an agent that bills for more than one client. Name them all rather than
  // picking one and implying the message could only have come from it.
  const known = from
    ? await prisma.supplier.findMany({
        where: { contactEmail: { equals: from, mode: 'insensitive' } },
        select: { legalName: true },
        orderBy: { legalName: 'asc' },
      })
    : [];
  const names = known.map((s) => s.legalName);
  const onFile =
    names.length === 0
      ? null
      : names.length === 1
        ? names[0]!
        : `${names.slice(0, -1).join(', ')} and ${names.at(-1)!}`;

  if (dkim === 'fail') {
    return { verified: false, note: `DKIM failed for ${from ?? 'an unknown sender'}.` };
  }
  if (dkim === 'none') {
    return { verified: false, note: `${from ?? 'The sender'} could not be verified: no DKIM signature.` };
  }
  if (onFile) {
    return {
      verified: true,
      note: `DKIM verified, and ${from} is the address on file for ${onFile}.`,
    };
  }
  return {
    verified: true,
    note: `DKIM verified, but ${from} is not an address any supplier is registered to invoice from.`,
  };
}

/** Pull every attachment worth reading out of one message. */
async function handleMessage(raw: Buffer): Promise<number> {
  const mail = await simpleParser(raw);
  const from = mail.from?.value?.[0]?.address?.toLowerCase() ?? null;
  const subject = mail.subject ?? '(no subject)';

  const files = (mail.attachments ?? []).filter(
    (a) => a.filename && WANTED.test(a.filename) && a.content.length <= MAX_BYTES,
  );
  if (!files.length) {
    console.log(`[mailbox] "${subject}" from ${from ?? 'unknown'}: nothing to read`);
    return 0;
  }

  const sender = await checkSender(raw, from);

  for (const a of files) {
    const { invoiceId, duplicateOf } = await ingestInvoice({
      bytes: a.content,
      fileName: a.filename!,
      mimeType: a.contentType || 'application/pdf',
      source: 'email',
      sourceRef: from,
      senderVerified: sender.verified,
      senderNote: sender.note,
    });
    console.log(
      `[mailbox] ${a.filename} from ${from ?? 'unknown'} -> ${invoiceId}` +
        (duplicateOf ? ' (same bytes as an earlier invoice)' : ''),
    );
    await publish('mail.received', {
      invoiceId,
      from,
      subject,
      fileName: a.filename,
      senderVerified: sender.verified,
      senderNote: sender.note,
    });
  }
  return files.length;
}

/**
 * Poll rather than IDLE. IDLE is one long-lived socket that a laptop sleeping
 * mid-demo drops silently; a poll that misses a cycle simply runs again.
 *
 * Only mail that arrives AFTER the watcher starts is read. A real mailbox has
 * a backlog — this one had three hundred unread newsletters — and draining it
 * on connect is both slow and wrong: pointing an invoice pipeline at an inbox
 * should not retroactively process a year of old mail. The cutoff is the
 * moment we started watching.
 */
export function startMailbox(): () => void {
  if (!mailboxConfigured()) {
    console.log('[mailbox] INBOX_EMAIL is not set, so no inbox is being watched');
    return () => {};
  }

  const watchingSince = new Date();
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  let yielded = false;

  const tick = async () => {
    if (stopped) return;

    // Only one process may read this inbox.
    //
    // Two workers is an ordinary accident: one from `pnpm dev` at the root,
    // one from `pnpm dev` in this package, and nothing complains because both
    // start perfectly. They then both see the same message, both ingest it,
    // and every invoice exists twice with two of every event behind it. On a
    // screen that narrates the pipeline this reads as a rendering bug, and
    // the one place it is not is the mailbox.
    //
    // A short lease rather than a flag: the holder renews it each tick, and
    // if that process dies the lease simply expires and the other takes over.
    const mine = await redis
      .set(LOCK_KEY, LOCK_ID, 'PX', LOCK_MS, 'NX')
      .catch(() => null);
    if (!mine) {
      const held = await redis.get(LOCK_KEY).catch(() => null);
      if (held !== LOCK_ID) {
        if (!yielded) {
          yielded = true;
          console.log('[mailbox] another process is already watching this inbox; standing by');
        }
        timer = setTimeout(() => void tick(), POLL_MS);
        return;
      }
      // Ours from the last tick. Renew it and carry on.
      await redis.pexpire(LOCK_KEY, LOCK_MS).catch(() => {});
    }
    yielded = false;

    const imap = client();
    try {
      await imap.connect();
      const lock = await imap.getMailboxLock('INBOX');
      try {
        // `since` is date-granular in IMAP, so it narrows the fetch to today
        // and the exact cutoff is applied here. Unseen as well, so a message
        // already handled is not handled twice after a restart.
        const midnight = new Date(watchingSince);
        midnight.setHours(0, 0, 0, 0);

        for await (const msg of imap.fetch(
          { seen: false, since: midnight },
          { source: true, uid: true, internalDate: true },
        )) {
          if (!msg.source) continue;
          if (msg.internalDate && msg.internalDate < watchingSince) continue;
          try {
            await handleMessage(msg.source as Buffer);
          } catch (e) {
            console.error(`[mailbox] could not read a message: ${(e as Error).message}`);
          }
          // Marked seen only once handled, so a crash mid-message retries it.
          await imap.messageFlagsAdd({ uid: String(msg.uid) }, ['\\Seen'], { uid: true });
        }
      } finally {
        lock.release();
      }
    } catch (e) {
      console.error(`[mailbox] ${(e as Error).message}`);
    } finally {
      await imap.logout().catch(() => {});
    }
    if (!stopped) timer = setTimeout(() => void tick(), POLL_MS);
  };

  console.log(
    `[mailbox] watching ${process.env.INBOX_EMAIL} every ${POLL_MS / 1000}s, ` +
      'for mail arriving from now on',
  );
  void tick();

  return () => {
    stopped = true;
    clearTimeout(timer);
    // Hand the inbox back now rather than making the next process wait out
    // the lease. Only if it is still ours: a lease that expired and was taken
    // by somebody else is not ours to delete.
    void redis
      .get(LOCK_KEY)
      .then((held) => (held === LOCK_ID ? redis.del(LOCK_KEY) : null))
      .catch(() => {});
  };
}
