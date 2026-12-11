import type { SupportedLanguage } from '../types/api';

export type { SupportedLanguage };

export interface SupportedLanguageMeta {
  code: SupportedLanguage;
  nativeLabel: string;
  germanLabel: string;
  shortBadge: string;
  dir: 'ltr' | 'rtl';
  localeTag: string;
}

export const SUPPORTED_LANGUAGES: readonly SupportedLanguage[] = [
  'de',
  'en',
  'tr',
  'ar',
  'ru',
  'uk',
] as const;

export const SUPPORTED_LANGUAGE_META: Record<SupportedLanguage, SupportedLanguageMeta> = {
  de: {
    code: 'de',
    nativeLabel: 'Deutsch',
    germanLabel: 'Deutsch',
    shortBadge: 'DE',
    dir: 'ltr',
    localeTag: 'de-DE',
  },
  en: {
    code: 'en',
    nativeLabel: 'English',
    germanLabel: 'Englisch',
    shortBadge: 'EN',
    dir: 'ltr',
    localeTag: 'en-GB',
  },
  tr: {
    code: 'tr',
    nativeLabel: 'Türkçe',
    germanLabel: 'Türkisch',
    shortBadge: 'TR',
    dir: 'ltr',
    localeTag: 'tr-TR',
  },
  ar: {
    code: 'ar',
    nativeLabel: 'العربية',
    germanLabel: 'Arabisch',
    shortBadge: 'AR',
    dir: 'rtl',
    localeTag: 'ar-SA',
  },
  ru: {
    code: 'ru',
    nativeLabel: 'Русский',
    germanLabel: 'Russisch',
    shortBadge: 'RU',
    dir: 'ltr',
    localeTag: 'ru-RU',
  },
  uk: {
    code: 'uk',
    nativeLabel: 'Українська',
    germanLabel: 'Ukrainisch',
    shortBadge: 'UK',
    dir: 'ltr',
    localeTag: 'uk-UA',
  },
};

export function isSupportedLanguage(val: unknown): val is SupportedLanguage {
  return (
    val === 'de' ||
    val === 'en' ||
    val === 'tr' ||
    val === 'ar' ||
    val === 'ru' ||
    val === 'uk'
  );
}

export function normalizeSupportedLanguage(val: unknown): SupportedLanguage {
  if (typeof val === 'string') {
    const clean = val.trim().toLowerCase();
    if (isSupportedLanguage(clean)) return clean;
  }
  return 'de';
}

export function isRtlLanguage(lang?: SupportedLanguage | null): boolean {
  return lang === 'ar';
}

export interface TranslationDictionary {
  // Common chrome & labels
  'common.languageLabel': string;
  'common.save': string;
  'common.saving': string;
  'common.cancel': string;
  'common.close': string;
  'common.loading': string;
  'common.refresh': string;
  'common.logout': string;
  'common.back': string;
  'common.yes': string;
  'common.no': string;
  'common.minShort': string;
  'common.unitsShort': string;
  'common.status': string;
  'common.date': string;
  'common.time': string;
  'common.duration': string;
  'common.instructor': string;
  'common.vehicle': string;
  'common.pickup': string;
  'common.dropoff': string;
  'common.oneWay': string;
  'common.topic': string;
  'common.category': string;
  'common.notes': string;
  'common.optional': string;

  // Navigation (Sidebar & Mobile)
  'nav.overview': string;
  'nav.calendar': string;
  'nav.planner': string;
  'nav.students': string;
  'nav.availability': string;
  'nav.fleet': string;
  'nav.locations': string;
  'nav.settings': string;
  'nav.schoolAdmin': string;
  'nav.economy': string;
  'nav.audit': string;
  'nav.help': string;
  'nav.switchSchool': string;
  'nav.installApp': string;
  'nav.updateApp': string;

  // Auth / Login / Invite Activation
  'auth.brandTagline': string;
  'auth.tabLogin': string;
  'auth.tabRegister': string;
  'auth.tabStudentActivate': string;
  'auth.tabStaffActivate': string;
  'auth.loginHeading': string;
  'auth.loginSubtitle': string;
  'auth.emailLabel': string;
  'auth.passwordLabel': string;
  'auth.newPasswordLabel': string;
  'auth.fullNameLabel': string;
  'auth.schoolNameLabel': string;
  'auth.forgotPassword': string;
  'auth.submitLogin': string;
  'auth.submitLoggingIn': string;
  'auth.submitResetRequest': string;
  'auth.submitResetConfirm': string;
  'auth.submitStudentActivate': string;
  'auth.submitStaffActivate': string;
  'auth.submitRegister': string;
  'auth.inviteTokenLabel': string;
  'auth.backToLogin': string;
  'auth.verifyEmailHeading': string;
  'auth.verifyCodeLabel': string;
  'auth.verifySubmit': string;
  'auth.verifyResend': string;
  'auth.acceptStudentNotice': string;
  'auth.acceptTerms': string;
  'auth.acceptAvv': string;

