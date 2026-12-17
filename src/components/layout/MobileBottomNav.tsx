import React, { useState } from 'react';
import {
  Calendar,
  CalendarClock,
  Menu,
  Plus,
  Search,
  Sparkles,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { ActiveInstructorTab } from '../../types/api';
import { useI18n } from '../../store/I18nContext';

interface MobileBottomNavProps {
  activeTab: ActiveInstructorTab;
  onSelectTab: (tab: ActiveInstructorTab) => void;
  onOpenMoreMenu: () => void;
  onNewLesson: () => void;
  onOpenSlotFinder: () => void;
  onQuickCreateStudent: () => void;
  onOpenCommandPalette?: () => void;
}

/**
 * One-handed mobile bottom navigation bar with a centered quick-action '+' sheet
 * for starting a new lesson, launching the slot finder, or creating a quick student.
 */
export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeTab,
  onSelectTab,
  onOpenMoreMenu,
  onNewLesson,
  onOpenSlotFinder,
  onQuickCreateStudent,
  onOpenCommandPalette,
}) => {
  const { tr } = useI18n();
  const [quickSheetOpen, setQuickSheetOpen] = useState(false);

  const isMoreActive =
    activeTab !== 'calendar' && activeTab !== 'planner' && activeTab !== 'students';

  return (
    <>
      {quickSheetOpen && (
        <div
          className="no-print fixed inset-0 z-[1025] bg-slate-900/40 backdrop-blur-[1px] lg:hidden"
          onClick={() => setQuickSheetOpen(false)}
        >
          <div
            className="fixed inset-x-3 bottom-20 z-[1030] rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-500">
                {tr('Schnell-Aktion wählen')}</span>
              <button
                type="button"
                onClick={() => setQuickSheetOpen(false)}
                aria-label={tr('Schließen')}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={() => {
                  setQuickSheetOpen(false);
                  onNewLesson();
                }}
                className="flex min-h-[48px] items-center gap-3 rounded-xl bg-indigo-600 px-3.5 py-2.5 text-start text-sm font-bold text-white shadow-xs hover:bg-indigo-700"
              >
                <Plus className="h-5 w-5 shrink-0" />
                <div>
                  <div>{tr('Neue Fahrstunde anlegen')}</div>
                  <div className="text-[11px] font-normal text-indigo-100">
                    {tr('Direkt mit Konflikt- & 495-Min-Check buchen')}</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setQuickSheetOpen(false);
                  onOpenSlotFinder();
                }}
                className="flex min-h-[48px] items-center gap-3 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2.5 text-start text-sm font-semibold text-indigo-950 hover:bg-indigo-100"
              >
                <CalendarClock className="h-5 w-5 shrink-0 text-indigo-700" />
                <div>
                  <div>{tr('Büro-Terminfinder')}</div>
                  <div className="text-[11px] font-normal text-indigo-700">
                    {tr('Besten freien Slot inkl. Umweg-Bewertung finden')}</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setQuickSheetOpen(false);
                  onQuickCreateStudent();
                }}
                className="flex min-h-[48px] items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-start text-sm font-semibold text-slate-800 hover:bg-slate-100"
              >
                <UserPlus className="h-5 w-5 shrink-0 text-slate-600" />
                <div>
                  <div>{tr('+ Schnell-Schüler anlegen')}</div>
                  <div className="text-[11px] font-normal text-slate-500">
                    {tr('Name, Klasse & Mobilnummer in 15 Sekunden erfassen')}</div>
                </div>
              </button>

              {onOpenCommandPalette && (
                <button
                  type="button"
                  onClick={() => {
                    setQuickSheetOpen(false);
                    onOpenCommandPalette();
                  }}
                  className="flex min-h-[44px] items-center gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-start text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Search className="h-4 w-4 shrink-0 text-slate-500" />
                  <span>{tr('Schüler, Fahrzeug oder Einstellung suchen…')}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <nav
        aria-label={tr('Mobile Hauptnavigation')}
        className="no-print fixed inset-x-0 bottom-0 z-[1020] grid grid-cols-5 items-center border-t border-slate-200 bg-white/95 px-1 pt-1 pb-[max(0.35rem,env(safe-area-inset-bottom))] backdrop-blur-md shadow-[0_-4px_20px_-6px_rgba(15,23,42,0.12)] lg:hidden"
      >
        <button
          type="button"
          onClick={() => {
            setQuickSheetOpen(false);
            onSelectTab('calendar');
          }}
          className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold transition-colors ${
            activeTab === 'calendar'
              ? 'text-indigo-700'
              : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <Calendar className="h-5 w-5" />
          <span>{tr('Kalender')}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setQuickSheetOpen(false);
            onSelectTab('planner');
          }}
          className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold transition-colors ${
            activeTab === 'planner'
              ? 'text-indigo-700'
              : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <Sparkles className="h-5 w-5" />
          <span>{tr('KI-Planer')}</span>
        </button>

        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={() => setQuickSheetOpen((prev) => !prev)}
            aria-expanded={quickSheetOpen}
            aria-label={tr('Schnell-Aktion öffnen')}
            className={`flex h-12 w-12 -translate-y-2 items-center justify-center rounded-2xl shadow-lg transition-transform active:scale-95 ${
              quickSheetOpen
                ? 'bg-slate-900 text-white'
                : 'bg-indigo-600 text-white hover:bg-indigo-700'
            }`}
          >
            {quickSheetOpen ? <X className="h-5 w-5" /> : <Plus className="h-6 w-6" />}
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            setQuickSheetOpen(false);
            onSelectTab('students');
          }}
          className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold transition-colors ${
            activeTab === 'students'
              ? 'text-indigo-700'
              : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <Users className="h-5 w-5" />
          <span>{tr('Schüler')}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setQuickSheetOpen(false);
            onOpenMoreMenu();
          }}
          className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold transition-colors ${
            isMoreActive ? 'text-indigo-700' : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <Menu className="h-5 w-5" />
          <span>{tr('Mehr')}</span>
        </button>
      </nav>
    </>
  );
};
