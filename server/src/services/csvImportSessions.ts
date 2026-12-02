import { randomUUID } from 'node:crypto';
import {
  type ParsedSpreadsheetResult,
  type SupportedDelimiter,
  parseSpreadsheetBuffer,
} from './spreadsheetParser.js';

const SESSION_TTL_MS = 20 * 60 * 1000;
const MAX_ACTIVE_SESSIONS = 15;

export interface CsvImportSession {
  sessionId: string;
  schoolId: string;
  fileName: string;
  rawBuffer: Buffer;
  parsed: ParsedSpreadsheetResult;
  createdAt: number;
  expiresAt: number;
}

const sessions = new Map<string, CsvImportSession>();

function pruneExpiredSessions(now = Date.now()): void {
  for (const [id, sess] of sessions.entries()) {
    if (sess.expiresAt <= now) {
      sess.rawBuffer = Buffer.alloc(0);
      sessions.delete(id);
    }
  }
  while (sessions.size >= MAX_ACTIVE_SESSIONS) {
    const oldestId = sessions.keys().next().value;
    if (!oldestId) break;
    const old = sessions.get(oldestId);
    if (old) old.rawBuffer = Buffer.alloc(0);
    sessions.delete(oldestId);
  }
}

export function createImportSession(params: {
  schoolId: string;
  fileName: string;
  buffer: Buffer;
  sheetName?: string;
  delimiterOverride?: SupportedDelimiter | 'auto';
  headerRowIndex?: number;
}): CsvImportSession {
  pruneExpiredSessions();
  const parsed = parseSpreadsheetBuffer(params.buffer, params.fileName, {
    sheetName: params.sheetName,
    delimiterOverride: params.delimiterOverride,
    headerRowIndex: params.headerRowIndex,
  });

  const now = Date.now();
  const session: CsvImportSession = {
    sessionId: randomUUID(),
    schoolId: params.schoolId,
    fileName: params.fileName,
    rawBuffer: Buffer.from(params.buffer),
    parsed,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  };
  sessions.set(session.sessionId, session);
  return session;
}

export function getImportSession(
  sessionId: string,
  schoolId: string,
): CsvImportSession | null {
  const sess = sessions.get(sessionId);
  if (!sess) return null;
  if (sess.expiresAt <= Date.now()) {
    sess.rawBuffer = Buffer.alloc(0);
    sessions.delete(sessionId);
    return null;
  }
  if (sess.schoolId !== schoolId) return null;
  return sess;
}

export function reparseImportSession(params: {
  sessionId: string;
  schoolId: string;
  sheetName?: string;
  delimiterOverride?: SupportedDelimiter | 'auto';
  headerRowIndex?: number;
}): CsvImportSession {
  const sess = getImportSession(params.sessionId, params.schoolId);
  if (!sess) {
    throw new Error('Die Import-Sitzung ist abgelaufen oder existiert nicht mehr.');
  }
  sess.parsed = parseSpreadsheetBuffer(sess.rawBuffer, sess.fileName, {
    sheetName: params.sheetName,
    delimiterOverride: params.delimiterOverride,
    headerRowIndex: params.headerRowIndex,
  });
  sess.expiresAt = Date.now() + SESSION_TTL_MS;
  return sess;
}

export function deleteImportSession(sessionId: string, schoolId?: string): void {
  const sess = sessions.get(sessionId);
  if (!sess) return;
  if (schoolId && sess.schoolId !== schoolId) return;
  sess.rawBuffer = Buffer.alloc(0);
  sessions.delete(sessionId);
}

export function clearImportSessionsForTests(): void {
  for (const sess of sessions.values()) {
    sess.rawBuffer = Buffer.alloc(0);
  }
  sessions.clear();
}