  // Student Portal
  'student.portalTitle': string;
  'student.welcome': string;
  'student.tabRides': string;
  'student.tabAvailability': string;
  'student.tabProgress': string;
  'student.tabBooking': string;
  'student.tabProfile': string;
  'student.upcomingHeading': string;
  'student.pastHeading': string;
  'student.noUpcoming': string;
  'student.noPast': string;
  'student.statusPlanned': string;
  'student.statusConfirmed': string;
  'student.statusLocked': string;
  'student.statusCompleted': string;
  'student.statusCancelledStudent': string;
  'student.statusCancelledBillable': string;
  'student.statusCancelledFree': string;
  'student.statusCancelledSchool': string;
  'student.statusNoShow': string;
  'student.cancelButton': string;
  'student.confirmProofButton': string;
  'student.proofSigned': string;
  'student.cancelModalTitle': string;
  'student.cancelModalFreeBadge': string;
  'student.cancelModalBillableBadge': string;
  'student.cancelModalBillableAck': string;
  'student.cancelReasonLabel': string;
  'student.cancelReasonPlaceholder': string;
  'student.cancelConfirmBtn': string;
  'student.examCountdownTitle': string;
  'student.examCountdownDays': string;
  'student.examCountdownToday': string;
  'student.examTargetRate': string;
  'student.languageCardTitle': string;
  'student.languageCardHint': string;
  'student.languageSavedToast': string;
  'student.remindersHeading': string;
  'student.reminderEmails': string;
  'student.reminder24h': string;
  'student.reminder2h': string;
  'student.reminderPush': string;
  'student.openForShortNotice': string;
  'student.allowRideBuddy': string;
  'student.openSlotsHeading': string;
  'student.noOpenSlots': string;
  'student.bookSlotBtn': string;
  'student.requestHeading': string;
  'student.requestPreferredDate': string;
  'student.requestWindowFrom': string;
  'student.requestWindowTo': string;
  'student.requestPickupLabel': string;
  'student.requestNotesLabel': string;
  'student.requestSubmitBtn': string;
  'student.myRequestsHeading': string;
  'student.withdrawRequestBtn': string;
  'student.requestStatusPending': string;
  'student.requestStatusApproved': string;
  'student.requestStatusRejected': string;
  'student.requestStatusWithdrawn': string;
  'student.availabilityHeading': string;
  'student.saveAvailabilityBtn': string;
  'student.addAvailabilityBtn': string;
  'student.availabilityHint': string;
  'student.priorityPreferred': string;
  'student.priorityAvailable': string;
  'student.priorityBlocked': string;
  'student.calendarFeedHeading': string;
  'student.b197Notice': string;
  'student.rideBuddyBadge': string;
  'student.routeMapBtn': string;

  // Progress & B197 Cards
  'progress.title': string;
  'progress.regularLessons': string;
  'progress.specialDrivesDone': string;
  'progress.b197Manual': string;
  'progress.b197Ready': string;
  'progress.mandatorySpecialDrives': string;
  'progress.b197CardTitle': string;
  'progress.b197ShiftUnits': string;
  'progress.b197TestDrive': string;
  'progress.b197Certificate': string;
  'progress.b197PassedOn': string;
  'progress.b197Open': string;
  'progress.b197CertReady': string;
  'progress.b197CertIssued': string;
  'progress.b197CertMissing': string;

  // Offer Views (Short Notice & Slot Swap)
  'offer.shortNoticeTitle': string;
  'offer.shortNoticeSubtitle': string;
  'offer.slotSwapTitle': string;
  'offer.slotSwapSubtitle': string;
  'offer.acceptBtn': string;
  'offer.acceptingBtn': string;
  'offer.declineBtn': string;
  'offer.acceptedTitle': string;
  'offer.acceptedBody': string;
  'offer.declinedTitle': string;
  'offer.declinedBody': string;
  'offer.alreadyTakenTitle': string;
  'offer.expiredOrInvalidTitle': string;
  'offer.openPortalBtn': string;
  'offer.loadingText': string;

  // Instructor Students Modal & Proof
  'students.preferredLanguageLabel': string;
  'students.preferredLanguageHint': string;
  'proof.bilingualToggleLabel': string;

  // Multi-channel Messaging & Double-Opt-In (LH-M05)
  'messaging.studentCardTitle': string;
  'messaging.studentCardSubtitle': string;
  'messaging.whatsappLabel': string;
  'messaging.smsLabel': string;
  'messaging.webPushLabel': string;
  'messaging.emailLabel': string;
  'messaging.statusNone': string;
  'messaging.statusPending': string;
  'messaging.statusConfirmed': string;
  'messaging.statusOptedOut': string;
  'messaging.requestOptInBtn': string;
  'messaging.confirmOptInBtn': string;
  'messaging.optOutStopBtn': string;
  'messaging.noPhoneHint': string;
  'messaging.cascadeHeading': string;
  'messaging.cascadeHint': string;
  'messaging.fallbackMinutesLabel': string;
  'messaging.saveCascadeBtn': string;
  'messaging.cascadeSavedToast': string;
  'messaging.optInRequestedToast': string;
  'messaging.optInConfirmedToast': string;
  'messaging.optedOutToast': string;
  'messaging.optInConfirmTitle': string;
  'messaging.optInConfirmSuccess': string;
  'messaging.optInConfirmInvalid': string;
  'messaging.optInConfirmLoading': string;
  'messaging.delayBtnLabel': string;
  'messaging.delaySentToast': string;
  'messaging.standbyBroadcastBtn': string;
}

export type TranslationKey = keyof TranslationDictionary;
