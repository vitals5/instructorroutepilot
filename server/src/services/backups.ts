import { execFile, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  createReadStream,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  renameSync,
  statfsSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createGunzip } from 'node:zlib';
import { closePool, getPool, runMigrations } from '../db.js';
import { recordSecurityAuditEvent } from './audit.js';
import { withMaintenanceMode } from './maintenance.js';
import { bootstrapSystemSettingsAndAdmin } from './settings.js';

const execFileAsync = promisify(execFile);

const BACKUP_CONFIG_KEY = 'backup_config';
const BACKUP_FILENAME_RE = /^[a-zA-Z0-9._-]+\.(dump|sql|sql\.gz)$/;
const DB_IDENTIFIER_RE = /^[a-zA-Z0-9_-]+$/;
const SAFE_TEMP_DB_RE = /^irp_verify_[0-9a-f]{8}$/;

export type BackupTrigger = 'manual' | 'scheduled' | 'pre_restore' | 'upload' | 'cli';
export type BackupFormat = 'pg_custom' | 'sql' | 'sql_gz';
export type SchemaCompatibilityStatus =
  | 'compatible'
  | 'older_will_migrate'
  | 'newer_incompatible'
  | 'unknown';

export interface SchemaCompatibilityInfo {
  status: SchemaCompatibilityStatus;
  pendingMigrations: string[];
  unknownMigrations: string[];
}

export interface BackupMetadata {
  id: string;
  filename: string;
  createdAt: string;
  trigger: BackupTrigger;
  format: BackupFormat;
  appVersion: string;
  schemaMigrations: string[];
  latestMigration: string | null;
  sizeBytes: number;
  sha256: string;
  note: string | null;
  lastVerifiedAt: string | null;
  lastVerifiedOk: boolean | null;
  lastVerifiedSummary: string | null;
}

export interface BackupListItem extends BackupMetadata {
  schemaCompatibility: SchemaCompatibilityInfo;
}

export interface BackupConfig {
  enabled: boolean;
  intervalHours: number;
  retentionCount: number;
  lastScheduledBackupAt: string | null;
  lastScheduledError: string | null;
  nextScheduledBackupAt: string | null;
}

export interface DiskSpaceInfo {
  path: string;
  totalBytes: number;
  freeBytes: number;
  usedBytes: number;
  usedPercent: number;
  backupsTotalBytes: number;
  backupsCount: number;
  warningLevel: 'ok' | 'warning' | 'critical';
  warningMessage: string | null;
}

export interface BackupVerifyResult {
  ok: boolean;
  sha256Valid: boolean;
  tocEntries: number | null;
  testRestoreOk: boolean;
  summary: string;
  verifiedAt: string;
  backup: BackupListItem;
}

export interface BackupRestoreResult {
  ok: boolean;
  restoredBackupId: string;
  preRestoreSnapshot: BackupMetadata;
  appliedMigrations: string[];
  message: string;
}

let operationChain: Promise<unknown> = Promise.resolve();
let operationInProgress = false;

export function isBackupOperationInProgress(): boolean {
  return operationInProgress;
}

async function withBackupLock<T>(fn: () => Promise<T>): Promise<T> {
  if (operationInProgress) {
    throw new Error(
      'Es läuft bereits eine Backup- oder Wiederherstellungsaktion. Bitte kurz warten.',
    );
  }
  const run = async (): Promise<T> => {
    operationInProgress = true;
    try {
      return await fn();
    } finally {
      operationInProgress = false;
    }
  };
  const next = operationChain.then(run, run);
  operationChain = next.catch(() => undefined);
  return next;
}

function getCurrentServerDir(): string {
  return dirname(fileURLToPath(import.meta.url));
}

export function getCurrentAppVersion(): string {
  try {
    const pkgPath = resolve(getCurrentServerDir(), '../../package.json');
    const parsed = JSON.parse(readFileSync(pkgPath, 'utf8')) as { version?: string };
    return parsed.version?.trim() || '2.19.0';
  } catch {
    return '2.19.0';
  }
}

export function getCurrentMigrations(): string[] {
  try {
    const migrationsDir = resolve(getCurrentServerDir(), '../../migrations');
    return readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
  } catch {
    return [];
  }
}

export function getBackupDir(): string {
  const configured = process.env.BACKUP_DIR?.trim();
  const dir = configured || '/backups';
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    chmodSync(dir, 0o700);
  } catch {
    // Ignore on filesystems without POSIX mode support
  }
  return dir;
}

export function isValidBackupFilename(name: string): boolean {
  if (!name || name.includes('..') || name.includes('/') || name.includes('\\')) {
    return false;
  }
  return BACKUP_FILENAME_RE.test(name);
}

