# Kadalarasan Silambam Sports & Martial Arts Academy — Installation, Database & Hosting Guide

## 1. System Overview
- **Frontend**: React 19 + TypeScript + Tailwind CSS (Navy Blue `#0B1F3A` & White `#FFFFFF`, mobile-responsive).
- **Backend**: Node.js 22 + Express (`server.ts`) with `scrypt` password hashing, HMAC-SHA256 Bearer tokens, login rate-limiting, and strict role-based access control (`admin` vs `student`).
- **Database**: Built-in relational SQLite 3 (`node:sqlite` in WAL + `FULL` synchronous mode) defined in `database/schema.sql` with foreign-key constraints, duplicate-prevention unique keys, 10-year retention metadata (`retention_until`), immutable audit logging (`audit_logs`), and automated daily hot snapshots (`data/backups/`).

## 2. Initial Administrator Credentials
- For security, no hardcoded plaintext passwords are stored in source code.
- **Preview / First-Run Setup**: Open the **Administrator Login** tab on first launch to set the usernames and passwords for **Permanent Admin 1 (Master Moorthi)** and **Permanent Admin 2 (Co-Administrator)**. Once submitted, the bootstrap endpoint permanently locks.
- **Environment-Managed Credentials**: Alternatively, configure `ADMIN_1_USERNAME`, `ADMIN_1_PASSWORD`, `ADMIN_2_USERNAME`, and `ADMIN_2_PASSWORD` in your server environment / `.env` file (see `.env.example`) to provision or override both admin accounts on startup.

## 3. Local Installation Instructions
```bash
# 1. Install dependencies
npm install

# 2. Configure optional environment variables
cp .env.example .env

# 3. Start development server (Express + Vite on port 3000)
npm run dev
```

## 4. Production Build & Self-Hosting Instructions
```bash
# Build static frontend bundle into dist/
npm run build

# Start production server on port 3000
NODE_ENV=production npm start
```

### Hosting Checklist for 10+ Year Retention
1. **Persistent Disk Volume**: Mount a persistent volume at `/app/data` (or set `SQLITE_DB_PATH` to your mounted disk) so `kadalarasan_academy.db` and `data/backups/` survive container restarts and upgrades.
2. **Off-Site Backups**: Periodically download `.db` snapshots or `.sql` relational dumps from **Admin Dashboard → Classes & Backups** to external encrypted storage (e.g., S3, Google Cloud Storage, or academy offline drive).
3. **HTTPS & Secrets**: Run behind an HTTPS reverse proxy (Nginx, Caddy, or Cloud Run) and set a strong `SESSION_SECRET` (32+ random characters) in environment secrets.
4. **Optional PostgreSQL Migration**: `database/schema.sql` uses standard ANSI SQL types (`admins`, `class_sessions`, `students`, `attendance_records`, `audit_logs`, `backup_history`). You can import the exported `.sql` dump directly into PostgreSQL 15+ if scaling across multiple regions.
