import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type BackupMetadata,
  checkSchemaCompatibility,
  computeFileSha256,
  detectBackupFormat,
  isValidBackupFilename,
  listBackups,
  selectBackupsToPrune,
} from '../services/backups.js';
import {
  getMaintenanceState,
  withMaintenanceMode,
} from '../services/maintenance.js';

vi.mock('../db.js', () => ({
  getPool: () => ({ query: async () => ({ rows: [], rowCount: 0 }) }),
  withTransaction: async <T>(fn: (c: { query: () => Promise<unknown> }) => Promise<T>) =>
    fn({ query: async () => ({ rows: [], rowCount: 0 }) }),
  closePool: async () => undefined,
  runMigrations: async () => [],
  checkDatabaseHealth: async () => true,
}));

import { createApp } from '../app.js';

describe('Backup & Restore helpers & maintenance mode', () => {
  let tempDir = '';
  let prevBackupDir: string | undefined;

  beforeEach(() => {
    prevBackupDir = process.env.BACKUP_DIR;
    tempDir = mkdtempSync(join(tmpdir(), 'irp-backup-test-'));
    process.env.BACKUP_DIR = tempDir;
  });

  afterEach(() => {
    if (prevBackupDir === undefined) delete process.env.BACKUP_DIR;
    else process.env.BACKUP_DIR = prevBackupDir;
    if (tempDir) {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('validates backup filenames strictly and rejects traversal/invalid extensions', () => {
    expect(isValidBackupFilename('irp-backup-20261130-120000-manual.dump')).toBe(true);
    expect(isValidBackupFilename('manual_dump.sql')).toBe(true);
    expect(isValidBackupFilename('manual_dump.sql.gz')).toBe(true);

    expect(isValidBackupFilename('../evil.dump')).toBe(false);
    expect(isValidBackupFilename('/etc/passwd')).toBe(false);
    expect(isValidBackupFilename('sub/dir.dump')).toBe(false);
    expect(isValidBackupFilename('sub\\dir.dump')).toBe(false);
    expect(isValidBackupFilename('backup.exe')).toBe(false);
    expect(isValidBackupFilename('')).toBe(false);
  });

  it('detects backup formats from filename and magic bytes', () => {
    expect(
      detectBackupFormat('backup.dump', Buffer.from('PGDMP\x01\x0e\x00', 'binary')),
    ).toBe('pg_custom');
    expect(
      detectBackupFormat('backup.dump', Buffer.from('NOT_A_DUMP', 'utf8')),
    ).toBeNull();

    expect(
      detectBackupFormat('backup.sql.gz', Buffer.from([0x1f, 0x8b, 0x08, 0x00])),
    ).toBe('sql_gz');
    expect(
      detectBackupFormat('backup.sql.gz', Buffer.from('-- plain sql', 'utf8')),
    ).toBeNull();

    expect(
      detectBackupFormat('backup.sql', Buffer.from('-- PostgreSQL dump\nCREATE TABLE t();', 'utf8')),
    ).toBe('sql');
    expect(
      detectBackupFormat('backup.sql', Buffer.from([0x00, 0x01, 0x02])),
    ).toBeNull();
  });

  it('enforces retention policy while preserving up to 2 recent pre_restore snapshots and never deleting the last backup', () => {
    const makeMeta = (
      idx: number,
      trigger: BackupMetadata['trigger'],
    ): BackupMetadata => ({
      id: `b-${idx}.dump`,
      filename: `b-${idx}.dump`,
      createdAt: new Date(Date.UTC(2026, 10, 30, 12, idx, 0)).toISOString(),
      trigger,
      format: 'pg_custom',
      appVersion: '2.0.0',
      schemaMigrations: ['001_initial_schema.sql'],
      latestMigration: '001_initial_schema.sql',
      sizeBytes: 1024,
      sha256: 'abc',
      note: null,
      lastVerifiedAt: null,
      lastVerifiedOk: null,
      lastVerifiedSummary: null,
    });

    const mixed: BackupMetadata[] = [
      makeMeta(1, 'scheduled'),
      makeMeta(2, 'pre_restore'),
      makeMeta(3, 'manual'),
      makeMeta(4, 'pre_restore'),
      makeMeta(5, 'scheduled'),
      makeMeta(6, 'pre_restore'),
    ];
    const pruned = selectBackupsToPrune(mixed, 2).map((b) => b.id);
    // Keep newest 2 regular (b-5, b-3) + newest 2 pre_restore (b-6, b-4) => prune b-1 & b-2
    expect(pruned.sort()).toEqual(['b-1.dump', 'b-2.dump']);

    // Total <= retentionCount keeps everything
    expect(selectBackupsToPrune(mixed, 10)).toEqual([]);

    // Single remaining backup is never pruned even with retentionCount = 0
    expect(selectBackupsToPrune([makeMeta(1, 'manual')], 0)).toEqual([]);
  });

  it('evaluates schema compatibility across backup and current migrations', () => {
    const current = [
      '001_initial_schema.sql',
      '002_availability_override_coords.sql',
      '005_auth_security.sql',
    ];

    expect(checkSchemaCompatibility(current, current)).toEqual({
      status: 'compatible',
      pendingMigrations: [],
      unknownMigrations: [],
    });

    expect(
      checkSchemaCompatibility(['001_initial_schema.sql'], current),
    ).toEqual({
      status: 'older_will_migrate',
      pendingMigrations: [
        '002_availability_override_coords.sql',
        '005_auth_security.sql',
      ],
      unknownMigrations: [],
    });

    expect(
      checkSchemaCompatibility(
        [...current, '006_future_feature.sql'],
        current,
      ),
    ).toEqual({
      status: 'newer_incompatible',
      pendingMigrations: [],
      unknownMigrations: ['006_future_feature.sql'],
    });
  });

  it('computes SHA-256 and synthesizes metadata for CLI-placed dumps in BACKUP_DIR', async () => {
    const dumpPath = join(tempDir, 'cli-manual.dump');
    const content = Buffer.from('PGDMP\x01\x0e\x00mock-custom-dump-payload', 'binary');
    writeFileSync(dumpPath, content);

    const expectedSha = await computeFileSha256(dumpPath);
    const items = await listBackups();

    expect(items).toHaveLength(1);
    expect(items[0].filename).toBe('cli-manual.dump');
    expect(items[0].trigger).toBe('cli');
    expect(items[0].format).toBe('pg_custom');
    expect(items[0].sha256).toBe(expectedSha);
    expect(items[0].schemaCompatibility.status).toBe('unknown');
  });

  it('activates and clears maintenance mode cleanly and blocks writes with 503 while active', async () => {
    const app = await createApp();

    await expect(
      withMaintenanceMode('restore', 'Test-Wiederherstellung', async () => {
        expect(getMaintenanceState().active).toBe(true);

        const healthRes = await app.inject({ method: 'GET', url: '/health' });
        expect(healthRes.statusCode).toBe(200);
        expect(healthRes.json().maintenance).toBe(true);

        const loginRes = await app.inject({
          method: 'POST',
          url: '/api/auth/login',
          payload: { email: 'a@b.de', password: 'Password123!' },
        });
        expect(loginRes.statusCode).toBe(503);
        expect(loginRes.headers['retry-after']).toBe('10');
        expect(loginRes.json()).toMatchObject({ error: 'MAINTENANCE_MODE' });

        throw new Error('simulated failure');
      }),
    ).rejects.toThrow('simulated failure');

    expect(getMaintenanceState().active).toBe(false);
    const afterHealth = await app.inject({ method: 'GET', url: '/health' });
    expect(afterHealth.statusCode).toBe(200);
    expect(afterHealth.json().maintenance).toBe(false);

    await app.close();
  });
});