export function detectBackupFormat(filename: string, headerBytes: Buffer): BackupFormat | null {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.dump')) {
    if (headerBytes.length >= 5 && headerBytes.subarray(0, 5).toString('ascii') === 'PGDMP') {
      return 'pg_custom';
    }
    return null;
  }
  if (lower.endsWith('.sql.gz')) {
    if (headerBytes.length >= 2 && headerBytes[0] === 0x1f && headerBytes[1] === 0x8b) {
      return 'sql_gz';
    }
    return null;
  }
  if (lower.endsWith('.sql')) {
    if (headerBytes.length === 0 || headerBytes.includes(0)) {
      return null;
    }
    return 'sql';
  }
  return null;
}

function readHeaderBytes(filePath: string, length = 64): Buffer {
  const fd = openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(length);
    const bytesRead = readSync(fd, buf, 0, length, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    closeSync(fd);
  }
}

export async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolveHash, rejectHash) => {
    const hash = createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', rejectHash);
    stream.on('end', () => resolveHash(hash.digest('hex')));
  });
}

export function checkSchemaCompatibility(
  backupMigrations: string[],
  currentMigrations: string[],
): SchemaCompatibilityInfo {
  if (backupMigrations.length === 0) {
    return {
      status: 'unknown',
      pendingMigrations: [],
      unknownMigrations: [],
    };
  }
  const backupSet = new Set(backupMigrations);
  const currentSet = new Set(currentMigrations);

  const unknownMigrations = backupMigrations.filter((m) => !currentSet.has(m));
  if (unknownMigrations.length > 0) {
    return {
      status: 'newer_incompatible',
      pendingMigrations: currentMigrations.filter((m) => !backupSet.has(m)),
      unknownMigrations,
    };
  }

  const pendingMigrations = currentMigrations.filter((m) => !backupSet.has(m));
  if (pendingMigrations.length > 0) {
    return {
      status: 'older_will_migrate',
      pendingMigrations,
      unknownMigrations: [],
    };
  }

  return {
    status: 'compatible',
    pendingMigrations: [],
    unknownMigrations: [],
  };
}

export function selectBackupsToPrune(
  backups: BackupMetadata[],
  retentionCount: number,
): BackupMetadata[] {
  const safeRetention = Math.max(0, Math.floor(retentionCount));
  if (backups.length <= Math.max(1, safeRetention)) {
    return [];
  }

  const sorted = [...backups].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const keepIds = new Set<string>();

  const regular = sorted.filter((b) => b.trigger !== 'pre_restore');
  for (const item of regular.slice(0, safeRetention)) {
    keepIds.add(item.id);
  }

  const preRestores = sorted.filter((b) => b.trigger === 'pre_restore');
  for (const item of preRestores.slice(0, 2)) {
    keepIds.add(item.id);
  }

  if (keepIds.size === 0 && sorted.length > 0) {
    keepIds.add(sorted[0].id);
  }

  return sorted.filter((b) => !keepIds.has(b.id));
}

