import React, { useEffect, useMemo, useState } from 'react';
import {
  BellRing,
  Clock3,
  Search,
  ShieldCheck,
  Sliders,
  Users,
  X,
} from 'lucide-react';
import {
  SETTINGS_SEARCH_INDEX,
  type SettingsSearchItem,
  type UnifiedSettingsSectionId,
} from '../../domain/uiNavigation';
import { useI18n } from '../../store/I18nContext';
import { useInstructor } from '../../store/InstructorContext';
import { AutoSlotSwapSettingsCard } from './AutoSlotSwapSettingsCard';
import { CancellationPolicySettingsCard } from './CancellationPolicySettingsCard';
import { ScheduleRulesView } from './ScheduleRulesView';
import { SchoolTeamView } from './SchoolTeamView';
import { SettingsView } from './SettingsView';
import { WeeklyBriefingSettingsCard } from './WeeklyBriefingSettingsCard';

interface UnifiedSettingsHubProps {
  initialSection?: UnifiedSettingsSectionId;
  sectionNonce?: number;
  onOpenOnboarding?: () => void;
}

const SECTION_META: Array<{
  id: UnifiedSettingsSectionId;
  label: string;
  subtitle: string;
  icon: React.ReactNode;
  adminOnly?: boolean;
}> = [
  {
    id: 'profile_hours',
    label: 'Profil & Arbeitszeiten',
    subtitle: 'Wohnort, Tagesend-Anker, Arbeitszeiten & Wochenbriefing',
    icon: <Clock3 className="h-4 w-4" />,
  },
  {
    id: 'planning_rules',
    label: 'Planungsregeln & Gesetze',
    subtitle: 'FahrlG 495-Min., Nachtfahrten, B197, Stornofrist, Themen & Sperrtage',
    icon: <Sliders className="h-4 w-4" />,
  },
  {
    id: 'messaging',
    label: 'Mitteilungen & Erinnerungen',
    subtitle: 'Push, 24h/2h-Erinnerungen, Zeitfenster-Pings & Messenger-Vorlagen',
    icon: <BellRing className="h-4 w-4" />,
  },
  {
    id: 'school_team',
    label: 'Fahrschule & Team',
    subtitle: 'Fahrlehrer, Zuteiler, Einladungen & Berechtigungen',
    icon: <Users className="h-4 w-4" />,
    adminOnly: true,
  },
  {
    id: 'export_gdpr',
    label: 'Exporte, Karten & DSGVO',
    subtitle: 'Kalender-Abo, Datenexport, AVV, Sicherheit & Start-Einrichtung',
    icon: <ShieldCheck className="h-4 w-4" />,
  },
];

/**
 * Searchable Unified Settings Hub grouping all Instructor/School rules,
 * messaging preferences, team administration, and GDPR/export panels into 5 sections.
 */
export const UnifiedSettingsHub: React.FC<UnifiedSettingsHubProps> = ({
  initialSection = 'profile_hours',
  sectionNonce,
  onOpenOnboarding,
}) => {
  const { workspace, canManageSchool } = useInstructor();
  const { tr } = useI18n();
  const [activeSection, setActiveSection] = useState<UnifiedSettingsSectionId>(initialSection);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (initialSection === 'school_team' && !canManageSchool) {
      setActiveSection('profile_hours');
    } else {
      setActiveSection(initialSection);
    }
  }, [initialSection, sectionNonce, canManageSchool]);

  const visibleCategories = useMemo(
    () => SECTION_META.filter((c) => !c.adminOnly || canManageSchool),
    [canManageSchool],
  );

  const searchMatches: SettingsSearchItem[] = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return SETTINGS_SEARCH_INDEX.filter((item) => {
      if (item.adminOnly && !canManageSchool) return false;
      const hay = `${item.label} ${item.description} ${item.keywords.join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  }, [searchQuery, canManageSchool]);

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-xs">
        <div className="relative">
          <Search className="pointer-events-none absolute top-2.5 start-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={tr('Einstellung suchen (z. B. Stornofrist, 495, B197, Push, Feierabend, iCal, DSGVO)…')}
            className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2 ps-9 pe-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label={tr('Suche leeren')}
              className="absolute top-2 end-2 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {searchQuery.trim() && (
          <div className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
            {searchMatches.length === 0 ? (
              <div className="col-span-full px-2 py-2 text-xs text-slate-500">
                {tr('Keine passende Einstellung für „')}{searchQuery.trim()}{tr('“ gefunden.')}</div>
            ) : (
              searchMatches.map((match) => (
                <button
                  key={match.id}
                  type="button"
                  onClick={() => {
                    setActiveSection(match.section);
                    setSearchQuery('');
                  }}
                  className="flex flex-col items-start rounded-xl border border-teal-200 bg-teal-50/50 px-3 py-2 text-start transition-colors hover:bg-teal-100/70"
                >
                  <span className="text-xs font-bold text-teal-950">{tr(match.label)}</span>
                  <span className="mt-0.5 line-clamp-1 text-[11px] text-teal-800">
                    {tr(match.description)}
                  </span>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[240px_1fr]">
        <aside className="space-y-1.5 rounded-2xl border border-slate-200 bg-white p-2.5 shadow-xs lg:sticky lg:top-4 lg:self-start">
          {visibleCategories.map((cat) => {
            const isActive = activeSection === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveSection(cat.id)}
                className={`flex w-full items-start gap-2.5 rounded-xl px-3 py-2.5 text-start transition-colors ${
                  isActive
                    ? 'bg-teal-700 text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <span className={`mt-0.5 shrink-0 ${isActive ? 'text-white' : 'text-teal-700'}`}>
                  {cat.icon}
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-bold">{tr(cat.label)}</div>
                  <div
                    className={`mt-0.5 line-clamp-2 text-[10px] leading-snug ${
                      isActive ? 'text-teal-100' : 'text-slate-500'
                    }`}
                  >
                    {tr(cat.subtitle)}
                  </div>
                </div>
              </button>
            );
          })}
        </aside>

        <div className="min-w-0 space-y-5">
          {activeSection === 'profile_hours' && (
            <>
              <ScheduleRulesView embeddedMode="profile_hours" />
              {workspace?.currentUserRole !== 'dispatcher' && <WeeklyBriefingSettingsCard />}
            </>
          )}

          {activeSection === 'planning_rules' && (
            <>
              <CancellationPolicySettingsCard />
              <AutoSlotSwapSettingsCard />
              <ScheduleRulesView embeddedMode="planning_rules" />
            </>
          )}

          {activeSection === 'messaging' && (
            <SettingsView embeddedMode="messaging_only" />
          )}

          {activeSection === 'school_team' && canManageSchool && (
            <SchoolTeamView />
          )}

          {activeSection === 'export_gdpr' && (
            <SettingsView
              embeddedMode="export_gdpr_only"
              onOpenOnboarding={onOpenOnboarding}
            />
          )}
        </div>
      </div>
    </div>
  );
};
