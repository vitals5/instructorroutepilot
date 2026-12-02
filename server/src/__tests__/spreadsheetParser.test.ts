import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  buildSampleStudentCsv,
  decodeCsvBuffer,
  detectCsvDelimiter,
  escapeCsvExportCellSafe,
  parseCsvText,
  parseSpreadsheetBuffer,
} from '../services/spreadsheetParser.js';

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildTestZip(entries: Array<{ name: string; content: string; deflate?: boolean }>): Buffer {
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const rawBuf = Buffer.from(entry.content, 'utf8');
    const useDeflate = entry.deflate !== false;
    const compBuf = useDeflate ? deflateRawSync(rawBuf) : rawBuf;
    const method = useDeflate ? 8 : 0;
    const checksum = crc32(rawBuf);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(compBuf.length, 18);
    local.writeUInt32LE(rawBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(compBuf.length, 20);
    central.writeUInt32LE(rawBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);

    localChunks.push(local, compBuf);
    centralChunks.push(central);
    offset += local.length + compBuf.length;
  }

  const centralSize = centralChunks.reduce((sum, b) => sum + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, ...centralChunks, eocd]);
}

describe('spreadsheetParser (CSV, Windows-1252, XLSX ZIP & CSV-injection)', () => {
  it('decodes UTF-8 BOM, UTF-8, and German Windows-1252 CSVs preserving umlauts and ß', () => {
    // "Müller;Straße 12;Übungsstunden" encoded in Windows-1252
    const win1252Bytes = Buffer.from([
      0x4d, 0xfc, 0x6c, 0x6c, 0x65, 0x72, 0x3b,
      0x53, 0x74, 0x72, 0x61, 0xdf, 0x65, 0x20, 0x31, 0x32, 0x3b,
      0xdc, 0x62, 0x75, 0x6e, 0x67, 0x73, 0x73, 0x74, 0x75, 0x6e, 0x64, 0x65, 0x6e,
    ]);
    const decWin = decodeCsvBuffer(win1252Bytes);
    expect(decWin.encoding).toBe('windows-1252');
    expect(decWin.text).toBe('Müller;Straße 12;Übungsstunden');

    const utf8Bom = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from('Name,Ort\n"Bäcker, Jürgen",München', 'utf8'),
    ]);
    const decBom = decodeCsvBuffer(utf8Bom);
    expect(decBom.encoding).toBe('utf-8-bom');
    expect(detectCsvDelimiter(decBom.text)).toBe(',');
    expect(parseCsvText(decBom.text, ',')).toEqual([
      ['Name', 'Ort'],
      ['Bäcker, Jürgen', 'München'],
    ]);
  });

  it('auto-skips leading report title rows above the actual header row', () => {
    const csv = [
      'Export Fahrschulverwaltung vom 01.12.2026',
      '',
      'Vorname\tNachname\tKlasse\tPLZ',
      'Lena\tWeiß\tB197\t94315',
    ].join('\n');

    const parsed = parseSpreadsheetBuffer(Buffer.from(csv, 'utf8'), 'export.tsv');
    expect(parsed.detectedDelimiter).toBe('\t');
    expect(parsed.detectedHeaderRowIndex).toBe(1);
    expect(parsed.headers).toEqual(['Vorname', 'Nachname', 'Klasse', 'PLZ']);
    expect(parsed.dataRows).toEqual([['Lena', 'Weiß', 'B197', '94315']]);
  });

  it('parses real ZIP .xlsx workbooks with sharedStrings, inlineStr, deflate, and multiple sheets', () => {
    const workbookXml = `<?xml version="1.0" encoding="UTF-8"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Schüler" sheetId="1" r:id="rId1"/>
    <sheet name="Altdaten" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`;
    const relsXml = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
</Relationships>`;
    const sharedStringsXml = `<?xml version="1.0" encoding="UTF-8"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="4" uniqueCount="4">
  <si><t>Name</t></si>
  <si><t>Klasse</t></si>
  <si><t>Übungsstunden</t></si>
  <si><r><t>Jörg </t></r><r><t>Kühn &amp; Co</t></r></si>
</sst>`;
    const sheet1Xml = `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1">
      <c r="A1" t="s"><v>0</v></c>
      <c r="B1" t="s"><v>1</v></c>
      <c r="C1" t="s"><v>2</v></c>
    </row>
    <row r="2">
      <c r="A2" t="s"><v>3</v></c>
      <c r="B2" t="inlineStr"><is><t>B 197</t></is></c>
      <c r="C2"><v>6</v></c>
    </row>
  </sheetData>
</worksheet>`;
    const sheet2Xml = `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c></row>
    <row r="2"><c r="A2" t="inlineStr"><is><t>Zweiter Tab</t></is></c></row>
  </sheetData>
</worksheet>`;

    const xlsxBuf = buildTestZip([
      { name: 'xl/workbook.xml', content: workbookXml, deflate: true },
      { name: 'xl/_rels/workbook.xml.rels', content: relsXml, deflate: true },
      { name: 'xl/sharedStrings.xml', content: sharedStringsXml, deflate: true },
      { name: 'xl/worksheets/sheet1.xml', content: sheet1Xml, deflate: false },
      { name: 'xl/worksheets/sheet2.xml', content: sheet2Xml, deflate: true },
    ]);

    const res1 = parseSpreadsheetBuffer(xlsxBuf, 'schueler.xlsx');
    expect(res1.fileFormat).toBe('xlsx');
    expect(res1.sheetNames).toEqual(['Schüler', 'Altdaten']);
    expect(res1.selectedSheetName).toBe('Schüler');
    expect(res1.headers).toEqual(['Name', 'Klasse', 'Übungsstunden']);
    expect(res1.dataRows).toEqual([['Jörg Kühn & Co', 'B 197', '6']]);

    const res2 = parseSpreadsheetBuffer(xlsxBuf, 'schueler.xlsx', { sheetName: 'Altdaten' });
    expect(res2.selectedSheetName).toBe('Altdaten');
    expect(res2.dataRows).toEqual([['Zweiter Tab']]);
  });

  it('neutralizes CSV formula injection prefixes and generates valid sample CSV', () => {
    expect(escapeCsvExportCellSafe('=CMD|calc!A0')).toBe("'=CMD|calc!A0");
    expect(escapeCsvExportCellSafe('+1+1')).toBe("'+1+1");
    expect(escapeCsvExportCellSafe('-2+3')).toBe("'-2+3");
    expect(escapeCsvExportCellSafe('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
    expect(escapeCsvExportCellSafe('@SUM(1,2)')).toBe('"\'@SUM(1,2)"');

    const sample = buildSampleStudentCsv();
    expect(sample.startsWith('\uFEFF')).toBe(true);
    expect(sample).toContain('Vorname;Nachname;E-Mail;');
    expect(sample).toContain('B197;6;2;');
  });
});