function buildPgToolEnv(): { env: NodeJS.ProcessEnv; dbName: string } {
  const env: NodeJS.ProcessEnv = { ...process.env };
  const dbUrl = process.env.DATABASE_URL?.trim();
  let dbName = process.env.POSTGRES_DB?.trim() || 'instructorroutepilot';

  if (dbUrl) {
    const parsed = new URL(dbUrl);
    env.PGHOST = parsed.hostname || 'db';
    env.PGPORT = parsed.port || '5432';
    env.PGUSER = decodeURIComponent(parsed.username || 'postgres');
    env.PGPASSWORD = decodeURIComponent(parsed.password || '');
    dbName = decodeURIComponent(parsed.pathname.replace(/^\//, '') || 'instructorroutepilot');
    env.PGDATABASE = dbName;
  } else {
    env.PGHOST = process.env.POSTGRES_HOST?.trim() || 'db';
    env.PGPORT = process.env.POSTGRES_PORT?.trim() || '5432';
    env.PGUSER = process.env.POSTGRES_USER?.trim() || 'postgres';
    env.PGPASSWORD = process.env.POSTGRES_PASSWORD?.trim() || '';
    env.PGDATABASE = dbName;
  }

  if (!DB_IDENTIFIER_RE.test(dbName)) {
    throw new Error('Ungültiger Datenbankname in Konfiguration.');
  }

  return { env, dbName };
}

function metaFilePathFor(dir: string, filename: string): string {
  return resolve(dir, `${filename}.meta.json`);
}

function writeMetadataFile(dir: string, meta: BackupMetadata): void {
  const metaPath = metaFilePathFor(dir, meta.filename);
  const tmpPath = `${metaPath}.tmp-${randomBytes(4).toString('hex')}`;
  writeFileSync(tmpPath, JSON.stringify(meta, null, 2), { mode: 0o600 });
  renameSync(tmpPath, metaPath);
  try {
    chmodSync(metaPath, 0o600);
  } catch {
    // Ignore on non-POSIX FS
  }
}

async function readOrSynthesizeMetadata(
  dir: string,
  filename: string,
): Promise<BackupMetadata | null> {
  if (!isValidBackupFilename(filename)) return null;
  const fullPath = resolve(dir, filename);
  if (!existsSync(fullPath)) return null;

  const stat = statSync(fullPath);
  if (!stat.isFile()) return null;

  const metaPath = metaFilePathFor(dir, filename);
  if (existsSync(metaPath)) {
    try {
      const parsed = JSON.parse(readFileSync(metaPath, 'utf8')) as Partial<BackupMetadata>;
      if (
        typeof parsed.filename === 'string' &&
        parsed.filename === filename &&
        typeof parsed.sha256 === 'string' &&
        typeof parsed.createdAt === 'string'
      ) {
        return {
          id: filename,
          filename,
          createdAt: parsed.createdAt,
          trigger: parsed.trigger ?? 'cli',
          format: parsed.format ?? 'pg_custom',
          appVersion: parsed.appVersion ?? 'unbekannt',
          schemaMigrations: Array.isArray(parsed.schemaMigrations)
            ? parsed.schemaMigrations.map(String).sort()
            : [],
          latestMigration:
            typeof parsed.latestMigration === 'string' ? parsed.latestMigration : null,
          sizeBytes: stat.size,
          sha256: parsed.sha256,
          note: typeof parsed.note === 'string' ? parsed.note : null,
          lastVerifiedAt:
            typeof parsed.lastVerifiedAt === 'string' ? parsed.lastVerifiedAt : null,
          lastVerifiedOk:
            typeof parsed.lastVerifiedOk === 'boolean' ? parsed.lastVerifiedOk : null,
          lastVerifiedSummary:
            typeof parsed.lastVerifiedSummary === 'string' ? parsed.lastVerifiedSummary : null,
        };
      }
    } catch {
      // Re-synthesize malformed metadata
    }
  }

  const header = readHeaderBytes(fullPath);
  const detectedFormat = detectBackupFormat(filename, header) ?? 'pg_custom';
  const sha256 = await computeFileSha256(fullPath);
  const synthesized: BackupMetadata = {
    id: filename,
    filename,
    createdAt: stat.mtime.toISOString(),
    trigger: 'cli',
    format: detectedFormat,
    appVersion: 'cli',
    schemaMigrations: [],
    latestMigration: null,
    sizeBytes: stat.size,
    sha256,
    note: 'Ohne Sidecar-Metadaten erkannt',
    lastVerifiedAt: null,
    lastVerifiedOk: null,
    lastVerifiedSummary: null,
  };
  writeMetadataFile(dir, synthesized);
  return synthesized;
}

export async function listBackups(): Promise<BackupListItem[]> {
  const dir = getBackupDir();
  const entries = readdirSync(dir);
  const currentMigrations = getCurrentMigrations();
  const items: BackupListItem[] = [];

  for (const name of entries) {
    if (!isValidBackupFilename(name)) continue;
    const meta = await readOrSynthesizeMetadata(dir, name);
    if (!meta) continue;
    items.push({
      ...meta,
      schemaCompatibility: checkSchemaCompatibility(meta.schemaMigrations, currentMigrations),
    });
  }

  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getDiskSpaceInfo(backups?: BackupMetadata[]): DiskSpaceInfo {
  const dir = getBackupDir();
  const fsStats = statfsSync(dir);
  const totalBytes = Number(fsStats.blocks) * Number(fsStats.bsize);
  const freeBytes = Number(fsStats.bavail) * Number(fsStats.bsize);
  const usedBytes = Math.max(0, totalBytes - freeBytes);
  const usedPercent = totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 100) : 0;

  let backupsTotalBytes = 0;
  let backupsCount = 0;
  if (backups) {
    backupsCount = backups.length;
    backupsTotalBytes = backups.reduce((sum, b) => sum + b.sizeBytes, 0);
  } else {
    for (const entry of readdirSync(dir)) {
      if (!isValidBackupFilename(entry)) continue;
      const st = statSync(resolve(dir, entry));
      if (st.isFile()) {
        backupsCount += 1;
        backupsTotalBytes += st.size;
      }
    }
  }

  const GIB = 1024 * 1024 * 1024;
  let warningLevel: DiskSpaceInfo['warningLevel'] = 'ok';
  let warningMessage: string | null = null;
  if (freeBytes < 1.5 * GIB || usedPercent >= 90) {
    warningLevel = 'critical';
    warningMessage = `Kritisch wenig Speicherplatz frei (${(freeBytes / GIB).toFixed(
      2,
    )} GB / ${usedPercent}% belegt). Alte Backups oder Docker-Images bereinigen.`;
  } else if (freeBytes < 3 * GIB || usedPercent >= 80) {
    warningLevel = 'warning';
    warningMessage = `Speicherplatz wird knapp (${(freeBytes / GIB).toFixed(
      2,
    )} GB frei / ${usedPercent}% belegt).`;
  }

  return {
    path: dir,
    totalBytes,
    freeBytes,
    usedBytes,
    usedPercent,
    backupsTotalBytes,
    backupsCount,
    warningLevel,
    warningMessage,
  };
}

function buildBackupFilenameTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return [
    date.getUTCFullYear(),
    pad(date.getUTCMonth() + 1),
    pad(date.getUTCDate()),
    '-',
    pad(date.getUTCHours()),
    pad(date.getUTCMinutes()),
    pad(date.getUTCSeconds()),
  ].join('');
}

async function fetchAppliedMigrationsFromDb(): Promise<string[]> {
  try {
    const res = await getPool().query<{ version: string }>(
      'SELECT version FROM schema_migrations ORDER BY version ASC',
    );
    return res.rows.map((r) => r.version);
  } catch {
    return getCurrentMigrations();
  }
}

async function createDumpInternal(params: {
  trigger: BackupTrigger;
  note?: string | null;
  adminUserId?: string | null;
}): Promise<BackupMetadata> {
  const dir = getBackupDir();
  const { env, dbName } = buildPgToolEnv();
  const now = new Date();
  const suffix = randomBytes(2).toString('hex');
  const filename = `irp-backup-${buildBackupFilenameTimestamp(now)}-${params.trigger}-${suffix}.dump`;
  const finalPath = resolve(dir, filename);
  const tmpPath = `${finalPath}.tmp`;

  const appliedMigrations = await fetchAppliedMigrationsFromDb();

  try {
    await execFileAsync(
      'pg_dump',
      ['-Fc', '--no-owner', '--no-privileges', '-f', tmpPath, dbName],
      { env, timeout: 120_000, maxBuffer: 4 * 1024 * 1024 },
    );

    const { stdout: tocOut } = await execFileAsync('pg_restore', ['--list', tmpPath], {
      env,
      timeout: 30_000,
      maxBuffer: 8 * 1024 * 1024,
    });
    if (!tocOut.trim()) {
      throw new Error('Erzeugte Dump-Datei enthält kein Inhaltsverzeichnis.');
    }

    renameSync(tmpPath, finalPath);
    try {
      chmodSync(finalPath, 0o600);
    } catch {
      // Ignore on non-POSIX FS
    }
  } catch (err) {
    if (existsSync(tmpPath)) {
      try {
        unlinkSync(tmpPath);
      } catch {
        // Ignore cleanup failure
      }
    }
    throw err;
  }

  const stat = statSync(finalPath);
  const sha256 = await computeFileSha256(finalPath);
  const metadata: BackupMetadata = {
    id: filename,
    filename,
    createdAt: now.toISOString(),
    trigger: params.trigger,
    format: 'pg_custom',
    appVersion: getCurrentAppVersion(),
    schemaMigrations: appliedMigrations,
    latestMigration: appliedMigrations[appliedMigrations.length - 1] ?? null,
    sizeBytes: stat.size,
    sha256,
    note: params.note?.trim() ? params.note.trim().slice(0, 250) : null,
    lastVerifiedAt: null,
    lastVerifiedOk: null,
    lastVerifiedSummary: null,
  };
  writeMetadataFile(dir, metadata);

  await pruneOldBackupsInternal();

  await recordSecurityAuditEvent({
    eventType: 'BACKUP_CREATED',
    userId: params.adminUserId ?? null,
    details: {
      filename,
      trigger: params.trigger,
      sizeBytes: stat.size,
    },
  });

  return metadata;
}

async function pruneOldBackupsInternal(): Promise<void> {
  const dir = getBackupDir();
  const cfg = await getBackupConfig();
  const all = await listBackups();
  const toDelete = selectBackupsToPrune(all, cfg.retentionCount);

  for (const item of toDelete) {
    try {
      const target = resolve(dir, item.filename);
      if (existsSync(target)) unlinkSync(target);
      const metaPath = metaFilePathFor(dir, item.filename);
      if (existsSync(metaPath)) unlinkSync(metaPath);
    } catch {
      // Non-fatal prune cleanup error
    }
  }
}

export async function createServerBackup(params: {
  trigger: BackupTrigger;
  note?: string | null;
  adminUserId?: string | null;
}): Promise<BackupMetadata> {
  return withBackupLock(() => createDumpInternal(params));
}

export function resolveBackupFilePath(id: string): { filename: string; fullPath: string } {
  if (!isValidBackupFilename(id)) {
    throw new Error('Ungültiger Backup-Dateiname.');
  }
  const dir = getBackupDir();
  const fullPath = resolve(dir, id);
  if (!existsSync(fullPath) || !statSync(fullPath).isFile()) {
    throw new Error('Backup-Datei wurde nicht gefunden.');
  }
  return { filename: id, fullPath };
}

export async function getBackupMetadataById(id: string): Promise<BackupListItem> {
  const { filename } = resolveBackupFilePath(id);
  const dir = getBackupDir();
  const meta = await readOrSynthesizeMetadata(dir, filename);
  if (!meta) {
    throw new Error('Backup-Metadaten konnten nicht gelesen werden.');
  }
  return {
    ...meta,
    schemaCompatibility: checkSchemaCompatibility(meta.schemaMigrations, getCurrentMigrations()),
  };
}

async function streamSqlFileIntoPsql(
  filePath: string,
  format: 'sql' | 'sql_gz',
  dbName: string,
  env: NodeJS.ProcessEnv,
): Promise<void> {
  return new Promise((resolveRun, rejectRun) => {
    const psql = spawn(
      'psql',
      ['-v', 'ON_ERROR_STOP=1', '--single-transaction', '-d', dbName],
      { env, stdio: ['pipe', 'pipe', 'pipe'] },
    );

    let stderrText = '';
    psql.stderr.on('data', (chunk: Buffer) => {
      if (stderrText.length < 8192) {
        stderrText += chunk.toString('utf8');
      }
    });

    let settled = false;
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      try {
        psql.kill('SIGTERM');
      } catch {
        // Ignore
      }
      rejectRun(err);
    };

    const fileStream = createReadStream(filePath);
    fileStream.on('error', (err) => fail(err));
    psql.stdin.on('error', (err) => {
      // EPIPE can occur if psql exits early on SQL error; real error arrives on close
      void err;
    });
    psql.on('error', (err) => fail(err));

    if (format === 'sql_gz') {
      const gunzip = createGunzip();
      gunzip.on('error', (err) => fail(new Error(`Gzip-Dekompression fehlgeschlagen: ${err.message}`)));
      fileStream.pipe(gunzip).pipe(psql.stdin);
    } else {
      fileStream.pipe(psql.stdin);
    }

    psql.on('close', (code) => {
      if (settled) return;
      settled = true;
      if (code === 0) {
        resolveRun();
      } else {
        rejectRun(
          new Error(
            `SQL-Import fehlgeschlagen (Exit ${code}): ${stderrText.trim() || 'Unbekannter psql-Fehler'}`,
          ),
        );
      }
    });
  });
}

