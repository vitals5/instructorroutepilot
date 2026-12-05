import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  buildScopedStandalonePrintCss,
  cleanupActiveStandalonePrint,
  extractStandalonePrintParts,
  printHtmlDocument,
  STANDALONE_PRINT_BODY_CLASS,
  STANDALONE_PRINT_ROOT_ID,
  STANDALONE_PRINT_STYLE_ID,
  stripScriptTags,
  type PrintDocumentLike,
  type PrintElementLike,
  type PrintImageElementLike,
  type PrintWindowLike,
} from '../domain/printHtmlDocument';
import { buildComprehensiveTrainingProofHtml } from '../domain/trainingProofExport';
import type { StudentTrainingProofDto } from '../types/api';

function makeProofFixture(): StudentTrainingProofDto {
  return {
    school: {
      id: 'sch-1',
      name: 'Fahrschule Muster',
      address: 'Hauptstraße 1, 80331 München',
    },
    student: {
      id: 'stu-1',
      fullName: 'Lisa & Tom <Muster>',
      shortCode: 'LM-07',
      birthDate: null,
      licenseClass: 'B197',
      primaryInstructorName: 'Max Fahrlehrer',
      defaultBranchName: 'Hauptfiliale',
    },
    filters: {
      startDate: null,
      endDate: null,
      onlySpecialRides: false,
    },
    generatedAt: '2026-12-05T12:00:00.000Z',
    summary: {
      totalRides: 1,
      totalUnits: 2,
      totalMinutes: 90,
      signedRidesCount: 1,
      unsignedRidesCount: 0,
      categories: {
        regular: { ridesCount: 1, completedUnits: 2, requiredUnits: null, openUnits: null },
        overland: { ridesCount: 0, completedUnits: 0, requiredUnits: 5, openUnits: 5 },
        highway: { ridesCount: 0, completedUnits: 0, requiredUnits: 4, openUnits: 4 },
        night: { ridesCount: 0, completedUnits: 0, requiredUnits: 3, openUnits: 3 },
        specialClass: { ridesCount: 0, completedUnits: 0, requiredUnits: null, openUnits: null },
        practicalExam: { ridesCount: 0, completedUnits: 0, requiredUnits: null, openUnits: null },
      },
    },
    b197ManualProof: {
      applicable: true,
      requiredUnits: 10,
      completedManualUnits: 2,
      signedManualUnits: 2,
      openManualUnits: 8,
      fulfilled: false,
    },
    rides: [],
  };
}

interface MockElement extends PrintElementLike {
  tagName: string;
  attributes: Record<string, string>;
  mockImages: PrintImageElementLike[];
}

