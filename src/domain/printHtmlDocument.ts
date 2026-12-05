export const STANDALONE_PRINT_ROOT_ID = 'irp-standalone-print-root';
export const STANDALONE_PRINT_STYLE_ID = 'irp-standalone-print-style';
export const STANDALONE_PRINT_BODY_CLASS = 'irp-printing-standalone';

const DEFAULT_PAGE_RULE = '@page { size: A4 portrait; margin: 12mm; }';

export interface PrintImageElementLike {
  complete?: boolean;
  naturalWidth?: number;
  decode?: () => Promise<void>;
  addEventListener?: (type: string, listener: () => void, options?: { once?: boolean }) => void;
}

export interface PrintElementLike {
  id: string;
  textContent: string | null;
  innerHTML: string;
  parentNode: { removeChild: (child: PrintElementLike) => unknown } | null;
  classList?: {
    add: (...tokens: string[]) => void;
    remove: (...tokens: string[]) => void;
  };
  setAttribute?: (name: string, value: string) => void;
  remove?: () => void;
  querySelectorAll?: (selector: string) => ArrayLike<PrintImageElementLike>;
}

export interface PrintMediaQueryListLike {
  matches: boolean;
  addEventListener?: (type: 'change', listener: (event: { matches: boolean }) => void) => void;
  removeEventListener?: (type: 'change', listener: (event: { matches: boolean }) => void) => void;
  addListener?: (listener: (event: { matches: boolean }) => void) => void;
  removeListener?: (listener: (event: { matches: boolean }) => void) => void;
}

export interface PrintDocumentLike {
  title: string;
  visibilityState?: string;
  head: { appendChild: (node: PrintElementLike) => unknown } | null;
  body:
    | ({
        appendChild: (node: PrintElementLike) => unknown;
        classList: {
          add: (...tokens: string[]) => void;
          remove: (...tokens: string[]) => void;
        };
      } & Record<string, unknown>)
    | null;
  createElement: (tagName: string) => PrintElementLike;
  getElementById: (id: string) => PrintElementLike | null;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

export interface PrintWindowLike {
  print?: () => void;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
  matchMedia?: (query: string) => PrintMediaQueryListLike;
  setTimeout?: (handler: () => void, timeout?: number) => ReturnType<typeof setTimeout>;
  clearTimeout?: (handle: ReturnType<typeof setTimeout>) => void;
}

export interface StandalonePrintParts {
  title: string;
  styles: string;
  bodyHtml: string;
}

let activeCleanup: (() => void) | null = null;

function decodeBasicHtmlEntities(value: string): string {
  const entities: Record<string, string> = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
  };
  return value.replace(/&(amp|lt|gt|quot|#39);/g, (m) => entities[m] ?? m);
}

/**
 * Strips inline and external <script> blocks from standalone print HTML documents.
 */
export function stripScriptTags(html: string): string {
  return html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
}

/**
 * Extracts <title>, <style> contents, and sanitized <body> inner HTML from a full HTML document.
 */
export function extractStandalonePrintParts(html: string): StandalonePrintParts {
  const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeBasicHtmlEntities(titleMatch[1]).trim() : '';

  const styleChunks: string[] = [];
  const styleRegex = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  let styleMatch: RegExpExecArray | null;
  while ((styleMatch = styleRegex.exec(html)) !== null) {
    if (styleMatch[1].trim()) {
      styleChunks.push(styleMatch[1]);
    }
  }
  const styles = styleChunks.join('\n');

  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  const rawBody = bodyMatch ? bodyMatch[1] : html;
  const bodyHtml = stripScriptTags(rawBody).trim();

  return { title, styles, bodyHtml };
}

/**
 * Unwraps nested @media print { ... } blocks using a balanced-brace scan so rules apply cleanly inside our wrapper.
 */
function unwrapMediaPrintBlocks(css: string): string {
  let result = css;
  const mediaPrintRegex = /@media\s+print\s*\{/i;

  while (true) {
    const match = mediaPrintRegex.exec(result);
    if (!match) break;

    const openBraceIdx = match.index + match[0].length - 1;
    let depth = 0;
    let closeBraceIdx = -1;
    let quote: '"' | "'" | null = null;

    for (let i = openBraceIdx; i < result.length; i += 1) {
      const ch = result[i];
      if (quote) {
        if (ch === '\\') {
          i += 1;
          continue;
        }
        if (ch === quote) {
          quote = null;
        }
        continue;
      }

      if (ch === '"' || ch === "'") {
        quote = ch;
        continue;
      }

      if (ch === '{') {
        depth += 1;
      } else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          closeBraceIdx = i;
          break;
        }
      }
    }

    if (closeBraceIdx === -1) {
      break;
    }

    const innerCss = result.slice(openBraceIdx + 1, closeBraceIdx);
    result = `${result.slice(0, match.index)}${innerCss}${result.slice(closeBraceIdx + 1)}`;
  }

  return result;
}

/**
 * Builds screen-hidden, print-isolated CSS with @page portrait override and scoped document rules.
 */
export function buildScopedStandalonePrintCss(rawStyles: string): string {
  const pageRules: string[] = [];
  const withoutPageRules = rawStyles.replace(/@page\s*\{[^}]*\}/gi, (match) => {
    pageRules.push(match.trim());
    return '';
  });

