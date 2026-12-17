import React from 'react';
import { useI18n } from '../../store/I18nContext';

export type UiTone = 'teal' | 'indigo' | 'sky' | 'emerald' | 'amber' | 'slate' | 'rose';

interface TonePalette {
  cardBorder: string;
  topBar: string;
  headerBg: string;
  iconBg: string;
  iconText: string;
  tabActive: string;
  tabBadge: string;
  toggleActiveCard: string;
  toggleTrack: string;
  chipBorder: string;
  chipBg: string;
  progressFill: string;
}

export const UI_TONE_STYLES: Record<UiTone, TonePalette> = {
  teal: {
    cardBorder: 'border-teal-200/80',
    topBar: 'bg-teal-600',
    headerBg: 'bg-gradient-to-r from-teal-50/80 via-teal-50/25 to-white',
    iconBg: 'bg-teal-100/80 ring-1 ring-teal-200/70',
    iconText: 'text-teal-700',
    tabActive: 'bg-teal-700 text-white shadow-xs',
    tabBadge: 'bg-teal-100 text-teal-800',
    toggleActiveCard: 'border-teal-300/90 bg-teal-50/55',
    toggleTrack: 'bg-teal-600',
    chipBorder: 'border-teal-200/70',
    chipBg: 'bg-gradient-to-br from-teal-50/65 to-white',
    progressFill: 'bg-teal-600',
  },
  indigo: {
    cardBorder: 'border-indigo-200/80',
    topBar: 'bg-indigo-600',
    headerBg: 'bg-gradient-to-r from-indigo-50/80 via-indigo-50/25 to-white',
    iconBg: 'bg-indigo-100/80 ring-1 ring-indigo-200/70',
    iconText: 'text-indigo-700',
    tabActive: 'bg-indigo-700 text-white shadow-xs',
    tabBadge: 'bg-indigo-100 text-indigo-800',
    toggleActiveCard: 'border-indigo-300/90 bg-indigo-50/55',
    toggleTrack: 'bg-indigo-600',
    chipBorder: 'border-indigo-200/70',
    chipBg: 'bg-gradient-to-br from-indigo-50/65 to-white',
    progressFill: 'bg-indigo-600',
  },
  sky: {
    cardBorder: 'border-sky-200/80',
    topBar: 'bg-sky-600',
    headerBg: 'bg-gradient-to-r from-sky-50/85 via-sky-50/25 to-white',
    iconBg: 'bg-sky-100/80 ring-1 ring-sky-200/70',
    iconText: 'text-sky-700',
    tabActive: 'bg-sky-700 text-white shadow-xs',
    tabBadge: 'bg-sky-100 text-sky-800',
    toggleActiveCard: 'border-sky-300/90 bg-sky-50/55',
    toggleTrack: 'bg-sky-600',
    chipBorder: 'border-sky-200/70',
    chipBg: 'bg-gradient-to-br from-sky-50/65 to-white',
    progressFill: 'bg-sky-600',
  },
  emerald: {
    cardBorder: 'border-emerald-200/80',
    topBar: 'bg-emerald-600',
    headerBg: 'bg-gradient-to-r from-emerald-50/80 via-emerald-50/25 to-white',
    iconBg: 'bg-emerald-100/80 ring-1 ring-emerald-200/70',
    iconText: 'text-emerald-700',
    tabActive: 'bg-emerald-700 text-white shadow-xs',
    tabBadge: 'bg-emerald-100 text-emerald-800',
    toggleActiveCard: 'border-emerald-300/90 bg-emerald-50/55',
    toggleTrack: 'bg-emerald-600',
    chipBorder: 'border-emerald-200/70',
    chipBg: 'bg-gradient-to-br from-emerald-50/65 to-white',
    progressFill: 'bg-emerald-600',
  },
  amber: {
    cardBorder: 'border-amber-200/80',
    topBar: 'bg-amber-500',
    headerBg: 'bg-gradient-to-r from-amber-50/80 via-amber-50/25 to-white',
    iconBg: 'bg-amber-100/80 ring-1 ring-amber-200/70',
    iconText: 'text-amber-700',
    tabActive: 'bg-amber-700 text-white shadow-xs',
    tabBadge: 'bg-amber-100 text-amber-800',
    toggleActiveCard: 'border-amber-300/90 bg-amber-50/55',
    toggleTrack: 'bg-amber-600',
    chipBorder: 'border-amber-200/70',
    chipBg: 'bg-gradient-to-br from-amber-50/65 to-white',
    progressFill: 'bg-amber-500',
  },
  slate: {
    cardBorder: 'border-slate-200/90',
    topBar: 'bg-slate-600',
    headerBg: 'bg-gradient-to-r from-slate-100/80 via-slate-50/40 to-white',
    iconBg: 'bg-slate-200/70 ring-1 ring-slate-300/70',
    iconText: 'text-slate-700',
    tabActive: 'bg-slate-800 text-white shadow-xs',
    tabBadge: 'bg-slate-200 text-slate-700',
    toggleActiveCard: 'border-slate-300 bg-slate-100/70',
    toggleTrack: 'bg-slate-700',
    chipBorder: 'border-slate-200/90',
    chipBg: 'bg-gradient-to-br from-slate-50 to-white',
    progressFill: 'bg-slate-600',
  },
  rose: {
    cardBorder: 'border-rose-200/80',
    topBar: 'bg-rose-500',
    headerBg: 'bg-gradient-to-r from-rose-50/80 via-rose-50/25 to-white',
    iconBg: 'bg-rose-100/80 ring-1 ring-rose-200/70',
    iconText: 'text-rose-700',
    tabActive: 'bg-rose-700 text-white shadow-xs',
    tabBadge: 'bg-rose-100 text-rose-800',
    toggleActiveCard: 'border-rose-300/90 bg-rose-50/55',
    toggleTrack: 'bg-rose-600',
    chipBorder: 'border-rose-200/80',
    chipBg: 'bg-gradient-to-br from-rose-50/65 to-white',
    progressFill: 'bg-rose-600',
  },
};

