import React, { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  BookOpen,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Clock3,
  Download,
  FileSpreadsheet,
  Filter,
  Loader2,
  Printer,
  RefreshCw,
  RotateCcw,
  Users,
} from 'lucide-react';
import {
  BILLING_SYNC_STATUS_LABELS,
  downloadBillingSyncCsv,
  getBillingRideCategoryLabel,
  getBillingRideShortCode,
} from '../../domain/billingSyncExport';
import { addDays, formatDateDe, todayIso } from '../../domain/dateUtils';
import { apiGetBillingSync, apiMarkBillingSyncStatus } from '../../services/apiClient';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type {
  BillingSyncResponseDto,
  BillingSyncStatus,
  BillingSyncStudentGroupDto,
  LicenseClass,
} from '../../types/api';
import { EmptyState } from '../common/EmptyState';
import { SectionCard, SummaryStrip } from '../common/UiChrome';
import { VehicleBadge } from '../common/VehicleBadge';
import { TrainingProofPrintModal } from './TrainingProofPrintModal';
import { useI18n } from '../../store/I18nContext';

type FilterStatus = 'open' | 'pending' | 'exported' | 'synced' | 'ignored' | 'all';

export const BillingSyncView: React.FC = () => {
  const { tr } = useI18n();
  const { workspace, setOpenBillingSyncCount, reloadWorkspace } = useInstructor();
  const { pushToast } = useToast();

  const [startDate, setStartDate] = useState<string>(() => addDays(todayIso(), -30));
  const [endDate, setEndDate] = useState<string>('');
  const [instructorId, setInstructorId] = useState<string>('');
  const [branchId, setBranchId] = useState<string>('');
  const [studentId, setStudentId] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<FilterStatus>('open');
  const [markExportedOnCsv, setMarkExportedOnCsv] = useState(true);

  const [data, setData] = useState<BillingSyncResponseDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyRideId, setBusyRideId] = useState<string | null>(null);
  const [busyStudentId, setBusyStudentId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [expandedStudentIds, setExpandedStudentIds] = useState<Record<string, boolean>>({});
  const [proofStudentTarget, setProofStudentTarget] = useState<{
    id: string;
    fullName: string;
    licenseClass: LicenseClass;
  } | null>(null);

  const loadBillingData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGetBillingSync({
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        instructorId: instructorId || undefined,
        branchId: branchId || undefined,
        studentId: studentId || undefined,
        status: statusFilter,
      });
      setData(res);
      setExpandedStudentIds((prev) => {
        const next: Record<string, boolean> = { ...prev };
        for (const g of res.groups) {
          if (next[g.studentId] === undefined) {
            next[g.studentId] = res.groups.length <= 4;
          }
        }
        return next;
      });
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Abrechnungsliste konnte nicht geladen werden.',
      );
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, instructorId, branchId, studentId, statusFilter, pushToast]);

  useEffect(() => {
    void loadBillingData();
  }, [loadBillingData]);

  const applyStatusUpdate = async (
    rideIds: string[],
    nextStatus: BillingSyncStatus,
    successToast: string,
  ) => {
    if (rideIds.length === 0) return;
    const res = await apiMarkBillingSyncStatus({ rideIds, status: nextStatus });
    setOpenBillingSyncCount(res.openBillingSyncCount);
    pushToast('success', successToast);
    await Promise.all([loadBillingData(), reloadWorkspace()]);
  };

  const handleMarkRide = async (rideId: string, nextStatus: BillingSyncStatus) => {
    setBusyRideId(rideId);
    try {
      const label =
        nextStatus === 'synced'
          ? 'Fahrt als im Hauptsystem übertragen abgehakt.'
          : nextStatus === 'ignored'
            ? 'Fahrt als nicht abrechnungsrelevant markiert.'
            : nextStatus === 'exported'
              ? 'Fahrt als exportiert markiert.'
              : 'Fahrt wieder auf „Offen“ zurückgesetzt.';
      await applyStatusUpdate([rideId], nextStatus, label);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Aktualisierung fehlgeschlagen.');
    } finally {
      setBusyRideId((cur) => (cur === rideId ? null : cur));
    }
  };

  const handleMarkStudentGroup = async (
    group: BillingSyncStudentGroupDto,
    nextStatus: BillingSyncStatus,
  ) => {
    const targetIds =
      nextStatus === 'pending'
        ? group.rides.filter((r) => r.billingSyncStatus !== 'pending').map((r) => r.id)
        : group.rides
            .filter(
              (r) =>
                r.billingSyncStatus === 'pending' || r.billingSyncStatus === 'exported',
            )
            .map((r) => r.id);

    if (targetIds.length === 0) {
      pushToast('info', 'Für diesen Fahrschüler gibt es keine passenden Einträge.');
      return;
    }

    setBusyStudentId(group.studentId);
    try {
      await applyStatusUpdate(
        targetIds,
        nextStatus,
        nextStatus === 'synced'
          ? `${targetIds.length} Termin${targetIds.length === 1 ? '' : 'e'} für ${group.studentName} als übertragen markiert.`
          : `${targetIds.length} Termin${targetIds.length === 1 ? '' : 'e'} für ${group.studentName} zurückgesetzt.`,
      );
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Sammelaktion fehlgeschlagen.');
    } finally {
      setBusyStudentId((cur) => (cur === group.studentId ? null : cur));
    }
  };

  const handleExportCsv = async () => {
    if (!data || data.groups.length === 0) return;
    downloadBillingSyncCsv(data.groups);
    if (markExportedOnCsv) {
      const pendingIds = data.groups
        .flatMap((g) => g.rides)
        .filter((r) => r.billingSyncStatus === 'pending')
        .map((r) => r.id);
      if (pendingIds.length > 0) {
        setBulkBusy(true);
        try {
          await applyStatusUpdate(
            pendingIds,
            'exported',
            `CSV exportiert (${pendingIds.length} offene Positionen auf „Exportiert“ gesetzt).`,
          );
          return;
        } catch (err) {
          pushToast(
            'warning',
            err instanceof Error
              ? `CSV exportiert, Status-Update fehlgeschlagen: ${err.message}`
              : 'CSV exportiert, Status konnte nicht umgestellt werden.',
          );
        } finally {
          setBulkBusy(false);
        }
      }
    }
    pushToast('success', 'Excel-CSV für Abrechnungs-Abgleich heruntergeladen.');
  };

  const handleBulkSyncAllFilteredOpen = async () => {
    if (!data) return;
    const openIds = data.groups
      .flatMap((g) => g.rides)
      .filter(
        (r) => r.billingSyncStatus === 'pending' || r.billingSyncStatus === 'exported',
      )
      .map((r) => r.id);
    if (openIds.length === 0) {
      pushToast('info', 'Keine offenen Einträge im aktuellen Filter vorhanden.');
      return;
    }
    setBulkBusy(true);
    try {
      await applyStatusUpdate(
        openIds,
        'synced',
        `${openIds.length} gefilterte Fahrstunden als übertragen abgehakt.`,
      );
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Sammel-Quittierung fehlgeschlagen.');
    } finally {
      setBulkBusy(false);
    }
  };

  const handlePrintStudentProof = (group: BillingSyncStudentGroupDto) => {
    setProofStudentTarget({
      id: group.studentId,
      fullName: group.studentName,
      licenseClass: group.licenseClass,
    });
  };

  const canFilterByInstructor =
    workspace?.currentUserRole === 'school_admin' ||
    workspace?.currentUserRole === 'dispatcher';
  const summary = data?.summary;
  const groups = data?.groups ?? [];

  return (
    <div className="space-y-5">
      <SummaryStrip
        items={[
          {
            label: 'Offene Positionen',
            value: summary?.openRidesCount ?? 0,
            hint: `${summary?.openUnitsCount ?? 0} Einheiten noch nicht verbucht`,
            icon: <ClipboardCheck className="h-4 w-4" />,
            tone: (summary?.openRidesCount ?? 0) > 0 ? 'amber' : 'emerald',
          },
          {
            label: 'Schüler in Auswahl',
            value: summary?.studentCount ?? 0,
            hint: `${summary?.totalUnits ?? 0} Einheiten insgesamt`,
            icon: <Users className="h-4 w-4" />,
            tone: 'teal',
          },
          {
            label: 'Bereits übertragen',
            value: summary?.syncedRidesCount ?? 0,
            hint: `${summary?.exportedRidesCount ?? 0} in CSV exportiert`,
            icon: <CheckCheck className="h-4 w-4" />,
            tone: 'emerald',
          },
          {
            label: 'Kostenpfl. Ausfallstunden',
            value: summary?.billableCancelCount ?? 0,
            hint: 'Kurzfristige Absagen',
            icon: <Ban className="h-4 w-4" />,
            tone: (summary?.billableCancelCount ?? 0) > 0 ? 'rose' : 'slate',
          },
        ]}
      />

      <SectionCard
        tone="teal"
        icon={<Filter className="h-4.5 w-4.5" />}
        title={tr('Übergabe-Filter & Export (Brücke zu fahren-lernen, Click & Learn & Co.)')}
        subtitle={tr('Prüfen Sie absolvierte Fahrstunden und kostenpflichtige Ausfallstunden nach Schüler, exportieren Sie die Liste oder haken Sie übertragene Positionen revisionssicher ab.')}
        action={
          <button
            type="button"
            onClick={() => void loadBillingData()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{tr('Aktualisieren')}</span>
          </button>
        }
      >
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">{tr('Von Datum')}</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">{tr('Bis Datum')}</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
              />
            </div>
            {canFilterByInstructor && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {tr('Fahrlehrer')}</label>
                <select
                  value={instructorId}
                  onChange={(e) => setInstructorId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="">{tr('Alle Fahrlehrer')}</option>
                  {(data?.availableInstructors ?? []).map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.fullName}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">{tr('Filiale')}</label>
              <select
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                <option value="">{tr('Alle Filialen')}</option>
                {(data?.availableBranches ?? []).map((br) => (
                  <option key={br.id} value={br.id}>
                    {br.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">{tr('Fahrschüler')}</label>
              <select
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                <option value="">{tr('Alle Fahrschüler')}</option>
                {(data?.availableStudents ?? []).map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.fullName} ({st.licenseClass})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {tr('Abgleich-Status')}</label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as FilterStatus)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                <option value="open">{tr('Nur offene (Offen + Exportiert)')}</option>
                <option value="pending">{tr('Nur Offen')}</option>
                <option value="exported">{tr('Exportiert (wartet auf Quittung)')}</option>
                <option value="synced">{tr('Bereits übertragen')}</option>
                <option value="ignored">{tr('Ignoriert / Kulanz')}</option>
                <option value="all">{tr('Alle Status')}</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-slate-500">{tr('Zeitraum-Schnellwahl:')}</span>
              <button
                type="button"
                onClick={() => {
                  setStartDate(addDays(todayIso(), -30));
                  setEndDate('');
                }}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
              >
                {tr('Letzte 30 Tage')}</button>
              <button
                type="button"
                onClick={() => {
                  const now = todayIso();
                  setStartDate(`${now.slice(0, 7)}-01`);
                  setEndDate(now);
                }}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
              >
                {tr('Aktueller Monat')}</button>
              <button
                type="button"
                onClick={() => {
                  setStartDate('');
                  setEndDate('');
                }}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
              >
                {tr('Alle Zeiträume')}</button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={markExportedOnCsv}
                  onChange={(e) => setMarkExportedOnCsv(e.target.checked)}
                />
                <span>{tr('CSV-Export auf „Exportiert“ umstellen')}</span>
              </label>

              <button
                type="button"
                disabled={bulkBusy || groups.length === 0}
                onClick={() => void handleExportCsv()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 bg-white px-3.5 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-50"
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>{tr('Excel-CSV exportieren')}</span>
              </button>

              {(summary?.openRidesCount ?? 0) > 0 && (
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void handleBulkSyncAllFilteredOpen()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {bulkBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCheck className="h-4 w-4" />
                  )}
                  <span>{tr('Alle')}{' '}{summary?.openRidesCount} {tr('offenen als übertragen markieren')}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </SectionCard>

      {loading && !data ? (
        <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white p-10 text-sm text-slate-500">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-teal-700" />
          <span>{tr('Lade Abrechnungs-Abgleichliste…')}</span>
        </div>
      ) : groups.length === 0 ? (
        <EmptyState
          icon={<ClipboardCheck className="h-6 w-6" />}
          title={tr('Keine Positionen im gewählten Filter')}
          description={tr('Sobald Fahrstunden auf „Absolviert“ oder „Kostenpflichtig abgesagt“ gesetzt werden, erscheinen sie hier automatisch für die Übergabe an fahren-lernen & Co.')}
        />
      ) : (
        <div className="space-y-3">
          {groups.map((group) => {
            const isExpanded = Boolean(expandedStudentIds[group.studentId]);
            const isGroupBusy = busyStudentId === group.studentId;
            const b = group.breakdown;

            return (
              <div
                key={group.studentId}
                className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/75 px-4 py-3.5">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedStudentIds((prev) => ({
                        ...prev,
                        [group.studentId]: !prev[group.studentId],
                      }))
                    }
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    {isExpanded ? (
                      <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
                    ) : (
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">
                          {group.studentName}
                        </span>
                        <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                          {tr('Klasse')}{' '}{group.licenseClass}
                        </span>
                        {group.studentShortCode && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10.5px] text-slate-600">
                            {group.studentShortCode}
                          </span>
                        )}
                        {group.defaultBranchName && (
                          <span className="rounded bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-800">
                            {group.defaultBranchName}
                          </span>
                        )}
                        {group.openUnitsCount > 0 ? (
                          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                            {group.openUnitsCount} {tr('Einh. offen (')}{group.openRidesCount})
                          </span>
                        ) : (
                          <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                            {tr('Alles quittiert (')}{group.totalUnits} {tr('Einh.)')}</span>
                        )}
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px]">
                        {b.regular.units > 0 && (
                          <span className="rounded-md bg-white px-2 py-0.5 font-semibold text-slate-700 ring-1 ring-slate-200">
                            Ü: {b.regular.units}
                          </span>
                        )}
                        {b.overland.units > 0 && (
                          <span className="rounded-md bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800 ring-1 ring-emerald-200">
                            {tr('ÜL:')}{' '}{b.overland.units}
                          </span>
                        )}
                        {b.highway.units > 0 && (
                          <span className="rounded-md bg-sky-50 px-2 py-0.5 font-semibold text-sky-800 ring-1 ring-sky-200">
                            {tr('AB:')}{' '}{b.highway.units}
                          </span>
                        )}
                        {b.night.units > 0 && (
                          <span className="rounded-md bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-800 ring-1 ring-indigo-200">
                            {tr('NF:')}{' '}{b.night.units}
                          </span>
                        )}
                        {b.specialClass.units > 0 && (
                          <span className="rounded-md bg-purple-50 px-2 py-0.5 font-semibold text-purple-800 ring-1 ring-purple-200">
                            {tr('SF:')}{' '}{b.specialClass.units}
                          </span>
                        )}
                        {b.practicalExam.count > 0 && (
                          <span className="rounded-md bg-teal-50 px-2 py-0.5 font-semibold text-teal-800 ring-1 ring-teal-200">
                            {tr('PR:')}{' '}{b.practicalExam.count}
                          </span>
                        )}
                        {b.cancelledBillable.units > 0 && (
                          <span className="rounded-md bg-rose-50 px-2 py-0.5 font-semibold text-rose-800 ring-1 ring-rose-200">
                            {tr('Ausfall (kostenpfl.):')}{' '}{b.cancelledBillable.units}
                          </span>
                        )}
                        {(group.signedRidesCount ?? 0) > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800 ring-1 ring-emerald-200">
                            <CheckCircle2 className="h-3 w-3" />
                            {tr('Quittiert:')}{' '}{group.signedRidesCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handlePrintStudentProof(group)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      title={tr('Unterschriftsreifen A4-Ausbildungsnachweis drucken oder als PDF speichern')}
                    >
                      <Printer className="h-3.5 w-3.5" />
                      <span>{tr('A4-Nachweis')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadBillingSyncCsv([group], `abgleich-${group.studentName.replace(/[^a-zA-Z0-9_-]/g, '_')}.csv`)}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      title={tr('Nur diesen Schüler als Excel-CSV exportieren')}
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>CSV</span>
                    </button>
                    {group.openRidesCount > 0 && (
                      <button
                        type="button"
                        disabled={isGroupBusy}
                        onClick={() => void handleMarkStudentGroup(group, 'synced')}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                      >
                        {isGroupBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Check className="h-3.5 w-3.5" />
                        )}
                        <span>{tr('Alle offenen als übertragen markieren')}</span>
                      </button>
                    )}
                  </div>
                </div>

                {isExpanded && (
                  <div className="divide-y divide-slate-100">
                    {group.rides.map((r) => {
                      const isRowBusy = busyRideId === r.id;
                      const shortCode = getBillingRideShortCode(r);
                      const catLabel = getBillingRideCategoryLabel(r);
                      const isBillableCancel = r.status === 'cancelled_billable';
                      const syncBadgeClass =
                        r.billingSyncStatus === 'synced'
                          ? 'bg-emerald-100 text-emerald-800'
                          : r.billingSyncStatus === 'exported'
                            ? 'bg-sky-100 text-sky-800'
                            : r.billingSyncStatus === 'ignored'
                              ? 'bg-slate-200 text-slate-700'
                              : 'bg-amber-100 text-amber-900';

                      return (
                        <div
                          key={r.id}
                          className={`flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between ${
                            isBillableCancel ? 'bg-rose-50/35' : 'bg-white'
                          }`}
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                                {formatDateDe(r.date)} · {r.startTime}–{r.endTime}
                              </span>
                              <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-800">
                                {r.unitsCount} {tr('Einh. (')}{r.durationMin} {tr('Min.)')}</span>
                                <span
                                className={`rounded px-2 py-0.5 text-[11px] font-bold ${
                                  isBillableCancel
                                    ? 'bg-rose-100 text-rose-800'
                                    : r.category === 'practical_exam'
                                      ? 'bg-rose-50 text-rose-900 ring-1 ring-rose-200'
                                      : 'bg-teal-50 text-teal-900 ring-1 ring-teal-200'
                                }`}
                              >
                                {shortCode} · {catLabel}
                              </span>
                              {r.isWarmUp && (
                                <span className="rounded-full border border-teal-300 bg-teal-50 px-2 py-0.5 text-[10.5px] font-semibold text-teal-900">
                                  {tr('Aufwärmfahrt')}</span>
                              )}
                              {r.category === 'practical_exam' && r.billableExamFee && (
                                <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-amber-900">
                                  {tr('Prüfungsgebühr')}</span>
                              )}
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${syncBadgeClass}`}
                              >
                                {tr(BILLING_SYNC_STATUS_LABELS[r.billingSyncStatus])}
                              </span>
                              {r.status === 'completed' && (
                                r.signatureStatus === 'signed_in_car' ? (
                                  <span
                                    title={tr('Direkt im Fahrzeug vom Schüler unterschrieben')}
                                    className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-800 ring-1 ring-emerald-200"
                                  >
                                    <CheckCircle2 className="h-3 w-3" />
                                    {tr('Unterschrieben')}</span>
                                ) : r.signatureStatus === 'confirmed_via_portal' ? (
                                  <span
                                    title={tr('Vom Fahrschüler über Portal bestätigt')}
                                    className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[10.5px] font-semibold text-sky-800 ring-1 ring-sky-200"
                                  >
                                    <CheckCircle2 className="h-3 w-3" />
                                    {tr('Portal-Quittung')}</span>
                                ) : (
                                  <span
                                    title={tr('Noch keine Schüler-Quittung vorhanden')}
                                    className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-amber-800 ring-1 ring-amber-200"
                                  >
                                    <Clock3 className="h-3 w-3" />
                                    {tr('Quittung offen')}</span>
                                )
                              )}
                              <span className="text-xs text-slate-600">
                                {tr('Fahrlehrer:')}{' '}<strong>{r.instructorName}</strong>
                              </span>
                              <VehicleBadge
                                code={r.vehicleCode}
                                vehicleType={r.vehicleType}
                                secondaryCode={r.secondaryVehicleCode}
                                secondaryVehicleType={r.secondaryVehicleType}
                                transmission={
                                  workspace?.vehicles.find((v) => v.id === r.vehicleId)
                                    ?.transmission ??
                                  (r.vehicleType === 'car_automatic'
                                    ? 'automatic'
                                    : r.vehicleType === 'trailer'
                                      ? 'none'
                                      : 'manual')
                                }
                                compact
                              />
                            </div>

                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                              {r.lessonTopic && (
                                <span className="inline-flex items-center gap-1 font-medium text-teal-900">
                                  <BookOpen className="h-3.5 w-3.5 text-teal-700" />
                                  <span>{tr('Thema:')}{' '}{r.lessonTopic}</span>
                                </span>
                              )}
                              {isBillableCancel && r.cancellationReason && (
                                <span className="text-rose-800">
                                  {tr('Absagegrund:')}{' '}{r.cancellationReason}
                                </span>
                              )}
                              {r.billingSyncedAt && (
                                <span className="text-[11px] text-slate-500">
                                  {tr('Quittiert am')}{' '}
                                  {new Date(r.billingSyncedAt).toLocaleString('de-DE', {
                                    dateStyle: 'short',
                                    timeStyle: 'short',
                                  })}
                                  {r.billingSyncedByName ? ` von ${r.billingSyncedByName}` : ''}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                            {r.billingSyncStatus !== 'synced' && (
                              <button
                                type="button"
                                disabled={isRowBusy}
                                onClick={() => void handleMarkRide(r.id, 'synced')}
                                className="inline-flex items-center gap-1 rounded-xl bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                              >
                                {isRowBusy ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Check className="h-3.5 w-3.5" />
                                )}
                                <span>{tr('Übertragen')}</span>
                              </button>
                            )}
                            {r.billingSyncStatus !== 'ignored' &&
                              r.billingSyncStatus !== 'synced' && (
                                <button
                                  type="button"
                                  disabled={isRowBusy}
                                  onClick={() => void handleMarkRide(r.id, 'ignored')}
                                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                                >
                                  {tr('Ignorieren')}</button>
                              )}
                            {r.billingSyncStatus !== 'pending' && (
                              <button
                                type="button"
                                disabled={isRowBusy}
                                onClick={() => void handleMarkRide(r.id, 'pending')}
                                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                              >
                                <RotateCcw className="h-3 w-3" />
                                <span>{tr('Auf offen')}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <TrainingProofPrintModal
        isOpen={Boolean(proofStudentTarget)}
        student={proofStudentTarget}
        initialStartDate={startDate}
        initialEndDate={endDate}
        onClose={() => setProofStudentTarget(null)}
      />
    </div>
  );
};
