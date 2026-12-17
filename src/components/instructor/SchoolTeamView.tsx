import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Copy,
  FileCheck2,
  Loader2,
  MailCheck,
  Pencil,
  RefreshCw,
  Save,
  Send,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
} from 'lucide-react';
import { formatDateDe } from '../../domain/dateUtils';
import { DEFAULT_COMPETENCY_AREAS } from '../../domain/competencies';
import { getRoleBadgeClass, getRoleLabelDe } from '../../domain/roles';
import {
  apiCreateStaffInvite,
  apiDeleteSchoolStaff,
  apiDeleteStaffInvite,
  apiGetSchoolOverview,
  apiUpdateSchool,
  apiUpdateSchoolStaff,
} from '../../services/apiClient';
import { useAuth } from '../../store/AuthContext';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type {
  CompetencyAreaConfigDto,
  DrivingSchoolDto,
  LicenseClass,
  SchoolStaffMemberDto,
  StaffInviteDto,
} from '../../types/api';
import { BrandBenefitBadge } from '../common/BrandLogo';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { Modal } from '../common/Modal';
import { SectionCard, SummaryStrip, ToggleOptionCard } from '../common/UiChrome';
import { useI18n } from '../../store/I18nContext';

export function buildStaffInviteLink(token: string): string {
  if (typeof window === 'undefined') {
    return `#/staff-invite?token=${encodeURIComponent(token)}`;
  }
  return `${window.location.origin}${window.location.pathname}#/staff-invite?token=${encodeURIComponent(token)}`;
}

