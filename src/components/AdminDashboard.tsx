import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Archive,
  BarChart3,
  CalendarCheck,
  Clock,
  Download,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Shield,
  UserCheck,
  UserMinus,
  Users,
} from 'lucide-react';
import { apiRequest, downloadAuthorizedFile } from '../lib/api.ts';
import {
  currentLocalYm,
  downloadCsvFile,
  formatBytes,
  formatDateDisplay,
  formatTime12h,
  todayLocalYmd,
} from '../lib/formatters.ts';
import type {
  AdminOverviewPayload,
  AdminUser,
  AttendanceSheetRow,
  AttendanceStatus,
  BackupEntry,
  ClassSession,
  ReportRow,
  StudentAttendanceStats,
  StudentRecord,
} from '../shared/types.ts';
import { AcademyCrest } from './AcademyCrest.tsx';
import {
  CredentialsIssuedModal,
  EditStudentModal,
  EnrollStudentModal,
  ResetStudentPasswordModal,
  StudentHistoryModal,
} from './AdminModals.tsx';

type AdminTab = 'overview' | 'attendance' | 'students' | 'reports' | 'settings';

interface AdminDashboardProps {
  admin: AdminUser;
  onLogout: () => void;
}

export function AdminDashboard({ admin, onLogout }: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [bannerMsg, setBannerMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  // Overview state
  const [overview, setOverview] = useState<AdminOverviewPayload | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(true);

  // Attendance state
  const [attDate, setAttDate] = useState(todayLocalYmd());
  const [attClassId, setAttClassId] = useState<number>(1);
  const [attRows, setAttRows] = useState<AttendanceSheetRow[]>([]);
  const [attDraft, setAttDraft] = useState<Record<number, AttendanceStatus>>({});
  const [attSessionInfo, setAttSessionInfo] = useState<ClassSession | null>(null);
  const [loadingAtt, setLoadingAtt] = useState(false);
  const [savingAtt, setSavingAtt] = useState(false);

  // Students state
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [classes, setClasses] = useState<ClassSession[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterClassId, setFilterClassId] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');

  // Modals state
  const [showEnrollModal, setShowEnrollModal] = useState(false);
  const [editingStudent, setEditingStudent] = useState<StudentRecord | null>(null);
  const [resettingStudent, setResettingStudent] = useState<StudentRecord | null>(null);
  const [issuedCreds, setIssuedCreds] = useState<{
    username: string;
    studentCode: string;
    temporaryPassword: string;
    title: string;
  } | null>(null);
  const [historyModalData, setHistoryModalData] = useState<{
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
  } | null>(null);

  // Reports state
  const [reportMode, setReportMode] = useState<'daily' | 'weekly' | 'monthly'>('monthly');
  const [reportDate, setReportDate] = useState(todayLocalYmd());
  const [reportMonth, setReportMonth] = useState(currentLocalYm());
  const [reportClassId, setReportClassId] = useState<string>('all');
  const [reportData, setReportData] = useState<{
    startDate: string;
    endDate: string;
    summary: {
      totalStudents: number;
      totalPresent: number;
      totalAbsent: number;
      totalScheduled: number;
      overallPercentage: number;
    };
    rows: ReportRow[];
  } | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);

  // Settings, Backups & Admins state
  const [classEdits, setClassEdits] = useState<Record<number, { startTime: string; endTime: string }>>(
    {},
  );
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [adminAccounts, setAdminAccounts] = useState<
    Array<{ id: number; username: string; fullName: string; roleTitle: string }>
  >([]);
  const [targetAdminId, setTargetAdminId] = useState<number>(admin.id);
  const [currentAdminPassword, setCurrentAdminPassword] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');

  const showSuccess = (text: string) => {
    setBannerMsg({ type: 'success', text });
  };
  const showError = (text: string) => {
    setBannerMsg({ type: 'error', text });
  };

  const fetchOverview = useCallback(async () => {
    setLoadingOverview(true);
    try {
      const data = await apiRequest<AdminOverviewPayload>('/api/admin/overview');
      setOverview(data);
      setClasses(data.classes);
      const edits: Record<number, { startTime: string; endTime: string }> = {};
      for (const c of data.classes) {
        edits[c.id] = { startTime: c.startTime, endTime: c.endTime };
      }
      setClassEdits(edits);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Unable to load overview.');
    } finally {
      setLoadingOverview(false);
    }
  }, []);

  const fetchAttendanceSheet = useCallback(async () => {
    setLoadingAtt(true);
    try {
      const data = await apiRequest<{
        date: string;
        classSession: ClassSession;
        rows: AttendanceSheetRow[];
      }>(`/api/admin/attendance?date=${encodeURIComponent(attDate)}&classId=${attClassId}`);
      setAttSessionInfo(data.classSession);
      setAttRows(data.rows);
      const initialDraft: Record<number, AttendanceStatus> = {};
      for (const r of data.rows) {
        if (r.status) {
          initialDraft[r.studentId] = r.status;
        }
      }
      setAttDraft(initialDraft);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Unable to load attendance sheet.');
    } finally {
      setLoadingAtt(false);
    }
  }, [attDate, attClassId]);

  const fetchStudents = useCallback(async () => {
    setLoadingStudents(true);
    try {
      const params = new URLSearchParams({
        search: searchQuery,
        classId: filterClassId,
        status: filterStatus,
      });
      const data = await apiRequest<{ students: StudentRecord[] }>(
        `/api/admin/students?${params.toString()}`,
      );
      setStudents(data.students);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Unable to load students.');
    } finally {
      setLoadingStudents(false);
    }
  }, [searchQuery, filterClassId, filterStatus]);

  const fetchReports = useCallback(async () => {
    setLoadingReport(true);
    try {
      const params = new URLSearchParams({
        mode: reportMode,
        date: reportDate,
        month: reportMonth,
        classId: reportClassId,
      });
      const data = await apiRequest<{
        startDate: string;
        endDate: string;
        summary: {
          totalStudents: number;
          totalPresent: number;
          totalAbsent: number;
          totalScheduled: number;
          overallPercentage: number;
        };
        rows: ReportRow[];
      }>(`/api/admin/reports?${params.toString()}`);
      setReportData(data);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Unable to generate report.');
    } finally {
      setLoadingReport(false);
    }
  }, [reportMode, reportDate, reportMonth, reportClassId]);

  const fetchSettingsData = useCallback(async () => {
    try {
      const [clsRes, bkpRes, admRes] = await Promise.all([
        apiRequest<{ classes: ClassSession[] }>('/api/admin/classes'),
        apiRequest<{ backups: BackupEntry[] }>('/api/admin/backups'),
        apiRequest<{
          admins: Array<{ id: number; username: string; fullName: string; roleTitle: string }>;
        }>('/api/admin/admins'),
      ]);
      setClasses(clsRes.classes);
      const edits: Record<number, { startTime: string; endTime: string }> = {};
      for (const c of clsRes.classes) {
        edits[c.id] = { startTime: c.startTime, endTime: c.endTime };
      }
      setClassEdits(edits);
      setBackups(bkpRes.backups);
      setAdminAccounts(admRes.admins);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Unable to load system settings.');
    }
  }, []);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  useEffect(() => {
    if (activeTab === 'attendance') fetchAttendanceSheet();
    if (activeTab === 'students') fetchStudents();
    if (activeTab === 'reports') fetchReports();
    if (activeTab === 'settings') fetchSettingsData();
  }, [activeTab, fetchAttendanceSheet, fetchStudents, fetchReports, fetchSettingsData]);

  async function handleSaveAttendance() {
    if (attRows.length === 0) return;
    const unmarked = attRows.filter((r) => !attDraft[r.studentId]);
    if (unmarked.length > 0) {
      showError(
        `Please mark Present or Absent for all ${attRows.length} students (${unmarked.length} remaining).`,
      );
      return;
    }

    setSavingAtt(true);
    setBannerMsg(null);
    try {
      const records = attRows.map((r) => ({
        studentId: r.studentId,
        status: attDraft[r.studentId],
      }));
      const res = await apiRequest<{
        savedCount: number;
        presentCount: number;
        absentCount: number;
      }>('/api/admin/attendance', {
        method: 'POST',
        body: JSON.stringify({
          date: attDate,
          classId: attClassId,
          records,
        }),
      });
      showSuccess(
        `Saved attendance for ${formatDateDisplay(attDate)} (${attSessionInfo?.name ?? ''}): ${res.presentCount} Present, ${res.absentCount} Absent.`,
      );
      await fetchAttendanceSheet();
      fetchOverview();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Unable to save attendance.');
    } finally {
      setSavingAtt(false);
    }
  }

  async function handleToggleStudentStatus(student: StudentRecord) {
    const nextStatus = student.status === 'active' ? 'inactive' : 'active';
    setBannerMsg(null);
    try {
      await apiRequest(`/api/admin/students/${student.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      showSuccess(
        `${student.fullName} (${student.studentCode}) has been ${
          nextStatus === 'active' ? 'reactivated' : 'deactivated'
        }. Historical attendance records remain preserved.`,
      );
      fetchStudents();
      fetchOverview();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Unable to change student status.');
    }
  }

  async function handleOpenHistory(student: StudentRecord) {
    try {
      const res = await apiRequest<{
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
      }>(`/api/admin/students/${student.id}/history`);
      setHistoryModalData(res);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Unable to load student history.');
    }
  }

  async function handleSaveClassTiming(cls: ClassSession) {
    const edit = classEdits[cls.id];
    if (!edit) return;
    setBannerMsg(null);
    try {
      await apiRequest(`/api/admin/classes/${cls.id}`, {
        method: 'PUT',
        body: JSON.stringify({ startTime: edit.startTime, endTime: edit.endTime }),
      });
      showSuccess(`Updated ${cls.name} timing to ${formatTime12h(edit.startTime)} – ${formatTime12h(edit.endTime)}.`);
      fetchSettingsData();
      fetchOverview();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Unable to update class timing.');
    }
  }

  async function handleCreateBackup() {
    setCreatingBackup(true);
    setBannerMsg(null);
    try {
      const res = await apiRequest<{ backup: BackupEntry }>('/api/admin/backups', {
        method: 'POST',
      });
      showSuccess(`Database backup created: ${res.backup.fileName}`);
      fetchSettingsData();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Unable to create backup.');
    } finally {
      setCreatingBackup(false);
    }
  }

  async function handleAdminPasswordReset(e: FormEvent) {
    e.preventDefault();
    setBannerMsg(null);
    try {
      await apiRequest('/api/admin/admins/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          targetAdminId,
          currentAdminPassword,
          newPassword: newAdminPassword,
        }),
      });
      showSuccess('Administrator password updated successfully.');
      setCurrentAdminPassword('');
      setNewAdminPassword('');
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Unable to update administrator password.');
    }
  }

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'attendance', label: 'Attendance', icon: CalendarCheck },
    { id: 'students', label: 'Students', icon: Users },
    { id: 'reports', label: 'Reports', icon: BarChart3 },
    { id: 'settings', label: 'Classes & Backups', icon: Archive },
  ];

  const markedCount = attRows.filter((r) => Boolean(attDraft[r.studentId])).length;
  const alreadyRecordedCount = attRows.filter((r) => r.status !== null).length;

  return (
    <div className="min-h-screen bg-slate-50 text-[#0B1F3A] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-[#0B1F3A] text-white border-r border-[#16355F]">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-[#16355F]">
          <AcademyCrest size="sm" />
          <span className="font-display text-base font-bold tracking-tight truncate">
            Kadalarasan Admin
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setBannerMsg(null);
                  setActiveTab(item.id);
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-white text-[#0B1F3A] font-semibold'
                    : 'text-slate-300 hover:text-white hover:bg-[#16355F]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#16355F] space-y-3">
          <div>
            <div className="text-xs text-slate-300">{admin.roleTitle}</div>
            <div className="text-sm font-semibold text-white truncate">{admin.fullName}</div>
            <div className="font-mono text-xs text-slate-300 truncate">@{admin.username}</div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full py-2.5 px-3 text-xs font-semibold text-white bg-[#16355F] hover:bg-[#1E467A] rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="lg:hidden">
              <AcademyCrest size="sm" />
            </div>
            <div className="min-w-0">
              <div className="text-xs text-slate-500 hidden sm:block">
                Kadalarasan Silambam Sports &amp; Martial Arts Academy
              </div>
              <h1 className="font-display text-base sm:text-lg font-bold text-[#0B1F3A] truncate">
                {navItems.find((n) => n.id === activeTab)?.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowEnrollModal(true);
              }}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-[#0B1F3A] hover:bg-[#143460] rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap min-h-[40px]"
            >
              <Plus className="w-4 h-4" />
              <span>Enroll Student</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="lg:hidden px-3 py-2 text-xs font-semibold text-[#0B1F3A] border border-slate-300 rounded-lg cursor-pointer min-h-[40px]"
            >
              Sign Out
            </button>
          </div>
        </header>

        {/* Mobile Tab Strip */}
        <div className="lg:hidden bg-white border-b border-slate-200 px-2 py-2 overflow-x-auto flex items-center gap-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setBannerMsg(null);
                  setActiveTab(item.id);
                }}
                className={`px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer min-h-[40px] ${
                  isActive ? 'bg-[#0B1F3A] text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Content Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
          {bannerMsg && (
            <div
              role="status"
              className={`p-4 rounded-xl border text-sm flex items-center justify-between gap-4 ${
                bannerMsg.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-900'
              }`}
            >
              <span>{bannerMsg.text}</span>
              <button
                type="button"
                onClick={() => setBannerMsg(null)}
                className="text-xs font-semibold underline shrink-0 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* TAB 1: OVERVIEW */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              {loadingOverview || !overview ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
                  ))}
                </div>
              ) : (
                <>
                  {/* KPI Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-white border border-slate-200 rounded-xl p-5">
                      <div className="text-xs font-medium text-slate-500">Total Registered Students</div>
                      <div className="font-mono text-3xl font-bold text-[#0B1F3A] mt-2 tabular-nums">
                        {overview.totalStudents}
                      </div>
                      <div className="text-xs text-slate-600 mt-1 tabular-nums">
                        {overview.activeStudents} Active · {overview.inactiveStudents} Inactive
                      </div>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-xl p-5">
                      <div className="text-xs font-medium text-slate-500">
                        Today&apos;s Present ({formatDateDisplay(overview.todayDate)})
                      </div>
                      <div className="font-mono text-3xl font-bold text-emerald-700 mt-2 tabular-nums">
                        {overview.todayPresent}
                      </div>
                      <div className="text-xs text-slate-600 mt-1 tabular-nums">
                        Out of {overview.todayMarkedTotal} marked today
                      </div>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-xl p-5">
                      <div className="text-xs font-medium text-slate-500">
                        Today&apos;s Absent ({formatDateDisplay(overview.todayDate)})
                      </div>
                      <div className="font-mono text-3xl font-bold text-red-700 mt-2 tabular-nums">
                        {overview.todayAbsent}
                      </div>
                      <div className="text-xs text-slate-600 mt-1 tabular-nums">
                        Marked absent across all sessions
                      </div>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-xl p-5">
                      <div className="text-xs font-medium text-slate-500">
                        Monthly Attendance ({overview.currentMonth})
                      </div>
                      <div className="font-mono text-3xl font-bold text-[#0B1F3A] mt-2 tabular-nums">
                        {overview.monthlyPercentage.toFixed(1)}%
                      </div>
                      <div className="text-xs text-slate-600 mt-1 tabular-nums">
                        {overview.monthlyPresent} Present / {overview.monthlyScheduled} Scheduled
                      </div>
                    </div>
                  </div>

                  {/* Three Class Timings Breakdown */}
                  <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                      <div>
                        <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                          Students by Class Timing
                        </h2>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Select a session to mark or edit today&apos;s attendance
                        </p>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200">
                      {overview.classes.map((cls) => (
                        <div key={cls.id} className="p-5 flex flex-col justify-between gap-4">
                          <div>
                            <div className="text-xs font-mono text-slate-500">{cls.code}</div>
                            <h3 className="font-display text-lg font-bold text-[#0B1F3A] mt-0.5">
                              {cls.name}
                            </h3>
                            <div className="font-mono text-xs text-[#16355F] font-semibold mt-1 tabular-nums">
                              {formatTime12h(cls.startTime)} — {formatTime12h(cls.endTime)}
                            </div>
                          </div>

                          <div className="flex items-end justify-between gap-3 pt-2 border-t border-slate-100">
                            <div>
                              <div className="font-mono text-2xl font-bold text-[#0B1F3A] tabular-nums">
                                {cls.activeStudentCount ?? 0}
                              </div>
                              <div className="text-xs text-slate-500 tabular-nums">
                                Active ({cls.studentCount ?? 0} total)
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setAttClassId(cls.id);
                                setAttDate(todayLocalYmd());
                                setActiveTab('attendance');
                              }}
                              className="px-3.5 py-2 text-xs font-semibold text-white bg-[#0B1F3A] hover:bg-[#143460] rounded-lg cursor-pointer min-h-[40px]"
                            >
                              Mark Attendance
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>

                  {/* Recent Audit Log */}
                  <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                      <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                        Recent System Activity &amp; Audit Log
                      </h2>
                      <span className="text-xs text-slate-500">10-Year Permanent Audit Trail</span>
                    </div>
                    {overview.recentAuditLogs.length === 0 ? (
                      <div className="p-6 text-sm text-slate-500">No activity recorded yet.</div>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {overview.recentAuditLogs.map((log) => (
                          <div
                            key={log.id}
                            className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs"
                          >
                            <div className="text-[#0B1F3A] font-medium">{log.summary}</div>
                            <div className="text-slate-500 font-mono shrink-0 tabular-nums">
                              @{log.actorUsername} · {log.createdAt}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </>
              )}
            </div>
          )}

          {/* TAB 2: MARK & EDIT ATTENDANCE */}
          {activeTab === 'attendance' && (
            <div className="space-y-5">
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
                  <div className="md:col-span-4">
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Session Date
                    </label>
                    <input
                      type="date"
                      value={attDate}
                      onChange={(e) => setAttDate(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
                    />
                  </div>

                  <div className="md:col-span-8">
                    <div className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Select Class Timing
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl">
                      {classes.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setAttClassId(c.id)}
                          className={`py-2 px-3 rounded-lg text-left transition-colors cursor-pointer min-h-[44px] ${
                            attClassId === c.id
                              ? 'bg-[#0B1F3A] text-white shadow-sm'
                              : 'text-slate-700 hover:bg-white'
                          }`}
                        >
                          <div className="text-xs font-bold truncate">{c.name}</div>
                          <div
                            className={`font-mono text-[11px] tabular-nums ${
                              attClassId === c.id ? 'text-slate-200' : 'text-slate-500'
                            }`}
                          >
                            {formatTime12h(c.startTime)}–{formatTime12h(c.endTime)}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="text-slate-600">
                    {alreadyRecordedCount > 0 ? (
                      <span>
                        Existing records loaded for{' '}
                        <strong className="text-[#0B1F3A]">{formatDateDisplay(attDate)}</strong> —
                        editing updates existing entries without duplicates.
                      </span>
                    ) : (
                      <span>
                        New session sheet for{' '}
                        <strong className="text-[#0B1F3A]">{formatDateDisplay(attDate)}</strong>.
                      </span>
                    )}
                  </div>

                  {attRows.length > 0 && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const allPresent: Record<number, AttendanceStatus> = {};
                          for (const r of attRows) allPresent[r.studentId] = 'present';
                          setAttDraft(allPresent);
                        }}
                        className="px-3 py-1.5 font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg cursor-pointer"
                      >
                        Mark All Present
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const allAbsent: Record<number, AttendanceStatus> = {};
                          for (const r of attRows) allAbsent[r.studentId] = 'absent';
                          setAttDraft(allAbsent);
                        }}
                        className="px-3 py-1.5 font-semibold text-red-800 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg cursor-pointer"
                      >
                        Mark All Absent
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                {loadingAtt ? (
                  <div className="p-8 text-center text-sm text-slate-500">Loading class roster...</div>
                ) : attRows.length === 0 ? (
                  <div className="p-10 text-center space-y-3">
                    <p className="text-sm text-slate-600">
                      No active students are currently assigned to{' '}
                      <strong>{attSessionInfo?.name ?? `Class ${attClassId}`}</strong>.
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowEnrollModal(true)}
                      className="px-4 py-2 text-xs font-semibold text-white bg-[#0B1F3A] rounded-lg cursor-pointer"
                    >
                      Enroll Student into This Class
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="divide-y divide-slate-100">
                      {attRows.map((row) => {
                        const selected = attDraft[row.studentId];
                        return (
                          <div
                            key={row.studentId}
                            className="px-4 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70"
                          >
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-xs font-semibold text-[#16355F]">
                                  {row.studentCode}
                                </span>
                                <span aria-hidden="true" className="text-slate-300">
                                  ·
                                </span>
                                <span className="font-semibold text-sm text-[#0B1F3A]">
                                  {row.fullName}
                                </span>
                              </div>
                              <div className="text-xs text-slate-500 font-mono mt-0.5 tabular-nums">
                                Contact: {row.contactPhone}
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2 sm:w-56 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  setAttDraft((prev) => ({ ...prev, [row.studentId]: 'present' }))
                                }
                                className={`py-2.5 px-3 text-xs font-bold rounded-lg border transition-colors cursor-pointer min-h-[44px] ${
                                  selected === 'present'
                                    ? 'bg-emerald-700 text-white border-emerald-700'
                                    : 'bg-white text-slate-700 border-slate-300 hover:bg-emerald-50'
                                }`}
                              >
                                Present
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setAttDraft((prev) => ({ ...prev, [row.studentId]: 'absent' }))
                                }
                                className={`py-2.5 px-3 text-xs font-bold rounded-lg border transition-colors cursor-pointer min-h-[44px] ${
                                  selected === 'absent'
                                    ? 'bg-red-700 text-white border-red-700'
                                    : 'bg-white text-slate-700 border-slate-300 hover:bg-red-50'
                                }`}
                              >
                                Absent
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="px-4 sm:px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="text-xs text-slate-600 font-mono tabular-nums">
                        {markedCount} / {attRows.length} students marked
                      </div>
                      <button
                        type="button"
                        disabled={savingAtt}
                        onClick={handleSaveAttendance}
                        className="px-6 py-3 text-sm font-semibold text-white bg-[#0B1F3A] hover:bg-[#143460] disabled:opacity-60 rounded-lg transition-colors cursor-pointer min-h-[44px]"
                      >
                        {savingAtt ? 'Saving to Database...' : 'Save Attendance'}
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: STUDENTS & ACCOUNTS */}
          {activeTab === 'students' && (
            <div className="space-y-5">
              <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row gap-3 lg:items-center justify-between">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search by name, Student ID, username, or phone..."
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={filterClassId}
                    onChange={(e) => setFilterClassId(e.target.value)}
                    aria-label="Filter by class"
                    className="px-3 py-2.5 text-xs font-semibold border border-slate-300 rounded-lg bg-white min-h-[40px]"
                  >
                    <option value="all">All Class Timings</option>
                    {classes.map((c) => (
                      <option key={c.id} value={String(c.id)}>
                        {c.name}
                      </option>
                    ))}
                  </select>

                  <select
                    value={filterStatus}
                    onChange={(e) => setFilterStatus(e.target.value)}
                    aria-label="Filter by status"
                    className="px-3 py-2.5 text-xs font-semibold border border-slate-300 rounded-lg bg-white min-h-[40px]"
                  >
                    <option value="all">All Statuses</option>
                    <option value="active">Active Only</option>
                    <option value="inactive">Inactive Only</option>
                  </select>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                {loadingStudents ? (
                  <div className="p-8 text-center text-sm text-slate-500">
                    Loading permanent student directory...
                  </div>
                ) : students.length === 0 ? (
                  <div className="p-10 text-center space-y-3">
                    <p className="text-sm text-slate-600">
                      No students match your current filter.
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowEnrollModal(true)}
                      className="px-4 py-2 text-xs font-semibold text-white bg-[#0B1F3A] rounded-lg cursor-pointer"
                    >
                      Enroll First Student
                    </button>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="py-3 px-4 font-semibold">Student</th>
                          <th className="py-3 px-4 font-semibold">Phones</th>
                          <th className="py-3 px-4 font-semibold">Class Timing</th>
                          <th className="py-3 px-4 font-semibold text-right">Month %</th>
                          <th className="py-3 px-4 font-semibold text-right">Overall %</th>
                          <th className="py-3 px-4 font-semibold">Status</th>
                          <th className="py-3 px-4 font-semibold text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {students.map((st) => (
                          <tr key={st.id} className="hover:bg-slate-50/70">
                            <td className="py-3.5 px-4">
                              <div className="font-semibold text-sm text-[#0B1F3A]">{st.fullName}</div>
                              <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                                {st.studentCode} · @{st.username}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 font-mono text-slate-600 tabular-nums">
                              <div>Student: {st.contactPhone}</div>
                              <div className="text-slate-500">Guardian: {st.guardianPhone}</div>
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="font-semibold text-[#0B1F3A]">{st.className}</div>
                              <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                                {formatTime12h(st.classStartTime)}–{formatTime12h(st.classEndTime)}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono font-semibold text-[#0B1F3A] tabular-nums">
                              {(st.stats?.monthPercentage ?? 0).toFixed(1)}%
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono font-semibold text-[#0B1F3A] tabular-nums">
                              {(st.stats?.overallPercentage ?? 0).toFixed(1)}%
                            </td>
                            <td className="py-3.5 px-4">
                              <span
                                className={`font-semibold ${
                                  st.status === 'active' ? 'text-emerald-700' : 'text-red-700'
                                }`}
                              >
                                {st.status === 'active' ? 'Active' : 'Inactive'}
                              </span>
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  title="View Attendance History"
                                  onClick={() => handleOpenHistory(st)}
                                  className="p-2 text-slate-600 hover:text-[#0B1F3A] hover:bg-slate-100 rounded-lg cursor-pointer"
                                >
                                  <History className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  title="Edit Details"
                                  onClick={() => setEditingStudent(st)}
                                  className="p-2 text-slate-600 hover:text-[#0B1F3A] hover:bg-slate-100 rounded-lg cursor-pointer"
                                >
                                  <Pencil className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  title="Reset Password"
                                  onClick={() => setResettingStudent(st)}
                                  className="p-2 text-slate-600 hover:text-[#0B1F3A] hover:bg-slate-100 rounded-lg cursor-pointer"
                                >
                                  <KeyRound className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  title={
                                    st.status === 'active'
                                      ? 'Deactivate Account'
                                      : 'Reactivate Account'
                                  }
                                  onClick={() => handleToggleStudentStatus(st)}
                                  className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border cursor-pointer ${
                                    st.status === 'active'
                                      ? 'text-red-700 border-red-200 hover:bg-red-50'
                                      : 'text-emerald-700 border-emerald-200 hover:bg-emerald-50'
                                  }`}
                                >
                                  {st.status === 'active' ? (
                                    <span className="inline-flex items-center gap-1">
                                      <UserMinus className="w-3.5 h-3.5" />
                                      <span>Deactivate</span>
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1">
                                      <UserCheck className="w-3.5 h-3.5" />
                                      <span>Reactivate</span>
                                    </span>
                                  )}
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: REPORTS */}
          {activeTab === 'reports' && (
            <div className="space-y-5">
              <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
                <div className="flex flex-wrap items-end gap-3">
                  <div>
                    <div className="text-xs font-semibold text-slate-700 mb-1.5">Report Period</div>
                    <div className="inline-flex p-1 bg-slate-100 rounded-lg">
                      {(['daily', 'weekly', 'monthly'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setReportMode(m)}
                          className={`px-3.5 py-2 text-xs font-semibold rounded-md capitalize cursor-pointer ${
                            reportMode === m
                              ? 'bg-[#0B1F3A] text-white'
                              : 'text-slate-600 hover:text-[#0B1F3A]'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>

                  {reportMode === 'monthly' ? (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Month
                      </label>
                      <input
                        type="month"
                        value={reportMonth}
                        onChange={(e) => setReportMonth(e.target.value)}
                        className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        {reportMode === 'weekly' ? 'Week Ending Date' : 'Date'}
                      </label>
                      <input
                        type="date"
                        value={reportDate}
                        onChange={(e) => setReportDate(e.target.value)}
                        className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Class Session
                    </label>
                    <select
                      value={reportClassId}
                      onChange={(e) => setReportClassId(e.target.value)}
                      className="px-3 py-2.5 text-xs font-semibold border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="all">All Classes</option>
                      {classes.map((c) => (
                        <option key={c.id} value={String(c.id)}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!reportData || reportData.rows.length === 0}
                  onClick={() => {
                    if (!reportData) return;
                    downloadCsvFile(
                      `kadalarasan_${reportMode}_report_${reportData.startDate}_to_${reportData.endDate}.csv`,
                      [
                        'Student ID',
                        'Full Name',
                        'Class Session',
                        'Account Status',
                        'Present Classes',
                        'Absent Classes',
                        'Scheduled Classes',
                        'Attendance Percentage',
                      ],
                      reportData.rows.map((r) => [
                        r.studentCode,
                        r.fullName,
                        r.className,
                        r.accountStatus,
                        r.presentCount,
                        r.absentCount,
                        r.totalScheduled,
                        `${r.attendancePercentage.toFixed(1)}%`,
                      ]),
                    );
                  }}
                  className="px-4 py-2.5 text-xs font-semibold text-white bg-[#0B1F3A] hover:bg-[#143460] disabled:opacity-50 rounded-lg flex items-center gap-2 cursor-pointer shrink-0 min-h-[40px]"
                >
                  <Download className="w-4 h-4" />
                  <span>Export CSV Report</span>
                </button>
              </div>

              {loadingReport || !reportData ? (
                <div className="p-8 bg-white border border-slate-200 rounded-xl text-center text-sm text-slate-500">
                  Calculating attendance report...
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-white border border-slate-200 rounded-xl p-4">
                      <div className="text-xs text-slate-500">Range</div>
                      <div className="font-mono text-sm font-bold text-[#0B1F3A] mt-1 tabular-nums">
                        {reportData.startDate === reportData.endDate
                          ? formatDateDisplay(reportData.startDate)
                          : `${formatDateDisplay(reportData.startDate)} – ${formatDateDisplay(
                              reportData.endDate,
                            )}`}
                      </div>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-xl p-4">
                      <div className="text-xs text-slate-500">Present Entries</div>
                      <div className="font-mono text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
                        {reportData.summary.totalPresent}
                      </div>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-xl p-4">
                      <div className="text-xs text-slate-500">Absent Entries</div>
                      <div className="font-mono text-2xl font-bold text-red-700 mt-1 tabular-nums">
                        {reportData.summary.totalAbsent}
                      </div>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-xl p-4">
                      <div className="text-xs text-slate-500">Aggregate Attendance %</div>
                      <div className="font-mono text-2xl font-bold text-[#0B1F3A] mt-1 tabular-nums">
                        {reportData.summary.overallPercentage.toFixed(1)}%
                      </div>
                    </div>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                      Formula: Attendance % = (Total Present Classes / Total Scheduled Classes) × 100
                    </div>
                    {reportData.rows.length === 0 ? (
                      <div className="p-8 text-center text-sm text-slate-500">
                        No students or attendance entries found for this period.
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                            <tr>
                              <th className="py-3 px-4 font-semibold">Student ID</th>
                              <th className="py-3 px-4 font-semibold">Student Name</th>
                              <th className="py-3 px-4 font-semibold">Class</th>
                              <th className="py-3 px-4 font-semibold text-right">Present</th>
                              <th className="py-3 px-4 font-semibold text-right">Absent</th>
                              <th className="py-3 px-4 font-semibold text-right">Scheduled</th>
                              <th className="py-3 px-4 font-semibold text-right">Attendance %</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {reportData.rows.map((r) => (
                              <tr key={r.studentId} className="hover:bg-slate-50/70">
                                <td className="py-3 px-4 font-mono font-semibold text-[#16355F]">
                                  {r.studentCode}
                                </td>
                                <td className="py-3 px-4 font-semibold text-[#0B1F3A]">
                                  {r.fullName}
                                  {r.accountStatus === 'inactive' && (
                                    <span className="ml-2 text-[11px] font-normal text-slate-500">
                                      (Inactive)
                                    </span>
                                  )}
                                </td>
                                <td className="py-3 px-4 text-slate-600">{r.className}</td>
                                <td className="py-3 px-4 text-right font-mono text-emerald-700 font-semibold tabular-nums">
                                  {r.presentCount}
                                </td>
                                <td className="py-3 px-4 text-right font-mono text-red-700 font-semibold tabular-nums">
                                  {r.absentCount}
                                </td>
                                <td className="py-3 px-4 text-right font-mono text-slate-700 tabular-nums">
                                  {r.totalScheduled}
                                </td>
                                <td className="py-3 px-4 text-right font-mono font-bold text-[#0B1F3A] tabular-nums">
                                  {r.attendancePercentage.toFixed(1)}%
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 5: CLASSES, BACKUPS & ADMINISTRATORS */}
          {activeTab === 'settings' && (
            <div className="space-y-6">
              {/* Configure 3 Class Timings */}
              <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <Clock className="w-5 h-5 text-[#16355F]" />
                  <div>
                    <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                      Configure Three Independent Class Timings
                    </h2>
                    <p className="text-xs text-slate-500">
                      Set exact starting and ending times for Morning Session, Evening Session 1, and
                      Evening Session 2.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                  {classes.map((cls) => {
                    const edit = classEdits[cls.id] ?? {
                      startTime: cls.startTime,
                      endTime: cls.endTime,
                    };
                    return (
                      <div
                        key={cls.id}
                        className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3"
                      >
                        <div>
                          <div className="font-mono text-[11px] text-slate-500">{cls.code}</div>
                          <div className="font-display text-sm font-bold text-[#0B1F3A]">
                            {cls.name}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Start Time
                            </label>
                            <input
                              type="time"
                              value={edit.startTime}
                              onChange={(e) =>
                                setClassEdits((prev) => ({
                                  ...prev,
                                  [cls.id]: { ...edit, startTime: e.target.value },
                                }))
                              }
                              className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              End Time
                            </label>
                            <input
                              type="time"
                              value={edit.endTime}
                              onChange={(e) =>
                                setClassEdits((prev) => ({
                                  ...prev,
                                  [cls.id]: { ...edit, endTime: e.target.value },
                                }))
                              }
                              className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                            />
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleSaveClassTiming(cls)}
                          className="w-full py-2 px-3 text-xs font-semibold text-white bg-[#0B1F3A] hover:bg-[#143460] rounded-lg cursor-pointer"
                        >
                          Save Timing
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Permanent Database Backups & 10-Year Retention */}
              <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-2">
                    <Archive className="w-5 h-5 text-[#16355F]" />
                    <div>
                      <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                        Database Backups &amp; 10-Year Retention Archive
                      </h2>
                      <p className="text-xs text-slate-500">
                        Automatic daily hot snapshots run in the background. Historical student and
                        attendance records are never automatically deleted.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        downloadAuthorizedFile(
                          '/api/admin/export/sql',
                          `kadalarasan_academy_${todayLocalYmd()}.sql`,
                        )
                      }
                      className="px-3.5 py-2 text-xs font-semibold text-[#0B1F3A] bg-white border border-slate-300 hover:bg-slate-50 rounded-lg flex items-center gap-1.5 cursor-pointer min-h-[40px]"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Export .SQL Dump</span>
                    </button>
                    <button
                      type="button"
                      disabled={creatingBackup}
                      onClick={handleCreateBackup}
                      className="px-4 py-2 text-xs font-semibold text-white bg-[#0B1F3A] hover:bg-[#143460] disabled:opacity-60 rounded-lg flex items-center gap-1.5 cursor-pointer min-h-[40px]"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${creatingBackup ? 'animate-spin' : ''}`} />
                      <span>{creatingBackup ? 'Creating...' : 'Create Backup Now'}</span>
                    </button>
                  </div>
                </div>

                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  {backups.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      No snapshots logged yet. Click &quot;Create Backup Now&quot; to generate one.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          <tr>
                            <th className="py-2.5 px-4 font-semibold">Snapshot File</th>
                            <th className="py-2.5 px-4 font-semibold">Type</th>
                            <th className="py-2.5 px-4 font-semibold text-right">Records</th>
                            <th className="py-2.5 px-4 font-semibold text-right">Size</th>
                            <th className="py-2.5 px-4 font-semibold">Created</th>
                            <th className="py-2.5 px-4 font-semibold text-right">Download</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {backups.map((b) => (
                            <tr key={b.id}>
                              <td className="py-2.5 px-4">
                                <div className="font-mono font-semibold text-[#0B1F3A]">
                                  {b.fileName}
                                </div>
                                <div className="font-mono text-[10px] text-slate-400">
                                  SHA256: {b.checksumSha256.slice(0, 16)}...
                                </div>
                              </td>
                              <td className="py-2.5 px-4 text-slate-600">
                                {b.backupType === 'auto_daily' ? 'Auto Daily' : 'Manual Admin'}
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono text-slate-700 tabular-nums">
                                {b.studentCount} students · {b.attendanceCount} logs
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono text-slate-600 tabular-nums">
                                {formatBytes(b.sizeBytes)}
                              </td>
                              <td className="py-2.5 px-4 font-mono text-slate-500 tabular-nums">
                                {b.createdAt}
                              </td>
                              <td className="py-2.5 px-4 text-right">
                                <button
                                  type="button"
                                  onClick={() =>
                                    downloadAuthorizedFile(
                                      `/api/admin/backups/${b.id}/download`,
                                      b.fileName,
                                    )
                                  }
                                  className="px-2.5 py-1.5 text-[11px] font-semibold text-[#0B1F3A] border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
                                >
                                  Download .db
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </section>

              {/* Permanent Administrator Accounts & Password Reset */}
              <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <Shield className="w-5 h-5 text-[#16355F]" />
                  <div>
                    <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                      Two Permanent Administrator Accounts
                    </h2>
                    <p className="text-xs text-slate-500">
                      Locked to exactly 2 permanent accounts with equal permissions. Update passwords
                      securely here without email recovery.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-2">
                  <div className="lg:col-span-6 space-y-3">
                    {adminAccounts.map((a) => (
                      <div
                        key={a.id}
                        className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 flex items-center justify-between"
                      >
                        <div>
                          <div className="font-semibold text-sm text-[#0B1F3A]">{a.fullName}</div>
                          <div className="text-xs text-slate-500">
                            {a.roleTitle} · <span className="font-mono">@{a.username}</span>
                          </div>
                        </div>
                        <span className="font-mono text-xs font-semibold text-[#16355F]">
                          Admin #{a.id}
                        </span>
                      </div>
                    ))}
                  </div>

                  <form
                    onSubmit={handleAdminPasswordReset}
                    className="lg:col-span-6 p-4 rounded-xl border border-slate-200 space-y-3"
                  >
                    <div className="text-xs font-bold text-[#0B1F3A]">
                      Update Administrator Password
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Target Admin Account
                      </label>
                      <select
                        value={targetAdminId}
                        onChange={(e) => setTargetAdminId(Number(e.target.value))}
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                      >
                        {adminAccounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            Admin #{a.id}: {a.fullName} (@{a.username})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Your Current Password (for authorization)
                      </label>
                      <input
                        type="password"
                        required
                        value={currentAdminPassword}
                        onChange={(e) => setCurrentAdminPassword(e.target.value)}
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        New Password (min 8 chars)
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={newAdminPassword}
                        onChange={(e) => setNewAdminPassword(e.target.value)}
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                      />
                    </div>
                    <button
                      type="submit"
                      className="px-4 py-2 text-xs font-semibold text-white bg-[#0B1F3A] hover:bg-[#143460] rounded-lg cursor-pointer"
                    >
                      Update Admin Password
                    </button>
                  </form>
                </div>
              </section>
            </div>
          )}
        </main>
      </div>

      {/* Modals */}
      {showEnrollModal && (
        <EnrollStudentModal
          classes={classes}
          onClose={() => setShowEnrollModal(false)}
          onSuccess={(creds) => {
            setShowEnrollModal(false);
            setIssuedCreds(creds);
            fetchStudents();
            fetchOverview();
          }}
        />
      )}

      {editingStudent && (
        <EditStudentModal
          student={editingStudent}
          classes={classes}
          onClose={() => setEditingStudent(null)}
          onSaved={() => {
            setEditingStudent(null);
            showSuccess('Student details updated successfully.');
            fetchStudents();
            fetchOverview();
          }}
        />
      )}

      {resettingStudent && (
        <ResetStudentPasswordModal
          student={resettingStudent}
          onClose={() => setResettingStudent(null)}
          onResetDone={(creds) => {
            setResettingStudent(null);
            setIssuedCreds(creds);
          }}
        />
      )}

      {issuedCreds && (
        <CredentialsIssuedModal info={issuedCreds} onClose={() => setIssuedCreds(null)} />
      )}

      {historyModalData && (
        <StudentHistoryModal
          student={historyModalData.student}
          stats={historyModalData.stats}
          history={historyModalData.history}
          onClose={() => setHistoryModalData(null)}
        />
      )}
    </div>
  );
}
