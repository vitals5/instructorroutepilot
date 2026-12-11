import { describe, expect, it } from 'vitest';
import { buildComprehensiveTrainingProofHtml } from '../domain/trainingProofExport';
import {
  LESSON_TOPIC_CATALOG,
  translateLessonTopic,
  translateRideCategory,
} from '../i18n/lessonTopicsI18n';
import { interpolate } from '../i18n/loader';
import arMessages from '../i18n/locales/ar';
import deMessages from '../i18n/locales/de';
import enMessages from '../i18n/locales/en';
import ruMessages from '../i18n/locales/ru';
import trMessages from '../i18n/locales/tr';
import ukMessages from '../i18n/locales/uk';
import {
  isRtlLanguage,
  SUPPORTED_LANGUAGES,
  SUPPORTED_LANGUAGE_META,
  type SupportedLanguage,
  type TranslationDictionary,
} from '../i18n/types';
import type { StudentTrainingProofDto } from '../types/api';

const LOCALE_BUNDLES: Record<SupportedLanguage, TranslationDictionary> = {
  de: deMessages,
  en: enMessages,
  tr: trMessages,
  ar: arMessages,
  ru: ruMessages,
  uk: ukMessages,
};

function makeProofFixture(): StudentTrainingProofDto {
  return {
    school: {
      id: 'sch-i18n-1',
      name: 'Fahrschule Muster',
      address: 'Hauptstraße 1, 80331 München',
    },
    student: {
      id: 'stu-ar-1',
      fullName: 'Tariq Al-Mansoor',
      shortCode: 'TM-01',
      birthDate: '2004-05-12',
      licenseClass: 'B197',
      primaryInstructorName: 'Max Fahrlehrer',
      defaultBranchName: 'Hauptfiliale',
      preferredLanguage: 'ar',
    },
    filters: {
      startDate: null,
      endDate: null,
      onlySpecialRides: false,
    },
    generatedAt: '2026-12-10T10:00:00.000Z',
    summary: {
      totalRides: 2,
      totalUnits: 4,
      totalMinutes: 180,
      signedRidesCount: 2,
      unsignedRidesCount: 0,
      categories: {
        regular: { ridesCount: 1, completedUnits: 2, requiredUnits: null, openUnits: null },
        overland: { ridesCount: 1, completedUnits: 2, requiredUnits: 5, openUnits: 3 },
        highway: { ridesCount: 0, completedUnits: 0, requiredUnits: 4, openUnits: 4 },
        night: { ridesCount: 0, completedUnits: 0, requiredUnits: 3, openUnits: 3 },
        specialClass: { ridesCount: 0, completedUnits: 0, requiredUnits: null, openUnits: null },
        practicalExam: { ridesCount: 0, completedUnits: 0, requiredUnits: null, openUnits: null },
      },
    },
    b197ManualProof: {
      applicable: true,
      requiredUnits: 10,
      completedManualUnits: 4,
      signedManualUnits: 4,
      openManualUnits: 6,
      fulfilled: false,
    },
    rides: [
      {
        id: 'ride-1',
        date: '2026-12-08',
        startTime: '09:00',
        endTime: '10:30',
        durationMin: 90,
        unitsCount: 2,
        category: 'regular',
        transmission: 'manual',
        vehicleCode: 'M-SW 1',
        vehicleLabel: 'VW Golf Schalt',
        secondaryVehicleCode: null,
        instructorName: 'Max Fahrlehrer',
        lessonTopic: 'Abbiegen & Vorfahrt',
        lessonTopicI18nKey: 'topic.regular.turning_priority',
        signatureStatus: 'confirmed_via_portal',
        signedAt: '2026-12-08T10:35:00.000Z',
        studentSignatureData: null,
      },
      {
        id: 'ride-2',
        date: '2026-12-09',
        startTime: '14:00',
        endTime: '15:30',
        durationMin: 90,
        unitsCount: 2,
        category: 'overland',
        transmission: 'manual',
        vehicleCode: 'M-SW 1',
        vehicleLabel: 'VW Golf Schalt',
        secondaryVehicleCode: null,
        instructorName: 'Max Fahrlehrer',
        lessonTopic: 'Sonderübung B12 Richtung Starnberg',
        lessonTopicI18nKey: null,
        signatureStatus: 'signed_in_car',
        signedAt: '2026-12-09T15:31:00.000Z',
        studentSignatureData: null,
      },
    ],
  };
}

