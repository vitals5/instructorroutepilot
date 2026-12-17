import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { buildComprehensiveTrainingProofHtml } from '../domain/trainingProofExport';
import {
  LESSON_TOPIC_CATALOG,
  translateLessonTopic,
  translateRideCategory,
} from '../i18n/lessonTopicsI18n';
import { interpolate, translateUiPhrase } from '../i18n/loader';
import arMessages from '../i18n/locales/ar';
import deMessages from '../i18n/locales/de';
import enMessages from '../i18n/locales/en';
import ruMessages from '../i18n/locales/ru';
import trMessages from '../i18n/locales/tr';
import ukMessages from '../i18n/locales/uk';
import arUiPhrases from '../i18n/uiPhrases/ar';
import enUiPhrases from '../i18n/uiPhrases/en';
import ruUiPhrases from '../i18n/uiPhrases/ru';
import trUiPhrases from '../i18n/uiPhrases/tr';
import type { UiPhraseMap } from '../i18n/uiPhrases/types';
import ukUiPhrases from '../i18n/uiPhrases/uk';
import {
  isRtlLanguage,
  SUPPORTED_LANGUAGES,
  SUPPORTED_LANGUAGE_META,
  type SupportedLanguage,
  type TranslationDictionary,
} from '../i18n/types';
import type { StudentTrainingProofDto } from '../types/api';

const UI_PHRASE_BUNDLES: Record<Exclude<SupportedLanguage, 'de'>, UiPhraseMap> = {
  en: enUiPhrases,
  tr: trUiPhrases,
  ar: arUiPhrases,
  ru: ruUiPhrases,
  uk: ukUiPhrases,
};

const SKIP_STATIC_PHRASES = new Set([
  'KONTO LÖSCHEN',
  'Fahrschulen RoutePilot',
  'RoutePilot',
  'OpenRouter',
  'OpenStreetMap',
  'OpenStreetMap / OSRM',
  'OSRM',
  'Nominatim',
  'Apple Kalender',
  'Google Calendar',
  'Microsoft Outlook',
  'WhatsApp',
  'Threema',
  'Signal',
  'SMS',
  'JSON',
  'CSV',
  'XLSX',
  'PDF',
  'ICS',
  'SMTP',
  'VAPID',
  'HTTPS',
  'URL',
  'B197',
  'B78',
  'BE',
  'AM',
  'A1',
  'A2',
  'DE',
  'EN',
  'TR',
  'AR',
  'RU',
  'UK',
  'RESTORE',
  'BY',
  'STARTTLS',
  'Strg+K',
  'Ctrl+K',
  'Cmd+K',
  'Esc',
  'Enter',
]);

function walkTsxFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkTsxFiles(full, out);
    else if (entry.name.endsWith('.tsx')) out.push(full);
  }
  return out;
}

