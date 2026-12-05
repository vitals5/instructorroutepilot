import { inflateRawSync } from 'node:zlib';

export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 1000;
export const MAX_IMPORT_COLUMNS = 80;
export const MAX_XLSX_UNCOMPRESSED_BYTES = 25 * 1024 * 1024;

export type SupportedDelimiter = ';' | ',' | '\t';

export interface ParsedSpreadsheetResult {
  fileFormat: 'csv' | 'xlsx';
  detectedEncoding: string;
  detectedDelimiter: SupportedDelimiter | null;
  sheetNames: string[];
  selectedSheetName: string | null;
  detectedHeaderRowIndex: number;
  rawRowCount: number;
  headers: string[];
  dataRows: string[][];
}

/**
 * Strips disallowed ASCII control characters from imported cell values while preserving spaces and line breaks.
 */
export function sanitizeImportCellText(raw: string, maxLen = 500): string {
  const cleaned = raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen).trim() : cleaned;
}

/**
 * Neutralizes CSV/Excel formula injection (=, +, -, @, TAB, CR) before quoting and escaping cells.
 */
export function escapeCsvExportCellSafe(value: unknown, delimiter = ';'): string {
  let raw = String(value ?? '').replace(/\r?\n/g, ' ');
  if (/^[=+\-@\t\r]/.test(raw.trimStart())) {
    raw = `'${raw}`;
  }
  const needsQuotes =
    raw.includes(delimiter) ||
    raw.includes('"') ||
    raw.includes('\n') ||
    raw.includes('\r') ||
    raw.includes(',');
  if (needsQuotes) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

/**
 * Decodes a CSV buffer using BOM detection first, strict UTF-8 second, and Windows-1252 fallback.
 */
export function decodeCsvBuffer(buf: Buffer): { text: string; encoding: string } {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return {
      text: new TextDecoder('utf-8').decode(buf.subarray(3)),
      encoding: 'utf-8-bom',
    };
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return {
      text: new TextDecoder('utf-16le').decode(buf.subarray(2)),
      encoding: 'utf-16le',
    };
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.allocUnsafe(buf.length - 2);
    for (let i = 2; i + 1 < buf.length; i += 2) {
      swapped[i - 2] = buf[i + 1];
      swapped[i - 1] = buf[i];
    }
    return {
      text: new TextDecoder('utf-16le').decode(swapped),
      encoding: 'utf-16be',
    };
  }

  try {
    const strictUtf8 = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    return { text: strictUtf8, encoding: 'utf-8' };
  } catch {
    return {
      text: new TextDecoder('windows-1252').decode(buf),
      encoding: 'windows-1252',
    };
  }
}

function countDelimitersOutsideQuotes(line: string, delimiter: SupportedDelimiter): number {
  let count = 0;
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes && ch === delimiter) {
      count += 1;
    }
  }
  return count;
}

/**
 * Automatically detects the most consistent column delimiter (';', ',', or '\t') across the first 15 lines.
 */
export function detectCsvDelimiter(text: string): SupportedDelimiter {
  const sampleLines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .slice(0, 15);

  if (sampleLines.length === 0) return ';';

  const candidates: SupportedDelimiter[] = [';', ',', '\t'];
  let best: SupportedDelimiter = ';';
  let bestScore = -1;

  for (const cand of candidates) {
    const counts = sampleLines.map((l) => countDelimitersOutsideQuotes(l, cand));
    const maxCount = Math.max(...counts);
    if (maxCount === 0) continue;
    const totalCount = counts.reduce((sum, c) => sum + c, 0);
    const linesWithDelimiter = counts.filter((c) => c > 0).length;
    const score = linesWithDelimiter * 100 + totalCount;
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }
  return best;
}

/**
 * Parses CSV text following RFC 4180 quotes/escapes while trimming empty rows.
 */
