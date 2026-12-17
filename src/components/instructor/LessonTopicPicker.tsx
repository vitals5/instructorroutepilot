import React, { useMemo, useState } from 'react';
import { BookOpen, Check, Plus, ShieldAlert, Sparkles, X } from 'lucide-react';
import {
  applyLessonTopicChip,
  GDPR_ART9_NOTE_HINT,
  getSuggestedLessonTopics,
} from '../../domain/lessonTopics';
import type {
  LessonTopicTemplateDto,
  LicenseClass,
  RideCategory,
} from '../../types/api';
import { useI18n } from '../../store/I18nContext';

interface LessonTopicPickerProps {
  value: string;
  onChange: (nextValue: string) => void;
  category: RideCategory;
  licenseClass?: LicenseClass | null;
  customTemplates?: LessonTopicTemplateDto[];
  onSaveAsTemplate?: (title: string, category: RideCategory) => Promise<void> | void;
  canSaveAsTemplate?: boolean;
  disabled?: boolean;
  compact?: boolean;
  showGdprHint?: boolean;
}

export const LessonTopicPicker: React.FC<LessonTopicPickerProps> = ({
  value,
  onChange,
  category,
  licenseClass,
  customTemplates = [],
  onSaveAsTemplate,
  canSaveAsTemplate = false,
  disabled = false,
  compact = false,
  showGdprHint = true,
}) => {
  const { tr } = useI18n();
  const [savingTemplate, setSavingTemplate] = useState(false);

  const isSpecialRide = category !== 'regular';
  const suggestions = useMemo(
    () => getSuggestedLessonTopics(category, licenseClass, customTemplates),
    [category, licenseClass, customTemplates],
  );

  const trimmedValue = value.trim();
  const alreadyCustomTemplate = useMemo(
    () =>
      customTemplates.some(
        (t) =>
          t.category === category &&
          t.title.trim().toLowerCase() === trimmedValue.toLowerCase(),
      ),
    [customTemplates, category, trimmedValue],
  );

  const handleSaveTemplate = async () => {
    if (!onSaveAsTemplate || trimmedValue.length < 2 || alreadyCustomTemplate || savingTemplate) {
      return;
    }
    setSavingTemplate(true);
    try {
      await onSaveAsTemplate(trimmedValue.slice(0, 160), category);
    } finally {
      setSavingTemplate(false);
    }
  };

  return (
    <div
      className={`rounded-xl border transition-colors ${compact ? 'p-2.5' : 'p-3'} ${
        isSpecialRide
          ? 'border-amber-300 bg-amber-50/45'
          : 'border-slate-200 bg-slate-50/60'
      }`}
    >
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
          <BookOpen className="h-3.5 w-3.5 text-teal-700" />
          <span>{tr('Thema der Fahrstunde')}</span>
          {!isSpecialRide && <span className="font-normal text-slate-400">{tr('(optional)')}</span>}
        </label>
        {isSpecialRide && (
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100/90 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
            <Sparkles className="h-3 w-3" />
            {tr('Empfohlen für Ausbildungsnachweis')}</span>
        )}
      </div>

      <div className="relative flex items-center gap-1.5">
        <input
          type="text"
          maxLength={250}
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={
            isSpecialRide
              ? tr('z. B. Überland – Kurventechnik & Geschwindigkeit')
              : tr('z. B. Grundfahraufgaben: Rückwärts einparken')
          }
          className={`w-full rounded-xl border bg-white py-2 pl-3 pr-8 text-sm outline-none transition-colors focus:ring-2 ${
            isSpecialRide
              ? 'border-amber-300 focus:border-teal-600 focus:ring-teal-500/20'
              : 'border-slate-200 focus:border-teal-600 focus:ring-teal-500/20'
          }`}
        />
        {value && !disabled && (
          <button
            type="button"
            onClick={() => onChange('')}
            title={tr('Thema leeren')}
            className="absolute right-2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {suggestions.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {suggestions.map((chip) => {
            const isSelected = value.toLowerCase().includes(chip.title.toLowerCase());
            return (
              <button
                key={`${chip.isCustom ? 'c' : 'b'}-${chip.title}`}
                type="button"
                disabled={disabled}
                onClick={() => onChange(applyLessonTopicChip(value, chip.title))}
                title={
                  chip.isCustom
                    ? tr('Fahrschul-Vorlage übernehmen / ergänzen')
                    : tr('Standard-Thema übernehmen / ergänzen')
                }
                className={`inline-flex min-h-[30px] items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  isSelected
                    ? 'border-teal-600 bg-teal-700 text-white'
                    : chip.isCustom
                      ? 'border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-teal-300 hover:bg-slate-50'
                }`}
              >
                {isSelected && <Check className="h-3 w-3 shrink-0" />}
                <span>{chip.title}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span>{tr('Für Schüler im Portal & Export sichtbar (')}{value.trim().length}/250)</span>
        {canSaveAsTemplate &&
          onSaveAsTemplate &&
          trimmedValue.length >= 2 &&
          !alreadyCustomTemplate && (
            <button
              type="button"
              disabled={disabled || savingTemplate}
              onClick={handleSaveTemplate}
              className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-teal-700 hover:bg-teal-50 disabled:opacity-50"
            >
              <Plus className="h-3 w-3" />
              <span>
                {savingTemplate ? tr('Speichert...') : tr('Als Fahrschul-Vorlage speichern')}
              </span>
            </button>
          )}
      </div>

      {showGdprHint && (
        <p className="mt-1.5 flex items-start gap-1.5 text-[11px] leading-snug text-slate-500">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
          <span>{GDPR_ART9_NOTE_HINT}</span>
        </p>
      )}
    </div>
  );
};
