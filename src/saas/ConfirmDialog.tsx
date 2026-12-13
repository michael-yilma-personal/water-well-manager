import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { confirmStore, type ConfirmRequest, type ConfirmStore } from './confirm';

/** Shows the store's current request. Mount once per app, at its root. */
export function ConfirmDialog({ store = confirmStore }: { store?: ConfirmStore }) {
  const request = useSyncExternalStore(store.subscribe, store.current);
  // Remounted per request, so nothing (focus, a pending tap) carries over to the next one.
  return request ? <Request key={request.id} request={request} store={store} /> : null;
}

function Request({ request, store }: { request: ConfirmRequest; store: ConfirmStore }) {
  const box = useRef<HTMLDivElement>(null);
  const shownAt = useRef(Date.now());
  const asks = request.kind === 'confirm';
  // The extra action failed: said here, inside the open question, so it is
  // read before the question is answered. Stays until a later run succeeds.
  const [extraError, setExtraError] = useState<string | null>(null);
  // While it runs the question cannot be answered (RF-254): its failure
  // would land after the answer and be lost.
  const extraRunning = useRef(false);
  const [extraBusy, setExtraBusy] = useState(false);
  const runExtra = async () => {
    if (extraRunning.current) return;
    extraRunning.current = true;
    setExtraBusy(true);
    try {
      await request.onExtra?.();
      setExtraError(null);
    } catch (e) {
      setExtraError(e instanceof Error ? e.message : String(e));
    } finally {
      extraRunning.current = false;
      setExtraBusy(false);
    }
  };

  // A tap landing just after the request appears is the second half of a double-tap.
  const answer = (yes: boolean) => {
    if (extraRunning.current) return;
    if (Date.now() - shownAt.current >= 300) store.answer(request.id, yes);
  };

  useEffect(() => {
    // Capture on window: runs before any listener of the screen behind, wherever focus is.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        answer(!asks);
      } else if (e.key === 'Tab') {
        const buttons = Array.from(box.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
        const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
        e.preventDefault();
        buttons[(i + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  return (
    <div className="fixed inset-0 z-[100] bg-ink/60 flex items-center justify-center p-6">
      <div ref={box} role="alertdialog" aria-modal="true" aria-describedby="confirm-message"
           className="w-full max-w-sm rounded-xl border border-line bg-surface text-fg p-5 flex flex-col gap-4 shadow-2xl">
        <p id="confirm-message" className="text-sm font-bold whitespace-pre-line">{request.message}</p>
        {extraError && (
          <p role="alert" className="text-sm font-bold text-rose-700 dark:text-rose-300 whitespace-pre-line">
            {extraError}
          </p>
        )}
        <div className="flex justify-end gap-2">
          {asks && (
            <button type="button" autoFocus disabled={extraBusy} onClick={() => answer(false)}
                    className="px-4 py-2.5 min-h-[44px] rounded-lg border border-line text-fg hover:border-brand-400 text-xs font-bold uppercase disabled:opacity-50 disabled:cursor-not-allowed">
              {request.cancelLabel ?? 'Cancel'}
            </button>
          )}
          {asks && request.extraLabel && request.onExtra && (
            <button type="button" disabled={extraBusy} aria-busy={extraBusy} onClick={() => void runExtra()}
                    className="px-4 py-2.5 min-h-[44px] rounded-lg border border-line text-fg hover:border-brand-400 text-xs font-bold uppercase disabled:opacity-50 disabled:cursor-not-allowed">
              {extraBusy ? 'Working…' : request.extraLabel}
            </button>
          )}
          <button type="button" autoFocus={!asks} disabled={extraBusy} onClick={() => answer(true)}
                  className="px-4 py-2.5 min-h-[44px] rounded-lg bg-brand hover:bg-brand-700 text-white text-xs font-bold uppercase disabled:opacity-50 disabled:cursor-not-allowed">
            {request.confirmLabel ?? 'OK'}
          </button>
        </div>
      </div>
    </div>
  );
}