export const SchoolTeamView: React.FC = () => {
  const { tr } = useI18n();
  const { user, refreshMe } = useAuth();
  const { canManageSchool, reloadWorkspace, updateSchoolCompetencyAreas } = useInstructor();
  const { pushToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [school, setSchool] = useState<DrivingSchoolDto | null>(null);
  const [staff, setStaff] = useState<SchoolStaffMemberDto[]>([]);
  const [invites, setInvites] = useState<StaffInviteDto[]>([]);

  // Stammdaten Form
  const [schoolName, setSchoolName] = useState('');
  const [schoolAddress, setSchoolAddress] = useState('');
  const [schoolUnitRevenueDraft, setSchoolUnitRevenueDraft] = useState('');
  const [savingSchool, setSavingSchool] = useState(false);

  // Invite Form
  const [invName, setInvName] = useState('');
  const [invEmail, setInvEmail] = useState('');
  const [invRole, setInvRole] = useState<'instructor' | 'dispatcher' | 'school_admin'>('instructor');
  const [invSendEmail, setInvSendEmail] = useState(true);
  const [sendingInvite, setSendingInvite] = useState(false);
  const [lastCreatedLink, setLastCreatedLink] = useState<string | null>(null);

  const [busyStaffId, setBusyStaffId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SchoolStaffMemberDto | null>(null);
const TEACHING_LICENSE_CLASS_OPTIONS: LicenseClass[] = [
  'B',
  'B197',
  'B78',
  'BE',
  'A',
  'A2',
  'A1',
  'AM',
];

  const [editTarget, setEditTarget] = useState<SchoolStaffMemberDto | null>(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<'school_admin' | 'instructor' | 'dispatcher'>('instructor');
  const [editTeachingLicenseClasses, setEditTeachingLicenseClasses] = useState<LicenseClass[]>([]);
  const [savingEdit, setSavingEdit] = useState(false);

  // Prüfungsreife-Checkliste (6 Bereiche anpassbar)
  const [competencyEditorOpen, setCompetencyEditorOpen] = useState(false);
  const [competencyDraft, setCompetencyDraft] = useState<CompetencyAreaConfigDto[]>(() =>
    DEFAULT_COMPETENCY_AREAS.map((a) => ({ ...a })),
  );
  const [savingCompetencies, setSavingCompetencies] = useState(false);

  const loadSchoolData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGetSchoolOverview();
      setSchool(res.school);
      setStaff(res.staff);
      setInvites(res.invites);
      setSchoolName(res.school?.name ?? '');
      setSchoolAddress(res.school?.address ?? '');
      setSchoolUnitRevenueDraft(
        res.school?.avgUnitRevenueEur !== null && res.school?.avgUnitRevenueEur !== undefined
          ? String(res.school.avgUnitRevenueEur)
          : '',
      );
      setCompetencyDraft(
        res.school?.competencyAreas?.length
          ? res.school.competencyAreas.map((a) => ({ ...a }))
          : DEFAULT_COMPETENCY_AREAS.map((a) => ({ ...a })),
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Fahrschul-Daten konnten nicht geladen werden.',
      );
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    if (canManageSchool) {
      void loadSchoolData();
    }
  }, [canManageSchool, loadSchoolData]);

  if (!canManageSchool) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        {tr('Nur die Fahrschulleitung (Rolle „Fahrschulleitung“) kann Fahrschul-Stammdaten und Mitarbeiter-Einladungen verwalten.')}</div>
    );
  }

  const handleSaveSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawRate = schoolUnitRevenueDraft.replace(',', '.').trim();
    const avgUnitRevenueEur = rawRate === '' ? null : Number(rawRate);
    if (
      avgUnitRevenueEur !== null &&
      (!Number.isFinite(avgUnitRevenueEur) || avgUnitRevenueEur < 0 || avgUnitRevenueEur > 1000)
    ) {
      pushToast(
        'error',
        'Bitte einen gültigen durchschnittlichen Erlös pro 45-Min.-Einheit (0–1.000 €) angeben.',
      );
      return;
    }
    setSavingSchool(true);
    try {
      const res = await apiUpdateSchool({
        name: schoolName.trim(),
        address: schoolAddress.trim(),
        avgUnitRevenueEur,
      });
      setSchool(res.school);
      await reloadWorkspace();
      pushToast('success', 'Fahrschul-Stammdaten gespeichert.');
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Stammdaten konnten nicht gespeichert werden.',
      );
    } finally {
      setSavingSchool(false);
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingInvite(true);
    setLastCreatedLink(null);
    try {
      const res = await apiCreateStaffInvite({
        fullName: invName.trim(),
        email: invEmail.trim(),
        role: invRole,
        sendEmail: invSendEmail,
      });
      setInvites(res.invites);
      const link = buildStaffInviteLink(res.inviteToken);
      setLastCreatedLink(link);
      setInvName('');
      setInvEmail('');
      if (res.emailSent) {
        pushToast('success', 'Mitarbeiter-Einladung angelegt und per E-Mail versendet.');
      } else if (invSendEmail && res.emailError) {
        pushToast(
          'warning',
          tr('Einladung erstellt, aber E-Mail-Versand fehlgeschlagen ({{v0}}). Bitte Link manuell kopieren.', { v0: res.emailError }),
        );
      } else {
        pushToast('success', 'Einladungslink erstellt.');
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Einladung konnte nicht erstellt werden.',
      );
    } finally {
      setSendingInvite(false);
    }
  };

  const handleCopyLink = async (link: string) => {
    try {
      await navigator.clipboard.writeText(link);
      pushToast('success', 'Einladungslink in die Zwischenablage kopiert.');
    } catch {
      setLastCreatedLink(link);
      pushToast('info', 'Bitte Link aus dem Textfeld kopieren.');
    }
  };

  const handleRevokeInvite = async (id: string) => {
    try {
      const res = await apiDeleteStaffInvite(id);
      setInvites(res.invites);
      pushToast('info', 'Offene Einladung widerrufen.');
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Einladung konnte nicht widerrufen werden.',
      );
    }
  };

  const syncAfterStaffUpdate = async (
    updatedStaff: SchoolStaffMemberDto[],
    editedId: string,
  ) => {
    setStaff(updatedStaff);
    if (editedId === user?.id) {
      await refreshMe();
    } else {
      await reloadWorkspace();
    }
  };

  const notifyRoleOrNameSuccess = (
    displayName: string,
    nextRole: 'school_admin' | 'instructor' | 'dispatcher' | undefined,
    upcomingRidesCount: number | undefined,
    fallbackSuccessMsg: string,
  ) => {
    if (nextRole === 'dispatcher' && (upcomingRidesCount ?? 0) > 0) {
      const count = upcomingRidesCount ?? 0;
      pushToast(
        'warning',
        tr('{{v0}} ist jetzt Zuteiler / Büro. Im Kalender liegen noch {{v1}} offene künftige Fahrstunde{{v2}} — bitte bei Bedarf umplanen.', { v0: displayName, v1: count, v2: count === 1 ? '' : 'n' }),
      );
      return;
    }
    pushToast('success', fallbackSuccessMsg);
  };

  const handleChangeStaffRole = async (
    member: SchoolStaffMemberDto,
    nextRole: 'school_admin' | 'instructor' | 'dispatcher',
  ) => {
    if (nextRole === member.role) return;
    setBusyStaffId(member.id);
    try {
      const res = await apiUpdateSchoolStaff(member.id, { role: nextRole });
      await syncAfterStaffUpdate(res.staff, member.id);
      notifyRoleOrNameSuccess(
        member.fullName,
        nextRole,
        res.upcomingRidesCount,
        `Rolle von ${member.fullName} auf „${getRoleLabelDe(nextRole)}“ geändert.`,
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Rollenwechsel fehlgeschlagen.',
      );
    } finally {
      setBusyStaffId(null);
    }
  };

  const openEditModal = (member: SchoolStaffMemberDto) => {
    setEditTarget(member);
    setEditName(member.fullName);
    setEditRole(member.role);
    setEditTeachingLicenseClasses(
      Array.isArray(member.teachingLicenseClasses) ? member.teachingLicenseClasses : [],
    );
  };

  const toggleTeachingLicenseClass = (cls: LicenseClass) => {
    setEditTeachingLicenseClasses((prev) =>
      prev.includes(cls) ? prev.filter((item) => item !== cls) : [...prev, cls],
    );
  };

  const handleSaveStaffEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    const trimmedName = editName.trim();
    if (trimmedName.length < 2) {
      pushToast('error', 'Bitte einen Namen mit mindestens 2 Zeichen eingeben.');
      return;
    }

    const payload: {
      fullName?: string;
      role?: 'school_admin' | 'instructor' | 'dispatcher';
      teachingLicenseClasses?: LicenseClass[] | null;
    } = {};
    if (trimmedName !== editTarget.fullName) {
      payload.fullName = trimmedName;
    }
    if (editRole !== editTarget.role) {
      payload.role = editRole;
    }
    const prevClasses = Array.isArray(editTarget.teachingLicenseClasses)
      ? [...editTarget.teachingLicenseClasses].sort()
      : [];
    const nextClasses = [...editTeachingLicenseClasses].sort();
    if (editRole !== 'dispatcher' && JSON.stringify(prevClasses) !== JSON.stringify(nextClasses)) {
      payload.teachingLicenseClasses =
        editTeachingLicenseClasses.length > 0 ? editTeachingLicenseClasses : null;
    }
    if (
      !payload.fullName &&
      !payload.role &&
      payload.teachingLicenseClasses === undefined
    ) {
      setEditTarget(null);
      return;
    }

    setSavingEdit(true);
    try {
      const res = await apiUpdateSchoolStaff(editTarget.id, payload);
      await syncAfterStaffUpdate(res.staff, editTarget.id);
      const roleUpdatedLabel = payload.role ? ` (Rolle: ${getRoleLabelDe(payload.role)})` : '';
      notifyRoleOrNameSuccess(
        trimmedName,
        payload.role,
        res.upcomingRidesCount,
        `${trimmedName} gespeichert${roleUpdatedLabel}.`,
      );
      setEditTarget(null);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Änderungen konnten nicht gespeichert werden.',
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleStaffActive = async (member: SchoolStaffMemberDto) => {
    setBusyStaffId(member.id);
    try {
      const res = await apiUpdateSchoolStaff(member.id, { isActive: !member.isActive });
      setStaff(res.staff);
      await reloadWorkspace();
      pushToast(
        'success',
        member.isActive ? `${member.fullName} deaktiviert.` : `${member.fullName} aktiviert.`,
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Statusänderung fehlgeschlagen.',
      );
    } finally {
      setBusyStaffId(null);
    }
  };

  const handleConfirmDeleteStaff = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    setBusyStaffId(target.id);
    try {
      const res = await apiDeleteSchoolStaff(target.id);
      setStaff(res.staff);
      await reloadWorkspace();
      pushToast('info', tr('{{v0}} aus dem Fahrschul-Team entfernt.', { v0: target.fullName }));
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Mitarbeiter konnte nicht entfernt werden.',
      );
    } finally {
      setBusyStaffId(null);
    }
  };

  const instructorCount = staff.filter(
    (m) => (m.role === 'instructor' || m.role === 'school_admin') && m.isActive,
  ).length;
  const dispatcherCount = staff.filter((m) => m.role === 'dispatcher' && m.isActive).length;

  return (
    <div className="space-y-6">
      <SummaryStrip
        items={[
          {
            label: 'Fahrschule',
            value: school?.name || 'Meine Fahrschule',
            hint: school?.dpaAcceptedAt
              ? `AVV v${school.dpaVersion ?? '1.0'} bestätigt (${formatDateDe(school.dpaAcceptedAt.slice(0, 10))})`
              : 'Mandanten-Ebene aktiv',
            icon: <Building2 className="h-4 w-4" />,
            tone: 'indigo',
          },
          {
            label: 'Aktive Fahrlehrer',
            value: instructorCount,
            hint: 'Fahrlehrer & Leitung im Kalender',
            icon: <Users className="h-4 w-4" />,
            tone: 'teal',
          },
          {
            label: 'Zuteiler / Büro',
            value: dispatcherCount,
            hint: 'Planen für alle Fahrlehrer',
            icon: <UserCheck className="h-4 w-4" />,
            tone: 'amber',
          },
          {
            label: 'Offene Einladungen',
            value: invites.length,
            hint: invites.length > 0 ? 'Noch nicht aktiviert' : 'Alle eingelöst',
            icon: <MailCheck className="h-4 w-4" />,
            tone: invites.length > 0 ? 'sky' : 'emerald',
          },
        ]}
      />

      {/* 1. Fahrschul-Stammdaten */}
      <SectionCard
        tone="indigo"
        icon={<Building2 className="h-4.5 w-4.5" />}
        title={tr('Fahrschul-Stammdaten & AVV')}
        subtitle={tr('Zentrale Angaben für Ihren gesamten Betrieb (gilt für alle Filialen, Fahrzeuge, Schüler und Kollegen).')}
        action={
          <button
            type="button"
            onClick={() => void loadSchoolData()}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{tr('Aktualisieren')}</span>
          </button>
        }
      >
        <form onSubmit={(e) => void handleSaveSchool(e)} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {tr('Name der Fahrschule *')}</label>
            <input
              type="text"
              required
              minLength={2}
              value={schoolName}
              onChange={(e) => setSchoolName(e.target.value)}
              placeholder={tr('z. B. Fahrschule Musterstadt GmbH')}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {tr('Anschrift / Hauptsitz (optional)')}</label>
            <input
              type="text"
              value={schoolAddress}
              onChange={(e) => setSchoolAddress(e.target.value)}
              placeholder={tr('z. B. Theresienplatz 1, 94315 Straubing')}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {tr('Ø Ertrag pro 45-Min.-Einheit (€, optional für ROI-Hochrechnung im Report)')}</label>
            <input
              type="number"
              step="0.5"
              min="0"
              max="1000"
              value={schoolUnitRevenueDraft}
              onChange={(e) => setSchoolUnitRevenueDraft(e.target.value)}
              placeholder={tr('z. B. 60.00 (leer lassen zum Deaktivieren)')}
              className="w-full max-w-sm rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2">
            <div className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 text-xs text-emerald-900">
              <FileCheck2 className="h-3.5 w-3.5 shrink-0" />
              <span>
                {school?.dpaAcceptedAt
                  ? tr('Auftragsverarbeitungsvertrag (AVV v{{v0}}) auf Betriebsebene abgeschlossen.', { v0: school.dpaVersion ?? '1.0' })
                  : tr('AVV wird auf Fahrschulebene geführt.')}
              </span>
            </div>
            <button
              type="submit"
              disabled={savingSchool}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-700 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
            >
              {savingSchool ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              <span>{tr('Stammdaten speichern')}</span>
            </button>
          </div>
        </form>
      </SectionCard>

      {/* 2. Mitarbeiter einladen */}
      <SectionCard
        tone="teal"
        icon={<UserPlus className="h-4.5 w-4.5" />}
        title={tr('Fahrlehrer & Zuteiler einladen')}
        subtitle={tr('Laden Sie weitere Fahrlehrer, Bürokraft-/Zuteiler-Konten oder Co-Administratoren direkt in Ihre Fahrschule ein.')}
      >
        <form onSubmit={(e) => void handleCreateInvite(e)} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {tr('Vollständiger Name *')}</label>
              <input
                type="text"
                required
                minLength={2}
                value={invName}
                onChange={(e) => setInvName(e.target.value)}
                placeholder={tr('z. B. Thomas Meier')}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {tr('E-Mail-Adresse *')}</label>
              <input
                type="email"
                required
                value={invEmail}
                onChange={(e) => setInvEmail(e.target.value)}
                placeholder="thomas@fahrschule.de"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">{tr('Rolle *')}</label>
              <select
                value={invRole}
                onChange={(e) =>
                  setInvRole(e.target.value as 'instructor' | 'dispatcher' | 'school_admin')
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="instructor">{tr('Fahrlehrer (eigener Kalender & Vertretung)')}</option>
                <option value="dispatcher">{tr('Zuteiler / Büro (plant für alle Fahrlehrer)')}</option>
                <option value="school_admin">{tr('Fahrschulleitung (Vollzugriff im Betrieb)')}</option>
              </select>
            </div>
          </div>

          <ToggleOptionCard
            tone="teal"
            checked={invSendEmail}
            onChange={setInvSendEmail}
            title={tr('Einladungs-E-Mail automatisch per SMTP senden')}
            description={tr('Alternativ oder zusätzlich können Sie den persönlichen Aktivierungslink unten direkt kopieren und per Messenger weitergeben.')}
          />

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={sendingInvite}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {sendingInvite ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>{tr('Einladung erstellen')}</span>
            </button>
          </div>
        </form>

        {lastCreatedLink && (
          <div className="mt-4 rounded-xl border border-teal-200 bg-teal-50/70 p-3 text-xs">
            <div className="font-semibold text-teal-900">{tr('Aktivierungslink erstellt:')}</div>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <input
                type="text"
                readOnly
                value={lastCreatedLink}
                className="min-w-[240px] flex-1 rounded-lg border border-teal-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-700"
              />
              <button
                type="button"
                onClick={() => void handleCopyLink(lastCreatedLink)}
                className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>{tr('Kopieren')}</span>
              </button>
            </div>
          </div>
        )}

        {invites.length > 0 && (
          <div className="mt-5 space-y-2 border-t border-slate-100 pt-4">
            <h4 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              {tr('Offene Mitarbeiter-Einladungen (')}{invites.length})
            </h4>
            {invites.map((inv) => {
              const url = inv.activeInviteToken ? buildStaffInviteLink(inv.activeInviteToken) : null;
              return (
                <div
                  key={inv.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900">{inv.fullName}</span>
                    <span className="font-mono text-slate-500">{inv.email}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${getRoleBadgeClass(inv.role)}`}>
                      {tr(getRoleLabelDe(inv.role))}
                    </span>
                    <span className="text-[11px] text-slate-500">
                      {tr('gültig bis')}{' '}{formatDateDe(inv.expiresAt.slice(0, 10))}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {url && (
                      <button
                        type="button"
                        onClick={() => void handleCopyLink(url)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <Copy className="h-3 w-3" />
                        <span>{tr('Link kopieren')}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleRevokeInvite(inv.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>{tr('Widerrufen')}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>

      {/* 3. Mitarbeiter-Liste */}
      <SectionCard
        tone="slate"
        leadingVisual={
          <BrandBenefitBadge
            variant="fahrlehrer-entlastung"
            className="h-11 w-11 shrink-0 drop-shadow-2xs"
          />
        }
        title={tr('Fahrschul-Team ({{v0}})', { v0: staff.length })}
        subtitle={tr('Verwalten Sie Rollen, aktiven Status und Zugriffe aller Mitarbeiter in Ihrem Betrieb.')}
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-3 font-semibold">{tr('Name')}</th>
                <th className="py-2 pr-3 font-semibold">{tr('E-Mail')}</th>
                <th className="py-2 pr-3 font-semibold">{tr('Rolle')}</th>
                <th className="py-2 pr-3 font-semibold">{tr('Status')}</th>
                <th className="py-2 text-right font-semibold">{tr('Aktionen')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {staff.map((m) => {
                const isSelf = m.id === user?.id;
                const isBusy = busyStaffId === m.id;
                return (
                  <tr key={m.id} className="hover:bg-slate-50/70">
                    <td className="py-3 pr-3 font-semibold text-slate-900">
                      <div>
                        {m.fullName}
                        {isSelf && (
                          <span className="ml-1.5 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] text-slate-700">
                            {tr('Sie')}</span>
                        )}
                      </div>
                      {m.role !== 'dispatcher' && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {Array.isArray(m.teachingLicenseClasses) &&
                          m.teachingLicenseClasses.length > 0 ? (
                            m.teachingLicenseClasses.map((cls) => (
                              <span
                                key={cls}
                                className="rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-800 ring-1 ring-teal-200"
                              >
                                {tr('Kl.')}{' '}{cls}
                              </span>
                            ))
                          ) : (
                            <span className="text-[10px] font-normal text-slate-500">
                              {tr('Alle Klassen')}</span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-3 pr-3 font-mono text-slate-600">{m.email ?? '—'}</td>
                    <td className="py-3 pr-3">
                      <select
                        disabled={isBusy}
                        value={m.role}
                        onChange={(e) =>
                          void handleChangeStaffRole(
                            m,
                            e.target.value as 'school_admin' | 'instructor' | 'dispatcher',
                          )
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-800 disabled:opacity-50"
                      >
                        <option value="school_admin">{tr('Fahrschulleitung')}</option>
                        <option value="instructor">{tr('Fahrlehrer')}</option>
                        <option value="dispatcher">{tr('Zuteiler / Büro')}</option>
                      </select>
                    </td>
                    <td className="py-3 pr-3">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          m.isActive
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {m.isActive ? (
                          <>
                            <CheckCircle2 className="h-3 w-3" />
                            <span>{tr('Aktiv')}</span>
                          </>
                        ) : (
                          <span>{tr('Deaktiviert')}</span>
                        )}
                      </span>
                    </td>
                    <td className="py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openEditModal(m)}
                          title={tr('Name & Rolle bearbeiten')}
                          className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {!isSelf && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleToggleStaffActive(m)}
                              title={m.isActive ? tr('Deaktivieren') : tr('Aktivieren')}
                              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                            >
                              {m.isActive ? (
                                <UserX className="h-3.5 w-3.5" />
                              ) : (
                                <UserCheck className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setDeleteTarget(m)}
                              title={tr('Aus Fahrschule entfernen')}
                              className="rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </SectionCard>

      <SectionCard
        tone="teal"
        icon={<FileCheck2 className="h-4.5 w-4.5" />}
        title={tr('Prüfungsreife-Checkliste (6 Kompetenzbereiche)')}
        subtitle={tr('Standardisierte Bereiche der praktischen Ausbildungsampel (für alle Fahrlehrer und Schüler dieser Fahrschule anpassbar).')}
        action={
          <button
            type="button"
            onClick={() => setCompetencyEditorOpen((prev) => !prev)}
            className="rounded-xl border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100"
          >
            {competencyEditorOpen ? tr('Ausblenden') : tr('Bereiche anpassen')}
          </button>
        }
      >
        {competencyEditorOpen ? (
          <div className="space-y-3">
            {competencyDraft.map((area, idx) => (
              <div
                key={area.key}
                className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50/75 p-3 sm:grid-cols-2"
              >
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {tr('Bereich')}{' '}{idx + 1} {tr('– Bezeichnung *')}</label>
                  <input
                    type="text"
                    maxLength={120}
                    value={area.label}
                    onChange={(e) =>
                      setCompetencyDraft((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, label: e.target.value } : item,
                        ),
                      )
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {tr('Beschreibung (optional)')}</label>
                  <input
                    type="text"
                    maxLength={220}
                    value={area.description ?? ''}
                    onChange={(e) =>
                      setCompetencyDraft((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, description: e.target.value } : item,
                        ),
                      )
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                disabled={savingCompetencies}
                onClick={async () => {
                  setSavingCompetencies(true);
                  try {
                    const nextAreas = await updateSchoolCompetencyAreas({ resetToDefault: true });
                    setCompetencyDraft(nextAreas.map((a) => ({ ...a })));
                    pushToast('info', 'Auf 6 Standard-Kompetenzbereiche zurückgesetzt.');
                  } catch (err) {
                    pushToast(
                      'error',
                      err instanceof Error ? err.message : 'Zurücksetzen fehlgeschlagen.',
                    );
                  } finally {
                    setSavingCompetencies(false);
                  }
                }}
                className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {tr('Standard wiederherstellen')}</button>
              <button
                type="button"
                disabled={savingCompetencies || competencyDraft.some((a) => !a.label.trim())}
                onClick={async () => {
                  setSavingCompetencies(true);
                  try {
                    const nextAreas = await updateSchoolCompetencyAreas({
                      areas: competencyDraft.map((a) => ({
                        key: a.key,
                        label: a.label.trim(),
                        description: a.description?.trim() || undefined,
                      })),
                    });
                    setCompetencyDraft(nextAreas.map((a) => ({ ...a })));
                    pushToast('success', 'Kompetenzbereiche für die Fahrschule gespeichert.');
                  } catch (err) {
                    pushToast(
                      'error',
                      err instanceof Error ? err.message : 'Speichern fehlgeschlagen.',
                    );
                  } finally {
                    setSavingCompetencies(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{savingCompetencies ? tr('Speichere…') : tr('Checkliste speichern')}</span>
              </button>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-600">
            {tr('Aktiv sind')}{' '}<strong>{competencyDraft.length} {tr('Ausbildungsbereiche')}</strong> (z. B.{' '}
            {competencyDraft
              .slice(0, 3)
              .map((a) => a.label)
              .join(', ')}
            …).
          </p>
        )}
      </SectionCard>

      <Modal
        isOpen={Boolean(editTarget)}
        title={tr('Mitarbeiter bearbeiten')}
        subtitle={editTarget?.email ?? undefined}
        onClose={() => !savingEdit && setEditTarget(null)}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={(e) => void handleSaveStaffEdit(e)} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">{tr('Name')}</label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={120}
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">{tr('Rolle')}</label>
            <select
              value={editRole}
              onChange={(e) =>
                setEditRole(e.target.value as 'school_admin' | 'instructor' | 'dispatcher')
              }
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="school_admin">{tr('Fahrschulleitung')}</option>
              <option value="instructor">{tr('Fahrlehrer')}</option>
              <option value="dispatcher">{tr('Zuteiler / Büro')}</option>
            </select>
          </div>
          {editRole !== 'dispatcher' && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-800">
                  {tr('Fahrerlaubnisklassen (für Vertretungs-Assistent)')}</label>
                {editTeachingLicenseClasses.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setEditTeachingLicenseClasses([])}
                    className="text-[11px] font-semibold text-teal-700 hover:underline"
                  >
                    {tr('Alle erlauben')}</button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {TEACHING_LICENSE_CLASS_OPTIONS.map((cls) => {
                  const active = editTeachingLicenseClasses.includes(cls);
                  return (
                    <button
                      key={cls}
                      type="button"
                      onClick={() => toggleTeachingLicenseClass(cls)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-teal-600 bg-teal-700 text-white'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {cls}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[11px] text-slate-600">
                {tr('Keine Auswahl = alle Klassen erlaubt. Gewählte Klassen beschränken z. B. Motorrad (A/A1/A2/AM) oder Anhänger (BE).')}</p>
            </div>
          )}
          {editTarget && editTarget.role !== 'dispatcher' && editRole === 'dispatcher' && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              {tr('Hinweis: Bestehende Fahrstunden dieses Mitarbeiters bleiben im Kalender erhalten und sollten bei Bedarf manuell auf einen anderen Fahrlehrer umgeplant werden.')}</div>
          )}
          {editTarget && editTarget.id === user?.id && editRole !== 'school_admin' && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              {tr('Achtung: Wenn Sie Ihre eigene Rolle von „Fahrschulleitung“ ändern, verlieren Sie sofort den Zugriff auf diese Team-Verwaltung (nur zulässig, sofern noch eine weitere aktive Fahrschulleitung existiert).')}</div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={savingEdit}
              onClick={() => setEditTarget(null)}
              className="rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700"
            >
              {tr('Abbrechen')}</button>
            <button
              type="submit"
              disabled={savingEdit}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {savingEdit ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              <span>{savingEdit ? tr('Speichere…') : tr('Speichern')}</span>
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title={tr('Mitarbeiter entfernen?')}
        message={`Möchten Sie „${deleteTarget?.fullName ?? ''}“ wirklich aus dieser Fahrschule entfernen? Gemeinsame Fahrzeuge, Filialen und Schüler bleiben erhalten; bisherige Fahrten bleiben im Kalender sichtbar.`}
        confirmLabel={tr('Endgültig entfernen')}
        destructive
        onConfirm={() => void handleConfirmDeleteStaff()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