function isTrackableUiPhrase(norm: string): boolean {
  if (!norm || norm.length < 2) return false;
  if (SKIP_STATIC_PHRASES.has(norm)) return false;
  if (/^(https?:|mailto:|tel:|\/|#|\.\/|\.\.\/)/.test(norm)) return false;
  if (/^[a-z0-9_.:/+-]+@[a-z0-9.-]+$/i.test(norm)) return false;
  if (/^[a-z0-9_.:/-]+$/.test(norm)) return false;
  if (/^[\d\s.,:/+%€()–—-]+$/.test(norm)) return false;
  if (/(^|\s)(bg-|text-|border-|ring-|px-|py-|rounded-|shadow-|hover:|focus:|inline-flex|col-span-)/.test(norm)) {
    return false;
  }
  return /[A-Za-zÄÖÜäöüß]{2,}/.test(norm);
}

function collectStaticTrLiterals(): string[] {
  const srcRoot = resolve(__dirname, '..');
  const files = [join(srcRoot, 'App.tsx'), ...walkTsxFiles(join(srcRoot, 'components'))];
  const found = new Set<string>();

  const extractExpr = (node: ts.Expression) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const norm = node.text.replace(/\s+/g, ' ').trim();
      if (isTrackableUiPhrase(norm)) found.add(norm);
    } else if (ts.isConditionalExpression(node)) {
      extractExpr(node.whenTrue);
      extractExpr(node.whenFalse);
    }
  };

  for (const file of files) {
    const sf = ts.createSourceFile(
      file,
      readFileSync(file, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    const visit = (node: ts.Node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'tr' &&
        node.arguments.length >= 1
      ) {
        extractExpr(node.arguments[0]);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return Array.from(found).sort();
}

function canResolvePhrase(phrases: UiPhraseMap, norm: string): boolean {
  if (Object.prototype.hasOwnProperty.call(phrases, norm)) return true;
  for (const prefix of ['+ ', '• ', '← ', '→ ']) {
    if (norm.startsWith(prefix)) {
      const inner = norm.slice(prefix.length).trim();
      if (inner && Object.prototype.hasOwnProperty.call(phrases, inner)) return true;
    }
  }
  for (const suffix of [' *', ':', '…', '?', '!', '.']) {
    if (norm.endsWith(suffix)) {
      const inner = norm.slice(0, -suffix.length).trim();
      if (inner && Object.prototype.hasOwnProperty.call(phrases, inner)) return true;
    }
  }
  return false;
}

function extractPlaceholders(s: string): string[] {
  return Array.from(s.matchAll(/\{\{(\w+)\}\}/g), (m) => m[1]).sort();
}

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

  it('provides full lazy uiPhrases parity, placeholders, and non-empty translations across en/tr/ar/ru/uk', () => {
    const enKeys = Object.keys(enUiPhrases).sort();
    expect(enKeys.length).toBeGreaterThan(4000);

    for (const lang of ['en', 'tr', 'ar', 'ru', 'uk'] as const) {
      const bundle = UI_PHRASE_BUNDLES[lang];
      expect(Object.keys(bundle).sort()).toEqual(enKeys);

      for (const [k, v] of Object.entries(bundle)) {
        expect(typeof v).toBe('string');
        expect(v.trim().length, `${lang} empty translation for ${k}`).toBeGreaterThan(0);
        expect(extractPlaceholders(v), `${lang} placeholder mismatch for ${k}`).toEqual(
          extractPlaceholders(k),
        );
      }
    }
  });

  it('guarantees zero double-translation collisions across all 5 uiPhrases bundles', () => {
    for (const lang of ['en', 'tr', 'ar', 'ru', 'uk'] as const) {
      const bundle = UI_PHRASE_BUNDLES[lang];
      const collisions: Array<{ key: string; once: string; twice: string }> = [];
      for (const key of Object.keys(bundle)) {
        const once = translateUiPhrase(bundle, lang, key);
        const twice = translateUiPhrase(bundle, lang, once);
        if (twice !== once) {
          collisions.push({ key, once, twice });
        }
      }
      expect(collisions, `${lang} double-translation collisions`).toEqual([]);
    }
  });

  it('handles translateUiPhrase whitespace, affixes, interpolation, and German pass-through', () => {
    const sampleMap: UiPhraseMap = {
      Speichern: 'Save',
      Vorname: 'First name',
      'Schritt {{v0}} von {{v1}}': 'Step {{v0}} of {{v1}}',
    };

    expect(translateUiPhrase(sampleMap, 'de', '  Speichern  ')).toBe('  Speichern  ');
    expect(translateUiPhrase(sampleMap, 'de', 'Schritt {{v0}} von {{v1}}', { v0: 2, v1: 5 })).toBe(
      'Schritt 2 von 5',
    );
    expect(translateUiPhrase(sampleMap, 'en', ' Speichern ')).toBe(' Save ');
    expect(translateUiPhrase(sampleMap, 'en', 'Vorname *')).toBe('First name *');
    expect(translateUiPhrase(sampleMap, 'en', '+ Speichern')).toBe('+ Save');
    expect(translateUiPhrase(sampleMap, 'en', 'Vorname:')).toBe('First name:');
    expect(translateUiPhrase(sampleMap, 'en', 'Schritt {{v0}} von {{v1}}', { v0: 2, v1: 5 })).toBe(
      'Step 2 of 5',
    );

    expect(translateUiPhrase(arUiPhrases, 'ar', 'Fahrschule')).not.toBe('Fahrschule');
    expect(translateUiPhrase(ruUiPhrases, 'ru', 'Fahrschule')).not.toBe('Fahrschule');
    expect(translateUiPhrase(trUiPhrases, 'tr', 'Fahrschule')).not.toBe('Fahrschule');
    expect(translateUiPhrase(ukUiPhrases, 'uk', 'Fahrschule')).not.toBe('Fahrschule');
  });

  it('resolves every static tr() phrase in App.tsx and components across all 5 languages', () => {
    const staticPhrases = collectStaticTrLiterals();
    expect(staticPhrases.length).toBeGreaterThan(3500);

    for (const lang of ['en', 'tr', 'ar', 'ru', 'uk'] as const) {
      const bundle = UI_PHRASE_BUNDLES[lang];
      const unresolved = staticPhrases.filter((phrase) => !canResolvePhrase(bundle, phrase));
      expect(unresolved, `${lang} unresolved static tr() phrases`).toEqual([]);
    }
  });
});
