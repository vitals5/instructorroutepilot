import React from 'react';
import { Globe } from 'lucide-react';
import {
  SUPPORTED_LANGUAGES,
  SUPPORTED_LANGUAGE_META,
  type SupportedLanguage,
} from '../../i18n/types';
import { useI18n } from '../../store/I18nContext';

interface LanguageSwitcherProps {
  compact?: boolean;
  showLabel?: boolean;
  className?: string;
  selectClassName?: string;
  persistToServer?: boolean;
}

export const LanguageSwitcher: React.FC<LanguageSwitcherProps> = ({
  compact = false,
  showLabel = false,
  className = '',
  selectClassName = '',
  persistToServer = true,
}) => {
  const { language, setLanguage, t } = useI18n();

  return (
    <div className={`inline-flex items-center gap-1.5 ${className}`}>
      {showLabel ? (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600">
          <Globe className="h-3.5 w-3.5 text-slate-500" />
          <span>{t('common.languageLabel')}</span>
        </span>
      ) : (
        <Globe className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
      )}
      <select
        aria-label={t('common.languageLabel')}
        value={language}
        onChange={(e) => {
          void setLanguage(e.target.value as SupportedLanguage, { persistToServer });
        }}
        className={`rounded-lg border border-slate-200 bg-white text-slate-800 shadow-2xs transition focus:border-teal-600 focus:outline-none ${
          compact ? 'px-2 py-1 text-xs font-medium' : 'px-2.5 py-1.5 text-xs font-semibold'
        } ${selectClassName}`}
      >
        {SUPPORTED_LANGUAGES.map((code) => {
          const meta = SUPPORTED_LANGUAGE_META[code];
          return (
            <option key={code} value={code}>
              {compact ? `${meta.shortBadge} · ${meta.nativeLabel}` : meta.nativeLabel}
            </option>
          );
        })}
      </select>
    </div>
  );
};