async function executeFormatRestore(params: {
  filePath: string;
  format: BackupFormat;
  targetDbName: string;
  env: NodeJS.ProcessEnv;
  singleTransaction: boolean;
}): Promise<void> {
  if (params.format === 'pg_custom') {
    const args = ['--no-owner', '--no-privileges', '--exit-on-error'];
    if (params.singleTransaction) {
      args.push('--single-transaction');
    }
    args.push('-d', params.targetDbName, params.filePath);
    await execFileAsync('pg_restore', args, {
      env: params.env,
      timeout: 180_000,
      maxBuffer: 8 * 1024 * 1024,
    });
    return;
  }
  await streamSqlFileIntoPsql(params.filePath, params.format, params.targetDbName, params.env);
}

export async function verifyBackupById(
  id: string,
  adminUserId?: string | null,
): Promise<BackupVerifyResult> {
  return withBackupLock(async () => {
    const { filename, fullPath } = resolveBackupFilePath(id);
    const dir = getBackupDir();
    const meta = await readOrSynthesizeMetadata(dir, filename);
    if (!meta) {
      throw new Error('Backup-Datei konnte nicht eingelesen werden.');
    }

    const actualSha = await computeFileSha256(fullPath);
    const sha256Valid = actualSha.toLowerCase() === meta.sha256.toLowerCase();

    const header = readHeaderBytes(fullPath);
    const detectedFormat = detectBackupFormat(filename, header);
    if (!detectedFormat) {
      throw new Error('Ungültiges Backup-Dateiformat (PGDMP/SQL/GZIP erwartet).');
    }

    const { env } = buildPgToolEnv();
    let tocEntries: number | null = null;
    if (detectedFormat === 'pg_custom') {
      const { stdout } = await execFileAsync('pg_restore', ['--list', fullPath], {
        env,
        timeout: 30_000,
        maxBuffer: 8 * 1024 * 1024,
      });
      tocEntries = stdout
        .split('\n')
        .filter((l) => l.trim() && !l.trim().startsWith(';')).length;
    }

    const tempDb = `irp_verify_${randomBytes(4).toString('hex')}`;
    if (!SAFE_TEMP_DB_RE.test(tempDb)) {
      throw new Error('Ungültiger temporärer Datenbankname.');
    }

    let testRestoreOk = false;
    let summary = '';
    const verifiedAt = new Date().toISOString();

    try {
      await execFileAsync(
        'psql',
        ['-v', 'ON_ERROR_STOP=1', '-d', 'postgres', '-c', `CREATE DATABASE ${tempDb};`],
        { env, timeout: 30_000 },
      );

      await executeFormatRestore({
        filePath: fullPath,
        format: detectedFormat,
        targetDbName: tempDb,
        env,
        singleTransaction: true,
      });

      const { stdout: countOut } = await execFileAsync(
        'psql',
        [
          '-At',
          '-F',
          '|',
          '-d',
          tempDb,
          '-c',
          `SELECT
             (SELECT COUNT(*) FROM users),
             (SELECT COUNT(*) FROM planned_rides),
             (SELECT COUNT(*) FROM schema_migrations);`,
        ],
        { env, timeout: 15_000 },
      );
      const [usersCnt = '0', ridesCnt = '0', migCnt = '0'] = countOut.trim().split('|');
      testRestoreOk = true;
      summary = `Test-Restore OK (${usersCnt} Konten, ${ridesCnt} Fahrten, ${migCnt} Migrationen${
        sha256Valid ? ', SHA-256 verifiziert' : ', SHA-256 ABWEICHUNG!'
      })`;
    } catch (err) {
      testRestoreOk = false;
      summary = `Test-Restore fehlgeschlagen: ${
        err instanceof Error ? err.message : 'Unbekannter Fehler'
      }`;
    } finally {
      await execFileAsync(
        'psql',
        ['-d', 'postgres', '-c', `DROP DATABASE IF EXISTS ${tempDb} WITH (FORCE);`],
        { env, timeout: 30_000 },
      ).catch(() =>
        execFileAsync('psql', ['-d', 'postgres', '-c', `DROP DATABASE IF EXISTS ${tempDb};`], {
          env,
          timeout: 30_000,
        }).catch(() => undefined),
      );
    }

    const updatedMeta: BackupMetadata = {
      ...meta,
      lastVerifiedAt: verifiedAt,
      lastVerifiedOk: sha256Valid && testRestoreOk,
      lastVerifiedSummary: summary,
    };
    writeMetadataFile(dir, updatedMeta);

    await recordSecurityAuditEvent({
      eventType: 'BACKUP_VERIFIED',
      userId: adminUserId ?? null,
      details: {
        filename,
        sha256Valid,
        testRestoreOk,
      },
    });

    return {
      ok: sha256Valid && testRestoreOk,
      sha256Valid,
      tocEntries,
      testRestoreOk,
      summary,
      verifiedAt,
      backup: {
        ...updatedMeta,
        schemaCompatibility: checkSchemaCompatibility(
          updatedMeta.schemaMigrations,
          getCurrentMigrations(),
        ),
      },
    };
  });
}

