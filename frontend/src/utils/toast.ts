export type ToastType = 'success' | 'error';

export interface ToastPayload {
  type: ToastType;
  message: string;
}

export const TOAST_EVENT = 'claimx:toast';

export function emitToast(payload: ToastPayload): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<ToastPayload>(TOAST_EVENT, { detail: payload }));
  }
}
