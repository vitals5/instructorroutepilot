import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Lightbulb,
  ListTree,
  Printer,
  Search,
  X,
} from 'lucide-react';
import { APP_VERSION_INFO } from '../../domain/version';
import { searchManualEntries } from '../../help/helpSearch';
import { HELP_CATEGORIES, HELP_CATEGORY_MAP, MANUAL_ENTRIES } from '../../help/manualEntries';
import type { HelpCategoryId, HelpRole } from '../../help/manualTypes';
import { useHelp } from '../../store/HelpContext';
import {
  BRAND_BENEFIT_ITEMS,
  BrandBenefitBadge,
  BrandLogo,
} from '../common/BrandLogo';
import { HighlightText } from './HighlightText';
import { useI18n } from '../../store/I18nContext';

const ROLE_LABELS: Record<HelpRole, string> = {
  instructor: 'Fahrlehrer',
  student: 'Fahrschüler',
  admin: 'Admin',
};

export const HelpManualView: React.FC = () => {
  const { tr } = useI18n();
  const {
    currentRole,
    query,
    setQuery,
    categoryFilter,
    setCategoryFilter,
    roleFilter,
    setRoleFilter,
    activeEntryId,
    setActiveEntryId,
    navigateToDeepLink,
    canNavigateTo,
  } = useHelp();

  const searchRef = useRef<HTMLInputElement | null>(null);
  const [highlightedCardId, setHighlightedCardId] = useState<string | null>(null);

  useEffect(() => {
    if (!activeEntryId) return;
    const el = document.getElementById(`manual-${activeEntryId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setHighlightedCardId(activeEntryId);
      const timer = window.setTimeout(() => setHighlightedCardId(null), 2200);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [activeEntryId]);

  const availableCategories = useMemo(() => {
    const counts = new Map<HelpCategoryId, number>();
    for (const entry of MANUAL_ENTRIES) {
      if (roleFilter !== 'all' && !entry.roles.includes(roleFilter)) continue;
      counts.set(entry.category, (counts.get(entry.category) ?? 0) + 1);
    }
    return HELP_CATEGORIES.filter((cat) => (counts.get(cat.id) ?? 0) > 0).map(
      (cat) => ({
        ...cat,
        count: counts.get(cat.id) ?? 0,
      }),
    );
  }, [roleFilter]);

  const matches = useMemo(
    () =>
      searchManualEntries(MANUAL_ENTRIES, {
        query,
        roleFilter,
        categoryFilter,
      }),
    [query, roleFilter, categoryFilter],
  );

  const groupedByCategory = useMemo(() => {
    const groups: Array<{
      categoryId: HelpCategoryId;
      label: string;
      description: string;
      items: typeof matches;
    }> = [];

    if (query.trim()) {
      // Preserve relevance ranking during active search
      return null;
    }

    const byCat = new Map<HelpCategoryId, typeof matches>();
    for (const m of matches) {
      const list = byCat.get(m.entry.category) ?? [];
      list.push(m);
      byCat.set(m.entry.category, list);
    }

    for (const cat of HELP_CATEGORIES) {
      const items = byCat.get(cat.id);
      if (items && items.length > 0) {
        groups.push({
          categoryId: cat.id,
          label: cat.label,
          description: cat.description,
          items,
        });
      }
    }
    return groups;
  }, [matches, query]);

  const jumpToEntry = (entryId: string) => {
    setActiveEntryId(entryId);
    const el = document.getElementById(`manual-${entryId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setHighlightedCardId(entryId);
      window.setTimeout(() => setHighlightedCardId(null), 2200);
    }
  };

  return (
    <div className="print-manual space-y-6">
      {/* Header Banner (visible in both screen and print) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <BrandLogo variant="horizontal" className="h-10 w-auto" />
            <div>
              <h2 className="text-base font-bold text-slate-900 sm:text-lg">
                {tr('Benutzerhandbuch & Betriebsdokumentation')}</h2>
              <p className="text-xs text-slate-500 sm:text-sm">
                {tr('Vollständige Offline-/Bundle-Dokumentation passend zu Version')}{' '}
                <span className="font-mono font-semibold text-slate-700">
                  {APP_VERSION_INFO.label}
                </span>{' '}
                {tr('· Ansicht:')}{' '}
                <strong>
                  {roleFilter === 'all'
                    ? tr('Alle Rollen')
                    : ROLE_LABELS[roleFilter]}
                </strong>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="no-print inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:text-sm"
          >
            <Printer className="h-4 w-4" />
            <span>{tr('Drucken / als PDF')}</span>
          </button>
        </div>

        <div className="no-print mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {BRAND_BENEFIT_ITEMS.map((item) => (
            <div
              key={item.variant}
              className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2"
            >
              <BrandBenefitBadge variant={item.variant} className="h-10 w-10 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-[#072f53]">{item.title}</div>
                <p className="line-clamp-2 text-[11px] leading-snug text-slate-600">
                  {item.description}
                </p>
              </div>
            </div>
          ))}
        </div>

        {/* Search & Filter Controls */}
        <div className="no-print mt-5 space-y-3 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[260px] flex-1">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={tr('Handbuch durchsuchen (z. B. B197, RMB 828, Nachtfahrt, Gespann, Backup)…')}
                className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-9 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label={tr('Suche zurücksetzen')}
                  className="absolute top-2 right-2.5 rounded-md p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
              {(
                [
                  { id: currentRole, label: `Meine Rolle (${ROLE_LABELS[currentRole]})` },
                  { id: 'all', label: 'Alle Rollen' },
                  ...(currentRole !== 'instructor'
                    ? [{ id: 'instructor' as const, label: 'Fahrlehrer' }]
                    : []),
                  ...(currentRole !== 'student'
                    ? [{ id: 'student' as const, label: 'Schüler' }]
                    : []),
                  ...(currentRole !== 'admin'
                    ? [{ id: 'admin' as const, label: 'Admin' }]
                    : []),
                ] as Array<{ id: HelpRole | 'all'; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setRoleFilter(opt.id);
                    setCategoryFilter('all');
                  }}
                  className={`rounded-lg px-2.5 py-1.5 transition-colors ${
                    roleFilter === opt.id
                      ? 'bg-white text-teal-800 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                categoryFilter === 'all'
                  ? 'bg-teal-700 text-white'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {tr('Alle Themen')}</button>
            {availableCategories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() =>
                  setCategoryFilter(categoryFilter === cat.id ? 'all' : cat.id)
                }
                className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                  categoryFilter === cat.id
                    ? 'bg-teal-700 text-white'
                    : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {cat.label} ({cat.count})
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Table of Contents (Inhaltsverzeichnis) */}
      {matches.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <ListTree className="h-4 w-4 text-teal-700" />
            <h3 className="text-sm font-bold text-slate-900">
              {tr('Inhaltsverzeichnis (')}{matches.length}{' '}
              {matches.length === 1 ? tr('Thema') : tr('Themen')})
            </h3>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {matches.map(({ entry }) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => jumpToEntry(entry.id)}
                className="flex flex-col items-start rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 text-left transition-colors hover:border-teal-300 hover:bg-teal-50/50"
              >
                <span className="text-[10px] font-semibold tracking-wide text-teal-700 uppercase">
                  {HELP_CATEGORY_MAP[entry.category]?.label}
                </span>
                <span className="mt-0.5 text-xs font-semibold text-slate-800">
                  <HighlightText text={entry.title} query={query} />
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Results / Articles */}
      {matches.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <p className="text-sm font-semibold text-slate-800">
            {tr('Keine Handbucheinträge für „')}{query}{tr('“ gefunden.')}</p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            {categoryFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setCategoryFilter('all')}
                className="rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white"
              >
                {tr('Bereichsfilter aufheben')}</button>
            )}
            {roleFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setRoleFilter('all')}
                className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700"
              >
                {tr('Alle Rollen einblenden')}</button>
            )}
          </div>
        </div>
      ) : groupedByCategory ? (
        <div className="space-y-8">
          {groupedByCategory.map((group) => (
            <section key={group.categoryId} className="space-y-4">
              <div className="border-b border-slate-200 pb-2">
                <h3 className="text-base font-bold text-slate-900">
                  {group.label}
                </h3>
                <p className="text-xs text-slate-500">{group.description}</p>
              </div>

              <div className="grid grid-cols-1 gap-4">
                {group.items.map(({ entry }) => (
                  <ManualArticleCard
                    key={entry.id}
                    entry={entry}
                    query={query}
                    isHighlighted={highlightedCardId === entry.id}
                    canNavigate={canNavigateTo(entry.deepLink)}
                    onNavigate={() =>
                      entry.deepLink && navigateToDeepLink(entry.deepLink)
                    }
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="text-xs font-semibold text-slate-500">
            {tr('Suchergebnisse sortiert nach Relevanz (Titel & Schlagwörter vor Fließtext):')}</div>
          {matches.map(({ entry }) => (
            <ManualArticleCard
              key={entry.id}
              entry={entry}
              query={query}
              isHighlighted={highlightedCardId === entry.id}
              canNavigate={canNavigateTo(entry.deepLink)}
              onNavigate={() =>
                entry.deepLink && navigateToDeepLink(entry.deepLink)
              }
            />
          ))}
        </div>
      )}
    </div>
  );
};

interface ManualArticleCardProps {
  entry: (typeof MANUAL_ENTRIES)[number];
  query: string;
  isHighlighted: boolean;
  canNavigate: boolean;
  onNavigate: () => void;
}

const ManualArticleCard: React.FC<ManualArticleCardProps> = ({
  entry,
  query,
  isHighlighted,
  canNavigate,
  onNavigate,
}) => {
  const { tr } = useI18n();
  return (
    <article
      id={`manual-${entry.id}`}
      className={`print-manual-card scroll-mt-6 rounded-2xl border bg-white p-5 shadow-xs transition-all sm:p-6 ${
        isHighlighted
          ? 'border-teal-500 ring-2 ring-teal-500/30'
          : 'border-slate-200'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-semibold text-teal-800">
              {HELP_CATEGORY_MAP[entry.category]?.label}
            </span>
            {entry.roles.map((r) => (
              <span
                key={r}
                className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600"
              >
                {ROLE_LABELS[r]}
              </span>
            ))}
          </div>
          <h4 className="text-base font-bold text-slate-900">
            <HighlightText text={entry.title} query={query} />
          </h4>
        </div>

        {canNavigate && entry.deepLink && (
          <button
            type="button"
            onClick={onNavigate}
            className="no-print inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100"
          >
            <span>{tr('Bereich öffnen:')}{' '}{entry.deepLink.label}</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <p className="mt-2.5 text-sm leading-relaxed text-slate-700">
        <HighlightText text={entry.summary} query={query} />
      </p>

      <ol className="mt-3.5 space-y-2">
        {entry.steps.map((step, idx) => (
          <li
            key={idx}
            className="flex gap-2.5 text-sm leading-relaxed text-slate-700"
          >
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-700 text-[11px] font-bold text-white">
              {idx + 1}
            </span>
            <span>
              <HighlightText text={step} query={query} />
            </span>
          </li>
        ))}
      </ol>

      {entry.tip && (
        <div className="mt-4 flex gap-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs leading-relaxed text-amber-950">
          <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            <span className="font-bold">{tr('Praxis-Tipp:')}</span>
            <HighlightText text={entry.tip} query={query} />
          </div>
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-1.5 border-t border-slate-100 pt-3">
        {entry.keywords.map((kw) => (
          <span
            key={kw}
            className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600"
          >
            <HighlightText text={kw} query={query} />
          </span>
        ))}
      </div>
    </article>
  );
};