export function parseCsvText(
  text: string,
  delimiter: SupportedDelimiter,
): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentCell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentCell += ch;
      }
      continue;
    }

    if (ch === '"') {
      if (currentCell.length === 0) {
        inQuotes = true;
      } else {
        currentCell += '"';
      }
      continue;
    }

    if (ch === delimiter) {
      currentRow.push(sanitizeImportCellText(currentCell));
      currentCell = '';
      if (currentRow.length > MAX_IMPORT_COLUMNS) {
        throw new Error(`Zu viele Spalten in der Datei (maximal ${MAX_IMPORT_COLUMNS} erlaubt).`);
      }
      continue;
    }

    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') {
        i += 1;
      }
      currentRow.push(sanitizeImportCellText(currentCell));
      currentCell = '';
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      continue;
    }

    currentCell += ch;
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(sanitizeImportCellText(currentCell));
    if (currentRow.some((cell) => cell.length > 0)) {
      rows.push(currentRow);
    }
  }

  return rows;
}

interface ZipEntryMeta {
  filename: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

function readZipEntries(buf: Buffer): Map<string, Buffer> {
  // Locate End of Central Directory (PK\x05\x06) scanning backwards from end (max comment 65535 + 22)
  const minPos = Math.max(0, buf.length - 65_557);
  let eocdOffset = -1;
  for (let pos = buf.length - 22; pos >= minPos; pos -= 1) {
    if (buf.readUInt32LE(pos) === 0x06054b50) {
      eocdOffset = pos;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Die .xlsx-Datei ist beschädigt oder kein gültiges ZIP-Archiv.');
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = buf.readUInt32LE(eocdOffset + 16);
  const entriesMeta: ZipEntryMeta[] = [];

  let cursor = centralDirOffset;
  for (let idx = 0; idx < totalEntries; idx += 1) {
    if (cursor + 46 > buf.length || buf.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('Ungültiges ZIP-Inhaltsverzeichnis in der .xlsx-Datei.');
    }
    const compressionMethod = buf.readUInt16LE(cursor + 10);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const uncompressedSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const localHeaderOffset = buf.readUInt32LE(cursor + 42);
    const filename = buf
      .subarray(cursor + 46, cursor + 46 + nameLen)
      .toString('utf8')
      .replace(/^\/+/, '');
    entriesMeta.push({
      filename,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    cursor += 46 + nameLen + extraLen + commentLen;
  }

  let totalDecompressed = 0;
  const files = new Map<string, Buffer>();

  for (const meta of entriesMeta) {
    // Only decompress XML/rels parts needed for XLSX parsing to save RAM
    const lower = meta.filename.toLowerCase();
    if (!lower.endsWith('.xml') && !lower.endsWith('.rels')) continue;
    if (meta.uncompressedSize > MAX_XLSX_UNCOMPRESSED_BYTES) {
      throw new Error('Die entpackte .xlsx-Tabelle überschreitet das Sicherheitslimit von 25 MB.');
    }

    const lho = meta.localHeaderOffset;
    if (lho + 30 > buf.length || buf.readUInt32LE(lho) !== 0x04034b50) {
      throw new Error(`Ungültiger ZIP-Eintrag (${meta.filename}) in der .xlsx-Datei.`);
    }
    const localNameLen = buf.readUInt16LE(lho + 26);
    const localExtraLen = buf.readUInt16LE(lho + 28);
    const dataStart = lho + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + meta.compressedSize;
    if (dataEnd > buf.length) {
      throw new Error(`Abgeschnittene Daten in .xlsx-Eintrag (${meta.filename}).`);
    }

    const slice = buf.subarray(dataStart, dataEnd);
    let output: Buffer;
    if (meta.compressionMethod === 0) {
      output = Buffer.from(slice);
    } else if (meta.compressionMethod === 8) {
      const remainingBudget = MAX_XLSX_UNCOMPRESSED_BYTES - totalDecompressed;
      if (remainingBudget <= 0) {
        throw new Error('Die entpackte .xlsx-Datei überschreitet das maximale Größenlimit.');
      }
      output = inflateRawSync(slice, { maxOutputLength: remainingBudget });
    } else {
      throw new Error(
        `Nicht unterstützte ZIP-Komprimierungsmethode (${meta.compressionMethod}) in der .xlsx-Datei.`,
      );
    }

    totalDecompressed += output.length;
    if (totalDecompressed > MAX_XLSX_UNCOMPRESSED_BYTES) {
      throw new Error('Die entpackte .xlsx-Datei überschreitet das maximale Größenlimit.');
    }
    files.set(meta.filename, output);
  }

  return files;
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_m, dec: string) =>
      String.fromCodePoint(parseInt(dec, 10)),
    )
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function extractXmlAttributes(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([A-Za-z0-9_:-]+)\s*=\s*"([^"]*)"/g;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(attrText)) !== null) {
    attrs[m[1]] = decodeXmlEntities(m[2]);
  }
  return attrs;
}

function columnRefToIndex(cellRef: string): number {
  const match = /^([A-Za-z]+)\d+$/.exec(cellRef.trim());
  if (!match) return -1;
  const letters = match[1].toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i += 1) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return col - 1;
}

