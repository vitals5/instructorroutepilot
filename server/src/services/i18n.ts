import { getPool } from '../db.js';
import type { RideCategory, SupportedLanguage } from '../types.js';
import { formatWeekdayDateDe } from './dateUtils.js';

export interface QueryRunner {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }>;
}

export const SUPPORTED_LANGUAGES: readonly SupportedLanguage[] = [
  'de',
  'en',
  'tr',
  'ar',
  'ru',
  'uk',
] as const;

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

export function getLocaleTag(lang: SupportedLanguage): string {
  switch (lang) {
    case 'en':
      return 'en-GB';
    case 'tr':
      return 'tr-TR';
    case 'ar':
      return 'ar-SA';
    case 'ru':
      return 'ru-RU';
    case 'uk':
      return 'uk-UA';
    default:
      return 'de-DE';
  }
}

export async function loadUserPreferredLanguage(
  userId: string | null | undefined,
  db: QueryRunner = getPool(),
): Promise<SupportedLanguage> {
  if (!userId) return 'de';
  try {
    const res = await db.query(
      'SELECT preferred_language FROM users WHERE id = $1 LIMIT 1',
      [userId],
    );
    return normalizeSupportedLanguage(res.rows[0]?.preferred_language);
  } catch {
    return 'de';
  }
}

export const RIDE_CATEGORY_I18N: Record<
  RideCategory,
  Record<SupportedLanguage, string>
> = {
  regular: {
    de: 'Allgemeine Fahrstunde',
    en: 'Standard driving lesson',
    tr: 'Standart direksiyon dersi',
    ar: 'درس قيادة عادي',
    ru: 'Стандартное занятие по вождению',
    uk: 'Стандартне заняття з водіння',
  },
  overland: {
    de: 'Überlandfahrt',
    en: 'Country road special drive',
    tr: 'Şehirlerarası özel sürüş',
    ar: 'قيادة خاصة على الطرق الريفية',
    ru: 'Загородная поездка (спецкурс)',
    uk: 'Поїздка заміською дорогою (спецкурс)',
  },
  highway: {
    de: 'Autobahnfahrt',
    en: 'Motorway special drive',
    tr: 'Otoyol özel sürüşü',
    ar: 'قيادة خاصة على الطريق السريع',
    ru: 'Поездка по автобану (спецкурс)',
    uk: 'Поїздка автобаном (спецкурс)',
  },
  night: {
    de: 'Nacht-/Dunkelheitsfahrt',
    en: 'Night / twilight driving lesson',
    tr: 'Gece / karanlık sürüş dersi',
    ar: 'درس قيادة ليلية',
    ru: 'Ночное вождение (спецкурс)',
    uk: 'Нічне водіння (спецкурс)',
  },
  special_class: {
    de: 'Klassen-Sonderfahrt (BE/Zweirad)',
    en: 'Class-specific special drive',
    tr: 'Sınıfa özel sürüş dersi',
    ar: 'درس قيادة خاص بالفئة',
    ru: 'Спецвождение для категории',
    uk: 'Спецводіння для категорії',
  },
  practical_exam: {
    de: 'Praktische Prüfung',
    en: 'Practical driving test',
    tr: 'Uygulamalı direksiyon sınavı',
    ar: 'اختبار القيادة العملي',
    ru: 'Практический экзамен по вождению',
    uk: 'Практичний іспит з водіння',
  },
};

export function translateRideCategory(
  category: RideCategory | null | undefined,
  lang: SupportedLanguage = 'de',
): string {
  const safeCat: RideCategory =
    category && RIDE_CATEGORY_I18N[category] ? category : 'regular';
  return RIDE_CATEGORY_I18N[safeCat][lang] ?? RIDE_CATEGORY_I18N[safeCat].de;
}

export interface LessonTopicCatalogItem {
  key: string;
  translations: Record<SupportedLanguage, string>;
}