describe('LH-M04 Multilingual Support (i18n)', () => {
  it('maintains strict key parity and non-empty translations across all 6 supported locales', () => {
    const baseKeys = Object.keys(deMessages).sort();
    expect(SUPPORTED_LANGUAGES).toEqual(['de', 'en', 'tr', 'ar', 'ru', 'uk']);

    for (const lang of SUPPORTED_LANGUAGES) {
      const dict = LOCALE_BUNDLES[lang];
      expect(Object.keys(dict).sort()).toEqual(baseKeys);
      for (const key of baseKeys) {
        const value = dict[key as keyof TranslationDictionary];
        expect(typeof value).toBe('string');
        expect(value.trim().length).toBeGreaterThan(0);
      }
      expect(SUPPORTED_LANGUAGE_META[lang].code).toBe(lang);
    }

    expect(interpolate('Willkommen, {{name}}!', { name: 'Ali' })).toBe('Willkommen, Ali!');
  });

  it('marks Arabic (ar) as RTL and all other 5 locales as LTR', () => {
    expect(isRtlLanguage('ar')).toBe(true);
    expect(SUPPORTED_LANGUAGE_META.ar.dir).toBe('rtl');
    for (const lang of ['de', 'en', 'tr', 'ru', 'uk'] as const) {
      expect(isRtlLanguage(lang)).toBe(false);
      expect(SUPPORTED_LANGUAGE_META[lang].dir).toBe('ltr');
    }
  });

  it('translates catalog lesson topics and ride categories across all 6 languages and preserves custom topics', () => {
    expect(LESSON_TOPIC_CATALOG.length).toBe(20);
    for (const lang of SUPPORTED_LANGUAGES) {
      expect(translateRideCategory('highway', lang).trim().length).toBeGreaterThan(0);
      const translatedByKey = translateLessonTopic(
        'Abbiegen & Vorfahrt',
        lang,
        'topic.regular.turning_priority',
      );
      expect(translatedByKey).toBe(
        LESSON_TOPIC_CATALOG.find((x) => x.key === 'topic.regular.turning_priority')!.translations[
          lang
        ],
      );
    }
    expect(translateLessonTopic('Sonderübung B12 Richtung Starnberg', 'ar', null)).toBe(
      'Sonderübung B12 Richtung Starnberg',
    );
  });

  it('keeps official A4 training proof always German-first and embeds RTL Arabic reading aid only when opted in', () => {
    const proof = makeProofFixture();

    const officialDeHtml = buildComprehensiveTrainingProofHtml(proof);
    expect(officialDeHtml).toContain('<html lang="de" dir="ltr">');
    expect(officialDeHtml).toContain('Digitaler Ausbildungsnachweis');
    expect(officialDeHtml).toContain('Summen-Übersicht (Soll / Ist)');
    expect(officialDeHtml).toContain('Abbiegen &amp; Vorfahrt');
    expect(officialDeHtml).not.toContain('class="bilingual-aid"');

    const bilingualArHtml = buildComprehensiveTrainingProofHtml(proof, {
      bilingualStudentLanguage: 'ar',
    });
    expect(bilingualArHtml).toContain('<html lang="de" dir="ltr">');
    expect(bilingualArHtml).toContain('Digitaler Ausbildungsnachweis');
    expect(bilingualArHtml).toContain('Summen-Übersicht (Soll / Ist)');
    expect(bilingualArHtml).toContain('Zweisprachige Lesehilfe: Deutsch (rechtsverbindlich)');
    expect(bilingualArHtml).toContain(
      '<span class="bilingual-aid" dir="rtl" lang="ar">الانعطاف وأولوية المرور</span>',
    );
    expect(bilingualArHtml).toContain(
      '<span class="bilingual-aid" dir="rtl" lang="ar">قيادة خاصة على الطرق الريفية</span>',
    );
    // Custom free-text topic is kept verbatim without duplicate reading aid
    expect(bilingualArHtml).toContain('Sonderübung B12 Richtung Starnberg');
  });
});
