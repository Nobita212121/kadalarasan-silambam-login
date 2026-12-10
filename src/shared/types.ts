export type UserRole = 'admin' | 'student';
export type StudentStatus = 'active' | 'inactive';
export type AttendanceStatus = 'present' | 'absent';

export interface ClassSession {
  id: number;
  code: string;
  name: string;
  startTime: string;
  endTime: string;
  updatedAt: string;
  studentCount?: number;
  activeStudentCount?: number;
}

export interface AdminUser {
  id: number;
  role: 'admin';
  username: string;
  fullName: string;
  roleTitle: string;
}

export interface StudentAttendanceStats {
  monthPresent: number;
  monthScheduled: number;
  monthPercentage: number;
  overallPresent: number;
  overallScheduled: number;
  overallPercentage: number;
}

export interface StudentRecord {
  id: number;
  studentCode: string;
  username: string;
  fullName: string;
  contactPhone: string;
  guardianPhone: string;
  admissionDate: string;
  classId: number;
  className: string;
  classStartTime: string;
  classEndTime: string;
  status: StudentStatus;
  retentionUntil: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
  stats?: StudentAttendanceStats;
}

export interface StudentDashboardPayload {
  student: StudentRecord;
  currentMonth: string;
  stats: StudentAttendanceStats;
  recentHistory: Array<{
    id: number;
    attendanceDate: string;
    status: AttendanceStatus;
    className: string;
    classTime: string;
  }>;
}

export interface AdminOverviewPayload {
  totalStudents: number;
  activeStudents: number;
  inactiveStudents: number;
  todayDate: string;
  todayPresent: number;
  todayAbsent: number;
  todayMarkedTotal: number;
  currentMonth: string;
  monthlyPresent: number;
  monthlyScheduled: number;
  monthlyPercentage: number;
  classes: ClassSession[];
  recentAuditLogs: Array<{
    id: number;
    actorUsername: string;
    actionType: string;
    targetType: string;
    summary: string;
    createdAt: string;
  }>;
}

export interface AttendanceSheetRow {
  studentId: number;
  studentCode: string;
  fullName: string;
  contactPhone: string;
  status: AttendanceStatus | null;
  recordUpdatedAt: string | null;
}

export interface ReportRow {
  studentId: number;
  studentCode: string;
  fullName: string;
  classId: number;
  className: string;
  accountStatus: StudentStatus;
  presentCount: number;
  absentCount: number;
  totalScheduled: number;
  attendancePercentage: number;
}

export interface BackupEntry {
  id: number;
  fileName: string;
  backupType: 'auto_daily' | 'manual_admin';
  sizeBytes: number;
  studentCount: number;
  attendanceCount: number;
  checksumSha256: string;
  createdBy: string;
  createdAt: string;
}
