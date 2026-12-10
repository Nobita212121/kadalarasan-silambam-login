import { useState, type FormEvent } from 'react';
import { Check, Copy, KeyRound, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatDateDisplay, formatTime12h, todayLocalYmd } from '../lib/formatters.ts';
import type { ClassSession, StudentAttendanceStats, StudentRecord } from '../shared/types.ts';

interface IssuedCredentialInfo {
  username: string;
  studentCode: string;
  temporaryPassword: string;
  title: string;
}

export function CredentialsIssuedModal({
  info,
  onClose,
}: {
  info: IssuedCredentialInfo;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  function copyDetails() {
    const text = `Kadalarasan Silambam Academy\nStudent ID: ${info.studentCode}\nUsername: ${info.username}\nPassword: ${info.temporaryPassword}`;
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-bold text-[#0B1F3A]">{info.title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-10 h-10 flex items-center justify-center text-slate-500 hover:text-[#0B1F3A] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-sm text-slate-600">
          Share these login credentials directly with the student or guardian. Passwords are stored as
          salted hashes and cannot be viewed again once closed.
        </p>

        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-sm">
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Student ID</span>
            <span className="font-mono font-bold text-[#0B1F3A]">{info.studentCode}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Username</span>
            <span className="font-mono font-semibold text-[#0B1F3A]">{info.username}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Password</span>
            <span className="font-mono font-bold text-[#16355F]">{info.temporaryPassword}</span>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={copyDetails}
            className="px-4 py-2.5 text-xs font-semibold text-[#0B1F3A] bg-slate-100 hover:bg-slate-200 rounded-lg flex items-center gap-1.5 cursor-pointer min-h-[40px]"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-700" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'Copied' : 'Copy Credentials'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 text-xs font-semibold text-white bg-[#0B1F3A] hover:bg-[#143460] rounded-lg cursor-pointer min-h-[40px]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

export function EnrollStudentModal({
  classes,
  onClose,
  onSuccess,
}: {
  classes: ClassSession[];
  onClose: () => void;
  onSuccess: (issued: IssuedCredentialInfo) => void;
}) {
  const [fullName, setFullName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');
  const [admissionDate, setAdmissionDate] = useState(todayLocalYmd());
  const [classId, setClassId] = useState<number>(classes[0]?.id ?? 1);
  const [username, setUsername] = useState('');
  const [autoGeneratePassword, setAutoGeneratePassword] = useState(true);
  const [password, setPassword] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = await apiRequest<{
        student: StudentRecord;
        issuedCredentials: { username: string; studentCode: string; temporaryPassword: string };
      }>('/api/admin/students', {
        method: 'POST',
        body: JSON.stringify({
          fullName,
          contactPhone,
          guardianPhone,
          admissionDate,
          classId,
          username,
          autoGeneratePassword,
          password: autoGeneratePassword ? undefined : password,
          notes,
        }),
      });
      onSuccess({
        ...res.issuedCredentials,
        title: 'Student Enrolled Successfully',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to enroll student.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-6 space-y-4 my-8">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-display text-lg font-bold text-[#0B1F3A]">Enroll New Student</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Unique Student ID (KSA-YYYY-XXXX) &amp; 10-year retention are assigned automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-10 h-10 flex items-center justify-center text-slate-500 hover:text-[#0B1F3A] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Student Full Name
            </label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. Karthikeyan S"
              className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Student Contact Phone
              </label>
              <input
                type="tel"
                required
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="10-digit mobile number"
                className="w-full px-3 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Parent / Guardian Phone
              </label>
              <input
                type="tel"
                required
                value={guardianPhone}
                onChange={(e) => setGuardianPhone(e.target.value)}
                placeholder="Guardian mobile number"
                className="w-full px-3 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Admission Date
              </label>
              <input
                type="date"
                required
                value={admissionDate}
                onChange={(e) => setAdmissionDate(e.target.value)}
                className="w-full px-3 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Assigned Class Timing
              </label>
              <select
                value={classId}
                onChange={(e) => setClassId(Number(e.target.value))}
                className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({formatTime12h(c.startTime)}–{formatTime12h(c.endTime)})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Login Username
            </label>
            <input
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. karthik.2026"
              className="w-full px-3 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
            />
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
            <label className="flex items-center gap-2 text-xs font-semibold text-[#0B1F3A] cursor-pointer">
              <input
                type="checkbox"
                checked={autoGeneratePassword}
                onChange={(e) => setAutoGeneratePassword(e.target.checked)}
                className="w-4 h-4 rounded accent-[#0B1F3A]"
              />
              <span>Auto-generate secure 10-character initial password</span>
            </label>

            {!autoGeneratePassword && (
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Manual Password (min 8 chars)
                </label>
                <input
                  type="password"
                  required={!autoGeneratePassword}
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
                />
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Notes (Optional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Batch remarks or weapon level"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer min-h-[40px]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 text-xs font-semibold text-white bg-[#0B1F3A] hover:bg-[#143460] disabled:opacity-60 rounded-lg cursor-pointer min-h-[40px]"
            >
              {saving ? 'Enrolling...' : 'Create Student Account'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function EditStudentModal({
  student,
  classes,
  onClose,
  onSaved,
}: {
  student: StudentRecord;
  classes: ClassSession[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [fullName, setFullName] = useState(student.fullName);
  const [contactPhone, setContactPhone] = useState(student.contactPhone);
  const [guardianPhone, setGuardianPhone] = useState(student.guardianPhone);
  const [admissionDate, setAdmissionDate] = useState(student.admissionDate);
  const [classId, setClassId] = useState<number>(student.classId);
  const [notes, setNotes] = useState(student.notes || '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await apiRequest(`/api/admin/students/${student.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          fullName,
          contactPhone,
          guardianPhone,
          admissionDate,
          classId,
          notes,
        }),
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save student changes.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-6 space-y-4 my-8">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-display text-lg font-bold text-[#0B1F3A]">Edit Student Details</h3>
            <p className="font-mono text-xs text-slate-500 mt-0.5">
              {student.studentCode} · @{student.username}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-10 h-10 flex items-center justify-center text-slate-500 hover:text-[#0B1F3A] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Student Phone
              </label>
              <input
                type="tel"
                required
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                className="w-full px-3 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Guardian Phone
              </label>
              <input
                type="tel"
                required
                value={guardianPhone}
                onChange={(e) => setGuardianPhone(e.target.value)}
                className="w-full px-3 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Admission Date
              </label>
              <input
                type="date"
                required
                value={admissionDate}
                onChange={(e) => setAdmissionDate(e.target.value)}
                className="w-full px-3 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Assigned Class Timing
              </label>
              <select
                value={classId}
                onChange={(e) => setClassId(Number(e.target.value))}
                className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({formatTime12h(c.startTime)}–{formatTime12h(c.endTime)})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer min-h-[40px]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 text-xs font-semibold text-white bg-[#0B1F3A] hover:bg-[#143460] disabled:opacity-60 rounded-lg cursor-pointer min-h-[40px]"
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function ResetStudentPasswordModal({
  student,
  onClose,
  onResetDone,
}: {
  student: StudentRecord;
  onClose: () => void;
  onResetDone: (issued: IssuedCredentialInfo) => void;
}) {
  const [autoGenerate, setAutoGenerate] = useState(true);
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = await apiRequest<{
        username: string;
        studentCode: string;
        temporaryPassword: string;
      }>(`/api/admin/students/${student.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({
          autoGenerate,
          newPassword: autoGenerate ? undefined : newPassword,
        }),
      });
      onResetDone({
        ...res,
        title: `Password Reset for ${student.fullName}`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-[#0B1F3A]" />
            <h3 className="font-display text-lg font-bold text-[#0B1F3A]">Reset Student Password</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-10 h-10 flex items-center justify-center text-slate-500 hover:text-[#0B1F3A] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="text-xs text-slate-600">
          Student: <strong className="text-[#0B1F3A]">{student.fullName}</strong> (
          <span className="font-mono">{student.studentCode}</span>)
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="flex items-center gap-2 text-xs font-semibold text-[#0B1F3A] cursor-pointer">
            <input
              type="checkbox"
              checked={autoGenerate}
              onChange={(e) => setAutoGenerate(e.target.checked)}
              className="w-4 h-4 rounded accent-[#0B1F3A]"
            />
            <span>Generate a new secure 10-character password</span>
          </label>

          {!autoGenerate && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                New Password (min 8 characters)
              </label>
              <input
                type="password"
                required={!autoGenerate}
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
              />
            </div>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer min-h-[40px]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2.5 text-xs font-semibold text-white bg-[#0B1F3A] hover:bg-[#143460] disabled:opacity-60 rounded-lg cursor-pointer min-h-[40px]"
            >
              {saving ? 'Resetting...' : 'Reset Password'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function StudentHistoryModal({
  student,
  stats,
  history,
  onClose,
}: {
  student: StudentRecord;
  stats: StudentAttendanceStats;
  history: Array<{
    id: number;
    attendanceDate: string;
    status: 'present' | 'absent';
    className: string;
    classTime: string;
    markedBy: string;
  }>;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full p-6 space-y-5 my-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-xs text-slate-500 flex items-center gap-2">
              <span className="font-mono font-semibold text-[#0B1F3A]">{student.studentCode}</span>
              <span aria-hidden="true">·</span>
              <span>{student.status === 'active' ? 'Active' : 'Inactive'}</span>
            </div>
            <h3 className="font-display text-xl font-bold text-[#0B1F3A] mt-0.5">
              {student.fullName}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {student.className} ({formatTime12h(student.classStartTime)} –{' '}
              {formatTime12h(student.classEndTime)}) · Retention until{' '}
              {formatDateDisplay(student.retentionUntil)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-10 h-10 flex items-center justify-center text-slate-500 hover:text-[#0B1F3A] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-xs text-slate-500">Current Month Attendance</div>
            <div className="font-mono text-2xl font-bold text-[#0B1F3A] mt-1 tabular-nums">
              {stats.monthPercentage.toFixed(1)}%
            </div>
            <div className="font-mono text-xs text-slate-600 mt-0.5 tabular-nums">
              {stats.monthPresent} / {stats.monthScheduled} classes
            </div>
          </div>
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-xs text-slate-500">Overall Attendance</div>
            <div className="font-mono text-2xl font-bold text-[#0B1F3A] mt-1 tabular-nums">
              {stats.overallPercentage.toFixed(1)}%
            </div>
            <div className="font-mono text-xs text-slate-600 mt-0.5 tabular-nums">
              {stats.overallPresent} / {stats.overallScheduled} classes
            </div>
          </div>
        </div>

        <div className="border border-slate-200 rounded-xl overflow-hidden max-h-72 overflow-y-auto">
          {history.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">
              No attendance history recorded yet for this student.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Date</th>
                  <th className="py-2.5 px-4 font-semibold">Class</th>
                  <th className="py-2.5 px-4 font-semibold">Marked By</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.map((h) => (
                  <tr key={h.id}>
                    <td className="py-2.5 px-4 font-mono text-[#0B1F3A] tabular-nums">
                      {formatDateDisplay(h.attendanceDate)}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">{h.className}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-500">{h.markedBy}</td>
                    <td className="py-2.5 px-4 text-right font-semibold">
                      <span className={h.status === 'present' ? 'text-emerald-700' : 'text-red-700'}>
                        {h.status === 'present' ? 'Present' : 'Absent'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