async function resetTargetDatabaseSchema(dbName: string, env: NodeJS.ProcessEnv): Promise<void> {
  const escapedLiteral = dbName.replace(/'/g, "''");
  await execFileAsync(
    'psql',
    [
      '-v',
      'ON_ERROR_STOP=1',
      '-d',
      'postgres',
      '-c',
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${escapedLiteral}' AND pid <> pg_backend_pid();`,
    ],
    { env, timeout: 30_000 },
  );

  await execFileAsync(
    'psql',
    [
      '-v',
      'ON_ERROR_STOP=1',
      '-d',
      dbName,
      '-c',
      'DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public; GRANT ALL ON SCHEMA public TO CURRENT_USER;',
    ],
    { env, timeout: 30_000 },
  );
}

export async function restoreBackupById(params: {
  id: string;
  allowSchemaMismatch?: boolean;
  adminUserId?: string | null;
  clientIp?: string | null;
}): Promise<BackupRestoreResult> {
  return withBackupLock(async () => {
    const { filename, fullPath } = resolveBackupFilePath(params.id);
    const dir = getBackupDir();
    const meta = await readOrSynthesizeMetadata(dir, filename);
    if (!meta) {
      throw new Error('Backup-Metadaten nicht lesbar.');
    }

    const currentMigrations = getCurrentMigrations();
    const compat = checkSchemaCompatibility(meta.schemaMigrations, currentMigrations);
    if (compat.status === 'newer_incompatible' && !params.allowSchemaMismatch) {
      throw new Error(
        `Dieses Backup enthält neuere Datenbank-Migrationen (${compat.unknownMigrations.join(
          ', ',
        )}), die die aktuelle App-Version nicht kennt.`,
      );
    }

    const actualSha = await computeFileSha256(fullPath);
    if (actualSha.toLowerCase() !== meta.sha256.toLowerCase()) {
      throw new Error(
        'SHA-256-Prüfsumme stimmt nicht überein! Die Backup-Datei wurde möglicherweise beschädigt.',
      );
    }

    const header = readHeaderBytes(fullPath);
    const detectedFormat = detectBackupFormat(filename, header);
    if (!detectedFormat) {
      throw new Error('Ungültiges Backup-Dateiformat.');
    }

    const { env, dbName } = buildPgToolEnv();
    if (detectedFormat === 'pg_custom') {
      await execFileAsync('pg_restore', ['--list', fullPath], {
        env,
        timeout: 30_000,
        maxBuffer: 8 * 1024 * 1024,
      });
    }

    return withMaintenanceMode(
      'restore',
      `Datenbank-Wiederherstellung aus ${filename}`,
      async () => {
        const preRestoreSnapshot = await createDumpInternal({
          trigger: 'pre_restore',
          note: `Sicherheits-Snapshot vor Restore von ${filename}`,
          adminUserId: params.adminUserId ?? null,
        });
        const snapshotPath = resolve(dir, preRestoreSnapshot.filename);

        await closePool();

        try {
          await resetTargetDatabaseSchema(dbName, env);
          await executeFormatRestore({
            filePath: fullPath,
            format: detectedFormat,
            targetDbName: dbName,
            env,
            singleTransaction: true,
          });
        } catch (restoreErr) {
          // Automatic rollback to the pre-restore safety snapshot
          try {
            await resetTargetDatabaseSchema(dbName, env);
            await executeFormatRestore({
              filePath: snapshotPath,
              format: 'pg_custom',
              targetDbName: dbName,
              env,
              singleTransaction: true,
            });
          } catch (rollbackErr) {
            throw new Error(
              `Restore fehlgeschlagen (${
                restoreErr instanceof Error ? restoreErr.message : 'Fehler'
              }) UND automatisches Rollback auf ${preRestoreSnapshot.filename} fehlgeschlagen (${
                rollbackErr instanceof Error ? rollbackErr.message : 'Fehler'
              }). Nutze /opt/instructorroutepilot/scripts/restore-db.sh.`,
            );
          }
          throw new Error(
            `Restore fehlgeschlagen — vorheriger Stand (${preRestoreSnapshot.filename}) wurde automatisch wiederhergestellt: ${
              restoreErr instanceof Error ? restoreErr.message : 'Unbekannter Fehler'
            }`,
          );
        }

        const appliedMigrations = await runMigrations();
        await bootstrapSystemSettingsAndAdmin();

        await recordSecurityAuditEvent({
          eventType: 'BACKUP_RESTORED',
          userId: params.adminUserId ?? null,
          ip: params.clientIp ?? null,
          details: {
            restoredFilename: filename,
            preRestoreSnapshot: preRestoreSnapshot.filename,
            appliedMigrations,
          },
        });

        return {
          ok: true,
          restoredBackupId: filename,
          preRestoreSnapshot,
          appliedMigrations,
          message:
            appliedMigrations.length > 0
              ? `Backup ${filename} wiederhergestellt und ${appliedMigrations.length} neuere Schema-Migration(en) nachgezogen.`
              : `Backup ${filename} erfolgreich wiederhergestellt.`,
        };
      },
    );
  });
}

export async function saveUploadedBackupFile(params: {
  originalFilename: string;
  buffer: Buffer;
  expectedSha256?: string | null;
  note?: string | null;
}): Promise<BackupMetadata> {
  if (!params.buffer || params.buffer.length === 0) {
    throw new Error('Die hochgeladene Backup-Datei ist leer.');
  }

  const lower = params.originalFilename.trim().toLowerCase();
  const ext = lower.endsWith('.sql.gz')
    ? '.sql.gz'
    : lower.endsWith('.sql')
      ? '.sql'
      : lower.endsWith('.dump')
        ? '.dump'
        : null;
  if (!ext) {
    throw new Error('Nur .dump, .sql oder .sql.gz Backup-Dateien werden unterstützt.');
  }

  const detectedFormat = detectBackupFormat(
    `upload${ext}`,
    params.buffer.subarray(0, 64),
  );
  if (!detectedFormat) {
    throw new Error(
      'Der Datei-Header passt nicht zur Dateiendung (kein gültiges pg_dump / SQL / GZIP-Archiv).',
    );
  }

  const actualSha = createHash('sha256').update(params.buffer).digest('hex');
  if (
    params.expectedSha256?.trim() &&
    actualSha.toLowerCase() !== params.expectedSha256.trim().toLowerCase()
  ) {
    throw new Error(
      `SHA-256-Prüfsumme der hochgeladenen Datei stimmt nicht überein (erwartet ${params.expectedSha256.trim()}, erhalten ${actualSha}).`,
    );
  }

  const dir = getBackupDir();
  const now = new Date();
  const safeFilename = `irp-backup-${buildBackupFilenameTimestamp(now)}-upload-${randomBytes(
    2,
  ).toString('hex')}${ext}`;
  const fullPath = resolve(dir, safeFilename);
  writeFileSync(fullPath, params.buffer, { mode: 0o600 });

  const { env } = buildPgToolEnv();
  if (detectedFormat === 'pg_custom') {
    try {
      await execFileAsync('pg_restore', ['--list', fullPath], {
        env,
        timeout: 30_000,
        maxBuffer: 8 * 1024 * 1024,
      });
    } catch (err) {
      unlinkSync(fullPath);
      throw new Error(
        `Ungültige pg_dump-Datei: ${err instanceof Error ? err.message : 'TOC nicht lesbar'}`,
      );
    }
  }

  const meta: BackupMetadata = {
    id: safeFilename,
    filename: safeFilename,
    createdAt: now.toISOString(),
    trigger: 'upload',
    format: detectedFormat,
    appVersion: 'upload',
    schemaMigrations: [],
    latestMigration: null,
    sizeBytes: params.buffer.length,
    sha256: actualSha,
    note:
      params.note?.trim() ||
      `Hochgeladen: ${params.originalFilename.replace(/[^a-zA-Z0-9._-]/g, '_')}`.slice(
        0,
        240,
      ),
    lastVerifiedAt: null,
    lastVerifiedOk: null,
    lastVerifiedSummary: null,
  };
  writeMetadataFile(dir, meta);
  return meta;
}

export async function deleteBackupById(
  id: string,
  adminUserId?: string | null,
): Promise<void> {
  return withBackupLock(async () => {
    const { filename, fullPath } = resolveBackupFilePath(id);
    const dir = getBackupDir();
    unlinkSync(fullPath);
    const metaPath = metaFilePathFor(dir, filename);
    if (existsSync(metaPath)) {
      unlinkSync(metaPath);
    }
    await recordSecurityAuditEvent({
      eventType: 'BACKUP_DELETED',
      userId: adminUserId ?? null,
      details: { filename },
    });
  });
}

function computeNextScheduledAt(config: {
  enabled: boolean;
  intervalHours: number;
  lastScheduledBackupAt: string | null;
}): string | null {
  if (!config.enabled || config.intervalHours <= 0) return null;
  if (!config.lastScheduledBackupAt) {
    return new Date(Date.now() + 2 * 60_000).toISOString();
  }
  const lastMs = Date.parse(config.lastScheduledBackupAt);
  if (!Number.isFinite(lastMs)) return null;
  return new Date(lastMs + config.intervalHours * 3_600_000).toISOString();
}

export async function getBackupConfig(): Promise<BackupConfig> {
  const defaults = {
    enabled: true,
    intervalHours: 24,
    retentionCount: 14,
    lastScheduledBackupAt: null as string | null,
    lastScheduledError: null as string | null,
  };

  try {
    const res = await getPool().query<{ value_text: string | null }>(
      'SELECT value_text FROM system_settings WHERE key = $1',
      [BACKUP_CONFIG_KEY],
    );
    const raw = res.rows[0]?.value_text;
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<typeof defaults>;
      if (typeof parsed.enabled === 'boolean') defaults.enabled = parsed.enabled;
      if (
        typeof parsed.intervalHours === 'number' &&
        Number.isFinite(parsed.intervalHours) &&
        parsed.intervalHours >= 0
      ) {
        defaults.intervalHours = Math.floor(parsed.intervalHours);
      }
      if (
        typeof parsed.retentionCount === 'number' &&
        Number.isFinite(parsed.retentionCount) &&
        parsed.retentionCount >= 1
      ) {
        defaults.retentionCount = Math.floor(parsed.retentionCount);
      }
      if (typeof parsed.lastScheduledBackupAt === 'string') {
        defaults.lastScheduledBackupAt = parsed.lastScheduledBackupAt;
      }
      if (typeof parsed.lastScheduledError === 'string') {
        defaults.lastScheduledError = parsed.lastScheduledError;
      }
    }
  } catch {
    // Use defaults if table or row isn't present yet
  }

  return {
    ...defaults,
    nextScheduledBackupAt: computeNextScheduledAt(defaults),
  };
}