function createMockEnvironment(options?: {
  initialTitle?: string;
  hasPrintFn?: boolean;
  mockImages?: PrintImageElementLike[];
}) {
  const headChildren: MockElement[] = [];
  const bodyChildren: MockElement[] = [];
  const bodyClasses = new Set<string>();
  const winListeners = new Map<string, Set<() => void>>();
  const docListeners = new Map<string, Set<() => void>>();
  let mediaListener: ((e: { matches: boolean }) => void) | null = null;

  const makeParentOps = (list: MockElement[]) => ({
    appendChild: (node: PrintElementLike) => {
      const el = node as MockElement;
      el.parentNode = {
        removeChild: (child: PrintElementLike) => {
          const idx = list.indexOf(child as MockElement);
          if (idx >= 0) list.splice(idx, 1);
          return child;
        },
      };
      list.push(el);
      return el;
    },
  });

  const headOps = makeParentOps(headChildren);
  const bodyOps = makeParentOps(bodyChildren);

  const doc: PrintDocumentLike = {
    title: options?.initialTitle ?? 'Fahrschulen RoutePilot',
    visibilityState: 'visible',
    head: {
      appendChild: headOps.appendChild,
    },
    body: {
      appendChild: bodyOps.appendChild,
      classList: {
        add: (...tokens: string[]) => tokens.forEach((t) => bodyClasses.add(t)),
        remove: (...tokens: string[]) => tokens.forEach((t) => bodyClasses.delete(t)),
      },
    },
    createElement: (tagName: string) => {
      const el: MockElement = {
        tagName,
        id: '',
        textContent: null,
        innerHTML: '',
        parentNode: null,
        attributes: {},
        mockImages: options?.mockImages ?? [],
        setAttribute: (name: string, value: string) => {
          el.attributes[name] = value;
        },
        remove: () => {
          el.parentNode?.removeChild(el);
        },
        querySelectorAll: (selector: string) => (selector === 'img' ? el.mockImages : []),
      };
      return el;
    },
    getElementById: (id: string) =>
      [...headChildren, ...bodyChildren].find((el) => el.id === id) ?? null,
    addEventListener: (type: string, listener: () => void) => {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type)?.add(listener);
    },
    removeEventListener: (type: string, listener: () => void) => {
      docListeners.get(type)?.delete(listener);
    },
  };

  const printSpy = vi.fn();
  const winOpenSpy = vi.fn();
  const win: PrintWindowLike & { open?: typeof winOpenSpy } = {
    print: options?.hasPrintFn === false ? undefined : printSpy,
    open: winOpenSpy,
    addEventListener: (type: string, listener: () => void) => {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type)?.add(listener);
    },
    removeEventListener: (type: string, listener: () => void) => {
      winListeners.get(type)?.delete(listener);
    },
    matchMedia: () => ({
      matches: false,
      addEventListener: (_type, fn) => {
        mediaListener = fn;
      },
      removeEventListener: (_type, fn) => {
        if (mediaListener === fn) mediaListener = null;
      },
    }),
  };

  const emitWinEvent = (type: string) => {
    Array.from(winListeners.get(type) ?? []).forEach((fn) => fn());
  };

  return {
    win,
    doc,
    headChildren,
    bodyChildren,
    bodyClasses,
    printSpy,
    winOpenSpy,
    emitWinEvent,
  };
}

