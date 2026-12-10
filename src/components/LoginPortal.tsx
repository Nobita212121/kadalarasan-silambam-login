import { useEffect, useState, type FormEvent } from 'react';
import { Eye, EyeOff, Lock, Phone, ShieldCheck, UserCheck } from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api.ts';
import { formatTime12h } from '../lib/formatters.ts';
import type { AdminUser, ClassSession } from '../shared/types.ts';
import { AcademyCrest } from './AcademyCrest.tsx';

const HERO_IMG = '/assets/aistudio/WhatsApp_Image_2026-11-09_at_4.51.42_PM_76893a47.jpeg';
const SHOWCASE_COLLAGE_IMG = '/assets/aistudio/WhatsApp_Image_2026-11-09_at_4.51.43_PM_567f7e49.jpeg';

export interface AuthenticatedSession {
  user:
    | AdminUser
    | {
        id: number;
        role: 'student';
        studentCode: string;
        username: string;
        fullName: string;
        classId: number;
        className: string;
        classStartTime: string;
        classEndTime: string;
      };
}

interface LoginPortalProps {
  onLoginSuccess: (session: AuthenticatedSession) => void;
}

export function LoginPortal({ onLoginSuccess }: LoginPortalProps) {
  const [portal, setPortal] = useState<'student' | 'admin'>('student');
  const [classes, setClasses] = useState<ClassSession[]>([]);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  // Login form state
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  // First-run two-administrator setup state
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [admin1Name, setAdmin1Name] = useState('Master Moorthi');
  const [admin1User, setAdmin1User] = useState('master.moorthi');
  const [admin1Pass, setAdmin1Pass] = useState('');
  const [admin2Name, setAdmin2Name] = useState('Co-Administrator');
  const [admin2User, setAdmin2User] = useState('academy.admin2');
  const [admin2Pass, setAdmin2Pass] = useState('');

  useEffect(() => {
    apiRequest<{ classes: ClassSession[] }>('/api/public/classes')
      .then((res) => setClasses(res.classes))
      .catch(() => {});

    apiRequest<{ needsBootstrap: boolean }>('/api/auth/bootstrap-status')
      .then((res) => setNeedsBootstrap(res.needsBootstrap))
      .catch(() => {});
  }, []);

  async function handleLoginSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setNoticeMsg(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        token: string;
        user: AuthenticatedSession['user'];
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ portal, username, password }),
      });
      setAuthToken(res.token);
      onLoginSuccess({ user: res.user });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sign in failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleBootstrapSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setNoticeMsg(null);
    setSubmitting(true);
    try {
      await apiRequest<{ ok: boolean }>('/api/auth/bootstrap-admins', {
        method: 'POST',
        body: JSON.stringify({
          admin1: { username: admin1User, fullName: admin1Name, password: admin1Pass },
          admin2: { username: admin2User, fullName: admin2Name, password: admin2Pass },
        }),
      });
      setNeedsBootstrap(false);
      setUsername(admin1User);
      setPassword('');
      setNoticeMsg(
        'Both permanent administrator accounts have been initialized. Sign in below with your credentials.',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to initialize administrators.');
    } finally {
      setSubmitting(false);
    }
  }

  const scrollToPortal = (targetPortal?: 'student' | 'admin') => {
    if (targetPortal) setPortal(targetPortal);
    setErrorMsg(null);
    const el = document.getElementById('portal');
    el?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col bg-white text-[#0B1F3A]">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href="#academy"
            className="flex items-center gap-3 whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B1F3A] rounded-md"
          >
            <AcademyCrest size="sm" />
            <span className="font-display text-base sm:text-lg font-bold tracking-tight text-[#0B1F3A]">
              Kadalarasan Silambam
            </span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a href="#academy" className="hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0">
              Academy
            </a>
            <a href="#timings" className="hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0">
              Class Timings
            </a>
            <button
              type="button"
              onClick={() => scrollToPortal('student')}
              className="hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Student Portal
            </button>
            <button
              type="button"
              onClick={() => scrollToPortal('admin')}
              className="hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Admin Portal
            </button>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => scrollToPortal()}
              className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#0B1F3A] hover:bg-[#143460] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[40px]"
            >
              Sign In
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Section */}
        <section id="academy" className="border-b border-slate-200 bg-slate-50/60">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-16">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-between gap-6">
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-600">
                    <span>Kadalarasan Silambam Sports &amp; Martial Arts Academy</span>
                    <span aria-hidden="true">·</span>
                    <span>5 Years of Excellence</span>
                  </div>

                  <h1
                    className="font-display font-bold tracking-tight text-[#0B1F3A] text-balance"
                    style={{ fontSize: 'clamp(2rem, 3.5vw, 3.25rem)', lineHeight: 1.12 }}
                  >
                    Disciplined Silambam Training &amp; Permanent Attendance Portal
                  </h1>

                  <p className="text-base text-slate-600 leading-relaxed max-w-xl">
                    Led by <strong className="font-semibold text-[#0B1F3A]">Master Moorthi</strong>,
                    Three-Time International Silambam Champion with nearly 30 years of martial arts
                    mastery. Dedicated attendance tracking and student records preserved securely for
                    over a decade.
                  </p>
                </div>

                <div className="pt-4 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <div className="text-xs text-slate-500">Chief Master</div>
                    <div className="text-sm font-semibold text-[#0B1F3A] mt-0.5">Master Moorthi</div>
                    <div className="text-xs text-slate-600">3× International Champion</div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Heritage</div>
                    <div className="text-sm font-semibold text-[#0B1F3A] mt-0.5 tabular-nums">
                      ~30 Years Mastery
                    </div>
                    <div className="text-xs text-slate-600">Academy Operating 5 Years</div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Academy Contact</div>
                    <div className="font-mono text-sm font-semibold text-[#0B1F3A] mt-0.5 tabular-nums">
                      9840161381
                    </div>
                    <div className="text-xs text-slate-600">Admissions &amp; Support</div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => scrollToPortal('student')}
                    className="px-5 py-3 text-sm font-semibold text-white bg-[#0B1F3A] hover:bg-[#143460] rounded-lg transition-colors cursor-pointer min-h-[44px]"
                  >
                    Open Student Attendance Portal
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollToPortal('admin')}
                    className="px-5 py-3 text-sm font-semibold text-[#0B1F3A] bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer min-h-[44px]"
                  >
                    Administrator Sign In
                  </button>
                </div>
              </div>

              <div className="lg:col-span-6">
                <div className="h-full min-h-[260px] lg:min-h-[380px] rounded-xl overflow-hidden border border-slate-200 bg-[#0B1F3A] relative">
                  {!heroImgFailed ? (
                    <img
                      src={HERO_IMG}
                      alt="Master Moorthi performing Silambam balance stance at sunrise on the beach"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroImgFailed(true)}
                      className="w-full h-full object-cover object-center"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center text-white">
                      <AcademyCrest size="lg" className="mb-4" />
                      <p className="font-display text-lg font-semibold">
                        Kadalarasan Silambam Sports &amp; Martial Arts Academy
                      </p>
                      <p className="text-sm text-slate-300 mt-1">
                        Tradition · Discipline · Championship Mastery
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Three Independent Class Timings */}
        <section id="timings" className="border-b border-slate-200 bg-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-6">
              <div>
                <h2 className="font-display text-xl sm:text-2xl font-bold text-[#0B1F3A]">
                  Training Class Sessions
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  Every enrolled student is assigned to one dedicated training batch.
                </p>
              </div>
              <div className="text-xs text-slate-500">
                3 Independent Sessions · Attendance Recorded Per Session
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {(classes.length > 0
                ? classes
                : [
                    { id: 1, code: 'MORNING', name: 'Morning Session (Saturday & Sunday)', startTime: '06:00', endTime: '07:30', updatedAt: '' },
                    { id: 2, code: 'EVENING_1', name: 'Evening Session 1 (Wednesday & Friday)', startTime: '16:30', endTime: '18:00', updatedAt: '' },
                    { id: 3, code: 'EVENING_2', name: 'Evening Session 2 (Thursday & Sunday)', startTime: '18:15', endTime: '19:45', updatedAt: '' },
                  ]
              ).map((cls, index) => (
                <div
                  key={cls.id}
                  className="p-5 rounded-xl border border-slate-200 bg-white flex flex-col justify-between gap-3"
                >
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>Class {index + 1}</span>
                    <span className="font-mono">{cls.code}</span>
                  </div>
                  <div>
                    <h3 className="font-display text-lg font-bold text-[#0B1F3A]">{cls.name}</h3>
                    <div className="mt-2 font-mono text-sm font-semibold text-[#16355F] tabular-nums">
                      {formatTime12h(cls.startTime)} — {formatTime12h(cls.endTime)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Master Moorthi & Academy Gallery */}
        <section className="border-b border-slate-200 bg-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-6">
              <div>
                <h2 className="font-display text-xl sm:text-2xl font-bold text-[#0B1F3A]">
                  Master Moorthi in Action
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  Traditional Silambam discipline, balance, and bamboo staff mastery.
                </p>
              </div>
              <div className="text-xs text-slate-500">
                3× International Champion · Nearly 30 Years Experience
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <figure className="rounded-xl overflow-hidden border border-slate-200 bg-slate-50 flex flex-col">
                <div className="aspect-[4/3] w-full bg-[#0B1F3A] overflow-hidden">
                  <img
                    src={HERO_IMG}
                    alt="Master Moorthi holding Silambam staff in single-leg sunrise stance"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <figcaption className="px-4 py-3 text-xs text-slate-600 border-t border-slate-200 bg-white">
                  <strong className="text-[#0B1F3A]">Sunrise Beach Practice</strong> — Flexibility,
                  poise, and traditional single-staff balance
                </figcaption>
              </figure>

              <figure className="rounded-xl overflow-hidden border border-slate-200 bg-slate-50 flex flex-col">
                <div className="aspect-[4/3] w-full bg-[#0B1F3A]/5 overflow-hidden flex items-center justify-center">
                  <img
                    src={SHOWCASE_COLLAGE_IMG}
                    alt="Master Moorthi Silambam techniques and forms collage"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                </div>
                <figcaption className="px-4 py-3 text-xs text-slate-600 border-t border-slate-200 bg-white">
                  <strong className="text-[#0B1F3A]">Silambam Forms &amp; Techniques</strong> —
                  Single stick, double stick, and dynamic martial postures
                </figcaption>
              </figure>
            </div>
          </div>
        </section>

        {/* Dual Login Portal Section */}
        <section id="portal" className="bg-slate-50/70 py-12 lg:py-16">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* Portal Explainer Column */}
              <div className="lg:col-span-5 space-y-5">
                <div className="flex items-center gap-4">
                  <AcademyCrest size="md" />
                  <div>
                    <h2 className="font-display text-2xl font-bold text-[#0B1F3A]">
                      Academy Access Portal
                    </h2>
                    <p className="text-sm text-slate-600">
                      Separate authenticated portals for Students and Administrators
                    </p>
                  </div>
                </div>

                <div className="space-y-4 pt-2 text-sm text-slate-600 leading-relaxed">
                  <div className="p-4 rounded-xl border border-slate-200 bg-white">
                    <div className="font-semibold text-[#0B1F3A] flex items-center gap-2">
                      <UserCheck className="w-4 h-4 text-[#16355F]" />
                      <span>Student Portal</span>
                    </div>
                    <p className="mt-1.5 text-slate-600">
                      Sign in on mobile or desktop with your Academy username and password to view
                      your current month and overall attendance percentage. Student accounts are
                      issued exclusively by Administrators.
                    </p>
                  </div>

                  <div className="p-4 rounded-xl border border-slate-200 bg-white">
                    <div className="font-semibold text-[#0B1F3A] flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-[#16355F]" />
                      <span>Administrator Portal</span>
                    </div>
                    <p className="mt-1.5 text-slate-600">
                      Reserved strictly for the two permanent Academy Administrators with equal
                      permissions to enroll students, mark session attendance, configure class
                      timings, generate reports, and manage database backups.
                    </p>
                  </div>

                  <div className="flex items-center gap-2 text-xs text-slate-500 pt-1">
                    <Phone className="w-3.5 h-3.5" />
                    <span>
                      Forgot credentials? Contact Master Moorthi directly on{' '}
                      <strong className="font-mono text-[#0B1F3A]">9840161381</strong>
                    </span>
                  </div>
                </div>
              </div>

              {/* Login / First-Run Setup Card */}
              <div className="lg:col-span-7">
                <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm">
                  {/* Segmented Portal Switch */}
                  <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl mb-6">
                    <button
                      type="button"
                      onClick={() => {
                        setPortal('student');
                        setErrorMsg(null);
                        setNoticeMsg(null);
                      }}
                      className={`py-2.5 px-3 text-sm font-semibold rounded-lg transition-colors cursor-pointer min-h-[44px] ${
                        portal === 'student'
                          ? 'bg-[#0B1F3A] text-white shadow-sm'
                          : 'text-slate-600 hover:text-[#0B1F3A]'
                      }`}
                    >
                      Student Login
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPortal('admin');
                        setErrorMsg(null);
                        setNoticeMsg(null);
                      }}
                      className={`py-2.5 px-3 text-sm font-semibold rounded-lg transition-colors cursor-pointer min-h-[44px] ${
                        portal === 'admin'
                          ? 'bg-[#0B1F3A] text-white shadow-sm'
                          : 'text-slate-600 hover:text-[#0B1F3A]'
                      }`}
                    >
                      Administrator Login
                    </button>
                  </div>

                  {errorMsg && (
                    <div
                      role="alert"
                      className="mb-5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800"
                    >
                      {errorMsg}
                    </div>
                  )}

                  {noticeMsg && (
                    <div
                      role="status"
                      className="mb-5 p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-900"
                    >
                      {noticeMsg}
                    </div>
                  )}

                  {portal === 'admin' && needsBootstrap ? (
                    <form onSubmit={handleBootstrapSubmit} className="space-y-5">
                      <div>
                        <h3 className="font-display text-lg font-bold text-[#0B1F3A]">
                          Initial Two-Administrator Setup
                        </h3>
                        <p className="text-sm text-slate-600 mt-1">
                          Create the two permanent administrator accounts to lock and initialize the
                          academy database. This setup runs once.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                        <div className="space-y-3">
                          <div className="text-xs font-semibold text-[#0B1F3A]">
                            Permanent Administrator 1
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Full Name
                            </label>
                            <input
                              type="text"
                              required
                              value={admin1Name}
                              onChange={(e) => setAdmin1Name(e.target.value)}
                              className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Username
                            </label>
                            <input
                              type="text"
                              required
                              value={admin1User}
                              onChange={(e) => setAdmin1User(e.target.value)}
                              className="w-full px-3 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Password (min 8 chars)
                            </label>
                            <input
                              type="password"
                              required
                              minLength={8}
                              value={admin1Pass}
                              onChange={(e) => setAdmin1Pass(e.target.value)}
                              placeholder="Enter strong password"
                              className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
                            />
                          </div>
                        </div>

                        <div className="space-y-3">
                          <div className="text-xs font-semibold text-[#0B1F3A]">
                            Permanent Administrator 2
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Full Name
                            </label>
                            <input
                              type="text"
                              required
                              value={admin2Name}
                              onChange={(e) => setAdmin2Name(e.target.value)}
                              className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Username
                            </label>
                            <input
                              type="text"
                              required
                              value={admin2User}
                              onChange={(e) => setAdmin2User(e.target.value)}
                              className="w-full px-3 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Password (min 8 chars)
                            </label>
                            <input
                              type="password"
                              required
                              minLength={8}
                              value={admin2Pass}
                              onChange={(e) => setAdmin2Pass(e.target.value)}
                              placeholder="Enter strong password"
                              className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
                            />
                          </div>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={submitting}
                        className="w-full py-3 px-4 text-sm font-semibold text-white bg-[#0B1F3A] hover:bg-[#143460] disabled:opacity-60 rounded-lg transition-colors cursor-pointer min-h-[44px]"
                      >
                        {submitting
                          ? 'Initializing Accounts...'
                          : 'Initialize Two Permanent Administrators'}
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handleLoginSubmit} className="space-y-5">
                      <div>
                        <h3 className="font-display text-lg font-bold text-[#0B1F3A]">
                          {portal === 'student'
                            ? 'Student Attendance Sign In'
                            : 'Administrator Sign In'}
                        </h3>
                        <p className="text-sm text-slate-600 mt-1">
                          {portal === 'student'
                            ? 'Enter the username and password assigned to you by your academy instructor.'
                            : 'Authorized academy administrators only. Both permanent accounts share equal access.'}
                        </p>
                      </div>

                      <div>
                        <label
                          htmlFor="login-username"
                          className="block text-xs font-semibold text-slate-700 mb-1.5"
                        >
                          Username
                        </label>
                        <input
                          id="login-username"
                          type="text"
                          autoComplete="username"
                          required
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                          placeholder={
                            portal === 'student' ? 'e.g. arjun.silambam' : 'e.g. master.moorthi'
                          }
                          className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="login-password"
                          className="block text-xs font-semibold text-slate-700 mb-1.5"
                        >
                          Password
                        </label>
                        <div className="relative">
                          <input
                            id="login-password"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete="current-password"
                            required
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Enter your password"
                            className="w-full px-3.5 py-2.5 pr-11 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((v) => !v)}
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                            className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center text-slate-500 hover:text-[#0B1F3A] cursor-pointer"
                          >
                            {showPassword ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={submitting}
                        className="w-full py-3 px-4 text-sm font-semibold text-white bg-[#0B1F3A] hover:bg-[#143460] disabled:opacity-60 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer min-h-[44px]"
                      >
                        <Lock className="w-4 h-4" />
                        <span>
                          {submitting
                            ? 'Verifying...'
                            : portal === 'student'
                              ? 'Sign In to Student Dashboard'
                              : 'Sign In to Admin Console'}
                        </span>
                      </button>

                      <div className="pt-2 border-t border-slate-100 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
                        <span>Username &amp; password authentication only</span>
                        <span>Public student registration disabled</span>
                      </div>
                    </form>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="bg-[#0B1F3A] text-white py-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <AcademyCrest size="sm" />
            <div>
              <div className="font-display text-sm font-semibold">
                Kadalarasan Silambam Sports &amp; Martial Arts Academy
              </div>
              <div className="text-xs text-slate-300">
                Master Moorthi · 3× International Silambam Champion · Phone: 9840161381
              </div>
            </div>
          </div>
          <div className="text-xs text-slate-300">
            © {new Date().getFullYear()} Kadalarasan Silambam Academy. 10-Year Permanent Record System.
          </div>
        </div>
      </footer>
    </div>
  );
}
