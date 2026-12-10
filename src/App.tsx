import { useState } from 'react';
import { apiRequest, setAuthToken } from './lib/api.ts';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { LoginPortal, type AuthenticatedSession } from './components/LoginPortal.tsx';
import { StudentDashboard } from './components/StudentDashboard.tsx';

export default function App() {
  const [session, setSession] = useState<AuthenticatedSession | null>(null);

  async function handleLogout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors on logout; clear in-memory token immediately
    } finally {
      setAuthToken(null);
      setSession(null);
    }
  }

  if (!session) {
    return <LoginPortal onLoginSuccess={(nextSession) => setSession(nextSession)} />;
  }

  if (session.user.role === 'admin') {
    return <AdminDashboard admin={session.user} onLogout={handleLogout} />;
  }

  return <StudentDashboard onLogout={handleLogout} />;
}