function parseSharedStringsXml(xml: string): string[] {
  const strings: string[] = [];
  const siRe = /<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g;
  let siMatch: RegExpExecArray | null;
  while ((siMatch = siRe.exec(xml)) !== null) {
    const inner = siMatch[1].replace(/<rPh(?:\s[^>]*)?>[\s\S]*?<\/rPh>/g, '');
    const tRe = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
    let combined = '';
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tRe.exec(inner)) !== null) {
      combined += decodeXmlEntities(tMatch[1]);
    }
    strings.push(sanitizeImportCellText(combined));
  }
  return strings;
}

function parseWorksheetXml(xml: string, sharedStrings: string[]): string[][] {
  const rows: string[][] = [];
  const rowRe = /<row(?:\s[^>]*)?>([\s\S]*?)<\/row>/g;
  let rowMatch: RegExpExecArray | null;

  while ((rowMatch = rowRe.exec(xml)) !== null) {
    const rowBody = rowMatch[1];
    const rowCells: string[] = [];
    let fallbackCol = 0;
    const cellRe = /<c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cellMatch: RegExpExecArray | null;

    while ((cellMatch = cellRe.exec(rowBody)) !== null) {
      const attrs = extractXmlAttributes(cellMatch[1] ?? '');
      const body = cellMatch[2] ?? '';
      let colIdx = attrs.r ? columnRefToIndex(attrs.r) : fallbackCol;
      if (colIdx < 0) colIdx = fallbackCol;
      fallbackCol = colIdx + 1;
      if (colIdx >= MAX_IMPORT_COLUMNS) continue;

      const cellType = attrs.t ?? '';
      let value = '';

      if (cellType === 'inlineStr') {
        const cleanBody = body.replace(/<rPh(?:\s[^>]*)?>[\s\S]*?<\/rPh>/g, '');
        const tRe = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
        let tMatch: RegExpExecArray | null;
        while ((tMatch = tRe.exec(cleanBody)) !== null) {
          value += decodeXmlEntities(tMatch[1]);
        }
      } else {
        const vMatch = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(body);
        const rawV = vMatch ? decodeXmlEntities(vMatch[1]) : '';
        if (cellType === 's') {
          const sIdx = Number.parseInt(rawV, 10);
          value = Number.isInteger(sIdx) && sharedStrings[sIdx] !== undefined ? sharedStrings[sIdx] : '';
        } else if (cellType === 'b') {
          value = rawV === '1' ? 'true' : 'false';
        } else {
          value = rawV;
        }
      }

      rowCells[colIdx] = sanitizeImportCellText(value);
    }

    for (let i = 0; i < rowCells.length; i += 1) {
      if (rowCells[i] === undefined) rowCells[i] = '';
    }
    if (rowCells.some((c) => c.length > 0)) {
      rows.push(rowCells);
    }
  }

  return rows;
}

