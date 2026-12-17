import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CalendarClock,
  CarFront,
  CornerDownLeft,
  Search,
  Settings,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import {
  SETTINGS_SEARCH_INDEX,
  searchCommandPalette,
  type CommandPaletteActionSpec,
  type CommandPaletteCategory,
  type CommandPaletteItem,
  type UnifiedSettingsSectionId,
} from '../../domain/uiNavigation';
import { MANUAL_ENTRIES } from '../../help/manualEntries';
import { useI18n } from '../../store/I18nContext';
import type { InstructorWorkspaceDto } from '../../types/api';

interface CommandPaletteModalProps {
  isOpen: boolean;
  onClose: () => void;
  workspace: InstructorWorkspaceDto | null;
  canManageSchool: boolean;
  actions: CommandPaletteActionSpec[];
  onExecuteAction: (spec: CommandPaletteActionSpec) => void;
  onSelectStudent: (studentId: string, openSlotFinder?: boolean) => void;
  onSelectVehicle: (vehicleId: string) => void;
  onSelectSettingsSection: (section: UnifiedSettingsSectionId) => void;
  onSelectManualEntry: (entryId: string) => void;
}

const CATEGORY_ICON: Record<CommandPaletteCategory, React.ReactNode> = {
  action: <Sparkles className="h-4 w-4 text-indigo-600" />,
  student: <Users className="h-4 w-4 text-emerald-600" />,
  vehicle: <CarFront className="h-4 w-4 text-sky-600" />,
  setting: <Settings className="h-4 w-4 text-slate-600" />,
  manual: <BookOpen className="h-4 w-4 text-teal-600" />,
};

const CATEGORY_BADGE_CLASS: Record<CommandPaletteCategory, string> = {
  action: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  student: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  vehicle: 'bg-sky-50 text-sky-700 border-sky-200',
  setting: 'bg-slate-100 text-slate-700 border-slate-200',
  manual: 'bg-teal-50 text-teal-700 border-teal-200',
};

/**
 * Global Strg+K Command Palette searching quick actions, students, vehicles,
 * unified settings sections, and searchable manual articles in one dialog.
 */
