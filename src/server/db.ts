import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { backup as sqliteBackup, DatabaseSync } from 'node:sqlite';
import { hashPassword } from './security.ts';
import type { BackupEntry } from '../shared/types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const BACKUP_DIR = path.resolve(DATA_DIR, 'backups');

export function resolveDbPath(): string {
  const envPath = process.env.SQLITE_DB_PATH?.trim();
  if (envPath) {
    return path.resolve(process.cwd(), envPath);
  }
  return path.join(DATA_DIR, 'kadalarasan_academy.db');
}

export function getBackupDir(): string {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  return BACKUP_DIR;
}

let dbInstance: DatabaseSync | null = null;
let backupIntervalHandle: NodeJS.Timeout | null = null;

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    const dbPath = resolveDbPath();
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    fs.mkdirSync(BACKUP_DIR, { recursive: true });

    const db = new DatabaseSync(dbPath);
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA foreign_keys = ON;');
    db.exec('PRAGMA synchronous = FULL;');

    const schemaPath = path.resolve(process.cwd(), 'database/schema.sql');
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    db.exec(schemaSql);

    // Seed the 3 independent class groups if not present
    const classCountRow = db.prepare('SELECT COUNT(*) AS cnt FROM class_sessions').get() as { cnt: number };
    if (classCountRow.cnt === 0) {
      const insertClass = db.prepare(
        `INSERT INTO class_sessions (id, code, name, start_time, end_time) VALUES (?, ?, ?, ?, ?)`,
      );
      insertClass.run(1, 'MORNING', 'Morning Session (Saturday & Sunday)', '06:00', '07:30');
      insertClass.run(2, 'EVENING_1', 'Evening Session 1 (Wednesday & Friday)', '16:30', '18:00');
      insertClass.run(3, 'EVENING_2', 'Evening Session 2 (Thursday & Sunday)', '18:15', '19:45');
    } else {
      db.prepare(`UPDATE class_sessions SET name = ? WHERE id = 1 AND name = 'Morning Session'`).run(
        'Morning Session (Saturday & Sunday)',
      );
      db.prepare(`UPDATE class_sessions SET name = ? WHERE id = 2 AND name = 'Evening Session 1'`).run(
        'Evening Session 1 (Wednesday & Friday)',
      );
      db.prepare(`UPDATE class_sessions SET name = ? WHERE id = 3 AND name = 'Evening Session 2'`).run(
        'Evening Session 2 (Thursday & Sunday)',
      );
    }

    dbInstance = db;
  }
  return dbInstance;
}

export async function syncEnvAdminsIfConfigured(): Promise<void> {
  const db = getDb();
  const configs = [
    {
      id: 1,
      username: process.env.ADMIN_1_USERNAME?.trim() || 'master.moorthi',
      password: process.env.ADMIN_1_PASSWORD?.trim() || '',
      fullName: 'Master Moorthi',
      roleTitle: 'Chief Master & Academy Founder',
    },
    {
      id: 2,
      username: process.env.ADMIN_2_USERNAME?.trim() || 'academy.admin2',
      password: process.env.ADMIN_2_PASSWORD?.trim() || '',
      fullName: 'Co-Administrator',
      roleTitle: 'Academy Administrator',
    },
  ];

  for (const cfg of configs) {
    if (!cfg.password) continue;
    const passwordHash = await hashPassword(cfg.password);
    db.prepare(
      `INSERT INTO admins (id, username, full_name, role_title, password_hash, updated_at)
       VALUES (?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(id) DO UPDATE SET
         username = excluded.username,
         password_hash = excluded.password_hash,
         updated_at = datetime('now')`,
    ).run(cfg.id, cfg.username, cfg.fullName, cfg.roleTitle, passwordHash);
  }
}

export function getAdminBootstrapStatus(): {
  needsBootstrap: boolean;
  envConfigured: boolean;
  adminCount: number;
} {
  const db = getDb();
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM admins').get() as { cnt: number };
  const envConfigured = Boolean(
    process.env.ADMIN_1_PASSWORD?.trim() && process.env.ADMIN_2_PASSWORD?.trim(),
  );
  return {
    needsBootstrap: row.cnt < 2 && !envConfigured,
    envConfigured,
    adminCount: row.cnt,
  };
}

export function addRetentionTenYears(dateYmd: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateYmd);
  if (!match) {
    const now = new Date();
    now.setFullYear(now.getFullYear() + 10);
    return now.toISOString().slice(0, 10);
  }
  const year = Number(match[1]) + 10;
  return `${year}-${match[2]}-${match[3]}`;
}

export function generateNextStudentCode(admissionDate: string): string {
  const db = getDb();
  const year = /^\d{4}/.test(admissionDate)
    ? admissionDate.slice(0, 4)
    : String(new Date().getFullYear());
  const row = db
    .prepare('SELECT COALESCE(MAX(id), 0) + 1 AS nextSeq FROM students')
    .get() as { nextSeq: number };
  const seqStr = String(row.nextSeq).padStart(4, '0');
  let candidate = `KSA-${year}-${seqStr}`;
  let offset = 1;
  while (db.prepare('SELECT 1 FROM students WHERE student_code = ?').get(candidate)) {
    candidate = `KSA-${year}-${String(row.nextSeq + offset).padStart(4, '0')}`;
    offset++;
  }
  return candidate;
}