export interface SectionCardProps {
  tone?: UiTone;
  icon?: React.ReactNode;
  leadingVisual?: React.ReactNode;
  title: string;
  subtitle?: string;
  badge?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export const SectionCard: React.FC<SectionCardProps> = ({
  tone = 'teal',
  icon,
  leadingVisual,
  title,
  subtitle,
  badge,
  action,
  children,
  className = '',
}) => {
  const { tr } = useI18n();
  const palette = UI_TONE_STYLES[tone];
  return (
    <section
      className={`overflow-hidden rounded-2xl border ${palette.cardBorder} bg-white shadow-xs ${className}`}
    >
      <div className={`h-[3px] w-full ${palette.topBar} opacity-85`} />
      <div
        className={`flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3.5 sm:px-5 sm:py-4 ${palette.headerBg}`}
      >
        <div className="flex min-w-0 items-center gap-3">
          {leadingVisual
            ? leadingVisual
            : icon && (
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${palette.iconBg} ${palette.iconText}`}
                >
                  {icon}
                </div>
              )}
          <div className="min-w-0">
            <h2 className="text-base font-semibold tracking-tight text-slate-900">{tr(title)}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-slate-500">{tr(subtitle)}</p>}
          </div>
        </div>
        {(badge || action) && (
          <div className="flex flex-wrap items-center gap-2">
            {badge}
            {action}
          </div>
        )}
      </div>
      <div className="min-w-0 p-3.5 sm:p-5">{children}</div>
    </section>
  );
};

export interface SegmentedTabItem<T extends string> {
  id: T;
  label: string;
  icon?: React.ReactNode;
  badge?: string | number;
  tone?: UiTone;
}

export interface SegmentedTabsProps<T extends string> {
  items: Array<SegmentedTabItem<T>>;
  value: T;
  onChange: (next: T) => void;
  className?: string;
}

export function SegmentedTabs<T extends string>({
  items,
  value,
  onChange,
  className = '',
}: SegmentedTabsProps<T>) {
  const { tr } = useI18n();
  return (
    <div
      role="tablist"
      className={`no-print flex flex-wrap gap-1.5 rounded-2xl border border-slate-200/90 bg-white/90 p-1.5 shadow-xs backdrop-blur-sm ${className}`}
    >
      {items.map((item) => {
        const active = value === item.id;
        const palette = UI_TONE_STYLES[item.tone ?? 'teal'];
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all sm:text-sm ${
              active
                ? palette.tabActive
                : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
            }`}
          >
            {item.icon && (
              <span className={active ? 'text-white' : palette.iconText}>{item.icon}</span>
            )}
            <span>{tr(item.label)}</span>
            {item.badge !== undefined && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10.5px] font-bold ${
                  active ? 'bg-white/20 text-white' : palette.tabBadge
                }`}
              >
                {typeof item.badge === 'string' ? tr(item.badge) : item.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export interface ToggleOptionCardProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  title: React.ReactNode;
  description: React.ReactNode;
  tone?: UiTone;
  disabled?: boolean;
  badge?: React.ReactNode;
  className?: string;
}

export const ToggleOptionCard: React.FC<ToggleOptionCardProps> = ({
  checked,
  onChange,
  title,
  description,
  tone = 'teal',
  disabled = false,
  badge,
  className = '',
}) => {
  const { tr } = useI18n();
  const palette = UI_TONE_STYLES[tone];
  return (
    <label
      className={`group flex items-start justify-between gap-3 rounded-xl border p-3.5 text-xs transition-all ${
        disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
      } ${
        checked
          ? palette.toggleActiveCard
          : 'border-slate-200 bg-slate-50/70 hover:border-slate-300 hover:bg-slate-50'
      } ${className}`}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="sr-only"
      />
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="text-slate-900">{typeof title === 'string' ? tr(title) : title}</strong>
          {badge}
        </div>
        <div className="leading-relaxed text-slate-600">
          {typeof description === 'string' ? tr(description) : description}
        </div>
      </div>
      <span
        aria-hidden="true"
        className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
          checked ? palette.toggleTrack : 'bg-slate-300'
        }`}
      >
        <span
          className={`h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
            checked ? 'translate-x-4' : 'translate-x-0'
          }`}
        />
      </span>
    </label>
  );
};

export interface SummaryMetricItem {
  label: string;
  value: React.ReactNode;
  hint?: string;
  icon?: React.ReactNode;
  tone?: UiTone;
}

export const SummaryStrip: React.FC<{
  items: SummaryMetricItem[];
  className?: string;
}> = ({ items, className = '' }) => {
  const { tr } = useI18n();
  return (
  <div className={`grid grid-cols-2 gap-3 lg:grid-cols-4 ${className}`}>
    {items.map((item, idx) => {
      const palette = UI_TONE_STYLES[item.tone ?? 'teal'];
      return (
        <div
          key={`${item.label}-${idx}`}
          className={`flex items-center gap-3 rounded-2xl border ${palette.chipBorder} ${palette.chipBg} px-3.5 py-3 shadow-xs`}
        >
          {item.icon && (
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${palette.iconBg} ${palette.iconText}`}
            >
              {item.icon}
            </div>
          )}
          <div className="min-w-0">
            <div className="truncate text-[11px] font-medium text-slate-500">{tr(item.label)}</div>
            <div className="truncate text-sm font-bold text-slate-900">
              {typeof item.value === 'string' ? tr(item.value) : item.value}
            </div>
            {item.hint && (
              <div className="truncate text-[10.5px] text-slate-500">{tr(item.hint)}</div>
            )}
          </div>
        </div>
      );
    })}
  </div>
  );
};

export const MiniProgressBar: React.FC<{
  label: string;
  current: number;
  target: number;
  tone?: UiTone;
}> = ({ label, current, target, tone = 'emerald' }) => {
  const { tr } = useI18n();
  const palette = UI_TONE_STYLES[tone];
  const pct = target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 0;
  return (
    <div className="min-w-[92px] flex-1 rounded-lg border border-slate-200/80 bg-white/90 px-2.5 py-1.5">
      <div className="flex items-center justify-between gap-1.5 text-[10.5px] font-semibold">
        <span className="text-slate-700">{tr(label)}</span>
        <span className="font-mono text-slate-900">
          {current}/{target}
        </span>
      </div>
      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full rounded-full transition-all ${palette.progressFill}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
};