function resolveWorkbookSheets(files: Map<string, Buffer>): Array<{ name: string; path: string }> {
  const workbookXml = files.get('xl/workbook.xml')?.toString('utf8') ?? '';
  const relsXml = files.get('xl/_rels/workbook.xml.rels')?.toString('utf8') ?? '';

  const targetByRelId = new Map<string, string>();
  const relRe = /<Relationship\s+([^>]*?)\/>/g;
  let relMatch: RegExpExecArray | null;
  while ((relMatch = relRe.exec(relsXml)) !== null) {
    const attrs = extractXmlAttributes(relMatch[1]);
    if (attrs.Id && attrs.Target) {
      const normalizedTarget = attrs.Target.startsWith('/')
        ? attrs.Target.slice(1)
        : attrs.Target.startsWith('xl/')
          ? attrs.Target
          : `xl/${attrs.Target.replace(/^\.\//, '')}`;
      targetByRelId.set(attrs.Id, normalizedTarget);
    }
  }

  const sheets: Array<{ name: string; path: string }> = [];
  const sheetRe = /<sheet\s+([^>]*?)\/>/g;
  let sheetMatch: RegExpExecArray | null;
  let seq = 1;
  while ((sheetMatch = sheetRe.exec(workbookXml)) !== null) {
    const attrs = extractXmlAttributes(sheetMatch[1]);
    const name = attrs.name || `Tabelle ${seq}`;
    const rid = attrs['r:id'] ?? attrs.id ?? '';
    const relTarget = targetByRelId.get(rid);
    const fallbackPath = `xl/worksheets/sheet${seq}.xml`;
    const resolvedPath =
      relTarget && files.has(relTarget)
        ? relTarget
        : files.has(fallbackPath)
          ? fallbackPath
          : '';
    if (resolvedPath) {
      sheets.push({ name, path: resolvedPath });
    }
    seq += 1;
  }

  if (sheets.length > 0) return sheets;

  // Fallback: enumerate xl/worksheets/sheet*.xml directly
  return Array.from(files.keys())
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
    .sort()
    .map((path, idx) => ({ name: `Tabelle ${idx + 1}`, path }));
}

export function parseXlsxBuffer(
  buf: Buffer,
  preferredSheetName?: string,
): {
  rawRows: string[][];
  sheetNames: string[];
  selectedSheetName: string;
} {
  if (
    buf.length >= 4 &&
    buf[0] === 0xd0 &&
    buf[1] === 0xcf &&
    buf[2] === 0x11 &&
    buf[3] === 0xe0
  ) {
    throw new Error(
      'Das veraltete Binärformat .xls wird nicht unterstützt. Bitte exportieren Sie die Datei als .xlsx oder .csv.',
    );
  }

  const files = readZipEntries(buf);
  const sheets = resolveWorkbookSheets(files);
  if (sheets.length === 0) {
    throw new Error('In der .xlsx-Datei wurde kein gültiges Tabellenblatt gefunden.');
  }

  const selected =
    (preferredSheetName ? sheets.find((s) => s.name === preferredSheetName) : undefined) ??
    sheets[0];

  const sharedStringsBuffer = files.get('xl/sharedStrings.xml');
  const sharedStrings = sharedStringsBuffer
    ? parseSharedStringsXml(sharedStringsBuffer.toString('utf8'))
    : [];

  const sheetXml = files.get(selected.path)?.toString('utf8') ?? '';
  if (!sheetXml) {
    throw new Error(`Das Tabellenblatt „${selected.name}“ konnte nicht gelesen werden.`);
  }

  return {
    rawRows: parseWorksheetXml(sheetXml, sharedStrings),
    sheetNames: sheets.map((s) => s.name),
    selectedSheetName: selected.name,
  };
}

