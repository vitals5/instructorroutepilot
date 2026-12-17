import React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useI18n } from '../../store/I18nContext';
import { useToast } from '../../store/ToastContext';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useToast();
  const { tr } = useI18n();
  if (toasts.length === 0) return null;

  return (
    <div className="no-print fixed right-4 bottom-4 z-[1200] flex w-full max-w-sm flex-col gap-2">
      {toasts.map((t) => {
        const tone =
          t.type === 'success'
            ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
            : t.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-900'
              : t.type === 'warning'
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-slate-200 bg-white text-slate-800';
        return (
          <div
            key={t.id}
            className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs shadow-lg ${tone}`}
          >
            <span className="mt-0.5 shrink-0">
              {t.type === 'success' ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              ) : t.type === 'error' || t.type === 'warning' ? (
                <AlertCircle className="h-4 w-4 text-rose-600" />
              ) : (
                <Info className="h-4 w-4 text-teal-600" />
              )}
            </span>
            <p className="flex-1 leading-relaxed font-medium">{tr(t.text)}</p>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              aria-label={tr('Schließen')}
              className="rounded p-0.5 opacity-60 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
