import { describe, expect, it } from 'vitest';
import {
  applyLessonTopicChip,
  BUILT_IN_LESSON_TOPICS,
  GDPR_ART9_NOTE_HINT,
  getDefaultLessonTopicForCategory,
  getSuggestedLessonTopics,
} from '../domain/lessonTopics';
import { formatLessonShareText } from '../domain/studentPortal';
import type { LessonTopicTemplateDto } from '../types/api';

describe('lessonTopics domain helpers', () => {
  it('prefills sensible default topics for special rides and leaves regular rides empty', () => {
    expect(getDefaultLessonTopicForCategory('regular')).toBeNull();
    expect(getDefaultLessonTopicForCategory('overland')).toBe('Überlandfahrt');
    expect(getDefaultLessonTopicForCategory('highway')).toBe('Autobahnfahrt');
    expect(getDefaultLessonTopicForCategory('night')).toBe('Beleuchtungs-/Nachtfahrt');
    expect(getDefaultLessonTopicForCategory('special_class', 'BE')).toBe(
      'BE – Anhänger-Sonderfahrt',
    );
    expect(getDefaultLessonTopicForCategory('special_class', 'A2')).toBe(
      'Zweirad-Sonderfahrt',
    );
  });

  it('merges school custom templates before built-in chips, sorted and deduplicated', () => {
    const custom: LessonTopicTemplateDto[] = [
      {
        id: 't2',
        schoolId: 's1',
        category: 'overland',
        title: 'B20 Richtung Cham',
        sortOrder: 2,
      },
      {
        id: 't1',
        schoolId: 's1',
        category: 'overland',
        title: 'b20 richtung cham',
        sortOrder: 0,
      },
      {
        id: 't3',
        schoolId: 's1',
        category: 'overland',
        title: 'Überland – Kurventechnik & Geschwindigkeit',
        sortOrder: 1,
      },
      {
        id: 't4',
        schoolId: 's1',
        category: 'highway',
        title: 'A3 Straubing–Regensburg',
        sortOrder: 0,
      },
    ];

    const suggested = getSuggestedLessonTopics('overland', 'B', custom);
    expect(suggested.map((s) => s.title)).toEqual([
      'b20 richtung cham',
      'Überland – Kurventechnik & Geschwindigkeit',
      'Überland – Überholen & Landstraße',
    ]);
    expect(suggested[0].isCustom).toBe(true);
    expect(suggested[2].isCustom).toBe(false);

    const specialA = getSuggestedLessonTopics('special_class', 'A');
    expect(specialA[0].title).toContain('Klasse A');
    expect(specialA[1].title).toContain('BE');
  });

  it('applies chips cleanly without duplicates and respects max length', () => {
    expect(applyLessonTopicChip('', 'Autobahn – Einfädeln')).toBe(
      'Autobahn – Einfädeln',
    );
    expect(
      applyLessonTopicChip('Autobahn – Einfädeln', 'Baustellenbereich'),
    ).toBe('Autobahn – Einfädeln · Baustellenbereich');
    expect(
      applyLessonTopicChip('Autobahn – Einfädeln', 'autobahn – einfädeln'),
    ).toBe('Autobahn – Einfädeln');
    expect(applyLessonTopicChip('A'.repeat(245), 'Überland')).toHaveLength(250);
    expect(applyLessonTopicChip('Kurve', 'Überholen', 12)).toBe('Kurve · Über');
    expect(BUILT_IN_LESSON_TOPICS.regular.length).toBeGreaterThanOrEqual(3);
    expect(GDPR_ART9_NOTE_HINT).toContain('Art. 9 DSGVO');
  });

  it('includes lessonTopic in WhatsApp/SMS share text only when provided', () => {
    const withTopic = formatLessonShareText({
      studentName: 'Max Mustermann',
      date: '2026-12-10',
      startTime: '14:00',
      endTime: '15:30',
      category: 'highway',
      lessonTopic: 'Autobahn – Einfädeln & Spurwechsel',
      pickupLabel: 'Filiale Süd',
      vehicleCode: 'SR-RP 10',
    });
    expect(withTopic).toContain('Thema: Autobahn – Einfädeln & Spurwechsel');

    const withoutTopic = formatLessonShareText({
      studentName: 'Max Mustermann',
      date: '2026-12-10',
      startTime: '14:00',
      endTime: '15:30',
      category: 'regular',
      lessonTopic: null,
    });
    expect(withoutTopic).not.toContain('Thema:');
  });
});