  const effectivePageRules = pageRules.length > 0 ? pageRules : [DEFAULT_PAGE_RULE];
  const pageRulesJoined = effectivePageRules.join('\n');

  const unwrapped = unwrapMediaPrintBlocks(withoutPageRules);
  const scopedBodyCss = unwrapped
    .replace(
      /(^|[\n};]\s*)\*(?=\s*\{)/g,
      `$1#${STANDALONE_PRINT_ROOT_ID}, #${STANDALONE_PRINT_ROOT_ID} *`,
    )
    .replace(/(^|[\n};,]\s*)body(?=\s*[{,:])/gi, `$1#${STANDALONE_PRINT_ROOT_ID}`)
    .trim();

  return `#${STANDALONE_PRINT_ROOT_ID} { display: none; }
${pageRulesJoined}
@media print {
${pageRulesJoined}
html, body.${STANDALONE_PRINT_BODY_CLASS} {
  height: auto !important;
  min-height: 0 !important;
  overflow: visible !important;
  margin: 0 !important;
  padding: 0 !important;
  background: #ffffff !important;
  color: #0f172a !important;
  -webkit-print-color-adjust: exact !important;
  print-color-adjust: exact !important;
}
body.${STANDALONE_PRINT_BODY_CLASS} > *:not(#${STANDALONE_PRINT_ROOT_ID}) {
  display: none !important;
}
body.${STANDALONE_PRINT_BODY_CLASS} > #${STANDALONE_PRINT_ROOT_ID} {
  display: block !important;
  position: static !important;
  width: 100% !important;
  max-width: none !important;
  margin: 0 !important;
  padding: 0 !important;
  background: #ffffff !important;
  color: #0f172a !important;
}
#${STANDALONE_PRINT_ROOT_ID} h1,
#${STANDALONE_PRINT_ROOT_ID} h2,
#${STANDALONE_PRINT_ROOT_ID} h3,
#${STANDALONE_PRINT_ROOT_ID} strong,
#${STANDALONE_PRINT_ROOT_ID} b {
  font-weight: 700;
}
#${STANDALONE_PRINT_ROOT_ID} thead {
  display: table-header-group;
}
#${STANDALONE_PRINT_ROOT_ID} tr {
  break-inside: avoid;
  page-break-inside: avoid;
}
${scopedBodyCss}
}`;
}

function removeElementSafely(el: PrintElementLike | null | undefined): void {
  if (!el) return;
  if (typeof el.remove === 'function') {
    el.remove();
    return;
  }
  el.parentNode?.removeChild(el);
}

