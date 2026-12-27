import React, { useEffect, useRef, useState } from 'react';
import { FileText } from 'lucide-react';
import { ModalShell } from '../ui/ModalShell';

/**
 * Asks whether the PDF should include the site photos, and stays open with the
 * progress while it is made. Closing it, or leaving the page, cancels.
 */
export function ExportPdfDialog({
  isOpen,
  photoCount,
  onClose,
  onExport,
}: {
  isOpen: boolean;
  photoCount: number;
  onClose: () => void;
  /** Resolves to whether the file was saved. A failure has been shown by then. */
  onExport: (
    withPhotos: boolean,
    signal: AbortSignal,
    onProgress: (done: number) => void
  ) => Promise<boolean>;
}) {
  const [withPhotos, setWithPhotos] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(0);
  const running = useRef<AbortController | null>(null);
  // A closed dialog fades out with its controls still there: they do nothing.
  const open = useRef(isOpen);
  open.current = isOpen;

  useEffect(
    () => () => {
      running.current?.abort();
      running.current = null;
    },
    []
  );

  // Everything is put back here, so that the next opening starts afresh.
  const close = () => {
    running.current?.abort();
    running.current = null;
    setBusy(false);
    setWithPhotos(true);
    onClose();
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (running.current || !open.current) return;
    const mine = new AbortController();
    running.current = mine;
    setLoaded(0);
    setBusy(true);
    const saved = await onExport(withPhotos, mine.signal, setLoaded);
    // Cancelled meanwhile; the dialog may already be open for another export.
    if (running.current !== mine) return;
    if (saved) {
      close();
    } else {
      running.current = null;
      setBusy(false);
    }
  };

  const loading = busy && withPhotos && loaded < photoCount;

  return (
    <ModalShell isOpen={isOpen} onClose={close} sunlightMode label="Export PDF">
      <form
        onSubmit={submit}
        className="w-full flex flex-col gap-4 rounded-2xl border shadow-2xl bg-surface border-line text-fg p-5"
      >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-brand-50 border border-brand-300 text-brand-700 flex items-center justify-center shrink-0">
            <FileText className="w-5 h-5" />
          </div>
          <h2 className="text-lg font-bold leading-tight">Export PDF</h2>
        </div>
        <label className="flex items-center gap-2.5 text-sm font-bold">
          <input
            type="checkbox"
            checked={withPhotos}
            disabled={busy}
            onChange={(e) => {
              if (open.current) setWithPhotos(e.target.checked);
            }}
            className="w-4 h-4 accent-brand"
          />
          Include site photos ({photoCount})
        </label>
        {busy && (
          <div className="flex flex-col gap-1.5">
            <p role="status" className="text-xs font-semibold text-muted">
              {loading ? `Loading photos: ${loaded} of ${photoCount}` : 'Making the report…'}
            </p>
            {withPhotos && (
              <div
                role="progressbar"
                aria-label="Photos loaded"
                aria-valuenow={loaded}
                aria-valuemin={0}
                aria-valuemax={photoCount}
                className="h-2 rounded-full bg-sunken border border-line overflow-hidden"
              >
                <div className="h-full bg-brand" style={{ width: `${(100 * loaded) / photoCount}%` }} />
              </div>
            )}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={close}
            className="px-4 py-2.5 rounded-lg border border-line text-fg hover:border-brand-400 text-xs font-bold uppercase"
          >
            Cancel
          </button>
          <button
            type="submit"
            autoFocus
            disabled={busy}
            aria-busy={busy}
            className="px-4 py-2.5 rounded-lg bg-brand hover:bg-brand-700 text-white text-xs font-bold uppercase disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Export
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
