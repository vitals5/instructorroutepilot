import { closePool, runMigrations } from '../db.js';
import { recordSecurityAuditEvent } from '../services/audit.js';
import { generateSecurePassword, hashPassword } from '../services/crypto.js';

function parseArgs(argv: string[]): {
  email?: string;
  password?: string;
  name?: string;
} {
  const out: { email?: string; password?: string; name?: string } = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--email' && argv[i + 1]) {
      out.email = argv[++i];
    } else if (arg === '--password' && argv[i + 1]) {
      out.password = argv[++i];
    } else if (arg === '--name' && argv[i + 1]) {
      out.name = argv[++i];
    }
  }
  return out;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const rawEmail = args.email || process.env.ADMIN_EMAIL || 'instructorroutepilot@vs-net.de';
  const email = rawEmail.trim().toLowerCase();
  if (!email || !email.includes('@')) {
    console.error('Fehler: Bitte gueltige --email angeben.');
    process.exit(1);
  }

  const providedPassword = args.password?.trim();
  if (providedPassword && providedPassword.length < 10) {
    console.error('Fehler: Das angegebene Passwort muss mindestens 10 Zeichen lang sein.');
    process.exit(1);
  }

  const finalPassword = providedPassword || generateSecurePassword(18);
  const fullName = args.name?.trim() || 'Notfall-Administrator';

  await runMigrations();
  const passwordHash = await hashPassword(finalPassword);

  const pool = (await import('../db.js')).getPool();
  const existing = await pool.query<{ id: string; role: string }>(
    'SELECT id, role FROM users WHERE LOWER(email) = $1 LIMIT 1',
    [email],
  );

  let userId: string;
  let action: 'updated' | 'created';

  if (existing.rowCount && existing.rowCount > 0) {
    userId = existing.rows[0].id;
    action = 'updated';
    await pool.query(
      `UPDATE users
       SET role = 'admin',
           is_active = TRUE,
           email_verified = TRUE,
           email_verified_at = COALESCE(email_verified_at, NOW()),
           admin_approved = TRUE,
           password_hash = $1,
           password_updated_at = NOW(),
           failed_login_attempts = 0,
           locked_until = NULL,
           lockout_count_24h = 0,
           last_failed_login_at = NULL,
           updated_at = NOW()
       WHERE id = $2`,
      [passwordHash, userId],
    );
    await pool.query(
      'UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, NOW()) WHERE user_id = $1',
      [userId],
    );
  } else {
    action = 'created';
    const ins = await pool.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, role, full_name, is_active, password_updated_at, email_verified, email_verified_at, admin_approved)
       VALUES ($1, $2, 'admin', $3, TRUE, NOW(), TRUE, NOW(), TRUE)
       RETURNING id`,
      [email, passwordHash, fullName],
    );
    userId = ins.rows[0].id;
  }

  await recordSecurityAuditEvent({
    eventType: 'BREAK_GLASS_ADMIN_RESET',
    userId,
    email,
    details: { action, via: 'cli' },
  });

  console.log(`[break-glass] Admin ${action}: ${email} (id=${userId}, active=true, lockouts cleared)`);
  if (!providedPassword) {
    console.log(`[break-glass] Generiertes Einmal-Passwort: ${finalPassword}`);
  } else {
    console.log('[break-glass] Das per CLI uebergebene Passwort wurde gesetzt.');
  }

  await closePool();
}

main().catch(async (err) => {
  console.error('[break-glass] Fehler:', err instanceof Error ? err.message : err);
  await closePool().catch(() => undefined);
  process.exit(1);
});