/**
 * Finds the most likely column header row index, automatically skipping leading title/export-meta rows.
 */
export function detectHeaderRowIndex(rawRows: string[][]): number {
  const limit = Math.min(rawRows.length, 8);
  let bestIdx = 0;
  let bestScore = -1;

  for (let i = 0; i < limit; i += 1) {
    const row = rawRows[i];
    const nonEmpty = row.map((c) => c.trim()).filter(Boolean);
    if (nonEmpty.length === 0) continue;

    const looksLikeData = nonEmpty.filter(
      (c) =>
        /@/.test(c) ||
        /^\d+$/.test(c) ||
        /^\d{5}$/.test(c) ||
        /^\d{2}\.\d{2}\.\d{4}$/.test(c),
    ).length;

    const headerKeywordHits = nonEmpty.filter((c) =>
      /name|vorname|nachname|mail|telefon|phone|handy|mobil|straße|strasse|plz|ort|stadt|adresse|klasse|überland|ueberland|autobahn|nacht|übung|uebung|stunden|filiale|notiz|fahrlehrer/i.test(
        c,
      ),
    ).length;

    const score =
      nonEmpty.length * 10 +
      headerKeywordHits * 40 -
      looksLikeData * 35 -
      (nonEmpty.length === 1 ? 50 : 0);

    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  return bestIdx;
}

function padRow(row: string[], width: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < width; i += 1) {
    out.push(row[i] ?? '');
  }
  return out;
}

export function buildNormalizedSpreadsheet(params: {
  rawRows: string[][];
  fileFormat: 'csv' | 'xlsx';
  detectedEncoding: string;
  detectedDelimiter: SupportedDelimiter | null;
  sheetNames: string[];
  selectedSheetName: string | null;
  requestedHeaderRowIndex?: number;
}): ParsedSpreadsheetResult {
  const { rawRows } = params;
  if (rawRows.length === 0) {
    throw new Error('Die hochgeladene Datei enthält keine verwertbaren Zeilen.');
  }

  const autoHeaderIdx = detectHeaderRowIndex(rawRows);
  const headerIdx =
    params.requestedHeaderRowIndex !== undefined &&
    params.requestedHeaderRowIndex >= 0 &&
    params.requestedHeaderRowIndex < rawRows.length
      ? params.requestedHeaderRowIndex
      : autoHeaderIdx;

  const width = Math.min(
    MAX_IMPORT_COLUMNS,
    Math.max(
      1,
      rawRows[headerIdx]?.length ?? 1,
      ...rawRows.slice(headerIdx).map((r) => r.length),
    ),
  );

  const rawHeaders = padRow(rawRows[headerIdx] ?? [], width);
  const headers = rawHeaders.map((h, idx) => h.trim() || `Spalte ${idx + 1}`);

  const dataRows = rawRows
    .slice(headerIdx + 1)
    .map((r) => padRow(r, width))
    .filter((r) => r.some((cell) => cell.trim().length > 0));

  if (dataRows.length === 0) {
    throw new Error('Unterhalb der Kopfzeile wurden keine Schülerzeilen gefunden.');
  }
  if (dataRows.length > MAX_IMPORT_ROWS) {
    throw new Error(
      `Die Datei enthält ${dataRows.length} Schülerzeilen (maximal ${MAX_IMPORT_ROWS} pro Importlauf erlaubt). Bitte teilen Sie den Import auf.`,
    );
  }

  return {
    fileFormat: params.fileFormat,
    detectedEncoding: params.detectedEncoding,
    detectedDelimiter: params.detectedDelimiter,
    sheetNames: params.sheetNames,
    selectedSheetName: params.selectedSheetName,
    detectedHeaderRowIndex: headerIdx,
    rawRowCount: rawRows.length,
    headers,
    dataRows,
  };
}