/**
 * Tears down any active in-page print mount, listeners, timers, and title override.
 */
export function cleanupActiveStandalonePrint(documentObj?: PrintDocumentLike): void {
  if (activeCleanup) {
    const fn = activeCleanup;
    activeCleanup = null;
    fn();
  }

  const doc =
    documentObj ??
    (typeof document !== 'undefined' ? (document as unknown as PrintDocumentLike) : undefined);
  if (!doc) return;

  removeElementSafely(doc.getElementById(STANDALONE_PRINT_STYLE_ID));
  removeElementSafely(doc.getElementById(STANDALONE_PRINT_ROOT_ID));
  doc.body?.classList?.remove(STANDALONE_PRINT_BODY_CLASS);
}

function waitForImageReady(img: PrintImageElementLike): Promise<void> {
  if (img.complete && (img.naturalWidth === undefined || img.naturalWidth > 0)) {
    return Promise.resolve();
  }
  if (typeof img.decode === 'function') {
    return img.decode().catch(() => undefined);
  }
  if (img.complete) {
    return Promise.resolve();
  }
  const addEventListener = img.addEventListener;
  if (typeof addEventListener === 'function') {
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        resolve();
      };
      addEventListener.call(img, 'load', finish, { once: true });
      addEventListener.call(img, 'error', finish, { once: true });
    });
  }
  return Promise.resolve();
}

/**
 * Prints a standalone HTML A4 document in-place without opening a blank/blocked popup tab.
 */