export const LESSON_TOPIC_CATALOG: readonly LessonTopicCatalogItem[] = [
  {
    key: 'topic.regular.basic_maneuvers',
    translations: {
      de: 'Grundfahraufgaben (Einparken / Umkehren)',
      en: 'Basic manoeuvres (parking / U-turn)',
      tr: 'Temel sürüş manevraları (park etme / U dönüşü)',
      ar: 'المهام الأساسية للقيادة (الركن / الالتفاف)',
      ru: 'Базовые манёвры (парковка / разворот)',
      uk: 'Базові маневри (паркування / розворот)',
    },
  },
  {
    key: 'topic.regular.turning_priority',
    translations: {
      de: 'Abbiegen & Vorfahrt',
      en: 'Turning & right of way',
      tr: 'Dönüşler ve geçiş üstünlüğü',
      ar: 'الانعطاف وأولوية المرور',
      ru: 'Повороты и преимущество проезда',
      uk: 'Повороти та перевага проїзду',
    },
  },
  {
    key: 'topic.regular.roundabout_lanes',
    translations: {
      de: 'Kreisverkehr & Einordnen',
      en: 'Roundabouts & lane positioning',
      tr: 'Dönel kavşak ve şerit seçimi',
      ar: 'الدوار واختيار المسار',
      ru: 'Круговое движение и перестроение',
      uk: 'Круговий рух і перестроювання',
    },
  },
  {
    key: 'topic.regular.exam_simulation',
    translations: {
      de: 'Prüfungsvorbereitung / Simulation',
      en: 'Test preparation / mock exam',
      tr: 'Sınav hazırlığı / simülasyon',
      ar: 'التحضير للاختبار / محاكاة الامتحان',
      ru: 'Подготовка к экзамену / симуляция',
      uk: 'Підготовка до іспиту / симуляція',
    },
  },
  {
    key: 'topic.overland.curves_speed',
    translations: {
      de: 'Überland – Kurventechnik & Geschwindigkeit',
      en: 'Country road – cornering technique & speed',
      tr: 'Şehirlerarası – viraj tekniği ve hız kontrolü',
      ar: 'طريق ريفي – تقنية المنعطفات والسرعة',
      ru: 'Загородная дорога – прохождение поворотов и скорость',
      uk: 'Заміська дорога – техніка поворотів та швидкість',
    },
  },
  {
    key: 'topic.overland.overtaking_country',
    translations: {
      de: 'Überland – Überholen & Landstraße',
      en: 'Country road – overtaking & rural highways',
      tr: 'Şehirlerarası – sollama ve taşra yolları',
      ar: 'طريق ريفي – التجاوز والطرق الريفية',
      ru: 'Загородная дорога – обгон и трасса',
      uk: 'Заміська дорога – обгін і сільські траси',
    },
  },
  {
    key: 'topic.overland.default',
    translations: {
      de: 'Überlandfahrt',
      en: 'Country road drive',
      tr: 'Şehirlerarası sürüş',
      ar: 'قيادة على الطريق الريفي',
      ru: 'Загородная поездка',
      uk: 'Заміська поїздка',
    },
  },
  {
    key: 'topic.highway.merging_lanes',
    translations: {
      de: 'Autobahn – Einfädeln, Richtgeschwindigkeit & Spurwechsel',
      en: 'Motorway – merging, recommended speed & lane changes',
      tr: 'Otoyol – katılım, tavsiye edilen hız ve şerit değiştirme',
      ar: 'الطريق السريع – الاندماج والسرعة الموصى بها وتغيير المسار',
      ru: 'Автобан – выезд, рекомендуемая скорость и смена полос',
      uk: 'Автобан – в’їзд, рекомендована швидкість і зміна смуг',
    },
  },
  {
    key: 'topic.highway.exits_construction',
    translations: {
      de: 'Autobahn – Abfahren & Baustellenbereich',
      en: 'Motorway – exits & roadworks zones',
      tr: 'Otoyol – çıkışlar ve yol çalışması bölgeleri',
      ar: 'الطريق السريع – المخارج ومناطق أعمال الطرق',
      ru: 'Автобан – съезды и зоны дорожных работ',
      uk: 'Автобан – з’їзди та зони дорожніх робіт',
    },
  },
  {
    key: 'topic.highway.default',
    translations: {
      de: 'Autobahnfahrt',
      en: 'Motorway drive',
      tr: 'Otoyol sürüşü',
      ar: 'قيادة على الطريق السريع',
      ru: 'Поездка по автобану',
      uk: 'Поїздка автобаном',
    },
  },
  {
    key: 'topic.night.high_beam_visibility',
    translations: {
      de: 'Dunkelheitsfahrt – Fernlicht, Blendung & Sichtfahrgebot',
      en: 'Night drive – high beam, glare & stopping within sight distance',
      tr: 'Gece sürüşü – uzun far, kamaşma ve görüş mesafesi kuralı',
      ar: 'القيادة الليلية – الضوء العالي والانبهار والقيادة ضمن مدى الرؤية',
      ru: 'Ночное вождение – дальний свет, ослепление и дистанция видимости',
      uk: 'Нічне водіння – дальнє світло, засліплення та дистанція видимості',
    },
  },
  {
    key: 'topic.night.rural_urban',
    translations: {
      de: 'Beleuchtungsfahrt – außerorts & innerorts',
      en: 'Twilight / night lighting – urban & out-of-town roads',
      tr: 'Aydınlatmalı sürüş – şehir içi ve şehir dışı yollar',
      ar: 'قيادة بالإنارة – داخل المدن وخارجها',
      ru: 'Вождение с освещением – в городе и за городом',
      uk: 'Водіння з освітленням – у місті та за містом',
    },
  },
  {
    key: 'topic.night.default',
    translations: {
      de: 'Beleuchtungs-/Nachtfahrt',
      en: 'Twilight / night drive',
      tr: 'Gece / aydınlatma sürüşü',
      ar: 'قيادة ليلية / بالإنارة',
      ru: 'Ночная поездка / с освещением',
      uk: 'Нічна поїздка / з освітленням',
    },
  },
  {
    key: 'topic.special.be_hitch_reverse',
    translations: {
      de: 'BE – Ankuppeln & Rückwärtsfahren um die Ecke',
      en: 'BE trailer – coupling & reversing around a corner',
      tr: 'BE römork – bağlama ve köşeden geri manevra',
      ar: 'فئة BE – توصيل المقطورة والرجوع للخلف حول المنعطف',
      ru: 'BE (прицеп) – сцепка и движение задним ходом за угол',
      uk: 'BE (причіп) – зчеплення та рух заднім ходом за ріг',
    },
  },
  {
    key: 'topic.special.be_default',
    translations: {
      de: 'BE – Anhänger-Sonderfahrt',
      en: 'BE trailer special drive',
      tr: 'BE römork özel sürüşü',
      ar: 'فئة BE – قيادة خاصة بالمقطورة',
      ru: 'BE – спецпоездка с прицепом',
      uk: 'BE – спецпоїздка з причепом',
    },
  },
  {
    key: 'topic.special.moto_basics',
    translations: {
      de: 'Klasse A – Grundfahraufgaben, Ausweichen & Bremsen',
      en: 'Class A motorcycle – basic manoeuvres, swerving & braking',
      tr: 'A sınıfı motosiklet – temel manevralar, kaçınma ve frenleme',
      ar: 'الفئة A دراجة نارية – المهام الأساسية والتفادي والفرملة',
      ru: 'Категория A (мотоцикл) – базовые упражнения, объезд и торможение',
      uk: 'Категорія A (мотоцикл) – базові вправи, об’їзд і гальмування',
    },
  },
  {
    key: 'topic.special.moto_default',
    translations: {
      de: 'Zweirad-Sonderfahrt',
      en: 'Motorcycle special drive',
      tr: 'Motosiklet özel sürüşü',
      ar: 'قيادة خاصة بالدراجة النارية',
      ru: 'Спецпоездка на мотоцикле',
      uk: 'Спецпоїздка на мотоциклі',
    },
  },
  {
    key: 'topic.special.default',
    translations: {
      de: 'Klassen-Sonderfahrt',
      en: 'Class-specific special drive',
      tr: 'Sınıfa özel sürüş',
      ar: 'قيادة خاصة بالفئة',
      ru: 'Спецпоездка по категории',
      uk: 'Спецпоїздка за категорією',
    },
  },
  {
    key: 'topic.exam.practical',
    translations: {
      de: 'Praktische Prüfung (TÜV/DEKRA)',
      en: 'Practical driving test (TÜV/DEKRA)',
      tr: 'Uygulamalı sınav (TÜV/DEKRA)',
      ar: 'اختبار القيادة العملي (TÜV/DEKRA)',
      ru: 'Практический экзамен (TÜV/DEKRA)',
      uk: 'Практичний іспит (TÜV/DEKRA)',
    },
  },
  {
    key: 'topic.exam.with_transfer',
    translations: {
      de: 'Prüfungsfahrt inkl. An- & Abfahrt',
      en: 'Driving test incl. transfer',
      tr: 'Sınav sürüşü (gidiş-dönüş dahil)',
      ar: 'رحلة الاختبار شاملة الذهاب والعودة',
      ru: 'Экзаменационная поездка с дорогой туда и обратно',
      uk: 'Екзаменаційна поїздка з дорогою туди й назад',
    },
  },
] as const;

