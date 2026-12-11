import { describe, expect, it } from 'vitest';
import { extractMessagingOptInTokenFromUrl } from '../domain/authRoute';
import arMessages from '../i18n/locales/ar';
import deMessages from '../i18n/locales/de';
import enMessages from '../i18n/locales/en';
import ruMessages from '../i18n/locales/ru';
import trMessages from '../i18n/locales/tr';
import ukMessages from '../i18n/locales/uk';
import {
  SUPPORTED_LANGUAGES,
  type SupportedLanguage,
  type TranslationDictionary,
} from '../i18n/types';

const LOCALE_BUNDLES: Record<SupportedLanguage, TranslationDictionary> = {
  de: deMessages,
  en: enMessages,
  tr: trMessages,
  ar: arMessages,
  ru: ruMessages,
  uk: ukMessages,
};

const M5_KEYS: Array<keyof TranslationDictionary> = [
  'messaging.studentCardTitle',
  'messaging.studentCardSubtitle',
  'messaging.whatsappLabel',
  'messaging.smsLabel',
  'messaging.webPushLabel',
  'messaging.emailLabel',
  'messaging.statusNone',
  'messaging.statusPending',
  'messaging.statusConfirmed',
  'messaging.statusOptedOut',
  'messaging.requestOptInBtn',
  'messaging.confirmOptInBtn',
  'messaging.optOutStopBtn',
  'messaging.noPhoneHint',
  'messaging.cascadeHeading',
  'messaging.cascadeHint',
  'messaging.fallbackMinutesLabel',
  'messaging.saveCascadeBtn',
  'messaging.cascadeSavedToast',
  'messaging.optInRequestedToast',
  'messaging.optInConfirmedToast',
  'messaging.optedOutToast',
  'messaging.optInConfirmTitle',
  'messaging.optInConfirmSuccess',
  'messaging.optInConfirmInvalid',
  'messaging.optInConfirmLoading',
  'messaging.delayBtnLabel',
  'messaging.delaySentToast',
  'messaging.standbyBroadcastBtn',
];

describe('LH-M05 Frontend Multi-Channel Opt-In URLs & 6-Locale Parity', () => {
  it('extracts opt-in confirmation tokens from hash or query strings', () => {
    expect(
      extractMessagingOptInTokenFromUrl({
        hash: '#/messaging-opt-in?token=abc123token456',
        search: '',
      }),
    ).toBe('abc123token456');

    expect(
      extractMessagingOptInTokenFromUrl({
        hash: '',
        search: '?messaging_opt_in=queryTok7890&lang=tr',
      }),
    ).toBe('queryTok7890');

    expect(
      extractMessagingOptInTokenFromUrl({
        hash: '#/student/profile',
        search: '',
      }),
    ).toBeNull();
  });

  it('has complete non-empty messaging.* translations across all 6 supported languages', () => {
    const deKeys = Object.keys(LOCALE_BUNDLES.de).sort();
    for (const lang of SUPPORTED_LANGUAGES) {
      const bundle = LOCALE_BUNDLES[lang];
      expect(Object.keys(bundle).sort()).toEqual(deKeys);
      for (const key of M5_KEYS) {
        expect(typeof bundle[key]).toBe('string');
        expect(bundle[key].trim().length).toBeGreaterThan(0);
      }
    }
  });
});