export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  isOpen,
  onClose,
  workspace,
  canManageSchool,
  actions,
  onExecuteAction,
  onSelectStudent,
  onSelectVehicle,
  onSelectSettingsSection,
  onSelectManualEntry,
}) => {
  const { tr } = useI18n();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const visibleSettings = useMemo(
    () =>
      SETTINGS_SEARCH_INDEX.filter(
        (item) => !item.adminOnly || canManageSchool,
      ),
    [canManageSchool],
  );

  const visibleManualEntries = useMemo(
    () =>
      MANUAL_ENTRIES.filter((entry) => {
        if (canManageSchool) return entry.roles.includes('instructor') || entry.roles.includes('admin');
        return entry.roles.includes('instructor');
      }),
    [canManageSchool],
  );

  const results = useMemo(
    () =>
      searchCommandPalette({
        query,
        actions,
        students: workspace?.students ?? [],
        vehicles: workspace?.vehicles ?? [],
        settings: visibleSettings,
        manualEntries: visibleManualEntries,
        limit: 14,
      }),
    [query, actions, workspace?.students, workspace?.vehicles, visibleSettings, visibleManualEntries],
  );

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setActiveIndex(0);
      const t = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 20);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [isOpen]);

  useEffect(() => {
    if (activeIndex >= results.length) {
      setActiveIndex(0);
    }
  }, [results.length, activeIndex]);

  useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLElement>(
      `[data-palette-idx="${activeIndex}"]`,
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  const handleChoose = (item: CommandPaletteItem) => {
    onClose();
    if (item.category === 'action' && item.actionSpec) {
      onExecuteAction(item.actionSpec);
      return;
    }
    if (item.category === 'student' && item.studentId) {
      onSelectStudent(item.studentId, false);
      return;
    }
    if (item.category === 'vehicle' && item.vehicleId) {
      onSelectVehicle(item.vehicleId);
      return;
    }
    if (item.category === 'setting' && item.settingsSection) {
      onSelectSettingsSection(item.settingsSection);
      return;
    }
    if (item.category === 'manual' && item.manualEntryId) {
      onSelectManualEntry(item.manualEntryId);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="no-print fixed inset-0 z-[1210] flex items-start justify-center bg-slate-950/50 px-3 pt-12 backdrop-blur-[1px] sm:pt-20"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={tr('Globale Schnellsuche & Befehle')}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActiveIndex((prev) => (results.length > 0 ? (prev + 1) % results.length : 0));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActiveIndex((prev) =>
              results.length > 0 ? (prev - 1 + results.length) % results.length : 0,
            );
          } else if (e.key === 'Enter' && results[activeIndex]) {
            e.preventDefault();
            handleChoose(results[activeIndex]);
          }
        }}
      >
        <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3">
          <Search className="h-5 w-5 shrink-0 text-slate-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder={tr('Suche nach Schüler, Aktion, Fahrzeug, Einstellung oder Hilfe…')}
            className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              {tr('Leeren')}</button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={tr('Schnellsuche schließen')}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div ref={listRef} className="max-h-[60vh] overflow-y-auto divide-y divide-slate-100 p-1.5">
          {results.length === 0 ? (
            <div className="px-4 py-8 text-center">
              <p className="text-sm font-semibold text-slate-700">{tr('Keine Treffer gefunden')}</p>
              <p className="mt-1 text-xs text-slate-500">
                {tr('Versuche z. B. „Max“, „B197“, „Storno“, „Kalender-Abo“ oder „Nachtfahrt“.')}</p>
            </div>
          ) : (
            results.map((item, idx) => {
              const isSelected = idx === activeIndex;
              return (
                <div
                  key={item.id}
                  data-palette-idx={idx}
                  onMouseEnter={() => setActiveIndex(idx)}
                  className={`flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 transition-colors cursor-pointer ${
                    isSelected ? 'bg-indigo-50/90' : 'hover:bg-slate-50'
                  }`}
                  onClick={() => handleChoose(item)}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white">
                      {CATEGORY_ICON[item.category]}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold text-slate-900">
                          {item.category === 'student' || item.category === 'vehicle'
                            ? item.title
                            : tr(item.title)}
                        </span>
                        {item.badge && (
                          <span
                            className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${CATEGORY_BADGE_CLASS[item.category]}`}
                          >
                            {tr(item.badge)}
                          </span>
                        )}
                      </div>
                      <p className="truncate text-xs text-slate-500">{tr(item.subtitle)}</p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {item.category === 'student' && item.studentId && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onClose();
                          onSelectStudent(item.studentId!, true);
                        }}
                        title={tr('Sofort freien Slot für diesen Schüler suchen')}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        <CalendarClock className="h-3 w-3" />
                        <span className="hidden sm:inline">{tr('Terminfinder')}</span>
                      </button>
                    )}
                    {isSelected && (
                      <CornerDownLeft className="h-3.5 w-3.5 text-indigo-500" />
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50 px-4 py-2 text-[11px] text-slate-500">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="rounded border border-slate-200 bg-white px-1 py-0.5 font-mono text-[10px]">
                ↑↓
              </kbd>{' '}
              {tr('Auswählen')}</span>
            <span>
              <kbd className="rounded border border-slate-200 bg-white px-1 py-0.5 font-mono text-[10px]">
                Enter
              </kbd>{' '}
              {tr('Öffnen')}</span>
            <span>
              <kbd className="rounded border border-slate-200 bg-white px-1 py-0.5 font-mono text-[10px]">
                Esc
              </kbd>{' '}
              {tr('Schließen')}</span>
          </div>
          <span>{tr('Fahrschulen RoutePilot · Schnellnavigation')}</span>
        </div>
      </div>
    </div>
  );
};