const KEY_TO_TOPIC_ITEM = new Map<string, LessonTopicCatalogItem>(
  LESSON_TOPIC_CATALOG.map((item) => [item.key, item]),
);
const TEXT_TO_KEY = new Map<string, string>();
for (const item of LESSON_TOPIC_CATALOG) {
  for (const val of Object.values(item.translations)) {
    TEXT_TO_KEY.set(val.trim().toLowerCase(), item.key);
  }
}

export function resolveLessonTopicI18nKey(
  topicText?: string | null,
  explicitKey?: string | null,
): string | null {
  if (explicitKey && KEY_TO_TOPIC_ITEM.has(explicitKey.trim())) {
    return explicitKey.trim();
  }
  const clean = topicText?.trim();
  if (!clean) return null;
  return TEXT_TO_KEY.get(clean.toLowerCase()) ?? null;
}

export function translateLessonTopic(
  topicText: string | null | undefined,
  lang: SupportedLanguage = 'de',
  explicitKey?: string | null,
): string | null {
  const clean = topicText?.trim();
  const resolvedDirect = resolveLessonTopicI18nKey(clean, explicitKey);
  if (resolvedDirect) {
    return KEY_TO_TOPIC_ITEM.get(resolvedDirect)?.translations[lang] ?? clean ?? null;
  }
  if (!clean) return null;
  if (clean.includes(' · ')) {
    const parts = clean.split(' · ').map((part) => {
      const partKey = TEXT_TO_KEY.get(part.trim().toLowerCase());
      return partKey
        ? (KEY_TO_TOPIC_ITEM.get(partKey)?.translations[lang] ?? part.trim())
        : part.trim();
    });
    return parts.join(' · ');
  }
  return clean;
}