export async function updateBackupConfig(
  patch: {
    enabled?: boolean;
    intervalHours?: number;
    retentionCount?: number;
  },
  adminUserId?: string | null,
): Promise<BackupConfig> {
  const current = await getBackupConfig();
  const next = {
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled,
    intervalHours:
      typeof patch.intervalHours === 'number' ? patch.intervalHours : current.intervalHours,
    retentionCount:
      typeof patch.retentionCount === 'number' ? patch.retentionCount : current.retentionCount,
    lastScheduledBackupAt: current.lastScheduledBackupAt,
    lastScheduledError: current.lastScheduledError,
  };

  await getPool().query(
    `INSERT INTO system_settings (key, value_text, updated_at, updated_by)
     VALUES ($1, $2, NOW(), $3)
     ON CONFLICT (key) DO UPDATE
       SET value_text = EXCLUDED.value_text,
           updated_at = NOW(),
           updated_by = EXCLUDED.updated_by`,
    [BACKUP_CONFIG_KEY, JSON.stringify(next), adminUserId ?? null],
  );

  await pruneOldBackupsInternal();

  await recordSecurityAuditEvent({
    eventType: 'BACKUP_CONFIG_UPDATED',
    userId: adminUserId ?? null,
    details: {
      enabled: next.enabled,
      intervalHours: next.intervalHours,
      retentionCount: next.retentionCount,
    },
  });

  return {
    ...next,
    nextScheduledBackupAt: computeNextScheduledAt(next),
  };
}

export async function markScheduledBackupResult(result: {
  timestamp?: string;
  error?: string | null;
}): Promise<void> {
  const current = await getBackupConfig();
  const next = {
    enabled: current.enabled,
    intervalHours: current.intervalHours,
    retentionCount: current.retentionCount,
    lastScheduledBackupAt: result.timestamp ?? current.lastScheduledBackupAt,
    lastScheduledError: result.error === undefined ? current.lastScheduledError : result.error,
  };
  await getPool().query(
    `INSERT INTO system_settings (key, value_text, updated_at)
     VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE
       SET value_text = EXCLUDED.value_text,
           updated_at = NOW()`,
    [BACKUP_CONFIG_KEY, JSON.stringify(next)],
  );
}
