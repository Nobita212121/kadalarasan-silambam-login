import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  addRetentionTenYears,
  createDatabaseBackup,
  generateLogicalSqlDump,
  generateNextStudentCode,
  getAdminBootstrapStatus,
  getBackupDir,
  getDb,
  logAudit,
  startAutomaticDailyBackups,
  syncEnvAdminsIfConfigured,
} from './src/server/db.ts';
import {
  checkLoginRateLimit,
  clearLoginRateLimit,
  requireAdmin,
  requireAuth,
  requireStudent,
  type AuthenticatedRequest,
} from './src/server/middleware.ts';
import {
  computePercentage,
  generateTemporaryPassword,
  hashPassword,
  revokeSessionToken,
  signSessionToken,
  verifyPassword,
} from './src/server/security.ts';
import type {
  AttendanceStatus,
  StudentAttendanceStats,
  StudentStatus,
} from './src/shared/types.ts';

const PORT = 3000;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_REGEX = /^\d{4}-\d{2}$/;
const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,40}$/;

function todayYmd(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function currentMonthYm(): string {
  return todayYmd().slice(0, 7);
}

function shiftDateYmd(dateYmd: string, deltaDays: number): string {
  const [y, m, d] = dateYmd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function getStudentAttendanceStats(studentId: number, monthYm: string): StudentAttendanceStats {
  const db = getDb();
  const monthRow = db
    .prepare(
      `SELECT
         COUNT(*) AS scheduled,
         COALESCE(SUM(CASE WHEN status = 'present' THEN 1 ELSE 0 END), 0) AS present
       FROM attendance_records
       WHERE student_id = ? AND substr(attendance_date, 1, 7) = ?`,
    )
    .get(studentId, monthYm) as { scheduled: number; present: number };

  const overallRow = db
    .prepare(
      `SELECT
         COUNT(*) AS scheduled,
         COALESCE(SUM(CASE WHEN status = 'present' THEN 1 ELSE 0 END), 0) AS present
       FROM attendance_records
       WHERE student_id = ?`,
    )
    .get(studentId) as { scheduled: number; present: number };

  return {
    monthPresent: monthRow.present,
    monthScheduled: monthRow.scheduled,
    monthPercentage: computePercentage(monthRow.present, monthRow.scheduled),
    overallPresent: overallRow.present,
    overallScheduled: overallRow.scheduled,
    overallPercentage: computePercentage(overallRow.present, overallRow.scheduled),
  };
}

async function startServer() {
  // Initialize DB schema, 3 classes, optional env admins, and automatic daily backup scheduler
  getDb();
  await syncEnvAdminsIfConfigured();
  startAutomaticDailyBackups();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // Prevent browser caching of sensitive API responses
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  // --------------------------------------------------------------------------
  // PUBLIC ROUTES (Class Timings & Authentication Only)
  // --------------------------------------------------------------------------

  app.get('/api/public/classes', (_req, res) => {
    try {
      const db = getDb();
      const classes = db
        .prepare(
          `SELECT id, code, name, start_time AS startTime, end_time AS endTime, updated_at AS updatedAt
           FROM class_sessions
           ORDER BY id ASC`,
        )
        .all();
      res.json({ classes });
    } catch (err) {
      console.error('Failed to load public class timings:', err);
      res.status(500).json({ error: 'Unable to load class schedule.' });
    }
  });

  app.get('/api/auth/bootstrap-status', (_req, res) => {
    try {
      res.json(getAdminBootstrapStatus());
    } catch (err) {
      console.error('Bootstrap status check failed:', err);
      res.status(500).json({ error: 'Unable to check system setup status.' });
    }
  });

  app.post('/api/auth/bootstrap-admins', async (req, res) => {
    try {
      const status = getAdminBootstrapStatus();
      if (!status.needsBootstrap) {
        res.status(409).json({
          error: 'Administrator accounts are already configured. Sign in with your credentials.',
        });
        return;
      }

      const { admin1, admin2 } = req.body ?? {};
      if (!admin1 || !admin2) {
        res.status(400).json({ error: 'Both permanent administrator accounts must be provided.' });
        return;
      }

      const u1 = String(admin1.username ?? '').trim();
      const n1 = String(admin1.fullName ?? '').trim();
      const p1 = String(admin1.password ?? '');

      const u2 = String(admin2.username ?? '').trim();
      const n2 = String(admin2.fullName ?? '').trim();
      const p2 = String(admin2.password ?? '');

      if (!USERNAME_REGEX.test(u1) || !USERNAME_REGEX.test(u2)) {
        res.status(400).json({
          error:
            'Usernames must be 3–40 characters using letters, numbers, dots, underscores, or hyphens.',
        });
        return;
      }
      if (u1.toLowerCase() === u2.toLowerCase()) {
        res.status(400).json({ error: 'Both administrators must have distinct usernames.' });
        return;
      }
      if (n1.length < 2 || n2.length < 2) {
        res.status(400).json({ error: 'Full names are required for both administrators.' });
        return;
      }
      if (p1.length < 8 || p2.length < 8) {
        res.status(400).json({ error: 'Administrator passwords must be at least 8 characters long.' });
        return;
      }

      const hash1 = await hashPassword(p1);
      const hash2 = await hashPassword(p2);

      const db = getDb();
      db.exec('BEGIN IMMEDIATE');
      try {
        const countCheck = db.prepare('SELECT COUNT(*) AS cnt FROM admins').get() as { cnt: number };
        if (countCheck.cnt >= 2) {
          db.exec('ROLLBACK');
          res.status(409).json({ error: 'Administrators already initialized.' });
          return;
        }
        db.prepare('DELETE FROM admins').run();
        const insertAdmin = db.prepare(
          `INSERT INTO admins (id, username, full_name, role_title, password_hash)
           VALUES (?, ?, ?, ?, ?)`,
        );
        insertAdmin.run(1, u1, n1, 'Chief Master & Academy Founder', hash1);
        insertAdmin.run(2, u2, n2, 'Co-Administrator', hash2);
        logAudit({
          actorRole: 'system',
          actorId: null,
          actorUsername: 'first-run-setup',
          actionType: 'BOOTSTRAP_ADMINS',
          targetType: 'admins',
          targetId: '1,2',
          summary: `Initialized two permanent administrator accounts (${u1}, ${u2})`,
        });
        db.exec('COMMIT');
      } catch (innerErr) {
        db.exec('ROLLBACK');
        throw innerErr;
      }

      res.status(201).json({ ok: true });
    } catch (err) {
      console.error('Admin bootstrap failed:', err);
      res.status(500).json({ error: 'Failed to initialize administrator accounts.' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const portal = req.body?.portal;
      const username = String(req.body?.username ?? '').trim();
      const password = String(req.body?.password ?? '');

      if (portal !== 'admin' && portal !== 'student') {
        res.status(400).json({ error: 'Invalid login portal selected.' });
        return;
      }
      if (!username || !password) {
        res.status(400).json({ error: 'Username and password are required.' });
        return;
      }

      const rateKey = `${req.ip}:${portal}:${username.toLowerCase()}`;
      if (!checkLoginRateLimit(rateKey)) {
        res.status(429).json({
          error: 'Too many failed login attempts. Please wait 15 minutes before trying again.',
        });
        return;
      }

      const db = getDb();

      if (portal === 'admin') {
        const admin = db
          .prepare(
            `SELECT id, username, full_name AS fullName, role_title AS roleTitle, password_hash AS passwordHash
             FROM admins WHERE lower(username) = lower(?)`,
          )
          .get(username) as
          | { id: number; username: string; fullName: string; roleTitle: string; passwordHash: string }
          | undefined;

        if (!admin || !(await verifyPassword(password, admin.passwordHash))) {
          res.status(401).json({ error: 'Invalid administrator username or password.' });
          return;
        }

        clearLoginRateLimit(rateKey);
        const token = signSessionToken({
          userId: admin.id,
          role: 'admin',
          username: admin.username,
        });

        logAudit({
          actorRole: 'admin',
          actorId: admin.id,
          actorUsername: admin.username,
          actionType: 'ADMIN_LOGIN',
          targetType: 'session',
          targetId: String(admin.id),
          summary: `Administrator ${admin.username} signed in`,
        });

        res.json({
          token,
          user: {
            id: admin.id,
            role: 'admin',
            username: admin.username,
            fullName: admin.fullName,
            roleTitle: admin.roleTitle,
          },
        });
        return;
      }

      // Student Portal Login
      const student = db
        .prepare(
          `SELECT s.id, s.student_code AS studentCode, s.username, s.full_name AS fullName,
                  s.password_hash AS passwordHash, s.status, s.class_id AS classId,
                  c.name AS className, c.start_time AS classStartTime, c.end_time AS classEndTime
           FROM students s
           INNER JOIN class_sessions c ON c.id = s.class_id
           WHERE lower(s.username) = lower(?)`,
        )
        .get(username) as
        | {
            id: number;
            studentCode: string;
            username: string;
            fullName: string;
            passwordHash: string;
            status: StudentStatus;
            classId: number;
            className: string;
            classStartTime: string;
            classEndTime: string;
          }
        | undefined;

      if (!student || !(await verifyPassword(password, student.passwordHash))) {
        res.status(401).json({ error: 'Invalid student username or password.' });
        return;
      }

      if (student.status !== 'active') {
        res.status(403).json({
          error:
            'Your student account is currently inactive. Contact Master Moorthi (9840161381) to reactivate your account.',
        });
        return;
      }

      clearLoginRateLimit(rateKey);
      const token = signSessionToken({
        userId: student.id,
        role: 'student',
        username: student.username,
      });

      res.json({
        token,
        user: {
          id: student.id,
          role: 'student',
          studentCode: student.studentCode,
          username: student.username,
          fullName: student.fullName,
          classId: student.classId,
          className: student.className,
          classStartTime: student.classStartTime,
          classEndTime: student.classEndTime,
        },
      });
    } catch (err) {
      console.error('Login error:', err);
      res.status(500).json({ error: 'Unable to complete login right now.' });
    }
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.auth?.jti) {
      revokeSessionToken(req.auth.jti);
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    if (req.auth?.role === 'admin') {
      const admin = db
        .prepare(
          `SELECT id, username, full_name AS fullName, role_title AS roleTitle
           FROM admins WHERE id = ?`,
        )
        .get(req.auth.sub) as
        | { id: number; username: string; fullName: string; roleTitle: string }
        | undefined;
      if (!admin) {
        res.status(401).json({ error: 'Account not found.' });
        return;
      }
      res.json({ user: { ...admin, role: 'admin' } });
      return;
    }

    const student = db
      .prepare(
        `SELECT s.id, s.student_code AS studentCode, s.username, s.full_name AS fullName, s.status,
                s.class_id AS classId, c.name AS className, c.start_time AS classStartTime, c.end_time AS classEndTime
         FROM students s
         INNER JOIN class_sessions c ON c.id = s.class_id
         WHERE s.id = ?`,
      )
      .get(req.auth!.sub) as
      | {
          id: number;
          studentCode: string;
          username: string;
          fullName: string;
          status: StudentStatus;
          classId: number;
          className: string;
          classStartTime: string;
          classEndTime: string;
        }
      | undefined;

    if (!student || student.status !== 'active') {
      res.status(403).json({ error: 'Student account unavailable.' });
      return;
    }
    res.json({ user: { ...student, role: 'student' } });
  });

  // --------------------------------------------------------------------------
  // STUDENT ROUTES (Strictly Isolated to Own Record Only)
  // --------------------------------------------------------------------------

  app.get('/api/student/dashboard', requireAuth, requireStudent, (req: AuthenticatedRequest, res) => {
    try {
      const db = getDb();
      const studentId = req.auth!.sub;
      const monthYm = currentMonthYm();

      const student = db
        .prepare(
          `SELECT s.id, s.student_code AS studentCode, s.username, s.full_name AS fullName,
                  s.contact_phone AS contactPhone, s.guardian_phone AS guardianPhone,
                  s.admission_date AS admissionDate, s.class_id AS classId,
                  c.name AS className, c.start_time AS classStartTime, c.end_time AS classEndTime,
                  s.status, s.retention_until AS retentionUntil, s.notes,
                  s.created_at AS createdAt, s.updated_at AS updatedAt
           FROM students s
           INNER JOIN class_sessions c ON c.id = s.class_id
           WHERE s.id = ?`,
        )
        .get(studentId) as Record<string, unknown> | undefined;

      if (!student) {
        res.status(404).json({ error: 'Student profile not found.' });
        return;
      }

      const stats = getStudentAttendanceStats(studentId, monthYm);

      const recentHistory = db
        .prepare(
          `SELECT ar.id, ar.attendance_date AS attendanceDate, ar.status,
                  c.name AS className, (c.start_time || ' - ' || c.end_time) AS classTime
           FROM attendance_records ar
           INNER JOIN class_sessions c ON c.id = ar.class_id
           WHERE ar.student_id = ?
           ORDER BY ar.attendance_date DESC, ar.id DESC
           LIMIT 60`,
        )
        .all(studentId);

      res.json({
        student,
        currentMonth: monthYm,
        stats,
        recentHistory,
      });
    } catch (err) {
      console.error('Student dashboard fetch failed:', err);
      res.status(500).json({ error: 'Failed to load attendance summary.' });
    }
  });

  app.post(
    '/api/student/change-password',
    requireAuth,
    requireStudent,
    async (req: AuthenticatedRequest, res) => {
      try {
        const currentPassword = String(req.body?.currentPassword ?? '');
        const newPassword = String(req.body?.newPassword ?? '');

        if (!currentPassword || newPassword.length < 8) {
          res.status(400).json({
            error: 'Current password and a new password of at least 8 characters are required.',
          });
          return;
        }

        const db = getDb();
        const row = db
          .prepare('SELECT id, username, password_hash AS passwordHash FROM students WHERE id = ?')
          .get(req.auth!.sub) as { id: number; username: string; passwordHash: string } | undefined;

        if (!row || !(await verifyPassword(currentPassword, row.passwordHash))) {
          res.status(401).json({ error: 'Current password is incorrect.' });
          return;
        }

        const nextHash = await hashPassword(newPassword);
        db.prepare(`UPDATE students SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
          nextHash,
          row.id,
        );

        logAudit({
          actorRole: 'student',
          actorId: row.id,
          actorUsername: row.username,
          actionType: 'STUDENT_SELF_PASSWORD_CHANGE',
          targetType: 'student',
          targetId: String(row.id),
          summary: `Student ${row.username} updated their own password`,
        });

        res.json({ ok: true });
      } catch (err) {
        console.error('Student password change failed:', err);
        res.status(500).json({ error: 'Unable to update password.' });
      }
    },
  );

  // --------------------------------------------------------------------------
  // ADMINISTRATOR ROUTES (Equal Access for Both Permanent Admins)
  // --------------------------------------------------------------------------

  app.get('/api/admin/overview', requireAuth, requireAdmin, (_req, res) => {
    try {
      const db = getDb();
      const today = todayYmd();
      const monthYm = currentMonthYm();

      const counts = db
        .prepare(
          `SELECT
             COUNT(*) AS totalStudents,
             COALESCE(SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END), 0) AS activeStudents,
             COALESCE(SUM(CASE WHEN status = 'inactive' THEN 1 ELSE 0 END), 0) AS inactiveStudents
           FROM students`,
        )
        .get() as { totalStudents: number; activeStudents: number; inactiveStudents: number };

      const todayRow = db
        .prepare(
          `SELECT
             COUNT(*) AS markedTotal,
             COALESCE(SUM(CASE WHEN status = 'present' THEN 1 ELSE 0 END), 0) AS presentCount,
             COALESCE(SUM(CASE WHEN status = 'absent' THEN 1 ELSE 0 END), 0) AS absentCount
           FROM attendance_records
           WHERE attendance_date = ?`,
        )
        .get(today) as { markedTotal: number; presentCount: number; absentCount: number };

      const monthRow = db
        .prepare(
          `SELECT
             COUNT(*) AS scheduled,
             COALESCE(SUM(CASE WHEN status = 'present' THEN 1 ELSE 0 END), 0) AS present
           FROM attendance_records
           WHERE substr(attendance_date, 1, 7) = ?`,
        )
        .get(monthYm) as { scheduled: number; present: number };

      const classes = db
        .prepare(
          `SELECT
             c.id, c.code, c.name, c.start_time AS startTime, c.end_time AS endTime, c.updated_at AS updatedAt,
             COUNT(s.id) AS studentCount,
             COALESCE(SUM(CASE WHEN s.status = 'active' THEN 1 ELSE 0 END), 0) AS activeStudentCount
           FROM class_sessions c
           LEFT JOIN students s ON s.class_id = c.id
           GROUP BY c.id
           ORDER BY c.id ASC`,
        )
        .all();

      const recentAuditLogs = db
        .prepare(
          `SELECT id, actor_username AS actorUsername, action_type AS actionType,
                  target_type AS targetType, summary, created_at AS createdAt
           FROM audit_logs
           ORDER BY id DESC
           LIMIT 15`,
        )
        .all();

      res.json({
        totalStudents: counts.totalStudents,
        activeStudents: counts.activeStudents,
        inactiveStudents: counts.inactiveStudents,
        todayDate: today,
        todayPresent: todayRow.presentCount,
        todayAbsent: todayRow.absentCount,
        todayMarkedTotal: todayRow.markedTotal,
        currentMonth: monthYm,
        monthlyPresent: monthRow.present,
        monthlyScheduled: monthRow.scheduled,
        monthlyPercentage: computePercentage(monthRow.present, monthRow.scheduled),
        classes,
        recentAuditLogs,
      });
    } catch (err) {
      console.error('Admin overview failed:', err);
      res.status(500).json({ error: 'Unable to load dashboard overview.' });
    }
  });

  app.get('/api/admin/admins', requireAuth, requireAdmin, (_req, res) => {
    try {
      const db = getDb();
      const admins = db
        .prepare(
          `SELECT id, username, full_name AS fullName, role_title AS roleTitle,
                  created_at AS createdAt, updated_at AS updatedAt
           FROM admins ORDER BY id ASC`,
        )
        .all();
      res.json({ admins });
    } catch (err) {
      console.error('Failed to list admins:', err);
      res.status(500).json({ error: 'Failed to load administrator directory.' });
    }
  });

  app.post('/api/admin/admins/reset-password', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const targetAdminId = Number(req.body?.targetAdminId);
      const currentAdminPassword = String(req.body?.currentAdminPassword ?? '');
      const newPassword = String(req.body?.newPassword ?? '');

      if (![1, 2].includes(targetAdminId)) {
        res.status(400).json({ error: 'Invalid administrator ID.' });
        return;
      }
      if (!currentAdminPassword || newPassword.length < 8) {
        res.status(400).json({
          error: 'Your current password and a new password (min 8 characters) are required.',
        });
        return;
      }

      const db = getDb();
      const actingAdmin = db
        .prepare('SELECT id, username, password_hash AS passwordHash FROM admins WHERE id = ?')
        .get(req.auth!.sub) as { id: number; username: string; passwordHash: string } | undefined;

      if (!actingAdmin || !(await verifyPassword(currentAdminPassword, actingAdmin.passwordHash))) {
        res.status(401).json({ error: 'Your current administrator password is incorrect.' });
        return;
      }

      const targetAdmin = db
        .prepare('SELECT id, username FROM admins WHERE id = ?')
        .get(targetAdminId) as { id: number; username: string } | undefined;
      if (!targetAdmin) {
        res.status(404).json({ error: 'Target administrator not found.' });
        return;
      }

      const newHash = await hashPassword(newPassword);
      db.prepare(`UPDATE admins SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
        newHash,
        targetAdmin.id,
      );

      logAudit({
        actorRole: 'admin',
        actorId: actingAdmin.id,
        actorUsername: actingAdmin.username,
        actionType: 'ADMIN_PASSWORD_RESET',
        targetType: 'admin',
        targetId: String(targetAdmin.id),
        summary: `Administrator ${actingAdmin.username} reset password for admin account ${targetAdmin.username}`,
      });

      res.json({ ok: true });
    } catch (err) {
      console.error('Admin password reset failed:', err);
      res.status(500).json({ error: 'Failed to update administrator password.' });
    }
  });

  app.get('/api/admin/classes', requireAuth, requireAdmin, (_req, res) => {
    try {
      const db = getDb();
      const classes = db
        .prepare(
          `SELECT
             c.id, c.code, c.name, c.start_time AS startTime, c.end_time AS endTime, c.updated_at AS updatedAt,
             COUNT(s.id) AS studentCount,
             COALESCE(SUM(CASE WHEN s.status = 'active' THEN 1 ELSE 0 END), 0) AS activeStudentCount
           FROM class_sessions c
           LEFT JOIN students s ON s.class_id = c.id
           GROUP BY c.id
           ORDER BY c.id ASC`,
        )
        .all();
      res.json({ classes });
    } catch (err) {
      console.error('Failed to fetch classes:', err);
      res.status(500).json({ error: 'Unable to fetch class sessions.' });
    }
  });

  app.put('/api/admin/classes/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const classId = Number(req.params.id);
      if (![1, 2, 3].includes(classId)) {
        res.status(400).json({ error: 'Invalid class session ID. Must be 1, 2, or 3.' });
        return;
      }

      const startTime = String(req.body?.startTime ?? '').trim();
      const endTime = String(req.body?.endTime ?? '').trim();
      if (!TIME_REGEX.test(startTime) || !TIME_REGEX.test(endTime)) {
        res.status(400).json({ error: 'Start and end times must use 24-hour HH:MM format.' });
        return;
      }
      if (startTime >= endTime) {
        res.status(400).json({ error: 'Class ending time must be after starting time.' });
        return;
      }

      const db = getDb();
      db.prepare(
        `UPDATE class_sessions
         SET start_time = ?, end_time = ?, updated_by_admin_id = ?, updated_at = datetime('now')
         WHERE id = ?`,
      ).run(startTime, endTime, req.auth!.sub, classId);

      const updated = db
        .prepare(
          `SELECT id, code, name, start_time AS startTime, end_time AS endTime, updated_at AS updatedAt
           FROM class_sessions WHERE id = ?`,
        )
        .get(classId) as { id: number; name: string; startTime: string; endTime: string };

      logAudit({
        actorRole: 'admin',
        actorId: req.auth!.sub,
        actorUsername: req.auth!.username,
        actionType: 'CLASS_TIMING_UPDATE',
        targetType: 'class_session',
        targetId: String(classId),
        summary: `Updated ${updated.name} timing to ${startTime} - ${endTime}`,
      });

      res.json({ classSession: updated });
    } catch (err) {
      console.error('Class timing update failed:', err);
      res.status(500).json({ error: 'Unable to update class timing.' });
    }
  });

  app.get('/api/admin/students', requireAuth, requireAdmin, (req, res) => {
    try {
      const db = getDb();
      const search = String(req.query.search ?? '').trim().toLowerCase();
      const classIdParam = String(req.query.classId ?? 'all');
      const statusParam = String(req.query.status ?? 'all');
      const monthYm = currentMonthYm();

      const conditions: string[] = [];
      const params: Array<string | number> = [];

      if (classIdParam !== 'all' && ['1', '2', '3'].includes(classIdParam)) {
        conditions.push('s.class_id = ?');
        params.push(Number(classIdParam));
      }
      if (statusParam === 'active' || statusParam === 'inactive') {
        conditions.push('s.status = ?');
        params.push(statusParam);
      }
      if (search) {
        conditions.push(
          `(lower(s.full_name) LIKE ? OR lower(s.student_code) LIKE ? OR lower(s.username) LIKE ? OR s.contact_phone LIKE ? OR s.guardian_phone LIKE ?)`,
        );
        const likeTerm = `%${search}%`;
        params.push(likeTerm, likeTerm, likeTerm, likeTerm, likeTerm);
      }

      const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

      const rows = db
        .prepare(
          `SELECT
             s.id, s.student_code AS studentCode, s.username, s.full_name AS fullName,
             s.contact_phone AS contactPhone, s.guardian_phone AS guardianPhone,
             s.admission_date AS admissionDate, s.class_id AS classId,
             c.name AS className, c.start_time AS classStartTime, c.end_time AS classEndTime,
             s.status, s.retention_until AS retentionUntil, s.notes,
             s.created_at AS createdAt, s.updated_at AS updatedAt,
             COALESCE(SUM(CASE WHEN ar.status = 'present' AND substr(ar.attendance_date, 1, 7) = ? THEN 1 ELSE 0 END), 0) AS monthPresent,
             COALESCE(SUM(CASE WHEN substr(ar.attendance_date, 1, 7) = ? THEN 1 ELSE 0 END), 0) AS monthScheduled,
             COALESCE(SUM(CASE WHEN ar.status = 'present' THEN 1 ELSE 0 END), 0) AS overallPresent,
             COUNT(ar.id) AS overallScheduled
           FROM students s
           INNER JOIN class_sessions c ON c.id = s.class_id
           LEFT JOIN attendance_records ar ON ar.student_id = s.id
           ${whereSql}
           GROUP BY s.id
           ORDER BY s.status ASC, s.full_name ASC`,
        )
        .all(monthYm, monthYm, ...params) as Array<
        Record<string, unknown> & {
          monthPresent: number;
          monthScheduled: number;
          overallPresent: number;
          overallScheduled: number;
        }
      >;

      const students = rows.map((r) => ({
        id: r.id,
        studentCode: r.studentCode,
        username: r.username,
        fullName: r.fullName,
        contactPhone: r.contactPhone,
        guardianPhone: r.guardianPhone,
        admissionDate: r.admissionDate,
        classId: r.classId,
        className: r.className,
        classStartTime: r.classStartTime,
        classEndTime: r.classEndTime,
        status: r.status,
        retentionUntil: r.retentionUntil,
        notes: r.notes,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        stats: {
          monthPresent: r.monthPresent,
          monthScheduled: r.monthScheduled,
          monthPercentage: computePercentage(r.monthPresent, r.monthScheduled),
          overallPresent: r.overallPresent,
          overallScheduled: r.overallScheduled,
          overallPercentage: computePercentage(r.overallPresent, r.overallScheduled),
        },
      }));

      res.json({ students });
    } catch (err) {
      console.error('Failed to list students:', err);
      res.status(500).json({ error: 'Unable to load student records.' });
    }
  });

  app.post('/api/admin/students', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const fullName = String(req.body?.fullName ?? '').trim();
      const contactPhone = String(req.body?.contactPhone ?? '').trim();
      const guardianPhone = String(req.body?.guardianPhone ?? '').trim();
      const admissionDate = String(req.body?.admissionDate ?? todayYmd()).trim();
      const classId = Number(req.body?.classId);
      const username = String(req.body?.username ?? '').trim();
      const autoGenerate = Boolean(req.body?.autoGeneratePassword);
      const rawPassword = autoGenerate
        ? generateTemporaryPassword(10)
        : String(req.body?.password ?? '');
      const notes = String(req.body?.notes ?? '').trim().slice(0, 500);

      if (fullName.length < 2 || fullName.length > 120) {
        res.status(400).json({ error: 'Student full name must be 2–120 characters.' });
        return;
      }
      if (contactPhone.length < 6 || guardianPhone.length < 6) {
        res.status(400).json({ error: 'Both student contact and parent/guardian phone numbers are required.' });
        return;
      }
      if (!DATE_REGEX.test(admissionDate)) {
        res.status(400).json({ error: 'Admission date must be in YYYY-MM-DD format.' });
        return;
      }
      if (![1, 2, 3].includes(classId)) {
        res.status(400).json({ error: 'Student must be assigned to one of the 3 class sessions.' });
        return;
      }
      if (!USERNAME_REGEX.test(username)) {
        res.status(400).json({
          error:
            'Username must be 3–40 characters (letters, numbers, dots, underscores, or hyphens).',
        });
        return;
      }
      if (rawPassword.length < 8) {
        res.status(400).json({ error: 'Student password must be at least 8 characters long.' });
        return;
      }

      const db = getDb();
      const existingUsername = db
        .prepare('SELECT 1 FROM students WHERE lower(username) = lower(?)')
        .get(username);
      if (existingUsername) {
        res.status(409).json({ error: 'That username is already assigned to another student.' });
        return;
      }

      const passwordHash = await hashPassword(rawPassword);
      const studentCode = generateNextStudentCode(admissionDate);
      const retentionUntil = addRetentionTenYears(admissionDate);

      const insertRes = db
        .prepare(
          `INSERT INTO students (
             student_code, username, password_hash, full_name, contact_phone,
             guardian_phone, admission_date, class_id, status, retention_until, notes, created_by_admin_id
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
        )
        .run(
          studentCode,
          username,
          passwordHash,
          fullName,
          contactPhone,
          guardianPhone,
          admissionDate,
          classId,
          retentionUntil,
          notes,
          req.auth!.sub,
        );

      const newId = Number(insertRes.lastInsertRowid);
      const created = db
        .prepare(
          `SELECT s.id, s.student_code AS studentCode, s.username, s.full_name AS fullName,
                  s.contact_phone AS contactPhone, s.guardian_phone AS guardianPhone,
                  s.admission_date AS admissionDate, s.class_id AS classId,
                  c.name AS className, c.start_time AS classStartTime, c.end_time AS classEndTime,
                  s.status, s.retention_until AS retentionUntil, s.notes,
                  s.created_at AS createdAt, s.updated_at AS updatedAt
           FROM students s
           INNER JOIN class_sessions c ON c.id = s.class_id
           WHERE s.id = ?`,
        )
        .get(newId);

      logAudit({
        actorRole: 'admin',
        actorId: req.auth!.sub,
        actorUsername: req.auth!.username,
        actionType: 'STUDENT_CREATED',
        targetType: 'student',
        targetId: studentCode,
        summary: `Enrolled student ${fullName} (${studentCode}) in Class ${classId}`,
      });

      res.status(201).json({
        student: created,
        issuedCredentials: {
          username,
          studentCode,
          temporaryPassword: rawPassword,
        },
      });
    } catch (err) {
      console.error('Create student failed:', err);
      res.status(500).json({ error: 'Unable to create student account.' });
    }
  });

  app.put('/api/admin/students/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const studentId = Number(req.params.id);
      if (!Number.isInteger(studentId) || studentId <= 0) {
        res.status(400).json({ error: 'Invalid student ID.' });
        return;
      }

      const fullName = String(req.body?.fullName ?? '').trim();
      const contactPhone = String(req.body?.contactPhone ?? '').trim();
      const guardianPhone = String(req.body?.guardianPhone ?? '').trim();
      const admissionDate = String(req.body?.admissionDate ?? '').trim();
      const classId = Number(req.body?.classId);
      const notes = String(req.body?.notes ?? '').trim().slice(0, 500);

      if (fullName.length < 2 || fullName.length > 120) {
        res.status(400).json({ error: 'Student full name must be 2–120 characters.' });
        return;
      }
      if (contactPhone.length < 6 || guardianPhone.length < 6) {
        res.status(400).json({ error: 'Student contact and guardian phone numbers are required.' });
        return;
      }
      if (!DATE_REGEX.test(admissionDate)) {
        res.status(400).json({ error: 'Admission date must be YYYY-MM-DD.' });
        return;
      }
      if (![1, 2, 3].includes(classId)) {
        res.status(400).json({ error: 'Invalid class timing assigned.' });
        return;
      }

      const db = getDb();
      const existing = db
        .prepare('SELECT id, student_code AS studentCode FROM students WHERE id = ?')
        .get(studentId) as { id: number; studentCode: string } | undefined;

      if (!existing) {
        res.status(404).json({ error: 'Student record not found.' });
        return;
      }

      const retentionUntil = addRetentionTenYears(admissionDate);
      db.prepare(
        `UPDATE students
         SET full_name = ?, contact_phone = ?, guardian_phone = ?, admission_date = ?,
             class_id = ?, retention_until = ?, notes = ?, updated_at = datetime('now')
         WHERE id = ?`,
      ).run(fullName, contactPhone, guardianPhone, admissionDate, classId, retentionUntil, notes, studentId);

      logAudit({
        actorRole: 'admin',
        actorId: req.auth!.sub,
        actorUsername: req.auth!.username,
        actionType: 'STUDENT_UPDATED',
        targetType: 'student',
        targetId: existing.studentCode,
        summary: `Updated profile/class for ${fullName} (${existing.studentCode})`,
      });

      const updated = db
        .prepare(
          `SELECT s.id, s.student_code AS studentCode, s.username, s.full_name AS fullName,
                  s.contact_phone AS contactPhone, s.guardian_phone AS guardianPhone,
                  s.admission_date AS admissionDate, s.class_id AS classId,
                  c.name AS className, c.start_time AS classStartTime, c.end_time AS classEndTime,
                  s.status, s.retention_until AS retentionUntil, s.notes,
                  s.created_at AS createdAt, s.updated_at AS updatedAt
           FROM students s
           INNER JOIN class_sessions c ON c.id = s.class_id
           WHERE s.id = ?`,
        )
        .get(studentId);

      res.json({ student: updated });
    } catch (err) {
      console.error('Update student failed:', err);
      res.status(500).json({ error: 'Unable to update student details.' });
    }
  });

  app.patch(
    '/api/admin/students/:id/status',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      try {
        const studentId = Number(req.params.id);
        const nextStatus = req.body?.status;
        if (!Number.isInteger(studentId) || studentId <= 0) {
          res.status(400).json({ error: 'Invalid student ID.' });
          return;
        }
        if (nextStatus !== 'active' && nextStatus !== 'inactive') {
          res.status(400).json({ error: 'Status must be active or inactive.' });
          return;
        }

        const db = getDb();
        const existing = db
          .prepare('SELECT id, student_code AS studentCode, full_name AS fullName FROM students WHERE id = ?')
          .get(studentId) as { id: number; studentCode: string; fullName: string } | undefined;

        if (!existing) {
          res.status(404).json({ error: 'Student not found.' });
          return;
        }

        db.prepare(`UPDATE students SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(
          nextStatus,
          studentId,
        );

        logAudit({
          actorRole: 'admin',
          actorId: req.auth!.sub,
          actorUsername: req.auth!.username,
          actionType: nextStatus === 'active' ? 'STUDENT_REACTIVATED' : 'STUDENT_DEACTIVATED',
          targetType: 'student',
          targetId: existing.studentCode,
          summary: `${nextStatus === 'active' ? 'Reactivated' : 'Deactivated'} student ${existing.fullName} (${existing.studentCode}) — historical records preserved`,
        });

        res.json({ ok: true, status: nextStatus });
      } catch (err) {
        console.error('Student status change failed:', err);
        res.status(500).json({ error: 'Unable to update account status.' });
      }
    },
  );

  app.post(
    '/api/admin/students/:id/reset-password',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res) => {
      try {
        const studentId = Number(req.params.id);
        if (!Number.isInteger(studentId) || studentId <= 0) {
          res.status(400).json({ error: 'Invalid student ID.' });
          return;
        }

        const autoGenerate = Boolean(req.body?.autoGenerate);
        const newPassword = autoGenerate
          ? generateTemporaryPassword(10)
          : String(req.body?.newPassword ?? '');

        if (newPassword.length < 8) {
          res.status(400).json({ error: 'New password must be at least 8 characters long.' });
          return;
        }

        const db = getDb();
        const student = db
          .prepare('SELECT id, student_code AS studentCode, full_name AS fullName, username FROM students WHERE id = ?')
          .get(studentId) as
          | { id: number; studentCode: string; fullName: string; username: string }
          | undefined;

        if (!student) {
          res.status(404).json({ error: 'Student not found.' });
          return;
        }

        const passwordHash = await hashPassword(newPassword);
        db.prepare(`UPDATE students SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
          passwordHash,
          studentId,
        );

        logAudit({
          actorRole: 'admin',
          actorId: req.auth!.sub,
          actorUsername: req.auth!.username,
          actionType: 'STUDENT_PASSWORD_RESET',
          targetType: 'student',
          targetId: student.studentCode,
          summary: `Reset password for ${student.fullName} (${student.studentCode})`,
        });

        res.json({
          ok: true,
          username: student.username,
          studentCode: student.studentCode,
          temporaryPassword: newPassword,
        });
      } catch (err) {
        console.error('Student password reset failed:', err);
        res.status(500).json({ error: 'Unable to reset student password.' });
      }
    },
  );

  app.get('/api/admin/students/:id/history', requireAuth, requireAdmin, (req, res) => {
    try {
      const studentId = Number(req.params.id);
      if (!Number.isInteger(studentId) || studentId <= 0) {
        res.status(400).json({ error: 'Invalid student ID.' });
        return;
      }

      const db = getDb();
      const student = db
        .prepare(
          `SELECT s.id, s.student_code AS studentCode, s.username, s.full_name AS fullName,
                  s.contact_phone AS contactPhone, s.guardian_phone AS guardianPhone,
                  s.admission_date AS admissionDate, s.class_id AS classId,
                  c.name AS className, c.start_time AS classStartTime, c.end_time AS classEndTime,
                  s.status, s.retention_until AS retentionUntil, s.notes,
                  s.created_at AS createdAt, s.updated_at AS updatedAt
           FROM students s
           INNER JOIN class_sessions c ON c.id = s.class_id
           WHERE s.id = ?`,
        )
        .get(studentId);

      if (!student) {
        res.status(404).json({ error: 'Student not found.' });
        return;
      }

      const stats = getStudentAttendanceStats(studentId, currentMonthYm());
      const history = db
        .prepare(
          `SELECT ar.id, ar.attendance_date AS attendanceDate, ar.status,
                  c.name AS className, (c.start_time || ' - ' || c.end_time) AS classTime,
                  a.username AS markedBy
           FROM attendance_records ar
           INNER JOIN class_sessions c ON c.id = ar.class_id
           INNER JOIN admins a ON a.id = ar.marked_by_admin_id
           WHERE ar.student_id = ?
           ORDER BY ar.attendance_date DESC, ar.id DESC
           LIMIT 120`,
        )
        .all(studentId);

      res.json({ student, stats, history });
    } catch (err) {
      console.error('Student history failed:', err);
      res.status(500).json({ error: 'Unable to load student attendance history.' });
    }
  });

  // --------------------------------------------------------------------------
  // ATTENDANCE MARKING & EDITING (Duplicate-Safe Upsert)
  // --------------------------------------------------------------------------

  app.get('/api/admin/attendance', requireAuth, requireAdmin, (req, res) => {
    try {
      const date = String(req.query.date ?? todayYmd()).trim();
      const classId = Number(req.query.classId ?? 1);

      if (!DATE_REGEX.test(date)) {
        res.status(400).json({ error: 'Date must be in YYYY-MM-DD format.' });
        return;
      }
      if (![1, 2, 3].includes(classId)) {
        res.status(400).json({ error: 'Class ID must be 1, 2, or 3.' });
        return;
      }

      const db = getDb();
      const classSession = db
        .prepare(
          `SELECT id, code, name, start_time AS startTime, end_time AS endTime, updated_at AS updatedAt
           FROM class_sessions WHERE id = ?`,
        )
        .get(classId);

      // Show all active students in this class + any inactive student who already has a historical entry on this exact date
      const rows = db
        .prepare(
          `SELECT
             s.id AS studentId,
             s.student_code AS studentCode,
             s.full_name AS fullName,
             s.contact_phone AS contactPhone,
             ar.status AS status,
             ar.updated_at AS recordUpdatedAt
           FROM students s
           LEFT JOIN attendance_records ar
             ON ar.student_id = s.id AND ar.class_id = ? AND ar.attendance_date = ?
           WHERE (s.class_id = ? AND s.status = 'active')
              OR (ar.id IS NOT NULL)
           ORDER BY s.full_name ASC`,
        )
        .all(classId, date, classId);

      res.json({ date, classSession, rows });
    } catch (err) {
      console.error('Load attendance sheet failed:', err);
      res.status(500).json({ error: 'Unable to load attendance sheet.' });
    }
  });

  app.post('/api/admin/attendance', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const date = String(req.body?.date ?? '').trim();
      const classId = Number(req.body?.classId);
      const records = Array.isArray(req.body?.records) ? req.body.records : null;

      if (!DATE_REGEX.test(date)) {
        res.status(400).json({ error: 'Valid YYYY-MM-DD date is required.' });
        return;
      }
      if (![1, 2, 3].includes(classId)) {
        res.status(400).json({ error: 'Valid class ID (1, 2, or 3) is required.' });
        return;
      }
      if (!records || records.length === 0) {
        res.status(400).json({ error: 'No attendance entries submitted.' });
        return;
      }

      // Deduplicate in payload to reject/collapse duplicate student IDs safely
      const deduped = new Map<number, AttendanceStatus>();
      for (const item of records) {
        const studentId = Number(item?.studentId);
        const status = item?.status;
        if (!Number.isInteger(studentId) || studentId <= 0) {
          res.status(400).json({ error: 'Invalid student ID in attendance list.' });
          return;
        }
        if (status !== 'present' && status !== 'absent') {
          res.status(400).json({ error: 'Attendance status must be present or absent.' });
          return;
        }
        deduped.set(studentId, status);
      }

      const db = getDb();
      const verifyStudentStmt = db.prepare(
        `SELECT s.id, s.class_id AS classId, s.status
         FROM students s
         LEFT JOIN attendance_records ar
           ON ar.student_id = s.id AND ar.class_id = ? AND ar.attendance_date = ?
         WHERE s.id = ? AND ((s.class_id = ? AND s.status = 'active') OR ar.id IS NOT NULL)`,
      );

      const upsertStmt = db.prepare(
        `INSERT INTO attendance_records (student_id, class_id, attendance_date, status, marked_by_admin_id)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(student_id, class_id, attendance_date) DO UPDATE SET
           status = excluded.status,
           marked_by_admin_id = excluded.marked_by_admin_id,
           updated_at = datetime('now')`,
      );

      let presentCount = 0;
      let absentCount = 0;

      db.exec('BEGIN IMMEDIATE');
      try {
        for (const [studentId, status] of deduped.entries()) {
          const valid = verifyStudentStmt.get(classId, date, studentId, classId);
          if (!valid) {
            db.exec('ROLLBACK');
            res.status(400).json({
              error: `Student #${studentId} is not an active member of Class ${classId}.`,
            });
            return;
          }
          upsertStmt.run(studentId, classId, date, status, req.auth!.sub);
          if (status === 'present') presentCount++;
          else absentCount++;
        }

        logAudit({
          actorRole: 'admin',
          actorId: req.auth!.sub,
          actorUsername: req.auth!.username,
          actionType: 'ATTENDANCE_SAVED',
          targetType: 'attendance',
          targetId: `${date}:class-${classId}`,
          summary: `Saved attendance for ${date} (Class ${classId}): ${presentCount} Present, ${absentCount} Absent`,
        });
        db.exec('COMMIT');
      } catch (innerErr) {
        db.exec('ROLLBACK');
        throw innerErr;
      }

      res.json({
        ok: true,
        date,
        classId,
        savedCount: deduped.size,
        presentCount,
        absentCount,
      });
    } catch (err) {
      console.error('Save attendance failed:', err);
      res.status(500).json({ error: 'Unable to save attendance records.' });
    }
  });

  // --------------------------------------------------------------------------
  // DAILY, WEEKLY & MONTHLY REPORTS
  // --------------------------------------------------------------------------

  app.get('/api/admin/reports', requireAuth, requireAdmin, (req, res) => {
    try {
      const mode = String(req.query.mode ?? 'monthly');
      const anchorDate = String(req.query.date ?? todayYmd()).trim();
      const monthYm = String(req.query.month ?? currentMonthYm()).trim();
      const classIdParam = String(req.query.classId ?? 'all');

      if (!['daily', 'weekly', 'monthly'].includes(mode)) {
        res.status(400).json({ error: 'Report mode must be daily, weekly, or monthly.' });
        return;
      }

      let startDate = anchorDate;
      let endDate = anchorDate;

      if (mode === 'daily') {
        if (!DATE_REGEX.test(anchorDate)) {
          res.status(400).json({ error: 'Invalid date parameter.' });
          return;
        }
        startDate = anchorDate;
        endDate = anchorDate;
      } else if (mode === 'weekly') {
        if (!DATE_REGEX.test(anchorDate)) {
          res.status(400).json({ error: 'Invalid anchor date parameter.' });
          return;
        }
        startDate = shiftDateYmd(anchorDate, -6);
        endDate = anchorDate;
      } else {
        if (!MONTH_REGEX.test(monthYm)) {
          res.status(400).json({ error: 'Invalid month parameter (YYYY-MM).' });
          return;
        }
        startDate = `${monthYm}-01`;
        endDate = `${monthYm}-31`;
      }

      const db = getDb();
      const classFilterSql =
        classIdParam !== 'all' && ['1', '2', '3'].includes(classIdParam) ? 'WHERE s.class_id = ?' : '';
      const params: Array<string | number> = [startDate, endDate];
      if (classFilterSql) params.push(Number(classIdParam));

      const rows = db
        .prepare(
          `SELECT
             s.id AS studentId,
             s.student_code AS studentCode,
             s.full_name AS fullName,
             s.class_id AS classId,
             c.name AS className,
             s.status AS accountStatus,
             COALESCE(SUM(CASE WHEN ar.status = 'present' THEN 1 ELSE 0 END), 0) AS presentCount,
             COALESCE(SUM(CASE WHEN ar.status = 'absent' THEN 1 ELSE 0 END), 0) AS absentCount,
             COUNT(ar.id) AS totalScheduled
           FROM students s
           INNER JOIN class_sessions c ON c.id = s.class_id
           LEFT JOIN attendance_records ar
             ON ar.student_id = s.id
            AND ar.attendance_date >= ?
            AND ar.attendance_date <= ?
           ${classFilterSql}
           GROUP BY s.id
           HAVING totalScheduled > 0 OR s.status = 'active'
           ORDER BY c.id ASC, s.full_name ASC`,
        )
        .all(...params) as Array<{
        studentId: number;
        studentCode: string;
        fullName: string;
        classId: number;
        className: string;
        accountStatus: StudentStatus;
        presentCount: number;
        absentCount: number;
        totalScheduled: number;
      }>;

      let totalPresent = 0;
      let totalAbsent = 0;
      let totalScheduled = 0;

      const reportRows = rows.map((r) => {
        totalPresent += r.presentCount;
        totalAbsent += r.absentCount;
        totalScheduled += r.totalScheduled;
        return {
          ...r,
          attendancePercentage: computePercentage(r.presentCount, r.totalScheduled),
        };
      });

      res.json({
        mode,
        startDate,
        endDate,
        summary: {
          totalStudents: reportRows.length,
          totalPresent,
          totalAbsent,
          totalScheduled,
          overallPercentage: computePercentage(totalPresent, totalScheduled),
        },
        rows: reportRows,
      });
    } catch (err) {
      console.error('Report generation failed:', err);
      res.status(500).json({ error: 'Unable to generate attendance report.' });
    }
  });

  // --------------------------------------------------------------------------
  // DATABASE BACKUPS & 10-YEAR ARCHIVAL EXPORT
  // --------------------------------------------------------------------------

  app.get('/api/admin/backups', requireAuth, requireAdmin, (_req, res) => {
    try {
      const db = getDb();
      const backups = db
        .prepare(
          `SELECT id, file_name AS fileName, backup_type AS backupType, size_bytes AS sizeBytes,
                  student_count AS studentCount, attendance_count AS attendanceCount,
                  checksum_sha256 AS checksumSha256, created_by AS createdBy, created_at AS createdAt
           FROM backup_history
           ORDER BY id DESC
           LIMIT 30`,
        )
        .all();
      res.json({
        retentionPolicyYears: 10,
        automaticSchedule: 'Daily SQLite Hot Snapshot',
        backups,
      });
    } catch (err) {
      console.error('Load backup history failed:', err);
      res.status(500).json({ error: 'Unable to fetch backup history.' });
    }
  });

  app.post('/api/admin/backups', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const entry = await createDatabaseBackup('manual_admin', req.auth!.username);
      logAudit({
        actorRole: 'admin',
        actorId: req.auth!.sub,
        actorUsername: req.auth!.username,
        actionType: 'MANUAL_BACKUP_CREATED',
        targetType: 'backup',
        targetId: entry.fileName,
        summary: `Created database snapshot ${entry.fileName} (${entry.studentCount} students, ${entry.attendanceCount} attendance rows)`,
      });
      res.status(201).json({ backup: entry });
    } catch (err) {
      console.error('Manual backup failed:', err);
      res.status(500).json({ error: 'Unable to create database backup.' });
    }
  });

  app.get('/api/admin/backups/:id/download', requireAuth, requireAdmin, (req, res) => {
    try {
      const backupId = Number(req.params.id);
      if (!Number.isInteger(backupId) || backupId <= 0) {
        res.status(400).json({ error: 'Invalid backup ID.' });
        return;
      }

      const db = getDb();
      const entry = db
        .prepare('SELECT file_name AS fileName FROM backup_history WHERE id = ?')
        .get(backupId) as { fileName: string } | undefined;

      if (!entry) {
        res.status(404).json({ error: 'Backup record not found.' });
        return;
      }

      const baseDir = path.resolve(getBackupDir());
      const resolvedPath = path.resolve(baseDir, path.basename(entry.fileName));
      if (!resolvedPath.startsWith(baseDir + path.sep) || !fs.existsSync(resolvedPath)) {
        res.status(404).json({ error: 'Backup file unavailable on disk.' });
        return;
      }

      res.download(resolvedPath, entry.fileName);
    } catch (err) {
      console.error('Download backup failed:', err);
      res.status(500).json({ error: 'Unable to download backup file.' });
    }
  });

  app.get('/api/admin/export/sql', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const dump = generateLogicalSqlDump();
      const fileName = `kadalarasan_academy_dump_${todayYmd()}.sql`;
      logAudit({
        actorRole: 'admin',
        actorId: req.auth!.sub,
        actorUsername: req.auth!.username,
        actionType: 'SQL_DUMP_EXPORTED',
        targetType: 'export',
        targetId: fileName,
        summary: `Exported complete relational SQL archive (${fileName})`,
      });
      res.setHeader('Content-Type', 'application/sql; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.send(dump);
    } catch (err) {
      console.error('SQL export failed:', err);
      res.status(500).json({ error: 'Unable to generate SQL export.' });
    }
  });

  const httpServer = http.createServer(app);

  // --------------------------------------------------------------------------
  // VITE / STATIC SERVING
  // --------------------------------------------------------------------------

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: { server: httpServer },
        ws: { server: httpServer },
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Kadalarasan Silambam Academy Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