export function printHtmlDocument(
  html: string,
  options?: { windowObj?: PrintWindowLike; documentObj?: PrintDocumentLike },
): boolean {
  const win =
    options?.windowObj ??
    (typeof window !== 'undefined' ? (window as unknown as PrintWindowLike) : undefined);
  const doc =
    options?.documentObj ??
    (typeof document !== 'undefined' ? (document as unknown as PrintDocumentLike) : undefined);

  if (!win || !doc || !doc.head || !doc.body || typeof win.print !== 'function') {
    return false;
  }

  cleanupActiveStandalonePrint(doc);

  const { title, styles, bodyHtml } = extractStandalonePrintParts(html);
  const styleEl = doc.createElement('style');
  styleEl.id = STANDALONE_PRINT_STYLE_ID;
  styleEl.textContent = buildScopedStandalonePrintCss(styles);
  doc.head.appendChild(styleEl);

  const rootEl = doc.createElement('div');
  rootEl.id = STANDALONE_PRINT_ROOT_ID;
  rootEl.setAttribute?.('aria-hidden', 'true');
  rootEl.innerHTML = bodyHtml;
  doc.body.appendChild(rootEl);

  const previousTitle = doc.title ?? '';
  if (title) {
    doc.title = title;
  }
  doc.body.classList.add(STANDALONE_PRINT_BODY_CLASS);

  const setTimeoutFn = (win.setTimeout ?? setTimeout).bind(
    win.setTimeout ? win : globalThis,
  ) as (handler: () => void, timeout?: number) => ReturnType<typeof setTimeout>;
  const clearTimeoutFn = (win.clearTimeout ?? clearTimeout).bind(
    win.clearTimeout ? win : globalThis,
  ) as (handle: ReturnType<typeof setTimeout>) => void;

  let cleanedUp = false;
  let sawHiddenOrBlur = false;
  let focusCleanupTimer: ReturnType<typeof setTimeout> | null = null;
  let failsafeTimer: ReturnType<typeof setTimeout> | null = null;
  let mediaQueryList: PrintMediaQueryListLike | null = null;
  let wasPrintMediaMatching = false;

  const scheduleDelayedCleanup = () => {
    if (cleanedUp) return;
    if (focusCleanupTimer !== null) {
      clearTimeoutFn(focusCleanupTimer);
    }
    focusCleanupTimer = setTimeoutFn(() => cleanup(), 1500);
  };

  const onAfterPrint = () => cleanup();

  const onMediaChange = (event: { matches: boolean }) => {
    if (event.matches) {
      wasPrintMediaMatching = true;
    } else if (wasPrintMediaMatching) {
      cleanup();
    }
  };

  const onVisibilityChange = () => {
    if (doc.visibilityState === 'hidden') {
      sawHiddenOrBlur = true;
    } else if (sawHiddenOrBlur && doc.visibilityState === 'visible') {
      scheduleDelayedCleanup();
    }
  };

  const onBlur = () => {
    sawHiddenOrBlur = true;
  };

  const onFocus = () => {
    if (sawHiddenOrBlur) {
      scheduleDelayedCleanup();
    }
  };

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    if (activeCleanup === cleanup) {
      activeCleanup = null;
    }

    win.removeEventListener?.('afterprint', onAfterPrint);
    win.removeEventListener?.('blur', onBlur);
    win.removeEventListener?.('focus', onFocus);
    doc.removeEventListener?.('visibilitychange', onVisibilityChange);

    if (mediaQueryList) {
      if (typeof mediaQueryList.removeEventListener === 'function') {
        mediaQueryList.removeEventListener('change', onMediaChange);
      } else {
        mediaQueryList.removeListener?.(onMediaChange);
      }
    }

    if (focusCleanupTimer !== null) {
      clearTimeoutFn(focusCleanupTimer);
      focusCleanupTimer = null;
    }
    if (failsafeTimer !== null) {
      clearTimeoutFn(failsafeTimer);
      failsafeTimer = null;
    }

    if (title) {
      doc.title = previousTitle;
    }
    doc.body?.classList?.remove(STANDALONE_PRINT_BODY_CLASS);
    removeElementSafely(styleEl);
    removeElementSafely(rootEl);
  };

  activeCleanup = cleanup;

  win.addEventListener?.('afterprint', onAfterPrint);
  doc.addEventListener?.('visibilitychange', onVisibilityChange);
  win.addEventListener?.('blur', onBlur);
  win.addEventListener?.('focus', onFocus);

  if (typeof win.matchMedia === 'function') {
    mediaQueryList = win.matchMedia('print');
    if (mediaQueryList) {
      wasPrintMediaMatching = Boolean(mediaQueryList.matches);
      if (typeof mediaQueryList.addEventListener === 'function') {
        mediaQueryList.addEventListener('change', onMediaChange);
      } else {
        mediaQueryList.addListener?.(onMediaChange);
      }
    }
  }

  failsafeTimer = setTimeoutFn(() => cleanup(), 120_000);

  const imgs =
    typeof rootEl.querySelectorAll === 'function' ? Array.from(rootEl.querySelectorAll('img')) : [];
  const pendingImages = imgs.filter(
    (img) => !img.complete || (img.naturalWidth !== undefined && img.naturalWidth === 0),
  );

  if (pendingImages.length === 0) {
    try {
      win.print();
      return true;
    } catch {
      cleanup();
      return false;
    }
  }

  const imageReadyPromise = Promise.all(pendingImages.map((img) => waitForImageReady(img)));
  const maxWaitPromise = new Promise<void>((resolve) => {
    setTimeoutFn(() => resolve(), 300);
  });

  void Promise.race([imageReadyPromise, maxWaitPromise]).then(() => {
    if (cleanedUp) return;
    try {
      win.print?.();
    } catch {
      cleanup();
    }
  });

  return true;
}

/**
 * Triggers a clean script-free HTML file download (useful as mobile fallback or offline archive).
 */
export function downloadHtmlDocument(html: string, filename: string): boolean {
  if (
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof Blob === 'undefined' ||
    !document.body
  ) {
    return false;
  }

  const cleanHtml = stripScriptTags(html);
  const blob = new Blob([cleanHtml], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return true;
}
