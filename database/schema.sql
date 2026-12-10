-- ============================================================================
-- Kadalarasan Silambam Sports & Martial Arts Academy
-- Permanent Attendance Management Relational Database Schema
-- Minimum 10-Year Record Retention Architecture
-- Compatible with SQLite 3 (built-in runtime) and PostgreSQL 15+ (see notes)
-- ============================================================================

-- 1. Permanent Administrators (Strictly capped at exactly 2 accounts: id 1 & 2)
CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY CHECK (id IN (1, 2)),
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  full_name TEXT NOT NULL,
  role_title TEXT NOT NULL DEFAULT 'Academy Administrator',
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 2. Three Independent Class Timings
CREATE TABLE IF NOT EXISTS class_sessions (
  id INTEGER PRIMARY KEY CHECK (id IN (1, 2, 3)),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  start_time TEXT NOT NULL, -- 24h HH:MM format (e.g. '06:00')
  end_time TEXT NOT NULL,   -- 24h HH:MM format (e.g. '07:30')
  updated_by_admin_id INTEGER REFERENCES admins(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 3. Permanent Student Directory (No automatic deletion; minimum 10-year retention)
CREATE TABLE IF NOT EXISTS students (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_code TEXT NOT NULL UNIQUE, -- Auto-generated unique ID: KSA-YYYY-XXXX
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  contact_phone TEXT NOT NULL,
  guardian_phone TEXT NOT NULL,
  admission_date TEXT NOT NULL, -- YYYY-MM-DD
  class_id INTEGER NOT NULL REFERENCES class_sessions(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  retention_until TEXT NOT NULL, -- admission_date + 10 years (YYYY-MM-DD)
  notes TEXT NOT NULL DEFAULT '',
  created_by_admin_id INTEGER REFERENCES admins(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_students_class_status ON students(class_id, status);
CREATE INDEX IF NOT EXISTS idx_students_code ON students(student_code);

-- 4. Permanent Attendance History (Duplicate entries strictly blocked)
CREATE TABLE IF NOT EXISTS attendance_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  class_id INTEGER NOT NULL REFERENCES class_sessions(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  attendance_date TEXT NOT NULL, -- YYYY-MM-DD
  status TEXT NOT NULL CHECK (status IN ('present', 'absent')),
  marked_by_admin_id INTEGER NOT NULL REFERENCES admins(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(student_id, class_id, attendance_date)
);

CREATE INDEX IF NOT EXISTS idx_attendance_date_class ON attendance_records(attendance_date, class_id);
CREATE INDEX IF NOT EXISTS idx_attendance_student_date ON attendance_records(student_id, attendance_date);

-- 5. Immutable 10-Year Audit Log (Tracks edits, status transitions, password resets, backups)
CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_role TEXT NOT NULL CHECK (actor_role IN ('admin', 'student', 'system')),
  actor_id INTEGER,
  actor_username TEXT NOT NULL,
  action_type TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_audit_created_at ON audit_logs(created_at);

-- 6. Automated & Manual Backup Registry
CREATE TABLE IF NOT EXISTS backup_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file_name TEXT NOT NULL,
  backup_type TEXT NOT NULL CHECK (backup_type IN ('auto_daily', 'manual_admin')),
  size_bytes INTEGER NOT NULL,
  student_count INTEGER NOT NULL,
  attendance_count INTEGER NOT NULL,
  checksum_sha256 TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