describe('printHtmlDocument', () => {
  it('extracts decoded title, styles, and body while stripping script tags from training proof HTML', () => {
    const htmlWithScript = `${buildComprehensiveTrainingProofHtml(makeProofFixture())}<script>alert("x")</script>`;
    const parts = extractStandalonePrintParts(htmlWithScript);

    expect(parts.title).toBe('Ausbildungsnachweis – Lisa & Tom <Muster>');
    expect(parts.styles).toContain('@page { size: A4 portrait; margin: 12mm; }');
    expect(parts.bodyHtml).toContain('Digitaler Ausbildungsnachweis');
    expect(parts.bodyHtml).not.toContain('<script');
    expect(stripScriptTags('<p>ok</p><SCRIPT>bad()</SCRIPT>')).toBe('<p>ok</p>');
  });

  it('scopes universal/body rules, unwraps nested @media print blocks cleanly, and sets A4 portrait @page rules', () => {
    const rawCss = `
      @page { size: A4 portrait; margin: 12mm; }
      * { box-sizing: border-box; }
      body { font-size: 10.5px; color: #0f172a; }
      .header { display: flex; }
      @media print {
        .no-print { display: none !important; }
        .only-print { display: block; }
      }
    `;

    const scoped = buildScopedStandalonePrintCss(rawCss);

    expect(scoped).toContain(`#${STANDALONE_PRINT_ROOT_ID} { display: none; }`);
    expect(scoped).toContain('@page { size: A4 portrait; margin: 12mm; }');
    expect(scoped).toContain(
      `body.${STANDALONE_PRINT_BODY_CLASS} > *:not(#${STANDALONE_PRINT_ROOT_ID}) {\n  display: none !important;\n}`,
    );
    expect(scoped).toContain(
      `#${STANDALONE_PRINT_ROOT_ID}, #${STANDALONE_PRINT_ROOT_ID} * { box-sizing: border-box; }`,
    );
    expect(scoped).toContain(`#${STANDALONE_PRINT_ROOT_ID} { font-size: 10.5px; color: #0f172a; }`);
    expect(scoped).toContain('.no-print { display: none !important; }');
    expect(scoped).toContain('.only-print { display: block; }');
    expect(scoped).not.toMatch(/\n\s*body\s*\{/);
    expect(scoped).toContain('font-weight: 700;');
    expect(scoped).toContain('print-color-adjust: exact !important;');

    // Verify balanced braces across the generated stylesheet
    let depth = 0;
    for (const ch of scoped) {
      if (ch === '{') depth += 1;
      if (ch === '}') depth -= 1;
      expect(depth).toBeGreaterThanOrEqual(0);
    }
    expect(depth).toBe(0);
  });

  it('mounts print root/style, sets document title, calls window.print without window.open, and cleans up on afterprint', () => {
    const env = createMockEnvironment({ initialTitle: 'RoutePilot App' });
    const html = buildComprehensiveTrainingProofHtml(makeProofFixture());

    const ok = printHtmlDocument(html, { windowObj: env.win, documentObj: env.doc });

    expect(ok).toBe(true);
    expect(env.winOpenSpy).not.toHaveBeenCalled();
    expect(env.printSpy).toHaveBeenCalledTimes(1);
    expect(env.doc.title).toBe('Ausbildungsnachweis – Lisa & Tom <Muster>');
    expect(env.bodyClasses.has(STANDALONE_PRINT_BODY_CLASS)).toBe(true);
    expect(env.headChildren.map((el) => el.id)).toContain(STANDALONE_PRINT_STYLE_ID);
    expect(env.bodyChildren.map((el) => el.id)).toContain(STANDALONE_PRINT_ROOT_ID);
    expect(env.doc.getElementById(STANDALONE_PRINT_ROOT_ID)?.innerHTML).toContain(
      'Digitaler Ausbildungsnachweis',
    );

    env.emitWinEvent('afterprint');

    expect(env.doc.title).toBe('RoutePilot App');
    expect(env.bodyClasses.has(STANDALONE_PRINT_BODY_CLASS)).toBe(false);
    expect(env.doc.getElementById(STANDALONE_PRINT_STYLE_ID)).toBeNull();
    expect(env.doc.getElementById(STANDALONE_PRINT_ROOT_ID)).toBeNull();
  });

  it('cleans up an existing print mount cleanly before starting a second print', () => {
    const env = createMockEnvironment({ initialTitle: 'Startseite' });
    const html = buildComprehensiveTrainingProofHtml(makeProofFixture());

    printHtmlDocument(html, { windowObj: env.win, documentObj: env.doc });
    expect(env.headChildren).toHaveLength(1);
    expect(env.bodyChildren).toHaveLength(1);

    printHtmlDocument(html, { windowObj: env.win, documentObj: env.doc });
    expect(env.headChildren).toHaveLength(1);
    expect(env.bodyChildren).toHaveLength(1);
    expect(env.printSpy).toHaveBeenCalledTimes(2);

    cleanupActiveStandalonePrint(env.doc);
    expect(env.headChildren).toHaveLength(0);
    expect(env.bodyChildren).toHaveLength(0);
    expect(env.doc.title).toBe('Startseite');
  });

  it('returns false without mutating DOM when window.print is unavailable', () => {
    const env = createMockEnvironment({ initialTitle: 'App', hasPrintFn: false });
    const ok = printHtmlDocument('<html><body><p>Test</p></body></html>', {
      windowObj: env.win,
      documentObj: env.doc,
    });

    expect(ok).toBe(false);
    expect(env.headChildren).toHaveLength(0);
    expect(env.bodyChildren).toHaveLength(0);
    expect(env.bodyClasses.size).toBe(0);
    expect(env.doc.title).toBe('App');
  });

  it('waits for pending signature images to decode before triggering window.print', async () => {
    const decodeSpy = vi.fn().mockResolvedValue(undefined);
    const env = createMockEnvironment({
      mockImages: [{ complete: false, naturalWidth: 0, decode: decodeSpy }],
    });

    const ok = printHtmlDocument('<html><body><img src="data:image/png;base64,AA==" /></body></html>', {
      windowObj: env.win,
      documentObj: env.doc,
    });

    expect(ok).toBe(true);
    expect(decodeSpy).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => {
      expect(env.printSpy).toHaveBeenCalledTimes(1);
    });

    cleanupActiveStandalonePrint(env.doc);
  });

  it('contains zero window.open calls across all print export modules', () => {
    const exporterFiles = [
      'src/domain/trainingProofExport.ts',
      'src/domain/efficiencyReportExport.ts',
      'src/domain/billingSyncExport.ts',
    ];
    for (const relPath of exporterFiles) {
      const content = readFileSync(resolve(process.cwd(), relPath), 'utf8');
      expect(content).not.toContain('window.open(');
      expect(content).not.toContain("noopener,noreferrer");
    }
  });
});
