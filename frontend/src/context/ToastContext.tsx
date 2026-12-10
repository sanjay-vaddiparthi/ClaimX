import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import { TOAST_EVENT, type ToastPayload } from '../utils/toast';

interface ToastItem extends ToastPayload {
  id: number;
}

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(0);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const handleToast = (event: Event) => {
      const payload = (event as CustomEvent<ToastPayload>).detail;
      if (!payload?.message) return;

      const id = ++nextId.current;
      setToasts((current) => [...current, { ...payload, id }]);
      timers.current.set(
        id,
        setTimeout(() => {
          setToasts((current) => current.filter((toast) => toast.id !== id));
          timers.current.delete(id);
        }, 5000)
      );
    };

    window.addEventListener(TOAST_EVENT, handleToast);
    return () => {
      window.removeEventListener(TOAST_EVENT, handleToast);
      timers.current.forEach(clearTimeout);
      timers.current.clear();
    };
  }, []);

  const dismiss = (id: number) => {
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer);
    timers.current.delete(id);
    setToasts((current) => current.filter((toast) => toast.id !== id));
  };

  return (
    <>
      {children}
      <div
        className="fixed right-4 top-4 z-[100] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-3"
        aria-live="polite"
        aria-relevant="additions text"
      >
        {toasts.map((toast) => {
          const isSuccess = toast.type === 'success';
          const Icon = isSuccess ? CheckCircle2 : AlertCircle;
          const color = isSuccess ? '#059669' : '#E11D48';

          return (
            <div
              key={toast.id}
              role={isSuccess ? 'status' : 'alert'}
              className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-white/95 p-4 text-sm text-slate-900 shadow-elevated backdrop-blur"
              style={{ borderLeftWidth: 4, borderLeftColor: color }}
            >
              <Icon
                className="mt-0.5 h-5 w-5 shrink-0"
                style={{ color }}
                aria-hidden="true"
              />
              <p className="min-w-0 flex-1 whitespace-pre-line">{toast.message}</p>
              <button
                type="button"
                onClick={() => dismiss(toast.id)}
                className="rounded p-0.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                aria-label="Dismiss notification"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </>
  );
};
