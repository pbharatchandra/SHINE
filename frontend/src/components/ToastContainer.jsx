import React from 'react';
import { CheckCircle2, AlertCircle, Info } from 'lucide-react';
import { useStore } from '../context/StoreContext.jsx';

export default function ToastContainer() {
  const { toasts } = useStore();
  if (!toasts.length) return null;

  return (
    <div className="fixed bottom-5 right-5 z-[110] flex flex-col gap-2 max-w-sm w-[calc(100vw-2.5rem)] pointer-events-none">
      {toasts.map((t) => {
        const Icon = t.type === 'success' ? CheckCircle2 : t.type === 'error' ? AlertCircle : Info;
        const tone =
          t.type === 'error'
            ? 'bg-red-950 text-white border-red-800'
            : t.type === 'success'
            ? 'bg-neutral-950 text-white border-neutral-800'
            : 'bg-white text-neutral-950 border-neutral-200 shadow-lg';
        return (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-center gap-2.5 px-4 py-3 border text-xs font-medium rounded-sm shadow-xl animate-shine-fade ${tone}`}
          >
            <Icon className="w-4 h-4 shrink-0" />
            <span className="truncate">{t.message}</span>
          </div>
        );
      })}
    </div>
  );
}
