import { useEffect, useState, type FormEvent } from 'react';
import { Calendar, CheckCircle2, KeyRound, LogOut, X, XCircle } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatDateDisplay, formatTime12h } from '../lib/formatters.ts';
import type { StudentDashboardPayload } from '../shared/types.ts';
import { AcademyCrest } from './AcademyCrest.tsx';

interface StudentDashboardProps {
  onLogout: () => void;
}

function ProgressRing({ percentage, label }: { percentage: number; label: string }) {
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percentage));
  const strokeDashoffset = circumference - (clamped / 100) * circumference;

  return (
    <div className="relative w-24 h-24 shrink-0 flex items-center justify-center" aria-label={`${label}: ${percentage}%`}>
      <svg className="w-24 h-24 -rotate-90" viewBox="0 0 96 96">
        <circle
          cx="48"
          cy="48"
          r={radius}
          fill="none"
          stroke="#E2E8F0"
          strokeWidth="8"
        />
        <circle
          cx="48"
          cy="48"
          r={radius}
          fill="none"
          stroke="#0B1F3A"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center font-mono text-base font-bold text-[#0B1F3A] tabular-nums">
        {clamped.toFixed(1)}%
      </div>
    </div>
  );
}

export function StudentDashboard({ onLogout }: StudentDashboardProps) {
  const [data, setData] = useState<StudentDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Change password modal
  const [showPwdModal, setShowPwdModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [pwdSuccess, setPwdSuccess] = useState<string | null>(null);
  const [savingPwd, setSavingPwd] = useState(false);

  async function loadDashboard() {
    setLoading(true);
    setErrorMsg(null);
    try {
      const payload = await apiRequest<StudentDashboardPayload>('/api/student/dashboard');
      setData(payload);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load attendance summary.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();
  }, []);

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setPwdError(null);
    setPwdSuccess(null);
    if (newPassword.length < 8) {
      setPwdError('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdError('New password and confirmation do not match.');
      return;
    }
    setSavingPwd(true);
    try {
      await apiRequest('/api/student/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setPwdSuccess('Your password has been updated securely.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setPwdError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setSavingPwd(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-[#0B1F3A] flex flex-col">
      {/* Compact 3-zone Top Header */}
      <header className="sticky top-0 z-30 bg-[#0B1F3A] text-white border-b border-[#16355F]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <AcademyCrest size="sm" />
            <span className="font-display text-base font-bold tracking-tight truncate">
              Kadalarasan Silambam
            </span>
          </div>

          <div className="hidden sm:flex items-center gap-6 text-xs text-slate-300">
            <span className="whitespace-nowrap">Student Attendance Portal</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setPwdError(null);
                setPwdSuccess(null);
                setShowPwdModal(true);
              }}
              className="px-3 py-2 text-xs font-medium text-white bg-[#16355F] hover:bg-[#1E467A] rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer min-h-[40px]"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Change Password</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="px-3.5 py-2 text-xs font-semibold text-[#0B1F3A] bg-white hover:bg-slate-100 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer min-h-[40px]"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {loading ? (
          <div className="space-y-4">
            <div className="h-32 rounded-2xl bg-white border border-slate-200 animate-pulse" />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="h-36 rounded-2xl bg-white border border-slate-200 animate-pulse" />
              <div className="h-36 rounded-2xl bg-white border border-slate-200 animate-pulse" />
            </div>
          </div>
        ) : errorMsg ? (
          <div className="p-6 rounded-2xl bg-white border border-red-200 text-red-800 space-y-3">
            <div className="font-semibold">Unable to Load Attendance Record</div>
            <p className="text-sm">{errorMsg}</p>
            <button
              type="button"
              onClick={loadDashboard}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#0B1F3A] rounded-lg cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : data ? (
          <>
            {/* Student Identity Card */}
            <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>Student Record</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono font-semibold text-[#0B1F3A]">
                      {data.student.studentCode}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-emerald-700 font-semibold">Active Account</span>
                  </div>
                  <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0B1F3A] mt-1">
                    {data.student.fullName}
                  </h1>
                </div>

                <div className="sm:text-right border-t sm:border-t-0 pt-3 sm:pt-0 border-slate-100">
                  <div className="text-xs text-slate-500">Assigned Class Timing</div>
                  <div className="text-sm font-semibold text-[#0B1F3A] mt-0.5">
                    {data.student.className}
                  </div>
                  <div className="font-mono text-xs text-[#16355F] tabular-nums">
                    {formatTime12h(data.student.classStartTime)} —{' '}
                    {formatTime12h(data.student.classEndTime)}
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-4 border-t border-slate-100 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-500">
                <span>
                  Username: <strong className="font-mono text-[#0B1F3A]">{data.student.username}</strong>
                </span>
                <span>
                  Admitted:{' '}
                  <strong className="text-[#0B1F3A]">
                    {formatDateDisplay(data.student.admissionDate)}
                  </strong>
                </span>
                <span>
                  Record Retention Until:{' '}
                  <strong className="font-mono text-[#0B1F3A]">
                    {formatDateDisplay(data.student.retentionUntil)}
                  </strong>
                </span>
              </div>
            </section>

            {/* Primary Attendance Percentages */}
            <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 flex items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-slate-500">
                    Current Month ({data.currentMonth})
                  </div>
                  <h2 className="font-display text-lg font-bold text-[#0B1F3A]">
                    Monthly Attendance
                  </h2>
                  <div className="font-mono text-sm text-slate-700 tabular-nums">
                    {data.stats.monthPresent} Present / {data.stats.monthScheduled} Scheduled
                  </div>
                </div>
                <ProgressRing
                  percentage={data.stats.monthPercentage}
                  label="Monthly Attendance"
                />
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 flex items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-slate-500">All-Time Academy Record</div>
                  <h2 className="font-display text-lg font-bold text-[#0B1F3A]">
                    Overall Attendance
                  </h2>
                  <div className="font-mono text-sm text-slate-700 tabular-nums">
                    {data.stats.overallPresent} Present / {data.stats.overallScheduled} Scheduled
                  </div>
                </div>
                <ProgressRing
                  percentage={data.stats.overallPercentage}
                  label="Overall Attendance"
                />
              </div>
            </section>

            {/* Personal Attendance Log (Read-Only) */}
            <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-[#16355F]" />
                  <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                    Your Session Attendance Log
                  </h2>
                </div>
                <span className="text-xs text-slate-500 tabular-nums">
                  {data.recentHistory.length} recent sessions
                </span>
              </div>

              {data.recentHistory.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No attendance sessions have been recorded for your account yet.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {data.recentHistory.map((item) => (
                    <div
                      key={item.id}
                      className="px-5 py-3.5 flex items-center justify-between gap-4"
                    >
                      <div>
                        <div className="font-mono text-sm font-semibold text-[#0B1F3A] tabular-nums">
                          {formatDateDisplay(item.attendanceDate)}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {item.className} · {item.classTime}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 text-xs font-semibold shrink-0">
                        {item.status === 'present' ? (
                          <span className="inline-flex items-center gap-1.5 text-emerald-700">
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Present</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-red-700">
                            <XCircle className="w-4 h-4" />
                            <span>Absent</span>
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        ) : null}
      </main>

      <footer className="border-t border-slate-200 bg-white py-5">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 text-xs text-slate-500 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
          <span>
            Kadalarasan Silambam Sports &amp; Martial Arts Academy · Master Moorthi
          </span>
          <span>For schedule or password help, call 9840161381</span>
        </div>
      </footer>

      {/* Student Change Password Modal */}
      {showPwdModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#0B1F3A]">
                Update Your Password
              </h3>
              <button
                type="button"
                onClick={() => setShowPwdModal(false)}
                aria-label="Close modal"
                className="w-10 h-10 flex items-center justify-center text-slate-500 hover:text-[#0B1F3A] rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {pwdError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                {pwdError}
              </div>
            )}
            {pwdSuccess && (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                {pwdSuccess}
              </div>
            )}

            <form onSubmit={handleChangePassword} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Current Password
                </label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  New Password (min 8 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Confirm New Password
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPwdModal(false)}
                  className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer min-h-[40px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPwd}
                  className="px-4 py-2.5 text-xs font-semibold text-white bg-[#0B1F3A] hover:bg-[#143460] disabled:opacity-60 rounded-lg cursor-pointer min-h-[40px]"
                >
                  {savingPwd ? 'Saving...' : 'Save Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
