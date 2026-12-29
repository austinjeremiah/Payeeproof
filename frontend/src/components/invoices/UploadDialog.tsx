'use client';
import { useEffect, useRef, useState } from 'react';
import { Button, Dialog, ErrorState, Field, Icon, IconButton, INPUT } from '@/components/ui';
import { useSuppliers } from '@/hooks/queries';
import { formatBytes } from '@/lib/format';
import { T } from '@/lib/theme';
import { useSample } from './sample';
import { useUploadAndOpen } from './useUploadAndOpen';

const MAX_BYTES = 20 * 1024 * 1024;
const TYPES = /\.(pdf|png|jpe?g)$/i;

function problemWith(f: File) {
  if (!TYPES.test(f.name)) return `${f.name} is not a PDF, PNG or JPG.`;
  if (f.size > MAX_BYTES) return `${f.name} is ${formatBytes(f.size)}. The limit is 20 MB.`;
  if (f.size === 0) return `${f.name} is empty.`;
  return null;
}

/** A file dropped beside the drop zone must not make the browser open it and leave the app. */
function useSwallowStrayDrops() {
  useEffect(() => {
    const stop = (e: Event) => e.preventDefault();
    window.addEventListener('dragover', stop); window.addEventListener('drop', stop);
    return () => { window.removeEventListener('dragover', stop); window.removeEventListener('drop', stop); };
  }, []);
}

export function UploadDialog({ onClose, beforeOpen }: { onClose: () => void; beforeOpen: () => void }) {
  const suppliers = useSuppliers();
  const upload = useUploadAndOpen(beforeOpen);
  const loadSample = useSample();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [supplierId, setSupplierId] = useState('');
  const [sampling, setSampling] = useState(false);
  useSwallowStrayDrops();

  const pick = (f: File | undefined) => {
    if (!f || upload.busy) return;
    const bad = problemWith(f);
    setProblem(bad); setFile(bad ? null : f); upload.clearError();
  };
  const pickSample = async () => {
    setSampling(true); setProblem(null);
    try { pick(await loadSample()); }
    catch { setProblem('The sample invoice could not be loaded.'); }
    finally { setSampling(false); }
  };

  return (
    <Dialog title="Upload invoice" onClose={onClose} locked={upload.busy}
      foot={<>
        <Button kind="ghost" onClick={onClose}>Cancel</Button>
        <Button busy={upload.busy ? 'Uploading…' : null} disabledReason={file ? null : 'Choose a file first.'}
          onClick={() => file && void upload.run(file, supplierId || undefined)}>Upload and screen</Button>
      </>}>
      <button type="button" onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
        onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files[0]); }}
        style={{ border: `1.5px dashed ${over ? T.ink : T.faint}`, borderRadius: 20, minHeight: 160, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, textAlign: 'center', padding: 16, boxSizing: 'border-box', background: over ? T.paper : 'transparent', color: T.ink, transform: 'none', boxShadow: 'none' }}>
        <Icon name="up" size={28} />
        <span style={{ fontWeight: 600, marginTop: 4 }}>Drop a PDF or image here</span>
        <span style={{ color: T.mute, fontSize: 14 }}>or click to browse · PDF, PNG, JPG up to 20 MB</span>
      </button>
      <input ref={input} type="file" accept=".pdf,.png,.jpg,.jpeg" hidden aria-label="Invoice file"
        onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      {problem && <span role="alert" style={{ fontSize: 13.5, color: T.redText, marginTop: -8, overflowWrap: 'anywhere' }}>{problem}</span>}
      {file ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, background: T.raise, borderRadius: 8, padding: '6px 6px 6px 14px' }}>
          <Icon name="file" size={17} color={T.mute} />
          <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere', fontSize: 14.5 }}>{file.name}</span>
          <span style={{ color: T.mute, fontSize: 13.5, whiteSpace: 'nowrap' }}>{formatBytes(file.size)}</span>
          <IconButton label="Remove file" icon="x" disabled={upload.busy} onClick={() => { setFile(null); upload.clearError(); }} />
        </div>
      ) : (
        <Button kind="link" busy={sampling ? 'Loading the sample…' : null} onClick={() => void pickSample()} style={{ alignSelf: 'center', marginTop: -6 }}>Use a sample invoice</Button>
      )}
      <Field id="upload-supplier" label="Supplier (optional)" help="Leave blank and PAYEEPROOF will match the supplier from the document.">
        <select id="upload-supplier" style={INPUT} value={supplierId} disabled={upload.busy} onChange={(e) => setSupplierId(e.target.value)}>
          <option value="">Match from the document</option>
          {suppliers.data?.items.map((s) => <option key={s.supplierId} value={s.supplierId}>{s.legalName}</option>)}
        </select>
      </Field>
      {suppliers.isError && !suppliers.data && <ErrorState error={suppliers.error} onRetry={() => void suppliers.refetch()} />}
      {upload.error !== null && <ErrorState error={upload.error} />}
    </Dialog>
  );
}
