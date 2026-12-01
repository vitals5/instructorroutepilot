import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellOff,
  Clock,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  MailCheck,
  MapPin,
  Navigation,
  Pencil,
  Plus,
  Search,
  Send,
  ShieldOff,
  Star,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  formatSingleLineAddress,
  parseSingleLineAddress,
} from '../../domain/address';
import { todayIso } from '../../domain/dateUtils';
import {
  ALL_LICENSE_CLASSES,
  getB197PhaseInfo,
  getRequiredSpecialUnits,
  LICENSE_CLASS_LABELS,
} from '../../domain/trainingRules';
import { apiCreateStudentInvite } from '../../services/apiClient';
import {
  geocodeAddressOsm,
  resolveFormCoordsOnSave,
} from '../../services/routing';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type {
  AvailabilitySlotDto,
  LicenseClass,
  StudentDto,
  StudentStatus,
  TransmissionType,
} from '../../types/api';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { EmptyState } from '../common/EmptyState';
import { Modal } from '../common/Modal';
import {
  MiniProgressBar,
  SegmentedTabs,
  SummaryStrip,
  ToggleOptionCard,
} from '../common/UiChrome';
import { VehicleBadge } from '../common/VehicleBadge';
import { ContextHelpLink } from '../help/ContextHelpLink';

type StudentModalTabId = 'basic' | 'training' | 'portal';

const DAY_NAMES = [
  { num: 1, label: 'Mo' },
  { num: 2, label: 'Di' },
  { num: 3, label: 'Mi' },
  { num: 4, label: 'Do' },
  { num: 5, label: 'Fr' },
  { num: 6, label: 'Sa' },
  { num: 7, label: 'So' },
];

export function buildStudentInviteLink(token: string): string {
  if (typeof window === 'undefined') return `#/invite?token=${encodeURIComponent(token)}`;
  return `${window.location.origin}${window.location.pathname}#/invite?token=${encodeURIComponent(token)}`;
}

