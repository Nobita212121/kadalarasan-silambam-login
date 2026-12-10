import type { NextFunction, Request, Response } from 'express';
import { getDb } from './db.ts';
import { verifySessionToken, type SessionTokenPayload } from './security.ts';

export interface AuthenticatedRequest extends Request {
  auth?: SessionTokenPayload;
  rawToken?: string;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication token missing.' });
    return;
  }

  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  req.auth = payload;
  req.rawToken = token;
  next();
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.auth || req.auth.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privileges required.' });
    return;
  }

  const db = getDb();
  const admin = db
    .prepare('SELECT id, username FROM admins WHERE id = ?')
    .get(req.auth.sub) as { id: number; username: string } | undefined;

  if (!admin) {
    res.status(403).json({ error: 'Administrator account not found.' });
    return;
  }

  next();
}

export function requireStudent(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.auth || req.auth.role !== 'student') {
    res.status(403).json({ error: 'Student portal access only.' });
    return;
  }

  const db = getDb();
  const student = db
    .prepare('SELECT id, status FROM students WHERE id = ?')
    .get(req.auth.sub) as { id: number; status: string } | undefined;

  if (!student) {
    res.status(403).json({ error: 'Student account not found.' });
    return;
  }

  if (student.status !== 'active') {
    res.status(403).json({
      error: 'Your account is currently inactive. Contact Master Moorthi (9840161381) to reactivate.',
    });
    return;
  }

  next();
}

// In-memory sliding window rate limiter for login attempts
const loginAttempts = new Map<string, number[]>();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 25;

export function checkLoginRateLimit(key: string): boolean {
  const now = Date.now();
  const existing = (loginAttempts.get(key) || []).filter((ts) => now - ts < WINDOW_MS);
  if (existing.length >= MAX_ATTEMPTS) {
    loginAttempts.set(key, existing);
    return false;
  }
  existing.push(now);
  loginAttempts.set(key, existing);
  return true;
}

export function clearLoginRateLimit(key: string): void {
  loginAttempts.delete(key);
}