export function logAudit(params: {
  actorRole: 'admin' | 'student' | 'system';
  actorId: number | null;
  actorUsername: string;
  actionType: string;
  targetType: string;
  targetId: string;
  summary: string;
}): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO audit_logs (actor_role, actor_id, actor_username, action_type, target_type, target_id, summary)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    params.actorRole,
    params.actorId,
    params.actorUsername,
    params.actionType,
    params.targetType,
    params.targetId,
    params.summary,
  );
}

export async function createDatabaseBackup(
  backupType: 'auto_daily' | 'manual_admin',
  createdBy: string,
): Promise<BackupEntry> {
  const db = getDb();
  const backupDir = getBackupDir();
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fileName = `kadalarasan_backup_${timestamp}.db`;
  const destPath = path.join(backupDir, fileName);

  await sqliteBackup(db, destPath);

  const fileBuffer = fs.readFileSync(destPath);
  const checksumSha256 = crypto.createHash('sha256').update(fileBuffer).digest('hex');
  const sizeBytes = fileBuffer.length;

  const studentCount = (db.prepare('SELECT COUNT(*) AS cnt FROM students').get() as { cnt: number }).cnt;
  const attendanceCount = (
    db.prepare('SELECT COUNT(*) AS cnt FROM attendance_records').get() as { cnt: number }
  ).cnt;

  const insertResult = db
    .prepare(
      `INSERT INTO backup_history (file_name, backup_type, size_bytes, student_count, attendance_count, checksum_sha256, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(fileName, backupType, sizeBytes, studentCount, attendanceCount, checksumSha256, createdBy);

  const inserted = db
    .prepare(
      `SELECT id, file_name AS fileName, backup_type AS backupType, size_bytes AS sizeBytes,
              student_count AS studentCount, attendance_count AS attendanceCount,
              checksum_sha256 AS checksumSha256, created_by AS createdBy, created_at AS createdAt
       FROM backup_history WHERE id = ?`,
    )
    .get(Number(insertResult.lastInsertRowid)) as unknown as BackupEntry;

  return inserted;
}

export function startAutomaticDailyBackups(): void {
  if (backupIntervalHandle) return;
  const db = getDb();
  const today = new Date().toISOString().slice(0, 10);
  const existingToday = db
    .prepare(`SELECT 1 FROM backup_history WHERE substr(created_at, 1, 10) = ? LIMIT 1`)
    .get(today);

  if (!existingToday) {
    createDatabaseBackup('auto_daily', 'system-scheduler').catch((err) => {
      console.error('Initial daily backup failed:', err);
    });
  }

  // Check every 6 hours if today's automated daily backup has run
  backupIntervalHandle = setInterval(() => {
    try {
      const currentDay = new Date().toISOString().slice(0, 10);
      const exists = getDb()
        .prepare(`SELECT 1 FROM backup_history WHERE substr(created_at, 1, 10) = ? LIMIT 1`)
        .get(currentDay);
      if (!exists) {
        createDatabaseBackup('auto_daily', 'system-scheduler').catch((err) => {
          console.error('Scheduled daily backup failed:', err);
        });
      }
    } catch (err) {
      console.error('Backup scheduler check failed:', err);
    }
  }, 6 * 60 * 60 * 1000);
  backupIntervalHandle.unref();
}

function sqlLiteral(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') return String(val);
  return `'${String(val).replace(/'/g, "''")}'`;
}

export function generateLogicalSqlDump(): string {
  const db = getDb();
  const schemaPath = path.resolve(process.cwd(), 'database/schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');

  const lines: string[] = [
    '-- Kadalarasan Silambam Sports & Martial Arts Academy — Full Relational Backup Dump',
    `-- Generated at: ${new Date().toISOString()}`,
    '-- Retention Policy: Minimum 10 Years',
    '',
    'BEGIN TRANSACTION;',
    '',
    schemaSql,
    '',
  ];

  const tables = [
    { name: 'admins', orderBy: 'id' },
    { name: 'class_sessions', orderBy: 'id' },
    { name: 'students', orderBy: 'id' },
    { name: 'attendance_records', orderBy: 'id' },
    { name: 'audit_logs', orderBy: 'id' },
  ];

  for (const tbl of tables) {
    const rows = db.prepare(`SELECT * FROM ${tbl.name} ORDER BY ${tbl.orderBy} ASC`).all() as Record<
      string,
      unknown
    >[];
    lines.push(`-- Table: ${tbl.name} (${rows.length} rows)`);
    for (const row of rows) {
      const cols = Object.keys(row);
      const vals = cols.map((c) => sqlLiteral(row[c]));
      lines.push(`INSERT OR REPLACE INTO ${tbl.name} (${cols.join(', ')}) VALUES (${vals.join(', ')});`);
    }
    lines.push('');
  }

  lines.push('COMMIT;');
  return lines.join('\n');
}