export function parseSpreadsheetBuffer(
  buf: Buffer,
  filename: string,
  options?: {
    delimiterOverride?: SupportedDelimiter | 'auto';
    sheetName?: string;
    headerRowIndex?: number;
  },
): ParsedSpreadsheetResult {
  if (buf.length === 0) {
    throw new Error('Die hochgeladene Datei ist leer.');
  }
  if (buf.length > MAX_IMPORT_FILE_BYTES) {
    throw new Error('Die Datei überschreitet das Größenlimit von 5 MB.');
  }

  const lowerName = filename.trim().toLowerCase();
  const looksLikeZip =
    buf.length >= 4 &&
    buf[0] === 0x50 &&
    buf[1] === 0x4b &&
    (buf[2] === 0x03 || buf[2] === 0x05);
  const looksLikeOle2 =
    buf.length >= 4 &&
    buf[0] === 0xd0 &&
    buf[1] === 0xcf &&
    buf[2] === 0x11 &&
    buf[3] === 0xe0;

  if (lowerName.endsWith('.xls')) {
    throw new Error(
      'Das veraltete Format .xls wird nicht unterstützt. Bitte als .xlsx oder .csv speichern.',
    );
  }

  if (lowerName.endsWith('.xlsx') || looksLikeZip || looksLikeOle2) {
    const xlsx = parseXlsxBuffer(buf, options?.sheetName);
    return buildNormalizedSpreadsheet({
      rawRows: xlsx.rawRows,
      fileFormat: 'xlsx',
      detectedEncoding: 'xlsx-utf8',
      detectedDelimiter: null,
      sheetNames: xlsx.sheetNames,
      selectedSheetName: xlsx.selectedSheetName,
      requestedHeaderRowIndex: options?.headerRowIndex,
    });
  }

  const { text, encoding } = decodeCsvBuffer(buf);
  const delimiter =
    options?.delimiterOverride && options.delimiterOverride !== 'auto'
      ? options.delimiterOverride
      : detectCsvDelimiter(text);
  const rawRows = parseCsvText(text, delimiter);

  return buildNormalizedSpreadsheet({
    rawRows,
    fileFormat: 'csv',
    detectedEncoding: encoding,
    detectedDelimiter: delimiter,
    sheetNames: [],
    selectedSheetName: null,
    requestedHeaderRowIndex: options?.headerRowIndex,
  });
}

export function buildSampleStudentCsv(): string {
  const header = [
    'Vorname',
    'Nachname',
    'E-Mail',
    'Telefon',
    'Straße und Hausnummer',
    'PLZ',
    'Ort',
    'Führerscheinklasse',
    'Übungsstunden (45 Min.)',
    'Überland',
    'Autobahn',
    'Nacht',
    'Klassen-Sonderfahrten',
    'Std./Woche',
    'Max. Blockgröße',
    'Filiale',
    'Status',
    'Notiz',
  ].join(';');

  const rows = [
    [
      'Max',
      'Muster',
      'max.muster@example.invalid',
      '0170 1112233',
      'Bahnhofstraße 12',
      '94315',
      'Straubing',
      'B197',
      '6',
      '2',
      '0',
      '0',
      '0',
      '2',
      '2',
      '',
      'aktiv',
      'Vormittags flexibel',
    ],
    [
      'Anna',
      'Beispiel',
      '',
      '0171 9988776',
      'Stadtplatz 4',
      '94315',
      'Straubing',
      'B',
      '3',
      '0',
      '0',
      '0',
      '0',
      '2',
      '2',
      '',
      'aktiv',
      'Schülerin ohne E-Mail (Nur Planung)',
    ],
  ];

  const encodedRows = rows.map((r) =>
    r.map((cell) => escapeCsvExportCellSafe(cell, ';')).join(';'),
  );
  return `\uFEFF${[header, ...encodedRows].join('\r\n')}`;
}