export function formatWeekdayDateLocalized(
  dateIso: string,
  lang: SupportedLanguage = 'de',
): string {
  if (lang === 'de') {
    return formatWeekdayDateDe(dateIso);
  }
  const clean = dateIso.trim().slice(0, 10);
  const dt = new Date(`${clean}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return formatWeekdayDateDe(dateIso);
  try {
    return new Intl.DateTimeFormat(getLocaleTag(lang), {
      timeZone: 'UTC',
      weekday: 'long',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(dt);
  } catch {
    return formatWeekdayDateDe(dateIso);
  }
}

export interface EmailLocaleBundle {
  icsSummaryPrefix: string;
  icsCalendarName: string;
  icsValarmDesc: string;
  icsLocationFallback: string;
  icsStudent: string;
  icsInstructor: string;
  icsCategory: string;
  icsTopic: string;
  icsVehicle: string;
  icsDuration: string;
  icsOneWay: string;
  icsPickupShort: string;
  icsEndShort: string;
  icsPickup: string;
  icsDropoff: string;
  icsBuddy: string;
  minUnit: string;
  hoursClockSuffix: string;
  greeting: (name: string) => string;
  dateLabel: string;
  timeLabel: string;
  instructorLabel: string;
  subInstructorLabel: string;
  categoryLabel: string;
  topicLabel: string;
  vehicleLabel: string;
  pickupLabel: string;
  dropoffLabel: string;
  mapsLabel: string;
  openPortalButton: string;
  unsubscribeTitle: string;
  unsubscribeAction: string;
  icsAttachedHint: string;
  createdSubject: (dateLabel: string, start: string) => string;
  createdHeading: string;
  createdIntro: (inst: string) => string;
  rem24Subject: (dateLabel: string, start: string) => string;
  rem24Heading: string;
  rem24Intro: (inst: string) => string;
  rem2Subject: (start: string) => string;
  rem2Heading: string;
  rem2Intro: (inst: string) => string;
  remDefSubject: (dateLabel: string, start: string) => string;
  remDefHeading: string;
  remDefIntro: (inst: string) => string;
  cancelledSubject: (dateLabel: string, start: string) => string;
  cancelledHeading: string;
  cancelledIntro: (inst: string, dateLabel: string) => string;
  reassignedSubject: (dateLabel: string, start: string, newInst: string) => string;
  reassignedHeading: string;
  reassignedIntro: (newInst: string, origInst: string) => string;
  shortNoticeSubject: (dateLabel: string, start: string, end: string) => string;
  shortNoticeHeading: string;
  shortNoticeIntro: string;
  shortNoticeCta: string;
  slotSwapSubject: (dateLabel: string, start: string, end: string) => string;
  slotSwapHeading: string;
  slotSwapIntro: string;
  slotSwapCta: string;
  inviteSubject: (schoolName: string) => string;
  inviteHeading: (schoolName: string) => string;
  inviteIntro: (inst: string, schoolName: string) => string;
  inviteCta: string;
  pushRemTitle: string;
  pushRem24h: (dateLabel: string, start: string) => string;
  pushRem2h: (start: string) => string;
}

export const EMAIL_LOCALE_BUNDLES: Record<SupportedLanguage, EmailLocaleBundle> = {
  de: {
    icsSummaryPrefix: 'Fahrstunde',
    icsCalendarName: 'Fahrschulen RoutePilot Fahrstunde',
    icsValarmDesc: 'Erinnerung: Fahrstunde in 60 Minuten',
    icsLocationFallback: 'Treffpunkt laut Fahrschule',
    icsStudent: 'Schüler',
    icsInstructor: 'Fahrlehrer',
    icsCategory: 'Ausbildungsart',
    icsTopic: 'Thema',
    icsVehicle: 'Fahrzeug',
    icsDuration: 'Dauer',
    icsOneWay: 'Abholung',
    icsPickupShort: 'Abholung',
    icsEndShort: 'Ende',
    icsPickup: 'Abholort',
    icsDropoff: 'Absetzort',
    icsBuddy: 'Fahrgemeinschaft: Direkte Übergabe mit',
    minUnit: 'Min.',
    hoursClockSuffix: 'Uhr',
    greeting: (name) => `Hallo ${name},`,
    dateLabel: 'Datum',
    timeLabel: 'Uhrzeit',
    instructorLabel: 'Fahrlehrer',
    subInstructorLabel: 'Vertretungsfahrlehrer',
    categoryLabel: 'Ausbildungsart',
    topicLabel: 'Thema',
    vehicleLabel: 'Fahrzeug',
    pickupLabel: 'Abholort',
    dropoffLabel: 'Absetzort',
    mapsLabel: 'Route zum Abholort (Maps)',
    openPortalButton: 'Im Schüler-Portal ansehen',
    unsubscribeTitle: 'Du möchtest keine automatischen Termin-E-Mails mehr erhalten?',
    unsubscribeAction: 'Terminerinnerungen mit 1 Klick abbestellen',
    icsAttachedHint:
      'Im Anhang findest du die passende Kalenderdatei (.ics), mit der du den Termin direkt in deinen Kalender (Apple, Google, Outlook) übernehmen kannst.',
    createdSubject: (d, s) => `Neue Fahrstunde geplant: ${d} um ${s} Uhr`,
    createdHeading: 'Neue Fahrstunde eingetragen',
    createdIntro: (inst) => `dein Fahrlehrer ${inst} hat eine neue Fahrstunde für dich eingetragen:`,
    rem24Subject: (d, s) => `Erinnerung (in 24 Std.): Fahrstunde am ${d} um ${s} Uhr`,
    rem24Heading: 'Erinnerung: Fahrstunde in 24 Stunden',
    rem24Intro: (inst) => `deine nächste Fahrstunde bei ${inst} steht bevor:`,
    rem2Subject: (s) => `Kurz-Erinnerung (in ca. 2 Std.): Fahrstunde heute um ${s} Uhr`,
    rem2Heading: 'Kurz-Erinnerung: Fahrstunde in 2 Stunden',
    rem2Intro: () => 'deine Fahrstunde startet in rund 2 Stunden — bitte prüfe rechtzeitig deinen Treffpunkt:',
    remDefSubject: (d, s) => `Terminerinnerung: Fahrstunde am ${d} um ${s} Uhr`,
    remDefHeading: 'Erinnerung an deine Fahrstunde',
    remDefIntro: () => 'hier ist eine Erinnerung an deine bevorstehende Fahrstunde:',
    cancelledSubject: (d, s) => `Fahrstunde abgesagt: ${d} um ${s} Uhr`,
    cancelledHeading: 'Fahrstunde abgesagt',
    cancelledIntro: (inst, d) => `dein Fahrlehrer ${inst} hat deine Fahrstunde am ${d} abgesagt.`,
    reassignedSubject: (d, s, n) => `Vertretung für deine Fahrstunde: ${d}, ${s} Uhr · mit ${n}`,
    reassignedHeading: 'Vertretungs-Info für deine Fahrstunde',
    reassignedIntro: (n, o) => `deine Fahrstunde findet zur geplanten Uhrzeit statt — als Vertretung übernimmt ${n} (statt ${o}):`,
    shortNoticeSubject: (d, s, e) => `Spontane Fahrstunde frei: ${d}, ${s}–${e} Uhr`,
    shortNoticeHeading: 'Freier Fahrstundentermin verfügbar',
    shortNoticeIntro: 'kurzfristig ist eine Fahrstunde frei geworden. Wer zuerst zusagt, erhält den Termin:',
    shortNoticeCta: 'Termin jetzt verbindlich übernehmen',
    slotSwapSubject: (d, s, e) => `Spontaner Termin frei: ${d}, ${s}–${e} Uhr`,
    slotSwapHeading: 'Freigewordener Fahrstundentermin',
    slotSwapIntro: 'ein Termin ist kurzfristig frei geworden und passt zu deinem Profil:',
    slotSwapCta: 'Termin prüfen & übernehmen',
    inviteSubject: (s) => `Einladung zum Schüler-Portal · ${s}`,
    inviteHeading: (s) => `Willkommen bei ${s}`,
    inviteIntro: (i, s) => `${i} lädt dich ein, dein persönliches Schüler-Portal bei ${s} zu aktivieren.`,
    inviteCta: 'Jetzt Zugang aktivieren',
    pushRemTitle: 'Erinnerung: Fahrstunde',
    pushRem24h: (d, s) => `Deine Fahrstunde ist morgen (${d}) um ${s} Uhr.`,
    pushRem2h: (s) => `In rund 2 Std. (${s} Uhr) beginnt deine Fahrstunde.`,
  },
  en: {
    icsSummaryPrefix: 'Driving lesson',
    icsCalendarName: 'Fahrschulen RoutePilot Lesson',
    icsValarmDesc: 'Reminder: Driving lesson in 60 minutes',
    icsLocationFallback: 'Meeting point per driving school',
    icsStudent: 'Student',
    icsInstructor: 'Instructor',
    icsCategory: 'Lesson type',
    icsTopic: 'Topic',
    icsVehicle: 'Vehicle',
    icsDuration: 'Duration',
    icsOneWay: 'Pickup',
    icsPickupShort: 'Pickup',
    icsEndShort: 'End',
    icsPickup: 'Pickup location',
    icsDropoff: 'Drop-off location',
    icsBuddy: 'Ride-Buddy handover with',
    minUnit: 'min',
    hoursClockSuffix: '',
    greeting: (name) => `Hello ${name},`,
    dateLabel: 'Date',
    timeLabel: 'Time',
    instructorLabel: 'Instructor',
    subInstructorLabel: 'Substitute instructor',
    categoryLabel: 'Lesson type',
    topicLabel: 'Topic',
    vehicleLabel: 'Vehicle',
    pickupLabel: 'Pickup',
    dropoffLabel: 'Drop-off',
    mapsLabel: 'Route to pickup (Google Maps)',
    openPortalButton: 'Open Student Portal',
    unsubscribeTitle: 'Do you no longer want to receive automated lesson emails?',
    unsubscribeAction: 'Unsubscribe with 1 click',
    icsAttachedHint:
      'Please find the attached .ics calendar file to add this lesson to Apple, Google or Outlook Calendar.',
    createdSubject: (d, s) => `New driving lesson scheduled: ${d} at ${s}`,
    createdHeading: 'New driving lesson scheduled',
    createdIntro: (inst) => `your instructor ${inst} scheduled a new driving lesson for you:`,
    rem24Subject: (d, s) => `Reminder (in 24h): Driving lesson on ${d} at ${s}`,
    rem24Heading: 'Reminder: Driving lesson in 24 hours',
    rem24Intro: (inst) => `your upcoming driving lesson with ${inst} is approaching:`,
    rem2Subject: (s) => `Short reminder (in ~2h): Driving lesson today at ${s}`,
    rem2Heading: 'Short reminder: Driving lesson in 2 hours',
    rem2Intro: () => 'your driving lesson starts in about 2 hours — please check your meeting point:',
    remDefSubject: (d, s) => `Lesson reminder: Driving lesson on ${d} at ${s}`,
    remDefHeading: 'Reminder for your driving lesson',
    remDefIntro: () => 'here is a reminder for your upcoming driving lesson:',
    cancelledSubject: (d, s) => `Driving lesson cancelled: ${d} at ${s}`,
    cancelledHeading: 'Driving lesson cancelled',
    cancelledIntro: (inst, d) => `your instructor ${inst} cancelled your driving lesson on ${d}.`,
    reassignedSubject: (d, s, n) => `Substitute instructor for your lesson: ${d}, ${s} · with ${n}`,
    reassignedHeading: 'Substitute instructor info',
    reassignedIntro: (n, o) => `your lesson takes place as planned — ${n} will cover as substitute (instead of ${o}):`,
    shortNoticeSubject: (d, s, e) => `Spontaneous lesson available: ${d}, ${s}–${e}`,
    shortNoticeHeading: 'Open driving lesson slot available',
    shortNoticeIntro: 'a lesson slot just became available on short notice (first come, first served):',
    shortNoticeCta: 'Book this lesson now',
    slotSwapSubject: (d, s, e) => `Open slot available: ${d}, ${s}–${e}`,
    slotSwapHeading: 'Available driving lesson slot',
    slotSwapIntro: 'a lesson just opened up and matches your training profile:',
    slotSwapCta: 'Review & claim slot',
    inviteSubject: (s) => `Invitation to Student Portal · ${s}`,
    inviteHeading: (s) => `Welcome to ${s}`,
    inviteIntro: (i, s) => `${i} invites you to activate your personal Student Portal at ${s}.`,
    inviteCta: 'Activate access now',
    pushRemTitle: 'Reminder: Driving lesson',
    pushRem24h: (d, s) => `Your driving lesson is coming up (${d}) at ${s}.`,
    pushRem2h: (s) => `Your driving lesson starts in about 2 hours (${s}).`,
  },
  tr: {
    icsSummaryPrefix: 'Direksiyon dersi',
    icsCalendarName: 'Fahrschulen RoutePilot Dersi',
    icsValarmDesc: 'Hatırlatma: 60 dakika içinde direksiyon dersi',
    icsLocationFallback: 'Sürücü kursu buluşma noktası',
    icsStudent: 'Öğrenci',
    icsInstructor: 'Eğitmen',
    icsCategory: 'Ders türü',
    icsTopic: 'Konu',
    icsVehicle: 'Araç',
    icsDuration: 'Süre',
    icsOneWay: 'Alış',
    icsPickupShort: 'Alış',
    icsEndShort: 'Bitiş',
    icsPickup: 'Alış noktası',
    icsDropoff: 'Bırakış noktası',
    icsBuddy: 'Ride-Buddy araç devri',
    minUnit: 'dk.',
    hoursClockSuffix: '',
    greeting: (name) => `Merhaba ${name},`,
    dateLabel: 'Tarih',
    timeLabel: 'Saat',
    instructorLabel: 'Eğitmen',
    subInstructorLabel: 'Yedek eğitmen',
    categoryLabel: 'Ders türü',
    topicLabel: 'Konu',
    vehicleLabel: 'Araç',
    pickupLabel: 'Alış noktası',
    dropoffLabel: 'Bırakış noktası',
    mapsLabel: 'Alış noktasına rota (Maps)',
    openPortalButton: 'Öğrenci Portalını Aç',
    unsubscribeTitle: 'Otomatik ders e-postalarını almak istemiyor musunuz?',
    unsubscribeAction: 'Tek tıkla abonelikten çık',
    icsAttachedHint:
      'Bu dersi Apple, Google veya Outlook takviminize eklemek için ekteki .ics takvim dosyasını kullanabilirsiniz.',
    createdSubject: (d, s) => `Yeni direksiyon dersi planlandı: ${d} saat ${s}`,
    createdHeading: 'Yeni direksiyon dersi eklendi',
    createdIntro: (inst) => `eğitmeniniz ${inst} sizin için yeni bir direksiyon dersi planladı:`,
    rem24Subject: (d, s) => `Hatırlatma (24 saat kaldı): ${d} saat ${s} direksiyon dersi`,
    rem24Heading: 'Hatırlatma: 24 saat sonra direksiyon dersi',
    rem24Intro: (inst) => `${inst} ile bir sonraki direksiyon dersiniz yaklaşıyor:`,
    rem2Subject: (s) => `Kısa hatırlatma (~2 saat kaldı): Bugün saat ${s} direksiyon dersi`,
    rem2Heading: 'Kısa hatırlatma: 2 saat sonra direksiyon dersi',
    rem2Intro: () => 'direksiyon dersiniz yaklaşık 2 saat içinde başlıyor — lütfen buluşma noktasını kontrol edin:',
    remDefSubject: (d, s) => `Ders hatırlatması: ${d} saat ${s}`,
    remDefHeading: 'Direksiyon dersi hatırlatması',
    remDefIntro: () => 'yaklaşan direksiyon dersiniz için hatırlatma:',
    cancelledSubject: (d, s) => `Direksiyon dersi iptal edildi: ${d} saat ${s}`,
    cancelledHeading: 'Direksiyon dersi iptal edildi',
    cancelledIntro: (inst, d) => `eğitmeniniz ${inst}, ${d} tarihindeki dersinizi iptal etti.`,
    reassignedSubject: (d, s, n) => `Dersiniz için yedek eğitmen: ${d}, ${s} · ${n}`,
    reassignedHeading: 'Yedek eğitmen bilgisi',
    reassignedIntro: (n, o) => `dersiniz planlandığı saatte yapılacak — ${o} yerine ${n} eğitmenliği üstlenecek:`,
    shortNoticeSubject: (d, s, e) => `Boş direksiyon dersi fırsatı: ${d}, ${s}–${e}`,
    shortNoticeHeading: 'Uygun direksiyon dersi saati',
    shortNoticeIntro: 'kısa süre önce bir ders saati boşaldı. İlk onaylayan öğrenci dersi alır:',
    shortNoticeCta: 'Dersi hemen kesinleştir',
    slotSwapSubject: (d, s, e) => `Boşalan ders saati: ${d}, ${s}–${e}`,
    slotSwapHeading: 'Boşalan direksiyon dersi',
    slotSwapIntro: 'profilinize uygun bir ders saati boşaldı:',
    slotSwapCta: 'Saati incele ve devral',
    inviteSubject: (s) => `Öğrenci Portalı Daveti · ${s}`,
    inviteHeading: (s) => `${s} kursuna hoş geldiniz`,
    inviteIntro: (i, s) => `${i} sizi ${s} öğrenci portalınızı etkinleştirmeye davet ediyor.`,
    inviteCta: 'Erişimi şimdi etkinleştir',
    pushRemTitle: 'Hatırlatma: Direksiyon dersi',
    pushRem24h: (d, s) => `Direksiyon dersiniz yaklaşıyor: ${d} saat ${s}.`,
    pushRem2h: (s) => `Direksiyon dersiniz yaklaşık 2 saat sonra (${s}) başlıyor.`,
  },
  ar: {
    icsSummaryPrefix: 'درس قيادة',
    icsCalendarName: 'درس Fahrschulen RoutePilot',
    icsValarmDesc: 'تذكير: درس القيادة خلال 60 دقيقة',
    icsLocationFallback: 'نقطة الالتقاء حسب مدرسة القيادة',
    icsStudent: 'المتدرب',
    icsInstructor: 'المدرب',
    icsCategory: 'نوع الدرس',
    icsTopic: 'الموضوع',
    icsVehicle: 'المركبة',
    icsDuration: 'المدة',
    icsOneWay: 'الاستلام',
    icsPickupShort: 'الاستلام',
    icsEndShort: 'النهاية',
    icsPickup: 'مكان الاستلام',
    icsDropoff: 'مكان الإنزال',
    icsBuddy: 'تسليم مباشر مع زميل القيادة',
    minUnit: 'دقيقة',
    hoursClockSuffix: '',
    greeting: (name) => `مرحباً ${name}،`,
    dateLabel: 'التاريخ',
    timeLabel: 'الوقت',
    instructorLabel: 'المدرب',
    subInstructorLabel: 'المدرب البديل',
    categoryLabel: 'نوع الدرس',
    topicLabel: 'الموضوع',
    vehicleLabel: 'المركبة',
    pickupLabel: 'مكان الاستلام',
    dropoffLabel: 'مكان الإنزال',
    mapsLabel: 'المسار إلى نقطة الاستلام (Maps)',
    openPortalButton: 'فتح بوابة المتدرب',
    unsubscribeTitle: 'هل لم تعد ترغب في استلام رسائل المواعيد التلقائية؟',
    unsubscribeAction: 'إلغاء الاشتراك بنقرة واحدة',
    icsAttachedHint:
      'تجد في المرفقات ملف التقويم (.ics) لإضافة الموعد مباشرة إلى تقويم Apple أو Google أو Outlook.',
    createdSubject: (d, s) => `تم تحديد درس قيادة جديد: ${d} الساعة ${s}`,
    createdHeading: 'تم تسجيل درس قيادة جديد',
    createdIntro: (inst) => `قام مدربك ${inst} بتحديد درس قيادة جديد لك:`,
    rem24Subject: (d, s) => `تذكير (خلال 24 ساعة): درس قيادة في ${d} الساعة ${s}`,
    rem24Heading: 'تذكير: درس القيادة خلال 24 ساعة',
    rem24Intro: (inst) => `اقترب موعد درس القيادة القادم مع ${inst}:`,
    rem2Subject: (s) => `تذكير سريع (خلال ساعتين): درس قيادة اليوم الساعة ${s}`,
    rem2Heading: 'تذكير سريع: درس القيادة خلال ساعتين',
    rem2Intro: () => 'يبدأ درس القيادة خلال ساعتين تقريباً — يرجى التأكد من نقطة الالتقاء:',
    remDefSubject: (d, s) => `تذكير بالموعد: درس قيادة في ${d} الساعة ${s}`,
    remDefHeading: 'تذكير بدرس القيادة',
    remDefIntro: () => 'هذا تذكير بموعد درس القيادة القادم:',
    cancelledSubject: (d, s) => `تم إلغاء درس القيادة: ${d} الساعة ${s}`,
    cancelledHeading: 'تم إلغاء درس القيادة',
    cancelledIntro: (inst, d) => `قام مدربك ${inst} بإلغاء درس القيادة في ${d}.`,
    reassignedSubject: (d, s, n) => `مدرب بديل لدرس القيادة: ${d}، ${s} · مع ${n}`,
    reassignedHeading: 'معلومات المدرب البديل لدرسك',
    reassignedIntro: (n, o) => `سيُعقد درسك في موعده المخطط — وسيتولى ${n} التدريب كبديل عن ${o}:`,
    shortNoticeSubject: (d, s, e) => `موعد قيادة متاح بشكل فوري: ${d}، ${s}–${e}`,
    shortNoticeHeading: 'موعد درس قيادة متاح الآن',
    shortNoticeIntro: 'أصبح هناك موعد متاح بشكل مفاجئ. أول من يؤكد يحصل على الموعد:',
    shortNoticeCta: 'احجز الموعد الآن',
    slotSwapSubject: (d, s, e) => `موعد متاح بشكل مفاجئ: ${d}، ${s}–${e}`,
    slotSwapHeading: 'موعد درس قيادة أصبح متاحاً',
    slotSwapIntro: 'أصبح هناك موعد شاغر يتوافق مع ملف تدريبك:',
    slotSwapCta: 'مراجعة الموعد وحجزه',
    inviteSubject: (s) => `دعوة إلى بوابة المتدرب · ${s}`,
    inviteHeading: (s) => `مرحباً بك في ${s}`,
    inviteIntro: (i, s) => `يدعوك ${i} لتفعيل حسابك الشخصي في بوابة المتدرب لدى ${s}.`,
    inviteCta: 'تفعيل الحساب الآن',
    pushRemTitle: 'تذكير: درس القيادة',
    pushRem24h: (d, s) => `درس القيادة الخاص بك في ${d} الساعة ${s}.`,
    pushRem2h: (s) => `يبدأ درس القيادة خلال ساعتين تقريباً (${s}).`,
  },
  ru: {
    icsSummaryPrefix: 'Урок вождения',
    icsCalendarName: 'Урок Fahrschulen RoutePilot',
    icsValarmDesc: 'Напоминание: урок вождения через 60 минут',
    icsLocationFallback: 'Место встречи по согласованию с автошколой',
    icsStudent: 'Ученик',
    icsInstructor: 'Инструктор',
    icsCategory: 'Тип занятия',
    icsTopic: 'Тема',
    icsVehicle: 'Автомобиль',
    icsDuration: 'Длительность',
    icsOneWay: 'Посадка',
    icsPickupShort: 'Посадка',
    icsEndShort: 'Высадка',
    icsPickup: 'Место посадки',
    icsDropoff: 'Место высадки',
    icsBuddy: 'Прямая передача автомобиля с',
    minUnit: 'мин.',
    hoursClockSuffix: '',
    greeting: (name) => `Здравствуйте, ${name}!`,
    dateLabel: 'Дата',
    timeLabel: 'Время',
    instructorLabel: 'Инструктор',
    subInstructorLabel: 'Заменяющий инструктор',
    categoryLabel: 'Тип занятия',
    topicLabel: 'Тема',
    vehicleLabel: 'Автомобиль',
    pickupLabel: 'Место посадки',
    dropoffLabel: 'Место высадки',
    mapsLabel: 'Маршрут к месту посадки (Maps)',
    openPortalButton: 'Открыть портал ученика',
    unsubscribeTitle: 'Больше не хотите получать автоматические письма о занятиях?',
    unsubscribeAction: 'Отписаться в 1 клик',
    icsAttachedHint:
      'Во вложении находится файл календаря (.ics) для добавления занятия в Apple, Google или Outlook.',
    createdSubject: (d, s) => `Запланирован новый урок вождения: ${d} в ${s}`,
    createdHeading: 'Добавлен новый урок вождения',
    createdIntro: (inst) => `ваш инструктор ${inst} запланировал для вас новое занятие:`,
    rem24Subject: (d, s) => `Напоминание (через 24 ч): урок вождения ${d} в ${s}`,
    rem24Heading: 'Напоминание: урок вождения через 24 часа',
    rem24Intro: (inst) => `приближается ваш следующий урок вождения с ${inst}:`,
    rem2Subject: (s) => `Краткое напоминание (через ~2 ч): урок сегодня в ${s}`,
    rem2Heading: 'Краткое напоминание: урок через 2 часа',
    rem2Intro: () => 'ваш урок вождения начнётся примерно через 2 часа — проверьте место встречи:',
    remDefSubject: (d, s) => `Напоминание об уроке: ${d} в ${s}`,
    remDefHeading: 'Напоминание об уроке вождения',
    remDefIntro: () => 'напоминаем о вашем предстоящем занятии по вождению:',
    cancelledSubject: (d, s) => `Урок вождения отменён: ${d} в ${s}`,
    cancelledHeading: 'Урок вождения отменён',
    cancelledIntro: (inst, d) => `ваш инструктор ${inst} отменил занятие на ${d}.`,
    reassignedSubject: (d, s, n) => `Замена инструктора на занятие: ${d}, ${s} · с ${n}`,
    reassignedHeading: 'Информация о замене инструктора',
    reassignedIntro: (n, o) => `занятие состоится по расписанию — замену проведёт ${n} (вместо ${o}):`,
    shortNoticeSubject: (d, s, e) => `Освободилось окно для урока: ${d}, ${s}–${e}`,
    shortNoticeHeading: 'Свободный слот на вождение',
    shortNoticeIntro: 'срочно освободилось время для занятия. Кто подтвердит первым, получит урок:',
    shortNoticeCta: 'Забронировать сейчас',
    slotSwapSubject: (d, s, e) => `Освободившееся время: ${d}, ${s}–${e}`,
    slotSwapHeading: 'Доступное занятие по вождению',
    slotSwapIntro: 'освободилось занятие, подходящее к вашему профилю:',
    slotSwapCta: 'Проверить и занять время',
    inviteSubject: (s) => `Приглашение в портал ученика · ${s}`,
    inviteHeading: (s) => `Добро пожаловать в ${s}`,
    inviteIntro: (i, s) => `${i} приглашает вас активировать личный портал ученика в автошколе ${s}.`,
    inviteCta: 'Активировать доступ',
    pushRemTitle: 'Напоминание: урок вождения',
    pushRem24h: (d, s) => `Ваш урок вождения состоится ${d} в ${s}.`,
    pushRem2h: (s) => `Ваш урок вождения начнётся примерно через 2 часа (${s}).`,
  },
  uk: {
    icsSummaryPrefix: 'Урок водіння',
    icsCalendarName: 'Урок Fahrschulen RoutePilot',
    icsValarmDesc: 'Нагадування: урок водіння за 60 хвилин',
    icsLocationFallback: 'Місце зустрічі за домовленістю з автошколою',
    icsStudent: 'Учень',
    icsInstructor: 'Інструктор',
    icsCategory: 'Тип заняття',
    icsTopic: 'Тема',
    icsVehicle: 'Автомобіль',
    icsDuration: 'Тривалість',
    icsOneWay: 'Посадка',
    icsPickupShort: 'Посадка',
    icsEndShort: 'Висадка',
    icsPickup: 'Місце посадки',
    icsDropoff: 'Місце висадки',
    icsBuddy: 'Пряма передача автомобіля з',
    minUnit: 'хв.',
    hoursClockSuffix: '',
    greeting: (name) => `Вітаємо, ${name}!`,
    dateLabel: 'Дата',
    timeLabel: 'Час',
    instructorLabel: 'Інструктор',
    subInstructorLabel: 'Інструктор на заміну',
    categoryLabel: 'Тип заняття',
    topicLabel: 'Тема',
    vehicleLabel: 'Автомобіль',
    pickupLabel: 'Місце посадки',
    dropoffLabel: 'Місце висадки',
    mapsLabel: 'Маршрут до місця посадки (Maps)',
    openPortalButton: 'Відкрити портал учня',
    unsubscribeTitle: 'Більше не бажаєте отримувати автоматичні листи про заняття?',
    unsubscribeAction: 'Відписатися в 1 клік',
    icsAttachedHint:
      'У вкладенні є файл календаря (.ics), щоб додати заняття до Apple, Google або Outlook.',
    createdSubject: (d, s) => `Заплановано новий урок водіння: ${d} о ${s}`,
    createdHeading: 'Додано новий урок водіння',
    createdIntro: (inst) => `ваш інструктор ${inst} запланував для вас нове заняття:`,
    rem24Subject: (d, s) => `Нагадування (за 24 год): урок водіння ${d} о ${s}`,
    rem24Heading: 'Нагадування: урок водіння за 24 години',
    rem24Intro: (inst) => `наближається ваш наступний урок водіння з ${inst}:`,
    rem2Subject: (s) => `Коротке нагадування (за ~2 год): урок сьогодні о ${s}`,
    rem2Heading: 'Коротке нагадування: урок за 2 години',
    rem2Intro: () => 'ваш урок водіння розпочнеться приблизно за 2 години — перевірте місце зустрічі:',
    remDefSubject: (d, s) => `Нагадування про урок: ${d} о ${s}`,
    remDefHeading: 'Нагадування про урок водіння',
    remDefIntro: () => 'нагадуємо про ваше найближче заняття з водіння:',
    cancelledSubject: (d, s) => `Урок водіння скасовано: ${d} о ${s}`,
    cancelledHeading: 'Урок водіння скасовано',
    cancelledIntro: (inst, d) => `ваш інструктор ${inst} скасував заняття на ${d}.`,
    reassignedSubject: (d, s, n) => `Заміна інструктора на заняття: ${d}, ${s} · з ${n}`,
    reassignedHeading: 'Інформація про заміну інструктора',
    reassignedIntro: (n, o) => `заняття відбудеться за розкладом — заміну проведе ${n} (замість ${o}):`,
    shortNoticeSubject: (d, s, e) => `Звільнилося вікно для уроку: ${d}, ${s}–${e}`,
    shortNoticeHeading: 'Вільний слот на водіння',
    shortNoticeIntro: 'терміново звільнився час для заняття. Хто підтвердить першим, отримає урок:',
    shortNoticeCta: 'Забронювати зараз',
    slotSwapSubject: (d, s, e) => `Звільнений час: ${d}, ${s}–${e}`,
    slotSwapHeading: 'Доступне заняття з водіння',
    slotSwapIntro: 'звільнилося заняття, яке підходить до вашого профілю:',
    slotSwapCta: 'Перевірити та зайняти час',
    inviteSubject: (s) => `Запрошення до порталу учня · ${s}`,
    inviteHeading: (s) => `Ласкаво просимо до ${s}`,
    inviteIntro: (i, s) => `${i} запрошує вас активувати особистий портал учня в автошколі ${s}.`,
    inviteCta: 'Активувати доступ',
    pushRemTitle: 'Нагадування: урок водіння',
    pushRem24h: (d, s) => `Ваш урок водіння відбудеться ${d} о ${s}.`,
    pushRem2h: (s) => `Ваш урок водіння розпочнеться приблизно за 2 години (${s}).`,
  },
};

export function getEmailBundle(lang?: SupportedLanguage | null): EmailLocaleBundle {
  return EMAIL_LOCALE_BUNDLES[normalizeSupportedLanguage(lang)] ?? EMAIL_LOCALE_BUNDLES.de;
}
