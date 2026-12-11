import type { RideCategory, SupportedLanguage } from '../types/api';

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
  const cleanExplicit = typeof explicitKey === 'string' ? explicitKey.trim() : '';
  if (cleanExplicit && KEY_TO_TOPIC_ITEM.has(cleanExplicit)) {
    return cleanExplicit;
  }
  const cleanTopic = typeof topicText === 'string' ? topicText.trim().toLowerCase() : '';
  if (!cleanTopic) return null;
  return TEXT_TO_KEY.get(cleanTopic) ?? null;
}

export function translateLessonTopic(
  topicText: string | null | undefined,
  lang: SupportedLanguage = 'de',
  explicitKey?: string | null,
): string | null {
  const cleanRaw = typeof topicText === 'string' ? topicText.trim() : '';
  const key = resolveLessonTopicI18nKey(cleanRaw || null, explicitKey);
  if (key) {
    const item = KEY_TO_TOPIC_ITEM.get(key);
    if (item) {
      return item.translations[lang] ?? item.translations.de;
    }
  }
  return cleanRaw || null;
}

export function getBilingualTopicLine(
  topicText: string | null | undefined,
  studentLang: SupportedLanguage = 'de',
  explicitKey?: string | null,
): { german: string | null; translated: string | null } {
  const german = translateLessonTopic(topicText, 'de', explicitKey);
  if (!studentLang || studentLang === 'de') {
    return { german, translated: null };
  }
  const translated = translateLessonTopic(topicText, studentLang, explicitKey);
  if (!translated || translated === german) {
    return { german, translated: null };
  }
  return { german, translated };
}
