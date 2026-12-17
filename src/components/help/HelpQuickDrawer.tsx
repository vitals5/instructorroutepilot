import React, { useEffect, useMemo, useRef } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  Lightbulb,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { searchManualEntries } from '../../help/helpSearch';
import { HELP_CATEGORY_MAP, MANUAL_ENTRIES } from '../../help/manualEntries';
import type { HelpRole } from '../../help/manualTypes';
import { APP_VERSION_INFO } from '../../domain/version';
import { useHelp } from '../../store/HelpContext';
import { HighlightText } from './HighlightText';
import { useI18n } from '../../store/I18nContext';

const ROLE_LABELS: Record<HelpRole, string> = {
  instructor: 'Fahrlehrer',
  student: 'Fahrschüler',
  admin: 'Admin',
};

export const HelpQuickDrawer: React.FC = () => {
  const { tr } = useI18n();
  const {
    currentRole,
    drawerOpen,
    closeQuickHelp,
    openFullManual,
    query,
    setQuery,
    categoryFilter,
    setCategoryFilter,
    roleFilter,
    setRoleFilter,
    activeEntryId,
    setActiveEntryId,
    focusSignal,
    navigateToDeepLink,
    canNavigateTo,
  } = useHelp();

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!drawerOpen) return;
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [drawerOpen, focusSignal]);

  const matches = useMemo(
    () =>
      searchManualEntries(MANUAL_ENTRIES, {
        query,
        roleFilter,
        categoryFilter,
      }),
    [query, roleFilter, categoryFilter],
  );

  const allCategoryMatchesCount = useMemo(() => {
    if (categoryFilter === 'all' || !query.trim()) return 0;
    return searchManualEntries(MANUAL_ENTRIES, {
      query,
      roleFilter,
      categoryFilter: 'all',
    }).length;
  }, [query, roleFilter, categoryFilter]);

  const activeEntry = useMemo(
    () =>
      activeEntryId
        ? MANUAL_ENTRIES.find((e) => e.id === activeEntryId) ?? null
        : null,
    [activeEntryId],
  );

  if (!drawerOpen) return null;

  const activeCategoryMeta =
    categoryFilter !== 'all' ? HELP_CATEGORY_MAP[categoryFilter] : null;

  return (
    <div
      className="no-print fixed inset-0 z-[1200] flex justify-end bg-slate-900/40 backdrop-blur-[1px]"
      onClick={closeQuickHelp}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={tr('Schnellhilfe und Handbuch')}
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-xl flex-col border-l border-slate-200 bg-white shadow-2xl"
      >
        {/* Drawer Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-teal-700 text-white">
                <BookOpen className="h-4 w-4" />
              </span>
              <h2 className="text-base font-bold text-slate-900">
                {tr('Schnellhilfe & Handbuch')}</h2>
              <span className="rounded bg-slate-200/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                {APP_VERSION_INFO.label}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {tr('Sofortige Suche ohne Server-Abfrage ·')}{' '}<kbd className="rounded border border-slate-300 bg-white px-1 py-0.5 font-mono text-[10px]">Strg+K</kbd> {tr('zum Öffnen,')}{' '}<kbd className="rounded border border-slate-300 bg-white px-1 py-0.5 font-mono text-[10px]">Esc</kbd> {tr('zum Schließen')}</p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                openFullManual({
                  category: categoryFilter,
                  query,
                  entryId: activeEntry?.id ?? null,
                })
              }
              className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>{tr('Vollständiges Handbuch')}</span>
            </button>
            <button
              type="button"
              onClick={closeQuickHelp}
              aria-label={tr('Hilfe schließen')}
              className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Search & Filters */}
        <div className="space-y-2.5 border-b border-slate-200 px-5 py-3.5">
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (activeEntryId) setActiveEntryId(null);
              }}
              placeholder={tr('Thema, Kennzeichen (RMB 828), B197, Nachtfahrt, Backup suchen…')}
              className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-9 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label={tr('Suchfeld leeren')}
                className="absolute top-2 right-2.5 rounded-md p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {activeCategoryMeta ? (
                <button
                  type="button"
                  onClick={() => setCategoryFilter('all')}
                  className="inline-flex items-center gap-1 rounded-full border border-teal-300 bg-teal-50 px-2.5 py-1 font-semibold text-teal-900 hover:bg-teal-100"
                >
                  <span>{tr('Bereich:')}{' '}{activeCategoryMeta.label}</span>
                  <X className="h-3 w-3" />
                </button>
              ) : (
                <span className="text-slate-500">
                  {query.trim()
                    ? tr('{{v0}} Treffer', { v0: matches.length })
                    : tr('{{v0}} Themen im Handbuch', { v0: matches.length })}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() =>
                setRoleFilter(roleFilter === currentRole ? 'all' : currentRole)
              }
              className={`rounded-full border px-2.5 py-1 font-medium transition-colors ${
                roleFilter === 'all'
                  ? 'border-slate-300 bg-slate-100 text-slate-800'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {roleFilter === currentRole
                ? tr('Nur Rolle: {{v0}}', { v0: ROLE_LABELS[currentRole] })
                : tr('Alle Rollen sichtbar')}
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {activeEntry ? (
            <div className="space-y-4">
              <button
                type="button"
                onClick={() => setActiveEntryId(null)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>{tr('Zurück zur Trefferliste')}</span>
              </button>

              <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-semibold text-teal-800">
                    {HELP_CATEGORY_MAP[activeEntry.category]?.label}
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {activeEntry.roles.map((r) => (
                      <span
                        key={r}
                        className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600"
                      >
                        {ROLE_LABELS[r]}
                      </span>
                    ))}
                  </div>
                </div>

                <h3 className="text-base font-bold text-slate-900">
                  <HighlightText text={activeEntry.title} query={query} />
                </h3>

                <p className="text-sm leading-relaxed text-slate-700">
                  <HighlightText text={activeEntry.summary} query={query} />
                </p>

                <div className="pt-2">
                  <div className="mb-2 text-xs font-bold tracking-wide text-slate-500 uppercase">
                    {tr('Schritt-für-Schritt')}</div>
                  <ol className="space-y-2">
                    {activeEntry.steps.map((step, idx) => (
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
                </div>

                {activeEntry.tip && (
                  <div className="mt-3 flex gap-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs leading-relaxed text-amber-950">
                    <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <div>
                      <span className="font-bold">{tr('Praxis-Tipp:')}</span>
                      <HighlightText text={activeEntry.tip} query={query} />
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap gap-1.5 border-t border-slate-100 pt-3">
                  {activeEntry.keywords.map((kw) => (
                    <span
                      key={kw}
                      className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600"
                    >
                      <HighlightText text={kw} query={query} />
                    </span>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  {canNavigateTo(activeEntry.deepLink) && activeEntry.deepLink ? (
                    <button
                      type="button"
                      onClick={() => navigateToDeepLink(activeEntry.deepLink!)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                    >
                      <span>{tr('Bereich öffnen:')}{' '}{activeEntry.deepLink.label}</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-400">
                      {tr('Hinweisthema ohne Bereichssprung')}</span>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      openFullManual({
                        category: activeEntry.category,
                        query,
                        entryId: activeEntry.id,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    <span>{tr('Im Handbuch anzeigen')}</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {matches.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center">
                  <Sparkles className="mx-auto h-6 w-6 text-slate-400" />
                  <p className="mt-2 text-sm font-semibold text-slate-800">
                    {tr('Keine passenden Einträge gefunden')}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {tr('Versuchen Sie ein anderes Stichwort (z. B. „B197“, „Nachtfahrt“, „Filiale“ oder „Passwort“).')}</p>
                  {categoryFilter !== 'all' && allCategoryMatchesCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setCategoryFilter('all')}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                    >
                      <span>
                        {tr('In allen Bereichen suchen (')}{allCategoryMatchesCount} {tr('Treffer)')}</span>
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {categoryFilter !== 'all' &&
                    allCategoryMatchesCount > matches.length && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-200 bg-teal-50/70 px-3 py-2 text-xs text-teal-900">
                        <span>
                          {tr('Aktuell vorgefiltert auf')}{' '}
                          <strong>{activeCategoryMeta?.label}</strong>.
                        </span>
                        <button
                          type="button"
                          onClick={() => setCategoryFilter('all')}
                          className="font-semibold underline hover:text-teal-700"
                        >
                          {tr('Alle Bereiche (')}{allCategoryMatchesCount} {tr('Treffer)')}</button>
                      </div>
                    )}

                  {matches.map(({ entry, snippet, matchedKeywords }) => (
                    <div
                      key={entry.id}
                      className="group rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs transition-colors hover:border-teal-300"
                    >
                      <button
                        type="button"
                        onClick={() => setActiveEntryId(entry.id)}
                        className="w-full text-left"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                            {HELP_CATEGORY_MAP[entry.category]?.label}
                          </span>
                          <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-teal-700" />
                        </div>

                        <h3 className="mt-1.5 text-sm font-bold text-slate-900 group-hover:text-teal-800">
                          <HighlightText text={entry.title} query={query} />
                        </h3>

                        <p className="mt-1 text-xs leading-relaxed text-slate-600">
                          <HighlightText text={snippet} query={query} />
                        </p>
                      </button>

                      {(matchedKeywords.length > 0 ||
                        canNavigateTo(entry.deepLink)) && (
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
                          <div className="flex flex-wrap gap-1">
                            {(matchedKeywords.length > 0
                              ? matchedKeywords
                              : entry.keywords
                            )
                              .slice(0, 3)
                              .map((kw) => (
                                <span
                                  key={kw}
                                  className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600"
                                >
                                  <HighlightText text={kw} query={query} />
                                </span>
                              ))}
                          </div>

                          {canNavigateTo(entry.deepLink) && entry.deepLink && (
                            <button
                              type="button"
                              onClick={() => navigateToDeepLink(entry.deepLink!)}
                              className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-100"
                            >
                              <span>{tr('Bereich öffnen')}</span>
                              <ArrowUpRight className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
