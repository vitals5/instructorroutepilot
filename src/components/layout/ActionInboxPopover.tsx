import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  Send,
  Sparkles,
  Users,
  WifiOff,
  Compass,
} from 'lucide-react';
import type { InboxActionItem } from '../../domain/uiNavigation';
import { useI18n } from '../../store/I18nContext';

interface ActionInboxPopoverProps {
  items: InboxActionItem[];
  onSelectItem: (item: InboxActionItem) => void;
}

const TONE_BADGE_CLASS: Record<InboxActionItem['tone'], string> = {
  amber: 'border-amber-200 bg-amber-50 text-amber-800',
  rose: 'border-rose-200 bg-rose-50 text-rose-800',
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  indigo: 'border-indigo-200 bg-indigo-50 text-indigo-800',
};

const TONE_ICON_CLASS: Record<InboxActionItem['tone'], string> = {
  amber: 'bg-amber-100 text-amber-700',
  rose: 'bg-rose-100 text-rose-700',
  emerald: 'bg-emerald-100 text-emerald-700',
  indigo: 'bg-indigo-100 text-indigo-700',
};

function renderItemIcon(item: InboxActionItem) {
  switch (item.type) {
    case 'slot_requests':
      return <CalendarClock className="h-4 w-4" />;
    case 'offline_signatures':
      return <WifiOff className="h-4 w-4" />;
    case 'ai_proposal':
      return <Sparkles className="h-4 w-4" />;
    case 'ai_error':
      return <AlertTriangle className="h-4 w-4" />;
    case 'unpublished_drafts':
      return <Send className="h-4 w-4" />;
    case 'standby_radar':
      return <Users className="h-4 w-4" />;
    case 'onboarding':
      return <Compass className="h-4 w-4" />;
    default:
      return <Bell className="h-4 w-4" />;
  }
}

/**
 * Compact header bell popover aggregating pending actions (slot requests,
 * unpublished drafts, standby radar gaps, offline signatures, and AI proposals).
 */
export const ActionInboxPopover: React.FC<ActionInboxPopoverProps> = ({
  items,
  onSelectItem,
}) => {
  const { tr } = useI18n();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const totalCount = items.reduce((sum, item) => sum + item.count, 0);
  const hasUrgent = items.some((i) => i.tone === 'rose' || i.tone === 'amber');

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label={
          totalCount > 0
            ? tr('Offene Aufgaben & Hinweise ({{v0}})', { v0: totalCount })
            : tr('Aufgaben-Posteingang (alles erledigt)')
        }
        title={
          totalCount > 0
            ? tr('{{v0}} offene Aufgabe{{v1}}', { v0: totalCount, v1: totalCount === 1 ? '' : 'n' })
            : tr('Aufgaben-Posteingang')
        }
        className={`relative inline-flex h-9 w-9 items-center justify-center rounded-xl border transition-colors ${
          totalCount > 0
            ? hasUrgent
              ? 'border-amber-200 bg-amber-50/90 text-amber-800 hover:bg-amber-100'
              : 'border-indigo-200 bg-indigo-50/90 text-indigo-800 hover:bg-indigo-100'
            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
        }`}
      >
        <Bell className="h-4 w-4" />
        {totalCount > 0 && (
          <span
            className={`absolute -end-1.5 -top-1.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1 text-[10px] font-bold text-white shadow-2xs ${
              items.some((i) => i.tone === 'rose')
                ? 'bg-rose-600'
                : hasUrgent
                  ? 'bg-amber-600'
                  : 'bg-indigo-600'
            }`}
          >
            {totalCount > 99 ? '99+' : totalCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={tr('Offene Aufgaben & Hinweise')}
          className="absolute end-0 top-full z-[1050] mt-2 w-80 max-w-[90vw] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
        >
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/80 px-4 py-2.5">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-700">
              {tr('Aufgaben & Hinweise')}</span>
            {totalCount > 0 && (
              <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                {totalCount} offen
              </span>
            )}
          </div>

          {items.length === 0 ? (
            <div className="flex flex-col items-center gap-1.5 px-4 py-6 text-center">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                <CheckCircle2 className="h-5 w-5" />
              </div>
              <p className="text-xs font-semibold text-slate-800">{tr('Alles erledigt')}</p>
              <p className="text-[11px] text-slate-500">
                {tr('Aktuell gibt es keine offenen Terminwünsche, Entwürfe oder Nachrücker-Lücken.')}</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
              {items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onSelectItem(item);
                  }}
                  className="flex w-full items-start gap-3 px-4 py-3 text-start transition-colors hover:bg-slate-50"
                >
                  <div
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${TONE_ICON_CLASS[item.tone]}`}
                  >
                    {renderItemIcon(item)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-slate-900">
                        {item.titleTemplate
                          ? tr(item.titleTemplate, item.titleParams)
                          : tr(item.title)}
                      </span>
                      <span
                        className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-bold ${TONE_BADGE_CLASS[item.tone]}`}
                      >
                        {item.count}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
                      {tr(item.subtitle)}
                    </p>
                  </div>
                  <ChevronRight className="mt-2 h-3.5 w-3.5 shrink-0 text-slate-400" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
