import { AlertCircle, CheckCircle2, Laptop, LogOut } from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { apiRequest, formatDateShort, formatDateTime } from '../api';
import type { PublicSession, PublicUser } from '../types';

interface ProfileViewProps {
  user: PublicUser;
  onUpdated: (user: PublicUser) => void;
}

export function ProfileView({ user, onUpdated }: ProfileViewProps) {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [email, setEmail] = useState(user.email);
  const [department, setDepartment] = useState(user.department);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  // Active signed-in devices
  const [sessions, setSessions] = useState<PublicSession[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    setLoadingSessions(true);
    try {
      const res = await apiRequest<{ sessions: PublicSession[] }>('/api/auth/sessions');
      setSessions(res.sessions);
    } catch {
      // ignore
    } finally {
      setLoadingSessions(false);
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const handleRevokeSession = async (sessionId: string) => {
    setSessionNotice(null);
    try {
      await apiRequest(`/api/auth/sessions/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
      });
      await loadSessions();
      setSessionNotice('Remote device signed out.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign out device.');
    }
  };

  const handleRevokeOthers = async () => {
    setSessionNotice(null);
    try {
      const res = await apiRequest<{ removed: number }>('/api/auth/sessions/revoke-others', {
        method: 'POST',
      });
      await loadSessions();
      setSessionNotice(
        res.removed > 0
          ? `Signed out ${res.removed} other device${res.removed === 1 ? '' : 's'}.`
          : 'No other devices were signed in.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign out other devices.');
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedMessage(null);

    if (newPassword) {
      if (newPassword.length < 8) {
        setError('New password must be at least 8 characters.');
        return;
      }
      if (newPassword !== confirmPassword) {
        setError('New passwords do not match.');
        return;
      }
      if (!currentPassword) {
        setError('Enter your current password to set a new password.');
        return;
      }
    }

    setSaving(true);
    try {
      const payload: Record<string, string> = { displayName, email, department };
      if (newPassword) {
        payload.currentPassword = currentPassword;
        payload.newPassword = newPassword;
      }
      const res = await apiRequest<{ user: PublicUser }>('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      onUpdated(res.user);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSavedMessage('Profile saved automatically to server storage.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  };

  const hasOtherDevices = sessions.some((s) => !s.isCurrent);

  return (
    <div className="max-w-2xl space-y-6">
      <div className="rounded-lg border border-slate-200 bg-white p-6">
        <h2 className="text-lg font-semibold text-slate-900">Account Profile</h2>
        <p className="mt-1 text-xs text-slate-500">
          Username: <span className="font-mono text-slate-700">{user.username}</span>
          <span aria-hidden="true"> · </span>
          Role: <span className="capitalize text-slate-700">{user.role}</span>
          <span aria-hidden="true"> · </span>
          Member since <span className="tabular-nums">{formatDateShort(user.createdAt)}</span>
        </p>

        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
        )}
        {savedMessage && (
          <div className="mt-4 flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <span>{savedMessage}</span>
          </div>
        )}

        <form onSubmit={handleSave} className="mt-6 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="prof-name" className="block text-xs font-medium text-slate-700">
                Full Name
              </label>
              <input
                id="prof-name"
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
              />
            </div>
            <div>
              <label htmlFor="prof-dept" className="block text-xs font-medium text-slate-700">
                Department
              </label>
              <input
                id="prof-dept"
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
              />
            </div>
          </div>

          <div>
            <label htmlFor="prof-email" className="block text-xs font-medium text-slate-700">
              Email Address
            </label>
            <input
              id="prof-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
            />
          </div>

          <div className="border-t border-slate-100 pt-5">
            <h3 className="text-xs font-semibold text-slate-900">Change Password (Optional)</h3>
            <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="prof-curr" className="block text-xs font-medium text-slate-700">
                  Current Password
                </label>
                <input
                  id="prof-curr"
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                />
              </div>
              <div>
                <label htmlFor="prof-new" className="block text-xs font-medium text-slate-700">
                  New Password
                </label>
                <input
                  id="prof-new"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min 8 chars"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                />
              </div>
              <div>
                <label htmlFor="prof-confirm" className="block text-xs font-medium text-slate-700">
                  Confirm New
                </label>
                <input
                  id="prof-confirm"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-[#1E3A5F] px-4 py-2 text-xs font-medium text-white hover:bg-[#162C49] disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Saving…' : 'Save Profile'}
            </button>
          </div>
        </form>
      </div>

      {/* Active Signed-in Devices */}
      <div className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Signed-In Devices</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              You can sign in with this account from any laptop, phone, or tablet and manage active
              sessions here.
            </p>
          </div>
          {hasOtherDevices && (
            <button
              type="button"
              onClick={() => void handleRevokeOthers()}
              className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign Out Other Devices
            </button>
          )}
        </div>

        {sessionNotice && (
          <p className="mt-3 text-xs text-emerald-700">{sessionNotice}</p>
        )}

        <div className="mt-4 divide-y divide-slate-100 border-t border-slate-100">
          {loadingSessions ? (
            <p className="py-4 text-xs text-slate-500">Loading active devices…</p>
          ) : sessions.length === 0 ? (
            <p className="py-4 text-xs text-slate-500">No active sessions recorded.</p>
          ) : (
            sessions.map((ses) => (
              <div
                key={ses.id}
                className="flex items-center justify-between gap-4 py-3 text-xs"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Laptop className="h-4 w-4 shrink-0 text-slate-400" />
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 truncate">
                      {ses.deviceLabel}
                      {ses.isCurrent && (
                        <span className="font-normal text-emerald-700"> · This device</span>
                      )}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                      Signed in {formatDateTime(ses.createdAt)} · Expires{' '}
                      {formatDateShort(ses.expiresAt)}
                    </p>
                  </div>
                </div>
                {!ses.isCurrent && (
                  <button
                    type="button"
                    onClick={() => void handleRevokeSession(ses.id)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign Out
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