export const StudentsView: React.FC = () => {
  const {
    workspace,
    createStudent,
    updateStudent,
    syncStudents,
    anonymizeStudent,
    deleteStudent,
    toggleStudentFavorite,
    geocodeMissingCoordinates,
  } = useInstructor();
  const { pushToast } = useToast();

  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState<'all' | LicenseClass>('all');
  const [favoriteFilter, setFavoriteFilter] = useState<'all' | 'favorites' | 'colleagues'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [studentModalTab, setStudentModalTab] = useState<StudentModalTabId>('basic');
  const [editing, setEditing] = useState<StudentDto | null>(null);
  const [anonymizeTarget, setAnonymizeTarget] = useState<StudentDto | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StudentDto | null>(null);
  const [saving, setSaving] = useState(false);
  const [geocoding, setGeocoding] = useState(false);
  const [batchGeocoding, setBatchGeocoding] = useState(false);
  const [creatingInviteId, setCreatingInviteId] = useState<string | null>(null);
  const [inviteModalData, setInviteModalData] = useState<{
    studentName: string;
    studentEmail: string | null;
    inviteUrl: string;
    expiresAt: string;
    emailSent?: boolean;
    deliveryError?: string | null;
  } | null>(null);

  // Student form fields
  const [fullName, setFullName] = useState('');
  const [shortCode, setShortCode] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showManualPassword, setShowManualPassword] = useState(false);
  const [reminderEmailsEnabled, setReminderEmailsEnabled] = useState(true);
  const [sendInviteEmailOnSave, setSendInviteEmailOnSave] = useState(true);
  const [homeAddress, setHomeAddress] = useState('');
  const [initialHomeAddress, setInitialHomeAddress] = useState('');
  const [homeLat, setHomeLat] = useState('');
  const [homeLng, setHomeLng] = useState('');
  const [defaultBranchId, setDefaultBranchId] = useState('');
  const [primaryInstructorId, setPrimaryInstructorId] = useState('');
  const [licenseClass, setLicenseClass] = useState<LicenseClass>('B197');
  const [completedRegularUnits, setCompletedRegularUnits] = useState(0);
  const [completedOverlandUnits, setCompletedOverlandUnits] = useState(0);
  const [completedHighwayUnits, setCompletedHighwayUnits] = useState(0);
  const [completedNightUnits, setCompletedNightUnits] = useState(0);
  const [completedSpecialUnits, setCompletedSpecialUnits] = useState(0);
  const [b197SwitchAtLesson, setB197SwitchAtLesson] = useState('');
  const [vehicleOverrideId, setVehicleOverrideId] = useState('');
  const [secondaryVehicleOverrideId, setSecondaryVehicleOverrideId] = useState('');
  const [transmissionOverride, setTransmissionOverride] = useState<'' | TransmissionType>('');
  const [desiredLessonsPerWeek, setDesiredLessonsPerWeek] = useState(2);
  const [lessonDurationMin, setLessonDurationMin] = useState<45 | 90 | 135>(45);
  const [studentStatus, setStudentStatus] = useState<StudentStatus>('active');
  const [notes, setNotes] = useState('');
  const [availabilities, setAvailabilities] = useState<AvailabilitySlotDto[]>([]);

  const filtered = useMemo(() => {
    if (!workspace) return [];
    const q = search.trim().toLowerCase();
    return workspace.students
      .filter((s) => {
        if (favoriteFilter === 'favorites' && !s.isFavorite) return false;
        if (favoriteFilter === 'colleagues' && s.isFavorite) return false;
        if (classFilter !== 'all' && s.licenseClass !== classFilter) return false;
        if (!q) return true;
        return (
          s.fullName.toLowerCase().includes(q) ||
          s.homeStreet.toLowerCase().includes(q) ||
          s.homeCity.toLowerCase().includes(q) ||
          s.homePostalCode.includes(q) ||
          (s.email ?? '').toLowerCase().includes(q) ||
          (s.primaryInstructorName ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => Number(Boolean(b.isFavorite)) - Number(Boolean(a.isFavorite)));
  }, [workspace, search, classFilter, favoriteFilter]);

  const missingGpsStudents = useMemo(() => {
    if (!workspace) return [];
    return workspace.students.filter(
      (s) =>
        (s.homeLat === null || s.homeLng === null) &&
        Boolean(s.homeStreet.trim() || s.homePostalCode.trim() || s.homeCity.trim()),
    );
  }, [workspace]);

  if (!workspace) return null;

  const schoolInstructors = workspace.schoolInstructors ?? [];

  const handleBatchGeocode = async () => {
    setBatchGeocoding(true);
    try {
      const res = await geocodeMissingCoordinates();
      const total = res.updatedStudents + res.updatedBranches;
      if (total > 0) {
        pushToast(
          'success',
          `${res.updatedStudents} Schüler und ${res.updatedBranches} Filialen mit GPS-Koordinaten ergänzt.`,
        );
      } else {
        pushToast(
          'warning',
          'Es konnten keine weiteren Adressen über OSM lokalisiert werden.',
        );
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'GPS-Ermittlung fehlgeschlagen.',
      );
    } finally {
      setBatchGeocoding(false);
    }
  };

  const openCreate = () => {
    setEditing(null);
    setStudentModalTab('basic');
    setFullName('');
    setShortCode('');
    setPhone('');
    setEmail('');
    setPassword('');
    setShowManualPassword(false);
    setReminderEmailsEnabled(true);
    setSendInviteEmailOnSave(true);
    setHomeAddress('');
    setInitialHomeAddress('');
    setHomeLat('');
    setHomeLng('');
    setDefaultBranchId(workspace.branches[0]?.id ?? '');
    setPrimaryInstructorId(workspace.instructorProfile.id ?? '');
    setLicenseClass('B197');
    setCompletedRegularUnits(0);
    setCompletedOverlandUnits(0);
    setCompletedHighwayUnits(0);
    setCompletedNightUnits(0);
    setCompletedSpecialUnits(0);
    setB197SwitchAtLesson('');
    setVehicleOverrideId('');
    setSecondaryVehicleOverrideId('');
    setTransmissionOverride('');
    setDesiredLessonsPerWeek(2);
    setLessonDurationMin(45);
    setStudentStatus('active');
    setNotes('');
    setAvailabilities([
      {
        dayOfWeek: 1,
        specificDate: null,
        startTime: '15:00',
        endTime: '19:00',
        pickupOverrideAddress: null,
        isExclusion: false,
        note: null,
      },
    ]);
    setModalOpen(true);
  };

  const openEdit = (s: StudentDto) => {
    setEditing(s);
    setStudentModalTab('basic');
    setFullName(s.fullName);
    setShortCode(s.shortCode ?? '');
    setPhone(s.phone ?? '');
    setEmail(s.email ?? '');
    setPassword('');
    setShowManualPassword(false);
    setReminderEmailsEnabled(s.reminderEmailsEnabled ?? true);
    setSendInviteEmailOnSave(false);
    const formattedHome = formatSingleLineAddress({
      street: s.homeStreet,
      postalCode: s.homePostalCode,
      city: s.homeCity,
    });
    setHomeAddress(formattedHome);
    setInitialHomeAddress(formattedHome);
    setHomeLat(s.homeLat !== null ? String(s.homeLat) : '');
    setHomeLng(s.homeLng !== null ? String(s.homeLng) : '');
    setDefaultBranchId(s.defaultBranchId ?? '');
    setPrimaryInstructorId(s.primaryInstructorId ?? '');
    setLicenseClass(s.licenseClass);
    setCompletedRegularUnits(s.completedRegularUnits ?? s.completedLessonsCount);
    setCompletedOverlandUnits(s.completedOverlandUnits ?? 0);
    setCompletedHighwayUnits(s.completedHighwayUnits ?? 0);
    setCompletedNightUnits(s.completedNightUnits ?? 0);
    setCompletedSpecialUnits(s.completedSpecialUnits ?? 0);
    setB197SwitchAtLesson(
      s.b197SwitchAtLesson !== null && s.b197SwitchAtLesson !== undefined
        ? String(s.b197SwitchAtLesson)
        : '',
    );
    setVehicleOverrideId(s.vehicleOverrideId ?? '');
    setSecondaryVehicleOverrideId(s.secondaryVehicleOverrideId ?? '');
    setTransmissionOverride(s.transmissionOverride ?? '');
    setDesiredLessonsPerWeek(s.desiredLessonsPerWeek);
    setLessonDurationMin(s.lessonDurationMin);
    setStudentStatus(s.studentStatus);
    setNotes(s.notes ?? '');
    setAvailabilities(s.availabilities);
    setModalOpen(true);
  };

  const generateRandomStudentPass = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!';
    let out = 'Irp!';
    for (let i = 0; i < 10; i += 1) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    setPassword(out);
  };

  const handleCopyActiveInvite = async (stu: StudentDto) => {
    if (!stu.activeInviteToken) return;
    const url = buildStudentInviteLink(stu.activeInviteToken);
    try {
      await navigator.clipboard.writeText(url);
      pushToast('success', `Aktiver Einladungslink für ${stu.fullName} kopiert.`);
    } catch {
      setInviteModalData({
        studentName: stu.fullName,
        studentEmail: stu.email,
        inviteUrl: url,
        expiresAt: stu.activeInviteExpiresAt ?? '',
      });
    }
  };

  const handleCreateInvite = async (stu: StudentDto, sendEmail = Boolean(stu.email)) => {
    setCreatingInviteId(stu.id);
    try {
      const res = await apiCreateStudentInvite(stu.id, { sendEmail });
      if (res.students) {
        syncStudents(res.students);
      }
      const inviteUrl = buildStudentInviteLink(res.inviteToken);
      setInviteModalData({
        studentName: res.studentName,
        studentEmail: res.studentEmail,
        inviteUrl,
        expiresAt: res.expiresAt,
        emailSent: res.emailSent,
        deliveryError: res.deliveryError,
      });
      if (res.emailSent) {
        pushToast(
          'success',
          `Einladungslink erstellt und per E-Mail an ${res.studentEmail} gesendet.`,
        );
      } else if (res.deliveryStatus === 'failed') {
        pushToast(
          'warning',
          `Einladungslink erstellt, aber E-Mail-Versand fehlgeschlagen: ${res.deliveryError ?? 'SMTP-Fehler'}`,
        );
      } else {
        pushToast('success', `Neuer Einladungslink für ${res.studentName} erstellt.`);
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Einladungslink konnte nicht erstellt werden.',
      );
    } finally {
      setCreatingInviteId(null);
    }
  };

  const handleGeocode = async () => {
    setGeocoding(true);
    try {
      const parsedAddr = parseSingleLineAddress(homeAddress);
      const res = await geocodeAddressOsm(
        parsedAddr,
        workspace.workRules.routingSettings.geocodingMode,
      );
      if (!res) {
        pushToast('warning', 'Keine Koordinaten gefunden.');
      } else {
        setHomeLat(String(res.lat));
        setHomeLng(String(res.lng));
        pushToast('success', `Koordinaten über ${res.provider} ermittelt.`);
      }
    } finally {
      setGeocoding(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (fullName.trim().length < 2) {
      setStudentModalTab('basic');
      pushToast('error', 'Bitte einen Namen mit mindestens 2 Zeichen eingeben.');
      return;
    }
    if (password.length > 0 && password.length < 10) {
      setStudentModalTab('portal');
      pushToast(
        'error',
        'Für einen Fahrschüler-Login bitte mindestens 10 Zeichen Passwort angeben.',
      );
      return;
    }
    setSaving(true);
    try {
      const parsedAddr = parseSingleLineAddress(homeAddress);
      const resolvedCoords = await resolveFormCoordsOnSave({
        address: parsedAddr,
        latText: homeLat,
        lngText: homeLng,
        previous: editing
          ? {
              street: editing.homeStreet,
              postalCode: editing.homePostalCode,
              city: editing.homeCity,
              lat: editing.homeLat,
              lng: editing.homeLng,
            }
          : null,
        mode: workspace.workRules.routingSettings.geocodingMode,
      });

      const regUnits = Number(completedRegularUnits) || 0;
      const parsedB197Switch = b197SwitchAtLesson.trim()
        ? Math.max(1, Number(b197SwitchAtLesson) || 5)
        : null;

      const payload = {
        fullName: fullName.trim(),
        shortCode: shortCode.trim() || null,
        phone: phone.trim() || null,
        email: email.trim() || null,
        password: editing && showManualPassword && password ? password : undefined,
        homeStreet: parsedAddr.street,
        homePostalCode: parsedAddr.postalCode,
        homeCity: parsedAddr.city,
        homeLat: resolvedCoords.lat,
        homeLng: resolvedCoords.lng,
        defaultBranchId: defaultBranchId || null,
        primaryInstructorId: primaryInstructorId || null,
        ...(editing ? {} : { addToFavorites: true }),
        licenseClass,
        completedLessonsCount: regUnits,
        completedRegularUnits: regUnits,
        completedOverlandUnits: Number(completedOverlandUnits) || 0,
        completedHighwayUnits: Number(completedHighwayUnits) || 0,
        completedNightUnits: Number(completedNightUnits) || 0,
        completedSpecialUnits: Number(completedSpecialUnits) || 0,
        b197SwitchAtLesson: licenseClass === 'B197' ? parsedB197Switch : null,
        vehicleOverrideId: vehicleOverrideId || null,
        secondaryVehicleOverrideId: secondaryVehicleOverrideId || null,
        transmissionOverride: transmissionOverride || null,
        desiredLessonsPerWeek: Number(desiredLessonsPerWeek) || 0,
        lessonDurationMin,
        studentStatus,
        notes: notes.trim() || null,
        isActive: true,
        reminderEmailsEnabled,
        sendInviteEmail: email.trim() ? sendInviteEmailOnSave : false,
        availabilities,
      };
      if (editing) {
        await updateStudent(editing.id, payload);
        pushToast('success', 'Fahrschüler aktualisiert.');
      } else {
        const inviteRes = await createStudent(payload);
        if (inviteRes?.emailSent) {
          pushToast(
            'success',
            `Fahrschüler angelegt und Einladungs-E-Mail an ${email.trim()} gesendet.`,
          );
        } else if (inviteRes?.deliveryStatus === 'failed') {
          pushToast(
            'warning',
            `Fahrschüler angelegt (Status: wartet auf Aktivierung), E-Mail fehlgeschlagen: ${inviteRes.deliveryError ?? 'SMTP-Fehler'}`,
          );
          setInviteModalData({
            studentName: fullName.trim(),
            studentEmail: email.trim() || null,
            inviteUrl: buildStudentInviteLink(inviteRes.inviteToken),
            expiresAt: inviteRes.expiresAt,
            emailSent: false,
            deliveryError: inviteRes.deliveryError,
          });
        } else if (inviteRes?.inviteToken) {
          pushToast('success', 'Fahrschüler angelegt. Einladungslink ist bereit.');
          setInviteModalData({
            studentName: fullName.trim(),
            studentEmail: email.trim() || null,
            inviteUrl: buildStudentInviteLink(inviteRes.inviteToken),
            expiresAt: inviteRes.expiresAt,
            emailSent: false,
            deliveryError: null,
          });
        } else {
          pushToast('success', 'Fahrschüler angelegt.');
        }
      }
      setModalOpen(false);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Speichern fehlgeschlagen.',
      );
    } finally {
      setSaving(false);
    }
  };

  const activeStudentsCount = workspace.students.filter(
    (s) => s.studentStatus === 'active' && s.isActive,
  ).length;
  const favoritesCount = workspace.students.filter((s) => Boolean(s.isFavorite)).length;
  const colleaguesCount = workspace.students.length - favoritesCount;
  const portalActiveCount = workspace.students.filter(
    (s) => s.accountStatus === 'active' || s.hasLogin,
  ).length;
  const pendingInviteCount = workspace.students.filter(
    (s) => s.isActive && s.accountStatus === 'pending_activation',
  ).length;

  const handleToggleFavorite = async (stu: StudentDto) => {
    try {
      const next = !stu.isFavorite;
      await toggleStudentFavorite(stu.id, next);
      pushToast(
        'success',
        next
          ? `${stu.fullName} zu Favoriten von ${workspace.instructorProfile.fullName} hinzugefügt.`
          : `${stu.fullName} aus Favoriten entfernt.`,
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Favoritenstatus konnte nicht geändert werden.',
      );
    }
  };

  return (
    <div className="space-y-5">
      <SummaryStrip
        items={[
          {
            label: 'Aktive Fahrschüler',
            value: `${activeStudentsCount} / ${workspace.students.length}`,
            icon: <Users className="h-4 w-4" />,
            tone: 'emerald',
          },
          {
            label: 'Portal aktiviert',
            value: portalActiveCount,
            hint: 'Eigenes Passwort gesetzt',
            icon: <UserCheck className="h-4 w-4" />,
            tone: 'teal',
          },
          {
            label: 'Wartet auf Aktivierung',
            value: pendingInviteCount,
            hint: 'Voll verplanbar',
            icon: <Clock className="h-4 w-4" />,
            tone: pendingInviteCount > 0 ? 'amber' : 'slate',
          },
          {
            label: 'Ohne GPS-Daten',
            value: missingGpsStudents.length,
            hint: missingGpsStudents.length > 0 ? 'Über OSM ergänzbar' : 'Alle lokalisiert',
            icon: <Navigation className="h-4 w-4" />,
            tone: missingGpsStudents.length > 0 ? 'amber' : 'emerald',
          },
        ]}
      />

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white/90 p-3.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[220px]">
            <Search className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Schüler oder Adresse suchen…"
              className="rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>
          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value as 'all' | LicenseClass)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="all">Alle Klassen ({workspace.students.length})</option>
            {ALL_LICENSE_CLASSES.map((cls) => (
              <option key={cls} value={cls}>
                {LICENSE_CLASS_LABELS[cls]}
              </option>
            ))}
          </select>
          {schoolInstructors.length > 1 && (
            <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 text-xs">
              {(
                [
                  { id: 'all', label: `Alle (${workspace.students.length})` },
                  { id: 'favorites', label: `Favoriten (${favoritesCount})` },
                  { id: 'colleagues', label: `Kollegen (${colleaguesCount})` },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFavoriteFilter(opt.id)}
                  className={`rounded-lg px-2.5 py-1.5 font-semibold transition-colors ${
                    favoriteFilter === opt.id
                      ? 'bg-teal-700 text-white'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ContextHelpLink category="students" />
          {missingGpsStudents.length > 0 && (
            <button
              type="button"
              disabled={batchGeocoding}
              onClick={() => void handleBatchGeocode()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
            >
              {batchGeocoding ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Navigation className="h-3.5 w-3.5" />
              )}
              <span>
                Fehlende GPS-Daten ermitteln ({missingGpsStudents.length})
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
          >
            <Plus className="h-4 w-4" />
            <span>Neuer Fahrschüler</span>
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Users className="h-6 w-6" />}
          title="Keine Fahrschüler gefunden"
          description="Legen Sie Fahrschüler inklusive Führerscheinklasse (B, B197, B78, BE, A/A2/A1/AM), Wohnort und optionalen Portal-Zugangsdaten an."
          action={
            <button
              type="button"
              onClick={openCreate}
              className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white"
            >
              Ersten Fahrschüler anlegen
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filtered.map((stu) => {
            const branch = workspace.branches.find((b) => b.id === stu.defaultBranchId);
            const regUnits = stu.completedRegularUnits ?? stu.completedLessonsCount;
            const reqSpecial = stu.requiredSpecialUnits ?? getRequiredSpecialUnits(stu.licenseClass);
            const b197Phase =
              stu.licenseClass === 'B197'
                ? getB197PhaseInfo(
                    regUnits,
                    stu.b197SwitchAtLesson ?? workspace.workRules.b197ManualFromLesson,
                    workspace.workRules.b197ManualLessonCount,
                  )
                : null;

            const cardBorderAccent =
              !stu.isActive || stu.accountStatus === 'disabled'
                ? 'border-l-slate-300'
                : stu.accountStatus === 'pending_activation'
                  ? 'border-l-amber-400'
                  : 'border-l-emerald-500';

            const isFav = Boolean(stu.isFavorite);

            return (
              <div
                key={stu.id}
                className={`flex flex-col justify-between rounded-2xl border ${
                  isFav ? 'border-amber-200/90 ring-1 ring-amber-200/40' : 'border-slate-200'
                } border-l-4 ${cardBorderAccent} bg-white p-5 shadow-xs transition-shadow hover:shadow-sm`}
              >
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleToggleFavorite(stu)}
                          title={
                            isFav
                              ? 'Aus Favoriten entfernen'
                              : 'Als Favorit markieren (für KI-Planer)'
                          }
                          aria-label={
                            isFav
                              ? `${stu.fullName} aus Favoriten entfernen`
                              : `${stu.fullName} als Favorit markieren`
                          }
                          className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border transition-colors ${
                            isFav
                              ? 'border-amber-300 bg-amber-50 text-amber-500 hover:bg-amber-100'
                              : 'border-slate-200 bg-white text-slate-300 hover:border-amber-200 hover:text-amber-400'
                          }`}
                        >
                          <Star className={`h-3.5 w-3.5 ${isFav ? 'fill-amber-400' : ''}`} />
                        </button>
                        <h3 className="text-base font-bold text-slate-900">
                          {stu.fullName}
                        </h3>
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-800">
                          Klasse {stu.licenseClass}
                        </span>
                        {schoolInstructors.length > 1 &&
                          stu.primaryInstructorName && (
                            <span
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                stu.primaryInstructorId === workspace.instructorProfile.id
                                  ? 'bg-indigo-50 text-indigo-700'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {stu.primaryInstructorName}
                            </span>
                          )}
                        {stu.accountStatus === 'active' || stu.hasLogin ? (
                          <span
                            title={`Portal aktiv: ${stu.email}`}
                            className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700"
                          >
                            <UserCheck className="h-3 w-3" /> Portal aktiv
                          </span>
                        ) : stu.accountStatus === 'disabled' || !stu.isActive ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                            Deaktiviert
                          </span>
                        ) : (
                          <span
                            title="Fahrschüler kann trotzdem vollständig verplant werden"
                            className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800"
                          >
                            <Clock className="h-3 w-3" /> Wartet auf Aktivierung
                          </span>
                        )}
                        {!stu.reminderEmailsEnabled && (
                          <span
                            title="Automatische E-Mail-Terminerinnerungen für diesen Schüler deaktiviert"
                            className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600"
                          >
                            <BellOff className="h-3 w-3" /> Erinnerungen aus
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {regUnits} allg. Std. · Wunsch:{' '}
                        {stu.desiredLessonsPerWeek}×/Woche ({stu.lessonDurationMin} Min.) ·{' '}
                        {branch ? branch.name : 'Keine Filiale'}
                      </p>
                    </div>
                    <VehicleBadge
                      code={stu.nextLessonVehicle.vehicleCode}
                      secondaryCode={stu.nextLessonVehicle.secondaryVehicleCode}
                      transmission={stu.nextLessonVehicle.transmission}
                    />
                  </div>

                  {b197Phase && (
                    <div
                      className={`mt-2 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                        b197Phase.inManualPhase
                          ? 'bg-teal-50 text-teal-800'
                          : 'bg-blue-50 text-blue-800'
                      }`}
                    >
                      B197: {b197Phase.label}
                    </div>
                  )}

                  {(reqSpecial.overland > 0 ||
                    reqSpecial.highway > 0 ||
                    reqSpecial.night > 0 ||
                    stu.completedSpecialUnits > 0) && (
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {reqSpecial.overland > 0 && (
                        <MiniProgressBar
                          label="Überland"
                          current={stu.completedOverlandUnits ?? 0}
                          target={reqSpecial.overland}
                          tone="emerald"
                        />
                      )}
                      {reqSpecial.highway > 0 && (
                        <MiniProgressBar
                          label="Autobahn"
                          current={stu.completedHighwayUnits ?? 0}
                          target={reqSpecial.highway}
                          tone="sky"
                        />
                      )}
                      {reqSpecial.night > 0 && (
                        <MiniProgressBar
                          label="Nacht"
                          current={stu.completedNightUnits ?? 0}
                          target={reqSpecial.night}
                          tone="indigo"
                        />
                      )}
                      {(stu.completedSpecialUnits ?? 0) > 0 && (
                        <span className="inline-flex items-center rounded-lg border border-purple-200 bg-purple-50 px-2.5 py-1 text-[11px] font-semibold text-purple-800">
                          Klassen-SF: {stu.completedSpecialUnits}
                        </span>
                      )}
                    </div>
                  )}

                  <div className="mt-2 text-xs text-slate-600">
                    <span className="font-semibold text-slate-700">Fahrzeugregel:</span>{' '}
                    {stu.nextLessonVehicle.reason}
                  </div>

                  <div className="mt-2 flex flex-wrap items-start justify-between gap-2 text-xs text-slate-600">
                    <div className="flex items-start gap-1.5">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span>
                        {formatSingleLineAddress({
                          street: stu.homeStreet,
                          postalCode: stu.homePostalCode,
                          city: stu.homeCity,
                        }) || 'Keine Adresse hinterlegt'}
                      </span>
                    </div>
                    {stu.homeLat !== null && stu.homeLng !== null ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                        GPS aktiv
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                        Keine GPS-Koordinaten
                      </span>
                    )}
                  </div>

                  <div className="mt-2 text-[11px] text-slate-500">
                    Zeitfenster: {stu.availabilities.filter((a) => !a.isExclusion).length}{' '}
                    verfügbar · {stu.availabilities.filter((a) => a.isExclusion).length}{' '}
                    Ausschlüsse
                    {stu.email ? ` · ${stu.email}` : ' · Ohne E-Mail-Adresse'}
                  </div>

                  {stu.inviteDeliveryStatus === 'failed' && stu.accountStatus === 'pending_activation' && (
                    <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-800">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>
                        Einladungs-E-Mail unzustellbar: {stu.inviteDeliveryError || 'SMTP-Fehler'}.
                        Bitte E-Mail prüfen oder Einladungslink direkt per Messenger kopieren.
                      </span>
                    </div>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
                  {stu.activeInviteToken && stu.accountStatus === 'pending_activation' && stu.isActive && (
                    <button
                      type="button"
                      onClick={() => void handleCopyActiveInvite(stu)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      title="Aktiven Einladungslink kopieren (ohne den gesendeten Link zu entwerten)"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>Link kopieren</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={creatingInviteId === stu.id || !stu.isActive}
                    onClick={() => void handleCreateInvite(stu, Boolean(stu.email))}
                    className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-1.5 text-xs font-medium text-teal-800 hover:bg-teal-50 disabled:opacity-50"
                  >
                    {stu.email ? <Send className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
                    <span>
                      {creatingInviteId === stu.id
                        ? 'Sende…'
                        : stu.email
                          ? 'Einladung erneut senden'
                          : 'Neuen Link erzeugen'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(stu)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Bearbeiten</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAnonymizeTarget(stu)}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-200 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-50"
                    title="Personenbezogene Daten (Name, E-Mail, Adresse, Telefon, Zeiten) unwiderruflich entfernen; Stundenstatistik bleibt anonym erhalten"
                  >
                    <ShieldOff className="h-3.5 w-3.5" />
                    <span>Anonymisieren</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(stu)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Löschen</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        isOpen={modalOpen}
        title={editing ? 'Fahrschüler bearbeiten' : 'Neuen Fahrschüler anlegen'}
        onClose={() => setModalOpen(false)}
        maxWidthClass="max-w-3xl"
      >
        <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <SegmentedTabs
            value={studentModalTab}
            onChange={setStudentModalTab}
            items={[
              {
                id: 'basic',
                label: 'Stammdaten & Adresse',
                icon: <MapPin className="h-3.5 w-3.5" />,
                tone: 'emerald',
              },
              {
                id: 'training',
                label: 'Ausbildung & Fahrzeug',
                icon: <Users className="h-3.5 w-3.5" />,
                tone: 'teal',
              },
              {
                id: 'portal',
                label: 'Portal & Zeitfenster',
                icon: <KeyRound className="h-3.5 w-3.5" />,
                badge: availabilities.length,
                tone: 'sky',
              },
            ]}
          />

          {studentModalTab === 'basic' && (
            <div className="space-y-4">
              {/* Stammdaten */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Name *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Kürzel</label>
                  <input
                    type="text"
                    maxLength={12}
                    value={shortCode}
                    onChange={(e) => setShortCode(e.target.value)}
                    placeholder="z. B. LW"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Telefon
                  </label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Stammfiliale
                  </label>
                  <select
                    value={defaultBranchId}
                    onChange={(e) => setDefaultBranchId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">Keine feste Filiale</option>
                    {workspace.branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
                {schoolInstructors.length > 0 && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Hauptfahrlehrer
                    </label>
                    <select
                      value={primaryInstructorId}
                      onChange={(e) => setPrimaryInstructorId(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="">Kein fester (Fahrschul-Pool)</option>
                      {schoolInstructors.map((inst) => (
                        <option key={inst.id} value={inst.id}>
                          {inst.fullName}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Status</label>
                  <select
                    value={studentStatus}
                    onChange={(e) => setStudentStatus(e.target.value as StudentStatus)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="active">Aktiv</option>
                    <option value="paused">Pausiert</option>
                    <option value="completed">Abgeschlossen</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 rounded-xl border border-emerald-200/80 bg-emerald-50/35 p-3.5 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Ausbildungsklasse
                  </label>
                  <select
                    value={licenseClass}
                    onChange={(e) => setLicenseClass(e.target.value as LicenseClass)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold"
                  >
                    {ALL_LICENSE_CLASSES.map((cls) => (
                      <option key={cls} value={cls}>
                        {LICENSE_CLASS_LABELS[cls]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Dauer je Termin
                  </label>
                  <select
                    value={lessonDurationMin}
                    onChange={(e) =>
                      setLessonDurationMin(Number(e.target.value) as 45 | 90 | 135)
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value={45}>45 Minuten</option>
                    <option value={90}>90 Minuten (Doppelstunde)</option>
                    <option value={135}>135 Minuten</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Std./Woche (Wunsch)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    value={desiredLessonsPerWeek}
                    onChange={(e) => setDesiredLessonsPerWeek(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {/* Adresse + OSM */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">
                    Wohn- / Abholadresse
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleGeocode()}
                    disabled={geocoding}
                    className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-teal-700 ring-1 ring-slate-200"
                  >
                    <Search className="h-3 w-3" />
                    <span>{geocoding ? 'Suche…' : 'Koordinaten über OSM ermitteln'}</span>
                  </button>
                </div>
                <div className="mt-2.5">
                  <input
                    type="text"
                    placeholder="Straße Hausnummer, PLZ Ort (z. B. Ob. Bachstraße 14, 94315 Straubing)"
                    value={homeAddress}
                    onChange={(e) => setHomeAddress(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div className="mt-2 font-mono text-[11px] text-slate-500">
                  {!homeAddress.trim()
                    ? 'Optional: Bei Eingabe einer Adresse/eines Orts werden die GPS-Koordinaten beim Speichern automatisch bestimmt.'
                    : editing && homeAddress.trim() !== initialHomeAddress.trim()
                      ? 'Adresse geändert — GPS-Koordinaten werden beim Speichern automatisch neu bestimmt.'
                      : homeLat.trim() &&
                          homeLng.trim() &&
                          Number.isFinite(Number(homeLat)) &&
                          Number.isFinite(Number(homeLng))
                        ? `GPS: ${Number(homeLat).toFixed(4)}, ${Number(homeLng).toFixed(4)}`
                        : 'GPS-Koordinaten werden beim Speichern automatisch bestimmt.'}
                </div>
              </div>
            </div>
          )}

          {studentModalTab === 'training' &&
            (() => {
              const reqModalSpecial = getRequiredSpecialUnits(licenseClass);
              const modalB197Info =
                licenseClass === 'B197'
                  ? getB197PhaseInfo(
                      completedRegularUnits,
                      b197SwitchAtLesson.trim()
                        ? Number(b197SwitchAtLesson)
                        : workspace.workRules.b197ManualFromLesson,
                      workspace.workRules.b197ManualLessonCount,
                    )
                  : null;
              return (
                <div className="space-y-3 rounded-2xl border border-teal-200 bg-teal-50/40 p-4">
                  <h3 className="text-xs font-bold tracking-wide text-teal-900 uppercase">
                    Fahrzeugzuordnung, B197-Schwelle &amp; Stunden-Zähler (Klasse {licenseClass})
                  </h3>

                  {modalB197Info && (
                    <div
                      className={`rounded-xl px-3 py-2 text-xs font-semibold ${
                        modalB197Info.inManualPhase
                          ? 'bg-teal-100/80 text-teal-900'
                          : 'bg-blue-100/80 text-blue-900'
                      }`}
                    >
                      B197-Status: {modalB197Info.label}
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Hauptfahrzeug-Vorgabe
                      </label>
                      <select
                        value={vehicleOverrideId}
                        onChange={(e) => {
                          const vid = e.target.value;
                          setVehicleOverrideId(vid);
                          const veh = workspace.vehicles.find((v) => v.id === vid);
                          setTransmissionOverride(veh ? veh.transmission : '');
                        }}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                      >
                        <option value="">Automatisch nach Klassenregel</option>
                        {workspace.vehicles.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.code} (
                            {v.transmission === 'manual'
                              ? 'Schalter'
                              : v.transmission === 'automatic'
                                ? 'Automatik'
                                : 'Ohne Getriebe'}
                            )
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Zweitfahrzeug / Anhänger / Begleitung
                      </label>
                      <select
                        value={secondaryVehicleOverrideId}
                        onChange={(e) => setSecondaryVehicleOverrideId(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                      >
                        <option value="">Automatisch / keins</option>
                        {workspace.vehicles.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.code} · {v.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    {licenseClass === 'B197' && (
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-700">
                          B197: Schaltphase ab Allg.-Std.
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          placeholder={`Standard (${workspace.workRules.b197ManualFromLesson})`}
                          value={b197SwitchAtLesson}
                          onChange={(e) => setB197SwitchAtLesson(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                        />
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="mb-1.5 text-xs font-semibold text-slate-700">
                      Absolvierte Einheiten (automatisch bei „Absolviert“ + manuell korrigierbar)
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">
                          Allgemein (Ist)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={500}
                          value={completedRegularUnits}
                          onChange={(e) => setCompletedRegularUnits(Number(e.target.value))}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">
                          Überland{' '}
                          {reqModalSpecial.overland > 0 ? `(Soll ${reqModalSpecial.overland})` : ''}
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={200}
                          value={completedOverlandUnits}
                          onChange={(e) => setCompletedOverlandUnits(Number(e.target.value))}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">
                          Autobahn{' '}
                          {reqModalSpecial.highway > 0 ? `(Soll ${reqModalSpecial.highway})` : ''}
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={200}
                          value={completedHighwayUnits}
                          onChange={(e) => setCompletedHighwayUnits(Number(e.target.value))}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">
                          Nacht{' '}
                          {reqModalSpecial.night > 0 ? `(Soll ${reqModalSpecial.night})` : ''}
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={200}
                          value={completedNightUnits}
                          onChange={(e) => setCompletedNightUnits(Number(e.target.value))}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">
                          Klassen-SF (Ist)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={200}
                          value={completedSpecialUnits}
                          onChange={(e) => setCompletedSpecialUnits(Number(e.target.value))}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}

          {studentModalTab === 'portal' && (
            <div className="space-y-4">
              {/* Portal-Zugang (passwortloses Einladungs-Onboarding & Terminerinnerungen) */}
              <div className="space-y-3 rounded-xl border border-sky-200/80 bg-sky-50/35 p-3.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                  <KeyRound className="h-4 w-4 text-sky-700" />
                  <span>Fahrschüler-Zugang &amp; Benachrichtigungen (kein Initialpasswort nötig)</span>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    E-Mail-Adresse (optional für Einladung &amp; Erinnerungen)
                  </label>
                  <input
                    type="email"
                    placeholder="schueler@beispiel.de"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <ToggleOptionCard
                    tone="sky"
                    checked={reminderEmailsEnabled}
                    onChange={setReminderEmailsEnabled}
                    title="Automatische Terminerinnerungen per E-Mail"
                    description="Inklusive .ics-Kalenderanhang und 1-Klick-Abmeldelink."
                  />
                  {email.trim() && (
                    <ToggleOptionCard
                      tone="teal"
                      checked={sendInviteEmailOnSave}
                      onChange={setSendInviteEmailOnSave}
                      title={
                        editing
                          ? 'Neuen Einladungslink beim Speichern senden'
                          : 'Einladungs-E-Mail beim Anlegen senden'
                      }
                      description="Versendet einen persönlichen Aktivierungslink per E-Mail."
                    />
                  )}
                </div>

                <p className="text-[11px] leading-relaxed text-slate-500">
                  Der Fahrschüler vergibt bei der Aktivierung über seinen persönlichen Link selbst
                  ein sicheres Passwort. Bis zur Aktivierung bleibt das Konto im Status „Wartet auf
                  Aktivierung“ und kann bereits uneingeschränkt verplant werden.
                </p>

                {editing && (
                  <div className="border-t border-slate-200 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowManualPassword((v) => !v)}
                      className="text-[11px] font-semibold text-teal-700 hover:underline"
                    >
                      {showManualPassword
                        ? 'Manuelles Passwort ausblenden'
                        : 'Optional: Passwort manuell setzen / zurücksetzen'}
                    </button>
                    {showManualPassword && (
                      <div className="mt-2 flex gap-1.5">
                        <input
                          type="text"
                          placeholder="Neues Passwort (min. 10 Zeichen)"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                        />
                        <button
                          type="button"
                          onClick={generateRandomStudentPass}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          Generieren
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Zeitfenster */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">
                    Verfügbare Zeitfenster &amp; Ausschlüsse
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setAvailabilities((prev) => [
                          ...prev,
                          {
                            dayOfWeek: 1,
                            specificDate: null,
                            startTime: '15:00',
                            endTime: '19:00',
                            pickupOverrideAddress: null,
                            isExclusion: false,
                            note: null,
                          },
                        ])
                      }
                      className="rounded-lg bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-800"
                    >
                      + Wöchentlich
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setAvailabilities((prev) => [
                          ...prev,
                          {
                            dayOfWeek: null,
                            specificDate: todayIso(),
                            startTime: '14:00',
                            endTime: '18:00',
                            pickupOverrideAddress: null,
                            isExclusion: false,
                            note: null,
                          },
                        ])
                      }
                      className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700"
                    >
                      + Einzeldatum
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setAvailabilities((prev) => [
                          ...prev,
                          {
                            dayOfWeek: 2,
                            specificDate: null,
                            startTime: '08:00',
                            endTime: '13:00',
                            pickupOverrideAddress: null,
                            isExclusion: true,
                            note: null,
                          },
                        ])
                      }
                      className="rounded-lg bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700"
                    >
                      + Sperrzeit
                    </button>
                  </div>
                </div>

                {availabilities.map((av, idx) => (
                  <div
                    key={idx}
                    className={`grid grid-cols-1 gap-2 rounded-xl border p-2.5 sm:grid-cols-12 ${
                      av.isExclusion
                        ? 'border-rose-200 bg-rose-50/40'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    {av.specificDate !== null ? (
                      <input
                        type="date"
                        value={av.specificDate}
                        onChange={(e) =>
                          setAvailabilities((prev) =>
                            prev.map((x, i) =>
                              i === idx
                                ? { ...x, specificDate: e.target.value, dayOfWeek: null }
                                : x,
                            ),
                          )
                        }
                        className="rounded-lg border border-slate-300 px-2 py-1 text-xs sm:col-span-2"
                      />
                    ) : (
                      <select
                        value={av.dayOfWeek ?? 1}
                        onChange={(e) =>
                          setAvailabilities((prev) =>
                            prev.map((x, i) =>
                              i === idx
                                ? { ...x, dayOfWeek: Number(e.target.value), specificDate: null }
                                : x,
                            ),
                          )
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs sm:col-span-2"
                      >
                        {DAY_NAMES.map((d) => (
                          <option key={d.num} value={d.num}>
                            {d.label}
                          </option>
                        ))}
                      </select>
                    )}
                    <input
                      type="time"
                      value={av.startTime}
                      onChange={(e) =>
                        setAvailabilities((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, startTime: e.target.value } : x)),
                        )
                      }
                      className="rounded-lg border border-slate-300 px-2 py-1 text-xs sm:col-span-2"
                    />
                    <input
                      type="time"
                      value={av.endTime}
                      onChange={(e) =>
                        setAvailabilities((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, endTime: e.target.value } : x)),
                        )
                      }
                      className="rounded-lg border border-slate-300 px-2 py-1 text-xs sm:col-span-2"
                    />
                    <div className="flex flex-col gap-1 sm:col-span-5">
                      <input
                        type="text"
                        placeholder={
                          av.isExclusion
                            ? 'Sperrzeit'
                            : 'Abweich. Abholort (Straße Nr., PLZ Ort)'
                        }
                        disabled={av.isExclusion}
                        value={av.pickupOverrideAddress ?? ''}
                        onChange={(e) =>
                          setAvailabilities((prev) =>
                            prev.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    pickupOverrideAddress: e.target.value || null,
                                    pickupOverrideLat: null,
                                    pickupOverrideLng: null,
                                  }
                                : x,
                            ),
                          )
                        }
                        className="rounded-lg border border-slate-300 px-2 py-1 text-xs disabled:bg-slate-100"
                      />
                      {!av.isExclusion && av.pickupOverrideAddress?.trim() && (
                        <span className="font-mono text-[10px] text-slate-500">
                          {av.pickupOverrideLat != null && av.pickupOverrideLng != null
                            ? `GPS aktiv (${av.pickupOverrideLat.toFixed(4)}, ${av.pickupOverrideLng.toFixed(4)})`
                            : 'GPS wird beim Speichern automatisch bestimmt'}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setAvailabilities((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="inline-flex items-center justify-center rounded-lg border border-rose-200 px-2 py-1 text-xs text-rose-600 hover:bg-rose-50 sm:col-span-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {saving ? 'Speichere…' : 'Speichern'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={Boolean(inviteModalData)}
        title="Einmal-Einladungslink für Fahrschüler"
        subtitle={inviteModalData?.studentName}
        onClose={() => setInviteModalData(null)}
        maxWidthClass="max-w-lg"
      >
        {inviteModalData && (
          <div className="space-y-4">
            {inviteModalData.emailSent && (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                <span>
                  Einladungs-E-Mail wurde erfolgreich an{' '}
                  <strong>{inviteModalData.studentEmail}</strong> gesendet.
                </span>
              </div>
            )}
            {inviteModalData.deliveryError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
                <span>
                  E-Mail-Zustellung fehlgeschlagen: {inviteModalData.deliveryError}. Du kannst den
                  Link direkt kopieren und z. B. per WhatsApp/Signal senden.
                </span>
              </div>
            )}
            <p className="text-xs leading-relaxed text-slate-600">
              Dieser kryptografische Einladungslink ist <strong>7 Tage gültig</strong> und nach der
              einmaligen Passwort-Aktivierung durch den Fahrschüler sofort entwertet.
            </p>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] break-all text-slate-800">
              {inviteModalData.inviteUrl}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setInviteModalData(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
              >
                Schließen
              </button>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard
                    .writeText(inviteModalData.inviteUrl)
                    .then(() => pushToast('success', 'Einladungslink kopiert.'))
                    .catch(() => pushToast('info', 'Bitte Link manuell markieren und kopieren.'));
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>Link kopieren</span>
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(anonymizeTarget)}
        title="Fahrschüler nach DSGVO anonymisieren?"
        message={`Für „${anonymizeTarget?.fullName ?? ''}“ werden Name, E-Mail, Telefonnummer, Wohnadresse, Notizen, Portalzugang und Zeitfenster unwiderruflich entfernt. Geplante/abgeschlossene Termine bleiben anonymisiert für Ihre Ausbildungs- und Fahrzeugstatistik erhalten.`}
        confirmLabel="Unwiderruflich anonymisieren"
        destructive
        onConfirm={async () => {
          if (!anonymizeTarget) return;
          try {
            await anonymizeStudent(anonymizeTarget.id);
            pushToast('info', 'Fahrschüler nach DSGVO anonymisiert.');
            setAnonymizeTarget(null);
          } catch (err) {
            pushToast(
              'error',
              err instanceof Error ? err.message : 'Fehler beim Anonymisieren.',
            );
          }
        }}
        onCancel={() => setAnonymizeTarget(null)}
      />

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Fahrschüler löschen?"
        message={`Möchten Sie „${deleteTarget?.fullName ?? ''}“ inklusive aller zugehörigen Termine und Zeitfenster löschen?`}
        confirmLabel="Löschen"
        destructive
        onConfirm={async () => {
          if (!deleteTarget) return;
          try {
            await deleteStudent(deleteTarget.id);
            pushToast('info', 'Fahrschüler gelöscht.');
            setDeleteTarget(null);
          } catch (err) {
            pushToast('error', err instanceof Error ? err.message : 'Fehler beim Löschen.');
          }
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
