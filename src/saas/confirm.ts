/**
 * An in-page replacement for window.confirm and window.alert: requests wait in
 * a queue and are shown one at a time, oldest first. ConfirmDialog renders the
 * current one; nothing here knows the application.
 */

export type ConfirmRequest = {
  id: number;
  kind: 'confirm' | 'notify';
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /**
   * A third button between the two: runs `onExtra` and leaves the question
   * open. When it throws or rejects, the dialog shows the error's message
   * under the question until the question is closed or a later run succeeds.
   */
  extraLabel?: string;
  onExtra?: () => void | Promise<void>;
};

type Labels = {
  confirmLabel?: string;
  cancelLabel?: string;
  extraLabel?: string;
  onExtra?: () => void | Promise<void>;
};
type Waiting = { request: ConfirmRequest; resolve: (yes: boolean) => void };

export function createConfirmStore() {
  const queue: Waiting[] = [];
  const listeners = new Set<() => void>();
  let nextId = 1;
  const changed = () => listeners.forEach((l) => l());

  const push = (kind: ConfirmRequest['kind'], message: string, labels: Labels) =>
    new Promise<boolean>((resolve) => {
      queue.push({ request: { id: nextId++, kind, message, ...labels }, resolve });
      changed();
    });

  return {
    askConfirm: (message: string, labels: Labels = {}) => push('confirm', message, labels),
    notify: async (message: string, labels: { confirmLabel?: string } = {}) => {
      await push('notify', message, labels);
    },
    current: (): ConfirmRequest | null => queue[0]?.request ?? null,
    /** Answers the request shown; an answer to any other (a stale or repeated one) is ignored. */
    answer(id: number, yes: boolean) {
      if (queue[0]?.request.id !== id) return;
      queue.shift()!.resolve(yes);
      changed();
    },
    /** Back or Escape: No to a question, OK to a notice. False when nothing is shown. */
    dismiss(): boolean {
      const r = queue[0]?.request;
      if (!r) return false;
      this.answer(r.id, r.kind === 'notify');
      return true;
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export type ConfirmStore = ReturnType<typeof createConfirmStore>;

export const confirmStore = createConfirmStore();
export const askConfirm = confirmStore.askConfirm;
export const notify = confirmStore.notify;
